import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emailConsentChoice,
  emailOptInFromMetadata,
  emailOptOutForChoice,
} from '../src/lib/emailConsent.ts';

test('opt-in choice records consent with a timestamp', () => {
  const choice = emailConsentChoice(true, new Date('2026-12-30T19:34:00Z'));
  assert.equal(choice.email_opt_in_new_scholarships, true);
  assert.equal(choice.email_consent_at, '2026-12-30T19:34:00.000Z');
});

test('declining is recorded too, not left ambiguous', () => {
  const choice = emailConsentChoice(false, new Date('2026-12-30T19:34:00Z'));
  assert.equal(choice.email_opt_in_new_scholarships, false);
  assert.equal(choice.email_consent_at, '2026-12-30T19:34:00.000Z');
});

test('metadata without a recorded choice reads as never asked', () => {
  assert.equal(emailOptInFromMetadata(undefined), null);
  assert.equal(emailOptInFromMetadata({}), null);
  assert.equal(emailOptInFromMetadata({ email_opt_in_new_scholarships: 'yes' }), null);
  assert.equal(emailOptInFromMetadata({ email_opt_in_new_scholarships: true }), true);
  assert.equal(emailOptInFromMetadata({ email_opt_in_new_scholarships: false }), false);
});

test('only an explicit opt-in clears the existing email_opt_out', () => {
  assert.equal(emailOptOutForChoice(true), false);
  assert.equal(emailOptOutForChoice(false), true);
  assert.equal(emailOptOutForChoice(null), true);
});
