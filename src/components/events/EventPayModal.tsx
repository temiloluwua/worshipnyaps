import React, { useState } from 'react';
import { Loader2, Heart, Ticket } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from '../ui/Modal';
import { createEventTicketCheckout } from '../../lib/stripe';
import { computeTicketTotals, formatPrice } from '../../lib/eventPricing';

interface EventPayModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventId: string;
  kind: 'ticket' | 'contribution';
  minCents: number;
  currency?: string;
}

// Lets the buyer choose how much to pay (>= the host's minimum) for a required
// ticket or an optional contribution, shows the fee breakdown, then sends them
// to Stripe Checkout. The amount is re-validated server-side.
export function EventPayModal({ isOpen, onClose, eventId, kind, minCents, currency }: EventPayModalProps) {
  const [dollars, setDollars] = useState<string>((Math.max(0, minCents) / 100).toFixed(2));
  const [submitting, setSubmitting] = useState(false);

  const amountCents = Math.round(parseFloat(dollars || '0') * 100);
  const valid = Number.isFinite(amountCents) && amountCents >= minCents && amountCents > 0;
  const totals = valid ? computeTicketTotals(amountCents) : null;
  const isTicket = kind === 'ticket';

  const pay = async () => {
    if (!valid) {
      toast.error(`Enter at least ${formatPrice(minCents, currency)}.`);
      return;
    }
    setSubmitting(true);
    try {
      const { url } = await createEventTicketCheckout({ eventId, amountCents });
      window.location.href = url;
    } catch (err: any) {
      toast.error(err.message || 'Could not start checkout');
      setSubmitting(false);
    }
  };

  const bump = (deltaCents: number) => {
    const next = Math.max(minCents, (amountCents || 0) + deltaCents);
    setDollars((next / 100).toFixed(2));
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={isTicket ? 'Buy ticket' : 'Contribute'} size="sm">
      <div className="space-y-4">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {isTicket
            ? `This event costs at least ${formatPrice(minCents, currency)} — pay more if you'd like to support the host.`
            : `This event is free. Chip in if you can — the suggested amount is ${formatPrice(minCents, currency)}, and anything extra helps.`}
        </p>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Your amount</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400">$</span>
            <input
              type="number"
              inputMode="decimal"
              min={(minCents / 100).toFixed(2)}
              step="1"
              value={dollars}
              onChange={(e) => setDollars(e.target.value)}
              className="w-full pl-7 pr-16 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">{(currency || 'CAD').toUpperCase()}</span>
          </div>
          <div className="flex gap-2 mt-2">
            {[500, 1000, 2000].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => bump(d)}
                className="px-2.5 py-1 text-xs rounded-full border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:border-blue-400"
              >
                +{formatPrice(d, currency)}
              </button>
            ))}
          </div>
          {!valid && dollars !== '' && (
            <p className="text-xs text-red-500 mt-1">Minimum is {formatPrice(minCents, currency)}.</p>
          )}
        </div>

        {totals && (
          <div className="text-xs text-gray-500 dark:text-gray-400 border-t border-gray-100 dark:border-gray-700 pt-3 space-y-1">
            <div className="flex justify-between"><span>{isTicket ? 'Ticket' : 'Contribution'}</span><span>{formatPrice(totals.faceCents, currency)}</span></div>
            <div className="flex justify-between"><span>Service &amp; processing fee</span><span>{formatPrice(totals.feesCents, currency)}</span></div>
            <div className="flex justify-between font-semibold text-gray-700 dark:text-gray-200"><span>Total at checkout</span><span>{formatPrice(totals.totalCents, currency)}</span></div>
          </div>
        )}

        <button
          type="button"
          onClick={pay}
          disabled={!valid || submitting}
          className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-3 rounded-lg font-semibold hover:bg-blue-700 transition-colors disabled:opacity-50"
        >
          {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : isTicket ? <Ticket className="w-5 h-5" /> : <Heart className="w-5 h-5" />}
          {submitting ? 'Starting checkout…' : totals ? `Pay ${formatPrice(totals.totalCents, currency)}` : 'Pay'}
        </button>
      </div>
    </Modal>
  );
}
