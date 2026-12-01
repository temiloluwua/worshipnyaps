import React, { useState, useEffect, useRef, useMemo } from 'react';
import { geocodeCity, distanceKm, Coords } from '../../lib/cityGeo';
import { Heart, MessageCircle, Share2, Search, Plus, Sparkles, Users, Star, Shuffle, Lightbulb, ClipboardList, Spade, CalendarDays, ShoppingCart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useTopics } from '../../hooks/useTopics';
import { useCommunityPosts } from '../../hooks/useCommunityPosts';
import { useAuth } from '../../hooks/useAuth';
import { useLikes } from '../../hooks/useLikes';
import { useBookmarks } from '../../hooks/useBookmarks';
import { useConnections } from '../../hooks/useConnections';
import { useReposts, Repost } from '../../hooks/useReposts';
import { RepostCard } from '../social/RepostCard';
import { useFollows } from '../../hooks/useFollows';
import { discussionTopics } from '../../data/topics';
import { TopicCard } from './TopicCard';
import { CreateTopicModal } from './CreateTopicModal';
import { EditTopicModal } from './EditTopicModal';
import { TopicOfTheDayCard } from './TopicOfTheDayCard';
import { TopicDetailModal } from './TopicDetailModal';
import { CommunityPollCard } from './CommunityPollCard';
import { EventShareChip } from './EventShareChip';
import { RequestTopicModal } from './RequestTopicModal';
import { AdminTopicReviewPanel } from './AdminTopicReviewPanel';
import { DailyTopicScheduler } from './DailyTopicScheduler';
import { useDailyTopics } from '../../hooks/useDailyTopics';
import { AuthModal } from '../auth/AuthModal';
import { ShareModal } from '../social/ShareModal';
import { NearbyEventsRail } from './NearbyEventsRail';
import { BuyCardGameModal } from '../shop/BuyCardGameModal';
import { stripeProducts } from '../../stripe-config';
import { Topic, CommunityCategory } from '../../lib/supabase';
import toast from 'react-hot-toast';

type CommunitySub = 'all' | CommunityCategory;

const DEFAULT_VISIBLE_TOPICS = 6;
const TOPIC_REFRESH_TICK_MS = 1000;

// How far "Local" reaches — includes nearby cities and towns, not just an
// exact city-name match.
const LOCAL_RADIUS_KM = 100;

// City is a free-text field, so "Calgary", "calgary ", and "Calgary, AB" must
// all be treated as the same place. Normalize to the part before the first
// comma, lowercased with collapsed whitespace, so the Local feed actually
// matches people in the same city.
const normalizeCity = (city?: string | null): string =>
  (city || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const formatTimeUntilNextTopic = () => {
  const now = new Date();
  const nextRefresh = new Date(now);
  nextRefresh.setHours(24, 0, 0, 0);
  const diffMs = Math.max(nextRefresh.getTime() - now.getTime(), 0);

  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

const sanitizeTopic = (topic: any) => {
  const title = typeof topic.title === 'string' ? topic.title.trim() : '';
  const content = typeof topic.content === 'string' ? topic.content.trim() : '';
  const category = typeof topic.category === 'string' ? topic.category.trim() : '';
  const tags = Array.isArray(topic.tags)
    ? topic.tags.filter((tag: any) => typeof tag === 'string' && tag.trim().length > 0)
    : [];
  const questions = Array.isArray(topic.questions)
    ? topic.questions.filter((question: any) => typeof question === 'string' && question.trim().length > 0)
    : [];
  const hasReadableContent = Boolean(title || content || questions.length || tags.length);
  const commentCount =
    typeof topic.comment_count === 'number'
      ? topic.comment_count
      : typeof topic.comments === 'number'
        ? topic.comments
        : Array.isArray(topic.comments)
          ? topic.comments.length
          : 0;

  if (!hasReadableContent) {
    return null;
  }

  return {
    ...topic,
    title: title || 'Untitled Topic',
    content,
    category: category || 'general',
    tags,
    questions,
    bibleReference: topic.bibleReference || topic.bible_reference || '',
    likes:
      typeof topic.likes === 'number'
        ? topic.likes
        : typeof topic.like_count === 'number'
          ? topic.like_count
          : 0,
    view_count:
      typeof topic.view_count === 'number'
        ? topic.view_count
        : typeof topic.views === 'number'
          ? topic.views
          : 0,
    commentCount,
    authorName: topic.authorName || topic.users?.name || 'Worship & Yapps',
  };
};

const isValidTopic = (
  topic: ReturnType<typeof sanitizeTopic>
): topic is NonNullable<ReturnType<typeof sanitizeTopic>> => Boolean(topic);

interface TopicsViewProps {
  onViewProfile?: (userId: string) => void;
  focusTopicId?: string | null;
  onFocusedTopicHandled?: () => void;
  openCreateRequest?: number;
  onOpenEvent?: (eventId: string) => void;
  // Opens the Shop tab (the card-game showcase). When absent, the promo falls
  // back to the region/buy modal directly.
  onOpenShop?: () => void;
  // Restricted mode for under-18 users: read cards and shuffle only.
  // Hides the Community tab, the "Request a card" action, and all
  // per-card interactions (like / comment / share / bookmark / edit).
  readOnly?: boolean;
}

export function TopicsView({
  onViewProfile,
  focusTopicId,
  onFocusedTopicHandled,
  openCreateRequest,
  onOpenEvent,
  onOpenShop,
  readOnly = false,
}: TopicsViewProps = {}) {
  const { user, profile } = useAuth();
  const { t } = useTranslation();
  const { topics, loading, incrementViewCount, fetchTopics } = useTopics();
  const { posts: communityPosts, fetchPosts: fetchCommunityPosts, toggleFeatured } = useCommunityPosts();
  const { isLiked, toggleLike, fetchLikeCounts, getLikeCount } = useLikes();
  const { isBookmarked, toggleBookmark } = useBookmarks();
  const { fetchReposts } = useReposts();
  const [reposts, setReposts] = useState<Repost[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [sharingTopic, setSharingTopic] = useState<Topic | null>(null);
  const [editingTopic, setEditingTopic] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'topics' | 'community'>('topics');
  // Search + community filters start collapsed to keep the deck header light;
  // scrolling up reveals them, scrolling down hides them again.
  const [showSearch, setShowSearch] = useState(false);
  const [randomTopic, setRandomTopic] = useState<Topic | null>(null);
  const [visibleCount, setVisibleCount] = useState(DEFAULT_VISIBLE_TOPICS);
  const lastScrollY = useRef(0);
  const [highlightedTopicId, setHighlightedTopicId] = useState<string | null>(null);
  // Value is unused in render; the setter ticks to force a re-render for the countdown.
  const [, setTopicRefreshCountdown] = useState(formatTimeUntilNextTopic);
  const [communitySub, setCommunitySub] = useState<CommunitySub>('all');
  const [cityCoords, setCityCoords] = useState<Record<string, Coords>>({});
  const [viewingTopic, setViewingTopic] = useState<any>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [showAdminReview, setShowAdminReview] = useState(false);
  const [showTopicScheduler, setShowTopicScheduler] = useState(false);
  const [showBuyModal, setShowBuyModal] = useState(false);
  const { todayTopicId, canonicalTotdId, fetchToday } = useDailyTopics();
  const [audienceFilter, setAudienceFilter] = useState<'friends' | 'local'>('friends');
  const { connections } = useConnections();
  const { followingIds } = useFollows();
  const isAdmin = profile?.role === 'admin';
  const isStaff = profile?.role === 'admin' || profile?.role === 'moderator';
  const myCity = normalizeCity(profile?.city);
  const friendIds = new Set((connections || []).map((c: any) => c.connected_user_id));

  const sanitizedSupabaseTopics = topics
    .map(sanitizeTopic)
    .filter(isValidTopic);
  const sanitizedSeedTopics = discussionTopics
    .map(sanitizeTopic)
    .filter(isValidTopic);

  // Pre-existing rows in `topics` may still carry topic_type='community' if
  // the backfill hasn't been run yet; filter them out so they don't bleed
  // into the Topics tab. After the migration runs they won't exist anyway.
  const displayTopicsSource = (
    sanitizedSupabaseTopics.length > 0 ? sanitizedSupabaseTopics : sanitizedSeedTopics
  ).filter((topic: any) => topic.topic_type !== 'community');

  const topicsFiltered = displayTopicsSource;

  // Adapt community_posts rows to the shape TopicCard / list-row code expects.
  const communityTopics = communityPosts
    .map((p) => sanitizeTopic({
      ...p,
      category: p.community_category || 'general',
      topic_type: 'community',
      bibleReference: p.bible_verse,
    }))
    .filter(isValidTopic);

  // Distinct set of cities in play (mine + every post author's), as a stable
  // string so the geocode effect only re-runs when the set actually changes.
  const localCitiesKey = useMemo(() => {
    const set = new Set<string>();
    if (myCity) set.add(myCity);
    for (const t of communityTopics) {
      const c = normalizeCity((t as any).users?.city);
      if (c) set.add(c);
    }
    return [...set].sort().join('|');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [communityTopics.length, myCity]);

  // Geocode those cities (cached) so the Local filter can measure distance and
  // include nearby towns. Only runs while the Local chip is active.
  useEffect(() => {
    if (activeTab !== 'community' || audienceFilter !== 'local') return;
    const cities = localCitiesKey ? localCitiesKey.split('|') : [];
    if (cities.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const c of cities) {
        const coords = await geocodeCity(c);
        if (cancelled) return;
        if (coords) setCityCoords((prev) => (prev[c] ? prev : { ...prev, [c]: coords }));
      }
    })();
    return () => { cancelled = true; };
  }, [activeTab, audienceFilter, localCitiesKey]);

  const topicOfDaySource =
    topics.length > 0
      ? [...topics].sort(
          (a, b) =>
            new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
        )
      : topicsFiltered;

  const getTopicOfTheDay = () => {
    if (topicOfDaySource.length === 0) return null;
    // The canonical server pick (get_topic_of_the_day) is the source of truth —
    // same topic on the home page and here. Match it in the loaded list.
    const canonical = canonicalTotdId
      ? topicOfDaySource.find((t) => t.id === canonicalTotdId)
      : null;
    if (canonical) return sanitizeTopic(canonical) || canonical;
    // Fallbacks until the RPC resolves: admin override, then date-hash.
    const override = todayTopicId
      ? topicOfDaySource.find((t) => t.id === todayTopicId)
      : null;
    if (override) return sanitizeTopic(override) || override;
    const today = new Date().toDateString();
    const dateHash = today.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const selectedIndex = dateHash % topicOfDaySource.length;
    const selectedTopic = topicOfDaySource[selectedIndex];
    return sanitizeTopic(selectedTopic) || selectedTopic;
  };

  const topicOfTheDay = getTopicOfTheDay();

  const pickRandomTopic = () => {
    const pool = topicsFiltered.length > 0 ? topicsFiltered : displayTopicsSource;
    if (pool.length === 0) {
      toast('No topics to shuffle yet — check back when there are more.');
      return;
    }
    const randomIndex = Math.floor(Math.random() * pool.length);
    handleViewTopic(pool[randomIndex]);
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const hasSearchQuery = normalizedQuery.length > 0;
  const shouldShowFeaturedCard = false;
  // Show today's pick at the top of the Topics tab whenever the user is
  // browsing the full feed (not searching, not category-filtering). Same
  // date hash as the landing page so both pages always agree.
  const showTopicOfTheDayCard = Boolean(
    topicOfTheDay && !hasSearchQuery && selectedCategory === 'all' && activeTab === 'topics'
  );

  const primaryTopics = topicsFiltered;
  const communityFiltered = communitySub === 'all'
    ? communityTopics
    // Posts with no stored community_category are displayed and styled as
    // 'general' (see the map above), so the filter must normalize the same
    // way — otherwise a null-category post shows as General yet disappears
    // when you tap the General tab, making type-sorting look broken.
    : communityTopics.filter((t: any) => (t.community_category || 'general') === communitySub);

  // Community tab respects the Friends / Local audience chip. The "Friends"
  // chip also includes anyone the user follows (one-way) — they only see
  // those authors' public posts, since the friends_only RLS gate already
  // blocks non-connections from seeing private content.
  const friendsOnlyFiltered = user ? communityFiltered.filter((t: any) => {
    const authorId = t.author_id || t.authorId;
    if (authorId === user.id) return true;
    if (audienceFilter === 'friends') {
      return friendIds.has(authorId) || followingIds.has(authorId);
    }
    // 'local' — show public posts from anyone in your city OR a nearby city/
    // town (within LOCAL_RADIUS_KM). If you haven't set a city we can't match,
    // so fall back to showing all rather than an empty feed.
    if (!myCity) return true;
    const authorCity = normalizeCity(t.users?.city || t.authorCity);
    if (!authorCity) return false;
    if (authorCity === myCity) return true;
    const me = cityCoords[myCity];
    const them = cityCoords[authorCity];
    if (me && them) return distanceKm(me, them) <= LOCAL_RADIUS_KM;
    // Coordinates not resolved yet — show same-city now; nearby towns appear
    // as geocoding fills in.
    return false;
  }) : communityFiltered;

  const currentFeedTopics = activeTab === 'topics' ? primaryTopics : friendsOnlyFiltered;

  const filteredTopics = currentFeedTopics.filter((topic) => {
    const title = (topic.title ?? '').toLowerCase();
    const content = (topic.content ?? '').toLowerCase();
    const tags = Array.isArray(topic.tags) ? (topic.tags as string[]) : [];

    const matchesSearch =
      title.includes(normalizedQuery) ||
      content.includes(normalizedQuery) ||
      tags.some((tag: string) => (tag ?? '').toLowerCase().includes(normalizedQuery));
    const matchesCategory = selectedCategory === 'all' || topic.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  // Daily seeded shuffle — everyone sees the same order today, and the
  // order rotates at midnight so the feed feels fresh every day.
  const dailySeed = (() => {
    const today = new Date();
    return today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  })();

  const seededRandom = (seed: number) => {
    // xmur3 → mulberry32 — deterministic, fast, good distribution
    let h = 2166136261 ^ seed;
    h = Math.imul(h ^ (h >>> 13), 2654435761);
    let t = (h + 0x6D2B79F5) | 0;
    return () => {
      t = (t + 0x6D2B79F5) | 0;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  };

  const displayTopics = (() => {
    if (hasSearchQuery || selectedCategory !== 'all') return filteredTopics;
    // The Community feed reads newest-first like any social feed. The Topics
    // deck, by contrast, uses a daily seeded shuffle so the card game feels
    // fresh each day.
    if (activeTab === 'community') {
      return [...filteredTopics].sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      );
    }
    const rng = seededRandom(dailySeed);
    const arr = [...filteredTopics];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  })();
  const visibleTopics = displayTopics.slice(0, visibleCount);

  // Community feed = posts + reposts interleaved newest-first, so reposts sit in
  // their true chronological place instead of being pinned above everything.
  // (The Topics tab has no reposts.)
  type FeedEntry =
    | { kind: 'post'; date: number; key: string; post: any }
    | { kind: 'repost'; date: number; key: string; repost: Repost };
  const communityEntries: FeedEntry[] = useMemo(() => {
    const postEntries: FeedEntry[] = displayTopics.map((p: any) => ({
      kind: 'post',
      date: new Date(p.created_at || 0).getTime(),
      key: `p_${p.id}`,
      post: p,
    }));
    const repostEntries: FeedEntry[] = reposts.map((rp) => ({
      kind: 'repost',
      date: new Date(rp.created_at || 0).getTime(),
      key: `r_${rp.id}`,
      repost: rp,
    }));
    return [...postEntries, ...repostEntries].sort((a, b) => b.date - a.date);
  }, [displayTopics, reposts]);
  const visibleCommunityEntries = communityEntries.slice(0, visibleCount);

  const hasMoreTopics =
    activeTab === 'community'
      ? communityEntries.length > visibleCommunityEntries.length
      : displayTopics.length > visibleTopics.length;

  useEffect(() => {
    setVisibleCount(DEFAULT_VISIBLE_TOPICS);
  }, [activeTab, selectedCategory, searchQuery, displayTopicsSource.length]);

  useEffect(() => {
    if (!shouldShowFeaturedCard && randomTopic) {
      setRandomTopic(null);
    }
  }, [shouldShowFeaturedCard, randomTopic]);

  useEffect(() => {
    const countdownTimer = window.setInterval(() => {
      setTopicRefreshCountdown(formatTimeUntilNextTopic());
    }, TOPIC_REFRESH_TICK_MS);

    return () => window.clearInterval(countdownTimer);
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;

      if (currentScrollY > lastScrollY.current && currentScrollY > 100) {
        setShowSearch(false);
      } else if (currentScrollY < lastScrollY.current) {
        setShowSearch(true);
      }
      lastScrollY.current = currentScrollY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Landing page category chips drop the desired community sub-tab in
  // sessionStorage before navigating into the app. Pick it up once on mount,
  // jump straight to the Community tab with that filter applied, then clear it.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('wny_initial_community_sub');
      if (!raw) return;
      sessionStorage.removeItem('wny_initial_community_sub');
      const valid: CommunitySub[] = ['all', 'prayer_point', 'testimony', 'bible_study', 'question', 'general', 'meme'];
      if ((valid as string[]).includes(raw)) {
        setActiveTab('community');
        setCommunitySub(raw as CommunitySub);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (readOnly) return;
    if (openCreateRequest && openCreateRequest > 0) {
      if (!user) {
        setShowAuthModal(true);
      } else {
        setActiveTab('community');
        setShowCreateModal(true);
      }
    }
  }, [openCreateRequest, user, readOnly]);

  useEffect(() => {
    if (topics.length > 0) {
      fetchLikeCounts('topic', topics.map(t => t.id));
    }
  }, [topics, fetchLikeCounts]);

  useEffect(() => {
    if (communityPosts.length > 0) {
      fetchLikeCounts('community_post', communityPosts.map(p => p.id));
    }
  }, [communityPosts, fetchLikeCounts]);

  // Load reposts/quotes for the community feed. Refetch when the community
  // posts refresh (e.g. after someone reposts and we re-pull the feed).
  useEffect(() => {
    let cancelled = false;
    fetchReposts().then((rows) => { if (!cancelled) setReposts(rows); });
    return () => { cancelled = true; };
  }, [fetchReposts, communityPosts.length]);

  useEffect(() => {
    if (!focusTopicId || typeof window === 'undefined' || typeof document === 'undefined') return;

    setActiveTab('topics');
    setSearchQuery('');
    setSelectedCategory('all');
    setRandomTopic(null);

    const topicIndex = topicsFiltered.findIndex((topic) => topic.id === focusTopicId);
    if (topicIndex !== -1) {
      setVisibleCount((prev) => Math.max(prev, topicIndex + 1));
    }

    setHighlightedTopicId(focusTopicId);

    const scrollTimeout = window.setTimeout(() => {
      const element = document.querySelector<HTMLElement>(`[data-topic-card="${focusTopicId}"]`);
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 350);

    const clearHighlight = window.setTimeout(() => {
      setHighlightedTopicId(null);
    }, 6000);

    onFocusedTopicHandled?.();

    return () => {
      clearTimeout(scrollTimeout);
      clearTimeout(clearHighlight);
    };
  }, [focusTopicId, topicsFiltered, onFocusedTopicHandled]);

  const currentLikeType: 'topic' | 'community_post' =
    activeTab === 'community' ? 'community_post' : 'topic';

  const handleLike = (id: string) => {
    if (user) {
      toggleLike(currentLikeType, id);
    } else {
      setShowAuthModal(true);
    }
  };

  const handleBookmark = (id: string) => {
    if (user) {
      toggleBookmark(id, currentLikeType);
    } else {
      setShowAuthModal(true);
    }
  };

  const handleShare = (topic: any) => {
    setSharingTopic(topic);
    setShowShareModal(true);
  };

  const handleEdit = (topic: any) => {
    if (!user) {
      setShowAuthModal(true);
      return;
    }

    const canEdit =
      topic.author_id === user.id || topic.authorId === user.id || profile?.role === 'admin';

    if (!canEdit) {
      toast.error('You can only edit your own topics');
      return;
    }

    setEditingTopic(topic);
    setShowEditModal(true);
  };

  const handleCreateTopic = () => {
    // Logged-out users can open the modal and fill it out — the auth gate
    // moves to submit time so people don't feel ambushed by a sign-in wall.
    setShowCreateModal(true);
  };

  const handleViewTopic = (topic: any) => {
    incrementViewCount(topic.id);
    setViewingTopic(topic);
    setShowDetailModal(true);
  };

  const handleRequestTopic = () => {
    if (!user) { setShowAuthModal(true); return; }
    setShowRequestModal(true);
  };

  const handleShowMoreTopics = () => {
    setVisibleCount((prev) => prev + DEFAULT_VISIBLE_TOPICS);
  };

  const communitySubTabs: { key: CommunitySub; label: string }[] = [
    { key: 'all', label: t('communityTabs.all') },
    { key: 'prayer_point', label: t('communityTabs.prayerPoints') },
    { key: 'testimony', label: t('communityTabs.testimonies') },
    { key: 'bible_study', label: t('communityTabs.bibleStudy') },
    { key: 'question', label: t('communityTabs.questions') },
    { key: 'general', label: t('communityTabs.general') },
    { key: 'meme', label: t('communityTabs.meme') },
  ];

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-2"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading topics...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto bg-gradient-to-br from-blue-50 via-purple-50 to-pink-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900 min-h-screen">
      <div
        className="sticky top-0 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700 z-20"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        {/* The title block shrinks as you scroll down (showSearch tracks
            scroll-up/at-top) so the sticky header tucks away and gives the
            cards more room; scrolling up brings it back. */}
        <div className={`px-4 transition-all duration-300 ${showSearch ? 'py-4' : 'py-2'}`}>
          <div className={`flex items-center justify-between transition-all duration-300 ${showSearch ? 'mb-4' : 'mb-2'}`}>
            <div className="min-w-0">
              <h1 className={`font-bold text-gray-900 dark:text-white flex items-center transition-all duration-300 ${showSearch ? 'text-2xl' : 'text-lg'}`}>
                {activeTab === 'topics' ? (
                  <>
                    <Spade className={`mr-2 text-blue-600 dark:text-blue-400 transition-all duration-300 ${showSearch ? 'w-6 h-6' : 'w-5 h-5'}`} />
                    {t('topics.theDeck')}
                  </>
                ) : (
                  <>
                    <Users className={`mr-2 text-blue-500 transition-all duration-300 ${showSearch ? 'w-6 h-6' : 'w-5 h-5'}`} />
                    {t('topics.communityFeed')}
                  </>
                )}
              </h1>
              <p className={`text-gray-600 dark:text-gray-400 text-sm overflow-hidden transition-all duration-300 ${showSearch ? 'max-h-10 opacity-100 mt-0' : 'max-h-0 opacity-0'}`}>
                {activeTab === 'topics'
                  ? 'Draw a card and start a real conversation'
                  : 'Share your thoughts and questions with the community'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {activeTab === 'topics' && isAdmin && (
                <button
                  onClick={() => setShowTopicScheduler(true)}
                  className="bg-gradient-to-r from-amber-500 to-orange-500 text-white p-2 rounded-full hover:from-amber-600 hover:to-orange-600 transition-all shadow-lg"
                  aria-label="Schedule the Topic of the Day"
                  title="Schedule the Topic of the Day"
                >
                  <CalendarDays className="w-5 h-5" />
                </button>
              )}
              {activeTab === 'topics' && isStaff && (
                <button
                  onClick={() => setShowAdminReview(true)}
                  className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white p-2 rounded-full hover:from-blue-600 hover:to-cyan-600 transition-all shadow-lg"
                  aria-label={t('adminReview.title')}
                  title={t('adminReview.title')}
                >
                  <ClipboardList className="w-5 h-5" />
                </button>
              )}
              {activeTab === 'community' && (
                <button
                  onClick={handleCreateTopic}
                  className="bg-gradient-to-r from-blue-600 to-teal-600 text-white p-2 rounded-full hover:from-blue-700 hover:to-teal-700 transition-all shadow-lg"
                  aria-label="Create new post"
                >
                  <Plus className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex space-x-2 mb-4 bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
            <button
              onClick={() => {
                setActiveTab('topics');
                setSearchQuery('');
                setSelectedCategory('all');
              }}
              className={`flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                activeTab === 'topics'
                  ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-gray-600 dark:text-gray-400'
              }`}
            >
              <Spade className="w-4 h-4 inline mr-1" />
              {t('topics.deck')}
            </button>
            {!readOnly && (
              <button
                onClick={() => {
                  setActiveTab('community');
                  setSearchQuery('');
                  setSelectedCategory('all');
                }}
                className={`flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                  activeTab === 'community'
                    ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-gray-600 dark:text-gray-400'
                }`}
              >
                <Users className="w-4 h-4 inline mr-1" />
                {t('topics.community')}
              </button>
            )}
          </div>

          {/* Search collapses on scroll-down and reveals on scroll-up to keep
              the header light; the deck actions below always stay put. Hidden
              entirely in read-only mode (under-18 "card game only" view). */}
          {!readOnly && (
            <div className={`overflow-hidden transition-all duration-300 ease-in-out ${showSearch ? 'max-h-24 opacity-100 mb-4' : 'max-h-0 opacity-0 mb-0'}`}>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                <input
                  type="text"
                  placeholder={t('topics.searchPlaceholder')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm shadow-sm text-gray-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {/* Deck controls — the two signature card-game actions, made
              unmissable: draw a random card, or ask us to add a new one. */}
          {activeTab === 'topics' && (
            <div className={`grid ${readOnly ? 'grid-cols-1' : 'grid-cols-2'} gap-2 mb-4`}>
              <button
                onClick={pickRandomTopic}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white font-bold shadow-lg hover:from-amber-600 hover:to-orange-600 active:scale-[0.98] transition-all"
              >
                <Shuffle className="w-5 h-5" />
                {t('topics.shuffleDeck')}
              </button>
              {!readOnly && (
                <button
                  onClick={handleRequestTopic}
                  className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white dark:bg-gray-800 border-2 border-blue-600 dark:border-blue-400 text-blue-700 dark:text-blue-300 font-bold shadow-sm hover:bg-blue-50 dark:hover:bg-gray-700 active:scale-[0.98] transition-all whitespace-nowrap"
                >
                  <Lightbulb className="w-5 h-5 shrink-0" />
                  {t('topics.askQuestion')}
                </button>
              )}
            </div>
          )}

          {activeTab === 'community' && (
            <div className={`space-y-3 overflow-hidden transition-all duration-300 ease-in-out ${showSearch ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0'}`}>
              <div className="flex space-x-1 overflow-x-auto pb-3 scrollbar-hide">
                {communitySubTabs.map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setCommunitySub(tab.key)}
                    className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                      communitySub === tab.key
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="flex space-x-2">
                <button
                  onClick={() => setAudienceFilter('friends')}
                  className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    audienceFilter === 'friends'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
                  }`}
                >
                  Friends
                </button>
                <button
                  onClick={() => setAudienceFilter('local')}
                  className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    audienceFilter === 'local'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
                  }`}
                  title={myCity ? `Posts from people in ${profile?.city}` : 'Set your city in your profile'}
                >
                  {profile?.city || 'Local'}
                </button>
              </div>
            </div>
          )}

        </div>
      </div>

      {activeTab === 'topics' ? (
        <div className="p-4">
          {showTopicOfTheDayCard && topicOfTheDay && (
            <div className="mb-6">
              <div className="flex items-center gap-2 mb-3 px-1">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                  Topic of the Day
                </h2>
              </div>
              <TopicOfTheDayCard
                topic={{
                  ...topicOfTheDay,
                  likes: getLikeCount('topic', topicOfTheDay.id),
                }}
                isLiked={isLiked('topic', topicOfTheDay.id)}
                isBookmarked={isBookmarked(topicOfTheDay.id)}
                onLike={() => handleLike(topicOfTheDay.id)}
                onBookmark={() => handleBookmark(topicOfTheDay.id)}
                onShare={() => handleShare(topicOfTheDay)}
                onEdit={() => handleEdit(topicOfTheDay)}
                onView={() => handleViewTopic(topicOfTheDay)}
                frameTone="gold"
                readOnly={readOnly}
              />
            </div>
          )}

          {/* Physical card deck promo — sits right under the Topic of the Day
              so the home page nudges people toward the printed game. */}
          <div className="mb-6">
            <button
              type="button"
              onClick={() => (onOpenShop ? onOpenShop() : setShowBuyModal(true))}
              className="w-full flex items-center gap-4 p-4 rounded-2xl border border-blue-200 dark:border-blue-800/60 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 hover:shadow-md transition-shadow text-left"
            >
              <div className="flex-shrink-0 w-12 h-12 rounded-xl bg-blue-600 flex items-center justify-center">
                <Spade className="w-6 h-6 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-gray-900 dark:text-white">
                  Get the physical card game
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400">
                  70 cards for your table — a great gift for baptisms, graduations &amp; small groups.
                </div>
              </div>
              <span className="flex-shrink-0 inline-flex items-center gap-1.5 bg-blue-600 text-white px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap">
                <ShoppingCart className="w-4 h-4" />
                {stripeProducts[0] ? `$${stripeProducts[0].price}` : 'Shop'}
              </span>
            </button>
          </div>

          {visibleTopics.length > 0 ? (
            <div className="grid gap-6">
              {visibleTopics.map((topic, index) => {
                const isHighlighted = highlightedTopicId === topic.id;
                return (
                  <div
                    key={topic.id}
                    data-topic-card={topic.id}
                    className={`transform transition-all duration-300 hover:scale-[1.02] hover:-translate-y-1 relative ${
                      isHighlighted ? 'ring-4 ring-blue-400 dark:ring-blue-500 rounded-2xl shadow-2xl' : ''
                    }`}
                    style={{
                      animationDelay: `${index * 100}ms`,
                      animation: 'slideInUp 0.6s ease-out forwards',
                    }}
                  >
                    <TopicCard
                      topic={{
                        ...topic,
                        likes: getLikeCount('topic', topic.id)
                      }}
                      isLiked={isLiked('topic', topic.id)}
                      isBookmarked={isBookmarked(topic.id)}
                      onLike={() => handleLike(topic.id)}
                      onBookmark={() => handleBookmark(topic.id)}
                      onShare={() => handleShare(topic)}
                      onEdit={() => handleEdit(topic)}
                      onView={() => handleViewTopic(topic)}
                      onViewProfile={onViewProfile}
                      cardStyle="game"
                      readOnly={readOnly}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-16 px-6 max-w-md mx-auto">
              <Search className="w-12 h-12 mx-auto mb-4 text-gray-300 dark:text-gray-600" />
              <h3 className="text-base font-semibold text-gray-700 dark:text-gray-300 mb-2">No topics match your search</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">Try a different keyword or browse all topics.</p>
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
                >
                  Clear search
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="divide-y divide-gray-200 dark:divide-gray-700">
          <NearbyEventsRail onOpenEvent={onOpenEvent} />
          {visibleCommunityEntries.length > 0 ? (
            visibleCommunityEntries.map((entry) => {
              if (entry.kind === 'repost') {
                const rp = entry.repost;
                const orig: any = rp.original_topic;
                if (!orig) return null;
                const likeType: 'topic' | 'community_post' =
                  orig.topic_type === 'community' ? 'community_post' : 'topic';
                return (
                  <RepostCard
                    key={entry.key}
                    repost={rp}
                    isLiked={isLiked(likeType, orig.id)}
                    isBookmarked={isBookmarked(orig.id)}
                    onLike={() => { if (!user) { setShowAuthModal(true); return; } toggleLike(likeType, orig.id); }}
                    onBookmark={() => { if (!user) { setShowAuthModal(true); return; } toggleBookmark(orig.id, likeType); }}
                    onShare={() => handleShare(orig)}
                    onView={() => handleViewTopic(orig)}
                    onViewProfile={onViewProfile}
                  />
                );
              }
              const topic: any = entry.post;
              return (
              <div
                key={entry.key}
                className="p-4 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors cursor-pointer border-l-4 border-transparent hover:border-blue-500"
                onClick={() => handleViewTopic(topic)}
              >
                <div className="flex gap-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="font-semibold text-gray-900 dark:text-white">{topic.authorName}</span>
                      <span className="text-sm text-gray-500 dark:text-gray-400">@{topic.authorName?.toLowerCase().replace(/\s/g, '')}</span>
                      {topic.is_featured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[10px] font-semibold rounded-full uppercase tracking-wide">
                          <Sparkles className="w-3 h-3" /> Featured
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-gray-900 dark:text-white mb-2" style={{ fontFamily: 'Georgia, serif' }}>{topic.title}</h3>
                    <p className="text-gray-700 dark:text-gray-300 text-sm mb-3 line-clamp-3" style={{ fontFamily: 'Georgia, serif' }}>{topic.content || topic.description}</p>
                    {topic.image_url && (
                      <img
                        src={topic.image_url}
                        alt=""
                        loading="lazy"
                        className="w-full max-h-96 object-cover rounded-xl border border-gray-200 dark:border-gray-700 mb-3"
                      />
                    )}
                    {topic.tags && topic.tags.length > 0 && (
                      <div className="flex gap-1 mb-3 flex-wrap">
                        {topic.tags.slice(0, 3).map((tag: string) => (
                          <span key={tag} className="inline-block px-2 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-xs rounded-full">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                    {topic.event_id && (
                      <EventShareChip
                        eventId={topic.event_id}
                        needsHelp={topic.needs_help}
                        onOpenEvent={onOpenEvent}
                      />
                    )}
                    <CommunityPollCard
                      postId={topic.id}
                      authorId={topic.author_id || topic.authorId}
                      onOpenEvent={onOpenEvent}
                      onRequireAuth={() => setShowAuthModal(true)}
                    />
                    <div className="flex gap-6 text-xs text-gray-500 dark:text-gray-400">
                      {/* Prayer requests get a praying-hands react instead of a heart. */}
                      {topic.community_category === 'prayer_point' ? (
                        <button
                          onClick={(e) => { e.stopPropagation(); handleLike(topic.id); }}
                          className={`hover:text-amber-600 dark:hover:text-amber-400 transition-colors ${isLiked('community_post', topic.id) ? 'text-amber-600 dark:text-amber-400' : ''}`}
                          title={isLiked('community_post', topic.id) ? 'You prayed for this' : 'Praying for you'}
                        >
                          <span className="text-base inline-block mr-1 align-middle">🙏</span>
                          {getLikeCount('community_post', topic.id)}
                        </button>
                      ) : (
                        <button
                          onClick={(e) => { e.stopPropagation(); handleLike(topic.id); }}
                          className={`hover:text-blue-600 dark:hover:text-blue-400 transition-colors ${isLiked('community_post', topic.id) ? 'text-red-600 dark:text-red-400' : ''}`}
                        >
                          <Heart className={`w-4 h-4 inline mr-1 ${isLiked('community_post', topic.id) ? 'fill-current' : ''}`} />
                          {getLikeCount('community_post', topic.id)}
                        </button>
                      )}
                      <button
                        onClick={(e) => { e.stopPropagation(); handleBookmark(topic.id); }}
                        className={`hover:text-blue-600 dark:hover:text-blue-400 transition-colors ${isBookmarked(topic.id) ? 'text-yellow-600 dark:text-yellow-400' : ''}`}
                      >
                        <Star className={`w-4 h-4 inline mr-1 ${isBookmarked(topic.id) ? 'fill-current' : ''}`} />
                        Save
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); handleShare(topic); }}
                        className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                      >
                        <Share2 className="w-4 h-4 inline mr-1" />
                        Share
                      </button>
                      {isStaff && (
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleFeatured(topic.id, !topic.is_featured); }}
                          className={`hover:text-amber-600 dark:hover:text-amber-400 transition-colors ${topic.is_featured ? 'text-amber-600 dark:text-amber-400' : ''}`}
                          title={topic.is_featured ? 'Remove from Search Featured' : 'Feature on Search'}
                        >
                          <Sparkles className={`w-4 h-4 inline mr-1 ${topic.is_featured ? 'fill-current' : ''}`} />
                          {topic.is_featured ? 'Featured' : 'Feature'}
                        </button>
                      )}
                      {topic.comment_count && (
                        <span>
                          <MessageCircle className="w-4 h-4 inline mr-1" />
                          {topic.comment_count}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              );
            })
          ) : (
            <div className="text-center py-16 px-4">
              <Users className="w-16 h-16 mx-auto mb-4 text-gray-300 dark:text-gray-600" />
              <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-300 mb-2">No community posts yet</h3>
              <p className="text-gray-500 dark:text-gray-400 mb-4">Posts from friends and mutuals will appear here</p>
              <button
                onClick={handleCreateTopic}
                className="bg-gradient-to-r from-blue-600 to-teal-600 text-white px-6 py-3 rounded-full hover:from-blue-700 hover:to-teal-700 transition-colors font-semibold"
              >
                <Plus className="w-4 h-4 inline mr-2" />
                Create a Post
              </button>
            </div>
          )}
        </div>
      )}

      {hasMoreTopics && (
        <div className="flex justify-center py-6 px-4">
          <button
            onClick={handleShowMoreTopics}
            className="px-6 py-3 rounded-full bg-gradient-to-r from-blue-600 to-purple-600 text-white font-semibold shadow-lg hover:from-blue-700 hover:to-purple-700 transition-all"
          >
            Show more topics
          </button>
        </div>
      )}

      {displayTopics.length === 0 && (
        <div className="text-center py-12">
          <div className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm rounded-2xl p-8 mx-4 shadow-lg">
            <MessageCircle className="w-12 h-12 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
            <p className="text-gray-500 dark:text-gray-400 mb-4">
              {activeTab === 'topics'
                ? 'No topics found'
                : 'No community posts yet'}
            </p>
            {activeTab === 'community' && (
              <button
                onClick={handleCreateTopic}
                className="bg-gradient-to-r from-blue-600 to-purple-600 text-white px-6 py-3 rounded-xl hover:from-blue-700 hover:to-purple-700 shadow-lg"
              >
                Create First Post
              </button>
            )}
          </div>
        </div>
      )}

      <CreateTopicModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onRequireAuth={() => setShowAuthModal(true)}
        topicType={activeTab === 'topics' ? 'preselected' : 'community'}
      />

      <EditTopicModal
        isOpen={showEditModal}
        topic={editingTopic}
        onClose={() => {
          setShowEditModal(false);
          setEditingTopic(null);
        }}
      />

      <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} initialMode="login" />

      {showShareModal && sharingTopic && (
        <ShareModal
          topic={sharingTopic}
          onClose={() => {
            setShowShareModal(false);
            setSharingTopic(null);
          }}
        />
      )}

      {viewingTopic && (() => {
        const viewLikeType: 'topic' | 'community_post' =
          viewingTopic.topic_type === 'community' ? 'community_post' : 'topic';
        return (
          <TopicDetailModal
            topic={{ ...viewingTopic, likes: getLikeCount(viewLikeType, viewingTopic.id) }}
            isOpen={showDetailModal}
            onClose={() => { setShowDetailModal(false); setViewingTopic(null); }}
            isLiked={isLiked(viewLikeType, viewingTopic.id)}
            isBookmarked={isBookmarked(viewingTopic.id)}
            onLike={() => {
              if (user) toggleLike(viewLikeType, viewingTopic.id);
              else setShowAuthModal(true);
            }}
            onBookmark={() => {
              if (user) toggleBookmark(viewingTopic.id, viewLikeType);
              else setShowAuthModal(true);
            }}
            onShare={() => handleShare(viewingTopic)}
            onEdit={() => handleEdit(viewingTopic)}
            onDeleted={() => {
              if (viewingTopic.topic_type === 'community') fetchCommunityPosts();
              else fetchTopics();
            }}
            onViewProfile={onViewProfile}
            readOnly={readOnly}
          />
        );
      })()}

      <RequestTopicModal isOpen={showRequestModal} onClose={() => setShowRequestModal(false)} />
      <BuyCardGameModal isOpen={showBuyModal} onClose={() => setShowBuyModal(false)} />
      <AdminTopicReviewPanel isOpen={showAdminReview} onClose={() => setShowAdminReview(false)} />
      {showTopicScheduler && (
        <DailyTopicScheduler
          onClose={() => setShowTopicScheduler(false)}
          onChanged={fetchToday}
        />
      )}

      <style>{`
        @keyframes slideInUp {
          from {
            opacity: 0;
            transform: translateY(30px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>
  );
}
