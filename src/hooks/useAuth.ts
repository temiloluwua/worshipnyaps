import { useState, useEffect, useRef } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { setSentryUser } from '../lib/sentry';

interface Profile {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role: string;
  is_approved: boolean;
  avatar_url?: string;
  bio?: string;
  city?: string;
  birthdate?: string | null;
  // Age bucket from the 18+ gate. null = not yet answered.
  is_adult?: boolean | null;
  banned_at?: string | null;
  banned_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  // Supabase fires getSession() AND the initial onAuthStateChange on mount,
  // each calling fetchProfile() with the same id — a duplicate users?id=…
  // request every pageload (Sentry JAVASCRIPT-REACT-3 N+1). Track the id we've
  // already fetched so the second call no-ops. Reset on sign-out/error so a
  // real re-fetch still happens.
  const fetchedProfileIdRef = useRef<string | null>(null);

  const fetchProfile = async (userId: string) => {
    if (fetchedProfileIdRef.current === userId) return;
    fetchedProfileIdRef.current = userId;
    // On a brand-new OAuth (Google/Apple) sign-up, the public.users row is
    // created by the handle_new_user trigger a beat after the auth user
    // exists. The auth listener fires once, so if we fetch before the trigger
    // commits we'd get null and never onboard. Retry a few times to catch it.
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (error) {
        console.error('Failed to fetch profile:', error);
        fetchedProfileIdRef.current = null; // allow a retry on the next auth event
        return;
      }
      if (data) {
        setProfile(data);
        return;
      }
      // No row yet — wait and retry (250ms, 500ms, 750ms).
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
    // Still nothing after retries. Don't blow away a profile we already have
    // for this same user — a transient empty read on a token refresh was
    // making the header avatar flip from the real initial to a default "U".
    // Only clear if the loaded profile belongs to a different (or no) user.
    setProfile((prev) => (prev && prev.id === userId ? prev : null));
  };

  useEffect(() => {
    let mounted = true;

    const timeout = setTimeout(() => {
      if (mounted && loading) {
        setLoading(false);
      }
    }, 5000);

    supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
      if (!mounted) return;
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
      setSentryUser(currentSession?.user ? { id: currentSession.user.id, email: currentSession.user.email } : null);
      if (currentSession?.user) {
        fetchProfile(currentSession.user.id);
      }
      setLoading(false);
    }).catch(() => {
      if (mounted) setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      if (!mounted) return;
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
      setSentryUser(currentSession?.user ? { id: currentSession.user.id, email: currentSession.user.email } : null);
      if (currentSession?.user) {
        fetchProfile(currentSession.user.id);
      } else {
        fetchedProfileIdRef.current = null;
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      clearTimeout(timeout);
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
    fetchedProfileIdRef.current = null;
    setProfile(null);
  };

  const deleteAccount = async () => {
    const { error } = await supabase.rpc('delete_user_account');
    if (error) throw error;
    await supabase.auth.signOut();
    setProfile(null);
    setUser(null);
    setSession(null);
  };

  return {
    user,
    session,
    profile,
    loading,
    signOut,
    deleteAccount,
  };
}