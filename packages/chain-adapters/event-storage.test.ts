import test from "node:test";
import assert from "node:assert/strict";
import { BlockUnavailableError } from "./errors.ts";
import { EventStorage, type RpcCall } from "./event-storage.ts";

const KEY = "0xevents";
const UNSAFE = "4003: RPC call is unsafe to be called externally"; // word for word what Portaldot V3 Live answers

/** A node whose System.Events value at block n is values[n]. `refuse` maps a method to the error it answers with. */
function fakeNode(values: string[], refuse: Record<string, string> = {}) {
  const asked: string[] = [];
  let inFlight = 0, most = 0;
  const hash = (n: number) => (n < values.length ? `0xh${n}` : null);
  const num = (h: string) => Number(h.slice(3));
  const answer = (method: string, params: any[]): unknown => {
    if (refuse[method]) throw new Error(refuse[method]);
    if (method === "chain_getBlockHash") return Array.isArray(params[0]) ? params[0].map(hash) : hash(params[0]);
    if (method === "chain_getHeader") return { number: "0x" + num(params[0]).toString(16) };
    if (method === "state_getStorage") { assert.equal(params[0], KEY); return values[num(params[1])]; }
    if (method === "state_queryStorage") {
      const [keys, from, to] = params; assert.deepEqual(keys, [KEY]);
      const out: unknown[] = [];
      for (let n = num(from); n <= num(to); n++) if (n === num(from) || values[n] !== values[n - 1]) out.push({ block: hash(n), changes: [[KEY, values[n]]] });
      return out;
    }
    throw new Error(`unexpected ${method}`);
  };
  const call = (async (method: string, params: unknown[] = []) => {
    asked.push(method); most = Math.max(most, ++inFlight);
    await new Promise((r) => setImmediate(r));
    try { return answer(method, params); } finally { inFlight--; }
  }) as RpcCall;
  return { call, asked, most: () => most, count: (m: string) => asked.filter((x) => x === m).length };
}
const VALUES = ["g", "a", "a", "b", "b", "b", "a", "c", "c", "d", ...Array(30).fill("d"), "e"];

test("event storage: a node that refuses the range call gives exactly the same answer, block by block", async () => {
  for (const [from, to] of [[1, 9], [2, 2], [4, 8], [1, VALUES.length - 1], [12, 30]]) {
    const open = await new EventStorage(fakeNode(VALUES).call, KEY).read(from, to);
    const strict = await new EventStorage(fakeNode(VALUES, { state_queryStorage: UNSAFE }).call, KEY).read(from, to);
    assert.deepEqual(strict.changes, open.changes, `blocks ${from} to ${to}`);
    // and both rebuild what each block really holds
    for (let n = from; n <= to; n++) assert.equal(strict.changes.filter((c) => c.number <= n).at(-1)?.value, VALUES[n], `block ${n}`);
    for (const r of [open, strict]) assert.deepEqual([r.hashes.get(from), r.hashes.get(to)], [`0xh${from}`, `0xh${to}`]);
  }
});

test("event storage: the refused call is tried once per connection, and single reads are paced", async () => {
  const node = fakeNode(VALUES, { state_queryStorage: UNSAFE });
  const s = new EventStorage(node.call, KEY);
  await s.read(1, 20); await s.read(21, 40);
  assert.equal(node.count("state_queryStorage"), 1);
  assert.equal(node.count("chain_getBlockHash"), 3, "hashes come in one request per range, not one per block");
  assert.ok(node.most() <= 8, `at most 8 at once, saw ${node.most()}`);
});

test("event storage: a node that allows the range call is never read block by block", async () => {
  const node = fakeNode(VALUES);
  await new EventStorage(node.call, KEY).read(1, 40);
  assert.equal(node.count("state_queryStorage"), 1);
  assert.equal(node.count("state_getStorage"), 1);
});

test("event storage: discarded blocks are skippable, but a refusal or an outage never is (skipping would lose events)", async () => {
  const pruned = "4003: Client error: UnknownBlock: State already discarded for 0xh1";
  await assert.rejects(new EventStorage(fakeNode(VALUES, { state_queryStorage: pruned }).call, KEY).read(1, 5), BlockUnavailableError);
  await assert.rejects(new EventStorage(fakeNode(VALUES, { state_queryStorage: UNSAFE, state_getStorage: pruned }).call, KEY).read(1, 5), BlockUnavailableError);
  for (const why of [UNSAFE, "-32601: Method not found", "Native RPC state_getStorage timed out"]) {
    await assert.rejects(new EventStorage(fakeNode(VALUES, { state_queryStorage: why, state_getStorage: why }).call, KEY).read(1, 5), (e: Error) => !(e instanceof BlockUnavailableError) && e.message === why);
  }
  await assert.rejects(new EventStorage(fakeNode(VALUES, { state_queryStorage: UNSAFE }).call, KEY).read(38, 60), /has no hash yet/);
});

test("event storage: a timeout on the range call is not taken for a refusal", async () => {
  const node = fakeNode(VALUES, { state_queryStorage: "Native RPC state_queryStorage timed out" });
  const s = new EventStorage(node.call, KEY);
  await assert.rejects(s.read(1, 5), /timed out/); await assert.rejects(s.read(1, 5), /timed out/);
  assert.equal(node.count("state_queryStorage"), 2);
});
