import React, { useState } from 'react';
import { ShoppingCart, Check, Truck, ImageIcon, Gift, ShieldCheck } from 'lucide-react';
import { StripeProduct } from '../../stripe-config';
import { BuyCardGameModal } from './BuyCardGameModal';

interface CardGameShowcaseProps {
  product: StripeProduct;
}

// Dedicated, richer layout for the flagship card game: a photo gallery paired
// with the full description, highlights, and price. "Buy now" reuses
// BuyCardGameModal so the Canada (Amazon.ca) vs. international (Stripe) split
// stays the single source of truth for checkout.
export function CardGameShowcase({ product }: CardGameShowcaseProps) {
  const gallery = product.images && product.images.length > 0 ? product.images : [product.imageUrl];
  const [activeImage, setActiveImage] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});
  const [showBuyModal, setShowBuyModal] = useState(false);

  const markFailed = (index: number) =>
    setFailedImages((prev) => ({ ...prev, [index]: true }));

  const priceLabel = new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: product.currency || 'CAD',
  }).format(product.price);

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-md border border-gray-100 dark:border-gray-700 overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-2">
        {/* Gallery */}
        <div className="p-5 lg:p-6">
          <div className="aspect-square w-full rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
            {!failedImages[activeImage] ? (
              <img
                src={gallery[activeImage]}
                alt={`${product.name} photo ${activeImage + 1}`}
                className="w-full h-full object-cover"
                onError={() => markFailed(activeImage)}
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-gray-300 dark:text-gray-500">
                <ImageIcon className="w-16 h-16 mb-2" />
                <span className="text-xs">Photo coming soon</span>
              </div>
            )}
          </div>

          {gallery.length > 1 && (
            <div className="mt-3 grid grid-cols-4 gap-2">
              {gallery.map((src, index) => (
                <button
                  key={`${src}-${index}`}
                  type="button"
                  onClick={() => setActiveImage(index)}
                  aria-label={`View photo ${index + 1}`}
                  className={`aspect-square rounded-lg overflow-hidden border-2 transition-colors ${
                    index === activeImage
                      ? 'border-blue-500'
                      : 'border-transparent hover:border-gray-300 dark:hover:border-gray-600'
                  }`}
                >
                  {!failedImages[index] ? (
                    <img
                      src={src}
                      alt={`${product.name} thumbnail ${index + 1}`}
                      className="w-full h-full object-cover"
                      onError={() => markFailed(index)}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-gray-700">
                      <ImageIcon className="w-5 h-5 text-gray-300 dark:text-gray-500" />
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Details */}
        <div className="p-5 lg:p-6 lg:border-l border-gray-100 dark:border-gray-700 flex flex-col">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{product.name}</h2>

          <div className="flex items-baseline gap-2 mb-4">
            <span className="text-2xl font-bold text-blue-600 dark:text-blue-400">{priceLabel}</span>
            <span className="text-xs text-gray-500 dark:text-gray-400">+ shipping at checkout</span>
          </div>

          <p className="text-gray-600 dark:text-gray-400 text-sm leading-relaxed mb-5">
            {product.description}
          </p>

          {product.highlights && product.highlights.length > 0 && (
            <ul className="space-y-2 mb-6">
              {product.highlights.map((item, index) => (
                <li key={index} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <Check className="w-4 h-4 text-green-500 mt-0.5 flex-shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Gifting angle — straight from the Amazon listing; a strong reason
              to buy a $30 faith product. */}
          <div className="mb-4 flex items-start gap-2 text-sm text-gray-600 dark:text-gray-300 bg-amber-50 dark:bg-amber-900/15 border border-amber-100 dark:border-amber-900/30 rounded-lg p-3">
            <Gift className="w-4 h-4 text-amber-500 mt-0.5 flex-shrink-0" />
            <span>A meaningful gift for baptisms, confirmations, graduations, birthdays, or Mother's &amp; Father's Day.</span>
          </div>

          <div className="mt-auto">
            <button
              type="button"
              onClick={() => setShowBuyModal(true)}
              className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-3.5 rounded-lg hover:bg-blue-700 transition-colors font-semibold text-base"
            >
              <ShoppingCart className="w-5 h-5" />
              Buy the deck · {priceLabel}
            </button>
            <div className="mt-3 flex flex-col items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-green-500" />
                Secure checkout — fulfilled by Amazon.ca in Canada
              </span>
              <span className="flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5" />
                Ships across Canada &amp; worldwide
              </span>
            </div>
          </div>
        </div>
      </div>

      <BuyCardGameModal isOpen={showBuyModal} onClose={() => setShowBuyModal(false)} />
    </div>
  );
}
