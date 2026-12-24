import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { identify, resetAnalytics } from '@/lib/analytics';

/**
 * Founding-cohort analytics identity. Only founding members (a
 * my_founding_number row, which returns the member number or null) are
 * identified, by Supabase UUID with school/cohort/is_pro/pro_source only;
 * everyone else stays anonymous. The owner is never identified. Sign-out
 * resets identity so a shared device cannot bleed one student's events
 * into the next. Disclosure: invite page + Privacy Policy.
 */
export function useAnalyticsIdentity() {
  const { user, isOwner } = useAuth();
  const identifiedFor = useRef<string | null>(null);
  // Invite claim happens mid-session; the claim page fires this event so
  // the new founding member is identified without waiting for next login.
  const [recheck, setRecheck] = useState(0);
  useEffect(() => {
    const onClaim = () => setRecheck((n) => n + 1);
    window.addEventListener('elevaid:invite-claimed', onClaim);
    return () => window.removeEventListener('elevaid:invite-claimed', onClaim);
  }, []);

  useEffect(() => {
    if (!user) {
      if (identifiedFor.current) {
        resetAnalytics();
        identifiedFor.current = null;
      }
      return;
    }
    if (isOwner || identifiedFor.current === user.id) return;
    let cancelled = false;
    (async () => {
      // my_founding_number isn't in the generated types yet; it returns
      // the member number (integer) or null for non-founding accounts.
      const { data: foundingNumber } = await (supabase as any).rpc('my_founding_number');
      if (cancelled || foundingNumber == null) return; // not founding: stay anonymous
      const [entRes, profileRes] = await Promise.all([
        supabase
          .from('pro_entitlements')
          .select('source, expires_at')
          .eq('user_id', user.id)
          .maybeSingle(),
        supabase.from('student_profiles').select('school').eq('user_id', user.id).maybeSingle(),
      ]);
      if (cancelled) return;
      const ent = entRes.data as { source: string; expires_at: string | null } | null;
      const isPro = !!ent && (!ent.expires_at || new Date(ent.expires_at) > new Date());
      identify(user.id, {
        school: (profileRes.data as { school?: string } | null)?.school ?? undefined,
        cohort: 'founding',
        isPro,
        proSource: ent?.source ?? undefined,
      });
      identifiedFor.current = user.id;
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isOwner, recheck]);
}
