import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUnsubscribeHash } from '../src/lib/unsubscribe.ts';
import { unsubscribePageUrl } from '../supabase/functions/_shared/unsubscribe-link.ts';

const userId = '3f2b8a10-1111-4222-8333-444455556666';
const token = 'a1'.repeat(20);

test('the page can read the link the emails send', () => {
  const url = new URL(unsubscribePageUrl(userId, token));
  assert.equal(url.origin + url.pathname, 'https://elevaid.app/unsubscribe');
  assert.equal(url.search, '');
  assert.deepEqual(parseUnsubscribeHash(url.hash), { userId, token });
});

test('incomplete or malformed links are rejected', () => {
  for (const hash of ['', '#', `#u=${userId}`, `#t=${token}`, `#u=nope&t=${token}`, `#u=${userId}&t=short`]) {
    assert.equal(parseUnsubscribeHash(hash), null, hash);
  }
});
