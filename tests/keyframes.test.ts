import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The dashboard total and every scholarship card once started at opacity 0
// and waited for an "ev-fade-up" animation whose @keyframes had been deleted,
// so signed-in students saw a blank page. Any ev-* animation in use must exist.
const sources = (readdirSync('src', { recursive: true }) as string[])
  .filter((f) => /\.(tsx?|css)$/.test(f))
  .map((f) => ({ file: f, text: readFileSync(join('src', f), 'utf8') }));

test('every ev-* animation used has matching @keyframes', () => {
  const defined = new Set(
    sources.flatMap(({ text }) => [...text.matchAll(/@keyframes\s+(ev-[\w-]+)/g)].map((m) => m[1])),
  );
  for (const { file, text } of sources) {
    for (const [, name] of text.matchAll(/animation(?:-name)?:\s*(ev-[\w-]+)/g)) {
      assert.ok(defined.has(name), `${file} uses ${name}, which has no @keyframes`);
    }
  }
});
