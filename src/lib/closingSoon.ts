// The "closing soon" list on /start. Deadlines are calendar dates
// ("2027-02-04"), so they are compared as strings, never as timestamps.

export interface ClosingListing {
  name: string;
  deadline: string | null;
  recipient_type?: string | null;
}

export const CLOSING_WINDOW_DAYS = 14;

/** Below this the section stays hidden: two deadlines aren't news. */
export const MIN_CLOSING = 3;

/** A student's local calendar date. toISOString() would roll over at 7 PM in Atlanta. */
export function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Listings a student can still apply to that close inside the window, soonest first. */
export function closingSoon<T extends ClosingListing>(rows: T[], today: string, days = CLOSING_WINDOW_DAYS): T[] {
  const last = addDays(today, days);
  return rows
    .filter((r) => r.recipient_type !== 'institution' && r.deadline !== null && r.deadline >= today && r.deadline <= last)
    .sort((a, b) => a.deadline!.localeCompare(b.deadline!) || a.name.localeCompare(b.name));
}
