import { useState } from "react";
import { api } from "./api.js";
import { EXTENSION_URL, connectWallet, proveWithWallet, waitForWallets } from "./portaldotWallet.js";
import "./walletFlow.css";

const short = (a) => `${a.slice(0, 8)}…${a.slice(-6)}`;

/**
 * One button that walks through connecting a wallet and signing: find it, pick an account if there are several, sign, and hand the proof to `onProof`.
 * Used to sign in and to link a wallet to an account.
 */
export default function WalletFlow({ purpose = "signin", label, onProof, className = "wf-btn" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [missing, setMissing] = useState(false);
  const [choice, setChoice] = useState(null); // { ext, accounts } while the user picks an account

  async function finish(ext, address) {
    setBusy(true); setError(null);
    try { await onProof(await proveWithWallet(api, ext, address, purpose)); setChoice(null); }
    catch (e) { setError(e.message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function start() {
    setBusy(true); setError(null); setMissing(false); setChoice(null);
    try {
      const wallets = await waitForWallets();
      if (!wallets.length) { setMissing(true); return; }
      const { ext, accounts } = await connectWallet(wallets[0]);
      if (accounts.length > 1) { setChoice({ ext, accounts }); return; }
      await finish(ext, accounts[0].address);
    } catch (e) { setError(e.message || "Something went wrong."); }
    finally { setBusy(false); }
  }

  return (
    <div className="wf">
      <button type="button" className={className} disabled={busy} onClick={start}>
        <span className="wf-mark" aria-hidden="true" />
        {busy ? "Waiting for your wallet…" : label}
      </button>
      {choice && (
        <div className="wf-accounts" role="group" aria-label="Choose an account">
          <span className="wf-note">Choose an account</span>
          {choice.accounts.map((a) => (
            <button type="button" key={a.address} className="wf-account" disabled={busy} onClick={() => finish(choice.ext, a.address)}>
              <b>{a.name || "Account"}</b><code>{short(a.address)}</code>
            </button>
          ))}
        </div>
      )}
      {missing && (
        <div className="wf-note" role="status">
          No wallet found in this browser. <a href={EXTENSION_URL} target="_blank" rel="noopener noreferrer">Get the Portaldot Extension</a>, then reload this page.
        </div>
      )}
      {error && <div className="wf-error" role="alert">{error}</div>}
    </div>
  );
}
