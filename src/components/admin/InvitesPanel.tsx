import { useCallback, useEffect, useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { MAJORS } from '@/constants/majors';
import { SCHOOL_THEME } from '@/lib/schoolTheme';

interface InviteRow {
  id: string; code: string; member_number: number; org: string; first_name: string; school: string;
  major: string | null; graduation_year: number | null; expires_at: string; opened_at: string | null; claimed_at: string | null;
}

const SEATS = 25;
const BLANK = { org: '', first_name: '', school: 'morehouse', major: '', graduation_year: '' };
// The generated types don't include this table yet.
const invitesTable = () => (supabase as any).from('founding_invites');

function statusOf(row: InviteRow): [string, string] {
  if (row.claimed_at) return ['Joined', 'good'];
  if (new Date(row.expires_at) <= new Date()) return ['Expired', 'bad'];
  return row.opened_at ? ['Opened', 'warn'] : ['Not opened', ''];
}

export default function InvitesPanel() {
  const { toast } = useToast();
  const [rows, setRows] = useState<InviteRow[]>([]);
  const [draft, setDraft] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await invitesTable().select('*').order('member_number');
    setLoadError(error?.message ?? '');
    if (!error) setRows(data ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const taken = new Set(rows.map(r => r.member_number));
  const nextNumber = Array.from({ length: SEATS }, (_, i) => i + 1).find(n => !taken.has(n));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextNumber) return;
    setBusy(true);
    const { error } = await invitesTable().insert({
      member_number: nextNumber, org: draft.org.trim(), first_name: draft.first_name.trim(), school: draft.school,
      major: draft.major || null, graduation_year: draft.graduation_year ? Number(draft.graduation_year) : null,
    });
    setBusy(false);
    if (error) { toast({ variant: 'destructive', title: 'Could not create invite', description: error.message }); return; }
    setDraft(d => ({ ...BLANK, org: d.org, school: d.school }));
    await load();
  };

  const copy = async (row: InviteRow) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/invite/${row.code}`);
      toast({ title: `Copied ${row.first_name}'s link` });
    } catch {
      toast({ variant: 'destructive', title: 'Could not copy the link' });
    }
  };

  const remove = async (row: InviteRow) => {
    if (!window.confirm(`Delete ${row.first_name}'s invite? Their link will stop working.`)) return;
    const { error } = await invitesTable().delete().eq('id', row.id);
    if (error) toast({ variant: 'destructive', title: 'Could not delete invite', description: error.message });
    else await load();
  };

  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft(d => ({ ...d, [k]: e.target.value }));

  return <>
    <h2 className="console-title">Founding Circle invites</h2>
    <p className="console-subtitle">{rows.filter(r => r.claimed_at).length} joined, {rows.length} of {SEATS} seats set up. Each link works once and lasts 45 days.</p>
    {loadError && <div className="console-alert" style={{ marginTop: 14 }}>Could not load invites: {loadError}</div>}

    <form className="console-panel" style={{ margin: '18px 0 14px' }} onSubmit={create}>
      <div className="console-panel-head"><h2>Set up an invite</h2>{nextNumber && <span className="console-muted">Member {nextNumber}</span>}</div>
      <div className="console-panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        <input className="console-field" required maxLength={80} aria-label="Organization" placeholder="Organization" value={draft.org} onChange={set('org')} />
        <input className="console-field" required maxLength={60} aria-label="First name" placeholder="First name" value={draft.first_name} onChange={set('first_name')} />
        <select className="console-field" aria-label="School" value={draft.school} onChange={set('school')}>{Object.values(SCHOOL_THEME).map(s => <option key={s.school} value={s.school}>{s.short}</option>)}</select>
        <select className="console-field" aria-label="Major" value={draft.major} onChange={set('major')}><option value="">Major (optional)</option>{MAJORS.map(m => <option key={m}>{m}</option>)}</select>
        <select className="console-field" aria-label="Graduation year" value={draft.graduation_year} onChange={set('graduation_year')}><option value="">Class (optional)</option>{[2027, 2028, 2029, 2030].map(y => <option key={y}>{y}</option>)}</select>
        <button className="console-button gold" disabled={busy || !nextNumber}><Plus size={14} />{nextNumber ? 'Create invite' : 'All 25 seats used'}</button>
      </div>
    </form>

    <section className="console-panel"><div className="console-table-wrap"><table className="console-table">
      <thead><tr><th>No.</th><th>Name</th><th>Organization</th><th>School</th><th>Major</th><th>Class</th><th>Status</th><th>Link</th></tr></thead>
      <tbody>{rows.map(row => {
        const [label, tone] = statusOf(row);
        return <tr key={row.id}>
          <td>{row.member_number}</td><td>{row.first_name}</td><td>{row.org}</td><td>{row.school.replace(/_/g, ' ')}</td><td>{row.major ?? '—'}</td><td>{row.graduation_year ?? '—'}</td>
          <td><span className={`console-status ${tone}`}>{label}</span></td>
          <td>{!row.claimed_at && <div className="console-tools"><button className="console-button" onClick={() => void copy(row)}><Copy size={13} />Copy link</button><button className="console-button danger" aria-label={`Delete ${row.first_name}'s invite`} onClick={() => void remove(row)}><Trash2 size={13} /></button></div>}</td>
        </tr>;
      })}</tbody></table>{!rows.length && !loadError && <div className="console-empty">No invites yet.</div>}</div></section>
  </>;
}
