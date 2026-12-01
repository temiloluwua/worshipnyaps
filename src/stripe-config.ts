export interface StripeProduct {
  id: string;
  priceId: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  mode: 'payment' | 'subscription';
  imageUrl: string;
  // Gallery of product photos (first is used as the primary/cover image). Drop
  // the real listing photos into `public/shop/` and reference them here.
  images?: string[];
  // Short selling points shown as a bullet list on the shop page. Keep these in
  // sync with the Amazon listing's "About this item" section.
  highlights?: string[];
}

export const stripeProducts: StripeProduct[] = [
  {
    id: 'prod_TuSrRQBMPVuSGo',
    priceId: 'price_1SwdvwGYDeETAPRkR8ueN6MU',
    name: 'Worship n Yaps Card Game',
    description: 'Go deeper than small talk. Draw a card, answer honestly, and watch your Bible study, small group, or friend circle open up like never before. 70 thoughtfully crafted discussion cards designed to spark real, meaningful conversations about faith, life, and everything in between.',
    price: 29.99,
    currency: 'CAD',
    mode: 'payment',
    imageUrl: '/shop/card-game-main.jpg',
    images: [
      '/shop/card-game-main.jpg',
      '/shop/card-game-features.jpg',
      '/shop/card-game-anatomy.jpg',
      '/shop/card-game-topics.jpg',
      '/shop/card-game-questions.jpg',
      '/shop/card-game-groups.jpg',
      '/shop/card-game-play-anywhere.jpg',
      '/shop/card-game-app.jpg',
      '/shop/card-game-bible.jpg',
    ],
    // Condensed from the Amazon listing's "About this item" section.
    highlights: [
      '70 discussion cards that spark real conversations about faith, life, and Scripture',
      'Every card has an opening question, Bible references, and follow-up conversation questions',
      'Topics across Faith, Relationships, and Lifestyle',
      'Ideal for small groups, youth ministries, and family devotions — groups of 3–20',
      'A meaningful gift for birthdays, baptisms, confirmations, graduations, and more',
      'Physical deck + free Worship N Yaps app — draw a card, request topics, and host events anywhere',
    ],
  }
];

export const getProductById = (id: string): StripeProduct | undefined => {
  return stripeProducts.find(product => product.id === id);
};

export const getProductByPriceId = (priceId: string): StripeProduct | undefined => {
  return stripeProducts.find(product => product.priceId === priceId);
};