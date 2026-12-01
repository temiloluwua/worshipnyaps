import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';

// Supabase configuration
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Inside the native app the launch URL is `capacitor://localhost`. Letting
// supabase-js parse that URL for a PKCE session on every cold start is both
// pointless (the OAuth callback arrives via the custom-scheme deep link, which
// useOAuthDeepLink exchanges explicitly) and a known source of native launch
// fragility. Only detect-session-in-URL on the web build, where the OAuth
// redirect really does come back in window.location.
const isNative = Capacitor.isNativePlatform();

// Validate configuration
if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Missing Supabase configuration. Some features may not work.');
}

export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '', {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: !isNative,
    flowType: 'pkce',
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
  global: {
    headers: {
      'X-Client-Info': 'worship-and-yapps',
    },
  },
});

// Test connection with better error handling
export const testConnection = async () => {
  try {
    const { error } = await supabase.from('users').select('count').limit(1).maybeSingle();
    if (error) {
      console.error('Database connection test failed:', error);
      return false;
    }
    console.log('Supabase client initialized successfully:', supabaseUrl);
    return true;
  } catch (err) {
    console.error('Failed to connect to Supabase:', err);
    return false;
  }
};

// Database types
export interface UserProfile {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role: 'member' | 'host' | 'admin';
  is_approved: boolean;
  is_verified?: boolean;
  avatar_url?: string;
  bio?: string;
  city?: string;
  age?: number;
  birthdate?: string | null;
  // Age bucket from the 18+ gate. null = not yet answered.
  is_adult?: boolean | null;
  relationship_status?: 'single' | 'married' | 'in_a_relationship' | 'engaged' | 'prefer_not_to_say';
  interests?: string[];
  spiritual_gifts?: string[];
  // Optional self-described point in their faith journey. See src/lib/faithStages.ts.
  faith_stage?: 'curious' | 'new' | 'growing' | 'mature' | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaSegment {
  label: string;
  time?: string;   // "HH:MM" (24h), optional
  note?: string;   // optional detail
}

export interface DescriptionTemplate {
  whatToExpect?: string;
  // Structured "gathering flow" (Fellowship, Worship, Prayer, Yap, ...).
  agenda?: AgendaSegment[];
  whatToBring?: string[]; // legacy — now handled as Help Requests (kept for old data)
  parkingDirections?: string;
  contactInfo?: string;
  specialNotes?: string;
}

export interface Event {
  id: string;
  title: string;
  type: 'bible-study' | 'basketball-yap' | 'hiking-yap' | 'other';
  description: string;
  description_template?: DescriptionTemplate;
  date: string;
  time: string;
  location_id: string;
  host_id: string;
  capacity: number;
  attendees?: number;
  // Minimum/suggested amount in cents. Paid events route payment through Stripe.
  price_cents?: number;
  currency?: string;
  // 'free' | 'optional' (attend free or contribute >= min) | 'required' (must pay >= min).
  payment_mode?: 'free' | 'optional' | 'required';
  is_private: boolean;
  visibility: 'public' | 'private' | 'friends_only' | 'friends_of_friends';
  address_visibility?: 'general_area' | 'attendees_only' | 'public';
  // When true (default), people with the link can RSVP as a guest (no account)
  // and unlock the location. Hosts can turn this off.
  allow_guest_rsvp?: boolean;
  area_lat?: number | null;
  area_lng?: number | null;
  event_type?: 'bible_study' | 'yap' | 'church' | 'evangelism' | 'volunteering';
  topic_id?: string | null;
  study_topic?: string;
  session_purpose?: string;
  location_type?: 'home' | 'church' | 'park' | 'cafe' | 'online';
  yap_vibe?: string;
  bring_note?: string;
  recurrence?: 'weekly' | 'biweekly' | 'monthly' | null;
  recurrence_group_id?: string | null;
  is_recurrence_child?: boolean;
  invite_code?: string;
  short_code?: string | null;
  status: 'upcoming' | 'ongoing' | 'completed' | 'cancelled';
  is_draft?: boolean;
  created_at: string;
  updated_at: string;
  locations?: {
    id: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  };
  users?: {
    id: string;
    name: string;
    email: string;
  };
}

export interface EventAttendee {
  id: string;
  event_id: string;
  user_id: string;
  status: 'registered' | 'attended' | 'cancelled' | 'waitlisted';
  registered_at: string;
  payment_status?: 'none' | 'paid' | 'refunded';
  stripe_checkout_session_id?: string | null;
  amount_paid_cents?: number | null;
}

export type CommunityCategory = 'prayer_point' | 'testimony' | 'bible_study' | 'question' | 'general' | 'meme';

export interface Topic {
  id: string;
  title: string;
  category: string;
  community_category?: CommunityCategory;
  content: string;
  author_id: string;
  tags: string[];
  is_pinned: boolean;
  view_count: number;
  created_at: string;
  updated_at: string;
  questions?: string[];
  bibleReference?: string;
  bible_verse?: string;
  event_id?: string | null;
  moderation_status?: 'pending' | 'approved' | 'rejected';
  users?: {
    id: string;
    name: string;
    email: string;
    avatar_url?: string;
  };
}

export interface CommunityPost {
  id: string;
  author_id: string;
  title: string;
  content?: string;
  tags: string[];
  image_url?: string;
  bible_verse?: string;
  community_category?: CommunityCategory;
  visibility: 'public' | 'friends_only';
  // A post can share one of the host's events (and flag it needs volunteers),
  // or be filled in automatically when a scheduling poll is finalized.
  event_id?: string | null;
  needs_help?: boolean;
  is_pinned: boolean;
  is_featured?: boolean;
  featured_at?: string | null;
  featured_by?: string | null;
  view_count: number;
  created_at: string;
  updated_at: string;
  users?: {
    id: string;
    name: string;
    email?: string;
    avatar_url?: string;
    city?: string;
  };
}

export interface EventHelpRequest {
  id: string;
  event_id: string;
  request_type: 'prayer' | 'worship' | 'tech' | 'discussion' | 'hospitality' | 'food' | 'setup' | 'other';
  title: string;
  description?: string;
  status: 'open' | 'filled' | 'in_progress';
  assigned_user_id?: string;
  created_at: string;
  assigned_user?: {
    name: string;
    avatar_url?: string;
  };
}

export interface TopicRequest {
  id: string;
  title: string;
  description?: string;
  bible_verse?: string;
  category: string;
  requested_by: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_notes?: string;
  created_at: string;
  reviewed_at?: string;
  requester?: {
    name: string;
    avatar_url?: string;
  };
}

export interface Comment {
  id: string;
  topic_id: string;
  author_id: string;
  content: string;
  parent_id?: string;
  created_at: string;
  updated_at: string;
}

export interface Connection {
  id: string;
  user_id: string;
  connected_user_id: string;
  status: 'active' | 'blocked';
  connected_at: string;
  notes?: string;
  met_at_event_id?: string;
}

export interface ConnectionRequest {
  id: string;
  from_user_id: string;
  to_user_id: string;
  status: 'pending' | 'accepted' | 'declined';
  message?: string;
  event_id?: string;
  created_at: string;
  responded_at?: string;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  recipient_id?: string;
  channel: string;
  content: string;
  is_read: boolean;
  created_at: string;
  attachment_url?: string | null;
  attachment_type?: 'image' | 'file' | null;
  attachment_name?: string | null;
  sender?: {
    id: string;
    name: string;
    avatar_url?: string;
  };
}

export interface EventInvitation {
  id: string;
  event_id: string;
  inviter_id: string;
  invitee_id: string;
  status: 'pending' | 'accepted' | 'declined';
  message?: string;
  created_at: string;
  responded_at?: string;
  event?: Event;
  inviter?: UserProfile;
}
