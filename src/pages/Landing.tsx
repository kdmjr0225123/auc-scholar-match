import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import '@/styles/elevaid.css';
import { SCHOOL_THEME } from '@/lib/schoolTheme';
import { formatDate, formatDeadline } from '@/lib/dates';
import MatchPreview from '@/components/MatchPreview';
import { ProTag } from '@/components/ProTag';
import { SCHOOL_PAGES, type SchoolPage } from '@/lib/schoolPages';
import { usePageMeta } from '@/lib/usePageMeta';
import { awardPeriodLabel } from '@/lib/awardValue';
import {
  heroProof,
  statHeroValue,
  statHeroLabel,
  activeListingsValue,
  activeListingsLabel,
  shouldShowExamples,
  type HeadlineStats,
} from '@/lib/headlineStats';
import {
  GraduationCap,
  ClipboardList,
  Zap,
  CheckCircle2,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';

// The four schools this actually serves. Flat navy bands with a gold mark —
// flat fills only on the marketing page.
const SCHOOLS = Object.values(SCHOOL_THEME);

const STEPS = [
  { n: '01', Icon: ClipboardList, title: 'Build your profile', body: 'School, GPA, major, graduation year. Under 2 minutes — no essay, no guesswork.' },
  { n: '02', Icon: Zap, title: 'See your matches', body: 'Every active scholarship checked against your school, GPA, and major. Each match shows which requirements you meet, when it is due, and when the link was last checked.' },
  { n: '03', Icon: CheckCircle2, title: 'Apply with the full picture', body: 'No dead links and no guessing about eligibility. Expired listings come down automatically, so what you see is what is open.' },
  { n: '04', Icon: RefreshCw, title: 'Get help winning it', body: 'Elevaid Pro strengthens your resume for each application and critiques your essays. It coaches — it never writes for you. Your words stay yours.' },
];

interface PreviewScholarship {
  name: string;
  award_amount: number;
  award_period: string | null;
  service_obligation: boolean | null;
  min_gpa: number | null;
  deadline: string | null;
  link_checked_at: string | null;
}

const DEFAULT_TITLE = 'Elevaid — Scholarship Matching for AUC Students';
const DEFAULT_DESCRIPTION = 'Elevaid matches Morehouse, Spelman, Clark Atlanta, and Morris Brown students to scholarships they actually qualify for — and shows exactly why.';

// One Landing for / and the four per-school pages. A school page differs
// only in kicker/hero sub, preview pre-selection, spine highlight,
// founding line, and title/meta — everything else is shared verbatim so
// claims stay identical across schools. No per-school stats anywhere.
export default function Landing({ schoolPage }: { schoolPage?: SchoolPage }) {
  const navigate = useNavigate();
  usePageMeta(
    schoolPage?.title ?? DEFAULT_TITLE,
    schoolPage?.description ?? DEFAULT_DESCRIPTION,
    schoolPage ? `/${schoolPage.slug}` : '/',
  );
  const [stats, setStats] = useState<HeadlineStats | null>(null);
  const [statsTimedOut, setStatsTimedOut] = useState(false);
  const [preview, setPreview] = useState<PreviewScholarship[]>([]);
  useEffect(() => {
    const fetchData = async () => {
      // Headline comes from headline_stats(): classified, student-recipient,
      // undergrad-eligible awards only, normalized to per-year value.
      // Unclassified rows never count toward the public total.
      // headline_stats isn't in the generated types yet.
      const today = new Date().toISOString().slice(0, 10);
      const [{ data: headline }, { data: previewData }] = await Promise.all([
        (supabase as any).rpc('headline_stats'),
        (supabase as any)
          .from('scholarships')
          .select('name, award_amount, award_period, amount_min, recipient_type, service_obligation, deadline, link_checked_at, eligibility_rules(min_gpa, enrollment_level)')
          .eq('is_active', true)
          .in('recipient_type', ['student', 'both'])
          .neq('award_period', 'unknown')
          .or(`deadline.is.null,deadline.gte.${today}`)
          .order('deadline', { ascending: true, nullsFirst: false })
          .limit(10),
      ]);
      if (headline) {
        setStats({
          classifiedCount: headline.classified_count,
          activeCount: headline.active_count ?? headline.classified_count,
          totalPerYear: headline.total_per_year,
        });
      }
      if (previewData) {
        setPreview(
          previewData
            .filter((s: any) => {
              const lvl = s.eligibility_rules?.[0]?.enrollment_level ?? s.eligibility_rules?.enrollment_level;
              return lvl !== 'grad_enrolled' && lvl !== 'professional';
            })
            .slice(0, 2)
            .map((s: any) => ({
              name: s.name,
              award_amount: s.award_amount,
              award_period: s.award_period ?? null,
              service_obligation: s.service_obligation ?? null,
              min_gpa: s.eligibility_rules?.[0]?.min_gpa ?? s.eligibility_rules?.min_gpa ?? null,
              deadline: s.deadline ?? null,
              link_checked_at: s.link_checked_at ?? null,
            }))
        );
      }
    };
    fetchData();
    // Timeout fallback: skeleton holds layout while stats load; if the
    // RPC hangs, swap to honest non-numeric copy — never a dash flash.
    const t = setTimeout(() => setStatsTimedOut(true), 6000);
    return () => clearTimeout(t);
  }, []);

  const go = () => navigate('/auth');
  const goSignIn = () => navigate('/auth?mode=signin');

  return (
    <div className="ev-reset ev-shell-light">
        <nav className="ev-nav ev-nav-light">
          <a className="ev-logo ev-logo-ink" href="/">
            <span className="ev-logo-mark"><GraduationCap size={16} strokeWidth={2.25} /></span>
            <span>Elevaid</span>
          </a>
          <div className="ev-nav-actions">
            <button className="ev-btn ev-btn-ghost-light" onClick={goSignIn}>Sign In</button>
            <button className="ev-btn ev-btn-dark" onClick={go}>Get Started <ArrowRight size={14} /></button>
          </div>
        </nav>

        <div className="ev-hero-wrap">
          <div className="ev-hero-grid">
            <div>
              <div className="ev-kicker">{schoolPage?.kicker ?? 'Built for the Atlanta University Center'}</div>
              <h1>
                The scholarships<br />that fit you<br /><em>were always there.</em>
              </h1>
              <p className="ev-hero-sub">
                {schoolPage?.heroSub ?? 'Elevaid matches Morehouse, Spelman, Clark Atlanta, and Morris Brown students to scholarships they actually qualify for — and shows exactly why, requirement by requirement. Two minutes. Free, always.'}
              </p>
              <div className="ev-hero-cta-row">
                <button className="ev-btn ev-btn-primary ev-btn-lg" onClick={go}>
                  Find My Scholarships <ArrowRight size={15} />
                </button>
                <button className="ev-hero-signin" onClick={goSignIn}>Already have an account? Sign in</button>
              </div>
              <div className="ev-hero-proof">
                {heroProof(stats)}
              </div>
            </div>

            <div>
              <div className="ev-spines-head">
                <div className="ev-spines-title">Start with your school</div>
                <div className="ev-spines-sub">Pick your school to see the scholarships matched to it.</div>
              </div>
              <div className="ev-spines">
              {SCHOOLS.map((s, i) => {
                const page = SCHOOL_PAGES.find(p => p.school === s.school);
                const active = schoolPage?.school === s.school;
                return (
                  <a
                    key={s.school}
                    href={page ? `/${page.slug}` : '/'}
                    className={`ev-spine${active ? ' ev-spine-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    aria-label={page ? `Elevaid for ${page.label} students` : undefined}
                    style={{ '--ev-spine-accent': s.light } as CSSProperties}
                  >
                    <span className="ev-spine-index">{String(i + 1).padStart(2, '0')}</span>
                    <span className="ev-spine-mark">{s.initials}</span>
                    <span className="ev-spine-rule" />
                    <span className="ev-spine-label">{s.label}</span>
                    <span className="ev-spine-cue">See {s.short} matches <ArrowRight size={11} /></span>
                  </a>
                );
              })}
              </div>
            </div>
          </div>
        </div>

        <MatchPreview onCreateAccount={go} initialSchool={schoolPage?.school} />

        {shouldShowExamples(preview.length) && (
          <div className="ev-preview-wrap">
            <div className="ev-preview-label">How a match looks — real scholarships currently live</div>
            <div className="ev-preview-grid">
              {preview.map(s => (
                <div className="ev-card-dark ev-preview-card" key={s.name}>
                  <div className="ev-preview-name">{s.name}</div>
                  <div className="ev-preview-row">
                    <span className="ev-preview-amt">${s.award_amount.toLocaleString()}{awardPeriodLabel(s)}</span>
                    <span className="ev-badge ev-badge-success">Live</span>
                  </div>
                  <div className="ev-preview-reason">
                    <CheckCircle2 size={12} />
                    {s.min_gpa ? `GPA ≥ ${Number(s.min_gpa).toFixed(1)} required` : 'Open to all AUC schools and majors'}
                  </div>
                  {(s.deadline || s.link_checked_at || s.service_obligation) && (
                    <div className="ev-preview-trust">
                      {s.deadline ? `Due ${formatDeadline(s.deadline)}` : 'No deadline listed'}
                      {s.link_checked_at ? ` · Link checked ${formatDate(s.link_checked_at, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
                      {s.service_obligation ? ' · Service commitment after graduation' : ''}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="ev-stats-wrap">
          <div className="ev-stats-inner">
            <div>
              <div className="ev-stat-hero-n" aria-busy={!stats && !statsTimedOut}>
                {statHeroValue(stats) ?? (statsTimedOut
                  ? 'Open now'
                  : <span className="ev-skeleton ev-stat-skeleton ev-stat-skeleton-hero" aria-hidden="true" />)}
              </div>
              <div className="ev-stat-hero-l">{statHeroLabel(stats)}</div>
              <div className="ev-stat-note">Even a $500 award is worth applying for — borrowed instead, that $500 costs far more than $500 by the time the loan is repaid.</div>
            </div>
            <div className="ev-stat-list">
              <div className="ev-stat-list-row"><span className="ev-stat-list-n">{activeListingsValue(stats) ?? (statsTimedOut ? 'Live' : <span className="ev-skeleton ev-stat-skeleton ev-stat-skeleton-list" aria-hidden="true" />)}</span><span className="ev-stat-list-l">{activeListingsLabel(stats)}</span></div>
              <div className="ev-stat-list-row"><span className="ev-stat-list-n">2 min</span><span className="ev-stat-list-l">To see your matches</span></div>
              <div className="ev-stat-list-row"><span className="ev-stat-list-n">Free</span><span className="ev-stat-list-l">Always, for students</span></div>
            </div>
          </div>
        </div>

        <div className="ev-how-wrap">
          <div className="ev-section ev-container">
            <div className="ev-how-head">
              <div className="ev-eyebrow">How it works</div>
              <div className="ev-heading ev-how-title">Not a search engine.<br />A matching system.</div>
              <p className="ev-sub ev-how-sub">Scholarship money is out there for AUC students every year. Most of it is missed not for lack of merit, but because nobody put the right listing in front of the right student in time. That is the whole job here.</p>
            </div>
            <div className="ev-steps">
              {STEPS.map(s => (
                <div className="ev-step" key={s.n}>
                  <div className="ev-step-n">{s.n}</div>
                  <div className="ev-step-body">
                    <div className="ev-step-t"><s.Icon size={16} strokeWidth={2.25} color="var(--ev-gold-600)" />{s.title}</div>
                    <div className="ev-step-b">{s.body}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>



        <div className="ev-split-wrap">
          <div className="ev-section ev-container">
            <div className="ev-eyebrow">Elevaid and Elevaid Pro</div>
            <div className="ev-heading ev-split-title">Free finds the money.<br />Pro helps you win it.</div>
            <div className="ev-split-grid">
              <div className="ev-split-card ev-split-free">
                <div className="ev-split-label">Elevaid — free, always</div>
                <p>Verified scholarships you actually qualify for, what each one requires, when it's due, and when we last checked the link. Your matches, deadlines, reminders, and application tracking — free for AUC students, always. No ads, no selling your data, no sweepstakes.</p>
                <ul>
                  <li>Matches checked requirement by requirement</li>
                  <li>Due dates and deadline reminders</li>
                  <li>Apply links direct to the sponsor</li>
                  <li>Track what you applied for and won</li>
                </ul>
              </div>
              <div className="ev-split-card ev-split-pro">
                <div className="ev-split-label">Elevaid Pro — the coaching layer <ProTag /></div>
                <p>Your resume checked against each scholarship's criteria, your essay critiqued line by line, your stories remembered. Pro coaches; it never writes for you. Your words stay yours.</p>
                <ul>
                  <li>Resume strengthening for each application</li>
                  <li>Essay critique in your own words</li>
                  <li>A story bank that remembers what you've told</li>
                  <li>Revision history: see what got stronger</li>
                </ul>
              </div>
            </div>
            <p className="ev-split-note">During our founding pilot, Pro is free for the founding cohort. We're working with AUC offices to sponsor it for every student — students don't pay for the coach, and Elevaid itself stays free either way.</p>
          </div>
        </div>

        <div className="ev-diff-wrap">
          <div className="ev-section ev-container">
            <div className="ev-eyebrow">How Elevaid is different</div>
            <div className="ev-heading ev-diff-title">A short, verified list beats<br />a million stale listings.</div>
            <p className="ev-sub ev-diff-sub">
              The big scholarship aggregators compete on database size. Elevaid competes on whether you
              can actually win what you see — built for four schools, checked link by link.
            </p>
            <div className="ev-diff-table" role="table" aria-label="Elevaid compared with big scholarship aggregators">
              <div className="ev-diff-row ev-diff-head" role="row">
                <span role="columnheader"></span>
                <span role="columnheader">Elevaid</span>
                <span role="columnheader">Big aggregators</span>
              </div>
              {[
                ['Listings', 'Verified live, link-checked date shown on every match', 'Millions of listings, many expired or never eligible for you'],
                ['Where Apply goes', 'Directly to the scholarship sponsor', 'Through layers of aggregator and lead-gen pages'],
                ['Your data', 'Never sold. Matching only, for the four AUC schools', 'Shared with colleges and marketers as the business model'],
                ['Matching', 'AUC-only: your school, GPA, and major checked requirement by requirement', 'Generic filters for every student everywhere'],
                ['Application help', 'Pro coaches your resume and essays — it never writes for you', 'Sweepstakes entries and generic tips'],
                ['Price for students', 'Free, always. Pro is built to be sponsored by schools, not sold to students', 'Free to browse, paid for with your information'],
              ].map(([label, us, them]) => (
                <div className="ev-diff-row" role="row" key={label}>
                  <span className="ev-diff-label" role="rowheader">{label}</span>
                  <span className="ev-diff-us" role="cell">{us}</span>
                  <span className="ev-diff-them" role="cell">{them}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="ev-founder-wrap">
          <div className="ev-section ev-container">
            <div className="ev-eyebrow">Built in the AUC</div>
            <div className="ev-heading ev-founder-title">Built by a Morehouse senior,<br />for the schools across the street.</div>
            <div className="ev-founder-body">
              <p>
                Elevaid started with a simple frustration: students at Morehouse, Spelman, Clark Atlanta,
                and Morris Brown qualify for money they never hear about, while generic scholarship sites
                bury them in listings they were never eligible for. So this was built for the Atlanta
                University Center first — not adapted for it later.
              </p>
              <p>
                Two commitments come with that. Elevaid is free for students, always — finding the money
                should not cost money. And when Pro helps with a resume or an essay, it coaches and
                critiques; it never writes for you. The application that gets submitted is still yours.
              </p>
            </div>
          </div>
        </div>

        <div className="ev-founding-wrap">
          <div className="ev-founding-inner">
            <div>
              <div className="ev-eyebrow ev-eyebrow-dark">Founding Circle</div>
              <div className="ev-founding-title">The founding cohort is forming.</div>
              <p className="ev-founding-body">
                Twenty-five AUC students get Pro free for the pilot term, a numbered
                founding badge, and a direct line to shape what we build. Seats are
                invite-based while the pilot runs. Create your account to see your
                matches today — founding invites go out from there.
                {schoolPage ? ` ${schoolPage.foundingLine}` : ''}
              </p>
            </div>
            <button className="ev-btn ev-btn-primary ev-btn-lg" onClick={go}>
              Create My Account <ArrowRight size={15} />
            </button>
          </div>
        </div>

        <div className="ev-cta-bottom">
          <h2>Your money is<br /><em>already out there.</em></h2>
          <p>Scholarship money goes unclaimed every year because the right students never saw it. See what is already matched to you.</p>
          <button className="ev-btn ev-btn-primary ev-btn-lg" onClick={go}>
            Find My Scholarships — It's Free <ArrowRight size={15} />
          </button>
          <div className="ev-cta-note">Exclusively for Morehouse, Spelman, Clark Atlanta & Morris Brown students.</div>
        </div>

        <div className="ev-foot">
          <div className="ev-logo ev-logo-ink">
            <span className="ev-logo-mark"><GraduationCap size={14} strokeWidth={2.25} /></span>
            <span>Elevaid</span>
          </div>
          <div className="ev-foot-links">
            {SCHOOL_PAGES.map(p => <a key={p.slug} href={`/${p.slug}`}>Elevaid for {p.short}</a>)}
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </div>
          <div className="ev-foot-copy">Built in the Atlanta University Center · © 2026 Elevaid</div>
        </div>
    </div>
  );
}
