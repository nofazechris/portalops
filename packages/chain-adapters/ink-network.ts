import type { NativeChain } from "./native.ts";

/**
 * Portaldot V3 Live: a second network next to the V3 testnet. No public EVM RPC for it is known, so only Rust (ink!) contracts can be
 * watched there, through the native node. Everything here is read-only: nothing is ever signed or sent.
 */
export const LIVE_NETWORK_ID = "portaldot-v3-live";

export interface LiveNetworkConfig {
  id: typeof LIVE_NETWORK_ID;
  label: string;
  rpcUrl: string;
  /** The chain is recognised by its first block: a node answering with a different one is never read. */
  genesisHash: string;
  /** The id recorded on every event (what the runtime reports as its EVM chain id). */
  chainId: number;
}

/** The V3 Live settings. PORTALDOT_LIVE_NATIVE_RPC_URL="" turns the network off. */
export function liveNetworkConfig(env: Record<string, string | undefined> = process.env): LiveNetworkConfig | null {
  const rpcUrl = env.PORTALDOT_LIVE_NATIVE_RPC_URL ?? "wss://live-v3-node.portaldot.dev";
  if (!rpcUrl.trim()) return null;
  return {
    id: LIVE_NETWORK_ID,
    label: "Portaldot V3 Live",
    rpcUrl: rpcUrl.trim(),
    genesisHash: env.PORTALDOT_LIVE_GENESIS_HASH || "0x6e7f1f24628d2fa3a1ac81a8b45157c63b1037fee4123a7664aae2c55cdbbc36",
    chainId: Number(env.PORTALDOT_LIVE_CHAIN_ID || 780780777),
  };
}

export interface InkNetwork {
  id: typeof LIVE_NETWORK_ID;
  label: string;
  chainId: number;
  check(): Promise<{ chainIdVerified: boolean; reportedChainId: number | null; headBlock: number | null; latencyMs: number; error: string | null }>;
  contractExists(address: string): Promise<boolean>;
  /** The connected chain, for reading events. Throws if the node is not the expected chain. */
  chain(): Promise<NativeChain>;
  /** Drops the connection, so the next call reconnects. */
  reset(): Promise<void>;
}

const connectNative = async (url: string): Promise<NativeChain> => {
  const { PolkadotNativeChain } = await import("./native.ts"); // loaded on first use: most servers never need it
  return PolkadotNativeChain.connect(url);
};

export function createInkNetwork(cfg: LiveNetworkConfig, connect: (url: string) => Promise<NativeChain> = connectNative): InkNetwork {
  let open: Promise<NativeChain> | null = null;
  const reset = async () => {
    const dead = open;
    open = null;
    if (dead) await dead.then((c) => c.close()).catch(() => { /* already gone */ });
  };
  const chain = async (): Promise<NativeChain> => {
    open ??= connect(cfg.rpcUrl).then(async (c) => {
      if (c.genesisHash.toLowerCase() === cfg.genesisHash.toLowerCase()) return c;
      await c.close();
      throw new Error(`The node at ${cfg.rpcUrl} is not ${cfg.label} (its genesis block differs).`);
    });
    try { return await open; } catch (e) { open = null; throw e; }
  };
  return {
    id: cfg.id,
    label: cfg.label,
    chainId: cfg.chainId,
    chain,
    reset,
    async check() {
      const started = Date.now();
      try {
        const head = await (await chain()).getHead();
        return { chainIdVerified: true, reportedChainId: cfg.chainId, headBlock: head.number, latencyMs: Date.now() - started, error: null };
      } catch (e) {
        await reset();
        return { chainIdVerified: false, reportedChainId: null, headBlock: null, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
      }
    },
    async contractExists(address) {
      try { return await (await chain()).contractExists(address); } catch (e) { await reset(); throw e; }
    },
  };
}
