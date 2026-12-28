import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, GraduationCap } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { MAJORS } from '@/constants/majors';
import { SCHOOL_THEME } from '@/lib/schoolTheme';
import { PREVIEW_GPA, previewMatches, type PreviewScholarship } from '@/lib/invitePreview';
import type { School } from '@/types/database';
import { track } from '@/lib/analytics';
import '@/styles/elevaid.css';

interface OpenInvite {
  status: 'open';
  member_number: number;
  org: string;
  first_name: string;
  school: School;
  major: string | null;
  graduation_year: number | null;
  scholarships: PreviewScholarship[];
}
type InviteState = OpenInvite | { status: 'loading' | 'claimed' | 'expired' | 'not_found' | 'error' };

const YEARS = [2027, 2028, 2029, 2030];
const MESSAGES = {
  claimed: ['This invite has been used.', 'If it was you, sign in to see your matches.'],
  expired: ['This invite has expired.', 'Ask the person who gave it to you for a new one.'],
  not_found: ["We can't find that invite.", 'Check that you opened the full link.'],
  error: ["We couldn't load your invite.", 'Check your connection and refresh the page.'],
} as const;

// The generated types don't include these functions yet.
const rpc = (name: string, args: Record<string, unknown>) =>
  (supabase as any).rpc(name, args) as Promise<{ data: any; error: { message: string } | null }>;

export default function Invite() {
  const { code = '' } = useParams();
  const { user, loading: authLoading, isOwner } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<InviteState>({ status: 'loading' });
  const [form, setForm] = useState({ first: '', last: '', school: '' as School | '', major: '', year: '', gpa: '', email: '', password: '' });
  const [hasAccount, setHasAccount] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    rpc('get_founding_invite', { p_code: code }).then(({ data, error: e }) => {
      if (!live) return;
      if (e || !data) { setInvite({ status: 'error' }); return; }
      setInvite(data as InviteState);
      if (data.status === 'open') {
        setForm(f => ({ ...f, first: data.first_name, school: data.school, major: data.major ?? '', year: data.graduation_year ? String(data.graduation_year) : '' }));
      }
    });
    return () => { live = false; };
  }, [code]);

  const open = invite.status === 'open' ? (invite as OpenInvite) : null;
  const preview = useMemo(() => open && previewMatches(
    { school: form.school || null, major: form.major || null, graduation_year: form.year ? Number(form.year) : null },
    open.scholarships,
  ), [open, form.school, form.major, form.year]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  const claim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (!user && hasAccount) {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: form.email.trim(), password: form.password,
        });
        if (signInError) throw signInError;
      } else if (!user) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: form.email.trim(), password: form.password,
          options: { data: { first_name: form.first, last_name: form.last } },
        });
        if (signUpError) {
          if (/already/i.test(signUpError.message)) {
            setHasAccount(true);
            throw new Error('You already have an account with that email. Enter its password to claim your spot.');
          }
          throw signUpError;
        }
        if (!data.session) throw new Error('Confirm your email, then open this link again.');
      }
      const { error: claimError } = await rpc('claim_founding_invite', {
        p_code: code, p_first_name: form.first, p_last_name: form.last, p_school: form.school,
        p_major: form.major, p_graduation_year: Number(form.year), p_gpa: Number(form.gpa),
      });
      if (claimError) throw new Error(claimError.message);
      track('invite_claimed', { member_number: open?.member_number, school: form.school });
      window.dispatchEvent(new Event('elevaid:invite-claimed'));
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };

  return (
    <div className="ev-reset ev-shell-dark inv-page">
      <style>{`
        .inv-page { min-height: 100dvh; padding: 1.5rem 1.25rem 3rem; }
        .inv-wrap { width: 100%; max-width: 460px; margin: 0 auto; }
        .inv-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 2.5rem; }
        .inv-num { color: var(--ev-gold); font-size: 0.85rem; font-weight: 600; }
        .inv-page h1 { font-family: var(--ev-font-display); font-size: 1.9rem; line-height: 1.15; letter-spacing: -0.02em; color: #fff; margin-bottom: 0.6rem; }
        .inv-lead { color: var(--ev-text-muted); font-size: 0.95rem; line-height: 1.55; }
        .inv-total { border-block: 1px solid var(--ev-border); padding: 1.4rem 0; margin: 1.75rem 0; }
        .inv-total strong { display: block; font-family: var(--ev-font-display); font-size: 3rem; line-height: 1; letter-spacing: -0.03em; color: var(--ev-gold); margin-bottom: 0.6rem; }
        .inv-form { display: grid; gap: 0.9rem; }
        .inv-form h2 { font-family: var(--ev-font-display); font-size: 1.1rem; color: #fff; }
        .inv-form label { display: grid; gap: 0.35rem; font-size: 0.8rem; color: var(--ev-text-muted); min-width: 0; }
        .inv-form select option { color: #0A1628; background: #fff; }
        .inv-row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
        .inv-error { color: #FFB4B4; font-size: 0.85rem; line-height: 1.5; }
        .inv-note { color: var(--ev-text-muted); font-size: 0.78rem; line-height: 1.5; }
        .inv-form label.inv-check { display: flex; align-items: flex-start; gap: 0.5rem; cursor: pointer; }
        .inv-switch { background: none; border: 0; padding: 0; font: inherit; color: var(--ev-gold); text-decoration: underline; cursor: pointer; }
        .inv-page a.inv-link { color: var(--ev-gold); }
      `}</style>
      <main className="inv-wrap">
        <div className="inv-head">
          <Link className="ev-logo" to="/" style={{ color: '#fff' }}>
            <span className="ev-logo-mark"><GraduationCap size={15} strokeWidth={2.25} /></span>
            <span>Elevaid</span>
          </Link>
          {open && <span className="inv-num">Founding member {open.member_number} of 25</span>}
        </div>

        {(invite.status === 'loading' || authLoading) && <div className="ev-spinner" style={{ margin: '30vh auto 0' }} role="status" aria-label="Loading your invite" />}

        {!open && invite.status !== 'loading' && !authLoading && (
          <>
            <h1>{MESSAGES[invite.status as keyof typeof MESSAGES][0]}</h1>
            <p className="inv-lead">{MESSAGES[invite.status as keyof typeof MESSAGES][1]}</p>
            {invite.status !== 'claimed' && <p style={{ marginTop: '1.25rem' }}><Link className="inv-link" to="/">Go to Elevaid</Link></p>}
            {invite.status === 'claimed' && <p style={{ marginTop: '1.25rem' }}><Link className="inv-link" to="/auth?mode=signin">Sign in</Link></p>}
          </>
        )}

        {open && !authLoading && preview && (
          <>
            <h1>Welcome, {open.first_name}.</h1>
            <p className="inv-lead">{open.org} picked you to use Elevaid before the rest of campus.</p>

            <div className="inv-total" aria-live="polite">
              {preview.count > 0 ? (
                <>
                  <strong>{preview.total > 0 ? `$${preview.total.toLocaleString()}` : preview.count}</strong>
                  <p className="inv-lead">
                    {preview.total > 0 ? `in awards across ${preview.count} ` : ''}
                    {preview.count === 1 ? 'scholarship' : 'scholarships'} you can apply to with a {PREVIEW_GPA} GPA or higher. Add your real GPA to see the rest.
                  </p>
                </>
              ) : <p className="inv-lead">Add your details to see the scholarships you can apply to.</p>}
            </div>

            <form className="inv-form" onSubmit={claim}>
              <h2>Check your details</h2>
              <div className="inv-row">
                <label>First name<input className="ev-input" required maxLength={60} autoComplete="given-name" value={form.first} onChange={set('first')} /></label>
                <label>Last name<input className="ev-input" required maxLength={60} autoComplete="family-name" value={form.last} onChange={set('last')} /></label>
              </div>
              <label>School
                <select className="ev-input" required value={form.school} onChange={set('school')}>
                  {Object.values(SCHOOL_THEME).map(s => <option key={s.school} value={s.school}>{s.label}</option>)}
                </select>
              </label>
              <label>Major
                <select className="ev-input" required value={form.major} onChange={set('major')}>
                  <option value="">Choose your major</option>
                  {MAJORS.map(m => <option key={m}>{m}</option>)}
                </select>
              </label>
              <div className="inv-row">
                <label>Graduation year
                  <select className="ev-input" required value={form.year} onChange={set('year')}>
                    <option value="">Choose a year</option>
                    {YEARS.map(y => <option key={y}>{y}</option>)}
                  </select>
                </label>
                <label>GPA<input className="ev-input" required type="number" inputMode="decimal" min="0" max="4" step="0.01" placeholder="3.25" value={form.gpa} onChange={set('gpa')} /></label>
              </div>
              {user ? (
                <p className="inv-note">Signed in as {user.email}.</p>
              ) : (
                <>
                  <label>Email<input className="ev-input" required type="email" autoComplete="email" value={form.email} onChange={set('email')} /></label>
                  <label>{hasAccount ? 'Password' : 'Create a password'}<input className="ev-input" required type="password" minLength={hasAccount ? undefined : 8} autoComplete={hasAccount ? 'current-password' : 'new-password'} value={form.password} onChange={set('password')} /></label>
                  <p className="inv-note">
                    {hasAccount ? 'New to Elevaid? ' : 'Already have an Elevaid account? '}
                    <button type="button" className="inv-switch" onClick={() => { setHasAccount(v => !v); setError(''); }}>
                      {hasAccount ? 'Create an account' : 'Use it to claim your spot'}
                    </button>
                    {hasAccount && <> · <Link className="inv-link" to="/auth?mode=signin">Forgot password?</Link></>}
                  </p>
                  {!hasAccount && (
                    <label className="inv-check">
                      <input type="checkbox" required checked={ageConfirmed} onChange={e => setAgeConfirmed(e.target.checked)} />
                      <span>I confirm I am at least 13 years old.</span>
                    </label>
                  )}
                </>
              )}
              {error && <p className="inv-error" role="alert">{error}</p>}
              <button className="ev-btn ev-btn-primary ev-btn-block" style={{ padding: '0.95rem' }} disabled={busy || isOwner}>
                {isOwner ? 'Preview only: you are signed in as the owner' : busy ? (hasAccount ? 'Claiming your spot' : 'Setting up your account') : <>Claim my spot <ArrowRight size={15} /></>}
              </button>
              <p className="inv-note">We set this page up with your first name, school, major and class. Nothing you type here is saved until you claim your spot.</p>
              <p className="inv-note">One measurement note: because the Founding Circle is a pilot, your in-app activity (matches viewed, applications marked, Pro checks run) is linked to your account so we can tell whether Elevaid actually helps students apply and win. It never includes your name or email in analytics, never your GPA, resume or essay text, and schools only ever see anonymous totals. Details in the <Link className="inv-link" to="/privacy">Privacy Policy</Link>.</p>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
