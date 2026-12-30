import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { Link, useLocation } from 'react-router-dom';
import '@/styles/elevaid.css';
import { ArrowLeft, Check, Star, User, Upload, FileText, X, Loader2 } from 'lucide-react';
import { MAJORS } from '@/constants/majors';
import { SCHOOL_THEME, getSchoolTheme } from '@/lib/schoolTheme';
import { track } from '@/lib/analytics';
import { previewSuffix } from '@/lib/preview';
import { formatGpa, parseGpa } from '@/lib/gpa';
import { GpaInput } from '@/components/GpaInput';
import { EMAIL_CONSENT_QUESTION, emailConsentChoice } from '@/lib/emailConsent';

const RESUME_MAX_BYTES = 8 * 1024 * 1024; // 8MB
const RESUME_ACCEPT_EXT = ['pdf', 'doc', 'docx'];

const SCHOOLS = Object.values(SCHOOL_THEME);

const YEARS = [
  { value: '2027', label: 'Class of 2027' },
  { value: '2028', label: 'Class of 2028' },
  { value: '2029', label: 'Class of 2029' },
  { value: '2030', label: 'Class of 2030' },
];

export default function Profile() {
  const { user } = useAuth();
  const pv = previewSuffix(useLocation().search);
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [majorSearch, setMajorSearch] = useState('');
  const [savedMajor, setSavedMajor] = useState('');
  const [form, setForm] = useState({
    first_name: '', last_name: '', school: '', major: '', graduation_year: '', gpa: '',
  });
  const [resumePath, setResumePath] = useState<string | null>(null);
  const [emailOptIn, setEmailOptIn] = useState(false);
  const [resumeBusy, setResumeBusy] = useState(false);
  const resumeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    const fetchProfile = async () => {
      const { data, error } = await supabase
        .from('student_profiles')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      if (data) {
        setForm({
          first_name: data.first_name || '',
          last_name: data.last_name || '',
          school: data.school || '',
          major: data.major || '',
          graduation_year: data.graduation_year?.toString() || '',
          gpa: data.gpa == null ? '' : formatGpa(data.gpa),
        });
        setSavedMajor(data.major || '');
        setResumePath(data.resume_url || null);
        setEmailOptIn(data.email_opt_out === false);
      }
      if (error) console.error('Error fetching profile:', error);
      setLoading(false);
    };
    fetchProfile();
  }, [user]);

  // Resume-on-file: stored at a stable path per user (`{user_id}/resume.<ext>`)
  // so re-uploading naturally replaces the old file via `upsert`, and the
  // student never has to re-attach a resume for each individual application.
  // This is also the groundwork for the upcoming resume-review tool, which
  // will read from this same stored file.
  const handleResumeSelect = async (file: File | undefined | null) => {
    if (!file || !user) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!RESUME_ACCEPT_EXT.includes(ext)) {
      toast({ variant: 'destructive', title: 'Unsupported file type', description: 'Please upload a PDF, DOC, or DOCX file.' });
      return;
    }
    if (file.size > RESUME_MAX_BYTES) {
      toast({ variant: 'destructive', title: 'File too large', description: 'Resumes must be under 8MB.' });
      return;
    }

    setResumeBusy(true);
    try {
      const newPath = `${user.id}/resume.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from('resumes')
        .upload(newPath, file, { upsert: true, contentType: file.type || undefined });
      if (uploadError) throw uploadError;

      // Best-effort cleanup if the previous resume had a different extension
      // (upsert only overwrites when the path matches exactly).
      if (resumePath && resumePath !== newPath) {
        await supabase.storage.from('resumes').remove([resumePath]);
      }

      const { error: updateError } = await supabase
        .from('student_profiles')
        .update({ resume_url: newPath })
        .eq('user_id', user.id);
      if (updateError) throw updateError;

      setResumePath(newPath);
      toast({ title: 'Resume saved', description: 'It’s now on file for every application.' });
    } catch (err: any) {
      console.error('Resume upload error:', err);
      toast({ variant: 'destructive', title: 'Error uploading resume', description: 'Please try again.' });
    } finally {
      setResumeBusy(false);
      if (resumeInputRef.current) resumeInputRef.current.value = '';
    }
  };

  const handleResumeView = async () => {
    if (!resumePath) return;
    const { data, error } = await supabase.storage.from('resumes').createSignedUrl(resumePath, 3600);
    if (error || !data?.signedUrl) {
      toast({ variant: 'destructive', title: 'Error opening resume', description: 'Please try again.' });
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const handleResumeRemove = async () => {
    if (!user || !resumePath) return;
    setResumeBusy(true);
    try {
      await supabase.storage.from('resumes').remove([resumePath]);
      const { error } = await supabase
        .from('student_profiles')
        .update({ resume_url: null })
        .eq('user_id', user.id);
      if (error) throw error;
      setResumePath(null);
      toast({ title: 'Resume removed' });
    } catch (err: any) {
      console.error('Resume remove error:', err);
      toast({ variant: 'destructive', title: 'Error removing resume', description: 'Please try again.' });
    } finally {
      setResumeBusy(false);
    }
  };

  const resumeExt = resumePath ? (resumePath.split('.').pop() || '').toUpperCase() : null;

  const handleSave = async () => {
    if (!user) return;
    const gpa = parseGpa(form.gpa);
    if (gpa === null) {
      toast({ variant: 'destructive', title: 'Check your GPA', description: 'Enter a GPA from 0 to 4.0, like 3.25.' });
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase
        .from('student_profiles')
        .update({
          first_name: form.first_name,
          last_name: form.last_name,
          school: form.school as 'morehouse' | 'spelman' | 'clark_atlanta' | 'morris_brown',
          major: form.major,
          graduation_year: parseInt(form.graduation_year),
          gpa,
          email_opt_out: !emailOptIn,
        })
        .eq('user_id', user.id);
      if (error) throw error;
      // Record the consent choice + timestamp on the auth user too.
      await supabase.auth.updateUser({ data: emailConsentChoice(emailOptIn) });
      track('profile_updated', { school: form.school });
      toast({ title: 'Profile updated', description: 'Your matches have been refreshed.' });
      window.location.href = `/dashboard${pv}`;
    } catch (err: any) {
      console.error('Save error:', err);
      toast({ variant: 'destructive', title: 'Error saving profile', description: 'Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  // The saved major goes first so it is visible without scrolling the list.
  const filteredMajors = MAJORS
    .filter(m => m.toLowerCase().includes(majorSearch.toLowerCase()))
    .sort((a, b) => Number(b === savedMajor) - Number(a === savedMajor));

  // Derived straight from this student's own selected school — never cached,
  // never shared across sessions. Falls back to the neutral gold/navy theme
  // until a school is actually chosen.
  const theme = getSchoolTheme(form.school as any);

  if (loading) {
    return (
      <div className="ev-reset ev-shell-dark" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="ev-spinner" style={{ borderTopColor: 'var(--ev-gold)' }} />
      </div>
    );
  }

  return (
    <>
      <style>{`
        .pr-bg { padding-bottom: 3rem; }
        .pr-header { padding: calc(env(safe-area-inset-top, 0px) + 1rem) 1.5rem 1rem; display: flex; align-items: center; gap: 1rem; border-bottom: 2px solid var(--ev-border); transition: border-color 0.25s ease; }
        .pr-school-tag { font-size: 0.68rem; font-weight: 700; padding: 0.2rem 0.6rem; border-radius: var(--ev-radius-full); letter-spacing: 0; }
        @media (max-width: 359px) { .pr-school-tag { display: none; } .pr-header { padding-left: 1rem; padding-right: 1rem; } }
        .pr-back { background: none; border: none; color: var(--ev-text-muted); cursor: pointer; font-size: 0.82rem; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0; min-height: 44px; }
        .pr-back:hover { color: #fff; }
        .pr-title { display: inline-flex; align-items: center; gap: 0.6rem; white-space: nowrap; font-family: var(--ev-font-display); font-size: 1.05rem; font-weight: 700; color: #fff; letter-spacing: -0.02em; }
        .pr-body { padding: 1.5rem; display: flex; flex-direction: column; gap: 1.5rem; max-width: 560px; margin: 0 auto; }
        .pr-section { display: flex; flex-direction: column; gap: 0.5rem; }
        .pr-row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
        .pr-school-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem; }
        .pr-school-btn { border: 1px solid var(--ev-border); border-radius: var(--ev-radius-lg); padding: 1rem 0.75rem; cursor: pointer; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 0.5rem; transition: all 0.15s; background: var(--ev-surface); }
        .pr-school-btn.selected { border-color: var(--ev-gold-border); background: var(--ev-gold-soft); }
        .pr-school-name { font-size: 0.78rem; font-weight: 700; color: #fff; font-family: var(--ev-font-display); }
        .pr-major-list { display: flex; flex-direction: column; gap: 0.4rem; max-height: 260px; overflow-y: auto; scrollbar-width: none; margin-top: 0.5rem; }
        .pr-major-list::-webkit-scrollbar { display: none; }
        .pr-major-btn { border: 1px solid var(--ev-border); border-radius: var(--ev-radius-md); padding: 0.75rem 1rem; cursor: pointer; text-align: left; font-size: 0.88rem; font-weight: 500; color: var(--ev-text-muted); background: var(--ev-surface); transition: all 0.15s; }
        .pr-major-btn.selected { background: var(--ev-gold-soft); border-color: var(--ev-gold-border); color: #fff; }
        .pr-year-list { display: flex; flex-direction: column; gap: 0.5rem; }
        .pr-year-btn { border: 1px solid var(--ev-border); border-radius: var(--ev-radius-md); padding: 0.9rem 1.1rem; cursor: pointer; display: flex; align-items: center; justify-content: space-between; transition: all 0.15s; background: var(--ev-surface); }
        .pr-year-btn.selected { background: var(--ev-gold-soft); border-color: var(--ev-gold-border); }
        .pr-year-label { font-size: 0.88rem; font-weight: 600; color: #fff; }
        .pr-year-check { width: 18px; height: 18px; border-radius: 50%; background: var(--ev-surface-2); border: 1.5px solid var(--ev-border); display: flex; align-items: center; justify-content: center; }
        .pr-year-btn.selected .pr-year-check { background: var(--ev-gold); border-color: var(--ev-gold); }

        .pr-resume-hint { font-size: 0.78rem; color: var(--ev-text-faint); line-height: 1.5; }
        .pr-resume-drop {
          border: 1.5px dashed var(--ev-border-strong); border-radius: var(--ev-radius-lg);
          padding: 1.5rem 1rem; text-align: center; cursor: pointer; background: var(--ev-surface);
          display: flex; flex-direction: column; align-items: center; gap: 0.5rem; transition: all 0.15s;
        }
        .pr-resume-drop:hover { border-color: var(--ev-gold-border); background: var(--ev-gold-soft); }
        .pr-resume-drop-label { font-size: 0.85rem; font-weight: 600; color: #fff; }
        .pr-resume-drop-sub { font-size: 0.72rem; color: var(--ev-text-faint); }
        .pr-resume-file {
          display: flex; align-items: center; gap: 0.75rem; border: 1px solid var(--ev-border);
          background: var(--ev-surface); border-radius: var(--ev-radius-lg); padding: 0.9rem 1rem;
        }
        .pr-resume-icon {
          width: 38px; height: 38px; border-radius: var(--ev-radius-md); background: var(--ev-gold-soft);
          color: var(--ev-gold); display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .pr-resume-name { font-size: 0.85rem; font-weight: 700; color: #fff; }
        .pr-resume-status { font-size: 0.72rem; color: #4CC38A; }
        .pr-resume-actions { display: flex; gap: 0.5rem; margin-left: auto; flex-shrink: 0; }
        .pr-resume-action {
          background: none; border: 1px solid var(--ev-border); border-radius: var(--ev-radius-sm);
          padding: 0.4rem 0.6rem; cursor: pointer; color: var(--ev-text-muted); display: inline-flex;
          align-items: center; gap: 0.3rem; font-size: 0.72rem; font-weight: 600; transition: all 0.15s;
        }
        .pr-resume-action:hover { color: #fff; border-color: var(--ev-border-strong); }
        .pr-resume-action.danger:hover { color: var(--ev-danger); border-color: var(--ev-danger); }

        .pr-tabbar { display: none; }
        @media (max-width: 680px) {
          .pr-bg { padding-bottom: calc(5.5rem + env(safe-area-inset-bottom, 0px)); }
          .pr-tabbar {
            display: flex;
            position: fixed; left: 0; right: 0; bottom: 0; z-index: 60;
            background: var(--ev-surface);
            border-top: 1px solid var(--ev-border);
            padding: 0.5rem 1rem calc(0.5rem + env(safe-area-inset-bottom, 0px));
            justify-content: space-around;
          }
          .pr-tab {
            display: flex; flex-direction: column; align-items: center; gap: 0.2rem;
            font-size: 0.65rem; font-weight: 600; color: var(--ev-text-faint);
            padding: 0.3rem 1.1rem; border-radius: var(--ev-radius-md);
            text-decoration: none; background: none; border: none; cursor: pointer;
          }
          .pr-tab.active { color: #fff; }
        }
      `}</style>

      <div className="ev-reset ev-shell-dark pr-bg">
        <div
          className="pr-header"
          style={{
            borderBottomColor: theme ? theme.light : 'var(--ev-border)',
          }}
        >
          <button className="pr-back" onClick={() => { window.location.href = `/dashboard${pv}`; }}>
            <ArrowLeft size={15} /> Back
          </button>
          <div className="pr-title">
            Edit profile
            {theme && (
              <span className="pr-school-tag" style={{ background: 'rgba(255,255,255,0.14)', color: '#fff', border: '1px solid rgba(255,255,255,0.22)' }}>
                {theme.short}
              </span>
            )}
          </div>
          <button className="ev-btn ev-btn-primary" style={{ marginLeft: 'auto', padding: '0.55rem 1.1rem', minHeight: 44 }} onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>

        <div className="pr-body">
          <div className="pr-section">
            <div className="ev-label">Name</div>
            <div className="pr-row">
              <div className="ev-field">
                <label className="sr-only" htmlFor="p-first">First name</label>
                <input id="p-first" className="ev-input" type="text" placeholder="First name" value={form.first_name} onChange={e => setForm(f => ({ ...f, first_name: e.target.value }))} />
              </div>
              <div className="ev-field">
                <label className="sr-only" htmlFor="p-last">Last name</label>
                <input id="p-last" className="ev-input" type="text" placeholder="Last name" value={form.last_name} onChange={e => setForm(f => ({ ...f, last_name: e.target.value }))} />
              </div>
            </div>
          </div>

          <hr className="ev-divider-dark" />

          <div className="pr-section">
            <div className="ev-label">School</div>
            <div className="pr-school-grid">
              {SCHOOLS.map(s => (
                <button key={s.school} className={`pr-school-btn${form.school === s.school ? ' selected' : ''}`} onClick={() => setForm(f => ({ ...f, school: s.school }))}>
                  <div style={{ width: 46, height: 46, borderRadius: '50%', background: s.hex, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: s.initials.length > 2 ? '0.65rem' : '0.85rem', fontWeight: 700, color: s.onFill, fontFamily: 'var(--ev-font-display)', border: form.school === s.school ? '2px solid var(--ev-gold)' : '2px solid rgba(255,255,255,0.1)', flexShrink: 0 }}>{s.initials}</div>
                  <div className="pr-school-name">{s.short}</div>
                </button>
              ))}
            </div>
          </div>

          <hr className="ev-divider-dark" />

          <div className="pr-section">
            <div className="ev-label">Major</div>
            <label className="sr-only" htmlFor="p-major-search">Search majors</label>
            <input id="p-major-search" className="ev-input" type="text" placeholder="Search majors…" value={majorSearch} onChange={e => setMajorSearch(e.target.value)} />
            <div className="pr-major-list">
              {filteredMajors.map(m => (
                <button key={m} className={`pr-major-btn${form.major === m ? ' selected' : ''}`} onClick={() => setForm(f => ({ ...f, major: m }))}>{m}</button>
              ))}
            </div>
          </div>

          <hr className="ev-divider-dark" />

          <div className="pr-section">
            <div className="ev-label">Graduation Year</div>
            <div className="pr-year-list">
              {YEARS.map(y => (
                <button key={y.value} className={`pr-year-btn${form.graduation_year === y.value ? ' selected' : ''}`} onClick={() => setForm(f => ({ ...f, graduation_year: y.value }))}>
                  <span className="pr-year-label">{y.label}</span>
                  <div className="pr-year-check">
                    {form.graduation_year === y.value && <Check size={11} color="var(--ev-navy-deep)" strokeWidth={3} />}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <hr className="ev-divider-dark" />

          <div className="pr-section">
            <div className="ev-label">GPA</div>
            <GpaInput id="p-gpa" value={form.gpa} onChange={gpa => setForm(f => ({ ...f, gpa }))} />
          </div>

          <hr className="ev-divider-dark" />

          <div className="pr-section">
            <div className="ev-label">Email</div>
            <label htmlFor="p-email-opt-in" className="auth-check" style={{ marginTop: 0 }}>
              <input
                id="p-email-opt-in"
                type="checkbox"
                checked={emailOptIn}
                onChange={e => setEmailOptIn(e.target.checked)}
              />
              <span>{EMAIL_CONSENT_QUESTION}</span>
            </label>
            <div className="pr-resume-hint">
              Off unless you turn it on. Save to apply your choice.
            </div>
          </div>

          <hr className="ev-divider-dark" />

          <div className="pr-section">
            <div className="ev-label">Resume</div>
            <div className="pr-resume-hint">
              Keep one resume on file so you don't have to attach it every time you apply. Resume review reads this file too, if it's a PDF.
            </div>
            <input
              ref={resumeInputRef}
              id="p-resume"
              type="file"
              accept=".pdf,.doc,.docx"
              className="sr-only"
              onChange={e => handleResumeSelect(e.target.files?.[0])}
            />
            {resumePath ? (
              <div className="pr-resume-file">
                <div className="pr-resume-icon"><FileText size={18} /></div>
                <div>
                  <div className="pr-resume-name">Resume{resumeExt ? `.${resumeExt.toLowerCase()}` : ''}</div>
                  <div className="pr-resume-status">On file</div>
                </div>
                <div className="pr-resume-actions">
                  <button type="button" className="pr-resume-action" onClick={handleResumeView} disabled={resumeBusy}>View</button>
                  <button type="button" className="pr-resume-action" onClick={() => resumeInputRef.current?.click()} disabled={resumeBusy}>
                    {resumeBusy ? <Loader2 size={12} className="animate-spin" /> : 'Replace'}
                  </button>
                  <button type="button" className="pr-resume-action danger" onClick={handleResumeRemove} disabled={resumeBusy}>
                    <X size={12} />
                  </button>
                </div>
              </div>
            ) : (
              <label htmlFor="p-resume" className="pr-resume-drop">
                {resumeBusy ? <Loader2 size={20} className="animate-spin" style={{ color: 'var(--ev-gold)' }} /> : <Upload size={20} style={{ color: 'var(--ev-gold)' }} />}
                <div className="pr-resume-drop-label">{resumeBusy ? 'Uploading…' : 'Upload your resume'}</div>
                <div className="pr-resume-drop-sub">PDF works with resume review. DOC and DOCX also save. Up to 8MB.</div>
              </label>
            )}
          </div>
        </div>

        <nav className="pr-tabbar" aria-label="Primary">
          <Link className="pr-tab" to={`/dashboard${pv}`}>
            <Star size={19} strokeWidth={2.25} />
            Matches
          </Link>
          <Link className="pr-tab active" to={`/profile${pv}`} >
            <User size={19} strokeWidth={2.25} />
            Profile
          </Link>
        </nav>
      </div>
    </>
  );
}
