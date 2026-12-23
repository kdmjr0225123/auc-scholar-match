import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { checkEligibility } from '@/lib/eligibility';
import {
  aggregatePilotNumbers, pilotNumbersCsv,
  type CohortTotals, type PilotNumbers,
} from '@/lib/pilotNumbers';

// Pilot numbers: anonymous totals for the school pitch, Pro vs free and by
// school. Reads go through admin RLS (has_role + has_admin_session policies
// on student_profiles / student_applications / pro_entitlements /
// application_outcomes) — the same direct-query pattern the console already
// uses for profiles and applications. admin-metrics only returns signup
// counts and would need a redeploy to extend, so it isn't used here.
//
// Matches are recomputed from current profiles + active scholarships with
// the shared eligibility engine: historical matches-shown aren't stored
// (PostHog events are anonymous), so this is "matches today", labeled as
// such. Won dollars are reported won, always shown with the response count.

// application_outcomes / pro_entitlements aren't in the generated types yet.
const table = (name: string) => (supabase as any).from(name);

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

function CohortRow({ label, totals }: { label: string; totals: CohortTotals }) {
  const submitRate = totals.students ? Math.round((totals.studentsApplied / totals.students) * 100) : 0;
  return (
    <tr>
      <td><strong>{label}</strong></td>
      <td>{totals.students}</td>
      <td>{totals.matches} <span className="console-muted">({totals.studentsWithMatch} students)</span></td>
      <td>{totals.markedApplied} <span className="console-muted">({totals.studentsApplied} students, {submitRate}%)</span></td>
      <td>{money(totals.dollarsApplied)}</td>
      <td>{totals.outcomesReported}</td>
      <td>{totals.won}</td>
      <td>{money(totals.dollarsWon)}</td>
    </tr>
  );
}

export default function PilotPanel() {
  const [numbers, setNumbers] = useState<PilotNumbers | null>(null);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    const [profiles, applications, outcomes, entitlements, scholarships] = await Promise.all([
      supabase.from('student_profiles').select('user_id, school, gpa, major, graduation_year'),
      supabase.from('student_applications')
        .select('user_id, status, scholarship:scholarships(award_amount)'),
      table('application_outcomes').select('user_id, outcome, award_amount_snapshot'),
      table('pro_entitlements').select('user_id, expires_at'),
      supabase.from('scholarships')
        .select('*, eligibility_rules (*)').eq('is_active', true),
    ]);
    const failed = [profiles, applications, outcomes, entitlements, scholarships]
      .find(r => r.error);
    if (failed?.error) { setLoadError(failed.error.message); return; }
    setLoadError('');

    const profileRows = (profiles.data ?? []) as any[];
    const scholarshipRows = (scholarships.data ?? []) as any[];
    const matchCounts = new Map<string, number>();
    for (const profile of profileRows) {
      let count = 0;
      for (const s of scholarshipRows) {
        const rules = Array.isArray(s.eligibility_rules)
          ? s.eligibility_rules[0] ?? null
          : s.eligibility_rules;
        const result = checkEligibility(profile, rules, s);
        if (result.eligible && !result.mayQualify) count += 1;
      }
      matchCounts.set(profile.user_id, count);
    }

    setNumbers(aggregatePilotNumbers({
      profiles: profileRows,
      applications: ((applications.data ?? []) as any[])
        .filter(a => a.status === 'applied' || a.status === 'completed')
        .map(a => ({ user_id: a.user_id, award_amount: a.scholarship?.award_amount ?? null })),
      outcomes: (outcomes.data ?? []) as any[],
      entitlements: (entitlements.data ?? []) as any[],
      matchCounts,
    }));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const exportCsv = () => {
    if (!numbers) return;
    const blob = new Blob([pilotNumbersCsv(numbers)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'elevaid-pilot-numbers.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return <>
    <h2 className="console-title">Pilot numbers</h2>
    <p className="console-subtitle">
      Anonymous totals for the school pitch. Matches are recomputed from today's
      profiles and active scholarships; won dollars are student-reported, so read
      them next to the outcomes-reported count.
    </p>
    {loadError && (
      <div className="console-alert" style={{ marginTop: 14 }}>
        Could not load pilot numbers: {loadError}. If this mentions
        application_outcomes, its migration has not been applied yet.
      </div>
    )}
    {numbers && <>
      <div className="console-grid console-kpis" style={{ marginTop: 18 }}>
        <article className="console-panel console-kpi">
          <div className="console-kpi-label">Applied for</div>
          <div className="console-kpi-value">{money(numbers.all.dollarsApplied)}</div>
          <div className="console-kpi-note">{numbers.all.markedApplied} applications from {numbers.all.studentsApplied} of {numbers.all.students} students</div>
        </article>
        <article className="console-panel console-kpi">
          <div className="console-kpi-label">Reported won</div>
          <div className="console-kpi-value">{money(numbers.all.dollarsWon)}</div>
          <div className="console-kpi-note">{numbers.all.won} wins from {numbers.all.outcomesReported} outcomes reported</div>
        </article>
        <article className="console-panel console-kpi">
          <div className="console-kpi-label">Pro vs free applied</div>
          <div className="console-kpi-value">{money(numbers.pro.dollarsApplied)} / {money(numbers.free.dollarsApplied)}</div>
          <div className="console-kpi-note">{numbers.pro.students} Pro · {numbers.free.students} free students</div>
        </article>
        <article className="console-panel console-kpi">
          <div className="console-kpi-label">Pro vs free reported won</div>
          <div className="console-kpi-value">{money(numbers.pro.dollarsWon)} / {money(numbers.free.dollarsWon)}</div>
          <div className="console-kpi-note">{numbers.pro.outcomesReported} Pro · {numbers.free.outcomesReported} free outcomes reported</div>
        </article>
      </div>

      <div className="console-tools" style={{ margin: '18px 0 10px' }}>
        <button className="console-button" onClick={exportCsv}><Download size={14} />Export CSV</button>
      </div>
      <section className="console-panel"><div className="console-table-wrap"><table className="console-table">
        <thead><tr>
          <th>Cohort</th><th>Students</th><th>Current matches</th><th>Marked applied</th>
          <th>Dollars applied</th><th>Outcomes reported</th><th>Won</th><th>Dollars won (reported)</th>
        </tr></thead>
        <tbody>
          <CohortRow label="All students" totals={numbers.all} />
          <CohortRow label="Pro" totals={numbers.pro} />
          <CohortRow label="Free" totals={numbers.free} />
          {numbers.bySchool.map(({ school, totals }) => (
            <CohortRow key={school} label={school.replace(/_/g, ' ')} totals={totals} />
          ))}
        </tbody>
      </table></div></section>
    </>}
    {!numbers && !loadError && <div className="console-empty" style={{ marginTop: 18 }}>Loading pilot numbers…</div>}
  </>;
}
