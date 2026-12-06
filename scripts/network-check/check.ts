// npm run network:check [-- <native ws url> [<evm rpc url>]]
//
// READ-ONLY. Asks a Portaldot node about itself and says whether PortalOps can run there: Solidity (EVM), Rust (ink! 5), or neither. Nothing is signed or sent.
// With no arguments it checks the network this server is configured for (PORTALDOT_NATIVE_RPC_URL and PORTALDOT_EVM_RPC_URL, else the V3 testnet).
// Exit code 0 when PortalOps can watch something there, 2 when it cannot, 1 when the node could not be reached.
import { ApiPromise, WsProvider } from "@polkadot/api";
import { assessNetwork, type NetworkFacts } from "../../packages/chain-adapters/capabilities.ts";

const native = process.argv[2] ?? process.env.PORTALDOT_NATIVE_RPC_URL ?? "wss://test-node-v3.portaldot.dev";
const evmRpc = process.argv[3] ?? (process.argv[2] ? undefined : process.env.PORTALDOT_EVM_RPC_URL ?? "https://test-evm-rpc-v3.portaldot.dev");

// polkadot-js can throw from inside its socket handler when a node closes the connection: report that cleanly instead of a stack trace.
process.on("uncaughtException", (e) => { console.error("the connection failed:", String(e.message).slice(0, 120)); process.exit(1); });
const guard = setTimeout(() => { console.error("no answer within 90 seconds"); process.exit(1); }, 90_000);

console.log(`Native node : ${native}`);
console.log(`EVM RPC     : ${evmRpc ?? "(not given)"}\n`);

let facts: NetworkFacts;
try {
  const api = await ApiPromise.create({ provider: new WsProvider(native), noInitWarn: true });
  const chain = (await api.rpc.system.chain()).toString();
  const pallets = api.runtimeMetadata.asLatest.pallets.map((p) => p.name.toString());
  const contractsCalls = api.tx.contracts ? Object.keys(api.tx.contracts) : null;
  const schedule = (api.consts.contracts?.schedule as { toJSON(): { limits?: { eventTopics?: number } } } | undefined)?.toJSON();

  let blockTimeSeconds: number | null = null;
  let headBlock: number | null = null;
  try {
    const head = await api.rpc.chain.getHeader();
    headBlock = head.number.toNumber();
    const now = (await api.query.timestamp.now()).toNumber();
    const older = await (await api.at(await api.rpc.chain.getBlockHash(Math.max(1, headBlock - 50)))).query.timestamp.now();
    blockTimeSeconds = (now - older.toNumber()) / Math.min(50, headBlock - 1) / 1000;
  } catch { /* a pruning node may not serve old blocks: the block time stays unknown */ }

  let evmChainId: number | null = null;
  if (evmRpc) {
    try {
      const r = await fetch(evmRpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }), signal: AbortSignal.timeout(10_000) });
      const j = (await r.json()) as { result?: string };
      if (j.result) evmChainId = parseInt(j.result, 16);
    } catch { /* an EVM RPC that does not answer is reported as such */ }
  }

  facts = {
    chain, runtimeName: api.runtimeVersion.specName.toString(), specVersion: api.runtimeVersion.specVersion.toNumber(), ss58Prefix: api.registry.chainSS58 ?? null,
    tokenSymbol: api.registry.chainTokens[0] ?? null, tokenDecimals: api.registry.chainDecimals[0] ?? null, pallets, contractsCalls,
    contractsEventTopicLimit: schedule?.limits?.eventTopics ?? null, evmChainId, evmRpcGiven: !!evmRpc, blockTimeSeconds, headBlock,
  };
  await api.disconnect();
} catch (e) {
  console.error("Could not read the node:", e instanceof Error ? e.message.slice(0, 160) : e);
  process.exit(1);
}
clearTimeout(guard);

const a = assessNetwork(facts);
console.log(`Network     : ${facts.chain} (runtime ${facts.runtimeName} ${facts.specVersion}, head block ${facts.headBlock ?? "?"})`);
console.log(`Token       : ${facts.tokenSymbol ?? "?"}, ${facts.tokenDecimals ?? "?"} decimals | address prefix ${facts.ss58Prefix ?? "?"} | block time ${facts.blockTimeSeconds === null ? "?" : facts.blockTimeSeconds.toFixed(1) + " s"}`);
console.log(`\nSolidity (EVM)   : ${a.evm.support.toUpperCase().padEnd(7)} ${a.evm.reason}`);
console.log(`Rust (ink! 5)    : ${a.ink5.support.toUpperCase().padEnd(7)} ${a.ink5.reason}`);
for (const n of a.notes) console.log(`note             : ${n}`);
console.log(`\n${a.verdict}`);
process.exit(a.evm.support === "yes" || a.ink5.support === "yes" ? 0 : 2);
