import test from "node:test";
import assert from "node:assert/strict";
import { assessNetwork, type NetworkFacts } from "./capabilities.ts";

// The facts below were read from the two real networks on 2026-12-04 (see docs/architecture/network-compatibility.md section 8).
const MAINNET: NetworkFacts = {
  chain: "Portaldot Mainnet", runtimeName: "portaldot", specVersion: 1002, ss58Prefix: 42, tokenSymbol: "POT", tokenDecimals: 14,
  pallets: ["System", "Balances", "Staking", "Contracts", "Sudo", "Assets", "Treasury"],
  contractsCalls: ["call", "instantiateWithCode", "instantiate", "claimSurcharge"],
  contractsEventTopicLimit: 2, evmChainId: null, evmRpcGiven: false, blockTimeSeconds: 60, headBlock: 2798860,
};
const TESTNET: NetworkFacts = {
  chain: "PortaldotV3 Test", runtimeName: "portaldot-v3", specVersion: 3002, ss58Prefix: 42, tokenSymbol: "tPOT", tokenDecimals: 14,
  pallets: ["System", "Balances", "Contracts", "Revive", "Sudo", "Assets"],
  contractsCalls: ["callOldWeight", "instantiateOldWeight", "uploadCode", "removeCode", "setCode", "call", "instantiateWithCode", "instantiate", "migrate"],
  contractsEventTopicLimit: 4, evmChainId: 420420777, evmRpcGiven: true, blockTimeSeconds: 6, headBlock: 745613,
};

test("assessNetwork: the real mainnet today runs neither Solidity nor ink! 5, and says why", () => {
  const a = assessNetwork(MAINNET);
  assert.equal(a.evm.support, "no");
  assert.match(a.evm.reason, /no EVM pallet/);
  assert.equal(a.ink5.support, "no");
  assert.match(a.ink5.reason, /old, rent-based/);
  assert.match(a.verdict, /nothing to watch/);
  assert.ok(a.notes.some((n) => /60 s/.test(n)), "the slow blocks are mentioned");
});

test("assessNetwork: the real V3 testnet supports both", () => {
  const a = assessNetwork(TESTNET);
  assert.equal(a.evm.support, "yes");
  assert.match(a.evm.reason, /420420777/);
  assert.equal(a.ink5.support, "yes");
  assert.match(a.verdict, /both Solidity and Rust/);
  assert.deepEqual(a.notes, []);
});

test("assessNetwork: an EVM-capable runtime without a checked RPC is 'unknown', not a guess", () => {
  const a = assessNetwork({ ...TESTNET, evmChainId: null, evmRpcGiven: false });
  assert.equal(a.evm.support, "unknown");
  assert.match(a.verdict, /Give the EVM RPC/);
  const dead = assessNetwork({ ...TESTNET, evmChainId: null, evmRpcGiven: true });
  assert.equal(dead.evm.support, "no", "an RPC that was given but did not answer is a no");
});

test("assessNetwork: a modern Contracts pallet that allows too few event topics is refused for ink! 5", () => {
  const a = assessNetwork({ ...TESTNET, contractsEventTopicLimit: 2 });
  assert.equal(a.ink5.support, "no");
  assert.match(a.ink5.reason, /only 2 topics/);
});

test("assessNetwork: a chain with no Contracts pallet, and unusual address and token settings, are reported", () => {
  const a = assessNetwork({ ...TESTNET, pallets: ["System", "Balances", "Revive"], contractsCalls: null, ss58Prefix: 5, tokenDecimals: 12 });
  assert.equal(a.ink5.support, "no");
  assert.match(a.ink5.reason, /no Contracts pallet/);
  assert.equal(a.evm.support, "yes");
  assert.match(a.verdict, /Solidity contracts here/);
  assert.equal(a.notes.length, 2);
});
