import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { AppRole } from '@/types/database';
import { resetAnalytics } from '@/lib/analytics';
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
  const isOwner = Boolean(user?.email && import.meta.env.VITE_OWNER_EMAIL &&
    user.email.toLowerCase() === import.meta.env.VITE_OWNER_EMAIL.toLowerCase());
  const fetchUserRole = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .maybeSingle();
      if (!error && data) {
        setUserRole(data.role as AppRole);
      } else {
        setUserRole('user');
      }
    } catch {
      setUserRole('user');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) void fetchUserRole(session.user.id);
      else {
        setUserRole(null);
        setLoading(false);
      }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          setLoading(true);
          setTimeout(() => { void fetchUserRole(session.user.id); }, 0);
        } else {
          setUserRole(null);
          setLoading(false);
        }
      }
    );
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
