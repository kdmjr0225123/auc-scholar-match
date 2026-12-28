import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { StudentProfile, Scholarship, EligibilityRule, School } from '@/types/database';
import { useToast } from '@/hooks/use-toast';
import '@/styles/elevaid.css';
import { GraduationCap, Calendar, ExternalLink, ChevronDown, ChevronUp, ChevronRight, Star, User, Check, Undo2, Loader2, CheckCircle2, X, FileText, Link2, Info, KeyRound, Zap } from 'lucide-react';
import { differenceInCalendarDays, formatDistanceToNowStrict, parseISO, isValid } from 'date-fns';
import { getSchoolTheme } from '@/lib/schoolTheme';
import { checkEligibility } from '@/lib/eligibility';
import { awardAmountText, awardPerYearValue, awardPeriodLabel } from '@/lib/awardValue';
import { formatGpa } from '@/lib/gpa';
import { formatDeadline } from '@/lib/dates';
import { useProAccess } from '@/hooks/useProAccess';
import { track } from '@/lib/analytics';
import { previewSuffix } from '@/lib/preview';
import { isQuickWin, selectQuickWins, sortMatches, type SortMode } from '@/lib/effort';
import { ProTag } from '@/components/ProTag';

interface MatchedScholarship extends Scholarship {
  matchPercentage: number;
  matchReasons: string[];
  eligibilityRules: EligibilityRule;
  mayQualify: boolean;
  labels: string[];
}

interface AppliedScholarship {
  applicationId: string;
  appliedAt: string;
  scholarship: Scholarship;
}

type OutcomeKind = 'won' | 'lost' | 'waitlisted' | 'no_response';
interface ApplicationOutcome {
  scholarship_id: string;
  outcome: OutcomeKind;
  award_amount_snapshot: number | string | null;
}
// application_outcomes isn't in the generated types yet.
const outcomesTable = () => (supabase as any).from('application_outcomes');

// Deadlines are stored as plain dates (YYYY-MM-DD). `new Date('2027-03-01')`
// parses that as UTC midnight, which renders as the previous day anywhere
// west of UTC — parseISO treats a date-only string as local midnight instead.
const parseDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const d = parseISO(value);
  return isValid(d) ? d : null;
};

const formatShortDate = (d: Date): string =>
  d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const formatDue = (deadline: string | null | undefined): string => {
  const d = parseDate(deadline);
  if (!d) return 'No deadline listed';
  const days = differenceInCalendarDays(d, new Date());
  const left = days < 0 ? 'closed' : days === 0 ? 'due today' : `${days} day${days === 1 ? '' : 's'} left`;
  return `Due ${formatDeadline(deadline)} · ${left}`;
};

// Surfaces the Monday quality check's last successful URL validation
// (scholarships.link_checked_at, written by scholarship-quality-check).
const formatLinkChecked = (s: Scholarship): string | null => {
  if (s.link_status === 'broken') return null;
  const d = parseDate(s.link_checked_at);
  if (!d) return null;
  return `Link checked ${formatDistanceToNowStrict(d, { addSuffix: true })}`;
};

const formatSchool = (school: School): string => ({
  morehouse: 'Morehouse',
  spelman: 'Spelman',
  clark_atlanta: 'Clark Atlanta',
  morris_brown: 'Morris Brown',
}[school] || school);

// Soonest deadline first, nulls last — sort tie-break after fit.
const deadlineAsc = (a: { deadline?: string | null }, b: { deadline?: string | null }): number => {
  if (!a.deadline && !b.deadline) return 0;
  if (!a.deadline) return 1;
  if (!b.deadline) return -1;
  return a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : 0;
};

export default function Dashboard() {
  const { user, signOut, isOwner, userRole } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const previewMode = isOwner && userRole === 'admin' && new URLSearchParams(location.search).get('preview') === '1';
  const pv = previewSuffix(location.search);
  const { toast } = useToast();
  const { isPro } = useProAccess();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [matched, setMatched] = useState<MatchedScholarship[]>([]);
  const [applied, setApplied] = useState<AppliedScholarship[]>([]);
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [view, setView] = useState<'matches' | 'applied'>('matches');
  const [sortMode, setSortMode] = useState<SortMode>('fit');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [foundingNumber, setFoundingNumber] = useState<number | null>(null);
  const [promptForId, setPromptForId] = useState<string | null>(null);
  const [dismissedPrompts, setDismissedPrompts] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('ev-pro-prompt-dismissed') ?? '[]')); }
    catch { return new Set(); }
  });
  const dismissPrompt = (id: string, surface: string) => {
    setDismissedPrompts(prev => {
      const next = new Set(prev).add(id);
      try { localStorage.setItem('ev-pro-prompt-dismissed', JSON.stringify([...next])); } catch { /* private mode */ }
      return next;
    });
    track('pro_prompt_dismissed', { surface });
  };
  const [outcomes, setOutcomes] = useState<Map<string, ApplicationOutcome>>(new Map());
  const [outcomeBusyId, setOutcomeBusyId] = useState<string | null>(null);
  const [wonDraftId, setWonDraftId] = useState<string | null>(null);
  const [wonAmount, setWonAmount] = useState('');
  const [slowLoad, setSlowLoad] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);

  // Applied scholarships are tracked but shouldn't clutter the "still deciding"
  // list — they live in their own Applied section instead.
  const openMatches = matched.filter(m => !appliedIds.has(m.id) && !m.mayQualify);
  // Eligible on paper but depends on something we can't verify (disability,
  // income, LGBTQ+...). Shown separately and never counted in the $ total.
  const mayMatches = matched.filter(m => !appliedIds.has(m.id) && m.mayQualify);
  // Personal total: per-year normalized where classified, raw award_amount
  // as fallback for unclassified matches (public totals count classified only).
  const totalAvailable = openMatches.reduce((s, m) => s + (awardPerYearValue(m) ?? m.award_amount ?? 0), 0);
  // Quick wins: display ordering only (src/lib/effort.ts). Default stays
  // best fit; the "Start here" strip shows only until the first marked
  // application, and stays hidden entirely when no quick wins exist
  // (e.g. apply_type coverage is thin) rather than relaxing the bar.
  const quickWins = selectQuickWins(openMatches);
  const showStrip = quickWins.length > 0 && applied.length === 0;
  // A card in the strip isn't repeated in the list under it.
  const inStrip = new Set(showStrip ? quickWins.map(m => m.id) : []);
  const sortedOpen = sortMatches(openMatches.filter(m => !inStrip.has(m.id)), sortMode);

  useEffect(() => {
    if (user) loadData();
  }, [user]);

  // Decorative only: if this fails, the badge just doesn't show.
  useEffect(() => {
    if (!user) return;
    void (supabase as any).rpc('my_founding_number')
      .then(({ data }: { data: number | null }) => setFoundingNumber(data ?? null));
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel('dashboard-scholarship-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scholarships' }, () => {
        loadData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'eligibility_rules' }, () => {
        loadData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  const loadData = async () => {
    if (!user) return;
    setLoadError(false);
    setSlowLoad(false);
    // A genuine hang (dead connection, stalled request) shouldn't leave the
    // user staring at a spinner forever — but it also must never silently
    // masquerade as "you have zero matches", which is what a hard
    // setLoading(false) on a timer used to do here. Instead, just surface a
    // heads-up after a while; the real fetch below still gets to finish (or
    // fail loudly) on its own.
    const slowTimer = setTimeout(() => setSlowLoad(true), 8000);
    try {
      const { data: profileData, error: profileError } = await supabase
        .from('student_profiles').select('*').eq('user_id', user.id).maybeSingle();
      if (profileError) throw profileError;
      if (!profileData) { clearTimeout(slowTimer); setLoading(false); return; }
      setProfile(profileData as StudentProfile);

      const { data: scholarshipsData, error: scholarshipsError } = await supabase
        .from('scholarships').select('*, eligibility_rules (*)').eq('is_active', true);
      if (scholarshipsError) throw scholarshipsError;

      // The daily check takes closed listings down the next morning. Until it
      // runs, don't offer or count anything whose deadline has passed.
      const stillOpen = (scholarshipsData || []).filter((s: any) => {
        const due = parseDate(s.deadline);
        return !due || differenceInCalendarDays(due, new Date()) >= 0;
      });
      const matches = calculateMatches(profileData as StudentProfile, stillOpen);
      setMatched(matches);
      track('matches_viewed', {
        school: (profileData as StudentProfile).school,
        total: matches.length,
        confirmed: matches.filter(m => !m.mayQualify).length,
        may_qualify: matches.filter(m => m.mayQualify).length,
      });

      const { data: appsData, error: appsError } = await supabase
        .from('student_applications')
        .select('id, applied_at, scholarships (*)')
        .eq('user_id', user.id)
        .order('applied_at', { ascending: false });
      if (appsError) throw appsError;

      const appliedList: AppliedScholarship[] = (appsData || [])
        .filter((a: any) => a.scholarships)
        .map((a: any) => ({ applicationId: a.id, appliedAt: a.applied_at, scholarship: a.scholarships as Scholarship }));
      setApplied(appliedList);
      setAppliedIds(new Set(appliedList.map(a => a.scholarship.id)));

      // Outcomes are best-effort: if the migration hasn't landed yet the
      // prompt simply doesn't render, the rest of the dashboard must not fail.
      const { data: outcomesData } = await outcomesTable()
        .select('scholarship_id, outcome, award_amount_snapshot')
        .eq('user_id', user.id);
      setOutcomes(new Map((outcomesData ?? []).map((o: ApplicationOutcome) => [o.scholarship_id, o])));
    } catch (err: any) {
      console.error('Dashboard load error:', err);
      setLoadError(true);
    } finally {
      clearTimeout(slowTimer);
      setSlowLoad(false);
      setLoading(false);
    }
  };

  // Eligibility lives in src/lib/eligibility.ts (mirrored server-side in
  // supabase/functions/_shared/eligibility.ts). Every stated criterion is a
  // hard exclude; matchPercentage ranks how specifically a scholarship
  // targets this student (70 = open to everyone, +10 per criterion met).
  const calculateMatches = (profile: StudentProfile, scholarships: any[]): MatchedScholarship[] => {
    return scholarships.map(scholarship => {
      const rules = Array.isArray(scholarship.eligibility_rules)
        ? scholarship.eligibility_rules[0] ?? null
        : scholarship.eligibility_rules;
      const result = checkEligibility(profile, rules, scholarship);
      if (!result.eligible) return null;
      return {
        ...scholarship,
        matchPercentage: result.score,
        matchReasons: result.pass.map(r => `pass:${r}`),
        eligibilityRules: rules,
        mayQualify: result.mayQualify,
        labels: result.labels,
      } as MatchedScholarship;
    })
    .filter((s): s is MatchedScholarship => s !== null)
    .sort((a, b) => b.matchPercentage - a.matchPercentage || deadlineAsc(a, b) || Number(b.award_amount ?? 0) - Number(a.award_amount ?? 0));
  };

  const handleMarkApplied = async (scholarship: MatchedScholarship) => {
    if (!user) return;
    setMarkingId(scholarship.id);
    try {
      const { data, error } = await supabase
        .from('student_applications')
        .upsert(
          { user_id: user.id, scholarship_id: scholarship.id, status: 'applied' },
          { onConflict: 'user_id,scholarship_id' }
        )
        .select('id, applied_at')
        .single();
      if (error) throw error;

      setAppliedIds(prev => new Set(prev).add(scholarship.id));
      if (!isPro) setPromptForId(scholarship.id);
      track('marked_applied', { scholarship_id: scholarship.id, award_amount: scholarship.award_amount, quick_win: isQuickWin(scholarship) });
      setApplied(prev => [{ applicationId: data.id, appliedAt: data.applied_at, scholarship }, ...prev]);
      toast({ title: 'Marked as applied', description: `${scholarship.name} moved to your Applied section.` });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error updating application', description: err.message });
    } finally {
      setMarkingId(null);
    }
  };

  const handleUnmarkApplied = async (scholarshipId: string) => {
    if (!user) return;
    setMarkingId(scholarshipId);
    try {
      const { error } = await supabase
        .from('student_applications')
        .delete()
        .eq('user_id', user.id)
        .eq('scholarship_id', scholarshipId);
      if (error) throw error;

      setAppliedIds(prev => { const next = new Set(prev); next.delete(scholarshipId); return next; });
      setApplied(prev => prev.filter(a => a.scholarship.id !== scholarshipId));
      toast({ title: 'Moved back to your matches' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error updating application', description: err.message });
    } finally {
      setMarkingId(null);
    }
  };

  const handleReportOutcome = async (scholarship: Scholarship, outcome: OutcomeKind, amount?: number) => {
    if (!user) return;
    setOutcomeBusyId(scholarship.id);
    try {
      const row = {
        user_id: user.id,
        scholarship_id: scholarship.id,
        outcome,
        award_amount_snapshot: outcome === 'won' ? (amount ?? scholarship.award_amount ?? 0) : null,
        reported_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const { error } = await outcomesTable()
        .upsert(row, { onConflict: 'user_id,scholarship_id' });
      if (error) throw error;
      setOutcomes(prev => new Map(prev).set(scholarship.id, row));
      setWonDraftId(null);
      track('outcome_reported', { outcome, amount: outcome === 'won' ? row.award_amount_snapshot : null, award_amount: row.award_amount_snapshot });
      toast({
        title: outcome === 'won' ? 'Congratulations — recorded' : 'Thanks for reporting back',
        description: outcome === 'won'
          ? `${scholarship.name} counted toward dollars won by Elevaid students.`
          : 'It helps us show schools real outcomes, not just matches.',
      });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Could not save outcome', description: err.message });
    } finally {
      setOutcomeBusyId(null);
    }
  };

  const handleSignOut = async () => { await signOut(); navigate('/'); };

  // Derived straight from this student's own loaded profile — null until
  // `profile` is actually fetched for the signed-in user, so there's no
  // window where a previous session's color could show through.
  const theme = getSchoolTheme(profile?.school);

  // Nothing loaded: say so once, inline, instead of a $0 total and a toast.
  const couldNotLoad = loadError && matched.length === 0;

  if (loading) {
    return (
      <div className="ev-reset ev-shell-light" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '1rem' }}>
        <div className="ev-spinner" />
        <div style={{ fontSize: '0.88rem', color: 'var(--ev-ink-faint)' }}>Finding your matches…</div>
        {slowLoad && (
          <div style={{ fontSize: '0.78rem', color: 'var(--ev-ink-faint)', maxWidth: 260, textAlign: 'center' }}>
            This is taking longer than usual — hang tight.
          </div>
        )}
      </div>
    );
  }

  // Every match has already cleared each stated criterion as a hard filter
  // (src/lib/eligibility.ts), so `pass` is the full requirement list.
  const renderProPrompt = (s: Scholarship) => {
    if (isPro) {
      return (
        <div className="dc-pro-links">
          <Link to={`/pro/resume/${s.id}${pv}`}>Check my resume</Link>
          <Link to={`/pro?essayFor=${s.id}${pv ? '&preview=1' : ''}`}>Work on the essay</Link>
        </div>
      );
    }
    if (promptForId !== s.id || dismissedPrompts.has(s.id)) return null;
    return (
      <div className="dc-pro-prompt">
        <p>Applying to {s.name}? Pro can check your resume against what they're
           looking for — and critique your essay draft before you submit.</p>
        <div className="dc-pro-prompt-actions">
          <Link to={`/pro${pv}`} onClick={() => track('pro_prompt_clicked', { surface: 'match_card' })}>
            See how Pro works
          </Link>
          <button type="button" onClick={() => dismissPrompt(s.id, 'match_card')}>Not now</button>
        </div>
      </div>
    );
  };

  const renderCard = (s: MatchedScholarship) => {
    const linkChecked = formatLinkChecked(s);
    const expanded = expandedId === s.id;
    const applyType = s.apply_type ?? undefined;
    const applyNotes = s.apply_notes ?? undefined;
    const reqs = s.matchReasons.map(r => ({ pass: r.startsWith('pass:'), text: r.replace(/^pass:|^fail:/, '') }));
    const met = reqs.filter(r => r.pass).length;
    return (
      <div
        key={s.id}
        className="ev-card-light dc"
      >
        <div className="dc-name">{s.name}</div>
        <div className="dc-provider">{s.provider}</div>
        <div className="dc-amt">{awardAmountText(s)}{awardPeriodLabel(s)}</div>
        {(s.labels.length > 0 || s.service_obligation) && (
          <div className="dc-labels">
            {s.labels.map(l => <span key={l} className="dc-label">{l}</span>)}
            {s.service_obligation && <span className="dc-label">Service commitment after graduation</span>}
          </div>
        )}
        {(applyType === 'direct_form' || applyType === 'account_required') && (
          <div className="dc-tags">
            {applyType === 'direct_form' ? (
              <div className="dc-tag"><Check size={12} /> Direct apply</div>
            ) : (
              <div className="dc-tag"><KeyRound size={12} /> Account required</div>
            )}
            {isQuickWin(s) && (
              <div className="dc-tag dc-tag-quick" title="Direct application form — no account or nomination needed.">
                <Zap size={12} /> Quick win
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          className="dc-req-toggle"
          aria-expanded={expanded}
          onClick={() => setExpandedId(expanded ? null : s.id)}
        >
          <span>Meets {met} of {reqs.length} requirement{reqs.length === 1 ? '' : 's'}</span>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {expanded && (
          <ul className="dc-reasons">
            {reqs.map((r, ri) => (
              <li key={ri} className={`dc-reason${r.pass ? '' : ' fail'}`}>
                {r.pass ? <Check size={12} /> : <X size={12} />}
                <span>{r.text}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="dc-trust">
          <div className="dc-trust-line"><Calendar size={12} /> {formatDue(s.deadline)}</div>
          {linkChecked && (
            <div className="dc-trust-line"><Link2 size={12} /> {linkChecked}</div>
          )}
        </div>
        {applyNotes && (
          <div className="dc-note"><Info size={12} /><span>{applyNotes}</span></div>
        )}
        <div className="dc-spacer" />
        {s.application_url && (
          <a className="ev-btn ev-btn-dark ev-btn-block" href={s.application_url} target="_blank" rel="noopener noreferrer" onClick={() => { track('apply_clicked', { scholarship_id: s.id, may_qualify: s.mayQualify, award_amount: s.award_amount, quick_win: isQuickWin(s) }); if (!isPro) setPromptForId(s.id); }}>
            Apply <ExternalLink size={13} />
          </a>
        )}
        <button
          type="button"
          className="dc-mark-applied"
          onClick={() => handleMarkApplied(s)}
          disabled={markingId === s.id}
        >
          {markingId === s.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          Mark applied
        </button>
        {renderProPrompt(s)}
      </div>
    );
  };

  return (
    <>
      <style>{`
        .dash-nav { padding: 0 1.5rem; padding-top: env(safe-area-inset-top, 0px); height: auto; min-height: 62px; border-bottom-width: 2px; transition: border-color 0.25s ease; }
        @media (max-width: 359px) { .dash-nav .pro-tag { display: none; } }
        .dash-nav-r { display: flex; align-items: center; gap: 0.4rem; }
        .dash-wordmark { font-style: normal; font-weight: 700; color: var(--ev-ink); }

        .dash-body { padding: 1.75rem 1.5rem calc(3rem + env(safe-area-inset-bottom, 0px)); max-width: 1160px; margin: 0 auto; }

        /* Flat navy surface: no gradient, glow, or school-tinted accent. */
        .reveal-banner {
          background: #0A1628;
          border-radius: var(--ev-radius-lg); padding: 1.75rem 2rem; margin-bottom: 1.5rem;
        }
        .reveal-head { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
        .reveal-school-tag { display: inline-flex; align-items: center; font-size: 0.65rem; font-weight: 700; padding: 0.15rem 0.55rem; border-radius: var(--ev-radius-full); background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.16); }
        .reveal-label { font-size: 0.65rem; color: var(--ev-text-faint); text-transform: uppercase; letter-spacing: 0.08em; }
        .reveal-amount { font-family: var(--ev-font-display); font-size: clamp(2rem, 5vw, 3rem); font-weight: 700; color: #E8B84B; letter-spacing: -0.03em; line-height: 1; margin-bottom: 0.4rem; font-variant-numeric: tabular-nums; }
        .reveal-sub { font-size: 0.82rem; color: var(--ev-text-muted); margin-bottom: 1.25rem; }
        .reveal-stats { display: flex; gap: 2.5rem; flex-wrap: nowrap; }
        .rev-stat-n { font-family: var(--ev-font-display); font-size: 1.25rem; font-weight: 700; color: #fff; font-variant-numeric: tabular-nums; }
        .rev-stat-l { font-size: 0.6rem; color: var(--ev-text-faint); text-transform: uppercase; letter-spacing: 0.06em; margin-top: 0.05rem; white-space: nowrap; }

        .dash-section-label { font-size: 0.65rem; color: var(--ev-ink-faint); text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700; margin-bottom: 1rem; }
        .dash-resume-cta {
          display: flex; align-items: center; gap: 1rem; padding: 1.1rem 1.25rem; margin-bottom: 1.5rem;
          background: var(--ev-surface-light); border: 1px solid var(--ev-border-light); border-radius: var(--ev-radius-lg);
          text-decoration: none; transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .dash-resume-cta:hover { border-color: var(--ev-gold-border); box-shadow: var(--ev-shadow-sm); }
        .dash-resume-cta-icon { width: 40px; height: 40px; border-radius: var(--ev-radius-md); background: var(--ev-gold-soft); color: var(--ev-gold-600); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .dash-resume-cta-text { flex: 1; }
        .dash-resume-cta-title { font-size: 0.9rem; font-weight: 700; color: var(--ev-ink); font-family: var(--ev-font-display); }
        .dash-resume-cta-sub { font-size: 0.76rem; color: var(--ev-ink-faint); margin-top: 0.1rem; }
        .dash-resume-cta-arrow { color: var(--ev-ink-faint); flex-shrink: 0; }

        .dash-view-tabs { display: flex; gap: 0.4rem; margin-bottom: 1.25rem; }
        .dash-view-tab {
          background: none; border: 1px solid var(--ev-border-light); border-radius: var(--ev-radius-full);
          padding: 0.45rem 1rem; min-height: 40px; font-size: 0.78rem; font-weight: 600; color: var(--ev-ink-faint);
          cursor: pointer; transition: all 0.15s; display: inline-flex; align-items: center; gap: 0.4rem;
        }
        .dash-view-tab:hover { color: var(--ev-ink); }
        .dash-view-tab.active { background: var(--ev-ink); border-color: var(--ev-ink); color: #fff; }
        .dash-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 1rem; }
        /* Card type scale is capped at three sizes:
           L 0.95rem (name, amount) · M 0.78rem (body, buttons) · S 0.7rem (meta). */
        .dc {
          padding: 1.25rem;
          display: flex; flex-direction: column;
        }
        .dc-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; }
        .dc-name { font-size: 0.95rem; font-weight: 700; color: var(--ev-ink); line-height: 1.3; font-family: var(--ev-font-display); }
        .dc-amt { font-size: 0.95rem; font-weight: 700; color: var(--ev-gold-600); font-family: var(--ev-font-display); font-variant-numeric: tabular-nums; margin-bottom: 0.6rem; }
        .dc-provider { font-size: 0.78rem; color: var(--ev-ink-faint); margin: 0.2rem 0 0.5rem; }
        .dc-labels { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-bottom: 0.6rem; }
        .dc-label { font-size: 0.7rem; font-weight: 700; color: var(--ev-gold-600); background: var(--ev-gold-soft); padding: 0.15rem 0.55rem; border-radius: 99px; }
        .dc-tag { display: inline-flex; align-items: center; gap: 0.3rem; align-self: flex-start; font-size: 0.7rem; font-weight: 600; color: var(--ev-ink-faint); margin-bottom: 0.6rem; }
        .dc-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 0.6rem; }
        .dc-tags .dc-tag { margin-bottom: 0; }
        .dc-tag-quick { color: var(--ev-gold-600); border: 1px solid var(--ev-gold-border); border-radius: 99px; padding: 0.15rem 0.55rem; }
        .dash-sort-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 1rem; margin-bottom: 1rem; }
        .dash-sort-row .dash-section-label { margin-bottom: 0; }
        .dash-sort { display: flex; gap: 0.4rem; flex-wrap: wrap; }
        .dash-sort-btn {
          background: none; border: 1px solid var(--ev-border-light); border-radius: var(--ev-radius-full);
          padding: 0.4rem 0.8rem; font-size: 0.75rem; font-weight: 600; color: var(--ev-ink-faint);
          cursor: pointer; transition: all 0.15s; min-height: 40px;
        }
        .dash-sort-btn:hover { color: var(--ev-ink); }
        .dash-sort-btn.active { background: var(--ev-ink); border-color: var(--ev-ink); color: #fff; }
        .dash-start-here { margin-bottom: 1.75rem; }
        .dash-start-here .dash-section-label { margin-bottom: 0.35rem; }
        .dash-start-sub { font-size: 0.8rem; color: var(--ev-ink-faint); margin: 0 0 0.85rem; }
        .dc-req-toggle {
          display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; width: 100%;
          background: none; border: none; padding: 0.5rem 0; margin: -0.25rem 0 0; cursor: pointer; text-align: left;
          font-size: 0.78rem; font-weight: 600; color: var(--ev-ink);
        }
        .dc-req-toggle svg { color: var(--ev-ink-faint); flex-shrink: 0; }
        .dc-reasons { list-style: none; margin: 0 0 0.6rem; padding: 0; display: flex; flex-direction: column; gap: 0.25rem; }
        .dc-reason { display: flex; align-items: flex-start; gap: 0.35rem; font-size: 0.7rem; line-height: 1.4; color: var(--ev-ink-faint); }
        .dc-reason svg { flex-shrink: 0; margin-top: 0.1rem; }
        .dc-reason.fail { color: var(--ev-danger); }
        .dc-trust { display: flex; flex-direction: column; gap: 0.2rem; margin-bottom: 0.85rem; }
        .dc-trust-line { display: flex; align-items: center; gap: 0.35rem; font-size: 0.7rem; color: var(--ev-ink-faint); font-variant-numeric: tabular-nums; }
        .dc-trust-line svg { flex-shrink: 0; }
        .dc-note { display: flex; gap: 0.35rem; font-size: 0.7rem; color: var(--ev-ink-faint); line-height: 1.45; margin-bottom: 0.85rem; }
        .dc-note svg { flex-shrink: 0; margin-top: 0.1rem; }
        .dc-spacer { flex: 1; }
        .dc .ev-btn { font-size: 0.78rem; min-height: 44px; }
        .dc-mark-applied {
          margin-top: 0.5rem; background: none; border: 1px solid var(--ev-border-light);
          border-radius: var(--ev-radius-md); padding: 0.55rem; min-height: 44px; font-size: 0.78rem; font-weight: 600;
          color: var(--ev-ink-faint); cursor: pointer; display: flex; align-items: center; justify-content: center;
          gap: 0.35rem; transition: all 0.15s; width: 100%;
        }
        .dc-mark-applied:hover:not(:disabled) { color: var(--ev-success); border-color: var(--ev-success-soft); background: var(--ev-success-soft); }
        .dc-mark-applied:disabled { opacity: 0.6; cursor: not-allowed; }

        .dc-pro-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 1.25rem; margin-top: 0.25rem; }
        .dc-pro-links a { display: inline-flex; align-items: center; min-height: 40px; font-size: 0.78rem; font-weight: 600; color: var(--ev-gold-600); text-decoration: none; }
        .dc-pro-links a:hover { text-decoration: underline; }
        .dc-pro-prompt { margin-top: 0.75rem; padding: 0.85rem 1rem; border: 1px solid var(--ev-gold-border);
          background: var(--ev-gold-soft); border-radius: var(--ev-radius-md); font-size: 0.82rem; line-height: 1.5; color: var(--ev-ink); }
        .dc-pro-prompt p { margin: 0 0 0.5rem; }
        .dc-pro-prompt-actions { display: flex; gap: 1rem; align-items: center; }
        .dc-pro-prompt-actions a { font-weight: 700; color: var(--ev-gold-600); text-decoration: none; }
        .dc-pro-prompt-actions button { background: none; border: none; color: var(--ev-ink-faint);
          font-size: 0.82rem; cursor: pointer; padding: 0; font-family: var(--ev-font-body); }

        .dc-applied-badge { display: inline-flex; align-items: center; gap: 0.3rem; font-size: 0.7rem; font-weight: 700; color: var(--ev-success); white-space: nowrap; }
        .dc-unmark {
          margin-top: 0.5rem; background: none; border: none; color: var(--ev-ink-faint);
          font-size: 0.7rem; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center;
          gap: 0.3rem; padding: 0.3rem 0; align-self: flex-start;
        }
        .dc-unmark:hover:not(:disabled) { color: var(--ev-ink); }
        .dc-unmark:disabled { opacity: 0.6; cursor: not-allowed; }

        .dc-outcome { margin: 0 0 1rem; padding-top: 0.75rem; border-top: 1px solid var(--ev-border-light); }
        .dc-outcome-q { font-size: 0.78rem; font-weight: 700; color: var(--ev-ink); font-family: var(--ev-font-display); margin-bottom: 0.5rem; }
        .dc-outcome-actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }
        .dc-outcome-btn {
          background: none; border: 1px solid var(--ev-border-light); border-radius: var(--ev-radius-full);
          padding: 0.45rem 0.85rem; font-size: 0.78rem; font-weight: 600; color: var(--ev-ink);
          cursor: pointer; transition: all 0.15s; min-height: 44px;
        }
        .dc-outcome-btn:hover:not(:disabled) { border-color: var(--ev-gold-border); color: var(--ev-gold-600); }
        .dc-outcome-btn.won { background: #0A1628; border-color: #0A1628; color: #E8B84B; }
        .dc-outcome-btn:disabled { opacity: 0.6; cursor: not-allowed; }
        .dc-outcome-amount { display: flex; gap: 0.4rem; align-items: center; margin-top: 0.5rem; }
        .dc-outcome-amount label { font-size: 0.7rem; font-weight: 600; color: var(--ev-ink-faint); }
        .dc-outcome-amount input {
          width: 7.5rem; padding: 0.45rem 0.6rem; font-size: 0.78rem; font-variant-numeric: tabular-nums;
          border: 1px solid var(--ev-border-light); border-radius: var(--ev-radius-md); color: var(--ev-ink);
        }
        .dc-outcome-done { display: flex; align-items: center; gap: 0.35rem; font-size: 0.78rem; font-weight: 600; color: var(--ev-ink); }
        .dc-outcome-done .amt { color: var(--ev-gold-600); font-variant-numeric: tabular-nums; }

        .dash-stale { font-size: 0.82rem; color: var(--ev-ink-muted); margin-bottom: 1rem; }
        .dash-stale button { background: none; border: none; padding: 0.5rem 0.25rem; font: inherit; font-weight: 600; color: var(--ev-gold-600); cursor: pointer; }
        .dash-empty { text-align: center; padding: 4rem 1rem; max-width: 460px; margin: 0 auto; }
        .dash-empty .ev-btn { min-height: 44px; }
        .dash-empty h3 { font-family: var(--ev-font-display); font-size: 1.15rem; font-weight: 700; color: var(--ev-ink); margin-bottom: 0.5rem; }
        .dash-empty p { font-size: 0.85rem; color: var(--ev-ink-faint); margin-bottom: 1.5rem; }

        /* Mobile app-shell bottom tab bar. Additive only — the top nav keeps
           Sign Out / Admin exactly as-is on every screen size. This just
           gives the installed-PWA experience a native-app navigation feel. */
        .dash-tabbar { display: none; }
        @media (max-width: 680px) {
          .dash-body { padding: 1rem 1rem calc(5.5rem + env(safe-area-inset-bottom, 0px)); }
          .dash-nav { padding-left: 1rem; padding-right: 1rem; }
          /* Keep the hero under ~40% of a 375x812 viewport so the first card
             title shows above the fold. */
          .reveal-banner { padding: 1.1rem 1.25rem; margin-bottom: 1rem; }
          .reveal-amount { font-size: 2rem; margin-bottom: 0.3rem; }
          .reveal-sub { font-size: 0.78rem; margin-bottom: 0.9rem; }
          .reveal-stats { gap: 1.5rem; }
          .rev-stat-n { font-size: 1.1rem; }
          .dash-resume-cta { padding: 0.7rem 1rem; margin-bottom: 0.75rem; }
          .dash-pro-prompt-card { flex-wrap: wrap; padding-bottom: 0.25rem; }
          .dash-resume-cta:not(.dash-pro-prompt-card) .dash-resume-cta-sub { display: none; }
          .dash-pro-prompt-card { gap: 0.25rem 1rem; }
          .dash-pro-prompt-card .dash-resume-cta-text { flex: 1 1 calc(100% - 4rem); }
          .dash-pro-prompt-card .ev-btn { min-height: 44px; }
          .dash-pro-prompt-card .ev-btn-outline-light { margin-left: calc(34px + 1rem); padding: 0; border: none; background: none; color: var(--ev-gold-600); }
          .dash-resume-cta-icon { width: 34px; height: 34px; }
          .dash-view-tabs { margin-bottom: 0.9rem; }
          .dash-section-label { margin-bottom: 0.75rem; }
          /* The bottom tab bar already has a Profile link on mobile, so the
             top nav's copy is redundant screen-width spent on small phones —
             drop it here rather than let the nav overflow. */
          .dash-nav-profile-link, .dash-nav-long { display: none; }
          .dash-nav-r .ev-btn { min-height: 40px; }
          .dash-tabbar {
            display: flex;
            position: fixed; left: 0; right: 0; bottom: 0; z-index: 60;
            background: var(--ev-surface-light);
            border-top: 1px solid var(--ev-border-light);
            padding: 0.5rem 1rem calc(0.5rem + env(safe-area-inset-bottom, 0px));
            justify-content: space-around;
          }
          .dash-tab {
            display: flex; flex-direction: column; align-items: center; gap: 0.2rem;
            font-size: 0.65rem; font-weight: 600; color: var(--ev-ink-faint);
            padding: 0.3rem 1.1rem; border-radius: var(--ev-radius-md);
            text-decoration: none; background: none; border: none; cursor: pointer;
          }
          .dash-tab.active { color: var(--ev-ink); }
        }
      `}</style>

      <div className="ev-reset ev-shell-light">
        {previewMode && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.75rem', padding: '0.65rem 1rem', background: '#0A1628', color: '#fff', fontSize: '0.82rem' }}>
            <span>Student preview</span>
            <Link to="/console" style={{ color: '#E8B84B', fontWeight: 700 }}>Back to console</Link>
          </div>
        )}
        <nav className="ev-nav ev-nav-light dash-nav" style={{ borderBottomColor: theme ? theme.border : undefined }}>
          <Link className="ev-logo" to="/" style={{ color: 'var(--ev-ink)' }}>
            <span className="ev-logo-mark"><GraduationCap size={15} strokeWidth={2.25} /></span>
            <span className="dash-wordmark">Elevaid</span>
            {isPro && <ProTag />}
          </Link>
          <div className="dash-nav-r">
            <Link className="ev-btn ev-btn-outline-light" style={{ padding: '0.4rem 0.85rem', fontSize: '0.78rem' }} to={`/resume-review${pv}`}>
              <span>Resume<span className="dash-nav-long"> review</span></span>
            </Link>
            <Link className="ev-btn ev-btn-outline-light dash-nav-profile-link" style={{ padding: '0.4rem 0.85rem', fontSize: '0.78rem' }} to={`/profile${pv}`}>Profile</Link>
            <button className="ev-btn ev-btn-ghost-light" style={{ padding: '0.4rem 0.7rem', fontSize: '0.78rem' }} onClick={handleSignOut}>Sign out</button>
          </div>
        </nav>

        <div className="dash-body">
          {profile && (matched.length > 0 || applied.length > 0) && <div className="reveal-banner" ref={bannerRef}>
            <div className="reveal-head">
              <div className="reveal-label">Scholarships matched to your profile</div>
              {theme && <div className="reveal-school-tag">{theme.short}</div>}
              {foundingNumber && (
                <div className="reveal-school-tag" style={{ background: 'transparent', color: 'var(--ev-gold)', border: '1px solid var(--ev-gold-border)' }}>
                  Founding member {foundingNumber}
                </div>
              )}
            </div>
            <div className="reveal-amount">${Math.round(totalAvailable).toLocaleString()}</div>
            <div className="reveal-sub">
              Open to you as a {profile && formatSchool(profile.school)} {profile?.major} student right now, per year where known.
            </div>
            <div className="reveal-stats">
              <div>
                <div className="rev-stat-n">{openMatches.length}</div>
                <div className="rev-stat-l">Matches</div>
              </div>
              <div>
                <div className="rev-stat-n">{mayMatches.length}</div>
                <div className="rev-stat-l">May qualify</div>
              </div>
              <div>
                <div className="rev-stat-n">{profile && formatGpa(profile.gpa)}</div>
                <div className="rev-stat-l">Your GPA</div>
              </div>
            </div>
          </div>}

          <Link to={`/resume-review${pv}`} className="dash-resume-cta">
            <div className="dash-resume-cta-icon"><FileText size={18} /></div>
            <div className="dash-resume-cta-text">
              <div className="dash-resume-cta-title">Review your resume</div>
              <div className="dash-resume-cta-sub">Get a scorecard and specific fixes before you apply.</div>
            </div>
            <ChevronRight size={16} className="dash-resume-cta-arrow" />
          </Link>

          {isPro && (
            <Link to={`/pro${pv}`} className="dash-resume-cta">
              <div className="dash-resume-cta-icon"><GraduationCap size={18} /></div>
              <div className="dash-resume-cta-text">
                <div className="dash-resume-cta-title">Elevaid Pro</div>
                <div className="dash-resume-cta-sub">Your workshop: strengthen your resume and critique your essays, application by application.</div>
              </div>
              <ChevronRight size={16} className="dash-resume-cta-arrow" />
            </Link>
          )}

          {!isPro && openMatches.length > 0 && !dismissedPrompts.has('__dashboard__') && (
            <div className="dash-resume-cta dash-pro-prompt-card" style={{ cursor: 'default' }}>
              <div className="dash-resume-cta-icon"><GraduationCap size={18} /></div>
              <div className="dash-resume-cta-text">
                <div className="dash-resume-cta-title">Elevaid Pro</div>
                <div className="dash-resume-cta-sub">Free found the money. Pro helps you win it — resume strengthening and essay critique for each application. In pilot now.</div>
              </div>
              <Link to={`/pro${pv}`} className="ev-btn ev-btn-outline-light" style={{ flexShrink: 0 }}
                onClick={() => track('pro_prompt_clicked', { surface: 'dashboard_card' })}>See how Pro works</Link>
              <button type="button" className="ev-btn ev-btn-ghost-light" style={{ flexShrink: 0 }}
                onClick={() => dismissPrompt('__dashboard__', 'dashboard_card')}>Not now</button>
            </div>
          )}

          {loadError && !couldNotLoad && (
            <div className="dash-stale" role="alert">
              Some of this may be out of date. <button type="button" onClick={() => loadData()}>Refresh</button>
            </div>
          )}

          <div className="dash-view-tabs">
            <button className={`dash-view-tab${view === 'matches' ? ' active' : ''}`} onClick={() => setView('matches')}>
              Your matches
            </button>
            <button className={`dash-view-tab${view === 'applied' ? ' active' : ''}`} onClick={() => setView('applied')}>
              <CheckCircle2 size={13} /> Applied{applied.length > 0 ? ` (${applied.length})` : ''}
            </button>
          </div>

          {view === 'matches' ? (
            couldNotLoad ? (
              <div className="dash-empty">
                <h3>Couldn't load your matches</h3>
                <p>Something went wrong reaching your scholarships. Your data is fine — try again.</p>
                <button className="ev-btn ev-btn-dark" onClick={() => { setLoading(true); loadData(); }}>Retry</button>
              </div>
            ) : !profile ? (
              <div className="dash-empty">
                <h3>Finish your profile</h3>
                <p>Add your school, major, GPA and class year to see your matches.</p>
                <Link to={`/profile-setup${pv}`} className="ev-btn ev-btn-dark">Set up my profile</Link>
              </div>
            ) : matched.length === 0 ? (
              <div className="dash-empty">
                <h3>No matches yet</h3>
                <p>Try updating your profile — we add new scholarships regularly.</p>
                <Link to={`/profile${pv}`} className="ev-btn ev-btn-dark">Update profile</Link>
              </div>
            ) : openMatches.length === 0 && mayMatches.length === 0 ? (
              <div className="dash-empty">
                <h3>You're all caught up</h3>
                <p>You've applied to every scholarship you match with right now. Check the Applied tab, or check back — we add new scholarships regularly.</p>
                <button className="ev-btn ev-btn-dark" onClick={() => setView('applied')}>View applied</button>
              </div>
            ) : (
              <>
                {showStrip && (
                  <div className="dash-start-here">
                    <div className="dash-section-label">Start here — quick wins</div>
                    <p className="dash-start-sub">Direct application forms you already qualify for. Finish one, then come back for the bigger awards.</p>
                    <div className="dash-grid">
                      {quickWins.map(renderCard)}
                    </div>
                  </div>
                )}
                {sortedOpen.length > 0 && (
                  <>
                    <div className="dash-sort-row">
                      <div className="dash-section-label">
                        {theme
                          ? <>Your <span style={{ color: theme.deep }}>{theme.short}</span> matches</>
                          : 'Your matches'}
                        {sortMode === 'quick'
                          ? ' — quickest applications first'
                          : sortMode === 'deadline'
                            ? ' — soonest deadline first'
                            : ' — sorted by best fit'}
                      </div>
                      <div className="dash-sort" role="group" aria-label="Sort your matches">
                        {([['fit', 'Best fit'], ['quick', 'Quick wins'], ['deadline', 'Deadline']] as [SortMode, string][]).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            className={`dash-sort-btn${sortMode === mode ? ' active' : ''}`}
                            aria-pressed={sortMode === mode}
                            onClick={() => {
                              if (mode !== sortMode) track('matches_sorted', { mode });
                              setSortMode(mode);
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="dash-grid">
                      {sortedOpen.map(renderCard)}
                    </div>
                  </>
                )}
                {mayMatches.length > 0 && (
                  <>
                    <div className="dash-section-label" style={{marginTop:'1.75rem'}}>You may qualify — check the requirements</div>
                    <p style={{fontSize:'0.8rem',color:'var(--ev-ink-faint)',margin:'-0.25rem 0 0.75rem'}}>These depend on something we don't ask about (like income or identity), so they aren't counted in your total.</p>
                    <div className="dash-grid">
                      {mayMatches.map(renderCard)}
                    </div>
                  </>
                )}
              </>
            )
          ) : applied.length === 0 ? (
            <div className="dash-empty">
              <h3>No applications yet</h3>
              <p>When you mark a scholarship as applied, it'll show up here.</p>
              <button className="ev-btn ev-btn-dark" onClick={() => setView('matches')}>View matches</button>
            </div>
          ) : (
            <>
              <div className="dash-section-label">Applied — {applied.length} scholarship{applied.length === 1 ? '' : 's'}</div>
              <div className="dash-grid">
                {applied.map((a) => (
                  <div
                    key={a.applicationId}
                    className="ev-card-light dc"
                  >
                    <div className="dc-top">
                      <div className="dc-name">{a.scholarship.name}</div>
                      <div className="dc-applied-badge"><CheckCircle2 size={13} /> Applied</div>
                    </div>
                    <div className="dc-provider">{a.scholarship.provider}</div>
                    <div className="dc-amt">{awardAmountText(a.scholarship)}{awardPeriodLabel(a.scholarship)}</div>
                    <div className="dc-trust">
                      <div className="dc-trust-line"><Calendar size={12} /> {formatDue(a.scholarship.deadline)}</div>
                      <div className="dc-trust-line"><CheckCircle2 size={12} /> Applied {formatShortDate(parseDate(a.appliedAt) ?? new Date(a.appliedAt))}</div>
                    </div>
                    {(() => {
                      const outcome = outcomes.get(a.scholarship.id);
                      const deadline = parseDate(a.scholarship.deadline);
                      const pastDeadline = deadline !== null && differenceInCalendarDays(deadline, new Date()) < 0;
                      // "Still waiting" isn't an ending: keep asking until there is one.
                      const waiting = outcome?.outcome === 'no_response';
                      if (outcome && !waiting) {
                        return (
                          <div className="dc-outcome">
                            <div className="dc-outcome-done">
                              <CheckCircle2 size={13} />
                              {outcome.outcome === 'won' ? <>Won <span className="amt">${Number(outcome.award_amount_snapshot ?? 0).toLocaleString()}</span></>
                                : outcome.outcome === 'lost' ? "Didn't get it"
                                : 'Waitlisted'}
                            </div>
                          </div>
                        );
                      }
                      if (!pastDeadline) return null;
                      const busy = outcomeBusyId === a.scholarship.id;
                      return (
                        <div className="dc-outcome">
                          <div className="dc-outcome-q">{waiting ? 'Still waiting. Heard back yet?' : 'How did this one go?'}</div>
                          <div className="dc-outcome-actions">
                            <button type="button" className="dc-outcome-btn won" disabled={busy}
                              onClick={() => { setWonDraftId(a.scholarship.id); setWonAmount(String(a.scholarship.award_amount ?? '')); }}>
                              Won{a.scholarship.award_amount ? ` $${a.scholarship.award_amount.toLocaleString()}` : ''}
                            </button>
                            <button type="button" className="dc-outcome-btn" disabled={busy}
                              onClick={() => handleReportOutcome(a.scholarship, 'lost')}>Didn't get it</button>
                            {!waiting && (
                              <button type="button" className="dc-outcome-btn" disabled={busy}
                                onClick={() => handleReportOutcome(a.scholarship, 'no_response')}>Still waiting</button>
                            )}
                          </div>
                          {wonDraftId === a.scholarship.id && (
                            <div className="dc-outcome-amount">
                              <label htmlFor={`won-amount-${a.scholarship.id}`}>Amount won ($)</label>
                              <input id={`won-amount-${a.scholarship.id}`} type="number" min="0" inputMode="numeric"
                                value={wonAmount} onChange={e => setWonAmount(e.target.value)} />
                              <button type="button" className="dc-outcome-btn won" disabled={busy}
                                onClick={() => handleReportOutcome(a.scholarship, 'won', Math.max(0, Number(wonAmount) || 0))}>
                                {busy ? 'Saving…' : 'Save'}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <div className="dc-spacer" />
                    {a.scholarship.application_url && (
                      <a className="ev-btn ev-btn-outline-light ev-btn-block" href={a.scholarship.application_url} target="_blank" rel="noopener noreferrer">
                        Apply <ExternalLink size={13} />
                      </a>
                    )}
                    <button
                      type="button"
                      className="dc-unmark"
                      onClick={() => handleUnmarkApplied(a.scholarship.id)}
                      disabled={markingId === a.scholarship.id}
                    >
                      {markingId === a.scholarship.id ? <Loader2 size={11} className="animate-spin" /> : <Undo2 size={11} />}
                      Move back to matches
                    </button>
                    {renderProPrompt(a.scholarship)}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <nav className="dash-tabbar" aria-label="Primary">
          <Link className="dash-tab active" to={`/dashboard${pv}`} style={{ color: theme ? theme.deep : 'var(--ev-ink)' }}>
            <Star size={19} strokeWidth={2.25} />
            Matches
          </Link>
          <Link className="dash-tab" to={`/profile${pv}`}>
            <User size={19} strokeWidth={2.25} />
            Profile
          </Link>
        </nav>
      </div>
    </>
  );
}
