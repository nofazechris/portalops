import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_RETRY_POLICY } from "../packages/shared-types/index.ts";
import { startApi } from "../apps/api/test-harness.ts";
import { RETRY_FIELDS, duration, formToPolicy, policyToForm } from "./retryPolicy.js";

test("retry settings: the form shows seconds and gives back the same policy", () => {
  assert.deepEqual(policyToForm(), { maxAttempts: "5", timeoutMs: "10", baseDelayMs: "5", maxDelayMs: "3600" });
  const { maxAgeMs: _, ...editable } = DEFAULT_RETRY_POLICY; // set through the API only, so the form must not send it
  assert.deepEqual(formToPolicy(policyToForm()), { policy: editable, errors: {} });
  // a value set through the API that is not a whole second survives an edit of something else
  assert.equal(formToPolicy(policyToForm({ ...DEFAULT_RETRY_POLICY, baseDelayMs: 1500 })).policy.baseDelayMs, 1500);
});

test("retry settings: each mistake is reported on its own box, and nothing is sent", () => {
  const bad = (patch) => { const r = formToPolicy({ ...policyToForm(), ...patch }); assert.equal(r.policy, null); return Object.keys(r.errors); };
  for (const f of RETRY_FIELDS) for (const v of ["", " ", "abc", "0", "-1", String(f.max + 1)]) assert.ok(bad({ [f.key]: v }).includes(f.key), `${f.key} = "${v}"`);
  assert.deepEqual(bad({ maxAttempts: "2.5" }), ["maxAttempts"]);
  assert.deepEqual(bad({ baseDelayMs: "60", maxDelayMs: "30" }), ["maxDelayMs"]);
  assert.deepEqual(bad({ maxAttempts: "", timeoutMs: "99" }), ["maxAttempts", "timeoutMs"]);
});

test("retry settings: the form's limits are the API's limits, and an edit keeps the rest of the policy", async (t) => {
  const h = await startApi();
  t.after(() => h.close());
  const key = await h.mkKey("write");
  const call = async (method, path, body) => {
    const r = await fetch(h.base + path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
    return { status: r.status, data: (await r.json()).data };
  };
  const made = await call("POST", `/api/v1/projects/${h.project.id}/webhooks`, { url: "http://127.0.0.1:9/x", retryPolicy: { maxAgeMs: 7_200_000, maxDelayMs: 86_400_000 } });
  assert.equal(made.status, 201);
  const edit = (retryPolicy) => call("PATCH", `/api/v1/webhooks/${made.data.id}`, { retryPolicy });

  for (const f of RETRY_FIELDS) {
    // the longest delay may not be below the first one, so its lower limit needs the first delay at its own minimum
    const rest = f.key === "maxDelayMs" ? { baseDelayMs: 1000 } : f.key === "baseDelayMs" ? { maxDelayMs: 86_400_000 } : {};
    for (const v of [f.min, f.max]) assert.equal((await edit({ ...rest, [f.key]: v * f.scale })).status, 200, `${f.key} = ${v} is accepted`);
    for (const v of [f.min * f.scale - 1, f.max * f.scale + 1]) assert.equal((await edit({ ...rest, [f.key]: v })).status, 422, `${f.key} = ${v} is refused`);
  }

  const { policy } = formToPolicy({ maxAttempts: "3", timeoutMs: "15", baseDelayMs: "2", maxDelayMs: "60" });
  const saved = await edit(policy);
  assert.deepEqual(saved.data.retryPolicy, { maxAttempts: 3, timeoutMs: 15_000, baseDelayMs: 2_000, maxDelayMs: 60_000, maxAgeMs: 7_200_000 });
});

test("durations read naturally", () => {
  assert.deepEqual([1_500, 5_000, 60_000, 90_000, 3_600_000, 86_400_000].map(duration), ["1.5s", "5s", "1m", "1m 30s", "1h", "24h"]);
});
