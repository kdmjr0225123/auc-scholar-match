import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useToast } from '@/hooks/use-toast';
import '@/styles/elevaid.css';
import { GraduationCap, User, ClipboardList, Star, ArrowRight, AlertCircle, MailCheck } from 'lucide-react';
import LegalFooter from '@/components/LegalFooter';
import { track } from '@/lib/analytics';
import { EMAIL_CONSENT_QUESTION, emailConsentChoice } from '@/lib/emailConsent';

type Mode = 'signup' | 'signin';

const STEP_ICONS = [User, ClipboardList, Star];
const STEP_LABELS = ['Account', 'Profile', 'Matches'];

function ProgressDots() {
  return (
    <div className="auth-prog" aria-hidden="true">
      {STEP_ICONS.map((Icon, i) => (
        <div key={i} style={{ display: 'contents' }}>
          <div className="auth-prog-node">
            <div className={`auth-step-icon${i === 0 ? ' active' : ''}`}>
              <Icon size={16} strokeWidth={2.25} />
            </div>
            <div className={`auth-prog-label${i === 0 ? ' active' : ''}`}>{STEP_LABELS[i]}</div>
          </div>
          {i < STEP_ICONS.length - 1 && <div className="auth-prog-line" />}
        </div>
      ))}
    </div>
  );
}

export default function Auth() {
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState<Mode>(searchParams.get('mode') === 'signin' ? 'signin' : 'signup');
  const [loading, setLoading] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [emailOptIn, setEmailOptIn] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [forgot, setForgot] = useState<{ open: boolean; email: string; loading: boolean; sent: boolean; error: string | null }>(
    { open: false, email: '', loading: false, sent: false, error: null },
  );
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    const checkSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        const ownerEmail = import.meta.env.VITE_OWNER_EMAIL?.toLowerCase();
        if (ownerEmail && session.user.email?.toLowerCase() === ownerEmail) {
          const { data: role } = await supabase
            .from('user_roles')
            .select('role')
            .eq('user_id', session.user.id)
            .maybeSingle();
          if (role?.role === 'admin') {
            navigate('/console', { replace: true });
            return;
          }
        }
        const { data: profile } = await supabase
          .from('student_profiles')
          .select('id')
          .eq('user_id', session.user.id)
          .maybeSingle();
        navigate(profile ? '/dashboard' : '/profile-setup');
      }
    };
    checkSession();
  }, [navigate]);

  const switchMode = () => {
    setMode(m => m === 'signup' ? 'signin' : 'signup');
    setForgot(f => ({ ...f, open: false, sent: false, error: null }));
  };

  const openForgot = () =>
    setForgot({ open: true, email: form.email, loading: false, sent: false, error: null });

  const handleForgot = async () => {
    const email = forgot.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setForgot(f => ({ ...f, error: 'Enter the email you signed up with.' }));
      return;
    }
    setForgot(f => ({ ...f, loading: true, error: null }));
    track('password_reset_requested');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      // Same confirmation whether or not the account exists. Only surface
      // failures that say nothing about the account: rate limits and the
      // request never reaching Supabase.
      if (error && error.status === 429) {
        setForgot(f => ({ ...f, loading: false, error: 'Too many reset requests. Wait a minute and try again.' }));
        return;
      }
      if (error && !error.status) throw error;
      setForgot(f => ({ ...f, loading: false, sent: true }));
    } catch {
      setForgot(f => ({ ...f, loading: false, error: "We couldn't reach the server. Check your connection and try again." }));
    }
  };

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async () => {
    if (mode === 'signup' && !ageConfirmed) {
      toast({ variant: 'destructive', title: 'Age confirmation', description: 'Please confirm you are at least 13 years old.' });
      return;
    }
    if (!form.email || !form.password) {
      toast({ variant: 'destructive', title: 'Missing fields', description: 'Please fill in all fields.' });
      return;
    }
    setLoading(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: form.email,
          password: form.password,
          options: { data: { first_name: form.firstName, last_name: form.lastName, ...emailConsentChoice(emailOptIn) } }
        });
        if (error) throw error;
        if (data.user) {
          track('signup_completed');
          navigate('/profile-setup');
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: form.email,
          password: form.password,
        });
        if (error) throw error;
        track('login');
        const ownerEmail = import.meta.env.VITE_OWNER_EMAIL?.toLowerCase();
        if (ownerEmail && data.user.email?.toLowerCase() === ownerEmail) {
          const { data: role } = await supabase
            .from('user_roles')
            .select('role')
            .eq('user_id', data.user.id)
            .maybeSingle();
          if (role?.role === 'admin') {
            navigate('/console', { replace: true });
            return;
          }
        }
        const { data: profile } = await supabase
          .from('student_profiles')
          .select('id')
          .eq('user_id', data.user.id)
          .maybeSingle();
        navigate(profile ? '/dashboard' : '/profile-setup', { replace: true });
      }
    } catch (err: unknown) {
      toast({ variant: 'destructive', title: 'Error', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ev-reset ev-shell-dark auth-shell">
      <div className="auth-bg">
        <div className="ev-card-dark auth-card">
          <div className="auth-top">
            <a className="ev-logo ev-logo-white" href="/">
              <span className="ev-logo-mark"><GraduationCap size={15} strokeWidth={2.25} /></span>
              <span>Elevaid</span>
            </a>
            <button className="ev-btn ev-btn-ghost-dark auth-mode-btn" onClick={switchMode}>
              {mode === 'signup' ? 'Log in' : 'Sign up'}
            </button>
          </div>

          {mode === 'signup' && <ProgressDots />}

          {mode === 'signin' && forgot.open ? (
            <>
              <div className="auth-h">Reset your password.</div>
              <div className="auth-sub">Enter your account email and we'll send you a link to choose a new password.</div>
              <form onSubmit={e => { e.preventDefault(); void handleForgot(); }} noValidate>
                <div className="ev-field">
                  <label className="ev-label" htmlFor="forgot-email">Email address</label>
                  <input
                    id="forgot-email" className="ev-input" type="email" placeholder="you@example.com"
                    value={forgot.email} onChange={e => setForgot(f => ({ ...f, email: e.target.value, error: null }))}
                    autoComplete="email" disabled={forgot.loading} autoFocus
                  />
                </div>
                {forgot.sent && (
                  <div className="auth-note auth-note-ok" role="status">
                    <MailCheck size={15} />
                    <span>If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.</span>
                  </div>
                )}
                {forgot.error && (
                  <div className="auth-note auth-note-err" role="alert">
                    <AlertCircle size={15} />
                    <span>{forgot.error}</span>
                  </div>
                )}
                <button type="submit" className="ev-btn ev-btn-primary ev-btn-block auth-submit" disabled={forgot.loading} >
                  {forgot.loading ? 'Sending…' : forgot.sent ? 'Send again' : <>Send reset link <ArrowRight size={15} /></>}
                </button>
              </form>
              <div className="auth-switch">
                Remembered it?{' '}
                <button onClick={() => setForgot(f => ({ ...f, open: false, sent: false, error: null }))}>Back to sign in</button>
              </div>
            </>
          ) : (
          <>
          <div className="auth-h">{mode === 'signup' ? "Let's get started." : 'Welcome back.'}</div>
          <div className="auth-sub">{mode === 'signup' ? 'Create your account to unlock your matches. Free always for AUC students — matches in ~2 minutes.' : 'Sign in to see your scholarship matches.'}</div>

          <form onSubmit={e => { e.preventDefault(); handleSubmit(); }}>
            {mode === 'signup' && (
              <div className="auth-row">
                <div className="ev-field">
                  <label className="ev-label" htmlFor="firstName">First name</label>
                  <input id="firstName" className="ev-input" type="text" value={form.firstName} onChange={set('firstName')} autoComplete="given-name" />
                </div>
                <div className="ev-field">
                  <label className="ev-label" htmlFor="lastName">Last name</label>
                  <input id="lastName" className="ev-input" type="text" value={form.lastName} onChange={set('lastName')} autoComplete="family-name" />
                </div>
              </div>
            )}
            <div className="ev-field auth-field-gap">
              <label className="ev-label" htmlFor="email">Email address</label>
              <input id="email" className="ev-input" type="email" placeholder="you@example.com" value={form.email} onChange={set('email')} autoComplete="email" />
            </div>
            <div className="ev-field">
              <label className="ev-label" htmlFor="password">Password</label>
              <input id="password" className="ev-input" type="password" value={form.password} onChange={set('password')} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 8 : undefined} aria-describedby={mode === 'signup' ? 'password-hint' : undefined} />
            </div>
            {mode === 'signup' && (
              <div className="auth-hint" id="password-hint">At least 8 characters.</div>
            )}
            {mode === 'signin' && (
              <div className="auth-forgot-row">
                <button type="button" className="auth-link-btn" onClick={openForgot}>Forgot password?</button>
              </div>
            )}

            {mode === 'signup' && (
              <label htmlFor="age-confirm" className="auth-check">
                <input
                  id="age-confirm"
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={e => setAgeConfirmed(e.target.checked)}
                  required
                />
                <span>I confirm I am at least 13 years old.</span>
              </label>
            )}
            {mode === 'signup' && (
              <label htmlFor="email-opt-in" className="auth-check">
                <input
                  id="email-opt-in"
                  type="checkbox"
                  checked={emailOptIn}
                  onChange={e => setEmailOptIn(e.target.checked)}
                />
                <span>{EMAIL_CONSENT_QUESTION} Optional — change it anytime in your profile.</span>
              </label>
            )}
            <button type="submit" className="ev-btn ev-btn-primary ev-btn-block auth-submit" disabled={loading} >
              {loading ? 'Loading…' : mode === 'signup' ? <>Continue <ArrowRight size={15} /></> : <>Sign in <ArrowRight size={15} /></>}
            </button>
            {mode === 'signup' && (
              <div className="auth-legal">
                By creating an account you agree to the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.
              </div>
            )}
          </form>

          <div className="auth-switch">
            {mode === 'signup' ? 'Already have an account? ' : "Don't have an account? "}
            <button onClick={switchMode}>
              {mode === 'signup' ? 'Sign in' : 'Sign up'}
            </button>
          </div>
          </>
          )}
        </div>
      </div>
      <LegalFooter />
    </div>
  );
}
