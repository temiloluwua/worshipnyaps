// Single source of truth for where "buy the card game" sends people (physical
// product). Amazon only ships within Canada, so buyers pick their region and
// international orders go to the Stripe checkout instead.
import { openExternal } from './openExternal';

export const CARD_GAME_BUY_URL = 'https://www.amazon.ca/dp/B0HHBW23VR';          // Canada — Amazon.ca
export const CARD_GAME_BUY_URL_INTL = 'https://buy.stripe.com/bJedR9fGzdMj0fr9ao0oM02'; // Outside Canada — Stripe

export type CardGameRegion = 'canada' | 'intl';

// Open the store the platform-correct way. On the native app a raw
// window.open('_blank') to an external URL is unreliable/blocked inside the
// WKWebView — openExternal() routes through the Capacitor Browser plugin (and
// falls back to window.open on web), so the Buy button actually works in-app.
export const openCardGameBuy = (region: CardGameRegion) => {
  const url = region === 'canada' ? CARD_GAME_BUY_URL : CARD_GAME_BUY_URL_INTL;
  void openExternal(url);
};
