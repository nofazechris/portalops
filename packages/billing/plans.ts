// Plans paid in POT on Portaldot V3 Live. A person sends POT from the wallet linked to their account to the operator's address; the worker
// sees the finalized transfer and records it. This file is the arithmetic: what a payment buys, and which plan is running now.
// Nothing here (or anywhere in PortalOps) holds a user's key or funds, or builds a transaction.

export const POT_DECIMALS = 14; // Portaldot's native unit
export const PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

export type PaidPlan = "builder" | "team";
export type Plan = "free" | PaidPlan;
const RANK: Record<Plan, number> = { free: 0, builder: 1, team: 2 };

/** What each plan allows. Limits apply when something new is added; nothing that already exists is removed when a plan ends. */
export const PLAN_LIMITS: Record<Plan, { projects: number; contractsPerProject: number }> = {
  free: { projects: 3, contractsPerProject: 3 },
  builder: { projects: 10, contractsPerProject: 20 },
  team: { projects: 20, contractsPerProject: 100 },
};

export interface Prices { builder: bigint; team: bigint } // planck per 30 days
export interface BillingConfig { address: string; prices: Prices }

/** Plans are on only when the operator names the address that receives them (PORTALOPS_BILLING_ADDRESS). There is deliberately no default. */
export async function billingFromEnv(env: Record<string, string | undefined>, canonical: (address: string) => Promise<string | null>): Promise<BillingConfig | null> {
  const raw = (env.PORTALOPS_BILLING_ADDRESS || "").trim();
  if (!raw) return null;
  const address = await canonical(raw);
  if (!address) throw new Error("PORTALOPS_BILLING_ADDRESS is not a valid Portaldot address. Money would be lost, so the server will not start with it.");
  return { address, prices: pricesFromEnv(env) };
}

/** "25" or "12.5" POT as planck. Throws on anything that is not a positive amount: a wrong price must stop the server, not be guessed. */
export function potToPlanck(text: string): bigint {
  const m = /^(\d{1,12})(?:\.(\d{1,14}))?$/.exec(text.trim());
  if (!m) throw new Error(`Not a POT amount: "${text}"`);
  const planck = BigInt(m[1] + (m[2] ?? "").padEnd(POT_DECIMALS, "0"));
  if (planck <= 0n) throw new Error("A price must be above zero.");
  return planck;
}

export function formatPot(planck: bigint): string {
  const s = planck.toString().padStart(POT_DECIMALS + 1, "0");
  const whole = s.slice(0, -POT_DECIMALS), part = s.slice(-POT_DECIMALS).replace(/0+$/, "");
  return part ? `${whole}.${part}` : whole;
}

export const pricesFromEnv = (env: Record<string, string | undefined>): Prices => {
  const prices = { builder: potToPlanck(env.PORTALOPS_PRICE_BUILDER_POT || "25"), team: potToPlanck(env.PORTALOPS_PRICE_TEAM_POT || "100") };
  if (prices.team <= prices.builder) throw new Error("PORTALOPS_PRICE_TEAM_POT must be higher than PORTALOPS_PRICE_BUILDER_POT.");
  return prices;
};

/**
 * What one transfer buys: the Team price or more buys Team time, less buys Builder time, always in proportion to the amount (so nothing sent is
 * lost to rounding up or down to whole months). An amount worth less than one day of Builder buys nothing.
 */
export function purchase(amount: bigint, prices: Prices): { plan: PaidPlan; price: bigint } | null {
  if (amount >= prices.team) return { plan: "team", price: prices.team };
  if (amount * 30n >= prices.builder) return { plan: "builder", price: prices.builder };
  return null;
}

/** A recorded payment, with the price that applied when it was recorded (so changing prices never rewrites the past). */
export interface Paid { plan: PaidPlan; amount: bigint; price: bigint; creditedAt: string }

/**
 * The plan running at `now`, worked out from the payments in order. Paying again for the same plan adds time. Moving up converts what is left of the
 * cheaper plan into time on the dearer one at equal value; a smaller payment during a dearer plan adds the same value of time to it.
 */
export function subscriptionAt(payments: Paid[], now: Date): { plan: Plan; until: string | null } {
  let plan: Plan = "free", until = 0, price = 0n;
  for (const p of [...payments].sort((a, b) => a.creditedAt.localeCompare(b.creditedAt))) {
    const t = Date.parse(p.creditedAt);
    const bought = Number((p.amount * BigInt(PERIOD_MS)) / p.price);
    const left = plan !== "free" && until > t ? until - t : 0;
    if (!left) { plan = p.plan; price = p.price; until = t + bought; }
    else if (p.plan === plan) { until += bought; price = p.price; }
    else if (RANK[p.plan] > RANK[plan]) { until = t + bought + Number((BigInt(left) * price) / p.price); plan = p.plan; price = p.price; }
    else until += Number((BigInt(bought) * p.price) / price);
  }
  return plan !== "free" && until > now.getTime() ? { plan, until: new Date(until).toISOString() } : { plan: "free", until: null };
}
