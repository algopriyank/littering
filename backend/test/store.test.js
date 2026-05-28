import test from "node:test";
import assert from "node:assert/strict";
import { getDeviceTokens, hasIdempotency, markIdempotency, setDeviceTokens } from "../src/store.js";

test("device token store round-trip", () => {
  setDeviceTokens("device-1", { accessToken: "abc" });
  const entry = getDeviceTokens("device-1");
  assert.equal(entry.accessToken, "abc");
});

test("idempotency is tracked", () => {
  const key = "a:b:c";
  assert.equal(hasIdempotency(key), false);
  markIdempotency(key);
  assert.equal(hasIdempotency(key), true);
});
