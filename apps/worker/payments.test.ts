import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../../packages/database/store.ts";
import { canonicalSs58, type NativeChain, type NativeTransfer } from "../../packages/chain-adapters/native.ts";
import { potToPlanck, type BillingConfig } from "../../packages/billing/plans.ts";
import { paymentCursor, scanPaymentsOnce } from "./payments.ts";

const TREASURY = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY";
const PAYER = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty";
const billing: BillingConfig = { address: TREASURY, prices: { builder: potToPlanck("25"), team: potToPlanck("100") } };
const NET = "portaldot-v3-live";

function fakeChain(finalized: number, transfers: NativeTransfer[], decimals = 14) {
  const ranges: [number, number][] = [];
  const chain = {
    genesisHash: "0x1",
    decimals: () => decimals,
    getFinalized: async () => ({ number: finalized, hash: "0xf" }),
    getBlock: async (n: number) => ({ number: n, hash: "0x" + n }),
    getTransfersTo: async (from: number, to: number) => { ranges.push([from, to]); return transfers.filter((t) => t.blockNumber >= from && t.blockNumber <= to); },
  } as unknown as NativeChain;
  return { chain, ranges };
}
const transfer = (block: number, pot: string, over: Partial<NativeTransfer> = {}): NativeTransfer => ({ from: PAYER, amount: potToPlanck(pot), blockNumber: block, blockHash: "0x" + block, eventIndex: 2, at: "2026-12-01T10:00:00.000Z", ...over });

async function setup() {
  const store = await openStore(":memory:");
  const user = (await store.createUser("payer@example.com", "x", { walletAddress: (await canonicalSs58(PAYER))! }))!;
  return { store, user };
}

test("a payment from a linked wallet is recorded once, and the cursor moves on", async () => {
  const { store, user } = await setup();
  const { chain, ranges } = fakeChain(5_000, [transfer(4_990, "25")]);
  const first = await scanPaymentsOnce({ chain, store, billing, networkId: NET, maxBlocks: 2_000 });
  assert.deepEqual(first, { checkedThrough: 5_000, behind: false, recorded: 1 });
  assert.deepEqual(ranges[0], [4_000, 5_000], "the first pass reads back a little way");
  const [p] = await store.listPaymentsByUser(user.id);
  assert.equal(p.plan, "builder");
  assert.equal(p.creditedAt, p.paidAt);

  // the same range again (as after a crash before the cursor was saved) adds nothing
  await store.setCursor(paymentCursor(TREASURY), NET, 3_999, "0x");
  assert.equal((await scanPaymentsOnce({ chain, store, billing, networkId: NET, maxBlocks: 2_000 })).recorded, 0);
  assert.equal((await store.listPaymentsByUser(user.id)).length, 1);
});

test("a long gap is read in batches until it has caught up", async () => {
  const { store } = await setup();
  await store.setCursor(paymentCursor(TREASURY), NET, 100, "0x");
  const { chain, ranges } = fakeChain(1_000, [transfer(950, "100")]);
  const passes = [];
  for (let i = 0; i < 4; i++) passes.push(await scanPaymentsOnce({ chain, store, billing, networkId: NET, maxBlocks: 300 }));
  assert.deepEqual(ranges, [[101, 400], [401, 700], [701, 1_000]]);
  assert.deepEqual(passes.map((p) => [p.behind, p.recorded]), [[true, 0], [true, 0], [false, 1], [false, 0]]);
});

test("a payment from an unknown wallet waits for the person who proves it is theirs", async () => {
  const store = await openStore(":memory:");
  const { chain } = fakeChain(500, [transfer(499, "25")]);
  assert.equal((await scanPaymentsOnce({ chain, store, billing, networkId: NET, maxBlocks: 500 })).recorded, 1);
  const user = (await store.createUser("late@example.com", "x"))!;
  assert.equal((await store.listPaymentsByUser(user.id)).length, 0);
  assert.equal(await store.claimPayments(user.id, (await canonicalSs58(PAYER))!, "2026-12-02T00:00:00.000Z"), 1);
  assert.equal((await store.listPaymentsByUser(user.id))[0].creditedAt, "2026-12-02T00:00:00.000Z");
  const other = (await store.createUser("other@example.com", "x"))!;
  assert.equal(await store.claimPayments(other.id, (await canonicalSs58(PAYER))!, "2026-12-03T00:00:00.000Z"), 0, "it cannot be claimed twice");
});

test("nothing is recorded when the chain's unit is not what the prices assume", async () => {
  const { store, user } = await setup();
  const { chain } = fakeChain(500, [transfer(499, "25")], 12);
  await assert.rejects(scanPaymentsOnce({ chain, store, billing, networkId: NET }), /decimals/);
  assert.equal((await store.listPaymentsByUser(user.id)).length, 0);
  assert.equal(await store.getCursor(paymentCursor(TREASURY), NET), null);
});
