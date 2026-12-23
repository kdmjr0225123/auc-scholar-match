import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import '@/styles/elevaid.css';
import { SCHOOL_THEME } from '@/lib/schoolTheme';
import { formatDate, formatDeadline } from '@/lib/dates';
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
  { n: '02', Icon: Zap, title: 'Matched instantly', body: 'Every active scholarship checked against your exact qualifications in real time.' },
  { n: '03', Icon: CheckCircle2, title: 'See why you qualify', body: 'Full eligibility breakdown on every match — GPA, school, major — explained before you apply.' },
  { n: '04', Icon: RefreshCw, title: 'Always current', body: 'New scholarships added regularly. Expired listings are removed automatically overnight, so you never chase a dead link.' },
];

interface PreviewScholarship {
  name: string;
  award_amount: number;
  min_gpa: number | null;
  deadline: string | null;
  link_checked_at: string | null;
}

export default function Landing() {
  const navigate = useNavigate();
  const [stats, setStats] = useState({ scholarships: 0, totalMatched: 0, students: 0 });
  const [preview, setPreview] = useState<PreviewScholarship[]>([]);
  useEffect(() => {
    const fetchData = async () => {
      const [{ data: schData }, { count: studentCount }, { data: previewData }] = await Promise.all([
        supabase.from('scholarships').select('award_amount').eq('is_active', true),
        supabase.from('student_profiles').select('id', { count: 'exact', head: true }),
        supabase
          .from('scholarships')
          .select('name, award_amount, deadline, link_checked_at, eligibility_rules(min_gpa)')
          .eq('is_active', true)
          .order('award_amount', { ascending: false })
          .limit(2),
      ]);
      if (schData) {
        const total = schData.reduce((s: number, r: any) => s + (r.award_amount || 0), 0);
        setStats(prev => ({
          ...prev,
          scholarships: schData.length,
          totalMatched: total,
          students: studentCount ?? prev.students,
        }));
      }
      if (previewData) {
        setPreview(
          previewData.map((s: any) => ({
            name: s.name,
            award_amount: s.award_amount,
            min_gpa: s.eligibility_rules?.[0]?.min_gpa ?? s.eligibility_rules?.min_gpa ?? null,
            deadline: s.deadline ?? null,
            link_checked_at: s.link_checked_at ?? null,
          }))
        );
      }
    };
    fetchData();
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
              <div className="ev-kicker">Morehouse <span>·</span> Spelman <span>·</span> Clark Atlanta <span>·</span> Morris Brown</div>
              <h1>
                The scholarships<br />that fit you<br /><em>were always there.</em>
              </h1>
              <p className="ev-hero-sub">
                Elevaid matches AUC students to scholarships they actually qualify for — and shows exactly why. Two minutes. No guessing.
              </p>
              <div className="ev-hero-cta-row">
                <button className="ev-btn ev-btn-primary ev-btn-lg" onClick={go}>
                  Find My Scholarships <ArrowRight size={15} />
                </button>
                <button className="ev-hero-signin" onClick={goSignIn}>Already have an account? Sign in</button>
              </div>
              <div className="ev-hero-proof">
                {stats.totalMatched > 0
                  ? `$${stats.totalMatched.toLocaleString()}+ matched across ${stats.scholarships} active scholarships · Free always for students`
                  : 'Free always for AUC students · matches in ~2 minutes'}
              </div>
            </div>

            <div className="ev-spines">
              {SCHOOLS.map(s => (
                <div key={s.school} className="ev-spine">
                  <span className="ev-spine-mark">{s.initials}</span>
                  <span className="ev-spine-rule" />
                  <span className="ev-spine-label">{s.short}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {preview.length > 0 && (
          <div className="ev-preview-wrap">
            <div className="ev-preview-label">How a match looks — real scholarships currently live</div>
            <div className="ev-preview-grid">
              {preview.map(s => (
                <div className="ev-card-dark ev-preview-card" key={s.name}>
                  <div className="ev-preview-name">{s.name}</div>
                  <div className="ev-preview-row">
                    <span className="ev-preview-amt">${s.award_amount.toLocaleString()}</span>
                    <span className="ev-badge ev-badge-success">Live</span>
                  </div>
                  <div className="ev-preview-reason">
                    <CheckCircle2 size={12} />
                    {s.min_gpa ? `GPA ≥ ${Number(s.min_gpa).toFixed(1)} required` : 'Open to all AUC schools and majors'}
                  </div>
                  {(s.deadline || s.link_checked_at) && (
                    <div className="ev-preview-trust">
                      {s.deadline ? `Due ${formatDeadline(s.deadline)}` : 'No deadline listed'}
                      {s.link_checked_at ? ` · Link checked ${formatDate(s.link_checked_at, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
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
              <div className="ev-stat-hero-n">${stats.totalMatched.toLocaleString()}+</div>
              <div className="ev-stat-hero-l">Currently matched and waiting to be claimed</div>
            </div>
            <div className="ev-stat-list">
              <div className="ev-stat-list-row"><span className="ev-stat-list-n">{stats.scholarships}</span><span className="ev-stat-list-l">Active scholarships</span></div>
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
              <p className="ev-sub ev-how-sub">Every major institution has people whose job is finding money for their clients. AUC students never had that. Until now.</p>
            </div>
            <div className="ev-steps">
              {STEPS.map(s => (
                <div className="ev-step" key={s.n}>
                  <div className="ev-step-n">{s.n}</div>
                  <div className="ev-step-body">
                    <div className="ev-step-t"><s.Icon size={16} strokeWidth={2.25} color="var(--ev-gold-600)" />{s.title}</div>
                    <div className="ev-step-b">{s.body}</div>
                  </div>
                  {(s.deadline || s.link_checked_at) && (
                    <div className="ev-preview-trust">
                      {s.deadline ? `Due ${formatDeadline(s.deadline)}` : 'No deadline listed'}
                      {s.link_checked_at ? ` · Link checked ${formatDate(s.link_checked_at, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="ev-cta-bottom">
          <h2>Your money is<br /><em>already out there.</em></h2>
          <p>Millions in scholarship money goes unclaimed every year. The students who find it aren't smarter — they just had access.</p>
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
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </div>
          <div className="ev-foot-copy">Built for AUC students · © 2026 Elevaid</div>
        </div>
      </div>
  );
}
