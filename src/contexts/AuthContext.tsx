import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { AppRole } from '@/types/database';
import { resetAnalytics } from '@/lib/analytics';
import { isSameAccount } from '@/lib/sameAccount';
interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  userRole: AppRole | null;
  isOwner: boolean;
  signUp: (email: string, password: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState<AppRole | null>(null);
  // The account whose role is loaded or loading, readable from the auth callback.
  const accountRef = useRef<User | null>(null);
  const isOwner = Boolean(user?.email && import.meta.env.VITE_OWNER_EMAIL &&
    user.email.toLowerCase() === import.meta.env.VITE_OWNER_EMAIL.toLowerCase());
  const fetchUserRole = async (account: User) => {
    let role: AppRole = 'user';
    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', account.id)
        .maybeSingle();
      if (!error && data) role = data.role as AppRole;
    } catch {
      // Keep the least-privileged role.
    }
    // Signed out or switched accounts while this was loading: not our answer.
    if (accountRef.current !== account) return;
    setUserRole(role);
    setLoading(false);
  };
  useEffect(() => {
    const applySession = (session: Session | null) => {
      setSession(session);
      const next = session?.user ?? null;
      // Repeat events keep the same user object and never show the loading
      // state, so open pages stay mounted with their unsaved text.
      if (isSameAccount(accountRef.current, next)) return;
      accountRef.current = next;
      setUser(next);
      setUserRole(null);
      if (next) {
        setLoading(true);
        // Deferred: supabase calls inside the auth callback can deadlock.
        setTimeout(() => { void fetchUserRole(next); }, 0);
      } else {
        setLoading(false);
      }
    };
    supabase.auth.getSession().then(({ data: { session } }) => applySession(session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => applySession(session));
    return () => subscription.unsubscribe();
  }, []);
  const signUp = async (email: string, password: string) => {
    const { error } = await supabase.auth.signUp({ email, password });
    return { error };
  };
  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  };
  const signOut = async () => {
    // Drop any founding-cohort analytics identity first, so events on a
    // shared device after sign-out are anonymous with a fresh distinct_id.
    resetAnalytics();
    // Global sign-out revokes the refresh token server-side, but supabase-js
    // keeps the local session when that request errors (network, 5xx) — and
    // the error was previously ignored, so the persisted session restored
    // on the next page and bounced the owner straight back to /console.
    // Fall back to a local sign-out, then purge any persisted auth keys so
    // sign-out always sticks locally even if the server is unreachable.
    const { error } = await supabase.auth.signOut();
    if (error) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    }
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // Storage unavailable (private mode etc.) — local state below still clears.
    }
    accountRef.current = null;
    setUser(null);
    setSession(null);
    setUserRole(null);
    setLoading(false);
  };
  return (
    <AuthContext.Provider value={{ user, session, loading, userRole, isOwner, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
