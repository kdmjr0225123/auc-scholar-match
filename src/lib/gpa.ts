// GPAs carry two decimals on a transcript, and sponsors set cutoffs like 2.75
// and 3.25. Rounding to one decimal can put a student on the wrong side of a
// cutoff, so take and show what the transcript says.

/** "3.25" -> 3.25. Null for anything that isn't a GPA from 0 to 4 with up to two decimals. */
export function parseGpa(value: string): number | null {
  const v = value.trim();
  if (!/^(\d(\.\d{0,2})?|\.\d{1,2})$/.test(v)) return null;
  const n = Number(v);
  return n <= 4 ? n : null;
}

/** 3 -> "3.0", 3.5 -> "3.5", 3.25 -> "3.25". */
export function formatGpa(value: number | string): string {
  const n = Number(value);
  const two = n.toFixed(2);
  return two.endsWith('0') ? n.toFixed(1) : two;
}
