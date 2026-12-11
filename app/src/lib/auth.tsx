import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { forgetPushToken } from './push';
import { supabase } from './supabase';
import type { Employee } from './types';

type AuthState = {
  ready: boolean;
  session: Session | null;
  me: Employee | null;
  // Set when a signed-in user has no active employee row (deactivated or removed).
  blockedReason: string | null;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>; // after the signed-in person's own row changes (e.g. new photo)
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Employee | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    async function load(s: Session | null) {
      if (!s) {
        if (alive) { setSession(null); setMe(null); setReady(true); }
        return;
      }
      const { data, error } = await supabase.from('employees').select('*').eq('id', s.user.id).maybeSingle();
      if (!alive) return;
      if (error) {
        // Network trouble: keep the saved session, show a notice, retry every 5 s.
        setSession(s);
        setBlockedReason('No internet connection. Retrying…');
        setReady(true);
        setTimeout(() => alive && load(s), 5000);
        return;
      }
      if (!data || !data.is_active) {
        setBlockedReason('This email is not registered with Venxr People. Contact HR.');
        await supabase.auth.signOut();
        return;
      }
      setBlockedReason(null);
      setSession(s);
      setMe(data as Employee);
      setReady(true);
    }

    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Defer: supabase-js forbids awaiting other supabase calls inside this callback.
        setTimeout(() => load(s), 0);
      } else if (event === 'TOKEN_REFRESHED') {
        setSession(s);
      }
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  async function refreshMe() {
    if (!me) return;
    const { data } = await supabase.from('employees').select('*').eq('id', me.id).maybeSingle();
    if (data) setMe(data as Employee);
  }

  async function signOut() {
    await forgetPushToken().catch(() => {}); // needs the session, so before signing out
    await supabase.auth.signOut();
    qc.clear();
  }

  return (
    <AuthContext.Provider value={{ ready, session, me, blockedReason, signOut, refreshMe }}>{children}</AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

// Signed-in screens only: the auth gate guarantees `me` is set.
export function useMe(): Employee {
  const { me } = useAuth();
  if (!me) throw new Error('useMe called before sign-in');
  return me;
}

export function isManagerOrAdmin(me: Employee, hasReports: boolean): boolean {
  return me.role === 'admin' || me.role === 'super_admin' || hasReports;
}
