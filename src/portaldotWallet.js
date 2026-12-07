// Talking to a Portaldot (Substrate) wallet extension with no library. Such extensions announce themselves on window.injectedWeb3: each entry has enable(),
// which asks the user for permission and returns their accounts and a signer. PortalOps only ever asks it to sign a short message. It never sees a key,
// never builds a transaction and never moves funds.

export const EXTENSION_URL = "https://chromewebstore.google.com/detail/portaldot-extension/cpdecangbhmfijmlmjglfcocfpaojceo";

const NAMES = { "polkadot-js": "Polkadot extension", "talisman": "Talisman", "subwallet-js": "SubWallet" };
const label = (key) => (/portal/i.test(key) ? "Portaldot Wallet" : NAMES[key] ?? key);

/** The wallets this page can see, Portaldot's first. */
export function listWallets(w = typeof window !== "undefined" ? window : undefined) {
  return Object.entries(w?.injectedWeb3 ?? {})
    .filter(([, p]) => typeof p?.enable === "function")
    .map(([key, p]) => ({ key, label: label(key), isPortaldot: /portal/i.test(key), enable: (appName) => p.enable(appName) }))
    .sort((a, b) => Number(b.isPortaldot) - Number(a.isPortaldot) || a.key.localeCompare(b.key));
}

/** Extensions can announce themselves a moment after the page loads, so look for a little while before saying there is none. */
export async function waitForWallets(w = typeof window !== "undefined" ? window : undefined, ms = 1200) {
  const until = Date.now() + ms;
  let found = listWallets(w);
  while (!found.length && Date.now() < until) { await new Promise((r) => setTimeout(r, 100)); found = listWallets(w); }
  return found;
}

/** Asks the user to allow PortalOps, and returns the Substrate accounts they share (Ethereum-style accounts are left out: they cannot sign these messages). */
export async function connectWallet(wallet) {
  let ext;
  try { ext = await wallet.enable("PortalOps"); }
  catch { throw new Error(`${wallet.label} did not allow PortalOps to connect. Open the wallet and allow this site, then try again.`); }
  const accounts = ((await ext.accounts.get()) ?? []).filter((a) => a.type !== "ethereum" && !String(a.address).startsWith("0x"));
  if (!accounts.length) throw new Error(`${wallet.label} did not share an account. Create one in the wallet, then try again.`);
  return { ext, accounts };
}

const toHex = (text) => "0x" + [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function signMessage(ext, address, message) {
  if (!ext?.signer?.signRaw) throw new Error("This wallet cannot sign messages.");
  try {
    const r = await ext.signer.signRaw({ address, data: toHex(message), type: "bytes" });
    return r.signature;
  } catch (e) {
    throw new Error(/cancel|reject|denied/i.test(String(e?.message)) ? "You rejected the signature in your wallet." : "The wallet could not sign the message.");
  }
}

/** Gets a message from the server, has the wallet sign it, and returns what the server needs to check it. */
export async function proveWithWallet(api, ext, address, purpose = "signin") {
  const challenge = await api.walletChallenge(address, purpose);
  const signature = await signMessage(ext, address, challenge.message);
  return { address, message: challenge.message, token: challenge.token, signature };
}
