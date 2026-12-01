import React from 'react';
import { Store, ShoppingBag } from 'lucide-react';
import { ProductCard } from './ProductCard';
import { CardGameShowcase } from './CardGameShowcase';
import { stripeProducts } from '../../stripe-config';

// The card game is the flagship product, so it gets the full showcase layout
// (gallery + description). Any additional products fall back to the compact grid.
const CARD_GAME_ID = 'prod_TuSrRQBMPVuSGo';

export function ShopPage() {
  const cardGame = stripeProducts.find((p) => p.id === CARD_GAME_ID);
  const otherProducts = stripeProducts.filter((p) => p.id !== CARD_GAME_ID);

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="text-center mb-10">
        <Store className="w-14 h-14 text-blue-600 dark:text-blue-400 mx-auto mb-4" />
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-3">
          Community Shop
        </h1>
        <p className="text-lg text-gray-600 dark:text-gray-400 max-w-xl mx-auto">
          Support our community with faith-building resources and merchandise
        </p>
      </div>

      {cardGame && (
        <div className="mb-10">
          <CardGameShowcase product={cardGame} />
        </div>
      )}

      {otherProducts.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {otherProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
            />
          ))}
        </div>
      )}

      {stripeProducts.length === 0 && (
        <div className="text-center py-16 px-6 max-w-md mx-auto">
          <ShoppingBag className="w-12 h-12 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
          <p className="text-lg font-medium text-gray-700 dark:text-gray-300 mb-2">Stocking the shelves</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            New merch and community resources are on the way. In the meantime, join an event or start a conversation.
          </p>
        </div>
      )}

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-700 text-center max-w-xl mx-auto">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Money goes towards supporting missionaries and ministries.
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          If you want support, email us at{' '}
          <a href="mailto:worshipnyaps@gmail.com" className="text-blue-600 dark:text-blue-400 hover:underline">
            worshipnyaps@gmail.com
          </a>.
        </p>
      </div>
    </div>
  );
}