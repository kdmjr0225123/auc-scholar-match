import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, closingSoon, localDate } from '../src/lib/closingSoon.ts';

const row = (name: string, deadline: string | null, recipient_type: string | null = 'student') => ({ name, deadline, recipient_type });

test('keeps today and the last day of the window, drops everything outside it', () => {
  const rows = [
    row('after', '2027-02-04'), row('last day', '2027-02-03'), row('today', '2027-01-20'),
    row('yesterday', '2027-01-19'), row('rolling', null),
  ];
  assert.deepEqual(closingSoon(rows, '2027-01-20').map((r) => r.name), ['today', 'last day']);
});

test('sorts by deadline, then name', () => {
  const rows = [row('B', '2027-01-27'), row('C', '2027-01-22'), row('A', '2027-01-27')];
  assert.deepEqual(closingSoon(rows, '2027-01-20').map((r) => r.name), ['C', 'A', 'B']);
});

test('leaves out awards paid only to schools, keeps unclassified ones', () => {
  const rows = [row('school', '2027-01-22', 'institution'), row('unclassified', '2027-01-22', null)];
  assert.deepEqual(closingSoon(rows, '2027-01-20').map((r) => r.name), ['unclassified']);
});

test('addDays crosses month and year ends', () => {
  assert.equal(addDays('2026-12-28', 14), '2027-01-11');
  assert.equal(addDays('2027-02-20', 14), '2027-03-06');
});

test('localDate uses the local calendar day', () => {
  assert.equal(localDate(new Date(2027, 0, 5, 23, 30)), '2027-01-05');
});
