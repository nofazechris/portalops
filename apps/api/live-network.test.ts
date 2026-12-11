import { test, type TestContext } from "node:test";
import { readFileSync } from "node:fs";
import { startApi } from "./test-harness.ts";
import assert from "node:assert/strict";
import { createInkNetwork, liveNetworkConfig, type LiveNetworkConfig } from "../../packages/chain-adapters/ink-network.ts";
import type { NativeChain } from "../../packages/chain-adapters/native.ts";

const cfg = liveNetworkConfig({}) as LiveNetworkConfig;
const fake = (genesisHash: string, closed: { n: number } = { n: 0 }): NativeChain => ({
  genesisHash,
  getHead: async () => ({ number: 1234, hash: "0xaa" }),
  getBlock: async (n) => ({ number: n, hash: "0xaa" }),
  getFinalized: async () => null,
  getContractEvents: async () => [],
  contractExists: async () => true,
  close: async () => { closed.n++; },
});

test("V3 Live has defaults, and an empty URL turns it off", () => {
  assert.equal(cfg.rpcUrl, "wss://live-v3-node.portaldot.dev");
  assert.equal(cfg.chainId, 780780777);
  assert.equal(liveNetworkConfig({ PORTALDOT_LIVE_NATIVE_RPC_URL: "" }), null);
  assert.equal(liveNetworkConfig({ PORTALDOT_LIVE_NATIVE_RPC_URL: "wss://my-node.example" })?.rpcUrl, "wss://my-node.example");
});

test("the expected chain is reported as connected, and one connection is shared", async () => {
  let connects = 0;
  const net = createInkNetwork(cfg, async () => { connects++; return fake(cfg.genesisHash); });
  const [a, b] = await Promise.all([net.check(), net.check()]);
  assert.equal(a.chainIdVerified, true);
  assert.equal(b.headBlock, 1234);
  assert.equal(await net.contractExists("5abc"), true);
  assert.equal(connects, 1);
});

test("a node serving a different chain is refused, not read", async () => {
  const closed = { n: 0 };
  const net = createInkNetwork(cfg, async () => fake("0x" + "11".repeat(32), closed));
  const r = await net.check();
  assert.equal(r.chainIdVerified, false);
  assert.equal(r.headBlock, null);
  assert.match(r.error ?? "", /genesis/);
  await assert.rejects(() => net.chain(), /genesis/);
  assert.ok(closed.n >= 1);
});

test("a failed connection is retried on the next call", async () => {
  let attempts = 0;
  const net = createInkNetwork(cfg, async () => { if (++attempts === 1) throw new Error("node down"); return fake(cfg.genesisHash); });
  assert.equal((await net.check()).error, "node down");
  assert.equal((await net.check()).headBlock, 1234);
});

const meta = JSON.parse(readFileSync(new URL("../../packages/examples/ink/portal_ping_ink.metadata.json", import.meta.url), "utf8"));
const ADDRESS = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY";

async function api(t: TestContext, live?: ReturnType<typeof createInkNetwork>) {
  const h = await startApi(undefined, live ? { live } : {});
  t.after(() => h.close());
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(h.base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: r.status, json: (await r.json()) as any };
  };
  await call("POST", "/api/v1/auth/signup", { email: `live${Date.now()}${Math.random()}@example.com`, password: "live-test-password-123" });
  return call;
}

test("a V3 Live project reports the live chain, takes only ink! contracts, and checks them there", async (t) => {
  const live = createInkNetwork(cfg, async () => fake(cfg.genesisHash));
  const call = await api(t, live);
  const nets = (await call("GET", "/api/v1/networks")).json.data;
  assert.deepEqual(nets.map((n: any) => [n.id, n.runtime]), [["portaldot-v3-testnet", "evm"], ["portaldot-v3-live", "ink"]]);

  const project = (await call("POST", "/api/v1/projects", { name: "Live", networkId: "portaldot-v3-live" })).json.data;
  assert.equal(project.networkId, "portaldot-v3-live");
  const status = (await call("GET", `/api/v1/projects/${project.id}/network/status`)).json.data;
  assert.equal(status.network, "Portaldot V3 Live");
  assert.equal(status.chainId, 780780777);
  assert.equal(status.headBlock, 1234);
  assert.equal(status.connection, "connected");

  const solidity = await call("POST", `/api/v1/projects/${project.id}/contracts`, { address: "0x" + "11".repeat(20) });
  assert.equal(solidity.status, 422);
  assert.match(JSON.stringify(solidity.json), /only Rust \(ink!\)/);

  const added = await call("POST", `/api/v1/projects/${project.id}/contracts`, { type: "ink", address: ADDRESS, abi: meta });
  assert.equal(added.status, 201, JSON.stringify(added.json));
  const checked = await call("POST", `/api/v1/contracts/${added.json.data.id}/test`);
  assert.equal(checked.json.data.codeFound, true, "asked the live chain (the testnet probe has no ink! connection here)");
});

test("without V3 Live configured, it cannot be chosen and testnet projects are unchanged", async (t) => {
  const call = await api(t);
  const refused = await call("POST", "/api/v1/projects", { name: "Live", networkId: "portaldot-v3-live" });
  assert.equal(refused.status, 422);
  const project = (await call("POST", "/api/v1/projects", { name: "Testnet" })).json.data;
  assert.equal(project.networkId, "portaldot-v3-testnet");
  const status = (await call("GET", `/api/v1/projects/${project.id}/network/status`)).json.data;
  assert.equal(status.chainId, 420420777);
});
