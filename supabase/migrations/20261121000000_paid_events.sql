/*
  # Paid events — ticketed RSVPs via Stripe

  Lets hosts charge for a seat. A `price_cents` of 0 means the event is free and
  behaves exactly as before (claim_event_seat). When price_cents > 0, the client
  sends the buyer to Stripe Checkout; the Stripe webhook confirms the seat by
  calling claim_event_seat_paid() with the service role (auth.uid() is null in
  that context, so the user id is passed explicitly).

  Money model: single platform Stripe account collects all ticket revenue; hosts
  are paid out manually. No Stripe Connect.

  Idempotent.
*/

-- A. Price on the event (physical, in-person tickets — App Store IAP exempt).
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0);
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'CAD';

-- B. Payment bookkeeping on the attendee row.
ALTER TABLE public.event_attendees
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'none'
    CHECK (payment_status IN ('none', 'paid', 'refunded'));
ALTER TABLE public.event_attendees
  ADD COLUMN IF NOT EXISTS stripe_checkout_session_id text;
ALTER TABLE public.event_attendees
  ADD COLUMN IF NOT EXISTS amount_paid_cents integer;

-- One attendee row per paid checkout session (defends against duplicate webhook
-- deliveries racing the ON CONFLICT below).
CREATE UNIQUE INDEX IF NOT EXISTS event_attendees_checkout_session_idx
  ON public.event_attendees (stripe_checkout_session_id)
  WHERE stripe_checkout_session_id IS NOT NULL;

-- C. Confirm a paid seat. Mirrors claim_event_seat's capacity/waitlist logic but
-- takes the user explicitly (the webhook runs as the service role, so there is no
-- auth.uid()). Only the service role may call it. Idempotent on (event_id,user_id)
-- and on the checkout session id.
CREATE OR REPLACE FUNCTION public.claim_event_seat_paid(
  p_event_id uuid,
  p_user_id uuid,
  p_session_id text,
  p_amount_cents integer
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_capacity int;
  v_registered int;
  v_current text;
  v_status text;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'Missing user'; END IF;

  -- Already processed this exact session? Return the recorded status (idempotent
  -- across duplicate webhook deliveries).
  SELECT status INTO v_current
  FROM public.event_attendees
  WHERE stripe_checkout_session_id = p_session_id;
  IF FOUND THEN RETURN v_current; END IF;

  -- Lock the event row so concurrent claims for this event serialize.
  SELECT capacity INTO v_capacity FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event not found'; END IF;

  -- Already holding a seat (e.g. they RSVP'd free earlier)? Upgrade it to paid
  -- and keep the existing status.
  SELECT status INTO v_current
  FROM public.event_attendees
  WHERE event_id = p_event_id AND user_id = p_user_id;
  IF v_current IN ('registered', 'waitlisted') THEN
    UPDATE public.event_attendees
    SET payment_status = 'paid',
        stripe_checkout_session_id = p_session_id,
        amount_paid_cents = p_amount_cents
    WHERE event_id = p_event_id AND user_id = p_user_id;
    RETURN v_current;
  END IF;

  SELECT COUNT(*) INTO v_registered
  FROM public.event_attendees
  WHERE event_id = p_event_id AND status = 'registered';

  IF v_capacity IS NULL OR v_capacity <= 0 OR v_registered < v_capacity THEN
    v_status := 'registered';
  ELSE
    v_status := 'waitlisted';
  END IF;

  INSERT INTO public.event_attendees
    (event_id, user_id, status, registered_at, payment_status, stripe_checkout_session_id, amount_paid_cents)
  VALUES
    (p_event_id, p_user_id, v_status, now(), 'paid', p_session_id, p_amount_cents)
  ON CONFLICT (event_id, user_id)
  DO UPDATE SET
    status = EXCLUDED.status,
    registered_at = now(),
    payment_status = 'paid',
    stripe_checkout_session_id = EXCLUDED.stripe_checkout_session_id,
    amount_paid_cents = EXCLUDED.amount_paid_cents;

  RETURN v_status;
END; $$;

REVOKE ALL ON FUNCTION public.claim_event_seat_paid(uuid, uuid, text, integer) FROM public;
GRANT EXECUTE ON FUNCTION public.claim_event_seat_paid(uuid, uuid, text, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
