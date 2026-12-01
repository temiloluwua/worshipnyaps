import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useNotificationSubscription } from '../../hooks/useNotificationSubscription';
import { useTranslation } from 'react-i18next';
import { supabase, ChatMessage, DescriptionTemplate } from '../../lib/supabase';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { MapPin, Calendar, Users, Clock, Share2, ArrowLeft, MessageCircle, Send, Lock, HeartHandshake, Shield, Copy, Edit3, UserPlus, XCircle, CalendarPlus, CalendarClock, ChevronDown, AlertTriangle, Trash2, Bell, BellOff, BookOpen, ChevronRight, Repeat, Paperclip } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Event as DbEvent } from '../../lib/supabase';
import { EventHelpRequests } from './EventHelpRequests';
import { PollsSection } from '../polls/PollsSection';
import { EventNotesSection } from './EventNotesSection';
import { recurrenceDatesUntil, isEventPast, type Recurrence } from '../../hooks/useEvents';
import { EventRecapPhotos } from './EventRecapPhotos';
import { EventDescriptionDisplay } from './EventDescriptionTemplate';
import { CheckInButton } from './CheckInButton';
import { AttendeeList } from './AttendeeList';
import { PostEventFriendSuggestions } from './PostEventFriendSuggestions';
import { EditEventModal } from './EditEventModal';
import { TwelveHourTimePicker } from '../ui/TimePicker';
import { RSVPDisclaimerModal } from './RSVPDisclaimerModal';
import { GuestRsvpModal } from './GuestRsvpModal';
import { InviteFriendsModal } from './InviteFriendsModal';
import { CoHostManager } from './CoHostManager';
import { EventAnnouncements } from './EventAnnouncements';
import { formatTime12h, formatDateShort } from '../../lib/eventFormat';
import { shareIcs } from '../../lib/icsExport';
import { refundEventTicket, cancelEventWithRefunds } from '../../lib/stripe';
import { formatPrice, isPaidEvent, acceptsContribution, requiresPayment, minPriceCents } from '../../lib/eventPricing';
import { EventPayModal } from './EventPayModal';
import { mapLinkFor } from '../../lib/mapLink';
import { eventShareUrl } from '../../lib/openExternal';
import { TeamBoard } from './TeamBoard';
import { EventSeriesPanel } from './EventSeriesPanel';
import { EventTopicsSection } from './EventTopicsSection';
import { linkifyMessage } from '../../lib/linkify';
import { uploadChatAttachment } from '../../lib/chatAttachment';
import { ChatAttachment } from './ChatAttachment';
import { ReportButton } from '../moderation/ReportButton';
import { TopicCard } from '../topics/TopicCard';

interface EventDetailViewProps {
  eventId: string;
  onBack: () => void;
  onOpenEvent?: (eventId: string) => void;
  onViewProfile?: (userId: string) => void;
  onViewTopic?: (topicId: string) => void;
  // Opens the auth modal (used by the team-join flow when a logged-out visitor
  // arrives via a shared "help run this event" link).
  onRequireAuth?: () => void;
}

type TabType = 'details' | 'help' | 'chat' | 'organizer' | 'people';
const EVENT_CHAT_NAME_PREFIX = 'event-chat:';
const EVENT_CAPACITY_CACHE_KEY = 'event_capacity_cache_v1';
const TYPING_IDLE_TIMEOUT_MS = 1200;
const REMOTE_TYPING_TIMEOUT_MS = 3500;

const getCachedEventCapacity = (eventId: string) => {
  try {
    const raw = window.localStorage.getItem(EVENT_CAPACITY_CACHE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed[eventId] || 0;
  } catch {
    return 0;
  }
};

const setCachedEventCapacity = (eventId: string, capacity: number) => {
  if (capacity <= 0) return;
  try {
    const raw = window.localStorage.getItem(EVENT_CAPACITY_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const previous = parsed[eventId] || 0;
    if (capacity > previous) {
      parsed[eventId] = capacity;
      window.localStorage.setItem(EVENT_CAPACITY_CACHE_KEY, JSON.stringify(parsed));
    }
  } catch {
    // Ignore cache write issues.
  }
};

export const EventDetailView: React.FC<EventDetailViewProps> = ({ eventId, onBack, onOpenEvent, onViewProfile, onViewTopic, onRequireAuth }) => {
  const { user, profile } = useAuth();
  const [attachedTopic, setAttachedTopic] = useState<any | null>(null);
  const [showTopicCard, setShowTopicCard] = useState(false);
  // Team-recruitment link params (e.g. /event/{id}?team={code}&pick=cohost:worship).
  const teamCode = new URLSearchParams(window.location.search).get('team');
  const teamPick = new URLSearchParams(window.location.search).get('pick');
  // Only auto-open the TeamBoard modal for a TARGETED link (?team=..&pick=..).
  // A generic team link lands on the Help tab instead (see tab default below),
  // so visitors browse the open roles inline rather than through a popup.
  const [showTeamBoard, setShowTeamBoard] = useState<boolean>(() => {
    const q = new URLSearchParams(window.location.search);
    return !!(q.get('team') && q.get('pick'));
  });
  const { t } = useTranslation();
  // Events notify by default; attendees can mute a specific event.
  const { subscribed: notifOn, toggle: toggleNotif, saving: notifSaving } =
    useNotificationSubscription('event', eventId);
  const [event, setEvent] = useState<DbEvent | null>(null);
  const [attendeeCount, setAttendeeCount] = useState(0);
  const [displayCapacity, setDisplayCapacity] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isRsvped, setIsRsvped] = useState(false);
  const [isWaitlisted, setIsWaitlisted] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('details');
  // Value is unused (only the setter drives fetchEventConversation's flow); keep the setter.
  const [, setConversationId] = useState<string | null>(null);
  const [chatChannel, setChatChannel] = useState<string | null>(null);
  const [organizerChannel, setOrganizerChannel] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [orgMessages, setOrgMessages] = useState<ChatMessage[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [messageContent, setMessageContent] = useState('');
  const [orgMessageContent, setOrgMessageContent] = useState('');
  const [orgUploading, setOrgUploading] = useState(false);
  const orgFileInputRef = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [isCoHost, setIsCoHost] = useState(false);
  const [showCalendarMenu, setShowCalendarMenu] = useState(false);
  const [canEditEvent, setCanEditEvent] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [cancellingEvent, setCancellingEvent] = useState(false);
  const [showHostActions, setShowHostActions] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showPostponeModal, setShowPostponeModal] = useState(false);
  const [postponeDate, setPostponeDate] = useState('');
  const [postponeTime, setPostponeTime] = useState('');
  const [postponing, setPostponing] = useState(false);
  const [showRepeatModal, setShowRepeatModal] = useState(false);
  const [repeatFreq, setRepeatFreq] = useState<Recurrence>('weekly');
  const [repeatUntil, setRepeatUntil] = useState('');
  const [repeating, setRepeating] = useState(false);
  const [showRsvpDisclaimer, setShowRsvpDisclaimer] = useState(false);
  // Pay-what-you-want modal: 'ticket' (required) or 'contribution' (optional).
  const [payKind, setPayKind] = useState<'ticket' | 'contribution' | null>(null);
  // Whether the current user has actually paid for this event (ticket or
  // contribution) — drives the refund-on-cancel path for both modes.
  const [userPaid, setUserPaid] = useState(false);
  // Guest RSVP (never-signed-in visitor with the link). Persisted per event so
  // the unlocked location survives reloads.
  const [guestRsvp, setGuestRsvp] = useState<{
    token: string; location_name: string | null; address: string | null;
    latitude: number | null; longitude: number | null;
  } | null>(null);
  const [showGuestRsvp, setShowGuestRsvp] = useState(false);
  const [guestCount, setGuestCount] = useState(0);
  const [showAdminDeleteConfirm, setShowAdminDeleteConfirm] = useState(false);
  const [adminDeleting, setAdminDeleting] = useState(false);
  const [showHostDeleteConfirm, setShowHostDeleteConfirm] = useState(false);
  const [hostDeleting, setHostDeleting] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const orgMessagesEndRef = useRef<HTMLDivElement>(null);
  const realtimeChannelRef = useRef<RealtimeChannel | null>(null);
  const orgRealtimeRef = useRef<RealtimeChannel | null>(null);
  const localTypingActiveRef = useRef(false);
  const localTypingTimeoutRef = useRef<number | null>(null);
  const remoteTypingTimeoutsRef = useRef<Record<string, number>>({});
  const senderCacheRef = useRef<Record<string, ChatMessage['sender']>>({});
  const isHost = Boolean(user && event && user.id === event.host_id);

  // Always open the event page at the top, regardless of the caller's scroll.
  useEffect(() => { window.scrollTo(0, 0); }, [eventId]);
  const isAdmin = profile?.role === 'admin';
  const canAccessChat = Boolean(chatChannel && (isRsvped || isHost));
  const canAccessOrganizerChat = Boolean(isHost || isOrganizer || isCoHost);
  // Total capacity / % full is host-facing only. Everyone else just sees how
  // many people are going, never the max.
  const canSeeCapacity = Boolean(isHost || isOrganizer || isCoHost);
  const safeCapacity = Math.max(displayCapacity || event?.capacity || 1, 1);
  const capacityPercentage = Math.min(100, Math.round((attendeeCount / safeCapacity) * 100));
  // A guest is a viewer with no account. Once they RSVP we treat them like an
  // attendee for address/going display only — never for help/chat/host actions.
  const isGuest = !user;
  const isGuestRsvped = isGuest && Boolean(guestRsvp);
  const shownLocationName = (isGuest ? guestRsvp?.location_name : event?.locations?.name) || null;
  const shownAddress = (isGuest ? guestRsvp?.address : event?.locations?.address) || null;
  const typingUserNames = Object.values(typingUsers);
  const isPrivateEvent = event?.visibility === 'private';

  const clearLocalTypingTimeout = () => {
    if (localTypingTimeoutRef.current !== null) {
      window.clearTimeout(localTypingTimeoutRef.current);
      localTypingTimeoutRef.current = null;
    }
  };

  const clearAllRemoteTypingTimeouts = () => {
    Object.values(remoteTypingTimeoutsRef.current).forEach((timeoutId) => {
      window.clearTimeout(timeoutId);
    });
    remoteTypingTimeoutsRef.current = {};
  };

  const sendTypingSignal = (isTyping: boolean) => {
    const channel = realtimeChannelRef.current;
    if (!channel || !user || !chatChannel) return;

    void channel.send({
      type: 'broadcast',
      event: 'typing',
      payload: {
        userId: user.id,
        name: profile?.name || user.user_metadata?.name || user.email || 'Someone',
        isTyping,
        channel: chatChannel
      }
    });
  };

  const stopTyping = () => {
    clearLocalTypingTimeout();
    if (!localTypingActiveRef.current) return;

    localTypingActiveRef.current = false;
    sendTypingSignal(false);
  };

  const queueTypingStop = () => {
    clearLocalTypingTimeout();
    localTypingTimeoutRef.current = window.setTimeout(() => {
      stopTyping();
    }, TYPING_IDLE_TIMEOUT_MS);
  };

  useEffect(() => {
    setConversationId(null);
    setChatChannel(null);
    setMessages([]);
    setTypingUsers({});
    senderCacheRef.current = {};
    setAttendeeCount(0);
    setDisplayCapacity(getCachedEventCapacity(eventId));
    setIsRsvped(false);
    // If we just created this event, jump straight to the Help tab so the
    // host can add help/food requests right away.
    let justCreated = false;
    try {
      const stored = sessionStorage.getItem('wny_event_just_created');
      if (stored === eventId) {
        justCreated = true;
        sessionStorage.removeItem('wny_event_just_created');
      }
    } catch {
      // ignore
    }
    // A team link (?team=) is a "come help" invite — open the Help tab so the
    // visitor sees the available roles right away, before any account prompt.
    setActiveTab(justCreated || teamCode ? 'help' : 'details');
    fetchEvent();
    if (user) {
      checkRsvpStatus();
    }
  }, [eventId, user]);

  useEffect(() => {
    if (!user || !event || (!isRsvped && !isHost)) return;
    fetchEventConversation(event);
  }, [user, event, isRsvped, isHost]);

  // Returning from Stripe Checkout for a paid ticket. The webhook confirms the
  // seat a beat after payment, so poll RSVP status a few times before giving up.
  const ticketReturnHandled = useRef(false);
  useEffect(() => {
    if (ticketReturnHandled.current || !user) return;
    const params = new URLSearchParams(window.location.search);
    const ticket = params.get('ticket');
    if (!ticket) return;
    ticketReturnHandled.current = true;

    // Strip the query flag so a refresh doesn't re-trigger this.
    params.delete('ticket');
    const clean = `${window.location.pathname}${params.toString() ? `?${params}` : ''}`;
    window.history.replaceState({}, '', clean);

    if (ticket === 'cancelled') {
      toast('Checkout cancelled — you haven’t been charged.', { icon: 'ℹ️' });
      return;
    }
    if (ticket !== 'success') return;

    toast.success('Payment received — confirming your spot…');
    let tries = 0;
    const poll = async () => {
      tries += 1;
      await checkRsvpStatus();
      await fetchAttendeeCount(eventId);
      const { data } = await supabase
        .from('event_attendees')
        .select('status')
        .eq('event_id', eventId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (data?.status === 'registered' || data?.status === 'waitlisted') {
        toast.success(data.status === 'waitlisted'
          ? "You're paid and on the waitlist — we'll confirm when a seat opens."
          : "You're all set — see you there! 🎉");
        return;
      }
      if (tries < 5) setTimeout(poll, 2000);
    };
    poll();
    // Runs once per mount (guarded by ticketReturnHandled); intentionally not
    // re-firing when the polled helpers change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, eventId]);

  useEffect(() => {
    if (chatChannel) {
      fetchMessages();
    }
  }, [chatChannel]);

  useEffect(() => {
    if (activeTab === 'chat' && !canAccessChat) {
      setActiveTab('details');
    }
  }, [activeTab, canAccessChat]);

  useEffect(() => {
    if (!chatChannel) return;

    const clearTypingUser = (typingUserId: string) => {
      const existingTimeout = remoteTypingTimeoutsRef.current[typingUserId];
      if (existingTimeout) {
        window.clearTimeout(existingTimeout);
        delete remoteTypingTimeoutsRef.current[typingUserId];
      }
      setTypingUsers((prev) => {
        if (!prev[typingUserId]) return prev;
        const next = { ...prev };
        delete next[typingUserId];
        return next;
      });
    };

    const trackTypingUser = (typingUserId: string, name: string) => {
      const existingTimeout = remoteTypingTimeoutsRef.current[typingUserId];
      if (existingTimeout) {
        window.clearTimeout(existingTimeout);
      }
      remoteTypingTimeoutsRef.current[typingUserId] = window.setTimeout(() => {
        clearTypingUser(typingUserId);
      }, REMOTE_TYPING_TIMEOUT_MS);

      setTypingUsers((prev) => ({
        ...prev,
        [typingUserId]: name
      }));
    };

    const subscription = supabase
      .channel(`event-chat:${chatChannel}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `channel=eq.${chatChannel}`
        },
        async (payload) => {
          const senderId = payload.new.sender_id as string;
          let sender = senderCacheRef.current[senderId];

          if (!sender) {
            const { data } = await supabase
              .from('users')
              .select('id, name, avatar_url')
              .eq('id', senderId)
              .maybeSingle();

            sender = data || undefined;
            if (sender) {
              senderCacheRef.current[senderId] = sender;
            }
          }

          const newMessage: ChatMessage = {
            ...payload.new as ChatMessage,
            sender
          };
          setMessages((prev) => (
            prev.some((message) => message.id === newMessage.id)
              ? prev
              : [...prev, newMessage]
          ));
        }
      )
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const data = payload as { userId?: string; name?: string; isTyping?: boolean };
        if (!data.userId || data.userId === user?.id) return;

        if (data.isTyping) {
          trackTypingUser(data.userId, data.name || 'Someone');
        } else {
          clearTypingUser(data.userId);
        }
      })
      .subscribe();

    realtimeChannelRef.current = subscription;

    return () => {
      stopTyping();
      realtimeChannelRef.current = null;
      clearAllRemoteTypingTimeouts();
      setTypingUsers({});
      subscription.unsubscribe();
    };
  }, [chatChannel, user?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    orgMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [orgMessages]);

  useEffect(() => {
    if (!organizerChannel) return;

    const fetchOrgMessages = async () => {
      try {
        const { data, error } = await supabase
          .from('chat_messages')
          .select(`*, sender:users!chat_messages_sender_id_fkey (id, name, avatar_url)`)
          .eq('channel', organizerChannel)
          .is('recipient_id', null)
          .order('created_at', { ascending: true })
          .limit(100);

        if (error) throw error;
        (data || []).forEach((m) => {
          if (m.sender?.id) senderCacheRef.current[m.sender.id] = m.sender;
        });
        setOrgMessages(data || []);
      } catch (err) {
        console.error('Error fetching organizer messages:', err);
      }
    };
    fetchOrgMessages();

    const sub = supabase
      .channel(`org-chat:${organizerChannel}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages',
        filter: `channel=eq.${organizerChannel}`
      }, async (payload) => {
        const senderId = payload.new.sender_id as string;
        let sender = senderCacheRef.current[senderId];
        if (!sender) {
          const { data } = await supabase.from('users').select('id, name, avatar_url').eq('id', senderId).maybeSingle();
          sender = data || undefined;
          if (sender) senderCacheRef.current[senderId] = sender;
        }
        const newMsg: ChatMessage = { ...payload.new as ChatMessage, sender };
        setOrgMessages((prev) => prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]);
      })
      .subscribe();

    orgRealtimeRef.current = sub;
    return () => {
      orgRealtimeRef.current = null;
      sub.unsubscribe();
    };
  }, [organizerChannel]);

  // The team ("organizer") chat is backed by a dedicated group conversation
  // per event (conversations.is_team_chat = true) whose participants are the
  // host and all co-hosts. Using the conversation id as the chat_messages
  // channel means the existing conversation-membership RLS governs read/write,
  // so co-hosts get a proper, persistent team GC.
  useEffect(() => {
    if (!canAccessOrganizerChat || !eventId) {
      setOrganizerChannel(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('conversations')
          .select('id')
          .eq('event_id', eventId)
          .eq('is_team_chat', true)
          .order('created_at', { ascending: true })
          .limit(1);
        if (error) throw error;
        const teamId = data?.[0]?.id || null;
        if (!cancelled) setOrganizerChannel(teamId);
      } catch (err) {
        console.error('Error loading team chat conversation:', err);
        if (!cancelled) setOrganizerChannel(null);
      }
    })();
    return () => { cancelled = true; };
  }, [canAccessOrganizerChat, eventId]);

  const sendOrgMessage = async (attachment?: { path: string; type: 'image' | 'file'; name: string }) => {
    if (!user || !organizerChannel) return;
    const content = orgMessageContent.trim();
    if (!content && !attachment) return;
    setSending(true);
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .insert({
          sender_id: user.id,
          channel: organizerChannel,
          content,
          // Private bucket: we store the storage path, not a public URL.
          attachment_url: attachment?.path ?? null,
          attachment_type: attachment?.type ?? null,
          attachment_name: attachment?.name ?? null,
        })
        .select('id, sender_id, recipient_id, channel, content, is_read, created_at, attachment_url, attachment_type, attachment_name')
        .single();

      if (error) throw error;
      if (data) {
        const localSender = {
          id: user.id,
          name: profile?.name || user.user_metadata?.name || user.email || 'You',
          avatar_url: profile?.avatar_url
        };
        senderCacheRef.current[user.id] = localSender;
        const msg: ChatMessage = { ...(data as ChatMessage), sender: localSender };
        setOrgMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]);
      }
      setOrgMessageContent('');
    } catch (err: any) {
      console.error('Error sending organizer message:', err);
      toast.error('Failed to send message');
    } finally {
      setSending(false);
    }
  };

  // Pick a picture/file, upload it, then send it as an organizer-chat message.
  const handleOrgAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file || !user) return;
    setOrgUploading(true);
    try {
      const attachment = await uploadChatAttachment(file, user.id);
      await sendOrgMessage(attachment);
    } catch (err: any) {
      toast.error(err.message || 'Could not upload that file');
    } finally {
      setOrgUploading(false);
    }
  };

  const fetchEvent = async () => {
    try {
      let data: any = null;
      const { data: directData, error: directError } = await supabase
        .from('events')
        .select(`
          *,
          locations (
            name,
            address,
            latitude,
            longitude
          ),
          users!events_host_id_fkey (
            name,
            avatar_url,
            is_verified
          )
        `)
        .eq('id', eventId)
        .maybeSingle();

      if (directData) {
        data = directData;
      } else {
        // RLS hid the event (likely private + we're not host/cohost/attendee).
        // If the URL has an invite code, ask the SECURITY DEFINER RPC.
        const urlParams = new URLSearchParams(window.location.search);
        const inviteCode = urlParams.get('invite');
        // guest_view_event is anon-callable and works for public events (no code)
        // and private/friends events with a matching code, so it covers both
        // signed-out guests and signed-in non-attendees behind an invite link.
        const { data: rpcData } = await supabase
          .rpc('guest_view_event', { p_event_id: eventId, p_invite_code: inviteCode });
        const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        if (row) {
          // Note: this row has no joined locations/users — accepted for the
          // landing view. A guest unlocks the address by RSVPing.
          data = row;
        }
        if (!data) {
          if (directError && directError.code !== 'PGRST116') throw directError;
          setAccessDenied(true);
          setLoading(false);
          return;
        }
      }

      setEvent(data);
      setDisplayCapacity((previousCapacity) => {
        const cachedCapacity = getCachedEventCapacity(eventId);
        const normalizedCapacity = Math.max(Number(data.capacity) || 0, 1);
        const stableCapacity = previousCapacity > 0
          ? Math.max(previousCapacity, cachedCapacity, normalizedCapacity)
          : Math.max(cachedCapacity, normalizedCapacity);

        setCachedEventCapacity(eventId, stableCapacity);
        return stableCapacity;
      });
      await fetchAttendeeCount(eventId);

      if (user) {
        const { data: helpAssignment } = await supabase
          .from('event_help_requests')
          .select('id')
          .eq('event_id', eventId)
          .eq('assigned_user_id', user.id)
          .eq('status', 'filled')
          .limit(1);
        setIsOrganizer(Boolean(helpAssignment && helpAssignment.length > 0));

        // Co-host with can_edit also gets host-level edit/cancel/postpone powers.
        const { data: cohostRow } = await supabase
          .from('event_cohosts')
          .select('can_edit')
          .eq('event_id', eventId)
          .eq('user_id', user.id)
          .maybeSingle();
        setCanEditEvent(Boolean(cohostRow?.can_edit));
        setIsCoHost(Boolean(cohostRow));
      } else {
        setCanEditEvent(false);
        setIsCoHost(false);
      }
    } catch (error) {
      console.error('Error fetching event:', error);
      toast.error('Failed to load event');
    } finally {
      setLoading(false);
    }
  };

  const fetchAttendeeCount = async (targetEventId: string) => {
    try {
      const { count, error } = await supabase
        .from('event_attendees')
        .select('id', { count: 'exact', head: true })
        .eq('event_id', targetEventId)
        .eq('status', 'registered');

      if (error) throw error;
      setAttendeeCount(count || 0);
      setDisplayCapacity((previous) => Math.max(previous, count || 0));
    } catch (error) {
      console.error('Error fetching attendee count:', error);
      setAttendeeCount(0);
    }
  };

  const checkRsvpStatus = async () => {
    if (!user) return;

    try {
      const { data, error } = await supabase
        .from('event_attendees')
        .select('status, payment_status')
        .eq('event_id', eventId)
        .eq('user_id', user.id)
        .in('status', ['registered', 'waitlisted'])
        .maybeSingle();

      if (error) throw error;
      setIsRsvped(data?.status === 'registered');
      setIsWaitlisted(data?.status === 'waitlisted');
      setUserPaid(data?.payment_status === 'paid');
    } catch (error) {
      console.error('Error checking RSVP status:', error);
    }
  };

  const isMissingEventIdColumnError = (error: unknown) => {
    const message = (error as { message?: string })?.message || '';
    return message.includes('event_id') && message.includes('conversations');
  };

  const ensureConversationParticipant = async (targetConversationId: string) => {
    if (!user) return;

    const { error } = await supabase
      .from('conversation_participants')
      .insert({
        conversation_id: targetConversationId,
        user_id: user.id
      });

    if (error && error.code !== '23505') {
      throw error;
    }
  };

  const fetchEventConversation = async (eventData: DbEvent) => {
    if (!user) return;

    try {
      const conversationName = `${EVENT_CHAT_NAME_PREFIX}${eventId}`;
      let supportsEventIdColumn = true;
      let foundConversationId: string | null = null;

      const { data: eventConversations, error: eventConversationError } = await supabase
        .from('conversations')
        .select('id')
        .eq('event_id', eventId)
        .eq('is_team_chat', false)
        .order('created_at', { ascending: true })
        .limit(1);

      if (eventConversationError) {
        if (isMissingEventIdColumnError(eventConversationError)) {
          supportsEventIdColumn = false;
        } else {
          throw eventConversationError;
        }
      } else {
        foundConversationId = eventConversations?.[0]?.id || null;
      }

      if (!foundConversationId) {
        const { data: namedConversations, error: namedConversationError } = await supabase
          .from('conversations')
          .select('id')
          .eq('name', conversationName)
          .order('created_at', { ascending: true })
          .limit(1);

        if (namedConversationError) throw namedConversationError;
        foundConversationId = namedConversations?.[0]?.id || null;
      }

      if (foundConversationId) {
        await ensureConversationParticipant(foundConversationId);
        setConversationId(foundConversationId);
        setChatChannel(foundConversationId);
        return;
      }

      if (eventData.host_id !== user.id && !isRsvped) {
        setConversationId(null);
        setChatChannel(`event:${eventId}`);
        return;
      }

      const conversationPayload: {
        is_group: boolean;
        name: string;
        event_id?: string;
      } = {
        is_group: true,
        name: conversationName
      };

      if (supportsEventIdColumn) {
        conversationPayload.event_id = eventData.id;
      }

      const { data: newConversation, error: createConversationError } = await supabase
        .from('conversations')
        .insert(conversationPayload)
        .select('id')
        .single();

      if (createConversationError) throw createConversationError;

      await ensureConversationParticipant(newConversation.id);
      setConversationId(newConversation.id);
      setChatChannel(newConversation.id);
    } catch (error) {
      console.error('Error fetching event conversation:', error);
      setConversationId(null);
      setChatChannel(`event:${eventId}`);
    }
  };

  const fetchMessages = async () => {
    if (!chatChannel) return;

    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select(`
          *,
          sender:users!chat_messages_sender_id_fkey (
            id,
            name,
            avatar_url
          )
        `)
        .eq('channel', chatChannel)
        .is('recipient_id', null)
        .order('created_at', { ascending: true })
        .limit(100);

      if (error) throw error;
      (data || []).forEach((message) => {
        if (message.sender?.id) {
          senderCacheRef.current[message.sender.id] = message.sender;
        }
      });
      setMessages(data || []);
    } catch (error) {
      console.error('Error fetching messages:', error);
    }
  };

  const sendMessage = async () => {
    if (!user || !chatChannel || !messageContent.trim()) return;

    const content = messageContent.trim();
    stopTyping();
    setSending(true);
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .insert({
          sender_id: user.id,
          channel: chatChannel,
          content
        })
        .select(`
          id,
          sender_id,
          recipient_id,
          channel,
          content,
          is_read,
          created_at
        `)
        .single();

      if (error) throw error;
      if (data) {
        const localSender = {
          id: user.id,
          name: profile?.name || user.user_metadata?.name || user.email || 'You',
          avatar_url: profile?.avatar_url
        };
        senderCacheRef.current[user.id] = localSender;
        const insertedMessage: ChatMessage = {
          ...(data as ChatMessage),
          sender: localSender
        };
        setMessages((prev) => (
          prev.some((message) => message.id === insertedMessage.id)
            ? prev
            : [...prev, insertedMessage]
        ));
      }
      setMessageContent('');
    } catch (error: any) {
      console.error('Error sending message:', error);
      toast.error('Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const handleMessageInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = e.target.value;
    setMessageContent(nextValue);

    if (!nextValue.trim()) {
      stopTyping();
      return;
    }

    if (!localTypingActiveRef.current) {
      localTypingActiveRef.current = true;
      sendTypingSignal(true);
    }
    queueTypingStop();
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  // Restore a prior guest RSVP for this event (unlocks the location on return).
  useEffect(() => {
    if (user) { setGuestRsvp(null); return; }
    try {
      const raw = localStorage.getItem(`wny_guest_rsvp_${eventId}`);
      if (raw) setGuestRsvp(JSON.parse(raw));
    } catch { /* ignore */ }
  }, [user, eventId]);

  // Host-facing guest headcount (RPC returns 0 for non-managers).
  useEffect(() => {
    if (!isHost) { setGuestCount(0); return; }
    let cancelled = false;
    (async () => {
      const { data } = await supabase.rpc('event_guest_count', { p_event_id: eventId });
      if (!cancelled && typeof data === 'number') setGuestCount(data);
    })();
    return () => { cancelled = true; };
  }, [isHost, eventId, attendeeCount]);

  const submitGuestRsvp = async (name: string, email: string): Promise<boolean> => {
    const inviteCode = new URLSearchParams(window.location.search).get('invite');
    const { data, error } = await supabase.rpc('guest_rsvp_to_event', {
      p_event_id: eventId,
      p_invite_code: inviteCode,
      p_name: name,
      p_email: email,
    });
    if (error) { toast.error(error.message || 'Could not RSVP'); return false; }
    const row: any = Array.isArray(data) ? data[0] : data;
    const rec = {
      token: row?.guest_token,
      location_name: row?.location_name ?? null,
      address: row?.address ?? null,
      latitude: row?.latitude ?? null,
      longitude: row?.longitude ?? null,
    };
    setGuestRsvp(rec);
    try { localStorage.setItem(`wny_guest_rsvp_${eventId}`, JSON.stringify(rec)); } catch { /* ignore */ }
    setShowGuestRsvp(false);
    toast.success('RSVP confirmed — location unlocked!');
    return true;
  };

  const handleRSVP = async () => {
    if (!user) {
      toast.error('Please sign in to RSVP');
      return;
    }

    // Required paid event: open the amount picker (pay-what-you-want above the
    // minimum). The webhook confirms the seat on payment. People already holding
    // a seat skip this (e.g. re-opening the page).
    if (event && requiresPayment(event) && !isRsvped && !isWaitlisted) {
      setPayKind('ticket');
      return;
    }

    try {
      // For private events visited via an invite link, the RLS INSERT
      // policy blocks the upsert (the user can't "see" the event yet),
      // so we route through the SECURITY DEFINER claim_event_invite RPC
      // which validates the code and inserts the attendee row server-side.
      const urlParams = new URLSearchParams(window.location.search);
      const inviteCode = urlParams.get('invite');
      const isPrivateInvite = event?.visibility === 'private' && inviteCode;

      let waitlisted = false;
      if (isPrivateInvite) {
        const { error } = await supabase.rpc('claim_event_invite', {
          p_event_id: eventId,
          p_invite_code: inviteCode,
        });
        if (error) throw error;
      } else {
        // Claim a seat server-side: registers if there's room, otherwise joins
        // the waitlist. The DB decides atomically so the last seat can't be
        // double-booked.
        const { data: seatStatus, error } = await supabase.rpc('claim_event_seat', {
          p_event_id: eventId,
        });
        if (error) throw error;
        waitlisted = seatStatus === 'waitlisted';
      }
      setIsWaitlisted(waitlisted);
      setIsRsvped(!waitlisted);
      await fetchAttendeeCount(eventId);
      // Waitlisted people aren't confirmed attendees yet, so don't pull them
      // into the event chat until they're promoted.
      if (event && !waitlisted) {
        await fetchEventConversation(event);
      }
      toast.success(waitlisted
        ? "Event's full — you're on the waitlist. We'll let you know if a spot opens."
        : 'RSVP confirmed!');
    } catch (error: any) {
      console.error('Error RSVPing:', error);
      toast.error(error.message || 'Failed to RSVP');
    }
  };

  const handleCancelRSVP = async () => {
    if (!user) {
      toast.error('Please sign in to update RSVP');
      return;
    }

    // Paid (ticket OR optional contribution) → refund the amount through Stripe
    // (the edge function also releases the seat + marks it refunded). Fees aren't
    // refunded. Keys on whether THEY paid, so it covers both payment modes.
    if (event && userPaid && isRsvped) {
      if (!window.confirm('Cancel and refund? Your payment will be refunded (service & processing fees are non-refundable).')) {
        return;
      }
      try {
        const { refunded_cents } = await refundEventTicket(eventId);
        setIsRsvped(false);
        setIsWaitlisted(false);
        setUserPaid(false);
        setActiveTab('details');
        await fetchAttendeeCount(eventId);
        toast.success(refunded_cents > 0
          ? `Cancelled — ${formatPrice(refunded_cents, event.currency)} refunded.`
          : 'Cancelled.');
      } catch (error: any) {
        console.error('Error refunding:', error);
        toast.error(error.message || 'Failed to cancel');
      }
      return;
    }

    try {
      const { error } = await supabase
        .from('event_attendees')
        .upsert(
          {
            event_id: eventId,
            user_id: user.id,
            status: 'cancelled'
          },
          { onConflict: 'event_id,user_id' }
        );

      if (error) throw error;
      setIsRsvped(false);
      setIsWaitlisted(false);
      setActiveTab('details');
      await fetchAttendeeCount(eventId);
      toast.success('RSVP updated');
    } catch (error: any) {
      console.error('Error updating RSVP:', error);
      toast.error(error.message || 'Failed to update RSVP');
    }
  };

  const shareEvent = async () => {
    if (!event) return;

    const shareUrl = new URL(eventShareUrl(event));

    const shareText = `Join us for ${event.title} on ${formatDateShort(event.date)} at ${formatTime12h(event.time)}!`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: event.title,
          text: shareText,
          url: shareUrl.toString(),
        });
        toast.success('Event shared!');
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        await copyLink(shareUrl.toString());
      }
    } else {
      await copyLink(shareUrl.toString());
    }
  };

  const copyLink = async (url: string) => {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        toast.success('Link copied to clipboard!');
        return;
      } catch (error) {
        console.error('Clipboard API copy failed:', error);
      }
    }

    try {
      const textArea = document.createElement('textarea');
      textArea.value = url;
      textArea.setAttribute('readonly', '');
      textArea.style.position = 'fixed';
      textArea.style.opacity = '0';
      document.body.appendChild(textArea);
      textArea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textArea);

      if (copied) {
        toast.success('Link copied to clipboard!');
      } else {
        toast.error('Could not copy link. Please copy it manually from the address bar.');
      }
    } catch (error) {
      console.error('Legacy copy failed:', error);
      toast.error('Could not copy link. Please copy it manually from the address bar.');
    }
  };

  const cancelEvent = async () => {
    if (!event || !(isHost || canEditEvent)) return;
    setCancellingEvent(true);
    const paid = isPaidEvent(event);
    try {
      if (paid) {
        // Refund every ticket-holder, then the edge function marks the event
        // cancelled (toasts a refund summary).
        await refundAllIfPaid();
      } else {
        // Return the row so we can confirm the update actually applied (an RLS
        // block would otherwise update 0 rows with no error).
        const { data: updated, error } = await supabase
          .from('events')
          .update({ status: 'cancelled', updated_at: new Date().toISOString() })
          .eq('id', event.id)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!updated) throw new Error("You don't have permission to cancel this event.");
      }

      // Notifying attendees is best-effort — a failure here (e.g. a missing
      // notification type) must NOT make the cancel look like it failed, since
      // the event is already cancelled above.
      try {
        const { data: attendees } = await supabase
          .from('event_attendees')
          .select('user_id')
          .eq('event_id', event.id)
          .in('status', ['registered', 'attended']);
        const notifications = (attendees || [])
          .filter(a => a.user_id !== user?.id)
          .map(a => ({
            user_id: a.user_id,
            type: 'event_cancelled',
            title: `Event cancelled: ${event.title}`,
            body: 'The host cancelled this event.',
            payload: { event_id: event.id },
          }));
        if (notifications.length > 0) {
          await supabase.from('notifications').insert(notifications);
        }
      } catch (notifyErr) {
        console.warn('Cancel notification failed (event still cancelled):', notifyErr);
      }

      if (!paid) toast.success('Event cancelled');
      setShowCancelConfirm(false);
      onBack();
    } catch (err: any) {
      toast.error(err.message || 'Failed to cancel event');
    } finally {
      setCancellingEvent(false);
    }
  };

  // Paid events refund all attendees and get marked cancelled (kept for records)
  // instead of being hard-deleted. Returns true if it handled the paid path.
  const refundAllIfPaid = async (): Promise<boolean> => {
    if (!event || !isPaidEvent(event)) return false;
    const { refunded_count, refunded_cents, failed } = await cancelEventWithRefunds(event.id);
    if (failed > 0) {
      toast.error(`Event cancelled, but ${failed} refund${failed === 1 ? '' : 's'} failed — check Stripe.`);
    } else {
      toast.success(refunded_count > 0
        ? `Event cancelled — refunded ${formatPrice(refunded_cents, event.currency)} to ${refunded_count} ${refunded_count === 1 ? 'person' : 'people'}.`
        : 'Event cancelled.');
    }
    return true;
  };

  const deleteEventAsAdmin = async () => {
    if (!event || !isAdmin) return;
    setAdminDeleting(true);
    try {
      if (!(await refundAllIfPaid())) {
        const { error } = await supabase.from('events').delete().eq('id', event.id);
        if (error) throw error;
        toast.success('Event deleted');
      }
      setShowAdminDeleteConfirm(false);
      onBack();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete event');
    } finally {
      setAdminDeleting(false);
    }
  };

  const deleteEventAsHost = async () => {
    if (!event || !isHost) return;
    setHostDeleting(true);
    try {
      if (!(await refundAllIfPaid())) {
        const { error } = await supabase.from('events').delete().eq('id', event.id);
        if (error) throw error;
        toast.success('Event deleted');
      }
      setShowHostDeleteConfirm(false);
      onBack();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete event');
    } finally {
      setHostDeleting(false);
    }
  };

  const postponeEvent = async () => {
    if (!event || !(isHost || canEditEvent)) return;
    if (!postponeDate || !postponeTime) {
      toast.error('Pick a new date and time');
      return;
    }
    setPostponing(true);
    try {
      const { error } = await supabase
        .from('events')
        .update({
          date: postponeDate,
          time: postponeTime,
          updated_at: new Date().toISOString(),
        })
        .eq('id', event.id);
      if (error) throw error;

      const { data: attendees } = await supabase
        .from('event_attendees')
        .select('user_id')
        .eq('event_id', event.id)
        .in('status', ['registered', 'attended']);
      if (attendees && attendees.length > 0) {
        const notifications = attendees
          .filter(a => a.user_id !== user?.id)
          .map(a => ({
            user_id: a.user_id,
            type: 'event_postponed',
            title: `Event rescheduled: ${event.title}`,
            body: `New date: ${postponeDate} at ${postponeTime}`,
            payload: { event_id: event.id, new_date: postponeDate, new_time: postponeTime },
          }));
        if (notifications.length > 0) {
          await supabase.from('notifications').insert(notifications);
        }
      }

      toast.success('Event rescheduled — attendees notified');
      setShowPostponeModal(false);
      setPostponeDate('');
      setPostponeTime('');
      await fetchEvent();
    } catch (err: any) {
      toast.error(err.message || 'Failed to reschedule event');
    } finally {
      setPostponing(false);
    }
  };

  // Turn this (already-created) event into a repeating series: this event
  // becomes the seed, and one clone is created per future occurrence up to the
  // end date. Each occurrence is its own event (own RSVPs/chat/roles).
  const repeatEvent = async () => {
    if (!event || !(isHost || canEditEvent) || !repeatUntil) return;
    const dates = recurrenceDatesUntil(event.date, repeatFreq, repeatUntil);
    const childDates = dates.slice(1); // dates[0] is this event
    if (childDates.length === 0) {
      toast.error('Pick an end date after this event');
      return;
    }
    setRepeating(true);
    try {
      const seriesId = event.recurrence_group_id
        || (crypto as { randomUUID?: () => string })?.randomUUID?.()
        || `${Date.now()}-${Math.random()}`;

      // This event heads the series.
      const { error: seedErr } = await supabase
        .from('events')
        .update({ recurrence: repeatFreq, recurrence_group_id: seriesId, is_recurrence_child: false })
        .eq('id', event.id);
      if (seedErr) throw seedErr;

      // Clone the seed's own fields (explicit list — never copy id, team_code,
      // invite_code, or the joined locations/users objects).
      const e = event as unknown as Record<string, unknown>;
      const needsInviteCode = event.visibility === 'private' || (event as { is_private?: boolean }).is_private;
      const genCode = () => {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let c = '';
        for (let i = 0; i < 8; i += 1) c += chars[Math.floor(Math.random() * chars.length)];
        return c;
      };
      const rows = childDates.map((date) => ({
        title: e.title, type: e.type, event_type: e.event_type,
        date, time: e.time, capacity: e.capacity,
        description: e.description, description_template: e.description_template,
        image_url: e.image_url,
        visibility: e.visibility, is_private: e.is_private, address_visibility: e.address_visibility,
        location_id: e.location_id, location_type: e.location_type,
        study_topic: e.study_topic, session_purpose: e.session_purpose,
        yap_vibe: e.yap_vibe, bring_note: e.bring_note,
        group_id: e.group_id, topic_id: e.topic_id,
        host_id: event.host_id, status: 'upcoming', is_draft: false,
        recurrence: repeatFreq, recurrence_group_id: seriesId, is_recurrence_child: true,
        invite_code: needsInviteCode ? genCode() : null,
      }));
      const { error: insErr } = await supabase.from('events').insert(rows);
      if (insErr) throw insErr;

      setEvent({ ...event, recurrence: repeatFreq, recurrence_group_id: seriesId, is_recurrence_child: false });
      setShowRepeatModal(false);
      toast.success(`Repeat set — ${childDates.length} more ${childDates.length === 1 ? 'date' : 'dates'} added 🔁`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not set up the repeat');
    } finally {
      setRepeating(false);
    }
  };

  const addToGoogleCalendar = () => {
    if (!event) return;
    const title = encodeURIComponent(event.title);
    const details = encodeURIComponent(event.description || '');
    const location = encodeURIComponent(event.locations?.address || event.locations?.name || '');
    const dateStr = event.date.replace(/-/g, '');
    const timeStr = (event.time || '00:00').replace(':', '') + '00';
    const start = `${dateStr}T${timeStr}`;
    const endHour = String(parseInt(timeStr.slice(0, 2)) + 2).padStart(2, '0');
    const end = `${dateStr}T${endHour}${timeStr.slice(2)}`;
    const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${start}/${end}&details=${details}&location=${location}`;
    window.open(url, '_blank');
  };

  // Apple Calendar (and any other app) via a standard .ics file. On iOS/macOS
  // this opens the Calendar "Add Event" sheet; elsewhere it downloads/imports.
  const addToAppleCalendar = () => {
    if (!event) return;
    shareIcs({
      id: event.id,
      title: event.title,
      date: event.date,
      time: event.time,
      description: event.description || '',
      locationName: event.locations?.name,
      locationAddress: event.locations?.address,
    });
  };

  useEffect(() => {
    const tid = (event as { topic_id?: string | null } | null)?.topic_id;
    if (!tid) { setAttachedTopic(null); return; }
    // Full row so we can render the actual card in a popup (not just the title).
    supabase.from('topics').select('*, users!topics_author_id_fkey (name, city)').eq('id', tid).maybeSingle()
      .then(({ data }) => setAttachedTopic(data || null));
  }, [event]);

  const typingLabel = (() => {
    if (typingUserNames.length === 0) return '';
    if (typingUserNames.length === 1) return `${typingUserNames[0]} is typing...`;
    if (typingUserNames.length === 2) return `${typingUserNames[0]} and ${typingUserNames[1]} are typing...`;
    return `${typingUserNames[0]}, ${typingUserNames[1]} and ${typingUserNames.length - 2} others are typing...`;
  })();

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">{t('events.loadingEvent')}</p>
        </div>
      </div>
    );
  }

  if (accessDenied) {
    // A team link should still work even when the event itself is hidden from
    // this viewer (private/friends-only, or signed out). The team board reads
    // via get_team_board (gated by the secret team_code) so they can see the
    // open roles and sign up to claim — no account/RSVP needed to view.
    if (teamCode) {
      return (
        <TeamBoard
          eventId={eventId}
          teamCode={teamCode}
          pick={teamPick}
          onClose={onBack}
          onRequireAuth={() => onRequireAuth?.()}
          onClaimed={() => window.location.reload()}
        />
      );
    }
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-4">
        <div className="text-center max-w-sm">
          <Lock className="w-16 h-16 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('events.privateEvent')}</h2>
          <p className="text-gray-600 dark:text-gray-400 mb-6">{t('events.privateEventDesc')}</p>
          <button
            onClick={onBack}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            {t('events.goBack')}
          </button>
        </div>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-4">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('events.eventNotFound')}</h2>
          <p className="text-gray-600 dark:text-gray-400 mb-4">{t('events.eventNotFoundDesc')}</p>
          <button
            onClick={onBack}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            {t('events.goBack')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-2xl mx-auto bg-white dark:bg-gray-800 min-h-screen">
        {/* Header */}
        <div className="sticky top-0 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 z-30">
          <div className="flex items-center justify-between p-4">
            <button
              onClick={onBack}
              className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors"
            >
              <ArrowLeft size={20} className="text-gray-700 dark:text-gray-300" />
            </button>
            <h1 className="text-lg font-semibold text-gray-900 dark:text-white">Event Details</h1>
            <div className="flex items-center gap-1">
              {(isHost || canEditEvent) && (
                <div className="relative">
                  <button
                    onClick={() => setShowHostActions(!showHostActions)}
                    className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors flex items-center gap-0.5"
                    title="Host actions"
                  >
                    <Edit3 size={18} className="text-gray-700 dark:text-gray-300" />
                    <ChevronDown size={12} className="text-gray-500 dark:text-gray-400" />
                  </button>
                  {showHostActions && (
                    <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg z-20 overflow-hidden">
                      <button
                        onClick={() => { setShowEditModal(true); setShowHostActions(false); }}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                      >
                        <Edit3 className="w-4 h-4" />
                        Edit Event
                      </button>
                      <button
                        onClick={() => { setShowInviteModal(true); setShowHostActions(false); }}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                      >
                        <UserPlus className="w-4 h-4" />
                        Invite Friends
                      </button>
                      <button
                        onClick={() => { setShowCalendarMenu(true); setShowHostActions(false); }}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                      >
                        <CalendarPlus className="w-4 h-4" />
                        Add to Calendar
                      </button>
                      <button
                        onClick={() => {
                          setShowHostActions(false);
                          setPostponeDate(event?.date || '');
                          setPostponeTime(event?.time || '');
                          setShowPostponeModal(true);
                        }}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                      >
                        <CalendarClock className="w-4 h-4" />
                        Postpone Event
                      </button>
                      {!event?.recurrence && (
                        <button
                          onClick={() => {
                            setShowHostActions(false);
                            setRepeatFreq('weekly');
                            setRepeatUntil('');
                            setShowRepeatModal(true);
                          }}
                          className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                        >
                          <Repeat className="w-4 h-4" />
                          Repeat Event
                        </button>
                      )}
                      <div className="border-t border-gray-100 dark:border-gray-700" />
                      <button
                        onClick={() => { setShowHostActions(false); setShowCancelConfirm(true); }}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        <XCircle className="w-4 h-4" />
                        Cancel Event
                      </button>
                      <button
                        onClick={() => { setShowHostActions(false); setShowHostDeleteConfirm(true); }}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete Event
                      </button>
                    </div>
                  )}
                </div>
              )}
              {!isHost && (isRsvped || true) && (
                <button
                  onClick={() => setShowInviteModal(true)}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors"
                  title="Invite friends"
                >
                  <UserPlus size={18} className="text-gray-700 dark:text-gray-300" />
                </button>
              )}
              <button
                onClick={shareEvent}
                className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors"
                title="Share event"
              >
                <Share2 size={20} className="text-gray-700 dark:text-gray-300" />
              </button>
              {event && (
                <button
                  onClick={() => shareIcs({
                    id: event.id,
                    title: event.title,
                    date: event.date,
                    time: event.time,
                    description: event.description || '',
                    locationName: event.locations?.name,
                    locationAddress: event.locations?.address,
                  })}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors"
                  title="Add to calendar"
                >
                  <CalendarPlus size={20} className="text-gray-700 dark:text-gray-300" />
                </button>
              )}
              {event && (
                <ReportButton
                  target={{
                    type: 'event',
                    id: event.id,
                    authorId: event.host_id,
                    preview: `${event.title} — ${event.description?.slice(0, 150) || ''}`,
                    contentSnapshot: { title: event.title, description: event.description, type: event.type },
                  }}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-700 dark:text-gray-300 hover:text-red-600 transition-colors"
                />
              )}
              {isAdmin && !isHost && (
                <button
                  onClick={() => setShowAdminDeleteConfirm(true)}
                  className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-full text-gray-700 dark:text-gray-300 hover:text-red-600 transition-colors"
                  title="Delete event (admin)"
                >
                  <Trash2 size={18} />
                </button>
              )}
            </div>
          </div>

          <div className="flex border-t border-gray-200 dark:border-gray-700 overflow-x-auto">
            <button
              onClick={() => setActiveTab('details')}
              className={`flex-1 py-3 text-center text-sm font-medium transition-colors relative whitespace-nowrap px-2 ${
                activeTab === 'details'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              {t('events.eventDetails')}
              {activeTab === 'details' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
              )}
            </button>
            {/* Help/volunteer functions are for signed-in people only — guests
                (no account) get a view/RSVP-only experience. */}
            {!isGuest && (
              <button
                onClick={() => setActiveTab('help')}
                className={`flex-1 py-3 text-center text-sm font-medium transition-colors relative whitespace-nowrap px-2 ${
                  activeTab === 'help'
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                <span className="flex items-center justify-center gap-1">
                  <HeartHandshake size={16} />
                  {t('helpRequests.title')}
                </span>
                {activeTab === 'help' && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
                )}
              </button>
            )}
            {canAccessChat && (
              <button
                onClick={() => setActiveTab('chat')}
                className={`flex-1 py-3 text-center text-sm font-medium transition-colors relative whitespace-nowrap px-2 ${
                  activeTab === 'chat'
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                <span className="flex items-center justify-center gap-1">
                  <MessageCircle size={16} />
                  {t('chat.groupChat')}
                </span>
                {activeTab === 'chat' && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
                )}
              </button>
            )}
            {(isRsvped || isHost || isOrganizer) && (
              <button
                onClick={() => setActiveTab('people')}
                className={`flex-1 py-3 text-center text-sm font-medium transition-colors relative whitespace-nowrap px-2 ${
                  activeTab === 'people'
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                <span className="flex items-center justify-center gap-1">
                  <Users size={16} />
                  People
                </span>
                {activeTab === 'people' && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 dark:bg-blue-400" />
                )}
              </button>
            )}
          </div>
        </div>

        {activeTab === 'details' ? (
          <div>
          {(() => {
            const imageUrl = (event as { image_url?: string | null }).image_url;
            const ev = event as { event_type?: string };
            const eventTypeEmoji: Record<string, string> = { bible_study: '📖', church: '⛪', yap: '✨', evangelism: '📣', volunteering: '🤝' };
            const locEmoji = ({ home: '🏠', church: '⛪', park: '🌿', cafe: '☕', online: '💻' } as Record<string, string>)[event.location_type || ''] || eventTypeEmoji[ev.event_type || ''] || '✨';
            return (
              <div className="relative w-full aspect-video bg-gray-100 dark:bg-gray-700 overflow-hidden">
                {imageUrl ? (
                  <img src={imageUrl} alt={event.title} className="w-full h-full object-cover" />
                ) : (
                  // Single calm neutral fallback instead of a per-type gradient.
                  <div className="w-full h-full bg-gradient-to-br from-slate-100 to-slate-200 dark:from-gray-700 dark:to-gray-800 flex items-center justify-center">
                    <span className="text-8xl opacity-80" aria-hidden="true">{locEmoji}</span>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4">
                  <h1 className="text-2xl sm:text-3xl font-bold text-white drop-shadow">{event.title}</h1>
                </div>
              </div>
            );
          })()}
          <div className="p-6">
          {teamCode && (
            <button
              onClick={() => setShowTeamBoard(true)}
              className="w-full mb-4 flex items-center gap-3 p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 text-left hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
            >
              <HeartHandshake className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0" />
              <span className="flex-1 text-sm text-blue-800 dark:text-blue-200">
                <span className="font-semibold">You're invited to help run this event.</span> Tap to see open roles.
              </span>
            </button>
          )}
          <div className="flex items-center gap-2 mb-4">
            <span className="inline-block px-3 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-full text-sm font-medium">
              {event.type.replace('-', ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
            </span>
            {isPrivateEvent && (
              <span className="inline-flex items-center gap-1 px-3 py-1 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-full text-sm font-medium">
                <Lock className="w-3 h-3" />
                {t('events.private')}
              </span>
            )}
            {event.visibility === 'friends_only' && (
              <span className="inline-flex items-center gap-1 px-3 py-1 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded-full text-sm font-medium">
                {t('events.friendsOnly')}
              </span>
            )}
          </div>


          {attachedTopic && (
            <button
              onClick={() => setShowTopicCard(true)}
              className="w-full mb-6 flex items-center gap-3 p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 ring-1 ring-blue-200/60 dark:ring-blue-800/50 text-left hover:bg-blue-100 dark:hover:bg-blue-900/30 hover:scale-[1.01] active:scale-[0.99] transition-all"
            >
              <BookOpen className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">Discussion topic · tap to read</div>
                <div className="text-sm font-medium text-gray-900 dark:text-white truncate">{attachedTopic.title}</div>
              </div>
              <ChevronRight className="w-4 h-4 text-blue-500 flex-shrink-0" />
            </button>
          )}

          {(() => {
            const tmpl = event.description_template as DescriptionTemplate | null | undefined;
            const hasTemplateContent = tmpl && typeof tmpl === 'object' && (
              tmpl.whatToExpect?.trim() ||
              (Array.isArray(tmpl.whatToBring) && tmpl.whatToBring.length > 0) ||
              tmpl.parkingDirections?.trim() ||
              tmpl.contactInfo?.trim() ||
              tmpl.specialNotes?.trim()
            );
            if (hasTemplateContent) {
              return (
                <div className="mb-6">
                  <EventDescriptionDisplay template={tmpl!} />
                </div>
              );
            }
            if (event.description && event.description !== 'Event details available in the template' && event.description !== 'Event details in template') {
              return <p className="text-gray-600 dark:text-gray-300 mb-6 leading-relaxed whitespace-pre-wrap break-words">{event.description}</p>;
            }
            return null;
          })()}

          {/* Event-type badge + structured info */}
          {(event.event_type || event.location_type || event.study_topic || event.session_purpose || event.yap_vibe || event.bring_note) && (
            <div className="mb-6 space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                  event.event_type === 'yap'
                    ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300'
                    : event.event_type === 'evangelism' || event.event_type === 'volunteering'
                    ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300'
                }`}>
                  {event.event_type === 'yap' ? '💬 Yap' : event.event_type === 'evangelism' ? '📣 Evangelism' : event.event_type === 'volunteering' ? '🤝 Volunteering' : '📖 Bible Study'}
                </span>
                {event.location_type && (
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {({ home: '🏠 Home', church: '⛪ Church', park: '🌿 Outdoors', cafe: '☕ Café', online: '💻 Online' } as Record<string, string>)[event.location_type] || event.location_type}
                  </span>
                )}
                {event.yap_vibe && (
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {({ games: '🎲 Games', food: '🍽️ Food / Potluck', sports: '🏅 Sports', music: '🎶 Music / Worship', hanging: '🗣️ Just hanging' } as Record<string, string>)[event.yap_vibe] || event.yap_vibe}
                  </span>
                )}
              </div>

              {event.study_topic && (
                <div className="p-3 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
                  <p className="text-xs font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wide mb-1">Studying</p>
                  <p className="text-sm text-blue-900 dark:text-blue-100">{event.study_topic}</p>
                </div>
              )}

              {event.session_purpose && (
                <div>
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">Tonight's intention</p>
                  <p className="text-sm text-gray-700 dark:text-gray-300">{event.session_purpose}</p>
                </div>
              )}

              {event.bring_note && (
                <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 uppercase tracking-wide mb-1">Bring</p>
                  <p className="text-sm text-amber-900 dark:text-amber-100">{event.bring_note}</p>
                </div>
              )}
            </div>
          )}

          <div className="space-y-4 mb-6">
            <div className="flex items-start">
              <Calendar className="w-5 h-5 text-gray-400 dark:text-gray-500 mt-0.5 mr-3" />
              <div>
                <div className="font-medium text-gray-900 dark:text-white">{formatDateShort(event.date)}</div>
                <div className="text-sm text-gray-600 dark:text-gray-400">{t('events.date')}</div>
              </div>
            </div>

            <div className="flex items-start">
              <Clock className="w-5 h-5 text-gray-400 dark:text-gray-500 mt-0.5 mr-3" />
              <div>
                <div className="font-medium text-gray-900 dark:text-white">{formatTime12h(event.time)}</div>
                <div className="text-sm text-gray-600 dark:text-gray-400">{t('events.time')}</div>
              </div>
            </div>

            <div className="flex items-start">
              <MapPin className="w-5 h-5 text-gray-400 dark:text-gray-500 mt-0.5 mr-3" />
              <div>
                <div className="font-medium text-gray-900 dark:text-white">
                  {shownLocationName || t('events.locationTBD')}
                </div>
                <div className="text-sm text-gray-600 dark:text-gray-400">
                  {(() => {
                    const visibility = event.address_visibility || 'public';
                    // Guests unlock the address by RSVPing (their address comes
                    // from the guest RSVP RPC, not the RLS-gated join).
                    const canSeeAddress = isHost || isRsvped || isGuestRsvped
                      || (!isGuest && visibility === 'public');
                    if (canSeeAddress) {
                      const addr = shownAddress;
                      if (!addr) return t('events.addressAfterRSVP');
                      return (
                        <a
                          href={mapLinkFor(addr)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {addr}
                        </a>
                      );
                    }
                    if (visibility === 'general_area') {
                      return 'General area only — exact address is hidden.';
                    }
                    return 'Address shown after you RSVP.';
                  })()}
                </div>
              </div>
            </div>

            {/* Attendance is host-facing only. Everyone else sees no headcount
                — just whether they're going. */}
            {(canSeeCapacity || isRsvped) && (
              <div className="flex items-start">
                <Users className="w-5 h-5 text-gray-400 dark:text-gray-500 mt-0.5 mr-3" />
                <div className="text-sm text-gray-600 dark:text-gray-400">
                  {canSeeCapacity
                    ? `${t('events.attending', { count: attendeeCount, capacity: safeCapacity })}${guestCount > 0 ? ` · ${guestCount} guest${guestCount === 1 ? '' : 's'}` : ''}`
                    : t('events.youreGoing')}
                </div>
              </div>
            )}
          </div>

          {canSeeCapacity && (
            <div className="mb-6">
              <div className="flex justify-between text-sm text-gray-600 dark:text-gray-400 mb-2">
                <span>{t('events.eventCapacity')}</span>
                <span>{t('events.percentFull', { percent: capacityPercentage })}</span>
              </div>
              <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3">
                <div
                  className="bg-blue-600 dark:bg-blue-500 h-3 rounded-full transition-all"
                  style={{ width: `${capacityPercentage}%` }}
                ></div>
              </div>
            </div>
          )}

          {isRsvped && (
            <div className="mb-6 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
              <p className="text-green-800 dark:text-green-300 font-medium">{t('events.youreAttending')}</p>
            </div>
          )}

          {isHost && (
            <div className="mb-6 p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
              <p className="text-blue-800 dark:text-blue-300 font-medium">{t('events.youreHosting')}</p>
            </div>
          )}

          {(isRsvped || isHost) && (
            <div className="mb-6 flex flex-wrap gap-2">
              <button
                onClick={toggleNotif}
                disabled={notifSaving}
                className="flex items-center gap-1.5 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-50 touch-manipulation"
                title={notifOn ? 'Notifications on — tap to mute this event' : 'Notifications off — tap to turn on'}
              >
                {notifOn ? <Bell className="w-4 h-4 text-blue-500" /> : <BellOff className="w-4 h-4 text-gray-400" />}
                {notifOn ? 'Notifications on' : 'Notifications off'}
              </button>
              <button
                onClick={() => setShowCalendarMenu(true)}
                className="flex items-center gap-1.5 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              >
                <CalendarPlus className="w-4 h-4 text-blue-500" />
                Add to Calendar
              </button>
              <button
                onClick={() => setShowInviteModal(true)}
                className="flex items-center gap-1.5 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              >
                <UserPlus className="w-4 h-4 text-teal-500" />
                Invite Friends
              </button>
            </div>
          )}

          {isGuestRsvped && (
            <div className="mb-6 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
              <p className="text-green-800 dark:text-green-300 font-medium">You're going! The location is unlocked below.</p>
              <p className="text-green-700/80 dark:text-green-300/70 text-sm mt-1">
                Want to help out, chat, or save this event? <button type="button" onClick={() => onRequireAuth?.()} className="underline font-medium">Create a free account</button>.
              </p>
            </div>
          )}

          {/* Other upcoming dates in this series — see them all and RSVP to
              each (or all at once). Hidden for one-off events. */}
          {event.recurrence_group_id && (
            <EventSeriesPanel
              recurrenceGroupId={event.recurrence_group_id}
              currentEventId={eventId}
              onOpenEvent={onOpenEvent}
              onRequireAuth={onRequireAuth}
              onChanged={() => checkRsvpStatus()}
            />
          )}

          {/* Capacity only "fills" when the host set a real limit (>0). At that
              point RSVPs join a waitlist instead of being turned away. */}
          {isWaitlisted && !isHost && (
            <div className="mb-4 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
              <p className="text-amber-800 dark:text-amber-300 font-medium">You're on the waitlist</p>
              <p className="text-amber-700/80 dark:text-amber-300/70 text-sm mt-1">
                This event is full. We'll notify you the moment a spot opens up.
              </p>
            </div>
          )}

          {/* Once an event is over, RSVPs are closed (the DB rejects them too). */}
          {!isRsvped && !isWaitlisted && !isHost && !isGuestRsvped && isEventPast(event) && (
            <p className="w-full py-4 rounded-lg font-semibold text-lg text-center bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400">
              This event has ended
            </p>
          )}

          {!isRsvped && !isWaitlisted && !isHost && !isGuestRsvped && !isEventPast(event) && (() => {
            // Viewers never see the headcount or capacity — only whether the
            // event is full, so they can choose to join the waitlist.
            const isFull = (event.capacity || 0) > 0 && attendeeCount >= (event.capacity || 0);
            const paid = isPaidEvent(event);
            const contrib = acceptsContribution(event);
            const minC = minPriceCents(event);
            const priceLabel = formatPrice(minC, event.currency);
            // Hosts can turn off guest RSVPs (allow_guest_rsvp). When off, a
            // signed-out viewer must create an account first — so prompt sign-in
            // instead of opening the guest form that the backend would reject.
            // Paid events also require an account (guests can't be ticketed).
            const guestsBlocked = isGuest && (event.allow_guest_rsvp === false || paid);
            // Paid events don't waitlist — once full they're simply sold out, so
            // nobody pays for a seat they might not get.
            const soldOut = paid && isFull;
            return (
              <>
                {isFull && !paid && (
                  <p className="mb-2 text-sm text-center text-gray-500 dark:text-gray-400">
                    This event is full — join the waitlist and we'll notify you if a spot opens.
                  </p>
                )}
                {soldOut && (
                  <p className="mb-2 text-sm text-center text-gray-500 dark:text-gray-400">
                    This event is sold out.
                  </p>
                )}
                {guestsBlocked && (
                  <p className="mb-2 text-sm text-center text-gray-500 dark:text-gray-400">
                    {paid ? 'Sign in to buy a ticket for this event.' : 'The host asks that you sign in to RSVP for this event.'}
                  </p>
                )}
                <button
                  disabled={soldOut}
                  onClick={() =>
                    soldOut
                      ? undefined
                      : guestsBlocked
                        ? onRequireAuth?.()
                        : isGuest
                          ? setShowGuestRsvp(true)
                          : setShowRsvpDisclaimer(true)
                  }
                  className={`w-full py-4 rounded-lg font-semibold text-lg transition-colors ${
                    soldOut
                      ? 'bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500 cursor-not-allowed'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  {soldOut
                    ? 'Sold out'
                    : guestsBlocked
                      ? (paid ? 'Sign in to buy ticket' : 'Sign in to RSVP')
                      : isFull
                        ? 'Join the waitlist'
                        : paid
                          ? `Buy ticket · from ${priceLabel}`
                          : t('events.rsvpNow')}
                </button>
                {paid && !soldOut && !guestsBlocked && (
                  <p className="mt-2 text-xs text-center text-gray-500 dark:text-gray-400">
                    Pay what you want, from {priceLabel}. Service &amp; processing fees added at checkout.
                  </p>
                )}
                {/* Optional events: RSVP is free (button above) and contributing
                    is a separate, voluntary step. */}
                {contrib && !guestsBlocked && !isGuest && (
                  <button
                    type="button"
                    onClick={() => setPayKind('contribution')}
                    className="mt-3 w-full py-3 rounded-lg font-semibold border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
                  >
                    Contribute · suggested {priceLabel}
                  </button>
                )}
              </>
            );
          })()}

          {/* Already attending an optional event and haven't paid yet → let them
              contribute. (Required events are always paid before they get here.) */}
          {isRsvped && !isHost && acceptsContribution(event) && !userPaid && (
            <button
              type="button"
              onClick={() => setPayKind('contribution')}
              className="w-full mb-3 py-3 rounded-lg font-semibold border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
            >
              Contribute · suggested {formatPrice(minPriceCents(event), event.currency)}
            </button>
          )}

          {(isRsvped || isWaitlisted) && !isHost && (
            <button
              onClick={handleCancelRSVP}
              className="w-full py-4 rounded-lg font-semibold text-lg bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 hover:bg-red-200 dark:hover:bg-red-900/50 transition-colors"
            >
              {userPaid ? 'Cancel & refund' : isWaitlisted ? 'Leave waitlist' : t('events.notGoing')}
            </button>
          )}

          <div className="space-y-6 mt-8">
            {/* Open in Maps — only when the viewer is allowed to see the address */}
            {shownAddress && (() => {
              const visibility = event.address_visibility || 'public';
              const canSeeAddress = isHost || isRsvped || isGuestRsvped
                || (!isGuest && visibility === 'public');
              return canSeeAddress;
            })() && (
              <div className="p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
                <a
                  href={mapLinkFor(shownAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium"
                >
                  <MapPin className="w-4 h-4" />
                  Open in Maps
                </a>
              </div>
            )}

            {/* Invite Code for Private Events */}
            {isPrivateEvent && isHost && event.invite_code && (
              <div className="p-4 bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 rounded-lg">
                <p className="text-sm text-purple-600 dark:text-purple-400 mb-3 font-medium">Invite Code</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 font-mono text-lg font-bold text-purple-700 dark:text-purple-300 bg-white dark:bg-gray-800 px-4 py-3 rounded-lg border border-purple-200 dark:border-purple-700">
                    {event.invite_code}
                  </code>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(event.invite_code || '');
                      toast.success('Copied!');
                    }}
                    className="p-3 bg-white dark:bg-gray-800 border border-purple-200 dark:border-purple-700 rounded-lg hover:bg-purple-50 dark:hover:bg-gray-700 transition-colors"
                    title="Copy invite code"
                  >
                    <Copy className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                  </button>
                </div>
              </div>
            )}

            {/* Hosts */}
            <CoHostManager
              eventId={eventId}
              isHost={isHost}
              eventTitle={event?.title}
              eventDate={event?.date}
              eventTime={event?.time}
              hostName={event?.users?.name}
              hostId={event?.host_id}
              hostAvatarUrl={(event?.users as { avatar_url?: string } | undefined)?.avatar_url}
              hostIsVerified={(event?.users as { is_verified?: boolean } | undefined)?.is_verified}
              onViewProfile={onViewProfile}
            />

            {/* Check-in - only for hosts and organizers */}
            {(isHost || isOrganizer) && (
              <CheckInButton eventId={eventId} isHost={isHost} isRsvped={isRsvped} />
            )}

            {/* Post-event friend suggestions */}
            {event && new Date(event.date) < new Date() && (
              <div className="p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
                <PostEventFriendSuggestions eventId={eventId} eventTitle={event.title} />
              </div>
            )}

            {/* Recap photos live under event details. */}
            {event && (
              <EventRecapPhotos
                eventId={eventId}
                hostId={event.host_id}
                canUpload={Boolean(isHost || isRsvped)}
              />
            )}

            {/* Topics created inside this event (approved + the viewer's own
                pending ones), badged until an admin/mod approves them. */}
            <EventTopicsSection eventId={eventId} eventTitle={event?.title} onViewTopic={onViewTopic} onRequireAuth={onRequireAuth} />

            {/* Event notes — write during/after; organizers & admins see all,
                admins can curate them into a new discussion topic. */}
            {event && (isRsvped || isHost || isOrganizer || isCoHost || isAdmin) && (
              <div className="p-4 bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-lg">
                <EventNotesSection
                  eventId={eventId}
                  eventTitle={event.title}
                  canCurate={Boolean(isHost || isOrganizer || isCoHost || isAdmin)}
                  isAdmin={isAdmin}
                />
              </div>
            )}
          </div>
          </div>
          </div>
        ) : activeTab === 'help' ? (
          <>
            <EventHelpRequests eventId={eventId} eventTitle={event.title} isHost={isHost} teamCode={teamCode} onRequireAuth={onRequireAuth} />

            {/* Event polls — attendees vote, host/co-hosts create. */}
            <div className="border-t border-gray-200 dark:border-gray-700 mt-2 p-4">
              <PollsSection scope={{ eventId }} canCreate={isHost || isCoHost || isOrganizer} />
            </div>

            {/* Organizer group chat now lives under Help Needed (below the
                requests and roles), for hosts and organizers only. */}
            {canAccessOrganizerChat && (
              <div className="border-t border-gray-200 dark:border-gray-700 mt-2">
                <div className="px-4 py-2 bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800">
                  <p className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1">
                    <Shield size={12} />
                    {t('chat.organizerChat')} - {isHost ? 'Host' : isCoHost ? 'Co-Host' : 'Organizer'}
                  </p>
                </div>
                <div className="h-[55vh] overflow-y-auto p-4 space-y-4">
                  {orgMessages.length === 0 ? (
                    <div className="text-center py-12 text-gray-500 dark:text-gray-400">
                      <Shield className="w-12 h-12 mx-auto mb-2 opacity-50" />
                      <p>{t('chat.noMessages')}</p>
                      <p className="text-sm mt-1">{t('chat.beFirst')}</p>
                    </div>
                  ) : (
                    orgMessages.map((message) => (
                      <div key={message.id} className={`flex ${message.sender_id === user?.id ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[70%] ${message.sender_id === user?.id ? 'bg-amber-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-white'} rounded-lg px-4 py-2`}>
                          {message.sender_id !== user?.id && (
                            <div className="font-semibold text-sm mb-1">{message.sender?.name || 'Unknown'}</div>
                          )}
                          {message.attachment_url && (
                            <ChatAttachment
                              path={message.attachment_url}
                              type={message.attachment_type}
                              name={message.attachment_name}
                              isOwn={message.sender_id === user?.id}
                            />
                          )}
                          {message.content && (
                            <div className="text-sm whitespace-pre-wrap break-words">{linkifyMessage(message.content, message.sender_id === user?.id)}</div>
                          )}
                          <div className={`text-xs mt-1 ${message.sender_id === user?.id ? 'text-amber-200' : 'text-gray-500 dark:text-gray-400'}`}>
                            {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={orgMessagesEndRef} />
                </div>
                <div className="border-t border-gray-200 dark:border-gray-700 p-4">
                  <div className="flex gap-2 items-center">
                    <input
                      ref={orgFileInputRef}
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip"
                      className="hidden"
                      onChange={handleOrgAttach}
                    />
                    <button
                      onClick={() => orgFileInputRef.current?.click()}
                      disabled={orgUploading || sending}
                      title="Attach a picture or file"
                      aria-label="Attach a picture or file"
                      className="p-2 text-gray-500 dark:text-gray-400 hover:text-amber-600 dark:hover:text-amber-400 disabled:opacity-50 transition-colors"
                    >
                      <Paperclip size={20} />
                    </button>
                    <input
                      type="text"
                      value={orgMessageContent}
                      onChange={(e) => setOrgMessageContent(e.target.value)}
                      onKeyPress={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendOrgMessage(); } }}
                      placeholder={orgUploading ? 'Uploading…' : t('chat.typePlaceholder')}
                      className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-full bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                    />
                    <button
                      onClick={() => sendOrgMessage()}
                      disabled={!orgMessageContent.trim() || sending || orgUploading}
                      className="p-2 bg-amber-600 text-white rounded-full hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      <Send size={20} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : activeTab === 'people' ? (
          <div className="p-6">
            <AttendeeList
              eventId={eventId}
              isHost={isHost}
              isRsvped={isRsvped}
              onRsvp={isEventPast(event) ? undefined : () => setShowRsvpDisclaimer(true)}
            />
          </div>
        ) : (
          <div className="flex flex-col h-[calc(100vh-120px)]">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <EventAnnouncements eventId={eventId} canPost={isHost || isOrganizer} />
              {messages.length === 0 ? (
                <div className="text-center py-12 text-gray-500 dark:text-gray-400">
                  <MessageCircle className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>{t('chat.noMessages')}</p>
                  <p className="text-sm mt-1">{t('chat.beFirst')}</p>
                </div>
              ) : (
                messages.map((message) => (
                  <div key={message.id} className={`flex ${message.sender_id === user?.id ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[70%] ${message.sender_id === user?.id ? 'bg-blue-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-white'} rounded-lg px-4 py-2`}>
                      {message.sender_id !== user?.id && (
                        <div className="font-semibold text-sm mb-1">{message.sender?.name || 'Unknown User'}</div>
                      )}
                      <div className="text-sm whitespace-pre-wrap break-words">{message.content}</div>
                      <div className={`text-xs mt-1 ${message.sender_id === user?.id ? 'text-blue-200' : 'text-gray-500 dark:text-gray-400'}`}>
                        {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>
            <div className="border-t border-gray-200 dark:border-gray-700 p-4">
              {typingLabel && (
                <div className="mb-2 flex items-center">
                  <div className="inline-flex items-center gap-2 rounded-full bg-gray-100 dark:bg-gray-700 px-3 py-1 text-xs text-gray-600 dark:text-gray-300">
                    <span>{typingLabel}</span>
                    <span className="flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-gray-500 animate-bounce" />
                      <span className="h-1.5 w-1.5 rounded-full bg-gray-500 animate-bounce" style={{ animationDelay: '120ms' }} />
                      <span className="h-1.5 w-1.5 rounded-full bg-gray-500 animate-bounce" style={{ animationDelay: '240ms' }} />
                    </span>
                  </div>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={messageContent}
                  onChange={handleMessageInputChange}
                  onKeyPress={handleKeyPress}
                  placeholder={t('chat.typePlaceholder')}
                  className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-full bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                <button
                  onClick={sendMessage}
                  disabled={!messageContent.trim() || sending}
                  className="p-2 bg-blue-600 text-white rounded-full hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  <Send size={20} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showEditModal && event && (
        <EditEventModal
          event={event}
          onClose={() => setShowEditModal(false)}
          onSaved={() => { fetchEvent(); }}
        />
      )}

      {showInviteModal && event && (
        <InviteFriendsModal
          eventId={eventId}
          eventTitle={event.title}
          shortCode={event.short_code}
          recurrenceGroupId={event.recurrence_group_id}
          onClose={() => setShowInviteModal(false)}
        />
      )}

      {showCalendarMenu && event && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40 p-4"
          onClick={() => setShowCalendarMenu(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-5 pb-2">
              <h3 className="text-base font-semibold text-gray-900 dark:text-white">Add to calendar</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">Choose where to save this event.</p>
            </div>
            <button
              onClick={() => { addToAppleCalendar(); setShowCalendarMenu(false); }}
              className="w-full flex items-center gap-3 px-5 py-3.5 text-left text-sm text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              <Calendar className="w-5 h-5 text-gray-700 dark:text-gray-300" />
              Apple Calendar
            </button>
            <button
              onClick={() => { addToGoogleCalendar(); setShowCalendarMenu(false); }}
              className="w-full flex items-center gap-3 px-5 py-3.5 text-left text-sm text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors border-t border-gray-100 dark:border-gray-700"
            >
              <CalendarPlus className="w-5 h-5 text-blue-500" />
              Google Calendar
            </button>
            <button
              onClick={() => setShowCalendarMenu(false)}
              className="w-full px-5 py-3.5 text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors border-t border-gray-100 dark:border-gray-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showRsvpDisclaimer && event && (
        <RSVPDisclaimerModal
          event={event}
          isOpen={showRsvpDisclaimer}
          onClose={() => setShowRsvpDisclaimer(false)}
          onConfirm={async () => {
            await handleRSVP();
            setShowRsvpDisclaimer(false);
          }}
        />
      )}

      {showGuestRsvp && event && (
        <GuestRsvpModal
          eventTitle={event.title}
          onSubmit={submitGuestRsvp}
          onClose={() => setShowGuestRsvp(false)}
          onRequireAuth={onRequireAuth}
        />
      )}

      {showTeamBoard && teamCode && event && (
        <TeamBoard
          eventId={eventId}
          teamCode={teamCode}
          pick={teamPick}
          onClose={() => setShowTeamBoard(false)}
          onRequireAuth={() => { setShowTeamBoard(false); onRequireAuth?.(); }}
          onClaimed={() => { fetchAttendeeCount(eventId); }}
        />
      )}

      {showHostActions && (
        <div
          className="fixed inset-0 z-20"
          onClick={() => setShowHostActions(false)}
        />
      )}

      {showCancelConfirm && event && (
        <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4 overflow-y-auto" onClick={() => !cancellingEvent && setShowCancelConfirm(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Cancel this event?</h3>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                  Everyone who RSVP'd will be notified that "{event.title}" was cancelled.
                  {isPaidEvent(event) ? ' All ticket-holders will be refunded their ticket price.' : ''} This can't be undone.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setShowCancelConfirm(false)}
                disabled={cancellingEvent}
                className="flex-1 px-4 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg font-medium hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
              >
                Never mind
              </button>
              <button
                onClick={cancelEvent}
                disabled={cancellingEvent}
                className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {cancellingEvent ? 'Cancelling...' : 'Cancel event'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAdminDeleteConfirm && event && (
        <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4 overflow-y-auto" onClick={() => !adminDeleting && setShowAdminDeleteConfirm(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Delete this event?</h3>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                  Permanently remove "{event.title}" and all its RSVPs, announcements, and chat. This bypasses the host's normal cancel flow — use only for spam or policy violations.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setShowAdminDeleteConfirm(false)}
                disabled={adminDeleting}
                className="flex-1 px-4 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg font-medium hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
              >
                Never mind
              </button>
              <button
                onClick={deleteEventAsAdmin}
                disabled={adminDeleting}
                className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {adminDeleting ? 'Deleting...' : 'Delete event'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showHostDeleteConfirm && event && (
        <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4 overflow-y-auto" onClick={() => !hostDeleting && setShowHostDeleteConfirm(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                  {isPaidEvent(event) ? 'Cancel & refund this event?' : 'Delete this event?'}
                </h3>
                {isPaidEvent(event) ? (
                  <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                    Everyone who bought a ticket for "{event.title}" will be refunded their ticket price, and the event
                    will be cancelled. This can't be undone.
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                      "{event.title}" will be permanently removed — all RSVPs, chat, and photos will be gone. This can't be undone.
                    </p>
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
                      If you want to keep a record but stop new RSVPs, use Cancel Event instead.
                    </p>
                  </>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setShowHostDeleteConfirm(false)}
                disabled={hostDeleting}
                className="flex-1 px-4 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg font-medium hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
              >
                Never mind
              </button>
              <button
                onClick={deleteEventAsHost}
                disabled={hostDeleting}
                className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {hostDeleting
                  ? (isPaidEvent(event) ? 'Refunding...' : 'Deleting...')
                  : (isPaidEvent(event) ? 'Cancel & refund all' : 'Delete event')}
              </button>
            </div>
          </div>
        </div>
      )}

      {payKind && event && (
        <EventPayModal
          isOpen={!!payKind}
          onClose={() => setPayKind(null)}
          eventId={event.id}
          kind={payKind}
          minCents={minPriceCents(event)}
          currency={event.currency}
        />
      )}

      {showPostponeModal && event && (
        <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4 overflow-y-auto" onClick={() => !postponing && setShowPostponeModal(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center flex-shrink-0">
                <CalendarClock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Postpone event</h3>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                  Pick a new date and time. Everyone who RSVP'd will be notified.
                </p>
              </div>
            </div>
            <div className="space-y-3 mb-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">New date</label>
                <input
                  type="date"
                  value={postponeDate}
                  onChange={e => setPostponeDate(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">New time</label>
                <TwelveHourTimePicker value={postponeTime} onChange={setPostponeTime} />
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setShowPostponeModal(false)}
                disabled={postponing}
                className="flex-1 px-4 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg font-medium hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={postponeEvent}
                disabled={postponing || !postponeDate || !postponeTime}
                className="flex-1 px-4 py-2.5 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 disabled:opacity-50"
              >
                {postponing ? 'Saving...' : 'Reschedule & notify'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showRepeatModal && event && (
        <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4 overflow-y-auto" onClick={() => !repeating && setShowRepeatModal(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-6 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-teal-100 dark:bg-teal-900/30 flex items-center justify-center flex-shrink-0">
                <Repeat className="w-5 h-5 text-teal-600 dark:text-teal-400" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Repeat this event</h3>
                <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                  Creates a copy for each date up to your end date (up to 26). Each one is its own event with its own RSVPs, chat, and roles.
                </p>
              </div>
            </div>
            <div className="space-y-3 mb-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">How often</label>
                <select
                  value={repeatFreq}
                  onChange={e => setRepeatFreq(e.target.value as Recurrence)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                >
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Every 2 weeks</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Repeat until</label>
                <input
                  type="date"
                  value={repeatUntil}
                  min={event.date}
                  onChange={e => setRepeatUntil(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setShowRepeatModal(false)}
                disabled={repeating}
                className="flex-1 px-4 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg font-medium hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={repeatEvent}
                disabled={repeating || !repeatUntil}
                className="flex-1 px-4 py-2.5 bg-teal-600 text-white rounded-lg font-medium hover:bg-teal-700 disabled:opacity-50"
              >
                {repeating ? 'Creating…' : 'Create repeats'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showTopicCard && attachedTopic && (
        <AttachedTopicPopup
          topic={attachedTopic}
          onClose={() => setShowTopicCard(false)}
          onOpenFull={onViewTopic ? () => { setShowTopicCard(false); onViewTopic(attachedTopic.id); } : undefined}
        />
      )}
    </div>
  );
};

// The event's discussion topic, shown as the actual card in a pop-in overlay.
const AttachedTopicPopup: React.FC<{ topic: any; onClose: () => void; onOpenFull?: () => void }> = ({ topic, onClose, onOpenFull }) => {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(r);
  }, []);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60" onClick={onClose}>
      <div
        className={`relative w-full max-w-md transition-all duration-200 ease-out ${shown ? 'opacity-100 scale-100' : 'opacity-0 scale-90'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute -top-3 -right-3 z-10 w-8 h-8 rounded-full bg-white dark:bg-gray-800 shadow-lg flex items-center justify-center text-gray-600 dark:text-gray-200"
        >
          <XCircle className="w-5 h-5" />
        </button>
        <TopicCard
          topic={topic}
          isLiked={false}
          isBookmarked={false}
          onLike={() => {}}
          onBookmark={() => {}}
          onShare={() => {}}
          onEdit={() => {}}
          onView={() => onOpenFull?.()}
          cardStyle="game"
          readOnly
        />
      </div>
    </div>
  );
};
