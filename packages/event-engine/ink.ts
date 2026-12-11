import { createHash } from "node:crypto";
import type { RawInkEvent } from "../chain-adapters/native.ts";
import type { FinalityStatus, NormalizedEvent } from "../shared-types/index.ts";

// Decoding for ink! (Rust) contracts on Portaldot's native runtime. The contract's metadata file (the .contract / metadata.json that
// `cargo contract build` writes) plays the role the ABI plays for Solidity: it names the events and types their arguments.

/** The part of @polkadot/api-contract's Abi that PortalOps uses. */
export interface InkAbi {
  decodeEvent(record: unknown): { args: InkCodec[]; event: { identifier: string; args: { name: string }[] } };
  /** Each event's argument names exactly as the contract declares them (the library camelCases them: `is_origin` would come back as `isOrigin`). */
  argLabels?: Record<string, string[]>;
}
interface InkCodec { toJSON(): unknown; toString(): string; toRawType(): string; toBigInt?: () => bigint; isNone?: boolean; isSome?: boolean; unwrap?: () => InkCodec }

/** Loads ink! metadata (JSON object or string). Throws if it is not valid ink! metadata. Loaded lazily: polkadot-js is large. */
export async function loadInkAbi(metadata: unknown): Promise<InkAbi> {
  const { Abi } = await import("@polkadot/api-contract");
  const abi = new Abi(metadata as Record<string, unknown>) as unknown as InkAbi;
  const parsed = (typeof metadata === "string" ? JSON.parse(metadata) : metadata) as { spec?: { events?: { label?: string; args?: { label?: string }[] }[] } } | null;
  abi.argLabels = Object.fromEntries((parsed?.spec?.events ?? []).filter((e) => typeof e.label === "string").map((e) => [e.label as string, (e.args ?? []).map((a) => String(a.label))]));
  return abi;
}

/** Event names a piece of ink! metadata declares, without decoding anything. */
export function inkEventNames(metadata: unknown): string[] {
  const events = (metadata as { spec?: { events?: { label?: string }[] } } | null)?.spec?.events;
  return Array.isArray(events) ? events.map((e) => e.label).filter((l): l is string => typeof l === "string") : [];
}

/** True when the object looks like ink! contract metadata rather than a Solidity ABI. */
export function looksLikeInkMetadata(x: unknown): boolean {
  const o = x as { spec?: unknown; types?: unknown; source?: unknown } | null;
  return !!o && typeof o === "object" && !Array.isArray(o) && !!o.spec && Array.isArray(o.types) && !!o.source;
}

/**
 * Stable identity for a native event (PRD §10.3): project + chain (genesis hash) + block hash + position in the block. A block's events
 * have a fixed order, so the position identifies the event; the block hash means a reorganised event is a distinct one.
 */
export function inkEventId(projectId: string, genesisHash: string, blockHash: string, eventIndex: number): string {
  return "evt_" + createHash("sha256").update(`ink:${projectId}:${genesisHash.toLowerCase()}:${blockHash.toLowerCase()}:${eventIndex}`).digest("hex").slice(0, 32);
}

/** One decoded argument as plain JSON: integers as decimal strings (like the EVM path), accounts as SS58, bytes as hex. */
function plain(c: InkCodec): unknown {
  const raw = c.toRawType();
  if (/^[ui](8|16|32|64|128|256)$/.test(raw)) return c.toString();
  // Type aliases such as `Balance` (u128) report the alias as their raw type, and the library's JSON for an integer is a number while it is small and a hex
  // string once it passes 2^53 (about 90 tPOT at 14 decimals): the same field would change type as it grows. Every integer becomes a decimal string.
  if (typeof c.toBigInt === "function") return c.toBigInt().toString();
  if (c.isNone === true) return null;
  if (c.isSome === true && typeof c.unwrap === "function") return plain(c.unwrap());
  const j = c.toJSON();
  return j === undefined ? null : j;
}

export interface InkNormalizeContext {
  /** Which Portaldot network the block came from. Default: the V3 testnet. */
  network?: import("../shared-types/index.ts").NetworkId;
  projectId: string;
  chainId: number;
  genesisHash: string;
  /** Metadata loaded with loadInkAbi, keyed by canonical contract address. Events from unknown contracts are stored undecoded. */
  abis?: Map<string, InkAbi>;
  now?: () => Date;
  finalityStatus?: FinalityStatus;
}

const ZERO_HASH = "0x" + "0".repeat(64);

export function normalizeInkEvent(raw: RawInkEvent, ctx: InkNormalizeContext): NormalizedEvent {
  const abi = ctx.abis?.get(raw.contract);
  let eventName: string | null = null;
  let payload: Record<string, unknown> | null = null;
  if (abi) {
    try {
      const bytes = Uint8Array.from(Buffer.from(raw.data.replace(/^0x/, ""), "hex"));
      const topics = raw.topics.map((t) => ({ toHex: () => t }));
      // The two shapes of an event record that the library reads (topics on the record, or as the third event field).
      const d = abi.decodeEvent({ event: { data: [raw.contract, bytes, topics] }, topics });
      eventName = d.event.identifier.split("::").pop() ?? d.event.identifier; // the library qualifies it with the module path
      // Keep the names the contract declared (snake_case stays snake_case): a consumer reads the contract's own source, not the library's spelling.
      const declared = abi.argLabels?.[eventName];
      payload = Object.fromEntries(d.event.args.map((a, i) => [declared?.[i] ?? a.name, plain(d.args[i])]));
    } catch {
      // Metadata present but this event does not match it: keep the raw bytes, mark undecoded. Never invent a name.
    }
  }
  return {
    id: inkEventId(ctx.projectId, ctx.genesisHash, raw.blockHash, raw.eventIndex),
    projectId: ctx.projectId,
    network: ctx.network ?? "portaldot-v3-testnet",
    source: "native",
    chainId: ctx.chainId,
    contractAddress: raw.contract,
    eventName,
    decoded: eventName !== null,
    topics: raw.topics.map((t) => t.toLowerCase()),
    data: raw.data,
    payload,
    transactionHash: (raw.extrinsicHash ?? ZERO_HASH).toLowerCase(),
    transactionIndex: raw.extrinsicIndex ?? 0,
    blockNumber: raw.blockNumber,
    blockHash: raw.blockHash.toLowerCase(),
    eventIndex: raw.eventIndex,
    observedAt: (ctx.now ?? (() => new Date()))().toISOString(),
    processingStatus: "persisted",
    finalityStatus: ctx.finalityStatus ?? "included",
  };
}
