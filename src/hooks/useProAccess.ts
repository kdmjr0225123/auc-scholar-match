import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import type { ProEntitlement } from '@/types/database';

/**
 * Whether the signed-in student has Elevaid Pro. This only drives the UI;
 * the edge functions and RLS enforce Pro on their own.
 */
export function useProAccess() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['pro-entitlement', user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async (): Promise<ProEntitlement | null> => {
      const { data, error } = await supabase
        .from('pro_entitlements')
        .select('user_id, source, sponsor_school, granted_at, expires_at')
        .eq('user_id', user!.id)
        .maybeSingle();
      if (error) throw error;
      return (data as ProEntitlement | null) ?? null;
    },
  });

  const entitlement = query.data ?? null;
  const active = !!entitlement && (!entitlement.expires_at || new Date(entitlement.expires_at) > new Date());
  return { isPro: active, entitlement, loading: query.isLoading, error: query.error, retry: query.refetch };
}
