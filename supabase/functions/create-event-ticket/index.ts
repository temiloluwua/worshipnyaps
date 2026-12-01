import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

// Creates a Stripe Checkout session to pay for an event — ticket (required) or
// contribution (optional). The amount is chosen by the buyer but validated here
// against the event's minimum SERVER-SIDE, so nobody can underpay by tampering
// with the client. Buyer pays the chosen amount + fees on top (host receives the
// full chosen amount). Fee math mirrors src/lib/eventPricing.ts — keep in sync.
const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
  appInfo: { name: 'Worship n Yaps', version: '1.0.0' },
});

const SERVICE_FEE_RATE = 0.05;
const STRIPE_PCT = 0.029;
const STRIPE_FLAT_CENTS = 30;

function feesFor(faceCents: number): number {
  const serviceFee = Math.round(faceCents * SERVICE_FEE_RATE);
  const net = faceCents + serviceFee;
  const total = Math.ceil((net + STRIPE_FLAT_CENTS) / (1 - STRIPE_PCT));
  return total - faceCents; // service + processing (grossed up)
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Please sign in to pay.' }, 401);
    const { data: { user }, error: userErr } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
    if (userErr || !user) return json({ error: 'Please sign in to pay.' }, 401);

    const { event_id, amount_cents, success_url, cancel_url } = await req.json();
    if (!event_id) return json({ error: 'Missing event_id' }, 400);

    const amount = Math.round(Number(amount_cents));
    if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'Invalid amount' }, 400);

    const { data: event, error: evErr } = await supabase
      .from('events')
      .select('id, title, currency, price_cents, payment_mode, status')
      .eq('id', event_id)
      .maybeSingle();
    if (evErr) return json({ error: evErr.message }, 500);
    if (!event) return json({ error: 'Event not found' }, 404);
    if (event.status === 'cancelled') return json({ error: 'This event was cancelled.' }, 400);

    const mode = event.payment_mode || 'free';
    if (mode === 'free') return json({ error: 'This event is free.' }, 400);

    // The minimum applies whenever a payment is made, in BOTH optional and
    // required modes. Mode only decides whether paying is needed to attend.
    const minCents = Math.max(0, event.price_cents || 0);
    if (amount < minCents) {
      return json({ error: `Minimum is ${(minCents / 100).toFixed(2)}.` }, 400);
    }

    const currency = (event.currency || 'CAD').toLowerCase();
    const feesCents = feesFor(amount);
    const isContribution = mode === 'optional';
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
      {
        price_data: {
          currency,
          unit_amount: amount,
          product_data: { name: `${isContribution ? 'Contribution' : 'Ticket'} — ${event.title}` },
        },
        quantity: 1,
      },
    ];
    if (feesCents > 0) {
      lineItems.push({
        price_data: {
          currency,
          unit_amount: feesCents,
          product_data: { name: 'Service & processing fee' },
        },
        quantity: 1,
      });
    }

    // Reuse (or create) the Stripe customer for this user.
    let customerId: string | undefined;
    const { data: existing } = await supabase
      .from('stripe_customers')
      .select('customer_id')
      .eq('user_id', user.id)
      .is('deleted_at', null)
      .maybeSingle();
    if (existing?.customer_id) {
      customerId = existing.customer_id;
    } else {
      const created = await stripe.customers.create({ email: user.email, metadata: { userId: user.id } });
      await supabase.from('stripe_customers').insert({ user_id: user.id, customer_id: created.id });
      customerId = created.id;
    }

    const origin = (success_url && new URL(success_url).origin) || 'https://www.worshipnyaps.com';
    const metadata = {
      kind: 'event_ticket',
      event_id,
      user_id: user.id,
      face_cents: String(amount),
    };

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer: customerId,
      line_items: lineItems,
      billing_address_collection: 'auto',
      phone_number_collection: { enabled: true },
      metadata,
      payment_intent_data: { metadata },
      success_url: success_url || `${origin}/event/${event_id}?ticket=success`,
      cancel_url: cancel_url || `${origin}/event/${event_id}?ticket=cancelled`,
    });

    return json({ url: session.url, sessionId: session.id });
  } catch (error: any) {
    console.error('create-event-ticket error:', error?.message);
    return json({ error: error?.message || 'Could not start checkout' }, 500);
  }
});
