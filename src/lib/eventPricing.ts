import type { Event } from './supabase';

export type EventPaymentMode = 'free' | 'optional' | 'required';

type PricedEvent = Pick<Event, 'price_cents'> & { payment_mode?: EventPaymentMode | null };

// Resolve the event's payment mode. Falls back to price for rows written before
// payment_mode existed (a price implied a required ticket).
export const getPaymentMode = (event?: PricedEvent | null): EventPaymentMode => {
  if (!event) return 'free';
  if (event.payment_mode) return event.payment_mode;
  return (event.price_cents ?? 0) > 0 ? 'required' : 'free';
};

// Payment is needed to get a seat (gates RSVP, sold-out, guest block).
export const requiresPayment = (event?: PricedEvent | null): boolean =>
  getPaymentMode(event) === 'required';

// Free to attend, but an optional contribution is offered.
export const acceptsContribution = (event?: PricedEvent | null): boolean =>
  getPaymentMode(event) === 'optional';

// The host-set minimum (also the suggested amount for contributions).
export const minPriceCents = (event?: PricedEvent | null): number =>
  Math.max(0, event?.price_cents ?? 0);

// Back-compat alias used across the RSVP surfaces: "payment gates this RSVP".
export const isPaidEvent = (event?: PricedEvent | null): boolean => requiresPayment(event);

export const formatPrice = (cents: number, currency = 'CAD'): string =>
  new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: currency || 'CAD',
  }).format((cents || 0) / 100);

// --- Ticket fee model -------------------------------------------------------
// The buyer pays the ticket face value PLUS fees on top (Eventbrite-style), so
// the host receives the full face value and the platform keeps its full service
// fee. Fees = our 5% service fee + Stripe's processing cut, grossed up so that
// after Stripe takes 2.9% + $0.30 of the total charged, face + service fee
// remain. Keep this the single source of truth for the math.
export const SERVICE_FEE_RATE = 0.05;        // platform cut of the face value
const STRIPE_PCT = 0.029;                    // Stripe CA domestic %
const STRIPE_FLAT_CENTS = 30;                // Stripe CA domestic flat

export interface TicketTotals {
  faceCents: number;         // ticket price — what the host is owed
  serviceFeeCents: number;   // platform's 5%
  processingFeeCents: number;// Stripe's cut (grossed up)
  feesCents: number;         // service + processing — what the buyer pays on top
  totalCents: number;        // face + fees — what the buyer is charged
}

export const computeTicketTotals = (priceCents: number): TicketTotals => {
  const faceCents = Math.max(0, Math.round(priceCents || 0));
  if (faceCents === 0) {
    return { faceCents: 0, serviceFeeCents: 0, processingFeeCents: 0, feesCents: 0, totalCents: 0 };
  }
  const serviceFeeCents = Math.round(faceCents * SERVICE_FEE_RATE);
  const net = faceCents + serviceFeeCents; // must remain after Stripe's cut
  // Gross up: solve total - (total*pct + flat) = net  ->  total = (net + flat)/(1 - pct)
  const totalCents = Math.ceil((net + STRIPE_FLAT_CENTS) / (1 - STRIPE_PCT));
  const processingFeeCents = totalCents - net;
  const feesCents = serviceFeeCents + processingFeeCents;
  return { faceCents, serviceFeeCents, processingFeeCents, feesCents, totalCents };
};
