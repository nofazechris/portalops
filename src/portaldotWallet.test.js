import test from "node:test";
import assert from "node:assert/strict";
import { Keyring } from "@polkadot/keyring";
import { cryptoWaitReady } from "@polkadot/util-crypto";
import { hexToU8a, u8aToHex, u8aToString, u8aWrapBytes } from "@polkadot/util";
import { connectWallet, listWallets, proveWithWallet, signMessage, waitForWallets } from "./portaldotWallet.js";
import { startApi } from "../apps/api/test-harness.ts";

await cryptoWaitReady();
const alice = new Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri("//Alice");

/** A wallet that behaves like a Polkadot-style extension: signRaw gets hex, wraps it in <Bytes> and signs with a real key. */
function fakeExtension({ accounts = [{ address: alice.address, name: "Alice", type: "sr25519" }], allow = true, reject = false } = {}) {
  const asked = [];
  return {
    asked,
    enable: async (appName) => {
      asked.push(appName);
      if (!allow) throw new Error("Rejected");
      return {
        accounts: { get: async () => accounts },
        signer: { signRaw: async ({ data, type }) => { if (reject) throw new Error("Cancelled"); assert.equal(type, "bytes"); return { id: 1, signature: u8aToHex(alice.sign(u8aWrapBytes(u8aToString(hexToU8a(data))))) }; } },
      };
    },
  };
}

test("listWallets: finds injected wallets, Portaldot's first, and ignores junk", () => {
  const w = { injectedWeb3: { talisman: fakeExtension(), "portaldot-js": fakeExtension(), broken: { version: "1" } } };
  const found = listWallets(w);
  assert.deepEqual(found.map((x) => x.label), ["Portaldot Wallet", "Talisman"]);
  assert.deepEqual(listWallets({}), []);
  assert.deepEqual(listWallets(undefined), []);
});

test("waitForWallets: a wallet that announces itself late is still found; none gives an empty list", async () => {
  const w = {};
  setTimeout(() => { w.injectedWeb3 = { "portaldot-js": fakeExtension() }; }, 150);
  assert.equal((await waitForWallets(w, 1000)).length, 1);
  assert.deepEqual(await waitForWallets({}, 120), []);
});

test("connectWallet: asks as PortalOps, keeps only Substrate accounts, and explains a refusal", async () => {
  const ext = fakeExtension({ accounts: [{ address: "0x" + "11".repeat(20), type: "ethereum" }, { address: alice.address, type: "sr25519" }] });
  const [wallet] = listWallets({ injectedWeb3: { "portaldot-js": ext } });
  const r = await connectWallet(wallet);
  assert.deepEqual(ext.asked, ["PortalOps"]);
  assert.deepEqual(r.accounts.map((a) => a.address), [alice.address]);
  const [refusing] = listWallets({ injectedWeb3: { "portaldot-js": fakeExtension({ allow: false }) } });
  await assert.rejects(() => connectWallet(refusing), /did not allow PortalOps/);
  const [empty] = listWallets({ injectedWeb3: { "portaldot-js": fakeExtension({ accounts: [] }) } });
  await assert.rejects(() => connectWallet(empty), /did not share an account/);
});

test("signMessage: a rejected signature is explained, and a wallet that cannot sign says so", async () => {
  const [wallet] = listWallets({ injectedWeb3: { "portaldot-js": fakeExtension({ reject: true }) } });
  const { ext } = await connectWallet(wallet);
  await assert.rejects(() => signMessage(ext, alice.address, "hi"), /rejected the signature/);
  await assert.rejects(() => signMessage({}, alice.address, "hi"), /cannot sign/);
});

test("end to end: the browser module and the real API sign a person in with a wallet", async (t) => {
  const h = await startApi();
  t.after(() => h.close());
  const post = async (path, body) => {
    const r = await fetch(h.base + path, { method: "POST", headers: { "content-type": "application/json", origin: h.base }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error.message);
    return { data: j.data, cookie: r.headers.get("set-cookie") };
  };
  const api = { walletChallenge: async (address, purpose) => (await post("/api/v1/auth/wallet/challenge", { address, purpose })).data };
  const [wallet] = listWallets({ injectedWeb3: { "portaldot-js": fakeExtension() } });
  const { ext, accounts } = await connectWallet(wallet);
  const proof = await proveWithWallet(api, ext, accounts[0].address);
  assert.match(proof.message, /Sign in to PortalOps/);
  const signedIn = await post("/api/v1/auth/wallet/signin", proof);
  assert.equal(signedIn.data.user.walletAddress, alice.address);
  assert.match(signedIn.cookie, /HttpOnly/, "a normal session cookie");
});
