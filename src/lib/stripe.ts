import { supabase } from './supabase';

interface CreateCheckoutSessionParams {
  priceId: string;
  mode: 'payment' | 'subscription';
  successUrl: string;
  cancelUrl: string;
}

interface CheckoutSessionResponse {
  sessionId: string;
  url: string;
}

export async function createCheckoutSession({
  priceId,
  mode,
  successUrl,
  cancelUrl,
}: CreateCheckoutSessionParams): Promise<CheckoutSessionResponse> {
  try {
    const { data: { session } } = await supabase.auth.getSession();

    const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/stripe-checkout`;
    console.log('Creating checkout session at:', apiUrl);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
    };

    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
      console.log('Using authenticated session');
    } else {
      console.log('Creating checkout as guest');
    }

    const requestBody = {
      price_id: priceId,
      mode,
      success_url: successUrl,
      cancel_url: cancelUrl,
    };
    console.log('Request body:', requestBody);

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
    });

    console.log('Response status:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Checkout error response:', errorText);

      let errorMessage = 'Failed to create checkout session';
      try {
        const error = JSON.parse(errorText);
        errorMessage = error.error || errorMessage;
      } catch {
        errorMessage = errorText || errorMessage;
      }

      throw new Error(errorMessage);
    }

    const result = await response.json();
    console.log('Checkout session created:', result);

    if (!result.url) {
      throw new Error('No checkout URL returned from server');
    }

    return result;
  } catch (error) {
    console.error('Error in createCheckoutSession:', error);
    throw error;
  }
}

interface EventTicketCheckoutParams {
  eventId: string;
  // Amount the buyer chose to pay, in cents (>= the event's minimum). The server
  // re-validates this against the event's minimum and payment mode.
  amountCents: number;
}

// Starts a Stripe Checkout session to pay for an event — a required ticket or an
// optional contribution. The amount is validated SERVER-SIDE (minimum + mode) in
// the create-event-ticket function, which also builds the line items and fees,
// so the client can't underpay. Requires a signed-in user.
export async function createEventTicketCheckout({
  eventId,
  amountCents,
}: EventTicketCheckoutParams): Promise<CheckoutSessionResponse> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Please sign in to pay.');
  }

  const origin = window.location.origin;
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-event-ticket`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({
      event_id: eventId,
      amount_cents: amountCents,
      success_url: `${origin}/event/${eventId}?ticket=success`,
      cancel_url: `${origin}/event/${eventId}?ticket=cancelled`,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    let message = 'Failed to start checkout';
    try {
      message = JSON.parse(errorText).error || message;
    } catch {
      message = errorText || message;
    }
    throw new Error(message);
  }

  const result = await response.json();
  if (!result.url) {
    throw new Error('No checkout URL returned from server');
  }
  return result;
}

// Cancels & refunds the signed-in user's own paid ticket for an event. Returns
// the amount refunded in cents (ticket face value; fees are non-refundable).
export async function refundEventTicket(eventId: string): Promise<{ refunded_cents: number }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Please sign in.');
  }

  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/refund-ticket`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ event_id: eventId }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    let message = 'Refund failed';
    try {
      message = JSON.parse(errorText).error || message;
    } catch {
      message = errorText || message;
    }
    throw new Error(message);
  }

  return response.json();
}

// Host/admin cancels a paid event and refunds every paid attendee their ticket
// face value. The event is marked cancelled (not deleted). Returns a summary.
export async function cancelEventWithRefunds(
  eventId: string
): Promise<{ refunded_count: number; refunded_cents: number; failed: number }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Please sign in.');
  }

  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/cancel-event-refund`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ event_id: eventId }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    let message = 'Failed to cancel event';
    try {
      message = JSON.parse(errorText).error || message;
    } catch {
      message = errorText || message;
    }
    throw new Error(message);
  }

  return response.json();
}

export async function getUserSubscription() {
  const { data, error } = await supabase
    .from('stripe_user_subscriptions')
    .select('*')
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;
}