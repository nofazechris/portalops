// Watches the operator's address on Portaldot V3 Live for plan payments. Only finalized blocks are read, so a recorded payment cannot be undone
// by a reorganisation. Read-only: PortalOps never signs or sends anything.
import { canonicalSs58, type NativeChain } from "../../packages/chain-adapters/native.ts";
import { POT_DECIMALS, purchase, type BillingConfig } from "../../packages/billing/plans.ts";
import type { SqlStore } from "../../packages/database/sql-store.ts";

export const PAYMENT_LOOKBACK = 1_000; // blocks read back on the very first pass (about 100 minutes)
export const PAYMENT_BATCH = 300;

/** The cursor belongs to the receiving address: a new address starts its own. */
export const paymentCursor = (address: string) => `billing:${address}`;

export interface ScanOptions {
  chain: NativeChain;
  store: SqlStore;
  billing: BillingConfig;
  networkId: string;
  maxBlocks?: number;
  now?: () => Date;
}

export async function scanPaymentsOnce({ chain, store, billing, networkId, maxBlocks = PAYMENT_BATCH, now = () => new Date() }: ScanOptions): Promise<{ checkedThrough: number | null; behind: boolean; recorded: number }> {
  if (!chain.getTransfersTo) throw new Error("This chain reader cannot see transfers.");
  const decimals = chain.decimals?.();
  if (decimals !== POT_DECIMALS) throw new Error(`The chain reports ${decimals} decimals, not ${POT_DECIMALS}: amounts would be wrong, so nothing is recorded.`);
  const finalized = await chain.getFinalized();
  if (!finalized) throw new Error("The node did not report a finalized block.");

  const key = paymentCursor(billing.address);
  const cursor = await store.getCursor(key, networkId);
  const from = cursor ? cursor.block + 1 : Math.max(1, finalized.number - PAYMENT_LOOKBACK);
  if (from > finalized.number) return { checkedThrough: cursor?.block ?? null, behind: false, recorded: 0 };
  const to = Math.min(finalized.number, from + maxBlocks - 1);

  let recorded = 0;
  for (const t of await chain.getTransfersTo(from, to, billing.address)) {
    const sender = await canonicalSs58(t.from);
    if (!sender || sender === billing.address) continue;
    const bought = purchase(t.amount, billing.prices);
    const user = await store.getUserByWallet(sender);
    const added = await store.recordPayment({
      networkId, block: t.blockNumber, eventIndex: t.eventIndex, blockHash: t.blockHash, fromAddress: sender, toAddress: billing.address,
      amount: t.amount.toString(), plan: bought?.plan ?? null, price: bought ? bought.price.toString() : null,
      userId: user?.id ?? null, paidAt: t.at, creditedAt: user ? t.at : null, createdAt: now().toISOString(),
    });
    if (added) { recorded++; if (user) await store.audit("billing.payment", user.id, null, { block: t.blockNumber, amount: t.amount.toString() }); }
  }

  // The cursor moves only after every payment in the range is stored; a crash in between re-reads it, and recording is idempotent.
  const end = await chain.getBlock(to);
  if (!end) throw new Error(`Block ${to} has no hash yet`);
  await store.setCursor(key, networkId, to, end.hash);
  return { checkedThrough: to, behind: to < finalized.number, recorded };
}
