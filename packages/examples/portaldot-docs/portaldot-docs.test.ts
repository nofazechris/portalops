import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { encodeAbiParameters, getAddress, keccak256, pad, toHex, type Abi } from "viem";
import { compileInWorker, verifySource } from "../../verification/verify.ts";
import { normalizeEvmLog } from "../../event-engine/normalize.ts";
import { compareToReceipt, parseReceipt } from "../../event-engine/chain-check.ts";

// PortalOps against the sample contracts in Portaldot's own documentation. The documentation tells developers to poll eth_getLogs and decode by hand;
// these tests check that PortalOps does the same job correctly on the documentation's own example, including its `immutable` field (the part of a
// deployed contract's code that differs from what the compiler produces).

const SOURCE = readFileSync(new URL("./Counter.sol", import.meta.url), "utf8");
const OWNER = "0xf24FF3a9CF04c71Dbc94D0b566f7A27B94566cac"; // the documentation's example account ("Alith"), used only as a value
const CONTRACT = "0x" + "c0".repeat(20);

/** What the chain stores: the compiled runtime code with the constructor's `immutable` values written into their slots. */
function deployed(runtimeHex: string, immutables: [number, number][], value: string): string {
  let hex = runtimeHex.replace(/^0x/, "");
  for (const [start, len] of immutables) hex = hex.slice(0, start * 2) + pad(value as `0x${string}`, { size: len }).slice(2) + hex.slice(start * 2 + len * 2);
  return "0x" + hex;
}

test("docs sample Counter: compiles for paris and for cancun, and has the immutable `owner`", { timeout: 120_000 }, async () => {
  for (const evmVersion of ["paris", "cancun"]) {
    const r = await compileInWorker({ name: "Counter.sol", source: SOURCE, evmVersion, optimizerRuns: 200 });
    assert.equal(r.ok, true, r.errors.join("\n"));
    const c = r.contracts.find((x) => x.name === "Counter")!;
    assert.ok(c.immutables.length >= 1, "the owner immutable is found");
    assert.deepEqual(c.abi.filter((x: any) => x.type === "event").map((x: any) => x.name), ["NumberChanged"]);
  }
});

test("docs sample Counter: the registry proves the deployed code (immutable filled in) equals the source, for either EVM version", { timeout: 180_000 }, async () => {
  for (const evmVersion of ["paris", "cancun"]) {
    const r = await compileInWorker({ name: "Contract.sol", source: SOURCE, evmVersion, optimizerRuns: 200 });
    const c = r.contracts.find((x) => x.name === "Counter")!;
    const onChain = deployed(c.runtimeHex, c.immutables, OWNER);
    assert.notEqual(onChain, c.runtimeHex, "the deployed code differs from the template, as on a real chain");

    const v = await verifySource({ source: SOURCE, onChainCode: onChain });
    assert.equal(v.ok, true, JSON.stringify(v));
    if (v.ok) {
      assert.equal(v.name, "Counter");
      assert.equal(v.match, "full", "immutable slots are masked, so this is an exact match, not just 'same logic'");
      assert.equal(v.settings.evmVersion, evmVersion, "the verifier finds the EVM version the contract was compiled with");
    }
  }
});

test("docs sample Counter: a NumberChanged log is decoded into a named event and confirmed against the chain's receipt", { timeout: 120_000 }, async () => {
  const r = await compileInWorker({ name: "Counter.sol", source: SOURCE, evmVersion: "paris", optimizerRuns: 200 });
  const abi = r.contracts.find((x) => x.name === "Counter")!.abi as Abi;

  const topic0 = keccak256(toHex("NumberChanged(address,uint256)"));
  const log = {
    address: CONTRACT, topics: [topic0, pad(OWNER.toLowerCase() as `0x${string}`, { size: 32 })], data: encodeAbiParameters([{ type: "uint256" }], [43n]),
    blockNumber: 1000, blockHash: "0x" + "b1".repeat(32), transactionHash: "0x" + "a1".repeat(32), transactionIndex: 0, logIndex: 2, removed: false,
  };
  const e = normalizeEvmLog(log, { projectId: "p", chainId: 420420777, abis: new Map([[CONTRACT, abi]]) });
  assert.equal(e.eventName, "NumberChanged");
  assert.equal(e.decoded, true);
  assert.deepEqual(e.payload, { by: getAddress(OWNER), newValue: "43" }, "the argument is named, the address checksummed and the big number a string");

  // the same log as the chain's receipt would return it (hex quantities)
  const hex = (n: number) => "0x" + n.toString(16);
  const receipt = parseReceipt({ status: "0x1", blockNumber: hex(1000), blockHash: log.blockHash, transactionHash: log.transactionHash, logs: [{ ...log, blockNumber: hex(1000), logIndex: hex(2) }] });
  assert.equal(compareToReceipt(e, receipt, 1012).verdict, "verified");
  assert.equal(compareToReceipt({ ...e, data: encodeAbiParameters([{ type: "uint256" }], [44n]) }, receipt).verdict, "mismatch", "an altered value is caught");
});
