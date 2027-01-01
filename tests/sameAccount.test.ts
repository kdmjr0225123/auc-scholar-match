import { test } from "node:test";
import assert from "node:assert/strict";
import { isSameAccount } from "../src/lib/sameAccount.ts";

const a = { id: "a", email: "a@example.edu" };

test("a repeat event for the signed-in account is not a new sign-in", () => {
  assert.equal(isSameAccount(a, { ...a }), true);
});

test("sign-in, sign-out, a different account and a changed email are all real changes", () => {
  assert.equal(isSameAccount(null, a), false);
  assert.equal(isSameAccount(a, null), false);
  assert.equal(isSameAccount(a, { id: "b", email: "a@example.edu" }), false);
  assert.equal(isSameAccount(a, { id: "a", email: "new@example.edu" }), false);
  assert.equal(isSameAccount(null, null), false);
});
