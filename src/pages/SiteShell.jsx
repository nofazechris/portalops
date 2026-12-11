import { Link } from "../router.jsx";
import "./pages.css";
import "./landing.css";
import "./playground.css";
import "./support.css";

/** The frame the public pages share: top bar, content, footer with the support and policy links. */
export default function SiteShell({ children }) {
  return (
    <div className="lp pg">
      <nav className="lp-nav">
        <Link href="/" style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--fg)" }}>
          <span className="brand-mark" style={{ width: 22, height: 22, borderRadius: 6 }}><i style={{ width: 8, height: 8 }} /></span>
          <span style={{ fontWeight: 600, fontSize: 16 }}>PortalOps</span>
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Link className="top-link" href="/docs" style={{ fontSize: 14 }}>Docs</Link>
          <Link className="top-link" href="/support" style={{ fontSize: 14 }}>Support</Link>
          <Link className="pbtn" href="/auth#signup" style={{ fontSize: 14, padding: "9px 16px", borderRadius: 8 }}>Start Building</Link>
        </div>
      </nav>
      {children}
      <footer className="sp-foot">
        <span>© PortalOps</span>
        <Link className="muted-link" href="/support">Support</Link>
        <Link className="muted-link" href="/status">Status</Link>
        <Link className="muted-link" href="/privacy">Privacy</Link>
        <Link className="muted-link" href="/terms">Terms</Link>
        <a className="muted-link" href="https://github.com/nofazechris/portalops" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
      </footer>
    </div>
  );
}
