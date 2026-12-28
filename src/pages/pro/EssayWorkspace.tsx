import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2, Save, MessageSquareText, History, ShieldCheck, AlertTriangle, TrendingUp } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { ProLayout, ScoreRing } from '@/components/pro/ProLayout';
import { ApplicationFacts } from '@/components/pro/ApplicationFacts';
import { formatWhen, invokePro } from '@/lib/proClient';
import { track } from '@/lib/analytics';
import { countWords, findAnchorSpan, findStoryOveruse, wordLimitStatus, type StoryUse } from '@/lib/proCoaching';
import type { Essay, EssayCritique, EssayDraft, EssayDraftKind, EssayNote, Scholarship, StudentStory } from '@/types/database';

const CATEGORY_LABEL: Record<string, string> = {
  answers_prompt: 'Answers the prompt',
  specificity: 'Specific details',
  values_fit: 'Fits their values',
  structure: 'Structure',
};
const NOTE_LABEL: Record<string, string> = {
  vague: 'Vague',
  generic: 'Generic',
  missing_story: 'Show, don’t tell',
  off_prompt: 'Off prompt',
  strength: 'Keep this',
};
const LENGTH_LABEL: Record<string, string> = { over: 'Over the limit', short: 'Well under the limit', within: 'Within the limit', no_limit: 'No limit set' };

// Many-to-one embeds come back as objects; supabase-js types them as arrays.
type StoryLinkRow = { story_id: string; essay_id: string; essays: { scholarships: { provider: string } | null } | null };
type EssayWithScholarship = Essay & {
  scholarships: Pick<Scholarship, 'id' | 'name' | 'provider' | 'deadline' | 'application_url' | 'application_requirements' | 'link_status'> | null;
};

export default function EssayWorkspace() {
  return (
    <ProLayout backTo="/pro" backLabel="Back to Pro" wide>
      <EssayWorkspaceContent />
    </ProLayout>
  );
}

function EssayWorkspaceContent() {
  const { essayId } = useParams<{ essayId: string }>();
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [essay, setEssay] = useState<EssayWithScholarship | null>(null);
  const [drafts, setDrafts] = useState<EssayDraft[]>([]);
  const [critiques, setCritiques] = useState<EssayCritique[]>([]);
  const [stories, setStories] = useState<StudentStory[]>([]);
  const [storyUses, setStoryUses] = useState<StoryUse[]>([]);
  const [tab, setTab] = useState<'write' | 'critique'>('write');
  const [text, setText] = useState('');
  const [kind, setKind] = useState<EssayDraftKind>('draft');
  const [viewDraftId, setViewDraftId] = useState<string | null>(null);
  const [activeNote, setActiveNote] = useState<number | null>(null);
  const [busy, setBusy] = useState<'save' | 'critique' | null>(null);

  useEffect(() => {
    if (!user || !essayId) return;
    (async () => {
      const [eRes, dRes, cRes, sRes, lRes] = await Promise.all([
        supabase.from('essays').select('*, scholarships (id, name, provider, deadline, application_url, application_requirements, link_status)').eq('id', essayId).maybeSingle(),
        supabase.from('essay_drafts').select('*').eq('essay_id', essayId).order('version', { ascending: false }),
        supabase.from('essay_critiques').select('*').eq('essay_id', essayId).order('created_at', { ascending: false }),
        supabase.from('student_stories').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('essay_story_links').select('story_id, essay_id, essays (scholarships (provider))').eq('user_id', user.id),
      ]);
      const err = eRes.error || dRes.error || cRes.error || sRes.error || lRes.error;
      if (err) toast({ variant: 'destructive', title: 'Couldn’t load this essay', description: err.message });
      setEssay(eRes.data as EssayWithScholarship | null);
      const ds = (dRes.data ?? []) as EssayDraft[];
      setDrafts(ds);
      setCritiques((cRes.data ?? []) as EssayCritique[]);
      setStories((sRes.data ?? []) as StudentStory[]);
      setStoryUses(
        ((lRes.data ?? []) as unknown as StoryLinkRow[]).map(l => ({
          story_id: l.story_id,
          essay_id: l.essay_id,
          provider: l.essays?.scholarships?.provider ?? null,
        })),
      );
      if (ds[0]) {
        setText(ds[0].body);
        setKind(ds[0].kind);
        setViewDraftId(ds[0].id);
      }
      if ((cRes.data ?? []).length > 0) setTab('critique');
      setLoading(false);
    })();
  }, [user, essayId, toast]);

  const latestDraft = drafts[0] ?? null;
  const words = countWords(text);
  const lengthStatus = wordLimitStatus(words, essay?.word_limit);
  const unsaved = text.trim() !== (latestDraft?.body ?? '').trim() || (latestDraft && kind !== latestDraft.kind);

  const linkedStoryIds = useMemo(() => new Set(storyUses.filter(u => u.essay_id === essayId).map(u => u.story_id)), [storyUses, essayId]);
  const overuse = useMemo(() => findStoryOveruse(storyUses).filter(o => o.essay_ids.includes(essayId ?? '')), [storyUses, essayId]);

  const saveDraft = async (): Promise<EssayDraft | null> => {
    if (!user || !essayId) return null;
    if (!unsaved && latestDraft) return latestDraft;
    if (!text.trim()) {
      toast({ variant: 'destructive', title: 'Write something first' });
      return null;
    }
    const { data, error } = await supabase
      .from('essay_drafts')
      .insert({ essay_id: essayId, user_id: user.id, version: (latestDraft?.version ?? 0) + 1, kind, body: text, word_count: words })
      .select('*')
      .single();
    if (error) {
      toast({ variant: 'destructive', title: 'Couldn’t save', description: error.message });
      return null;
    }
    const draft = data as EssayDraft;
    track('essay_draft_saved', { version: draft.version, word_count: draft.word_count });
    setDrafts(prev => [draft, ...prev]);
    setViewDraftId(draft.id);
    return draft;
  };

  // Leaving with unsaved writing (Back, a swipe, another link) saves it as a
  // version; closing the tab can't save, so the browser asks first.
  const leaving = useRef({ unsaved: false, busy: false, save: saveDraft });
  leaving.current = { unsaved: !loading && !!unsaved && !!text.trim(), busy: !!busy, save: saveDraft };
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (leaving.current.unsaved) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      const { unsaved: pending, busy: saving, save } = leaving.current;
      if (pending && !saving) void save().then(d => { if (d) toast({ title: `Saved your changes as version ${d.version}` }); });
    };
  }, [toast]);

  const onSave = async () => {
    setBusy('save');
    const d = await saveDraft();
    setBusy(null);
    if (d) toast({ title: `Saved version ${d.version}` });
  };

  const onCritique = async () => {
    setBusy('critique');
    const d = await saveDraft();
    if (!d) { setBusy(null); return; }
    const { data, message } = await invokePro<{ critique: EssayCritique }>('essay-critique', { essay_id: essayId });
    setBusy(null);
    if (!data?.critique) {
      toast({ variant: 'destructive', title: 'Couldn’t critique this draft', description: message ?? undefined });
      return;
    }
    const prior = critiques[0] ?? null;
    if (d.version >= 2 && prior) {
      track('essay_critique_rerun', { overall_score: data.critique.overall_score, score_delta: data.critique.overall_score - prior.overall_score, version: d.version });
    } else {
      track('essay_critique_run', { overall_score: data.critique.overall_score, version: d.version });
    }
    setCritiques(prev => (prev.some(c => c.id === data.critique.id) ? prev : [data.critique, ...prev]));
    setViewDraftId(d.id);
    setActiveNote(null);
    setTab('critique');
  };

  const toggleStory = async (storyId: string) => {
    if (!user || !essayId) return;
    if (linkedStoryIds.has(storyId)) {
      const { error } = await supabase.from('essay_story_links').delete().eq('essay_id', essayId).eq('story_id', storyId);
      if (error) return toast({ variant: 'destructive', title: 'Couldn’t update', description: error.message });
      setStoryUses(prev => prev.filter(u => !(u.essay_id === essayId && u.story_id === storyId)));
    } else {
      const { error } = await supabase.from('essay_story_links').insert({ essay_id: essayId, story_id: storyId, user_id: user.id });
      if (error) return toast({ variant: 'destructive', title: 'Couldn’t update', description: error.message });
      const nextUses = [...storyUses, { story_id: storyId, essay_id: essayId, provider: essay?.scholarships?.provider ?? null }];
      track('story_linked', { overuse_warned: findStoryOveruse(nextUses).some(o => o.story_id === storyId) });
      setStoryUses(nextUses);
    }
  };

  if (loading) return <div className="pro-empty"><Loader2 className="animate-spin" size={22} /></div>;
  if (!essay) return <div className="ev-card-light pro-card pro-empty">Essay not found.</div>;

  const viewDraft = drafts.find(d => d.id === viewDraftId) ?? latestDraft;
  const viewCritique = viewDraft ? critiques.find(c => c.draft_id === viewDraft.id) ?? null : null;

  return (
    <>
      <h1 className="pro-title">{essay.title}</h1>
      <p className="pro-sub" style={{ marginBottom: '0.75rem' }}>
        {essay.scholarships ? `${essay.scholarships.name} · ${essay.scholarships.provider}` : 'Not linked to a scholarship'}
        {essay.word_limit ? ` · ${essay.word_limit} word limit` : ''}
      </p>
      {essay.scholarships && <ApplicationFacts scholarship={essay.scholarships} />}
      <div className="ev-card-light pro-card">
        <div className="pro-label" style={{ marginBottom: '0.35rem' }}>Prompt</div>
        <div className="pro-note-comment" style={{ whiteSpace: 'pre-wrap' }}>{essay.prompt}</div>
      </div>

      <div className="pro-actions pro-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'write'} className={`ev-btn ${tab === 'write' ? 'ev-btn-dark' : 'ev-btn-ghost-light'}`} onClick={() => setTab('write')}>Write</button>
        <button role="tab" aria-selected={tab === 'critique'} className={`ev-btn ${tab === 'critique' ? 'ev-btn-dark' : 'ev-btn-ghost-light'}`} onClick={() => setTab('critique')} disabled={critiques.length === 0}>
          Critique{critiques.length ? ` (${critiques.length})` : ''}
        </button>
      </div>

      {tab === 'write' ? (
        <div className="pro-workspace">
          <div>
            <div className="pro-actions" style={{ marginBottom: '0.6rem' }}>
              <label className="pro-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="radio" checked={kind === 'draft'} onChange={() => setKind('draft')} /> Draft
              </label>
              <label className="pro-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="radio" checked={kind === 'outline'} onChange={() => setKind('outline')} /> Outline (no draft yet)
              </label>
            </div>
            <textarea
              className="pro-textarea"
              style={{ minHeight: 420 }}
              value={text}
              onChange={e => setText(e.target.value)}
              maxLength={30000}
              aria-label="Your essay"
              placeholder={kind === 'outline' ? 'List the points and moments you want to cover' : 'Paste or write your draft'}
            />
            <div className="pro-actions" style={{ justifyContent: 'space-between', marginTop: '0.5rem' }}>
              <span className={`pro-hint${lengthStatus === 'over' ? ' warn' : ''}`}>
                {words} words{kind === 'draft' ? `${essay.word_limit ? ` of ${essay.word_limit}` : ''} · ${LENGTH_LABEL[lengthStatus]}` : ''}
              </span>
              <div className="pro-actions">
                <button className="ev-btn ev-btn-outline-light" onClick={onSave} disabled={!!busy || !unsaved}>
                  {busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save version
                </button>
                <button className="ev-btn ev-btn-primary" onClick={onCritique} disabled={!!busy || !text.trim()}>
                  {busy === 'critique' ? <Loader2 size={14} className="animate-spin" /> : <MessageSquareText size={14} />} Get critique
                </button>
              </div>
            </div>
            {busy === 'critique' && <p className="pro-hint" role="status">Reading your {kind}. This takes about 15 seconds.</p>}
          </div>

          <div>
            <div className="pro-callout">
              <ShieldCheck size={16} />
              <div>Pro never writes your essay. Notes point at your sentences and ask questions; every saved version stays in your history so you and your school can see the words are yours.</div>
            </div>

            <div className="pro-section-label" style={{ marginTop: 0 }}>Stories in this essay</div>
            {stories.length === 0 ? (
              <p className="pro-hint">Save stories on the Pro page to track where you use them.</p>
            ) : (
              <div className="pro-list">
                {stories.map(s => (
                  <label key={s.id} className="pro-row" style={{ cursor: 'pointer' }}>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 600 }}>{s.title}</span>
                      {s.summary && <span className="pro-row-meta" style={{ display: 'block', whiteSpace: 'pre-wrap' }}>{s.summary}</span>}
                    </span>
                    <input type="checkbox" checked={linkedStoryIds.has(s.id)} onChange={() => toggleStory(s.id)} />
                  </label>
                ))}
              </div>
            )}
            {overuse.map(o => (
              <div key={o.story_id} className="pro-callout" style={{ marginTop: '0.75rem' }}>
                <AlertTriangle size={16} />
                <div>
                  You're using “{stories.find(s => s.id === o.story_id)?.title}” in {o.essay_ids.length} essays for {o.provider}. Readers there
                  may see both, so consider a different story for one of them.
                </div>
              </div>
            ))}

            <DraftHistory drafts={drafts} critiques={critiques} activeId={viewDraft?.id ?? null} onPick={id => { setViewDraftId(id); setActiveNote(null); setTab('critique'); }} />
          </div>
        </div>
      ) : (
        <div className="pro-workspace">
          <div>
            {viewDraft && <Manuscript text={viewDraft.body} notes={viewCritique?.notes ?? []} active={activeNote} onPick={setActiveNote} />}
            {!viewCritique && <p className="pro-hint" style={{ marginTop: '0.5rem' }}>This version hasn't been critiqued.</p>}
          </div>
          <div>
            {viewCritique && <CritiquePanel critique={viewCritique} active={activeNote} onPick={setActiveNote} />}
            <DraftHistory drafts={drafts} critiques={critiques} activeId={viewDraft?.id ?? null} onPick={id => { setViewDraftId(id); setActiveNote(null); }} />
          </div>
        </div>
      )}
    </>
  );
}

function Manuscript({ text, notes, active, onPick }: { text: string; notes: EssayNote[]; active: number | null; onPick: (i: number) => void }) {
  const segments = useMemo(() => {
    const spans = notes
      .map((n, i) => ({ i, span: findAnchorSpan(text, n.anchor) }))
      .filter((x): x is { i: number; span: { start: number; end: number } } => x.span !== null)
      .sort((a, b) => a.span.start - b.span.start);
    const out: { text: string; note?: number }[] = [];
    let cursor = 0;
    for (const { i, span } of spans) {
      if (span.start < cursor) continue; // overlapping note: still listed on the right
      if (span.start > cursor) out.push({ text: text.slice(cursor, span.start) });
      out.push({ text: text.slice(span.start, span.end), note: i });
      cursor = span.end;
    }
    if (cursor < text.length) out.push({ text: text.slice(cursor) });
    return out;
  }, [text, notes]);

  return (
    <div className="ev-card-light pro-manuscript">
      {segments.map((s, k) =>
        s.note === undefined ? (
          <span key={k}>{s.text}</span>
        ) : (
          <mark
            key={k}
            className={`pro-mark${notes[s.note].kind === 'strength' ? ' strength' : ''}${active === s.note ? ' active' : ''}`}
            onClick={() => onPick(s.note!)}
          >
            {s.text}<span className="pro-mark-num">{s.note + 1}</span>
          </mark>
        ),
      )}
    </div>
  );
}

function CritiquePanel({ critique, active, onPick }: { critique: EssayCritique; active: number | null; onPick: (i: number) => void }) {
  const g = critique.guardrail;
  const cmp = critique.comparison;
  return (
    <>
      <div className="ev-card-light pro-card">
        <div className="pro-score">
          <ScoreRing score={critique.overall_score} />
          <div className="pro-score-text">{critique.summary}</div>
        </div>
        <div className="pro-bars">
          {Object.entries(CATEGORY_LABEL).map(([key, label]) => {
            const v = critique.scores[key] ?? 0;
            return (
              <div key={key} className="pro-bar-row">
                <span className="pro-bar-label">{label}</span>
                <div className="pro-bar-track"><div className="pro-bar-fill" style={{ width: `${v}%`, background: 'var(--ev-gold)' }} /></div>
                <span className="pro-bar-val">{v}</span>
              </div>
            );
          })}
        </div>
        {g.length_status && (
          <div className="pro-meta">
            <span className={`pro-pill ${g.length_status}`}>{LENGTH_LABEL[g.length_status]}</span>{' '}
            {g.word_count} words{g.word_limit ? ` of ${g.word_limit}` : ''}
          </div>
        )}
      </div>

      {cmp && (
        <div className="ev-card-light pro-card">
          <div className="pro-tile-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <TrendingUp size={16} /> Revision: {cmp.previous_overall} to {critique.overall_score}
          </div>
          {cmp.got_stronger.length > 0 && (
            <>
              <div className="pro-label" style={{ marginTop: '0.6rem' }}>Got stronger</div>
              <ul className="pro-note-comment" style={{ margin: '0.25rem 0 0', paddingLeft: '1.1rem' }}>{cmp.got_stronger.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </>
          )}
          {cmp.still_needs_work.length > 0 && (
            <>
              <div className="pro-label" style={{ marginTop: '0.6rem' }}>Still needs work</div>
              <ul className="pro-note-comment" style={{ margin: '0.25rem 0 0', paddingLeft: '1.1rem' }}>{cmp.still_needs_work.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </>
          )}
        </div>
      )}

      {critique.questions.length > 0 && (
        <div className="ev-card-light pro-card">
          <div className="pro-label" style={{ marginBottom: '0.35rem' }}>Questions to answer for yourself</div>
          <ul className="pro-note-comment" style={{ margin: 0, paddingLeft: '1.1rem' }}>{critique.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
        </div>
      )}

      <div className="pro-section-label">Margin notes</div>
      {critique.notes.map((n, i) => (
        <div key={i} className={`ev-card-light pro-note${active === i ? ' active' : ''}`} onClick={() => onPick(i)}>
          <div className="pro-note-top">
            <span className="pro-note-num">{i + 1}</span>
            <span className={`pro-pill ${n.kind}`}>{NOTE_LABEL[n.kind]}</span>
          </div>
          <div className="pro-note-comment">{n.comment}</div>
          {n.question && <div className="pro-note-q">{n.question}</div>}
        </div>
      ))}
      <div className="pro-meta">
        Overall score is a fixed formula over the four categories, capped if the essay is over or far under the limit.
        {g.redactions ? ` ${g.redactions} suggested sentence${g.redactions === 1 ? ' was' : 's were'} removed to keep the writing yours.` : ''}
      </div>
    </>
  );
}

function DraftHistory({ drafts, critiques, activeId, onPick }: { drafts: EssayDraft[]; critiques: EssayCritique[]; activeId: string | null; onPick: (id: string) => void }) {
  if (drafts.length === 0) return null;
  return (
    <>
      <div className="pro-section-label" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><History size={12} /> Your words, version by version</div>
      <div className="pro-history">
        {drafts.map(d => {
          const c = critiques.find(x => x.draft_id === d.id);
          return (
            <button key={d.id} className={`pro-history-item${d.id === activeId ? ' active' : ''}`} onClick={() => onPick(d.id)}>
              <span>v{d.version} {d.kind === 'outline' ? 'outline' : 'draft'} · {d.word_count} words · {formatWhen(d.created_at)}</span>
              <span>{c ? c.overall_score : ''}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
