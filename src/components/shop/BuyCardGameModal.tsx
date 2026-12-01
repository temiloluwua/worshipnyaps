import React from 'react';
import { ShoppingCart } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { openCardGameBuy } from '../../lib/cardGame';
import { stripeProducts } from '../../stripe-config';

interface BuyCardGameModalProps {
  isOpen: boolean;
  onClose: () => void;
}

// Most of the community is in Calgary, so Canada/Amazon.ca is the primary action
// (trusted, fast shipping). International buyers get a secondary link to Stripe
// checkout (Amazon only ships the deck within Canada).
export function BuyCardGameModal({ isOpen, onClose }: BuyCardGameModalProps) {
  const price = stripeProducts[0]?.price;
  const choose = (region: 'canada' | 'intl') => {
    openCardGameBuy(region);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Order the card game" size="sm">
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => choose('canada')}
          className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-3.5 rounded-lg hover:bg-blue-700 transition-colors font-semibold"
        >
          <ShoppingCart className="w-5 h-5" />
          Order on Amazon.ca{price ? ` · $${price}` : ''}
        </button>
        <p className="text-center text-xs text-gray-500 dark:text-gray-400">
          Fast, trusted checkout &amp; shipping via Amazon in Canada.
        </p>

        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={() => choose('intl')}
            className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
          >
            Outside Canada? Check out with Stripe →
          </button>
        </div>
      </div>
    </Modal>
  );
}
