/*
  # Event payouts — track what each host is owed from paid tickets

  Single-account model: all ticket revenue lands in the platform Stripe account,
  so hosts are paid out manually. This gives the admin a running balance per host:
  owed = sum(face value of their paid tickets) − sum(settlements already paid).

  - `host_payout_settlements`: a row each time the admin records paying a host.
  - admin_host_payouts(): per-host balances (admin only).
  - admin_host_payout_events(host): per-event breakdown for one host (admin only).
  - admin_record_host_payout(host, amount, note): log a disbursement (admin only).

  All functions gate on public.is_admin(auth.uid()). Idempotent.
*/

CREATE TABLE IF NOT EXISTS public.host_payout_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  note text,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS host_payout_settlements_host_idx
  ON public.host_payout_settlements (host_id);

ALTER TABLE public.host_payout_settlements ENABLE ROW LEVEL SECURITY;

-- Direct access is admin-only; writes still go through the RPC below. (The
-- SECURITY DEFINER functions bypass RLS regardless, but these keep ad-hoc
-- dashboard queries locked down too.)
DROP POLICY IF EXISTS "Admins read settlements" ON public.host_payout_settlements;
CREATE POLICY "Admins read settlements"
  ON public.host_payout_settlements FOR SELECT
  TO authenticated
  USING (public.is_admin(auth.uid()));

-- A. Per-host balances. Gross = face value owed to the host (fees were ours).
CREATE OR REPLACE FUNCTION public.admin_host_payouts()
RETURNS TABLE (
  host_id uuid,
  host_name text,
  host_email text,
  tickets_paid bigint,
  gross_cents bigint,
  settled_cents bigint,
  owed_cents bigint
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  WITH gross AS (
    SELECT e.host_id AS hid,
           COUNT(*)::bigint AS tickets,
           COALESCE(SUM(ea.amount_paid_cents), 0)::bigint AS g
    FROM public.event_attendees ea
    JOIN public.events e ON e.id = ea.event_id
    WHERE ea.payment_status = 'paid'
    GROUP BY e.host_id
  ),
  settled AS (
    SELECT s.host_id AS hid, COALESCE(SUM(s.amount_cents), 0)::bigint AS s
    FROM public.host_payout_settlements s
    GROUP BY s.host_id
  )
  SELECT gr.hid, u.name, u.email, gr.tickets,
         gr.g, COALESCE(se.s, 0), (gr.g - COALESCE(se.s, 0))
  FROM gross gr
  JOIN public.users u ON u.id = gr.hid
  LEFT JOIN settled se ON se.hid = gr.hid
  ORDER BY (gr.g - COALESCE(se.s, 0)) DESC, u.name ASC;
END; $$;
GRANT EXECUTE ON FUNCTION public.admin_host_payouts() TO authenticated;

-- B. Per-event breakdown for a single host.
CREATE OR REPLACE FUNCTION public.admin_host_payout_events(p_host_id uuid)
RETURNS TABLE (
  event_id uuid,
  title text,
  event_date date,
  tickets bigint,
  gross_cents bigint
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT e.id, e.title, e.date,
         COUNT(*)::bigint,
         COALESCE(SUM(ea.amount_paid_cents), 0)::bigint
  FROM public.event_attendees ea
  JOIN public.events e ON e.id = ea.event_id
  WHERE ea.payment_status = 'paid' AND e.host_id = p_host_id
  GROUP BY e.id, e.title, e.date
  ORDER BY e.date DESC;
END; $$;
GRANT EXECUTE ON FUNCTION public.admin_host_payout_events(uuid) TO authenticated;

-- C. Record a disbursement to a host (decrements their owed balance).
CREATE OR REPLACE FUNCTION public.admin_record_host_payout(
  p_host_id uuid,
  p_amount_cents integer,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'Amount must be positive';
  END IF;

  INSERT INTO public.host_payout_settlements (host_id, amount_cents, note, created_by)
  VALUES (p_host_id, p_amount_cents, NULLIF(btrim(p_note), ''), auth.uid());
END; $$;
GRANT EXECUTE ON FUNCTION public.admin_record_host_payout(uuid, integer, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
