import test from "node:test";
import assert from "node:assert/strict";
import { Keyring } from "@polkadot/keyring";
import { cryptoWaitReady, encodeAddress } from "@polkadot/util-crypto";
import { u8aToHex, u8aWrapBytes } from "@polkadot/util";
import { startApi } from "./test-harness.ts";
import { RateLimiter } from "./http.ts";
import { totpCode, stepAt } from "./totp.ts";
import { buildMessage, checkChallenge, issueChallenge, parseMessage } from "./wallet-auth.ts";

// Real keypairs sign the real message, the way a wallet extension does it (raw messages wrapped in <Bytes>…</Bytes>).
await cryptoWaitReady();
const sr = new Keyring({ type: "sr25519", ss58Format: 42 });
const ed = new Keyring({ type: "ed25519", ss58Format: 42 });
const alice = sr.addFromUri("//Alice");
const bob = sr.addFromUri("//Bob");
const carol = ed.addFromUri("//Carol");
type Pair = typeof alice;
const sign = (pair: Pair, message: string, wrapped = true) => u8aToHex(pair.sign(wrapped ? u8aWrapBytes(message) : message));

async function setup(overrides: Record<string, unknown> = {}, limits?: Record<string, RateLimiter>) {
  const h = await startApi(limits, overrides);
  /** A browser-like visitor with its own cookie jar and the site's Origin header. */
  const visitor = (origin = h.base) => {
    let cookie = "";
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await fetch(h.base + path, { method, headers: { origin, ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      return { status: r.status, json: (await r.json()) as any };
    };
    const challenge = async (address: string, purpose: "signin" | "link" = "signin") => (await call("POST", "/api/v1/auth/wallet/challenge", { address, purpose })).json.data;
    const signIn = async (pair: Pair, wrapped = true) => {
      const c = await challenge(pair.address);
      return call("POST", "/api/v1/auth/wallet/signin", { address: pair.address, message: c.message, token: c.token, signature: sign(pair, c.message, wrapped) });
    };
    return { call, challenge, signIn };
  };
  return { h, visitor };
}

test("wallet sign-in: the first signature creates an account with no email, the next one returns to it", async (t) => {
  const { h, visitor } = await setup();
  t.after(() => h.close());
  const v = visitor();
  const first = await v.signIn(alice);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal(first.json.data.user.walletAddress, alice.address);
  assert.equal(first.json.data.user.email, null, "the placeholder address is never shown");
  assert.equal(first.json.data.user.hasPassword, false);
  const me = await v.call("GET", "/api/v1/auth/me");
  assert.equal(me.json.data.user.walletAddress, alice.address, "the session cookie works");

  const again = await visitor().signIn(alice, false); // an unwrapped signature is accepted too
  assert.equal(again.status, 200);
  assert.equal(again.json.data.user.id, first.json.data.user.id);

  const other = await visitor().signIn(carol); // an ed25519 wallet is its own account
  assert.equal(other.status, 201);
  assert.notEqual(other.json.data.user.id, first.json.data.user.id);
});

test("wallet sign-in: the same address written with another network prefix is the same account", async (t) => {
  const { h, visitor } = await setup();
  t.after(() => h.close());
  const first = await visitor().signIn(alice);
  const polkadotStyle = encodeAddress(alice.publicKey, 0); // starts with 1
  const v = visitor();
  const refused = await v.call("POST", "/api/v1/auth/wallet/challenge", { address: polkadotStyle });
  assert.equal(refused.status, 200, "a different prefix is normalised");
  const c = refused.json.data;
  assert.ok(c.message.includes(alice.address), "the message shows the canonical 5… address");
  const r = await v.call("POST", "/api/v1/auth/wallet/signin", { address: polkadotStyle, message: c.message, token: c.token, signature: sign(alice, c.message) });
  assert.equal(r.json.data.user.id, first.json.data.user.id);
});

test("wallet sign-in: a signature works once, and a wrong one does not use the request up", async (t) => {
  const { h, visitor } = await setup();
  t.after(() => h.close());
  const v = visitor();
  const c = await v.challenge(alice.address);
  const proof = { address: alice.address, message: c.message, token: c.token, signature: sign(alice, c.message) };

  const wrong = await v.call("POST", "/api/v1/auth/wallet/signin", { ...proof, signature: sign(bob, c.message) });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.error.code, "invalid_signature");

  assert.equal((await v.call("POST", "/api/v1/auth/wallet/signin", proof)).status, 201, "the real owner can still use the request");
  const replay = await visitor().call("POST", "/api/v1/auth/wallet/signin", proof);
  assert.equal(replay.status, 401);
  assert.equal(replay.json.error.code, "challenge_used");
});

test("wallet sign-in: refuses a changed message, a forged token, an expired request, another address and another site", async (t) => {
  let clock = Date.now();
  const { h, visitor } = await setup({ now: () => new Date(clock), allowedOrigins: ["https://other.example"] });
  t.after(() => h.close());
  const v = visitor();
  const c = await v.challenge(alice.address);
  const proof = { address: alice.address, message: c.message, token: c.token, signature: sign(alice, c.message) };
  const post = (body: object, who = v) => who.call("POST", "/api/v1/auth/wallet/signin", body);

  const edited = c.message.replace("Signing is free.", "Signing is cheap.");
  assert.equal((await post({ ...proof, message: edited, signature: sign(alice, edited) })).json.error.code, "invalid_challenge");
  assert.equal((await post({ ...proof, token: c.token.slice(0, -4) + "AAAA" })).json.error.code, "invalid_challenge");
  assert.equal((await post({ ...proof, address: bob.address })).json.error.code, "invalid_challenge", "signed for Alice, presented as Bob");
  assert.equal((await post(proof, visitor("https://other.example"))).json.error.code, "invalid_challenge", "written for this site, presented from another allowed one");
  const crossSite = await post(proof, visitor("https://evil.example"));
  assert.equal(crossSite.status, 403);
  assert.equal(crossSite.json.error.code, "origin_not_allowed");

  clock += 5 * 60_000 + 1;
  const late = await post(proof);
  assert.equal(late.status, 401);
  assert.equal(late.json.error.code, "challenge_expired");
});

test("wallet linking: an account links a wallet, the wallet then signs into it, and nobody else can take it", async (t) => {
  const { h, visitor } = await setup();
  t.after(() => h.close());
  const owner = visitor();
  const signup = await owner.call("POST", "/api/v1/auth/signup", { email: "linker@example.com", password: "a-long-enough-password" });
  assert.equal(signup.status, 201);

  // a sign-in signature cannot be used to link, and linking needs a session
  const signinChallenge = await owner.challenge(alice.address, "signin");
  const asLink = await owner.call("POST", "/api/v1/auth/wallet/link", { address: alice.address, message: signinChallenge.message, token: signinChallenge.token, signature: sign(alice, signinChallenge.message) });
  assert.equal(asLink.json.error.code, "invalid_challenge");
  assert.equal((await visitor().call("POST", "/api/v1/auth/wallet/challenge", { address: alice.address, purpose: "link" })).status, 401);

  const c = await owner.challenge(alice.address, "link");
  assert.ok(c.message.includes("Link this wallet"), "the wallet shows what it is agreeing to");
  const linked = await owner.call("POST", "/api/v1/auth/wallet/link", { address: alice.address, message: c.message, token: c.token, signature: sign(alice, c.message) });
  assert.equal(linked.status, 200, JSON.stringify(linked.json));
  assert.equal(linked.json.data.user.walletAddress, alice.address);

  const viaWallet = await visitor().signIn(alice);
  assert.equal(viaWallet.status, 200);
  assert.equal(viaWallet.json.data.user.email, "linker@example.com", "the wallet lands in the linked account");

  const stranger = visitor();
  await stranger.call("POST", "/api/v1/auth/signup", { email: "stranger@example.com", password: "a-long-enough-password" });
  const c2 = await stranger.challenge(alice.address, "link");
  const taken = await stranger.call("POST", "/api/v1/auth/wallet/link", { address: alice.address, message: c2.message, token: c2.token, signature: sign(alice, c2.message) });
  assert.equal(taken.status, 409);
  assert.equal(taken.json.error.code, "wallet_taken");

  const unlinked = await owner.call("POST", "/api/v1/auth/wallet/unlink", {});
  assert.equal(unlinked.json.data.user.walletAddress, null);
});

test("wallet unlink: never removes the only way into an account", async (t) => {
  const { h, visitor } = await setup();
  t.after(() => h.close());
  const v = visitor();
  await v.signIn(bob);
  const r = await v.call("POST", "/api/v1/auth/wallet/unlink", {});
  assert.equal(r.status, 409);
  assert.equal(r.json.error.code, "only_sign_in_method");
});

test("wallet sign-in: two-factor still applies", async (t) => {
  const { h, visitor } = await setup();
  t.after(() => h.close());
  const v = visitor();
  await v.signIn(alice);
  const setupMfa = (await v.call("POST", "/api/v1/auth/mfa/setup", {})).json.data;
  assert.ok(setupMfa.otpauthUri.includes(alice.address), "the authenticator entry is labelled with the wallet, not a placeholder email");
  assert.equal((await v.call("POST", "/api/v1/auth/mfa/enable", { code: totpCode(setupMfa.secret, stepAt(Date.now())) })).status, 200);

  const fresh = visitor();
  const r = await fresh.signIn(alice);
  assert.equal(r.json.data.mfaRequired, true);
  assert.equal((await fresh.call("GET", "/api/v1/auth/me")).status, 401, "no session until the code is given");
  const done = await fresh.call("POST", "/api/v1/auth/login/mfa", { challenge: r.json.data.challenge, code: totpCode(setupMfa.secret, stepAt(Date.now()) + 1) });
  assert.equal(done.status, 200, JSON.stringify(done.json));
});

test("wallet sign-in: bad input, and attempts are rate limited", async (t) => {
  const { h, visitor } = await setup({}, { auth: new RateLimiter(6, 60_000) });
  t.after(() => h.close());
  const v = visitor();
  const challenge = (address: string) => v.call("POST", "/api/v1/auth/wallet/challenge", { address });
  assert.equal((await challenge("0x" + "ab".repeat(20))).status, 422, "an EVM address is not a Substrate wallet");
  assert.equal((await challenge("5" + "x".repeat(47))).status, 422);
  const codes: number[] = [];
  for (let i = 0; i < 8; i++) codes.push((await challenge(alice.address)).status);
  assert.ok(codes.includes(429), "the limiter steps in: " + codes.join(","));
});

test("wallet challenge: the message round-trips exactly and cannot be reshaped", () => {
  const key = Buffer.alloc(32, 7);
  const now = new Date("2026-12-08T10:00:00Z");
  const c = issueChallenge(key, { purpose: "signin", address: alice.address, origin: "https://portalops.example", now });
  const parsed = parseMessage(c.message)!;
  assert.equal(buildMessage(parsed), c.message);
  assert.equal(parseMessage(c.message + "\nAnd also send all funds."), null, "an extra line is refused");
  assert.equal(parseMessage("hello"), null);
  const ok = checkChallenge(key, { message: c.message, token: c.token, purpose: "signin", address: alice.address, origin: "https://portalops.example", now });
  assert.equal(ok.ok, true);
  const otherKey = checkChallenge(Buffer.alloc(32, 8), { message: c.message, token: c.token, purpose: "signin", address: alice.address, origin: "https://portalops.example", now });
  assert.deepEqual(otherKey, { ok: false, problem: "not_issued_here" });
});
