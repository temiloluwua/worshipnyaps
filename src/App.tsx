import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { Capacitor } from '@capacitor/core';
import { Header } from './components/Header';
import { BottomNavigation, TabType } from './components/BottomNavigation';
import { TopicsView } from './components/topics/TopicsView';
import { CommunityView } from './components/network/NetworkView';
import { AuthModal } from './components/auth/AuthModal';
import { LandingPage } from './components/landing/LandingPage';
import { InstallAppBanner } from './components/InstallAppBanner';
import { SkipLinks } from './components/ui/SkipLinks';
import { ProfilePage } from './components/profile/ProfilePage';
import { SearchPage } from './components/search/SearchPage';
import { MessagesView } from './components/messages/MessagesView';
import { NotificationsPage } from './components/notifications/NotificationsPage';
import { HashtagPage } from './components/hashtags/HashtagPage';

// Retry a dynamic import once before giving up. A first chunk fetch can fail
// transiently in a WKWebView cold start; without a retry that surfaces as the
// RootErrorBoundary "Something went wrong" screen the moment a lazy view loads.
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return lazy(() =>
    factory().catch(() => new Promise<{ default: T }>((resolve, reject) => {
      setTimeout(() => factory().then(resolve).catch(reject), 400);
    })),
  );
}

const LocationsView = lazyWithRetry(() => import('./components/locations/LocationsView').then(m => ({ default: m.LocationsView })));
const ShopPage = lazyWithRetry(() => import('./components/shop/ShopPage').then(m => ({ default: m.ShopPage })));
const SuccessPage = lazyWithRetry(() => import('./components/shop/SuccessPage').then(m => ({ default: m.SuccessPage })));
const EventDetailView = lazyWithRetry(() => import('./components/events/EventDetailView').then(m => ({ default: m.EventDetailView })));
const GroupsView = lazyWithRetry(() => import('./components/groups/GroupsView').then(m => ({ default: m.GroupsView })));
const GroupDetailView = lazyWithRetry(() => import('./components/groups/GroupDetailView').then(m => ({ default: m.GroupDetailView })));

import { OnboardingFlow } from './components/onboarding/OnboardingFlow';
import { AdBanner } from './components/ads/AdBanner';
import { AgeGate, GUEST_ADULT_KEY } from './components/auth/AgeGate';
import { CityGate } from './components/auth/CityGate';
import { SettingsModal } from './components/SettingsModal';
import { useAuth } from './hooks/useAuth';
import { useTheme } from './hooks/useTheme';
import { useDirectMessages } from './hooks/useDirectMessages';
import { useNotifications } from './hooks/useNotifications';
import { useDevicePush } from './hooks/useDevicePush';
import { useOAuthDeepLink } from './hooks/useOAuthDeepLink';
import { useUniversalLinks } from './hooks/useUniversalLinks';
import { Home, Settings as SettingsIcon } from 'lucide-react';
import { Topic, supabase } from './lib/supabase';

interface ViewState {
  type: 'main' | 'profile' | 'hashtag' | 'network' | 'groups';
  userId?: string;
  hashtagName?: string;
  initialChatUserId?: string;
  returnEventId?: string;
}

// Returns true when the recorded birthdate makes the user under 18.
// (Legacy path: some accounts were verified with a real date of birth before we
// switched to the is_adult yes/no bucket.)
function isUnderEighteen(birthdate?: string | null): boolean {
  if (!birthdate) return false;
  const dob = new Date(`${birthdate}T00:00:00`);
  if (isNaN(dob.getTime())) return false;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
  return age < 18;
}

// Whether a signed-in user should get the restricted, read-only under-18 view.
// Prefers the is_adult bucket (from the gate); falls back to a legacy birthdate.
// `justAnswered` reflects the choice made this session before the profile
// refetches.
function signedInIsMinor(
  profile: { is_adult?: boolean | null; birthdate?: string | null },
  justAnswered: boolean | null
): boolean {
  if (justAnswered !== null) return !justAnswered;
  if (profile.is_adult === true) return false;
  if (profile.is_adult === false) return true;
  return isUnderEighteen(profile.birthdate);
}

function App() {
  // Skip the marketing landing on native — users already installed the app.
  const [showLanding, setShowLanding] = useState(() => !Capacitor.isNativePlatform());
  const [activeTab, setActiveTab] = useState<TabType>('topics');
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [groupJoinCode, setGroupJoinCode] = useState<string | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [showSuccessPage, setShowSuccessPage] = useState(false);
  // Under-18 view is Topics-only, but can also browse the physical-cards Shop
  // (a physical product — no age concern). UGC stays gated.
  const [minorTab, setMinorTab] = useState<'deck' | 'shop'>('deck');
  const [viewState, setViewState] = useState<ViewState>({ type: 'main' });
  const [focusedTopicId, setFocusedTopicId] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [openCreatePostRequest, setOpenCreatePostRequest] = useState(0);
  // Age bucket the signed-in user just chose in the gate, used to route minors
  // immediately (before the profile row refetches). null = not answered yet.
  const [selfIsAdult, setSelfIsAdult] = useState<boolean | null>(null);
  const [citySaved, setCitySaved] = useState(false);
  // Guest (never signed in) age bucket. Age is the only thing we require of a
  // guest before they can browse; persisted locally so we ask once.
  const [guestIsAdult, setGuestIsAdult] = useState<boolean | null>(() => {
    try {
      const v = localStorage.getItem(GUEST_ADULT_KEY);
      return v === null ? null : v === 'yes';
    } catch { return null; }
  });
  // Settings modal, reachable from the under-18 restricted view.
  const [showSettings, setShowSettings] = useState(false);
  const { loading, user, profile, signOut } = useAuth();
  useOAuthDeepLink();
  useUniversalLinks();
  const { theme } = useTheme();
  const { totalUnread: unreadMessages } = useDirectMessages();
  const { unreadCount: unreadNotifications } = useNotifications();

  useEffect(() => {
    document.documentElement.classList.remove('light', 'dark');
    document.documentElement.classList.add(theme);
  }, [theme]);

  // Skip landing page on reload if the user is already signed in,
  // unless they're explicitly visiting /shop or /event/...
  useEffect(() => {
    if (!loading && user) {
      const path = window.location.pathname;
      const isDeepLink = path.startsWith('/shop') || path.startsWith('/event/');
      if (!isDeepLink) {
        setShowLanding(false);
      }
      // Close the auth modal once signed in. The Google in-app flow completes
      // via the OAuth deep-link handler, which doesn't call the modal's
      // onSuccess, so close it here as a catch-all.
      setShowAuthModal(false);
    }
  }, [loading, user]);

  // Deep link: /delete-account opens the in-app Settings (where account & data
  // deletion lives), so the store "delete your data" URL points straight at the
  // feature. Signed-out visitors land in the app and can sign in to proceed.
  useEffect(() => {
    if (loading) return;
    if (window.location.pathname.replace(/\/$/, '') === '/delete-account') {
      setShowLanding(false);
      setShowSettings(true);
    }
  }, [loading]);

  // On sign-out (was signed in → now null), send the user back to the welcome
  // page and reset navigation, rather than leaving them on a now-empty logged-in
  // screen. Guard on the transition so guest browsing (never signed in) is
  // unaffected.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (loading) return;
    if (user) {
      wasSignedIn.current = true;
    } else if (wasSignedIn.current) {
      wasSignedIn.current = false;
      if (!Capacitor.isNativePlatform()) setShowLanding(true);
      setActiveTab('topics');
      setActiveEventId(null);
      setActiveGroupId(null);
      setViewState({ type: 'main' });
      setShowSuccessPage(false);
    }
  }, [loading, user]);

  useEffect(() => {
    if (!user || !profile) {
      setShowOnboarding(false);
      return;
    }
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(`wny_onboarding_done_${user.id}`) === '1';
    } catch {
      dismissed = false;
    }
    const profileIsBlank = !profile.avatar_url && !profile.bio;
    if (!dismissed && profileIsBlank) {
      setShowOnboarding(true);
    } else {
      setShowOnboarding(false);
    }
  }, [user, profile]);

  useEffect(() => {
    const applyPathState = () => {
      const path = window.location.pathname;

      // Compact invite links: /e/{short_code}. Resolve the slug to the event
      // (and its invite code), rewrite to the canonical /event/{id}?invite=…
      // URL, then fall through the normal event-loading path.
      const shortMatch = path.match(/^\/e\/([^/]+)$/);
      if (shortMatch) {
        setShowLanding(false);
        setShowSuccessPage(false);
        setActiveTab('locations');
        supabase
          .rpc('resolve_event_short_code', { p_code: decodeURIComponent(shortMatch[1]) })
          .then(({ data }) => {
            const row = Array.isArray(data) ? data[0] : data;
            if (!row?.event_id) return;
            const canonical = new URL(`/event/${row.event_id}`, window.location.origin);
            if (row.invite_code) canonical.searchParams.set('invite', row.invite_code);
            window.history.replaceState({}, '', canonical.pathname + canonical.search);
            setActiveEventId(row.event_id);
          });
        return;
      }

      const eventMatch = path.match(/^\/event\/([^/]+)$/);
      if (eventMatch) {
        setShowLanding(false);
        setShowSuccessPage(false);
        setActiveTab('locations');
        setActiveEventId(decodeURIComponent(eventMatch[1]));
        return;
      }

      const groupMatch = path.match(/^\/group\/([^/]+)$/);
      if (groupMatch) {
        setShowLanding(false);
        setShowSuccessPage(false);
        setActiveGroupId(decodeURIComponent(groupMatch[1]));
        setGroupJoinCode(new URLSearchParams(window.location.search).get('join'));
        return;
      }

      setActiveEventId(null);
      setActiveGroupId(null);

      if (path === '/shop/success') {
        setShowLanding(false);
        setShowSuccessPage(true);
      } else if (path === '/shop') {
        setShowLanding(false);
        setShowSuccessPage(false);
        setActiveTab('shop');
      } else {
        setShowSuccessPage(false);
      }
    };

    applyPathState();
    window.addEventListener('popstate', applyPathState);
    return () => window.removeEventListener('popstate', applyPathState);
  }, []);

  const focusTopicById = (topicId: string) => {
    setShowLanding(false);
    setShowSuccessPage(false);
    setActiveTab('topics');
    setViewState({ type: 'main' });
    setFocusedTopicId(topicId);
  };

  const handleEnterApp = () => {
    setShowLanding(false);
  };

  // Flip the current visitor's age bucket to 18+ (from the under-18 view).
  const switchToAdult = async () => {
    if (user) {
      setSelfIsAdult(true);
      try { await supabase.from('users').update({ is_adult: true }).eq('id', user.id); } catch { /* best effort */ }
    } else {
      try { localStorage.setItem(GUEST_ADULT_KEY, 'yes'); } catch { /* ignore */ }
      setGuestIsAdult(true);
    }
  };

  // Restricted, read-only "card deck only" view for under-18 visitors (guest or
  // signed-in). A slim header lets them go home, open settings, or — if they
  // answered wrong — switch to the full 18+ experience.
  const renderMinorView = () => (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 transition-colors">
      <header
        className="sticky top-0 z-20 flex items-center justify-between gap-2 px-4 py-2.5 bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm border-b border-gray-200 dark:border-gray-700"
        style={{ paddingTop: 'calc(0.625rem + env(safe-area-inset-top))' }}
      >
        <button
          onClick={() => setShowLanding(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
        >
          <Home className="w-4 h-4" /> Home
        </button>
        {/* Deck / Shop toggle — the Shop sells the physical card game only. */}
        <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 rounded-full p-0.5 text-sm font-medium">
          <button
            onClick={() => setMinorTab('deck')}
            className={`px-3 py-1.5 rounded-full transition-colors ${minorTab === 'deck' ? 'bg-white dark:bg-gray-700 shadow-sm text-blue-600 dark:text-blue-400' : 'text-gray-600 dark:text-gray-300'}`}
          >
            Deck
          </button>
          <button
            onClick={() => setMinorTab('shop')}
            className={`px-3 py-1.5 rounded-full transition-colors ${minorTab === 'shop' ? 'bg-white dark:bg-gray-700 shadow-sm text-blue-600 dark:text-blue-400' : 'text-gray-600 dark:text-gray-300'}`}
          >
            Shop
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={switchToAdult}
            className="px-3 py-1.5 rounded-full text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors"
          >
            I'm 18+
          </button>
          <button
            onClick={() => setShowSettings(true)}
            aria-label="Settings"
            className="p-2 rounded-full text-gray-500 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <SettingsIcon className="w-5 h-5" />
          </button>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="focus:outline-none"
        style={{ paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}
      >
        {minorTab === 'shop' ? (
          <Suspense fallback={loadingFallback}>
            <ShopPage />
          </Suspense>
        ) : (
          <TopicsView
            readOnly
            focusTopicId={focusedTopicId}
            onFocusedTopicHandled={() => setFocusedTopicId(null)}
          />
        )}
      </main>
      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        onShowLanding={() => { setShowSettings(false); setShowLanding(true); }}
      />
    </div>
  );

  const handlePreOrder = () => {
    setShowLanding(false);
    setActiveTab('shop');
  };

  const handleViewEvents = () => {
    setShowLanding(false);
    // Clear any lingering viewState (e.g. 'network' after visiting Community),
    // otherwise its render guard intercepts and the tab switch is ignored.
    setViewState({ type: 'main' });
    setActiveTab('locations');
  };

  const handleBackToShop = () => {
    setShowSuccessPage(false);
    setActiveTab('shop');
    window.history.pushState({}, '', '/shop');
  };

  const handleBackToHome = () => {
    setShowSuccessPage(false);
    setActiveTab('topics');
    window.history.pushState({}, '', '/');
  };

  const handleOpenEvent = (eventId: string) => {
    setShowLanding(false);
    setShowSuccessPage(false);
    setViewState({ type: 'main' });
    setActiveTab('locations');
    setActiveEventId(eventId);
    window.history.pushState({}, '', `/event/${eventId}`);
    // The event view is a full-flow page, not a fixed overlay, so reset the
    // scroll position — otherwise it opens mid-page at the previous scroll.
    window.scrollTo(0, 0);
  };

  const handleCloseEvent = () => {
    setActiveEventId(null);
    setShowLanding(false);
    setActiveTab('locations');
    if (window.location.pathname.startsWith('/event/')) {
      window.history.pushState({}, '', '/');
    }
    // Return to the top of the locations view instead of wherever the event
    // page happened to be scrolled.
    window.scrollTo(0, 0);
  };

  const handleOpenGroup = (groupId: string) => {
    setShowLanding(false);
    setShowSuccessPage(false);
    setViewState({ type: 'main' });
    setActiveGroupId(groupId);
    window.history.pushState({}, '', `/group/${groupId}`);
    window.scrollTo(0, 0);
  };

  const handleCloseGroup = () => {
    setActiveGroupId(null);
    setGroupJoinCode(null);
    if (window.location.pathname.startsWith('/group/')) {
      window.history.pushState({}, '', '/');
    }
    setViewState({ type: 'groups' });
  };

  const handleViewGroups = () => {
    setActiveGroupId(null);
    setViewState({ type: 'groups' });
  };

  const handleViewProfile = (userId: string) => {
    const fromEventId = activeEventId;
    setViewState({ type: 'profile', userId, returnEventId: fromEventId ?? undefined });
    if (fromEventId) setActiveEventId(null);
  };

  const handleBackFromProfile = () => {
    if (viewState.returnEventId) {
      const eventId = viewState.returnEventId;
      setViewState({ type: 'main' });
      setActiveEventId(eventId);
    } else {
      setViewState({ type: 'main' });
    }
  };

  const handleViewHashtag = (hashtagName: string) => {
    setViewState({ type: 'hashtag', hashtagName });
  };

  const handleBackToMain = () => {
    setViewState({ type: 'main' });
  };

  // Push notifications: capture device token + route on tap.
  useDevicePush({
    onNotificationOpened: (data) => {
      const eventId = typeof data?.event_id === 'string' ? data.event_id : null;
      const groupId = typeof data?.group_id === 'string' ? data.group_id : null;
      const topicId = typeof data?.topic_id === 'string' ? data.topic_id : null;
      const conversationId = typeof data?.conversation_id === 'string' ? data.conversation_id : null;
      const userId = typeof data?.user_id === 'string' ? data.user_id : null;
      if (eventId) {
        handleOpenEvent(eventId);
      } else if (groupId) {
        handleOpenGroup(groupId);
      } else if (topicId) {
        focusTopicById(topicId);
      } else if (conversationId) {
        setActiveTab('messages');
      } else if (userId) {
        setViewState({ type: 'profile', userId });
      } else {
        setActiveTab('notifications');
      }
    },
  });

  const handleStartChat = (userId: string) => {
    setViewState({ type: 'main', initialChatUserId: userId });
    setActiveTab('messages');
  };

  const handleViewTopic = (topic: Topic) => {
    focusTopicById(topic.id);
  };

  const handleViewNetwork = () => {
    setViewState({ type: 'network' });
  };

  const loadingFallback = (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
      <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600" aria-hidden="true" />
    </div>
  );

  if (loading) {
    return (
      <div
        className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center transition-colors"
        role="status"
        aria-label="Loading application"
      >
        <div className="text-center">
          <div
            className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"
            aria-hidden="true"
          />
          <p className="text-gray-600 dark:text-gray-400">Loading Worship N Yaps...</p>
        </div>
      </div>
    );
  }

  // Suspended (banned) users can't use the app. Server-side triggers already
  // block them from posting; this shows them why and offers a sign-out.
  if (user && profile?.banned_at) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <div className="w-14 h-14 rounded-2xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center mx-auto mb-4">
            <span className="text-2xl">🚫</span>
          </div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Account suspended</h1>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-2">
            Your account has been suspended for violating our Community Guidelines.
          </p>
          {profile.banned_reason && (
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Reason: {profile.banned_reason}</p>
          )}
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-6">
            If you believe this is a mistake, contact{' '}
            <a href="mailto:worshipnyaps@gmail.com" className="text-blue-600 dark:text-blue-400 hover:underline">worshipnyaps@gmail.com</a>.
          </p>
          <button
            onClick={() => signOut()}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-sm"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // Age verification gate: any signed-in user whose age bucket we don't know
  // yet must answer whether they're 18 or older before using the app. Users
  // with a legacy recorded birthdate are already verified and skip this.
  if (user && profile && profile.is_adult == null && !profile.birthdate && selfIsAdult === null) {
    return (
      <AgeGate
        onVerified={(isAdult) => setSelfIsAdult(isAdult)}
      />
    );
  }

  // Location gate: city is mandatory for every account. Email signup collects
  // it, but social sign-in skips the profile step, so require it here for any
  // signed-in user still missing a city. `citySaved` lets the just-saved
  // session proceed before the profile row is refetched.
  if (user && profile && !profile.city && !citySaved) {
    return <CityGate onSaved={() => setCitySaved(true)} />;
  }

  // Under-18 restricted mode: signed-in minors get a read-only, Topics-only
  // experience — they can read the cards and shuffle the deck, but cannot
  // post, comment, message, or reach events / community / shop. This gate is
  // placed before the event/group/other view branches so those are
  // unreachable even via deep links. It yields to `showLanding` so the in-view
  // "Home" button can surface the welcome page.
  if (user && profile && !showLanding && signedInIsMinor(profile, selfIsAdult)) {
    return renderMinorView();
  }

  if (showSuccessPage) {
    return (
      <Suspense fallback={loadingFallback}>
        <SuccessPage onBackToShop={handleBackToShop} onBackToHome={handleBackToHome} />
      </Suspense>
    );
  }

  if (showLanding) {
    return (
      <>
      {/* Pad the bottom so the fixed tab bar never covers the last section. */}
      <div style={{ paddingBottom: 'calc(5rem + env(safe-area-inset-bottom))' }}>
        <LandingPage
          onEnter={handleEnterApp}
          onPreOrder={handlePreOrder}
          onViewEvents={handleViewEvents}
          onViewTopics={() => {
            setActiveTab('topics');
            // Reset viewState so a prior 'network'/'groups' guard doesn't keep
            // rendering that view instead of the Topics feed.
            setViewState({ type: 'main' });
            setShowLanding(false);
          }}
          onViewCommunity={() => {
            setShowLanding(false);
            setViewState({ type: 'network' });
          }}
          onViewGroups={() => {
            setShowLanding(false);
            setActiveGroupId(null);
            setViewState({ type: 'groups' });
          }}
          onViewTopicOfDay={(topicId) => focusTopicById(topicId)}
          onCreateAccount={() => {
            setAuthMode('signup');
            setShowLanding(false);
            setShowAuthModal(true);
          }}
          onLogin={() => {
            setAuthMode('login');
            setShowLanding(false);
            setShowAuthModal(true);
          }}
        />
      </div>

      {/* Tab bar on the landing/home page too, so the main areas are one tap
          away. Nothing is highlighted since the landing isn't itself a tab. */}
      <BottomNavigation
        activeTab={'notifications'}
        onTabChange={(tab) => {
          if (tab === 'network') { setShowLanding(false); setViewState({ type: 'network' }); return; }
          setActiveTab(tab);
          setShowLanding(false);
        }}
        unreadMessages={unreadMessages}
        unreadNotifications={unreadNotifications}
      />

      {/* Install nudge sits just above the tab bar so they don't overlap. */}
      <InstallAppBanner raised />
      </>
    );
  }

  // Guest age gate: an unauthenticated visitor must answer whether they're 18+
  // once before browsing any content — age is the only thing we ask of guests.
  // Signing in / up has its own age + terms flow, so let the auth modal through.
  if (!user && guestIsAdult === null && !showAuthModal) {
    return (
      <AgeGate
        mode="guest"
        onVerified={(isAdult) => setGuestIsAdult(isAdult)}
      />
    );
  }

  // Under-18 guests get the same read-only, Topics-only experience as signed-in
  // minors — no posting, messaging, events, community, or shop, even via a deep
  // link. (The Home button sets showLanding, handled by the branch above.)
  if (!user && guestIsAdult === false) {
    return renderMinorView();
  }

  if (activeEventId) {
    return (
      <Suspense fallback={loadingFallback}>
        <EventDetailView
          eventId={activeEventId}
          onBack={handleCloseEvent}
          onOpenEvent={handleOpenEvent}
          onViewProfile={handleViewProfile}
          onViewTopic={(topicId) => { setActiveEventId(null); focusTopicById(topicId); }}
          onRequireAuth={() => { setAuthMode('signup'); setShowAuthModal(true); }}
        />
        {/* This branch returns early (before the main layout that hosts the
            AuthModal), so mount it here too — needed by the team-join flow. */}
        <AuthModal
          isOpen={showAuthModal}
          onClose={() => { setShowAuthModal(false); setAuthMode('login'); }}
          initialMode={authMode}
        />
      </Suspense>
    );
  }

  if (activeGroupId) {
    return (
      <Suspense fallback={loadingFallback}>
        <GroupDetailView
          groupId={activeGroupId}
          joinCode={groupJoinCode}
          onBack={handleCloseGroup}
          onViewProfile={handleViewProfile}
          onOpenEvent={handleOpenEvent}
          onRequireAuth={() => { setAuthMode('signup'); setShowAuthModal(true); }}
        />
        <AuthModal
          isOpen={showAuthModal}
          onClose={() => { setShowAuthModal(false); setAuthMode('login'); }}
          initialMode={authMode}
        />
      </Suspense>
    );
  }

  if (viewState.type === 'groups') {
    return (
      <Suspense fallback={loadingFallback}>
        <GroupsView onBack={handleBackToMain} onOpenGroup={handleOpenGroup} />
      </Suspense>
    );
  }

  if (viewState.type === 'profile' && viewState.userId) {
    return (
      <ProfilePage
        userId={viewState.userId}
        onBack={handleBackFromProfile}
        onStartChat={handleStartChat}
        onViewTopic={handleViewTopic}
        onOpenEvent={handleOpenEvent}
        onViewProfile={handleViewProfile}
      />
    );
  }

  if (viewState.type === 'hashtag' && viewState.hashtagName) {
    return (
      <HashtagPage
        hashtagName={viewState.hashtagName}
        onBack={handleBackToMain}
        onViewTopic={handleViewTopic}
        onViewProfile={handleViewProfile}
      />
    );
  }

  if (viewState.type === 'network') {
    return (
      <>
        <Header
          onShowAuth={() => setShowAuthModal(true)}
          onViewProfile={user ? () => handleViewProfile(user.id) : undefined}
          onViewNotifications={() => setActiveTab('notifications')}
          onViewNetwork={handleViewNetwork}
          onShowLanding={() => setShowLanding(true)}
          unreadNotifications={unreadNotifications}
        />
        <main style={{ paddingBottom: 'calc(5rem + env(safe-area-inset-bottom))' }}>
          <CommunityView
            onViewProfile={handleViewProfile}
            onStartChat={handleStartChat}
            onViewGroups={handleViewGroups}
          />
        </main>
        <BottomNavigation
          activeTab="network"
          onTabChange={(tab) => {
            if (tab === 'network') return; // already here
            setActiveTab(tab);
            setViewState({ type: 'main' });
          }}
          unreadMessages={unreadMessages}
          unreadNotifications={unreadNotifications}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 transition-colors">
      <SkipLinks
        links={[
          { id: 'main-content', label: 'Skip to main content' },
          { id: 'main-navigation', label: 'Skip to navigation' },
        ]}
      />

      <Header
        onShowAuth={() => setShowAuthModal(true)}
        onViewProfile={user ? () => handleViewProfile(user.id) : undefined}
        onViewNotifications={() => setActiveTab('notifications')}
        onViewNetwork={handleViewNetwork}
        onShowLanding={() => setShowLanding(true)}
        unreadNotifications={unreadNotifications}
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="focus:outline-none"
        style={{ paddingBottom: 'calc(5rem + env(safe-area-inset-bottom))' }}
      >
        {activeTab === 'topics' && (
          <TopicsView
            onViewProfile={handleViewProfile}
            focusTopicId={focusedTopicId}
            onFocusedTopicHandled={() => setFocusedTopicId(null)}
            openCreateRequest={openCreatePostRequest}
            onOpenEvent={handleOpenEvent}
            onOpenShop={() => setActiveTab('shop')}
          />
        )}
        {activeTab === 'search' && (
          <SearchPage
            onViewProfile={handleViewProfile}
            onViewTopic={handleViewTopic}
            onViewHashtag={handleViewHashtag}
            onStartChat={handleStartChat}
          />
        )}
        {activeTab === 'locations' && (
          <Suspense fallback={loadingFallback}>
            <LocationsView onOpenEvent={handleOpenEvent} />
          </Suspense>
        )}
        {activeTab === 'messages' && (
          <div
            className="fixed left-0 right-0 z-10"
            style={{
              top: 'calc(4rem + env(safe-area-inset-top))',
              bottom: 'calc(4rem + env(safe-area-inset-bottom))',
            }}
          >
            <MessagesView
              onBack={() => setActiveTab('topics')}
              initialUserId={viewState.initialChatUserId}
              onViewProfile={handleViewProfile}
            />
          </div>
        )}
        {activeTab === 'notifications' && (
          <NotificationsPage
            onViewProfile={handleViewProfile}
            onViewTopic={(topicId) => focusTopicById(topicId)}
            onViewEvent={handleOpenEvent}
          />
        )}
        {activeTab === 'shop' && (
          <Suspense fallback={loadingFallback}>
            <ShopPage />
          </Suspense>
        )}
      </main>

      <BottomNavigation
        activeTab={activeTab}
        onTabChange={(tab) => {
          // Community lives in its own full-screen view (CommunityView), not a
          // main-area tab, so route it through viewState instead of activeTab.
          if (tab === 'network') { setViewState({ type: 'network' }); return; }
          setActiveTab(tab);
          if (viewState.initialChatUserId && tab !== 'messages') {
            setViewState({ type: 'main' });
          }
        }}
        unreadMessages={unreadMessages}
        unreadNotifications={unreadNotifications}
      />

      {/* Native AdMob banner, pinned above the tab bar (no-ops on web; only
          adults reach this view — minors early-return above). */}
      <AdBanner />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => { setShowAuthModal(false); setAuthMode('login'); }}
        initialMode={authMode}
      />

      {showOnboarding && (
        <OnboardingFlow
          onComplete={() => {
            setShowOnboarding(false);
            if (user) {
              setShowLanding(false);
              setViewState({ type: 'profile', userId: user.id });
            }
          }}
          onCreatePost={() => {
            setActiveTab('topics');
            setOpenCreatePostRequest(n => n + 1);
          }}
          onBrowseEvents={() => setActiveTab('locations')}
        />
      )}
    </div>
  );
}

export default App;
