import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import '@/styles/elevaid.css';
import { SCHOOL_THEME } from '@/lib/schoolTheme';
import { formatDate, formatDeadline } from '@/lib/dates';
import MatchPreview from '@/components/MatchPreview';
import { SCHOOL_PAGES, type SchoolPage } from '@/lib/schoolPages';
import { usePageMeta } from '@/lib/usePageMeta';
import { awardAmountText, awardPeriodLabel } from '@/lib/awardValue';
import { formatGpa } from '@/lib/gpa';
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
  ArrowRight,
  Check,
} from 'lucide-react';

// The four schools this actually serves. Flat navy bands with a gold mark —
// flat fills only on the marketing page.
const SCHOOLS = Object.values(SCHOOL_THEME);

const STEPS = [
  { n: '01', title: 'Build your profile', body: 'School, GPA, major, and graduation year. About two minutes.' },
  { n: '02', title: 'See your matches', body: 'Every active scholarship checked against your school, GPA, and major. Each match shows which requirements you meet, when it is due, and when the link was last checked.' },
  { n: '03', title: 'Apply from the sponsor link', body: 'Apply links go directly to the sponsor. Expired listings come down, so everything you see is open.' },
  { n: '04', title: 'Strengthen each application with Pro', body: "Pro checks your resume against each scholarship's criteria and critiques your essay draft. It coaches; it never writes for you." },
];

interface PreviewScholarship {
  name: string;
  award_amount: number;
  award_period: string | null;
  amount_min: number | null;
  amount_max: number | null;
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
          .select('name, award_amount, award_period, amount_min, amount_max, recipient_type, service_obligation, deadline, link_checked_at, min_gpa, eligibility_rules(min_gpa, enrollment_level)')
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
              amount_min: s.amount_min ?? null,
              amount_max: s.amount_max ?? null,
              service_obligation: s.service_obligation ?? null,
              // Signed-out visitors can't read eligibility_rules, so fall back to
              // the GPA stored on the scholarship itself.
              min_gpa: s.eligibility_rules?.[0]?.min_gpa ?? s.eligibility_rules?.min_gpa ?? s.min_gpa ?? null,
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
        <nav className="ev-nav ev-nav-light ev-nav-landing">
          <a className="ev-logo ev-logo-ink" href="/">
            <span className="ev-logo-mark"><GraduationCap size={16} strokeWidth={2.25} /></span>
            <span>Elevaid</span>
          </a>
          <div className="ev-nav-actions">
            <button className="ev-btn ev-btn-ghost-light" onClick={goSignIn}>Sign in</button>
            <button className="ev-btn ev-btn-dark" onClick={go}><span className="ev-hide-sm">Create free account</span><span className="ev-only-sm">Sign up</span> <ArrowRight size={14} /></button>
          </div>
        </nav>

        <div className="ev-hero-wrap">
          <div className="ev-hero-grid">
            <div>
              <div className="ev-kicker">{schoolPage?.kicker ?? 'Built for the Atlanta University Center'}</div>
              <h1>
                See which scholarships<br />you qualify for.
              </h1>
              <p className="ev-hero-sub">
                {schoolPage?.heroSub ?? 'Elevaid checks classified scholarships against your school, GPA, and major, and shows which requirements you meet. It takes about two minutes, and it is free for AUC students.'}
              </p>
              <div className="ev-hero-cta-row">
                <button className="ev-btn ev-btn-primary ev-btn-lg" onClick={go}>
                  <span>Create free account<span className="ev-hide-sm"> to see my matches</span></span> <ArrowRight size={15} />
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
              {SCHOOLS.map((s) => {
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
                    <span className="ev-spine-mark">{s.initials}</span>
                    <span className="ev-spine-rule" />
                    <span className="ev-spine-label">{s.label}</span>
                    <span className="ev-spine-cue">See matches <ArrowRight size={11} /></span>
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
            <div className="ev-preview-label">Live scholarships on Elevaid now</div>
            <div className="ev-preview-grid">
              {preview.map(s => (
                <div className="ev-card-dark ev-preview-card" key={s.name}>
                  <div className="ev-preview-name">{s.name}</div>
                  <div className="ev-preview-row">
                    <span className="ev-preview-amt">{awardAmountText(s)}<span className="ev-preview-period">{awardPeriodLabel(s)}</span></span>
                    <span className="ev-badge ev-badge-success">Live</span>
                  </div>
                  <div className="ev-preview-reason">
                    {s.min_gpa ? `GPA ≥ ${formatGpa(s.min_gpa)} required. ` : ''}School and major limits may apply.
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
              <div className="ev-heading ev-how-title">Matched to your school, GPA, and major.</div>
              <p className="ev-sub ev-how-sub">Most scholarship money is missed because the right listing never reaches the right student before the deadline. Elevaid checks every live listing against your profile so that does not happen.</p>
            </div>
            <div className="ev-steps">
              {STEPS.map(s => (
                <div className="ev-step" key={s.n}>
                  <div className="ev-step-n">{s.n}</div>
                  <div className="ev-step-body">
                    <div className="ev-step-t">{s.title}</div>
                    <div className="ev-step-b">{s.body}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="ev-split-wrap">
          <div className="ev-section ev-container">
            <div className="ev-heading ev-split-title">Free finds the money.{' '}<br />Pro helps you win it.</div>
            <div className="ev-split-grid">
              <div className="ev-split-card ev-split-free">
                <div className="ev-split-label">Elevaid — free, always</div>
                <p>Classified scholarships you qualify for, with what each one requires, when it is due, and when we last checked the link. Matches, deadlines, and application tracking are free for AUC students. Your data is not sold.</p>
                <ul>
                  <li><Check size={14} /> <span>Matches checked requirement by requirement</span></li>
                  <li><Check size={14} /> <span>Due dates and days left on your matches</span></li>
                  <li><Check size={14} /> <span>Apply links direct to the sponsor</span></li>
                  <li><Check size={14} /> <span>Track what you applied for and won</span></li>
                </ul>
              </div>
              <div className="ev-split-card ev-split-pro">
                <div className="ev-split-label">Elevaid Pro — the coaching layer</div>
                <p>Pro checks your resume against each scholarship's criteria and critiques your essay line by line. It coaches; it never writes for you, and your words stay yours.</p>
                <ul>
                  <li><Check size={14} /> <span>Resume strengthening for each application</span></li>
                  <li><Check size={14} /> <span>Essay critique in your own words</span></li>
                  <li><Check size={14} /> <span>A story bank that remembers what you've told</span></li>
                  <li><Check size={14} /> <span>Revision history: see what got stronger</span></li>
                </ul>
              </div>
            </div>
            <p className="ev-split-note">During the founding pilot, Pro is free for the founding cohort. Our goal is school sponsorship so Pro stays free for students — no school sponsors it yet. Elevaid itself stays free either way.</p>
          </div>
        </div>

        <div className="ev-diff-wrap">
          <div className="ev-section ev-container">
            <div className="ev-heading ev-diff-title">Every listing is checked.{' '}<br />Expired ones come down.</div>
            <p className="ev-sub ev-diff-sub">
              The big aggregators list millions of scholarships, many expired or never open to you.
              Elevaid lists fewer, checks each link, and matches only AUC students.
            </p>
            <div className="ev-diff-table" role="table" aria-label="Elevaid compared with big scholarship aggregators">
              <div className="ev-diff-row ev-diff-head" role="row">
                <span role="columnheader"></span>
                <span role="columnheader">Elevaid</span>
                <span role="columnheader">Big aggregators</span>
              </div>
              {[
                ['Listings', 'Classified and open, link-checked date shown on every match', 'Millions of listings, many expired or never eligible for you'],
                ['Where Apply goes', 'Directly to the scholarship sponsor', 'Through layers of aggregator and lead-gen pages'],
                ['Your data', 'Never sold, and never shared with colleges or marketers', 'Often shared with colleges and marketers'],
                ['Matching', 'AUC-only: your school, GPA, and major checked requirement by requirement', 'Generic filters for every student everywhere'],
                ['Application help', 'Pro coaches your resume and essays — it never writes for you', 'Sweepstakes entries and generic tips'],
                ['Price for students', 'Free, always. Pro is free during the pilot; school sponsorship is the goal', 'Free to browse, often supported by sharing student information'],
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
            <div className="ev-heading ev-founder-title">Built by a Morehouse senior{' '}<br />for AUC students.</div>
            <div className="ev-founder-body">
              <p>
                Students at Morehouse, Spelman, Clark Atlanta, and Morris Brown qualify for
                scholarships they never hear about, while generic sites show them listings they were
                never eligible for. Elevaid was built for the Atlanta University Center first.
              </p>
              <p>
                Elevaid is free for students, always. Finding scholarships should not cost money,
                and Pro coaches your application without writing it for you.
              </p>
            </div>
          </div>
        </div>

        <div className="ev-founding-wrap">
          <div className="ev-founding-inner">
            <div>
              <div className="ev-founding-title">The founding cohort is forming.</div>
              <p className="ev-founding-body">
                Twenty-five AUC students get Pro free for the pilot term and a numbered
                founding badge. Membership is by invitation while the pilot runs. You don't need an invite
                to use Elevaid: create your account and see your matches today.
                {schoolPage ? ` ${schoolPage.foundingLine}` : ''}
              </p>
            </div>
            <button className="ev-btn ev-btn-primary ev-btn-lg" onClick={go}>
              Create my free account <ArrowRight size={15} />
            </button>
          </div>
        </div>

        <div className="ev-cta-bottom">
          <h2>See your matches before{' '}<br />their deadlines pass.</h2>
          <p>Create a free account, build your profile in about two minutes, and see every classified scholarship you qualify for.</p>
          <button className="ev-btn ev-btn-primary ev-btn-lg" onClick={go}>
            <span>Create free account<span className="ev-hide-sm"> to see my matches</span></span> <ArrowRight size={15} />
          </button>
          <div className="ev-cta-note">Exclusively for Morehouse, Spelman, Clark Atlanta & Morris Brown students.</div>
        </div>

        <div className="ev-foot ev-foot-landing">
          <div className="ev-logo ev-logo-ink">
            <span className="ev-logo-mark"><GraduationCap size={16} strokeWidth={2.25} /></span>
            <span>Elevaid</span>
          </div>
          <div className="ev-foot-links">
            {SCHOOL_PAGES.map(p => <a key={p.slug} href={`/${p.slug}`}>Elevaid for {p.short}</a>)}
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </div>
          <div className="ev-foot-copy">Built in the Atlanta University Center · © {new Date().getFullYear()} Elevaid</div>
        </div>
    </div>
  );
}
