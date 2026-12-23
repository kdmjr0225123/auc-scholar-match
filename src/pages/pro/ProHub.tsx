import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, PenLine, BookOpen, Plus, Trash2, Loader2, ChevronRight } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { checkEligibility } from '@/lib/eligibility';
import { countWords } from '@/lib/proCoaching';
import { ProLayout } from '@/components/pro/ProLayout';
import { previewSuffix } from '@/lib/preview';
import type { Essay, Scholarship, StudentProfile, StudentStory } from '@/types/database';

interface ScholarshipOption extends Scholarship {
  applied: boolean;
  matchScore: number;
}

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
  const [options, setOptions] = useState<ScholarshipOption[]>([]);
  const [essays, setEssays] = useState<(Essay & { scholarship_name: string | null })[]>([]);
  const [stories, setStories] = useState<StudentStory[]>([]);
  const [filter, setFilter] = useState('');

  const [newEssayFor, setNewEssayFor] = useState<string | null>(params.get('essayFor'));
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
        const [profileRes, scholarshipsRes, appsRes, essaysRes, storiesRes] = await Promise.all([
          supabase.from('student_profiles').select('*').eq('user_id', user.id).maybeSingle(),
          supabase.from('scholarships').select('*, eligibility_rules (*)').eq('is_active', true),
          supabase.from('student_applications').select('scholarship_id').eq('user_id', user.id),
          supabase.from('essays').select('*, scholarships (name)').eq('user_id', user.id).order('updated_at', { ascending: false }),
          supabase.from('student_stories').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        ]);
        for (const r of [profileRes, scholarshipsRes, appsRes, essaysRes, storiesRes]) if (r.error) throw r.error;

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

        setEssays((essaysRes.data ?? []).map((e: Essay & { scholarships: { name: string } | null }) => ({ ...e, scholarship_name: e.scholarships?.name ?? null })));
        setStories((storiesRes.data ?? []) as StudentStory[]);
      } catch (err) {
        toast({ variant: 'destructive', title: 'Couldn’t load Pro', description: (err as Error).message });
      } finally {
        setLoading(false);
      }
    })();
  }, [user, toast]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? options.filter(o => `${o.name} ${o.provider}`.toLowerCase().includes(q)) : options;
    return list.slice(0, 12);
  }, [options, filter]);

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

  const deleteStory = async (id: string) => {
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
      <h1 className="pro-title">Win the scholarships you matched</h1>
      <p className="pro-sub">
        Pick a scholarship to tune your resume to what that provider looks for, or start an essay and get critique
        that coaches you without writing for you.
      </p>

      <div className="pro-section-label">Your scholarships</div>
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
          <p className="pro-sub" style={{ margin: '0 auto' }}>No matches yet. Finish your profile to see scholarships here.</p>
        </div>
      ) : (
        <div className="pro-list">
          {visible.map(s => (
            <div key={s.id} className="pro-row">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{s.name}</div>
                <div className="pro-row-meta">
                  {s.provider}{s.award_amount ? ` · $${Number(s.award_amount).toLocaleString()}` : ''}{s.applied ? ' · Applied' : ''}
                </div>
              </div>
              <div className="pro-actions" style={{ flexShrink: 0 }}>
                <Link to={`/pro/resume/${s.id}${pv}`}>
                  <button className="ev-btn ev-btn-outline-light"><FileText size={14} /> Resume</button>
                </Link>
                <button className="ev-btn ev-btn-dark" onClick={() => startEssay(s.id)}><PenLine size={14} /> Essay</button>
              </div>
            </div>
          ))}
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
                  <div className="pro-row-meta">{e.scholarship_name ?? 'Not linked'} · updated {new Date(e.updated_at).toLocaleDateString()}</div>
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
              <div>
                <div style={{ fontWeight: 600 }}>{s.title}</div>
                {s.summary && <div className="pro-row-meta">{s.summary.slice(0, 140)}{s.summary.length > 140 ? '…' : ''}</div>}
              </div>
              <button className="ev-btn ev-btn-ghost-light" onClick={() => deleteStory(s.id)} aria-label={`Delete story ${s.title}`}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
