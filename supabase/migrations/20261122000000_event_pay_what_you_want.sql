/*
  # Pay-what-you-want events

  Hosts set a minimum amount and choose whether paying is optional or required:
    - 'free'     : no payment (default; existing free events).
    - 'optional' : attend for free, or contribute >= min if you choose.
    - 'required' : must pay >= min to get a seat.
  Everyone can always pay MORE than the minimum. `price_cents` holds the minimum
  (a.k.a. suggested) amount; the actual amount paid is per-attendee in
  event_attendees.amount_paid_cents.

  Idempotent.
*/

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS payment_mode text NOT NULL DEFAULT 'free'
    CHECK (payment_mode IN ('free', 'optional', 'required'));

-- Existing paid events (fixed price) become 'required' at that minimum.
UPDATE public.events
  SET payment_mode = 'required'
  WHERE payment_mode = 'free' AND COALESCE(price_cents, 0) > 0;

NOTIFY pgrst, 'reload schema';
