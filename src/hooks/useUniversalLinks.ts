import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

// When the app is opened via a Universal Link (e.g. a shared
// https://www.worshipnyaps.com/event/{id} link tapped in a group chat),
// Capacitor delivers the full https URL to appUrlOpen. We rewrite the in-app
// location to that path and fire popstate, so App.tsx's existing applyPathState
// router loads it — the exact same code path as a web deep link. OAuth
// callbacks use the custom scheme and are handled by useOAuthDeepLink instead.
export function useUniversalLinks() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let handle: { remove: () => void } | undefined;

    CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      if (!url || !/^https?:\/\//i.test(url)) return; // ignore custom-scheme (OAuth) URLs
      try {
        const parsed = new URL(url);
        if (!/(^|\.)worshipnyaps\.com$/i.test(parsed.hostname)) return;
        const target = parsed.pathname + parsed.search;
        window.history.pushState({}, '', target);
        window.dispatchEvent(new PopStateEvent('popstate'));
      } catch {
        /* ignore malformed URLs */
      }
    }).then((h) => { handle = h; });

    return () => { handle?.remove(); };
  }, []);
}
