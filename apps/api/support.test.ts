import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { startApi } from "./test-harness.ts";
import { RateLimiter } from "./http.ts";
import { MemorySender } from "../../packages/email/index.ts";

async function setup(t: TestContext, overrides: Record<string, unknown> = {}, limits?: Record<string, RateLimiter>) {
  const h = await startApi(limits, overrides);
  t.after(() => h.close());
  let cookie = "";
  const visitor = (signedIn = false) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(h.base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(signedIn && cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: (await r.json()) as any };
  };
  // startApi already signed a customer in through its own cookie jar; sign up a separate one here.
  const login = await fetch(h.base + "/api/v1/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `s${Date.now()}${Math.random()}@example.com`, password: "support-test-password-123" }) });
  cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
  return { h, anonymous: visitor(false), member: visitor(true) };
}
const message = { email: "Customer@Example.com", category: "problem", subject: "Webhooks stopped", message: "Deliveries have been failing since this morning." };

test("anyone can write to support; the message is stored and the operator is told", async (t) => {
  const email = new MemorySender();
  const { h, anonymous } = await setup(t, { supportEmail: "ops@example.com", email });
  const r = await anonymous("POST", "/api/v1/support", message);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.match(r.json.data.reference, /^PO-[0-9A-Z]{8}$/);
  const [stored] = await h.store.listSupportRequests("open");
  assert.equal(stored.email, "customer@example.com");
  assert.equal(stored.userId, null);
  const told = email.sent.filter((m) => m.subject.startsWith("[PortalOps PO-")); // sign-up verification emails are in the same inbox
  assert.equal(told.length, 1);
  assert.equal(told[0].to, "ops@example.com");
  assert.ok(!told[0].subject.includes("\n"));
});

test("a message is stored even when email is not set up", async (t) => {
  const { h, anonymous } = await setup(t);
  assert.equal((await anonymous("POST", "/api/v1/support", message)).status, 201);
  assert.equal((await h.store.listSupportRequests(null)).length, 1);
});

test("bad input is refused, and a filled honeypot stores nothing", async (t) => {
  const { h, anonymous } = await setup(t);
  assert.equal((await anonymous("POST", "/api/v1/support", { ...message, email: "nope" })).status, 422);
  assert.equal((await anonymous("POST", "/api/v1/support", { ...message, message: "short" })).status, 422);
  assert.equal((await anonymous("POST", "/api/v1/support", { ...message, category: "x" })).status, 422);
  const bot = await anonymous("POST", "/api/v1/support", { ...message, website: "http://spam.example" });
  assert.equal(bot.status, 201);
  assert.equal((await h.store.listSupportRequests(null)).length, 0);
});

test("a flood is slowed down", async (t) => {
  const { anonymous } = await setup(t);
  const codes: number[] = [];
  for (let i = 0; i < 7; i++) codes.push((await anonymous("POST", "/api/v1/support", message)).status);
  assert.deepEqual(codes.slice(0, 5), [201, 201, 201, 201, 201]);
  assert.equal(codes[5], 429);
});

test("a signed-in sender sees their own messages and the answer, and nobody else's", async (t) => {
  const { h, member, anonymous } = await setup(t);
  const sent = await member("POST", "/api/v1/support", message);
  await anonymous("POST", "/api/v1/support", { ...message, subject: "Someone else's question" });
  await h.store.answerSupportRequest(sent.json.data.reference, "Fixed: please retry.", "answered");
  const mine = (await member("GET", "/api/v1/support")).json.data;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].status, "answered");
  assert.equal(mine[0].reply, "Fixed: please retry.");
  assert.equal(mine[0].userId, undefined);
  assert.equal((await anonymous("GET", "/api/v1/support")).status, 401);
});
