import { api } from "../api.js";
import { timeAgo, useApi } from "../state.jsx";
import SiteShell from "./SiteShell.jsx";

function Row({ name, detail, state }) {
  const [dot, text] = state === "ok" ? ["green", "Operational"] : state === "checking" ? ["grey", "Checking…"] : ["red", state === "down" ? "Not responding" : "Degraded"];
  return (
    <div className="st-row">
      <div><b>{name}</b>{detail && <small>{detail}</small>}</div>
      <span className="st-state"><span className={"dot " + dot} style={dot === "green" ? undefined : { boxShadow: "none", animation: "none" }} />{text}</span>
    </div>
  );
}

/** Live state, read just now from the running system. (No uptime history is kept.) */
export default function Status() {
  const health = useApi(() => api.health(), [], { refreshMs: 20000 });
  const net = useApi(() => api.publicStatus(), [], { refreshMs: 20000 });
  const live = useApi(() => api.liveStatus(), [], { refreshMs: 60000 });
  const apiUp = health.error ? "down" : health.data?.ok ? "ok" : "checking";
  const worker = health.data?.worker;
  const workerState = !health.data ? "checking" : worker?.status === "ok" ? "ok" : "degraded";
  const testnet = net.error ? "down" : !net.data ? "checking" : net.data.connection === "connected" ? "ok" : "degraded";
  return (
    <SiteShell>
      <header className="sp-head">
        <h1 className="lp-h1" style={{ fontSize: 44, margin: 0, letterSpacing: "-0.03em" }}>System status</h1>
        <p style={{ fontSize: 16.5, color: "var(--fg-3)", maxWidth: 640, margin: "14px 0 0", lineHeight: 1.55 }}>What PortalOps is doing right now. This page checks the running system each time it refreshes.</p>
      </header>
      <div className="st-rows">
        <Row name="API and dashboard" state={apiUp} detail={apiUp === "down" ? "The server did not answer. If it was idle it may be waking up: try again in a minute." : null} />
        <Row name="Event worker" state={workerState} detail={worker?.ageSeconds != null ? `Last heartbeat ${worker.ageSeconds}s ago` : worker?.status === "never" ? "Not started yet" : null} />
        <Row name="Portaldot V3 testnet" state={testnet} detail={net.data?.headBlock != null ? `Latest block #${net.data.headBlock.toLocaleString()}` : null} />
        {live.data?.available && <Row name="Portaldot V3 Live" state={live.data.connection === "connected" ? "ok" : "degraded"} detail={live.data.headBlock != null ? `Latest block #${live.data.headBlock.toLocaleString()}` : null} />}
      </div>
      <p className="pg-note" style={{ textAlign: "left", marginTop: 18 }}>{health.data ? `Checked ${timeAgo(new Date().toISOString())}.` : ""} Having trouble that isn't shown here? <a href="/support" style={{ color: "var(--accent)" }}>Contact support</a>.</p>
    </SiteShell>
  );
}
