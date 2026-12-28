import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, PenLine, BookOpen, Plus, Trash2, Loader2, ChevronRight } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { checkEligibility } from '@/lib/eligibility';
import { countWords } from '@/lib/proCoaching';
import { ProLayout } from '@/components/pro/ProLayout';
import { nextStepFor } from '@/lib/proNextStep';
import { fitOf } from '@/lib/proClient';
import { previewSuffix } from '@/lib/preview';
import { formatDate } from '@/lib/dates';
import { track } from '@/lib/analytics';
import { useProAccess } from '@/hooks/useProAccess';
import type { Essay, Scholarship, ScholarshipResumeReview, StudentProfile, StudentStory } from '@/types/database';

interface ScholarshipOption extends Scholarship {
  applied: boolean;
  matchScore: number;
}

interface LatestReview {
  scholarship_id: string;
  id: string;
  previous_review_id: string | null;
  criteria_map: ScholarshipResumeReview['criteria_map'];
  gpa_advice: ScholarshipResumeReview['gpa_advice'];
  // On the latest review row, flags are the still-open set (ResumeStrengthen
  // renders them as "What to fix"); improvement.resolved_flags is separate.
  flags: { impact: 'high' | 'medium' | 'low' }[] | null;
  improvement: { fit_from: number; fit_to: number; resolved_flags: string[] } | null;
}

interface CritiqueSummary { latest: number; first: number; count: number; }

const dueLine = (deadline: string | null | undefined): string => {
  if (!deadline) return 'No deadline listed';
  const [y, m, d] = deadline.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return 'No deadline listed';
  const due = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((due.getTime() - today.getTime()) / 86400000);
  const left = days < 0 ? 'closed' : days === 0 ? 'due today' : `${days} day${days === 1 ? '' : 's'} left`;
  return `Due ${formatDate(deadline, { month: 'short', day: 'numeric' })} · ${left}`;
};

export default function ProHub() {
  return (
    <ProLayout backTo="/dashboard" backLabel="Back to Dashboard">
      <ProHubContent />
    </ProLayout>
  );
}

function ProHubContent() {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const pv = previewSuffix(params.toString());
  const [loading, setLoading] = useState(true);
  const { isPro } = useProAccess();
  const hubViewed = useRef(false);
  useEffect(() => {
    if (hubViewed.current) return;
    hubViewed.current = true;
    track('pro_hub_viewed', { is_pro: isPro });
  }, [isPro]);
  const [options, setOptions] = useState<ScholarshipOption[]>([]);
  const [essays, setEssays] = useState<(Essay & { scholarship_name: string | null })[]>([]);
  const [stories, setStories] = useState<StudentStory[]>([]);
  const [latestReview, setLatestReview] = useState<Map<string, LatestReview>>(new Map());
  const [reviewById, setReviewById] = useState<Map<string, LatestReview>>(new Map());
  const [critiques, setCritiques] = useState<Map<string, CritiqueSummary>>(new Map());
  const [draftCounts, setDraftCounts] = useState<Map<string, number>>(new Map());
  const [filter, setFilter] = useState('');
  const [showAll, setShowAll] = useState(false);

  const [newEssayFor, setNewEssayFor] = useState<string | null>(null);
  const essayForParam = params.get('essayFor');
  const [essayTitle, setEssayTitle] = useState('');
  const [essayPrompt, setEssayPrompt] = useState('');
  const [essayLimit, setEssayLimit] = useState('');
  const [creating, setCreating] = useState(false);

  const [storyTitle, setStoryTitle] = useState('');
  const [storySummary, setStorySummary] = useState('');
  const [savingStory, setSavingStory] = useState(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const [profileRes, scholarshipsRes, appsRes, essaysRes, storiesRes, reviewsRes, critiquesRes, draftsRes] = await Promise.all([
          supabase.from('student_profiles').select('*').eq('user_id', user.id).maybeSingle(),
          supabase.from('scholarships').select('*, eligibility_rules (*)').eq('is_active', true),
          supabase.from('student_applications').select('scholarship_id').eq('user_id', user.id),
          supabase.from('essays').select('*, scholarships (name)').eq('user_id', user.id).order('updated_at', { ascending: false }),
          supabase.from('student_stories').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
          supabase.from('scholarship_resume_reviews').select('id, previous_review_id, scholarship_id, criteria_map, gpa_advice, flags, improvement, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
          supabase.from('essay_critiques').select('essay_id, overall_score, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
          supabase.from('essay_drafts').select('essay_id').eq('user_id', user.id),
        ]);
        for (const r of [profileRes, scholarshipsRes, appsRes, essaysRes, storiesRes, reviewsRes, critiquesRes, draftsRes]) if (r.error) throw r.error;

        const reviewMap = new Map<string, LatestReview>();
        for (const r of (reviewsRes.data ?? []) as LatestReview[]) {
          if (!reviewMap.has(r.scholarship_id)) reviewMap.set(r.scholarship_id, r);
        }
        setLatestReview(reviewMap);
        setReviewById(new Map(((reviewsRes.data ?? []) as LatestReview[]).map(r => [r.id, r])));

        const critiqueMap = new Map<string, CritiqueSummary>();
        for (const c of (critiquesRes.data ?? []) as { essay_id: string; overall_score: number }[]) {
          const prev = critiqueMap.get(c.essay_id);
          // Rows are newest-first: first seen is latest, last seen is first.
          critiqueMap.set(c.essay_id, prev
            ? { latest: prev.latest, first: c.overall_score, count: prev.count + 1 }
            : { latest: c.overall_score, first: c.overall_score, count: 1 });
        }
        setCritiques(critiqueMap);

        const draftMap = new Map<string, number>();
        for (const d of (draftsRes.data ?? []) as { essay_id: string }[]) {
          draftMap.set(d.essay_id, (draftMap.get(d.essay_id) ?? 0) + 1);
        }
        setDraftCounts(draftMap);

        const profile = profileRes.data as StudentProfile | null;
        const appliedIds = new Set((appsRes.data ?? []).map((a: { scholarship_id: string }) => a.scholarship_id));
        const opts: ScholarshipOption[] = [];
        for (const s of scholarshipsRes.data ?? []) {
          const rules = Array.isArray(s.eligibility_rules) ? s.eligibility_rules[0] ?? null : s.eligibility_rules;
          const applied = appliedIds.has(s.id);
          const result = profile ? checkEligibility(profile, rules, s) : null;
          if (!applied && !result?.eligible) continue;
          opts.push({ ...(s as Scholarship), applied, matchScore: result?.score ?? 0 });
        }
        opts.sort((a, b) => Number(b.applied) - Number(a.applied) || b.matchScore - a.matchScore || Number(b.award_amount ?? 0) - Number(a.award_amount ?? 0));
        setOptions(opts);

        // Arriving from ?essayFor=<id>: open the form filled in, like a click would.
        const linked = opts.find(o => o.id === essayForParam);
        if (linked) {
          setNewEssayFor(linked.id);
          setEssayTitle(`${linked.name} essay`);
          setTimeout(() => document.getElementById('new-essay')?.scrollIntoView({ block: 'start' }), 100);
        }

        setEssays((essaysRes.data ?? []).map((e: Essay & { scholarships: { name: string } | null }) => ({ ...e, scholarship_name: e.scholarships?.name ?? null })));
        setStories((storiesRes.data ?? []) as StudentStory[]);
      } catch (err) {
        toast({ variant: 'destructive', title: 'Couldn’t load Pro', description: (err as Error).message });
      } finally {
        setLoading(false);
      }
    })();
  }, [user, toast, essayForParam]);

  const inProgress = useMemo(() => {
    const ids = new Set<string>();
    options.forEach(o => { if (o.applied) ids.add(o.id); });
    essays.forEach(e => { if (e.scholarship_id) ids.add(e.scholarship_id); });
    latestReview.forEach((_, id) => ids.add(id));
    const deadlineKey = (s: ScholarshipOption) => (s.deadline ? s.deadline.slice(0, 10) : '9999-12-31');
    return [...ids]
      .map(id => options.find(o => o.id === id))
      .filter((s): s is ScholarshipOption => !!s)
      .map(s => ({
        scholarship: s,
        essay: essays.find(e => e.scholarship_id === s.id) ?? null,
        review: latestReview.get(s.id) ?? null,
      }))
      .sort((a, b) => deadlineKey(a.scholarship).localeCompare(deadlineKey(b.scholarship)));
  }, [options, essays, latestReview]);

  // Applications already in progress have their own section above.
  const notStarted = useMemo(() => {
    const started = new Set(inProgress.map(a => a.scholarship.id));
    return options.filter(o => !started.has(o.id));
  }, [options, inProgress]);

  const matching = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? notStarted.filter(o => `${o.name} ${o.provider}`.toLowerCase().includes(q)) : notStarted;
  }, [notStarted, filter]);
  const visible = showAll ? matching : matching.slice(0, 6);

  const nextDeadline = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return inProgress.map(a => a.scholarship.deadline?.slice(0, 10)).find(d => d && d >= today) ?? null;
  }, [inProgress]);

  const stepFor = (a: (typeof inProgress)[number]) => nextStepFor({
    applied: a.scholarship.applied,
    review: a.review && {
      highImpactFlags: (a.review.flags ?? []).filter(f => f.impact === 'high').length,
      rechecked: !!a.review.improvement,
    },
    hasEssay: !!a.essay,
    latestCritique: a.essay ? critiques.get(a.essay.id)?.latest ?? null : null,
  });

  const progressLine = (a: (typeof inProgress)[number]) => {
    const parts: React.ReactNode[] = [];
    if (a.review) {
      const fit = fitOf(a.review);
      const prev = a.review.previous_review_id ? reviewById.get(a.review.previous_review_id) : undefined;
      const prevFit = prev ? fitOf(prev) : null;
      const fixed = a.review.improvement?.resolved_flags.length ?? 0;
      parts.push(
        <>{fit === null ? 'Resume checked' : <>Resume fit <span className="pro-progress-num">{prevFit !== null && prevFit !== fit ? `${prevFit} → ${fit}` : fit}</span></>}
        {fixed > 0 && <> · <span className="pro-progress-num">{fixed}</span> flag{fixed === 1 ? '' : 's'} fixed</>}</>,
      );
    }
    if (a.essay) {
      const critique = critiques.get(a.essay.id);
      const drafts = draftCounts.get(a.essay.id) ?? 0;
      if (critique && critique.count > 1) {
        parts.push(<>Essay <span className="pro-progress-num">{critique.first} → {critique.latest}</span>{drafts > 0 && <> · {drafts} draft{drafts === 1 ? '' : 's'}</>}</>);
      } else if (critique) {
        parts.push(<>Essay <span className="pro-progress-num">{critique.latest}</span>{drafts > 0 && <> · {drafts} draft{drafts === 1 ? '' : 's'}</>}</>);
      } else if (drafts > 0) {
        parts.push(<>{drafts} draft{drafts === 1 ? '' : 's'} saved</>);
      }
    }
    if (parts.length === 0) return null;
    return <>{parts.map((part, i) => <span key={i}> · {part}</span>)}</>;
  };

  const startEssay = (scholarshipId: string | null) => {
    setNewEssayFor(scholarshipId ?? '');
    const s = options.find(o => o.id === scholarshipId);
    setEssayTitle(s ? `${s.name} essay` : '');
    setEssayPrompt('');
    setEssayLimit('');
    setTimeout(() => document.getElementById('new-essay')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const createEssay = async () => {
    if (!user) return;
    const limit = essayLimit.trim() ? Number(essayLimit) : null;
    if (!essayTitle.trim() || !essayPrompt.trim()) {
      toast({ variant: 'destructive', title: 'Add a title and the essay prompt' });
      return;
    }
    if (limit != null && (!Number.isInteger(limit) || limit < 25 || limit > 5000)) {
      toast({ variant: 'destructive', title: 'Word limit should be a whole number from 25 to 5000' });
      return;
    }
    setCreating(true);
    const { data, error } = await supabase
      .from('essays')
      .insert({ user_id: user.id, scholarship_id: newEssayFor || null, title: essayTitle.trim(), prompt: essayPrompt.trim(), word_limit: limit })
      .select('id')
      .single();
    setCreating(false);
    if (error) {
      toast({ variant: 'destructive', title: 'Couldn’t create essay', description: error.message });
      return;
    }
    track('essay_created', { has_scholarship: !!newEssayFor });
    navigate(`/pro/essays/${data.id}${pv}`);
  };

  const addStory = async () => {
    if (!user || !storyTitle.trim()) return;
    setSavingStory(true);
    const { data, error } = await supabase
      .from('student_stories')
      .insert({ user_id: user.id, title: storyTitle.trim(), summary: storySummary.trim() })
      .select('*')
      .single();
    setSavingStory(false);
    if (error) {
      toast({ variant: 'destructive', title: 'Couldn’t save story', description: error.message });
      return;
    }
    track('story_created');
    setStories(prev => [data as StudentStory, ...prev]);
    setStoryTitle('');
    setStorySummary('');
  };

  const deleteEssay = async (essay: Essay) => {
    if (!window.confirm(`Delete "${essay.title}"? Its drafts and critiques will be deleted too. This can't be undone.`)) return;
    const { error } = await supabase.from('essays').delete().eq('id', essay.id);
    if (error) {
      toast({ variant: 'destructive', title: 'Couldn’t delete essay', description: error.message });
      return;
    }
    setEssays(prev => prev.filter(e => e.id !== essay.id));
    toast({ title: 'Essay deleted' });
  };

  const deleteStory = async (story: StudentStory) => {
    if (!window.confirm(`Delete "${story.title}"? This can't be undone.`)) return;
    const { id } = story;
    const { error } = await supabase.from('student_stories').delete().eq('id', id);
    if (error) {
      toast({ variant: 'destructive', title: 'Couldn’t delete story', description: error.message });
      return;
    }
    setStories(prev => prev.filter(s => s.id !== id));
  };

  if (loading) return <div className="pro-empty"><Loader2 className="animate-spin" size={22} /></div>;

  return (
    <>
      <h1 className="pro-title">Your workshop.</h1>
      <p className="pro-sub">
        {inProgress.length > 0
          ? `${inProgress.length} application${inProgress.length === 1 ? '' : 's'} in progress${nextDeadline ? ` · next deadline ${formatDate(nextDeadline, { month: 'short', day: 'numeric' })}` : ''}. Pick up where you left off.`
          : 'Pick a scholarship below and start your first application. Pro strengthens your resume and critiques your essay for that specific award.'}
      </p>

      {inProgress.length > 0 && (
        <>
          <div className="pro-section-label">Applications in progress</div>
          <div className="pro-list">
            {inProgress.map(a => {
              const step = stepFor(a);
              const resumeBtn = `ev-btn ${step.action === 'resume' ? 'ev-btn-primary' : 'ev-btn-outline-light'}`;
              const essayBtn = `ev-btn ${step.action === 'essay' ? 'ev-btn-primary' : 'ev-btn-outline-light'}`;
              return (
              <div key={a.scholarship.id} className="pro-row pro-app-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{a.scholarship.name}</div>
                  <div className="pro-row-meta">{dueLine(a.scholarship.deadline)}{progressLine(a)}</div>
                  <div className="pro-next-step">{step.text}</div>
                </div>
                <div className="pro-actions" style={{ flexShrink: 0 }}>
                  <Link to={`/pro/resume/${a.scholarship.id}${pv}`}>
                    <button className={resumeBtn}><FileText size={14} /> Resume</button>
                  </Link>
                  {a.essay ? (
                    <Link to={`/pro/essays/${a.essay.id}${pv}`}>
                      <button className={essayBtn}><PenLine size={14} /> Essay</button>
                    </Link>
                  ) : (
                    <button className={essayBtn} onClick={() => startEssay(a.scholarship.id)}><PenLine size={14} /> Essay</button>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        </>
      )}

      <div className="pro-section-label">Start a new application</div>
      <input
        className="pro-input"
        placeholder="Search your matches"
        value={filter}
        onChange={e => setFilter(e.target.value)}
        style={{ marginBottom: '0.75rem' }}
        aria-label="Search your matches"
      />
      {visible.length === 0 ? (
        <div className="ev-card-light pro-card pro-empty">
          <p className="pro-sub" style={{ margin: '0 auto' }}>{filter.trim() ? 'No matches with that name.' : options.length > 0 ? 'You have started every match you have right now.' : 'No matches yet. Finish your profile to see scholarships here.'}</p>
        </div>
      ) : (
        <div className="pro-list">
          {visible.map(s => (
            <div key={s.id} className="pro-row pro-app-row">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{s.name}</div>
                <div className="pro-row-meta">
                  {s.award_amount ? `$${Number(s.award_amount).toLocaleString()} · ` : ''}{dueLine(s.deadline)}
                </div>
              </div>
              <div className="pro-actions" style={{ flexShrink: 0 }}>
                <Link to={`/pro/resume/${s.id}${pv}`}>
                  <button className="ev-btn ev-btn-outline-light"><FileText size={14} /> Resume</button>
                </Link>
                <button className="ev-btn ev-btn-outline-light" onClick={() => startEssay(s.id)}><PenLine size={14} /> Essay</button>
              </div>
            </div>
          ))}
          {matching.length > 6 && (
            <button className="ev-btn ev-btn-ghost-light" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAll(v => !v)}>
              {showAll ? 'Show fewer' : `Show all ${matching.length}`}
            </button>
          )}
        </div>
      )}

      {newEssayFor !== null && (
        <div id="new-essay" className="ev-card-light pro-card" style={{ marginTop: '1.25rem' }}>
          <div className="pro-tile-title" style={{ marginBottom: '1rem' }}>New essay</div>
          <div className="pro-field">
            <label className="pro-label" htmlFor="essay-scholarship">Scholarship</label>
            <select id="essay-scholarship" className="pro-select" value={newEssayFor} onChange={e => setNewEssayFor(e.target.value)}>
              <option value="">Not linked to a scholarship</option>
              {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
          <div className="pro-field">
            <label className="pro-label" htmlFor="essay-title">Title</label>
            <input id="essay-title" className="pro-input" value={essayTitle} maxLength={200} onChange={e => setEssayTitle(e.target.value)} />
          </div>
          <div className="pro-field">
            <label className="pro-label" htmlFor="essay-prompt">Essay prompt, pasted exactly</label>
            <textarea id="essay-prompt" className="pro-textarea" style={{ minHeight: 110 }} value={essayPrompt} maxLength={4000} onChange={e => setEssayPrompt(e.target.value)} />
            <span className="pro-hint">{countWords(essayPrompt)} words</span>
          </div>
          <div className="pro-field" style={{ maxWidth: 200 }}>
            <label className="pro-label" htmlFor="essay-limit">Word limit (optional)</label>
            <input id="essay-limit" className="pro-input" inputMode="numeric" value={essayLimit} onChange={e => setEssayLimit(e.target.value.replace(/[^\d]/g, ''))} />
          </div>
          <div className="pro-actions">
            <button className="ev-btn ev-btn-primary" onClick={createEssay} disabled={creating}>
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Create essay
            </button>
            <button className="ev-btn ev-btn-ghost-light" onClick={() => setNewEssayFor(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="pro-section-label">Your essays</div>
      {essays.length === 0 ? (
        <div className="pro-actions">
          <button className="ev-btn ev-btn-outline-light" onClick={() => startEssay(null)}><Plus size={14} /> Start an essay</button>
        </div>
      ) : (
        <div className="pro-list">
          {essays.map(e => (
            <div key={e.id} className="pro-row">
              <Link to={`/pro/essays/${e.id}${pv}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flex: 1, minWidth: 0, textDecoration: 'none', color: 'inherit' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{e.title}</div>
                  <div className="pro-row-meta">{e.scholarship_name ?? 'Not linked'} · updated {formatDate(e.updated_at, { month: 'short', day: 'numeric' })}</div>
                </div>
                <ChevronRight size={16} style={{ flexShrink: 0 }} />
              </Link>
              <button className="ev-btn ev-btn-ghost-light" onClick={() => deleteEssay(e)} aria-label={`Delete essay ${e.title}`} style={{ flexShrink: 0 }}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="pro-actions" style={{ marginTop: '0.25rem' }}>
            <button className="ev-btn ev-btn-ghost-light" onClick={() => startEssay(null)}><Plus size={14} /> Start another essay</button>
          </div>
        </div>
      )}

      <div className="pro-section-label">Your stories</div>
      <p className="pro-hint" style={{ marginTop: '-0.4rem', marginBottom: '0.75rem' }}>
        Save the moments you write about so you can reuse them across essays. We'll tell you if you send the same story to one provider twice.
      </p>
      <div className="ev-card-light pro-card">
        <div className="pro-field">
          <label className="pro-label" htmlFor="story-title"><BookOpen size={12} style={{ display: 'inline', marginRight: 4 }} />Story name</label>
          <input id="story-title" className="pro-input" maxLength={120} placeholder="Cooking for my family junior year" value={storyTitle} onChange={e => setStoryTitle(e.target.value)} />
        </div>
        <div className="pro-field">
          <label className="pro-label" htmlFor="story-summary">A few notes in your words (optional)</label>
          <textarea id="story-summary" className="pro-textarea" style={{ minHeight: 80 }} maxLength={1500} value={storySummary} onChange={e => setStorySummary(e.target.value)} />
        </div>
        <button className="ev-btn ev-btn-dark" onClick={addStory} disabled={savingStory || !storyTitle.trim()}>
          {savingStory ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Save story
        </button>
      </div>
      {stories.length > 0 && (
        <div className="pro-list">
          {stories.map(s => (
            <div key={s.id} className="pro-row">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{s.title}</div>
                {s.summary && <div className="pro-row-meta">{s.summary.slice(0, 140)}{s.summary.length > 140 ? '…' : ''}</div>}
              </div>
              <button className="ev-btn ev-btn-ghost-light" onClick={() => deleteStory(s)} aria-label={`Delete story ${s.title}`}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
