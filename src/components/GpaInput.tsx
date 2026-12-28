import { parseGpa } from '@/lib/gpa';

interface GpaInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}

/** Typed GPA, two decimals, exactly as the transcript has it. */
export function GpaInput({ id, value, onChange, autoFocus }: GpaInputProps) {
  const invalid = value.trim() !== '' && parseGpa(value) === null;
  return (
    <div style={{ textAlign: 'center' }}>
      <label className="sr-only" htmlFor={id}>GPA out of 4.0</label>
      <input
        id={id}
        className="ev-input"
        type="text"
        inputMode="decimal"
        maxLength={4}
        placeholder="3.25"
        autoComplete="off"
        autoFocus={autoFocus}
        value={value}
        onChange={e => onChange(e.target.value.replace(',', '.'))}
        aria-invalid={invalid}
        aria-describedby={`${id}-hint`}
        style={{ maxWidth: 200, margin: '0 auto', textAlign: 'center', fontFamily: 'var(--ev-font-display)', fontSize: '2.25rem', fontWeight: 700, color: 'var(--ev-gold)' }}
      />
      <div id={`${id}-hint`} role={invalid ? 'alert' : undefined} style={{ fontSize: '0.78rem', color: invalid ? '#F3B4A6' : 'var(--ev-text-faint)', marginTop: '0.6rem' }}>
        {invalid ? 'Enter a GPA from 0 to 4.0, like 3.25.' : 'Out of 4.0, as shown on your transcript'}
      </div>
    </div>
  );
}
