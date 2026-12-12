import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { startApi } from "./test-harness.ts";
import { billingFromEnv, formatPot, potToPlanck, purchase, subscriptionAt, type Paid } from "../../packages/billing/plans.ts";
import { canonicalSs58 } from "../../packages/chain-adapters/native.ts";

const TREASURY = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY";
const prices = { builder: potToPlanck("25"), team: potToPlanck("100") };
const DAY = 86_400_000;
const at = (day: number) => new Date(Date.UTC(2026, 0, 1) + day * DAY).toISOString();
const paid = (pot: string, day: number): Paid => ({ ...purchase(potToPlanck(pot), prices)!, amount: potToPlanck(pot), creditedAt: at(day) });
const daysLeft = (p: Paid[], day: number) => { const s = subscriptionAt(p, new Date(at(day))); return [s.plan, s.until ? Math.round(((Date.parse(s.until) - Date.parse(at(day))) / DAY) * 100) / 100 : 0]; };

test("POT amounts convert exactly, and bad prices are refused", async () => {
  assert.equal(potToPlanck("12.5"), 1_250_000_000_000_000n);
  assert.equal(formatPot(potToPlanck("0.00000000000001")), "0.00000000000001");
  for (const bad of ["", "-1", "0", "1e3", "abc", "1.000000000000001"]) assert.throws(() => potToPlanck(bad), bad);
  assert.equal(await billingFromEnv({}, canonicalSs58), null, "no address, no plans");
  await assert.rejects(billingFromEnv({ PORTALOPS_BILLING_ADDRESS: "5NotAnAddress" }, canonicalSs58), /not a valid/);
  await assert.rejects(billingFromEnv({ PORTALOPS_BILLING_ADDRESS: TREASURY, PORTALOPS_PRICE_TEAM_POT: "10" }, canonicalSs58), /higher/);
});

test("time bought is in proportion to the amount, and never lost on a change of plan", () => {
  assert.equal(purchase(potToPlanck("0.5"), prices), null);
  assert.deepEqual(daysLeft([paid("25", 0)], 0), ["builder", 30]);
  assert.deepEqual(daysLeft([paid("50", 0)], 0), ["builder", 60]);
  assert.deepEqual(daysLeft([paid("25", 0), paid("25", 10)], 10), ["builder", 50]);
  assert.deepEqual(daysLeft([paid("25", 0)], 31), ["free", 0], "it ends");
  // 20 days of Builder left are worth 5 days of Team
  assert.deepEqual(daysLeft([paid("25", 0), paid("100", 10)], 10), ["team", 35]);
  // 25 POT during Team buys a quarter of a Team month
  assert.deepEqual(daysLeft([paid("100", 0), paid("25", 0)], 0), ["team", 37.5]);
  assert.deepEqual(daysLeft([paid("100", 40), paid("25", 0)], 40), ["team", 30], "order comes from the dates, and an ended plan adds nothing");
});

async function setup(t: TestContext, billing = true) {
  const h = await startApi(undefined, billing ? { billing: { address: TREASURY, prices } } : {});
  t.after(() => h.close());
  let cookie = "";
  const api = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(h.base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    const json = (await r.json()) as any;
    return { status: r.status, data: json.data, error: json.error };
  };
  assert.equal((await api("POST", "/api/v1/auth/signup", { email: "plans@example.com", password: "a-long-test-password-1" })).status, 201);
  const project = (n: number) => api("POST", "/api/v1/projects", { name: "P" + n });
  const contract = (id: string, n: number) => api("POST", `/api/v1/projects/${id}/contracts`, { address: "0x" + String(n).repeat(40), type: "evm" });
  return { h, api, project, contract };
}

test("without a billing address there are no plans and no plan limits", async (t) => {
  const { api, project } = await setup(t, false);
  assert.deepEqual((await api("GET", "/api/v1/billing")).data, { enabled: false });
  for (let i = 1; i <= 4; i++) assert.equal((await project(i)).status, 201);
});

test("the free plan has limits, and a payment on chain lifts them", async (t) => {
  const { h, api, project, contract } = await setup(t);
  const ids: string[] = [];
  for (let i = 1; i <= 3; i++) ids.push((await project(i)).data.id);
  const fourth = await project(4);
  assert.equal(fourth.status, 409);
  assert.equal(fourth.error.code, "plan_limit");
  for (let i = 1; i <= 3; i++) assert.equal((await contract(ids[0], i)).status, 201);
  assert.equal((await contract(ids[0], 4)).error.code, "plan_limit");

  const before = (await api("GET", "/api/v1/billing")).data;
  assert.equal(before.current.plan, "free");
  assert.equal(before.address, TREASURY);
  assert.deepEqual(before.plans.map((p: any) => [p.id, p.pricePot]), [["free", "0"], ["builder", "25"], ["team", "100"]]);

  // the worker saw a transfer from a wallet; the account then links that wallet
  const wallet = (await canonicalSs58("5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"))!;
  const now = new Date().toISOString();
  await h.store.recordPayment({ networkId: "portaldot-v3-live", block: 10, eventIndex: 1, blockHash: "0xa", fromAddress: wallet, toAddress: TREASURY, amount: potToPlanck("25").toString(), plan: "builder", price: prices.builder.toString(), userId: null, paidAt: now, creditedAt: null, createdAt: now });
  assert.equal((await api("GET", "/api/v1/billing")).data.current.plan, "free", "an unlinked wallet gets nothing");
  const me = (await api("GET", "/api/v1/auth/me")).data.user;
  await h.store.setWallet(me.id, wallet);

  const after = (await api("GET", "/api/v1/billing")).data;
  assert.equal(after.current.plan, "builder");
  assert.deepEqual(after.payments.map((p: any) => [p.amountPot, p.block]), [["25", 10]]);
  assert.equal((await project(4)).status, 201);
  assert.equal((await contract(ids[0], 4)).status, 201);
});
