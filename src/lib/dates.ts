// Deadlines are calendar dates ("2027-04-01"), not moments in time. new Date()
// reads them as midnight UTC, which is the evening before in US time zones, so
// cards showed every deadline one day early. Format them in UTC instead.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function formatDate(value: string, options?: Intl.DateTimeFormatOptions): string {
  const d = new Date(value);
  if (Number.isNaN(d.valueOf())) return value;
  return d.toLocaleDateString('en-US', DATE_ONLY.test(value) ? { ...options, timeZone: 'UTC' } : options);
}

export function formatDeadline(value: string | null | undefined): string {
  return value ? formatDate(value, { month: 'short', day: 'numeric', year: 'numeric' }) : 'No deadline';
}
