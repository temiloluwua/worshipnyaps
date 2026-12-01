import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

// Host/admin cancels a paid event: refund every paid attendee their ticket face
// value (fees are non-refundable, same policy as self-cancel) and mark the event
// cancelled. The event is NOT hard-deleted so the refund/order history survives.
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
    const { data: { user }, error: userErr } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
    if (userErr || !user) return json({ error: 'Not signed in' }, 401);

    const { event_id } = await req.json();
    if (!event_id) return json({ error: 'Missing event_id' }, 400);

    // Authorize: must be the host or an admin.
    const { data: event, error: evErr } = await supabase
      .from('events')
      .select('id, host_id')
      .eq('id', event_id)
      .maybeSingle();
    if (evErr) return json({ error: evErr.message }, 500);
    if (!event) return json({ error: 'Event not found' }, 404);

    const { data: me } = await supabase.from('users').select('role').eq('id', user.id).maybeSingle();
    const isAdmin = me?.role === 'admin';
    if (event.host_id !== user.id && !isAdmin) {
      return json({ error: 'Not authorized' }, 403);
    }

    // Every paid, not-yet-refunded attendee.
    const { data: attendees, error: attErr } = await supabase
      .from('event_attendees')
      .select('id, user_id, stripe_checkout_session_id, amount_paid_cents')
      .eq('event_id', event_id)
      .eq('payment_status', 'paid');
    if (attErr) return json({ error: attErr.message }, 500);

    let refundedCount = 0;
    let refundedCents = 0;
    let failed = 0;

    for (const a of attendees || []) {
      try {
        if (a.stripe_checkout_session_id && (a.amount_paid_cents ?? 0) > 0) {
          const session = await stripe.checkout.sessions.retrieve(a.stripe_checkout_session_id);
          const paymentIntent = typeof session.payment_intent === 'string'
            ? session.payment_intent
            : session.payment_intent?.id;
          if (paymentIntent) {
            await stripe.refunds.create({
              payment_intent: paymentIntent,
              amount: a.amount_paid_cents,
              metadata: { event_id, user_id: a.user_id, kind: 'event_cancelled_refund' },
            });
          }
        }
        await supabase
          .from('event_attendees')
          .update({ status: 'cancelled', payment_status: 'refunded' })
          .eq('id', a.id);
        refundedCount += 1;
        refundedCents += a.amount_paid_cents ?? 0;
      } catch (err) {
        console.error(`Refund failed for attendee ${a.id}:`, err);
        failed += 1;
      }
    }

    // Mark the event cancelled (kept, not deleted, so history survives).
    const { error: cancelErr } = await supabase
      .from('events')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', event_id);
    if (cancelErr) return json({ error: cancelErr.message, refunded_count: refundedCount, refunded_cents: refundedCents, failed }, 500);

    return json({ refunded_count: refundedCount, refunded_cents: refundedCents, failed });
  } catch (error: any) {
    console.error('Cancel-event error:', error?.message);
    return json({ error: error?.message || 'Cancel failed' }, 500);
  }
});
