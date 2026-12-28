import { ReactNode, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Loader2, Lock } from 'lucide-react';
import { scoreColor } from '@/lib/proClient';
import { useProAccess } from '@/hooks/useProAccess';
import { previewSuffix } from '@/lib/preview';
import { ProTag } from '@/components/ProTag';
import { track } from '@/lib/analytics';
import '@/styles/elevaid.css';
import '@/styles/pro.css';

interface ProLayoutProps {
  backTo: string;
  backLabel: string;
  wide?: boolean;
  children: ReactNode;
}

/** Page chrome for every Pro page, plus the gate for students without Pro. */
export function ProLayout({ backTo, backLabel, wide, children }: ProLayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const pv = previewSuffix(location.search);
  const { isPro, loading, error, retry } = useProAccess();

  return (
    <div className="ev-reset ev-shell-dark pro-room">
      <nav className="ev-nav ev-nav-dark pro-nav">
        <button className="pro-back" onClick={() => navigate(`${backTo}${pv}`)}>
          <ArrowLeft size={15} /> {backLabel}
        </button>
        <span className="pro-wordmark">Elevaid <ProTag /></span>
      </nav>
      <main className={`pro-body${wide ? ' pro-body-wide' : ''}`}>
        {loading ? (
          <div className="pro-empty"><Loader2 className="animate-spin" size={22} /></div>
        ) : isPro ? (
          children
        ) : error ? (
          // A failed lookup is not "no Pro": don't show members the pilot gate.
          <div className="ev-card-light pro-card pro-empty">
            <h1 className="pro-title" style={{ fontSize: '1.25rem' }}>We couldn't check your Pro access.</h1>
            <p className="pro-sub" style={{ margin: '0 auto 1.25rem' }}>Check your connection and try again. Your work is saved.</p>
            <button className="ev-btn ev-btn-primary" onClick={() => void retry()}>Try again</button>
          </div>
        ) : (
          <ProGate />
        )}
      </main>
    </div>
  );
}

function ProGate() {
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    track('pro_gate_viewed');
  }, []);
  const location = useLocation();
  const pv = previewSuffix(location.search);
  return (
    <div className="ev-card-light pro-card pro-empty">
      <div className="pro-tile-icon" style={{ margin: '0 auto 1rem' }}><Lock size={18} /></div>
      <h1 className="pro-title" style={{ fontSize: '1.25rem' }}>Elevaid Pro is in pilot.</h1>
      <p className="pro-sub" style={{ margin: '0 auto 1rem' }}>
        Pro is the coaching layer on top of Elevaid: resume strengthening for each
        application, essay critique that coaches in your own words, and a story
        bank that remembers what you've told.
      </p>
      <p className="pro-sub" style={{ margin: '0 auto 1.25rem' }}>
        Right now Pro is free for our founding cohort of 25 AUC students while we
        prove it works. Our goal is school sponsorship so Pro stays free for
        students. No school sponsors it yet. Elevaid itself always stays free,
        including your matches, deadlines and tracking.
      </p>
      <Link to={`/dashboard${pv}`}><button className="ev-btn ev-btn-primary">Back to my matches</button></Link>
      <p className="pro-hint" style={{ marginTop: '1rem' }}>Founding invites go out to students with an Elevaid account.</p>
    </div>
  );
}

export function ScoreRing({ score, label = 'of 100' }: { score: number; label?: string }) {
  const color = scoreColor(score);
  return (
    <div className="pro-score-ring" style={{ borderColor: color }}>
      <span className="pro-score-num" style={{ color }}>{score}</span>
      <span className="pro-score-of">{label}</span>
    </div>
  );
}
