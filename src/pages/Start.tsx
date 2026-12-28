import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import '@/styles/elevaid.css';
import { supabase } from '@/integrations/supabase/client';
import LegalFooter from '@/components/LegalFooter';
import MatchPreview from '@/components/MatchPreview';
import { formatDate } from '@/lib/dates';
import { usePageMeta } from '@/lib/usePageMeta';
import { CLOSING_WINDOW_DAYS, MIN_CLOSING, addDays, closingSoon, localDate, type ClosingListing } from '@/lib/closingSoon';

// Where flyer, sticker and post QR codes land. People arrive curious and a
// little suspicious, so the first screen says what this is, who built it and
// that it never asks for money, before anything else.
const FACTS = [
  { q: 'Who’s behind it', a: 'A Morehouse senior built it. It isn’t run by any of the schools or by student government.' },
  { q: 'What it costs', a: 'Nothing. Elevaid never asks you for money or bank details. If somebody does in our name, it isn’t us.' },
  { q: 'Who can use it', a: 'Students at Morehouse, Spelman, Clark Atlanta and Morris Brown. You don’t need an invite.' },
];

export default function Start() {
  const navigate = useNavigate();
  usePageMeta(
    'What is Elevaid?',
    'Elevaid shows Morehouse, Spelman, Clark Atlanta and Morris Brown students which scholarships and paid summer programs they match, and why. Free, and built by a Morehouse senior.',
    '/start',
  );

  // Stays empty if the request fails: the page still answers every question
  // without it, and an error message here would only look broken.
  const [closing, setClosing] = useState<ClosingListing[]>([]);
  useEffect(() => {
    const today = localDate(new Date());
    void supabase
      .from('scholarships')
      .select('name, deadline, recipient_type')
      .eq('is_active', true)
      .gte('deadline', today)
      .lte('deadline', addDays(today, CLOSING_WINDOW_DAYS))
      .then(({ data }) => { if (data) setClosing(closingSoon(data, today)); });
  }, []);

  return (
    <div className="ev-reset ev-shell-light start-page">
      <style>{`
        .start-in { max-width: 640px; margin: 0 auto; }
        .start-hero { background: var(--ev-navy-deep); color: var(--ev-text); padding: 1.25rem 1.25rem 2rem; }
        .start-hero h1 { font-family: var(--ev-font-display); font-weight: 700; font-size: clamp(2.25rem, 9vw, 3.25rem); line-height: 1.05; letter-spacing: -0.035em; margin: 2.5rem 0 1rem; color: #fff; }
        .start-lead { font-size: 1.125rem; line-height: 1.5; margin: 0 0 1.5rem; }
        .start-hint { font-size: 0.9375rem; color: var(--ev-text-muted); margin: 0.75rem 0 1.75rem; text-align: center; }
        .start-facts { margin: 0; }
        .start-facts div { border-top: 1px solid var(--ev-border-strong); padding: 1rem 0; }
        .start-facts dt { font-weight: 700; color: #fff; margin-bottom: 0.25rem; }
        .start-facts dd { margin: 0; line-height: 1.5; color: rgba(246, 247, 250, 0.82); }
        .start-band { padding: 2rem 1.25rem; }
        .start-band h2 { font-family: var(--ev-font-display); font-weight: 700; font-size: 1.5rem; line-height: 1.2; letter-spacing: -0.02em; margin: 0 0 1rem; color: var(--ev-navy-deep); }
        .start-list { list-style: none; margin: 0; padding: 0; }
        .start-list li { display: flex; gap: 1rem; padding: 0.875rem 0; border-top: 1px solid var(--ev-border-light); line-height: 1.4; }
        .start-list strong { flex: none; width: 3.75rem; }
        .start-note { font-size: 0.9375rem; line-height: 1.5; color: var(--ev-ink-muted); margin: 0.75rem 0 0; }
        .start-invite { background: var(--ev-gold); color: var(--ev-navy-deep); }
        .start-invite p { margin: 0; line-height: 1.5; }
        #matches { scroll-margin-top: 1rem; }
      `}</style>

      <main>
        <section className="start-hero">
          <div className="start-in">
            <Link className="ev-logo ev-logo-white" to="/">
              <span className="ev-logo-mark"><GraduationCap size={16} strokeWidth={2.25} /></span>
              <span>Elevaid</span>
            </Link>
            <h1>Okay, here’s what this is.</h1>
            <p className="start-lead">
              Elevaid shows Morehouse, Spelman, Clark Atlanta and Morris Brown students which
              scholarships and paid summer programs they match, and why.
            </p>
            <a className="ev-btn ev-btn-primary ev-btn-lg ev-btn-block" href="#matches">See what I match</a>
            <p className="start-hint">You don’t need an account to look.</p>
            <dl className="start-facts">
              {FACTS.map((f) => <div key={f.q}><dt>{f.q}</dt><dd>{f.a}</dd></div>)}
            </dl>
          </div>
        </section>

        <div id="matches">
          <MatchPreview onCreateAccount={() => navigate('/auth')} />
        </div>

        {closing.length >= MIN_CLOSING && (
          <section className="start-band" aria-labelledby="start-closing">
            <div className="start-in">
              <h2 id="start-closing">{closing.length} close in the next two weeks</h2>
              <ul className="start-list">
                {closing.slice(0, 4).map((s) => (
                  <li key={s.name}><strong>{formatDate(s.deadline!, { month: 'short', day: 'numeric' })}</strong><span>{s.name}</span></li>
                ))}
              </ul>
              <p className="start-note">Each one has its own rules, so you may not match all of them.</p>
            </div>
          </section>
        )}

        <section className="start-band start-invite" aria-labelledby="start-invite">
          <div className="start-in">
            <h2 id="start-invite">Got a personal invite?</h2>
            <p>
              We’re picking 25 AUC students as founding members. If you got an invite link, open that
              link to claim your number. Everyone else can use Elevaid today.
            </p>
          </div>
        </section>
      </main>
      <LegalFooter />
    </div>
  );
}
