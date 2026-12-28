import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Loader2, Target, TrendingUp, GraduationCap } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { ProLayout, ScoreRing } from '@/components/pro/ProLayout';
import { ApplicationFacts } from '@/components/pro/ApplicationFacts';
import { previewSuffix } from '@/lib/preview';
import { scoredCriteria } from '@/lib/proCoaching';
import { fitOf, formatWhen, invokePro } from '@/lib/proClient';
import { track } from '@/lib/analytics';
import type { Scholarship, ScholarshipResumeReview } from '@/types/database';

const KIND_LABEL: Record<string, string> = { gap: 'Gap', weak_line: 'Weak line', missing_evidence: 'Missing evidence' };
const EMPHASIS_LABEL: Record<string, string> = { stated: 'Required', implied: 'Mentioned', not_mentioned: 'Not mentioned' };
const CRITERION_LABEL: Record<string, string> = { field: 'Field of study', service: 'Community service', leadership: 'Leadership', gpa: 'Academic record', need: 'Financial need' };

export default function ResumeStrengthen() {
  return (
    <ProLayout backTo="/pro" backLabel="Back to Pro">
      <ResumeStrengthenContent />
    </ProLayout>
  );
}

function ResumeStrengthenContent() {
  const { scholarshipId } = useParams<{ scholarshipId: string }>();
  const pv = previewSuffix(useLocation().search);
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [scholarship, setScholarship] = useState<Scholarship | null>(null);
  const [hasProfilePdf, setHasProfilePdf] = useState(false);
  const [hasOtherFile, setHasOtherFile] = useState(false);
  const [reviews, setReviews] = useState<ScholarshipResumeReview[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [source, setSource] = useState<'profile_pdf' | 'pasted'>('profile_pdf');
  const [pasted, setPasted] = useState('');
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!user || !scholarshipId) return;
    (async () => {
      const [sRes, pRes, rRes] = await Promise.all([
        supabase.from('scholarships').select('*').eq('id', scholarshipId).maybeSingle(),
        supabase.from('student_profiles').select('resume_url').eq('user_id', user.id).maybeSingle(),
        supabase.from('scholarship_resume_reviews').select('*').eq('user_id', user.id).eq('scholarship_id', scholarshipId).order('created_at', { ascending: false }),
      ]);
      if (sRes.error || pRes.error || rRes.error) {
        toast({ variant: 'destructive', title: 'Couldn’t load this page', description: (sRes.error || pRes.error || rRes.error)!.message });
      }
      setScholarship(sRes.data as Scholarship | null);
      const pdf = !!pRes.data?.resume_url && String(pRes.data.resume_url).toLowerCase().endsWith('.pdf');
      setHasProfilePdf(pdf);
      setHasOtherFile(!!pRes.data?.resume_url && !pdf);
      setSource(pdf ? 'profile_pdf' : 'pasted');
      const list = (rRes.data ?? []) as ScholarshipResumeReview[];
      setReviews(list);
      setSelectedId(list[0]?.id ?? null);
      if (list[0]?.resume_source === 'pasted') {
        setSource('pasted');
        setPasted(list[0].resume_text);
      }
      setLoading(false);
    })();
  }, [user, scholarshipId, toast]);

  const latest = reviews[0] ?? null;
  const review = reviews.find(r => r.id === selectedId) ?? latest;

  const run = async () => {
    if (!scholarshipId) return;
    if (source === 'pasted' && pasted.trim().length < 40) {
      toast({ variant: 'destructive', title: 'Paste your full resume text first' });
      return;
    }
    setRunning(true);
    const { data, message } = await invokePro<{ review: ScholarshipResumeReview }>('resume-strengthen', {
      scholarship_id: scholarshipId,
      resume_text: source === 'pasted' ? pasted : undefined,
      previous_review_id: latest?.id,
    });
    setRunning(false);
    if (!data?.review) {
      toast({ variant: 'destructive', title: 'Couldn’t check your resume', description: message ?? undefined });
      return;
    }
    if (latest) {
      track('resume_strengthen_rerun', { fit_score: fitOf(data.review), score_delta: (fitOf(data.review) ?? 0) - (fitOf(latest) ?? 0) });
    } else {
      track('resume_strengthen_run', { fit_score: fitOf(data.review), flag_count: data.review.flags?.length ?? 0, scholarship_amount: scholarship?.award_amount ?? null });
    }
    setReviews(prev => [data.review, ...prev]);
    setSelectedId(data.review.id);
  };

  if (loading) return <div className="pro-empty"><Loader2 className="animate-spin" size={22} /></div>;
  if (!scholarship) return <div className="ev-card-light pro-card pro-empty">This scholarship isn't available anymore.</div>;

  return (
    <>
      <h1 className="pro-title">Strengthen your resume for {scholarship.name}</h1>
      <p className="pro-sub">
        We read what {scholarship.provider || 'this provider'} is looking for and check where your resume shows it.
        You make the edits; we check again and show what improved.
      </p>

      <ApplicationFacts scholarship={scholarship} />

      <div className="ev-card-light pro-card">
        <div className="pro-actions" role="radiogroup" aria-label="Resume source" style={{ marginBottom: '0.75rem' }}>
          <label className="pro-hint" style={{ display: 'flex', gap: 6, alignItems: 'center', opacity: hasProfilePdf ? 1 : 0.5 }}>
            <input type="radio" checked={source === 'profile_pdf'} disabled={!hasProfilePdf} onChange={() => setSource('profile_pdf')} />
            Use my profile resume (PDF)
          </label>
          <label className="pro-hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="radio" checked={source === 'pasted'} onChange={() => setSource('pasted')} />
            Paste resume text
          </label>
        </div>
        {source === 'pasted' && (
          <textarea
            className="pro-textarea"
            value={pasted}
            onChange={e => setPasted(e.target.value)}
            maxLength={12000}
            placeholder="Paste your resume here"
            aria-label="Resume text"
          />
        )}
        {!hasProfilePdf && (
          <p className="pro-hint" style={{ margin: '0.5rem 0 0' }}>
            {hasOtherFile ? 'The resume on your profile isn’t a PDF, so paste the text here or ' : 'Paste your resume text, or '}
            <Link className="pro-link" to={`/profile${pv}`}>upload a PDF on your profile</Link>.
          </p>
        )}
        {source === 'profile_pdf' && latest && (
          <p className="pro-hint" style={{ marginBottom: 0 }}>
            Edited it? <Link className="pro-link" to={`/profile${pv}`}>Upload the new PDF on your profile</Link>, then check again.
          </p>
        )}
        <div className="pro-actions" style={{ marginTop: '0.9rem' }}>
          <button className="ev-btn ev-btn-primary" onClick={run} disabled={running}>
            {running ? <Loader2 size={14} className="animate-spin" /> : <Target size={14} />}
            {latest ? 'Check my edited version' : 'Check my resume'}
          </button>
          {running && <span className="pro-hint">This takes about 15 seconds.</span>}
        </div>
      </div>

      {review && <ReviewView review={review} previous={reviews.find(r => r.id === review.previous_review_id) ?? null} />}

      {reviews.length > 1 && (
        <>
          <div className="pro-section-label">Past checks</div>
          <div className="pro-history">
            {reviews.map((r, i) => (
              <button key={r.id} className={`pro-history-item${r.id === review?.id ? ' active' : ''}`} onClick={() => setSelectedId(r.id)}>
                <span>Check {reviews.length - i} · {formatWhen(r.created_at)}</span>
                <span>{fitOf(r) === null ? 'No score' : `Fit ${fitOf(r)}`}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** Rule tags come through raw: "stem, social_science" reads "STEM, social science". */
const readable = (detail: string) => detail.replace(/_/g, ' ').replace(/\bstem\b/gi, 'STEM');

function ReviewView({ review, previous }: { review: ScholarshipResumeReview; previous: ScholarshipResumeReview | null }) {
  const fit = fitOf(review);
  const prevFit = previous && fitOf(previous);
  const scoredOn = scoredCriteria(review.criteria_map, review.gpa_advice.decision).map(c => c.label.toLowerCase());
  // A red "missing" on something the scholarship never asks about sends
  // students after the wrong fix, so those are named in one line instead.
  const asked = review.criteria_map.filter(c => c.emphasis !== 'not_mentioned');
  const notAsked = review.criteria_map.filter(c => c.emphasis === 'not_mentioned');
  const imp = review.improvement;
  return (
    <>
      <div className="ev-card-light pro-card">
        <div className="pro-score">
          {fit !== null && <ScoreRing score={fit} label="fit" />}
          <div className="pro-score-text">{review.summary}</div>
        </div>
        <div className="pro-meta">
          {fit === null
            ? 'No fit score: this listing doesn’t say what it wants to see on a resume. The notes below still apply.'
            : `Scored only on what this listing asks a resume to show: ${scoredOn.join(', ')}.`}
        </div>
      </div>

      {imp && (
        <div className="ev-card-light pro-card">
          <div className="pro-tile-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <TrendingUp size={16} /> Since your last check{fit !== null && prevFit !== null && prevFit !== fit ? `: fit ${prevFit} to ${fit}` : ''}
          </div>
          {imp.criteria.improved.length > 0 && (
            <p className="pro-note-comment" style={{ marginTop: '0.5rem' }}>
              Stronger now: {imp.criteria.improved.map(c => CRITERION_LABEL[c.key] ?? c.key).join(', ')}.
            </p>
          )}
          {imp.criteria.regressed.length > 0 && (
            <p className="pro-note-comment">Weaker now: {imp.criteria.regressed.map(c => CRITERION_LABEL[c.key] ?? c.key).join(', ')}.</p>
          )}
          {imp.resolved_flags.length > 0 && (
            <ul className="pro-note-comment" style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem' }}>
              {imp.resolved_flags.map((f, i) => <li key={i}>Fixed: {f}</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="pro-callout">
        <GraduationCap size={16} />
        <div>
          <b>{review.gpa_advice.decision === 'show' ? 'Show your GPA' : review.gpa_advice.decision === 'omit' ? 'Leave your GPA off' : 'GPA'}</b>
          {'. '}{review.gpa_advice.reason}
        </div>
      </div>

      <div className="pro-section-label">What this scholarship looks for</div>
      {asked.map(c => (
        <div key={c.key} className="ev-card-light pro-card">
          <div className="pro-note-top">
            <b style={{ fontSize: '0.88rem' }}>{c.label}</b>
            <span className="pro-pill">{EMPHASIS_LABEL[c.emphasis]}</span>
            {c.key === 'need'
              ? <span className="pro-pill">Goes on the application, not your resume</span>
              : <span className={`pro-pill ${c.coverage}`}>{c.coverage}</span>}
          </div>
          {c.detail && <div className="pro-hint">{readable(c.detail)}</div>}
          {c.note && <p className="pro-note-comment" style={{ marginTop: '0.4rem' }}>{c.note}</p>}
          {c.evidence.length > 0 && (
            <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem' }}>
              {c.evidence.map((e, i) => <li key={i} className="pro-note-q" style={{ fontStyle: 'normal' }}>{e}</li>)}
            </ul>
          )}
        </div>
      ))}
      {notAsked.length > 0 && (
        <p className="pro-hint" style={{ margin: 0 }}>
          The listing doesn't mention: {notAsked.map(c => c.label.toLowerCase()).join(', ')}.
        </p>
      )}

      {review.flags.length > 0 && <div className="pro-section-label">What to fix, most important first</div>}
      {review.flags.map((f, i) => (
        <div key={i} className="ev-card-light pro-card">
          <div className="pro-note-top">
            <span className={`pro-pill ${f.impact}`}>{f.impact} impact</span>
            <span className="pro-pill">{KIND_LABEL[f.kind]}</span>
            <span className="pro-hint">{CRITERION_LABEL[f.criterion]}</span>
          </div>
          {f.anchor && <div className="pro-note-q" style={{ marginBottom: '0.35rem' }}>On: “{f.anchor}”</div>}
          <p className="pro-note-comment" style={{ margin: 0 }}><b>{f.issue}</b></p>
          <p className="pro-note-comment" style={{ margin: '0.3rem 0 0' }}>Why it matters here: {f.why}</p>
          {f.how_to_fix && <p className="pro-note-q">{f.how_to_fix}</p>}
        </div>
      ))}

      <div className="pro-meta">
        Requirements count more than things the listing only mentions. We coach; we don't write your resume.
      </div>
    </>
  );
}
