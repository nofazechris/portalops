import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Sign in with a Portaldot (Substrate) wallet. The server writes a short message naming this site, the purpose, the address and an expiry; the wallet signs
// exactly those words; the server checks the signature against the address. No password, no transaction, no funds. The message is only accepted if the server
// itself wrote it (an HMAC travels with it), it has not expired, it was written for this site and this purpose, and it has not been used before.

export const WALLET_CHALLENGE_TTL_MS = 5 * 60_000;
export type WalletPurpose = "signin" | "link";

const PURPOSE_LINE: Record<WalletPurpose, string> = {
  signin: "Sign in to PortalOps with this wallet.",
  link: "Link this wallet to your PortalOps account so it can sign you in.",
};

export interface WalletChallenge { purpose: WalletPurpose; address: string; origin: string; nonce: string; expiresAt: number; account: string | null }

/** The words the wallet shows and signs. Every line matters: it is parsed back and compared. */
export function buildMessage(c: WalletChallenge): string {
  return [
    PURPOSE_LINE[c.purpose],
    "",
    `Address: ${c.address}`,
    `Site: ${c.origin}`,
    ...(c.account ? [`Account: ${c.account}`] : []),
    `Nonce: ${c.nonce}`,
    `Expires: ${new Date(c.expiresAt).toISOString()}`,
    "",
    "Signing is free. It sends no transaction and moves no funds.",
  ].join("\n");
}

export function parseMessage(message: string): WalletChallenge | null {
  const lines = message.split("\n");
  const purpose = (Object.keys(PURPOSE_LINE) as WalletPurpose[]).find((p) => PURPOSE_LINE[p] === lines[0]);
  const field = (name: string) => lines.find((l) => l.startsWith(name + ": "))?.slice(name.length + 2) ?? null;
  const address = field("Address"), origin = field("Site"), nonce = field("Nonce"), expires = field("Expires");
  if (!purpose || !address || !origin || !nonce || !expires) return null;
  const expiresAt = Date.parse(expires);
  if (!Number.isFinite(expiresAt)) return null;
  const parsed: WalletChallenge = { purpose, address, origin, nonce, expiresAt, account: field("Account") };
  return buildMessage(parsed) === message ? parsed : null; // nothing added, removed or reordered
}

const mac = (key: Buffer, message: string) => createHmac("sha256", key).update("portalops-wallet-challenge\0" + message).digest("base64url");

export function issueChallenge(key: Buffer, input: { purpose: WalletPurpose; address: string; origin: string; account?: string | null; now: Date }): { message: string; token: string; expiresAt: string } {
  const expiresAt = input.now.getTime() + WALLET_CHALLENGE_TTL_MS;
  const message = buildMessage({ purpose: input.purpose, address: input.address, origin: input.origin, account: input.account ?? null, nonce: randomBytes(16).toString("hex"), expiresAt });
  return { message, token: mac(key, message), expiresAt: new Date(expiresAt).toISOString() };
}

export type ChallengeProblem = "not_issued_here" | "expired" | "wrong_purpose" | "wrong_address" | "wrong_site" | "wrong_account";

/** Everything about the message except the signature and single use. */
export function checkChallenge(key: Buffer, input: { message: string; token: string; purpose: WalletPurpose; address: string; origin: string; account?: string | null; now: Date }): { ok: true; challenge: WalletChallenge } | { ok: false; problem: ChallengeProblem } {
  const expected = Buffer.from(mac(key, input.message)), given = Buffer.from(input.token);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, problem: "not_issued_here" };
  const c = parseMessage(input.message);
  if (!c) return { ok: false, problem: "not_issued_here" };
  if (c.expiresAt <= input.now.getTime()) return { ok: false, problem: "expired" };
  if (c.purpose !== input.purpose) return { ok: false, problem: "wrong_purpose" };
  if (c.address !== input.address) return { ok: false, problem: "wrong_address" };
  if (c.origin !== input.origin) return { ok: false, problem: "wrong_site" };
  if ((c.account ?? null) !== (input.account ?? null)) return { ok: false, problem: "wrong_account" };
  return { ok: true, challenge: c };
}

/**
 * Whether `signature` is the address's signature over the message. Extensions wrap raw messages in <Bytes>…</Bytes> before signing (so a message can never be
 * mistaken for a transaction); the library accepts either form. Works for sr25519, ed25519 and ecdsa Substrate accounts. Loaded lazily: the library is large.
 */
export async function verifyWalletSignature(message: string, signature: string, address: string): Promise<boolean> {
  const { cryptoWaitReady, signatureVerify } = await import("@polkadot/util-crypto");
  await cryptoWaitReady();
  try { return signatureVerify(message, signature, address).isValid; } catch { return false; }
}

/** Accounts made by signing in with a wallet have no email. This unroutable placeholder (.invalid is reserved) fills the column; it is random so nobody can take it first. */
export const WALLET_EMAIL_DOMAIN = "wallet.portalops.invalid";
export const walletPlaceholderEmail = () => `w-${randomBytes(12).toString("hex")}@${WALLET_EMAIL_DOMAIN}`;
export const isPlaceholderEmail = (email: string) => email.endsWith("@" + WALLET_EMAIL_DOMAIN);
