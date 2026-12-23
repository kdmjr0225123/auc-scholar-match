import test from "node:test";
import assert from "node:assert/strict";
import { previewSuffix } from "../src/lib/preview.ts";

test("preview suffix only when preview=1 is present", () => {
  assert.equal(previewSuffix("?preview=1"), "?preview=1");
  assert.equal(previewSuffix("?foo=bar&preview=1"), "?preview=1");
  assert.equal(previewSuffix(""), "");
  assert.equal(previewSuffix("?preview=0"), "");
  assert.equal(previewSuffix("?preview=true"), "");
});
