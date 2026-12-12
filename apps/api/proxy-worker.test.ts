import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { startApi } from "./test-harness.ts";
import { RateLimiter } from "./http.ts";

// The real Worker code in front of the real API over HTTP.
const worker = (await import(new URL("../../deploy/cloudflare-worker/worker.js", import.meta.url).href)).default;
const PUBLIC = "https://portalops.example.workers.dev";
const SECRET = "test-proxy-secret-0123456789-abcdefghij";

async function setup(t: TestContext) {
  const h = await startApi({ auth: new RateLimiter(3, 60_000) }, { allowedOrigins: [PUBLIC], proxySecret: SECRET, publicUrl: PUBLIC });
  t.after(() => h.close());
  const env = { ORIGIN: h.base, PROXY_SECRET: SECRET };
  const viaWorker = (path: string, o: { method?: string; body?: unknown; ip?: string; cookie?: string; origin?: string; headers?: Record<string, string> } = {}) =>
    worker.fetch(new Request(PUBLIC + path, {
      method: o.method ?? "GET",
      headers: { "cf-connecting-ip": o.ip ?? "203.0.113.7", origin: o.origin ?? PUBLIC, ...(o.body ? { "content-type": "application/json" } : {}), ...(o.cookie ? { cookie: o.cookie } : {}), ...o.headers },
      body: o.body ? JSON.stringify(o.body) : undefined,
    }), env) as Promise<Response>;
  const login = { email: "nobody@example.com", password: "wrong-password-123" };
  return { h, viaWorker, login };
}

test("sign-up, the session cookie and query strings pass through the Worker", async (t) => {
  const { viaWorker } = await setup(t);
  const made = await viaWorker("/api/v1/auth/signup", { method: "POST", body: { email: "via@example.com", password: "through-the-worker-123" } });
  assert.equal(made.status, 201);
  const cookie = (made.headers.get("set-cookie") ?? "").split(";")[0];
  assert.match(cookie, /=/);
  const me = (await (await viaWorker("/api/v1/auth/me", { cookie })).json()) as any;
  assert.equal(me.data.user.email, "via@example.com");
  assert.equal((await viaWorker("/api/v1/public/registry?limit=5")).status, 200);
});

test("requests from another site are still refused", async (t) => {
  const { viaWorker, login } = await setup(t);
  const r = await viaWorker("/api/v1/auth/login", { method: "POST", body: login, origin: "https://evil.example" });
  assert.equal(r.status, 403);
});

test("each visitor has their own rate limit, and the Worker's header cannot be forged", async (t) => {
  const { h, viaWorker, login } = await setup(t);
  const attempt = (ip: string) => viaWorker("/api/v1/auth/login", { method: "POST", body: { ...login, email: `n${ip}@example.com` }, ip }).then((r) => r.status);
  const first = [await attempt("198.51.100.1"), await attempt("198.51.100.1"), await attempt("198.51.100.1"), await attempt("198.51.100.1")];
  assert.equal(first.at(-1), 429, "the fourth try from one visitor is limited");
  assert.notEqual(await attempt("198.51.100.2"), 429, "another visitor is not");

  // A visitor who sends the header themselves, through the Worker or straight to the app, stays in their own bucket.
  const forged = { "x-portalops-client-ip": "198.51.100.99", "x-portalops-proxy-secret": "guess" };
  const through = await viaWorker("/api/v1/auth/login", { method: "POST", body: login, ip: "198.51.100.1", headers: forged });
  assert.equal(through.status, 429);
  const direct: number[] = [];
  for (let i = 0; i < 4; i++) direct.push((await fetch(h.base + "/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json", "x-portalops-client-ip": `192.0.2.${i}`, "x-portalops-proxy-secret": "guess" }, body: JSON.stringify({ ...login, email: `d${i}@example.com` }) })).status);
  assert.equal(direct.at(-1), 429, "changing the claimed address without the secret does not reset the limit");
});

test("when the app cannot be reached the Worker says so", async () => {
  const r = (await worker.fetch(new Request(PUBLIC + "/api/v1/health"), { ORIGIN: "http://127.0.0.1:9" })) as Response;
  assert.equal(r.status, 502);
});
