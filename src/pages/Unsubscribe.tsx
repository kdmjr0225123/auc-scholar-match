import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, ArrowRight, Loader2 } from 'lucide-react';
import { SUPABASE_URL } from '@/integrations/supabase/client';
import { parseUnsubscribeHash } from '@/lib/unsubscribe';
import LegalFooter from '@/components/LegalFooter';
import '@/styles/elevaid.css';

type Phase = 'working' | 'done' | 'invalid' | 'failed';

export default function Unsubscribe() {
  const [link] = useState(() => parseUnsubscribeHash(window.location.hash));
  const [phase, setPhase] = useState<Phase>(link ? 'working' : 'invalid');

  const unsubscribe = useCallback(async () => {
    if (!link) return;
    setPhase('working');
    try {
      const query = new URLSearchParams({ u: link.userId, t: link.token });
      const res = await fetch(`${SUPABASE_URL}/functions/v1/email-unsubscribe?${query}`, { method: 'POST' });
      setPhase(res.ok ? 'done' : res.status === 400 ? 'invalid' : 'failed');
    } catch {
      setPhase('failed');
    }
  }, [link]);

  useEffect(() => { void unsubscribe(); }, [unsubscribe]);

  return (
    <>
      <style>{`
        .us-shell { display: flex; flex-direction: column; }
        .us-main { flex: 1; display: flex; align-items: center; justify-content: center; padding: 2rem 16px; }
        .us-card { padding: 2.25rem 1.5rem 2rem; width: 100%; max-width: 420px; box-shadow: var(--ev-shadow-dark-md); }
        @media (min-width: 480px) { .us-card { padding: 2.5rem 2.25rem 2.25rem; } }
        .us-top { margin-bottom: 2rem; }
        .us-h { font-family: var(--ev-font-display); font-size: 1.5rem; font-weight: 700; color: #fff; letter-spacing: -0.02em; margin: 0 0 0.3rem; }
        .us-sub { font-size: 0.85rem; color: rgba(255,255,255,0.8); margin: 0 0 1.5rem; line-height: 1.6; }
        .us-center { display: flex; flex-direction: column; align-items: center; gap: 0.9rem; padding: 1rem 0; color: rgba(255,255,255,0.8); font-size: 0.88rem; }
        .us-link { color: var(--ev-gold); font-weight: 600; text-decoration: none; }
        .us-link:hover { text-decoration: underline; }
      `}</style>

      <div className="ev-reset ev-shell-dark us-shell">
        <main className="us-main">
          <div className="ev-card-dark us-card">
            <div className="us-top">
              <Link className="ev-logo" to="/" style={{ color: '#fff' }}>
                <span className="ev-logo-mark"><GraduationCap size={15} strokeWidth={2.25} /></span>
                <span><em className="ev-logo-em">Elev</em>aid</span>
              </Link>
            </div>

            <div aria-live="polite">
              {phase === 'working' && (
                <div className="us-center">
                  <Loader2 size={22} className="animate-spin" style={{ color: 'var(--ev-gold)' }} />
                  Unsubscribing you…
                </div>
              )}

              {phase === 'done' && (
                <>
                  <h1 className="us-h">You're unsubscribed.</h1>
                  <p className="us-sub">You won't get scholarship emails from Elevaid anymore. Your matches are still on your dashboard whenever you want them.</p>
                  <Link to="/dashboard" className="ev-btn ev-btn-primary ev-btn-block" style={{ padding: '0.9rem' }}>
                    Go to my matches <ArrowRight size={15} />
                  </Link>
                </>
              )}

              {phase === 'invalid' && (
                <>
                  <h1 className="us-h">This link isn't valid.</h1>
                  <p className="us-sub">
                    Use the unsubscribe link in your most recent Elevaid email, or write to{' '}
                    <a className="us-link" href="mailto:support@elevaid.app">support@elevaid.app</a> and we'll take you off the list.
                  </p>
                </>
              )}

              {phase === 'failed' && (
                <>
                  <h1 className="us-h">That didn't go through.</h1>
                  <p className="us-sub">
                    You may still be subscribed. Try again, or write to{' '}
                    <a className="us-link" href="mailto:support@elevaid.app">support@elevaid.app</a> and we'll take you off the list.
                  </p>
                  <button type="button" className="ev-btn ev-btn-primary ev-btn-block" style={{ padding: '0.9rem' }} onClick={() => void unsubscribe()}>
                    Try again
                  </button>
                </>
              )}
            </div>
          </div>
        </main>
        <LegalFooter />
      </div>
    </>
  );
}
