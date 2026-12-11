import { useState } from "react";
import { Link } from "../router.jsx";
import { api } from "../api.js";
import { timeAgo, useApi, useSession } from "../state.jsx";
import SiteShell from "./SiteShell.jsx";

const TOPICS = [
  ["question", "A question about how it works"],
  ["problem", "Something isn't working"],
  ["account", "My account or my data"],
  ["business", "Using PortalOps for my business"],
  ["security", "A security concern"],
  ["other", "Something else"],
];

const FAQ = [
  ["My webhook deliveries are failing", <>Open <b>Diagnostics</b> in the dashboard: it names the likely cause (your server's answer, a timeout, a blocked address). After you fix it, use <b>Replay</b> to send the missed events again. <Link href="/docs/guides/troubleshooting">Troubleshooting guide</Link>.</>],
  ["My contract's events don't show up", <>Check that the contract is on the same network as the project, that you added the right address, and (for a Rust contract) that you uploaded its metadata file. Setting <b>Start from block</b> to the block where it was deployed captures its history. <Link href="/docs/guides/troubleshooting">Troubleshooting guide</Link>.</>],
  ["Which networks does PortalOps support?", <>The Portaldot V3 testnet (Solidity and Rust contracts) and Portaldot V3 Live (Rust contracts only for now). The original mainnet has no EVM and rejects ink! 5 contracts, so there is nothing to watch there. <Link href="/docs/architecture/network-compatibility">Details</Link>.</>],
  ["How do I check that a webhook really came from PortalOps?", <>Every delivery is signed. Verify the signature with your webhook's secret before trusting it. <Link href="/docs/guides/webhooks">Webhook guide</Link>.</>],
  ["I lost my two-factor device", <>Sign in with one of your recovery codes, then set two-factor up again in Settings. If you have no codes left, write to us from the Support form and say so.</>],
  ["How do I delete my account and data?", <>Choose "My account or my data" in the form and tell us what to delete. Data that came from the public blockchain stays public: we can remove our copy, not the chain's.</>],
];

export default function Support() {
  const { user } = useSession();
  const [f, setF] = useState({ email: "", category: "question", subject: "", message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const [problem, setProblem] = useState(null);
  const mine = useApi(() => api.mySupport(), [user?.id], { enabled: !!user });
  const err = (path) => problem?.details?.find((d) => d.path === path)?.message;
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const email = f.email || user?.email || "";

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setProblem(null);
    try {
      const r = await api.support({ ...f, email });
      setSent(r.reference);
      setF({ email: f.email, category: "question", subject: "", message: "", website: "" });
      if (user) mine.reload();
    } catch (x) { setProblem(x); } finally { setBusy(false); }
  }

  return (
    <SiteShell>
      <header className="sp-head">
        <h1 className="lp-h1" style={{ fontSize: 44, margin: 0, letterSpacing: "-0.03em" }}>How can we help?</h1>
        <p style={{ fontSize: 16.5, color: "var(--fg-3)", maxWidth: 640, margin: "14px 0 0", lineHeight: 1.55 }}>Find a quick answer below, or write to us. We reply to the address you give.</p>
      </header>

      <section className="sp-grid">
        <div>
          <h2 className="pg-h2">Write to us</h2>
          {sent ? (
            <div className="pg-msg ok" role="status">
              Thanks, we have your message. Your reference is <b className="mono">{sent}</b>. {user ? "Any answer will also show on this page." : "We'll reply to the email address you gave."}
              <div style={{ marginTop: 10 }}><button className="btn secondary small" onClick={() => setSent(null)}>Write another</button></div>
            </div>
          ) : (
            <form className="sp-form" noValidate onSubmit={submit}>
              <label>Your email<input className={"pops-in" + (err("email") ? " invalid" : "")} type="email" autoComplete="email" value={email} onChange={set("email")} placeholder="you@company.com" />{err("email") && <span className="field-error">{err("email")}</span>}</label>
              <label>What is it about?<select className="pops-in" value={f.category} onChange={set("category")}>{TOPICS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
              <label>Subject<input className={"pops-in" + (err("subject") ? " invalid" : "")} value={f.subject} onChange={set("subject")} maxLength={120} />{err("subject") && <span className="field-error">{err("subject")}</span>}</label>
              <label>Message<textarea className={"pops-in" + (err("message") ? " invalid" : "")} value={f.message} onChange={set("message")} maxLength={5000} placeholder="What happened, and what did you expect? Never include passwords, secret phrases or webhook secrets." />{err("message") && <span className="field-error">{err("message")}</span>}</label>
              <div className="sp-trap" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} /></label></div>
              {problem && !problem.details && <div className="pg-msg err" role="alert">{problem.message}</div>}
              <div><button className="pbtn" disabled={busy} style={{ padding: "12px 22px" }}>{busy ? "Sending…" : "Send message"}</button></div>
            </form>
          )}
          <p className="pg-note" style={{ textAlign: "left", marginTop: 14 }}>We use what you write only to answer you. <Link href="/privacy">Privacy</Link></p>
        </div>

        <div>
          <h2 className="pg-h2">Quick answers</h2>
          <div className="sp-links">
            <Link href="/docs">Documentation</Link>
            <Link href="/status">System status</Link>
            <a href="https://github.com/nofazechris/portalops/issues" target="_blank" rel="noopener noreferrer">Report a bug on GitHub ↗</a>
            <a href="https://github.com/nofazechris/portalops/security/advisories/new" target="_blank" rel="noopener noreferrer">Report a vulnerability privately ↗</a>
          </div>
          <div className="sp-faq">{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </div>
      </section>

      {user && mine.data?.length > 0 && (
        <section className="sp-mine">
          <h2 className="pg-h2">Your messages</h2>
          {mine.data.map((t) => (
            <div key={t.reference} className="sp-ticket">
              <div className="top"><span>{t.subject}</span><span className={"status " + t.status}>{t.status}</span></div>
              <div className="ref">{t.reference} · {timeAgo(t.createdAt)}</div>
              {t.reply && <div className="reply">{t.reply}</div>}
            </div>
          ))}
        </section>
      )}
    </SiteShell>
  );
}
