import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { MAJORS } from '@/constants/majors';
import { track } from '@/lib/analytics';
import { formatDeadline } from '@/lib/dates';
import {
  GPA_BANDS,
  PREVIEW_SCHOOLS,
  parseMatchPreview,
  type GpaBand,
  type MatchPreviewResult,
  type PreviewSchool,
} from '@/lib/matchPreview';

// No-account teaser: school + major + GPA band -> estimated match count,
// total dollars, and up to three real examples, via the
// public_match_preview RPC (aggregates only; the catalog never leaves the
// server). Nothing entered here is stored; the only analytics properties
// are the school and whether the visit came via a school page. If the RPC
// isn't deployed yet the section degrades to a
// plain account CTA instead of breaking the landing page.

type Status = 'idle' | 'loading' | 'done' | 'unavailable';

export default function MatchPreview({ onCreateAccount, initialSchool }: {
  onCreateAccount: () => void;
  initialSchool?: PreviewSchool;
}) {
  // Pre-selected on per-school pages; chips stay changeable so a student
  // sent another school's link is never trapped.
  const [school, setSchool] = useState<PreviewSchool | ''>(initialSchool ?? '');
  const [major, setMajor] = useState('');
  const [band, setBand] = useState<GpaBand | ''>('');
  const [status, setStatus] = useState<Status>('idle');
  const [result, setResult] = useState<MatchPreviewResult | null>(null);

  const ready = school !== '' && major !== '' && band !== '' && status !== 'loading';

  async function runPreview() {
    if (!ready) return;
    setStatus('loading');
    setResult(null);
    const { data, error } = await supabase.rpc('public_match_preview', {
      p_school: school,
      p_major: major,
      p_gpa_band: band,
    });
    const parsed = error ? null : parseMatchPreview(data);
    if (!parsed) {
      setStatus('unavailable');
      return;
    }
    setResult(parsed);
    setStatus('done');
    track('match_preview_viewed', { school, source: initialSchool ? 'school_page' : 'landing' });
  }

  return (
    <section className="ev-teaser-wrap" aria-labelledby="ev-teaser-title">
      <div className="ev-teaser">
        <div className="ev-eyebrow">No account needed</div>
        <h2 id="ev-teaser-title" className="ev-heading ev-teaser-title">
          See what you could match, before you sign up.
        </h2>
        <p className="ev-sub ev-teaser-sub">
          Pick your school, major, and GPA range. We check every live scholarship
          against them and show your estimated matches — nothing you enter is saved.
        </p>

        <fieldset className="ev-teaser-field">
          <legend className="ev-teaser-legend">Your school</legend>
          <div className="ev-teaser-chips">
            {PREVIEW_SCHOOLS.map((s) => (
              <button
                key={s.value}
                type="button"
                className={`ev-teaser-chip${school === s.value ? ' ev-teaser-chip-on' : ''}`}
                aria-pressed={school === s.value}
                onClick={() => setSchool(s.value)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="ev-teaser-grid">
          <div className="ev-teaser-field">
            <label className="ev-teaser-legend" htmlFor="ev-teaser-major">Major</label>
            <select
              id="ev-teaser-major"
              className="ev-teaser-select"
              value={major}
              onChange={(e) => setMajor(e.target.value)}
            >
              <option value="">Choose your major</option>
              {MAJORS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          <div className="ev-teaser-field">
            <label className="ev-teaser-legend" htmlFor="ev-teaser-gpa">GPA range</label>
            <select
              id="ev-teaser-gpa"
              className="ev-teaser-select"
              value={band}
              onChange={(e) => setBand(e.target.value as GpaBand | '')}
            >
              <option value="">Choose a range</option>
              {GPA_BANDS.map((b) => (
                <option key={b.value} value={b.value}>{b.label}</option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          className="ev-btn ev-btn-dark ev-teaser-submit"
          disabled={!ready}
          onClick={runPreview}
        >
          {status === 'loading' ? 'Checking live scholarships…' : 'See my estimated matches'}
        </button>

        <div aria-live="polite">
          {status === 'unavailable' && (
            <p className="ev-teaser-note">
              The preview is unavailable right now. Create a free account to see
              your exact matches.
            </p>
          )}

          {status === 'done' && result && (
            <div className="ev-teaser-result">
              {result.matchCount > 0 ? (
                <>
                  <div className="ev-teaser-total">
                    ${result.totalAmount.toLocaleString()}/yr
                  </div>
                  <p className="ev-teaser-count">
                    in verified awards across an estimated {result.matchCount}{' '}
                    {result.matchCount === 1 ? 'scholarship' : 'scholarships'} you
                    appear to qualify for
                    {result.mayQualifyCount > 0
                      ? `, plus ${result.mayQualifyCount} more you may qualify for`
                      : ''}
                    .
                  </p>
                  {result.examples.length > 0 && (
                    <ul className="ev-teaser-examples">
                      {result.examples.map((e) => (
                        <li key={e.name} className="ev-teaser-example">
                          <span className="ev-teaser-example-name">{e.name}</span>
                          <span className="ev-teaser-example-meta">
                            ${e.award_amount.toLocaleString()}
                            {' · '}
                            {e.deadline ? `Due ${formatDeadline(e.deadline)}` : 'No deadline listed'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p className="ev-teaser-count">
                  No confirmed matches for that combination right now
                  {result.mayQualifyCount > 0
                    ? `, though ${result.mayQualifyCount} ${result.mayQualifyCount === 1 ? 'scholarship' : 'scholarships'} may fit depending on details we can't check here`
                    : ''}
                  . New scholarships are added regularly, and your exact GPA and
                  class year can change the picture.
                </p>
              )}
              <p className="ev-teaser-note">
                Estimate only: checked against the bottom of your GPA range, and
                class-year restrictions aren't included. Your free account checks
                every requirement exactly.
              </p>
              <button
                type="button"
                className="ev-btn ev-btn-primary ev-btn-lg ev-teaser-cta"
                onClick={onCreateAccount}
              >
                Create free account to see all my matches <ArrowRight size={15} />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
