import { api } from "../api.js";
import { timeAgo, useApi, useSession } from "../state.jsx";
import { CopyButton, ErrorBox, Loading, PageHead } from "../ui.jsx";
import WalletFlow from "../WalletFlow.jsx";

const dim = { fontSize: 12.5, color: "var(--dim)", lineHeight: 1.5 };
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** The account's plan, what each one allows, and how to pay for one in POT from the linked wallet. PortalOps only reads the chain. */
export default function Plan() {
  const { user, refreshUser } = useSession();
  const { data, error, loading, reload } = useApi(() => api.billing(), [user?.id, user?.walletAddress], { enabled: !!user, refreshMs: 10_000 });

  if (!user) return <><PageHead title="Plan" sub="Sign in to see your plan." /></>;
  if (loading) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  if (!data.enabled) return <PageHead title="Plan" sub="Paid plans are not open yet. Everything available today is free to use." />;

  const { current, plans, address, wallet, payments, lastCheckedAt, network } = data;
  const delayed = !lastCheckedAt || Date.now() - Date.parse(lastCheckedAt) > 10 * 60_000;
  return (
    <div>
      <PageHead title="Plan" sub={current.until ? `You are on ${current.plan === "team" ? "Team" : "Builder"} until ${day(current.until)}.` : "You are on the Free plan."} />

      <div className="grid" style={{ marginTop: 20, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        {plans.map((p) => (
          <div key={p.id} className="card" style={p.id === current.plan ? { borderColor: "var(--accent)" } : undefined}>
            <h2 className="h2 sm">{p.name}{p.id === current.plan && <span className="pill" style={{ marginLeft: 8 }}>Current</span>}</h2>
            <div style={{ fontSize: 22, fontWeight: 600, marginTop: 10 }}>{p.pricePot === "0" ? "Free" : `${p.pricePot} POT`}{p.pricePot !== "0" && <span style={dim}> / 30 days</span>}</div>
            <div style={{ ...dim, marginTop: 8 }}>{p.projects} projects<br />{p.contractsPerProject} contracts in each</div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginTop: 14, maxWidth: 640 }}>
        <h2 className="h2 sm">Pay with POT</h2>
        {!wallet ? (
          <>
            <div style={{ ...dim, margin: "8px 0 12px" }}>First link the wallet you will pay from, so your payment can be recognised. You sign a short message: no transaction, no fee.</div>
            <WalletFlow purpose="link" label="Link Portaldot Wallet" onProof={async (proof) => { await api.walletLink(proof); await refreshUser(); }} />
          </>
        ) : (
          <>
            <ol style={{ ...dim, paddingLeft: 18, margin: "10px 0" }}>
              <li>Open your wallet on <b>{network}</b>.</li>
              <li>From <code>{wallet.slice(0, 8)}…{wallet.slice(-6)}</code>, send POT to the address below.</li>
              <li>This page updates by itself, usually within a minute.</li>
            </ol>
            <div className="mono" style={{ fontSize: 12.5, wordBreak: "break-all" }}>{address} <CopyButton text={address} /></div>
            <div style={{ ...dim, marginTop: 10 }}>The Team price or more buys Team time; less buys Builder time, in proportion to the amount. Send only on {network}, only from your linked wallet. A transfer on the chain cannot be reversed.</div>
          </>
        )}
        {delayed && <div className="banner warn" style={{ marginTop: 12, marginBottom: 0 }}>Payment checking is behind right now. A payment you make is still picked up when it catches up.</div>}
        {!delayed && <div style={{ ...dim, marginTop: 10 }}>Chain last checked {timeAgo(lastCheckedAt)}.</div>}
      </div>

      {payments.length > 0 && (
        <div className="card" style={{ marginTop: 14, maxWidth: 640 }}>
          <h2 className="h2 sm">Your payments</h2>
          {payments.map((p) => (
            <div key={`${p.block}-${p.paidAt}-${p.amountPot}`} style={{ ...dim, display: "flex", justifyContent: "space-between", gap: 12, marginTop: 8 }}>
              <span>{day(p.paidAt)} · block {p.block}</span>
              <span>{p.amountPot} POT{!p.plan && " (too small to add time)"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
