import { supabase } from '@/integrations/supabase/client';

export function scoreColor(score: number): string {
  if (score >= 80) return 'var(--ev-success)';
  if (score >= 60) return 'var(--ev-gold-600)';
  return 'var(--ev-danger)';
}

/** "Dec 27, 3:00 PM": history rows don't need the year or seconds. */
export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Calls a Pro edge function and unwraps its error message (supabase-js hides the body). */
export async function invokePro<T>(fn: string, body: Record<string, unknown>): Promise<{ data: T | null; message: string | null }> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (!error) return { data: data as T, message: null };
  let message = 'Please try again.';
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const parsed = await ctx.clone().json();
      if (parsed?.message) message = parsed.message;
    } catch {
      // fall back to the generic message
    }
  }
  return { data: null, message };
}
