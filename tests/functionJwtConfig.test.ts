import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');

// These callers send no Supabase JWT. A missing entry defaults to
// verify_jwt = true, which silently stopped the daily audit on 2026-12-23.
const NO_JWT = [
  'scholarship-audit',
  'match-digest',
  'scholarship-reminders',
  'scholarship-quality-check',
  'synthetic-coverage-check',
  'email-unsubscribe',
];

for (const name of NO_JWT) {
  test(`${name} is deployed without gateway JWT checks`, () => {
    const section = config.split(/^\[/m).find((s) => s.startsWith(`functions.${name}]`));
    assert.ok(section, `[functions.${name}] missing from supabase/config.toml`);
    assert.match(section, /^verify_jwt = false$/m);
  });
}
