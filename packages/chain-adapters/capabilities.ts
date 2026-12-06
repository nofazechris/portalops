// What can PortalOps do on a given Portaldot network? Decided from facts a node reports about itself, so the answer to "is this endpoint usable?" is a command,
// not a guess. The facts are collected by scripts/network-check/check.ts; this file only judges them, so it needs no network and is easy to test.

export interface NetworkFacts {
  /** `system_chain`, for display. */
  chain: string;
  runtimeName: string;
  specVersion: number;
  ss58Prefix: number | null;
  tokenSymbol: string | null;
  tokenDecimals: number | null;
  /** Names of the runtime's pallets (modules). */
  pallets: string[];
  /** Names of the calls the Contracts pallet accepts, e.g. "instantiateWithCode". Null when there is no Contracts pallet. */
  contractsCalls: string[] | null;
  /** The most topics one contract event may carry (schedule.limits.eventTopics). Null when unknown. */
  contractsEventTopicLimit: number | null;
  /** Chain id from `eth_chainId` on an EVM RPC, when one was given and answered. */
  evmChainId: number | null;
  /** Whether an EVM RPC address was supplied at all. */
  evmRpcGiven: boolean;
  blockTimeSeconds: number | null;
  headBlock: number | null;
}

export type Support = "yes" | "no" | "unknown";
export interface Assessment {
  /** Solidity contracts: can PortalOps watch them here? */
  evm: { support: Support; reason: string };
  /** ink! 5 (Rust) contracts, which is what cargo-contract 5 builds. */
  ink5: { support: Support; reason: string };
  /** The one-line takeaway. */
  verdict: string;
  /** Things worth knowing that are not blockers. */
  notes: string[];
}

/** An ink! 5 event with two indexed fields carries three topics: its signature plus both. */
const INK5_TOPICS_NEEDED = 3;

export function assessNetwork(f: NetworkFacts): Assessment {
  const has = (p: string) => f.pallets.includes(p);
  const notes: string[] = [];

  // ---- Solidity
  let evm: Assessment["evm"];
  const runtimeEvm = has("Revive") || has("EVM") || has("Ethereum");
  if (!runtimeEvm) evm = { support: "no", reason: "the runtime has no EVM pallet (Revive, EVM or Ethereum), so Solidity contracts cannot run here" };
  else if (f.evmChainId !== null) evm = { support: "yes", reason: `the runtime has an EVM pallet and the EVM RPC answers with chain id ${f.evmChainId}` };
  else if (!f.evmRpcGiven) evm = { support: "unknown", reason: "the runtime has an EVM pallet, but no EVM RPC address was given to check" };
  else evm = { support: "no", reason: "the runtime has an EVM pallet, but the EVM RPC did not answer eth_chainId" };

  // ---- ink! 5
  let ink5: Assessment["ink5"];
  const calls = f.contractsCalls;
  if (!has("Contracts") || calls === null) ink5 = { support: "no", reason: "the runtime has no Contracts pallet" };
  else if (calls.includes("claimSurcharge") || !calls.includes("uploadCode")) {
    ink5 = { support: "no", reason: "the Contracts pallet is an old, rent-based version (no uploadCode, a single-number gas limit): ink! 5 contracts are refused" };
  } else if (f.contractsEventTopicLimit !== null && f.contractsEventTopicLimit < INK5_TOPICS_NEEDED) {
    ink5 = { support: "no", reason: `events may carry only ${f.contractsEventTopicLimit} topics, fewer than the ${INK5_TOPICS_NEEDED} an event with two indexed fields needs` };
  } else ink5 = { support: "yes", reason: "the Contracts pallet is a current version (uploadCode, storage deposits, weight v2)" };

  if (f.blockTimeSeconds !== null && f.blockTimeSeconds > 12) notes.push(`blocks take about ${Math.round(f.blockTimeSeconds)} s, so events and finality arrive slowly (testnet V3: about 6 s)`);
  if (f.ss58Prefix !== null && f.ss58Prefix !== 42) notes.push(`the address prefix is ${f.ss58Prefix}, not 42: PortalOps shows Rust (ink!) addresses with prefix 42 today`);
  if (f.tokenDecimals !== null && f.tokenDecimals !== 14) notes.push(`the token has ${f.tokenDecimals} decimals, not 14`);

  const verdict =
    evm.support === "yes" && ink5.support === "yes" ? "PortalOps can watch both Solidity and Rust (ink! 5) contracts on this network."
    : evm.support === "yes" ? "PortalOps can watch Solidity contracts here. Rust (ink! 5) contracts are not supported."
    : evm.support === "unknown" ? `Give the EVM RPC address to finish the check; the runtime itself looks capable of Solidity.${ink5.support === "yes" ? " Rust (ink! 5) contracts are supported." : ""}`
    : ink5.support === "yes" ? "PortalOps can watch Rust (ink! 5) contracts here. Solidity is not available."
    : "PortalOps has nothing to watch here: this network runs neither Solidity nor ink! 5 contracts.";
  return { evm, ink5, verdict, notes };
}
