import { BlockUnavailableError } from "./errors.ts";

// Reads the raw `System.Events` storage value of a range of native blocks, in one of two ways:
//  - `state_queryStorage`: one call that lists the blocks where the value changed. By far the cheapest, but a node can refuse it to outside
//    callers ("RPC call is unsafe to be called externally"). Portaldot V3 Live does; the V3 testnet does not.
//  - `state_getStorage` for each block: always allowed, more requests. They go out a few at a time, because these nodes drop a connection that floods them.
// Both give the same answer, so callers never need to know which one was used.

export type RpcCall = <T>(method: string, params?: unknown[]) => Promise<T>;

export interface EventValues {
  /** The value at `from`, then at every later block where it is different, in block order. A block that is not listed has the value of the one before it. */
  changes: { number: number; value: string | null }[];
  /** The block hashes learned on the way (always `from` and `to`). */
  hashes: Map<number, string>;
}

/** Single-block reads in flight at once. */
const PARALLEL = 8;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isPruned = (e: unknown): boolean => /discarded|pruned|unknown block|not found|State already|header not found/i.test(message(e));
/** The node does not offer this method to us. Checked before isPruned: "Method not found" is about the method, not about a missing block. */
const isRefused = (e: unknown): boolean => /unsafe to be called|method not found/i.test(message(e));

export class EventStorage {
  private readonly call: RpcCall;
  private readonly key: string;
  private rangeRefused = false; // remembered for as long as the connection lives, so a refusing node is asked once
  constructor(call: RpcCall, key: string) { this.call = call; this.key = key; }

  async read(from: number, to: number): Promise<EventValues> {
    try {
      if (!this.rangeRefused) {
        try { return await this.readRange(from, to); } catch (e) {
          if (!isRefused(e)) throw e;
          this.rangeRefused = true;
        }
      }
      return await this.readEachBlock(from, to);
    } catch (e) {
      if (!isRefused(e) && isPruned(e)) throw new BlockUnavailableError(from, "the node has discarded that block's state");
      throw e;
    }
  }

  /** The hashes of consecutive blocks, in one request. */
  private async hashesOf(numbers: number[]): Promise<Map<number, string>> {
    const got = await this.call<(string | null)[]>("chain_getBlockHash", [numbers]);
    return new Map(numbers.map((n, i) => {
      if (!got[i]) throw new Error(`Block ${n} has no hash yet`);
      return [n, got[i]];
    }));
  }

  private async readRange(from: number, to: number): Promise<EventValues> {
    const hashes = await this.hashesOf(to === from ? [from] : [from, to]);
    const [listed, first] = await Promise.all([
      this.call<{ block: string; changes: [string, string | null][] }[]>("state_queryStorage", [[this.key], hashes.get(from), hashes.get(to)]),
      this.call<string | null>("state_getStorage", [this.key, hashes.get(from)]),
    ]);
    const changes: EventValues["changes"] = [];
    for (let i = 0; i < listed.length; i += PARALLEL) {
      const slice = listed.slice(i, i + PARALLEL);
      const heads = await Promise.all(slice.map((c) => this.call<{ number: string } | null>("chain_getHeader", [c.block])));
      slice.forEach((c, j) => {
        const head = heads[j];
        if (!head) throw new Error(`Block ${c.block} has no header`);
        changes.push({ number: Number.parseInt(head.number, 16), value: c.changes[0]?.[1] ?? null });
      });
    }
    changes.sort((a, b) => a.number - b.number);
    if (!changes.length || changes[0].number > from) changes.unshift({ number: from, value: first }); // make sure the start is covered
    return { changes, hashes };
  }

  private async readEachBlock(from: number, to: number): Promise<EventValues> {
    const numbers = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const hashes = await this.hashesOf(numbers);
    const changes: EventValues["changes"] = [];
    for (let i = 0; i < numbers.length; i += PARALLEL) {
      const slice = numbers.slice(i, i + PARALLEL);
      const values = await Promise.all(slice.map((n) => this.call<string | null>("state_getStorage", [this.key, hashes.get(n)])));
      slice.forEach((n, j) => { if (!changes.length || changes[changes.length - 1].value !== values[j]) changes.push({ number: n, value: values[j] }); });
    }
    return { changes, hashes };
  }
}
