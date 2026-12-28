import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPipelineCaller } from '../supabase/functions/_shared/pipeline-auth.ts';

const secret = 's'.repeat(40);
const serviceKey = 'service-role-key';
const allowed = (headers: Record<string, string>) => isPipelineCaller(new Headers(headers), secret, serviceKey);

test('scheduled jobs and service-role callers are allowed', () => {
  assert.ok(allowed({ 'x-pipeline-secret': secret }));
  assert.ok(allowed({ Authorization: `Bearer ${serviceKey}` }));
});

test('anonymous, wrong-secret and signed-in-user callers are refused', () => {
  assert.equal(allowed({}), false);
  assert.equal(allowed({ 'x-pipeline-secret': 'wrong' }), false);
  assert.equal(allowed({ Authorization: 'Bearer some-user-jwt' }), false);
});

test('blank credentials never match unset ones', () => {
  assert.equal(isPipelineCaller(new Headers(), '', ''), false);
});
