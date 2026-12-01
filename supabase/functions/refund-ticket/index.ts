import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

// Refunds an attendee's own paid event ticket when they cancel. Policy: the
// ticket face value is refunded; the service & processing fees are not (Stripe
// keeps processing fees on refunds, and the service fee is non-refundable —
// standard for ticketing). amount_paid_cents holds the face value.
const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
  appInfo: { name: 'Worship n Yaps', version: '1.0.0' },
});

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
    if (!authHeader) return json({ error: 'Not signed in' }, 401);

    const { data: { user }, error: userErr } = await supabase.auth.getUser(
      authHeader.replace('Bearer ', '')
    );
    if (userErr || !user) return json({ error: 'Not signed in' }, 401);

    const { event_id } = await req.json();
    if (!event_id) return json({ error: 'Missing event_id' }, 400);

    // Look up the caller's own attendee row for this event.
    const { data: attendee, error: attErr } = await supabase
      .from('event_attendees')
      .select('id, status, payment_status, stripe_checkout_session_id, amount_paid_cents')
      .eq('event_id', event_id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (attErr) return json({ error: attErr.message }, 500);
    if (!attendee) return json({ error: 'No ticket found' }, 404);

    // Already refunded — treat as success (idempotent).
    if (attendee.payment_status === 'refunded') {
      return json({ refunded_cents: 0, already: true });
    }
    if (attendee.payment_status !== 'paid' || !attendee.stripe_checkout_session_id) {
      return json({ error: 'This ticket is not refundable' }, 400);
    }

    // Resolve the payment intent from the stored checkout session, then refund
    // the face value.
    const session = await stripe.checkout.sessions.retrieve(attendee.stripe_checkout_session_id);
    const paymentIntent = typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id;
    if (!paymentIntent) return json({ error: 'No payment to refund' }, 400);

    const refundCents = attendee.amount_paid_cents ?? 0;
    if (refundCents > 0) {
      await stripe.refunds.create({
        payment_intent: paymentIntent,
        amount: refundCents,
        metadata: { event_id, user_id: user.id, kind: 'event_ticket_refund' },
      });
    }

    // Release the seat (fires the waitlist-promotion trigger) and mark refunded.
    const { error: updErr } = await supabase
      .from('event_attendees')
      .update({ status: 'cancelled', payment_status: 'refunded' })
      .eq('id', attendee.id);
    if (updErr) return json({ error: updErr.message }, 500);

    return json({ refunded_cents: refundCents });
  } catch (error: any) {
    console.error('Refund error:', error?.message);
    return json({ error: error?.message || 'Refund failed' }, 500);
  }
});
