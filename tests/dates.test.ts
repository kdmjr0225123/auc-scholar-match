process.env.TZ = "America/New_York";
import test from "node:test";
import assert from "node:assert/strict";
import { formatDate, formatDeadline } from "../src/lib/dates.ts";

test("deadline shows its own calendar day in US time zones", () => {
  assert.equal(formatDeadline("2027-04-01"), "Apr 1, 2027");
  assert.equal(formatDeadline("2027-01-01"), "Jan 1, 2027");
  assert.equal(formatDeadline(null), "No deadline");
});

test("timestamps still use local time", () => {
  assert.equal(formatDate("2027-04-01T02:00:00Z"), "3/31/2027");
});
