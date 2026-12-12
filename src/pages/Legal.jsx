import { Link } from "../router.jsx";
import SiteShell from "./SiteShell.jsx";

const UPDATED = "December 2026";

/** Plain-language policies that describe what the software really does. Not legal advice: have them reviewed before charging customers. */
export function Privacy() {
  return (
    <SiteShell>
      <article className="legal">
        <h1 className="lp-h1" style={{ fontSize: 40, margin: 0, letterSpacing: "-0.03em" }}>Privacy</h1>
        <p className="updated">Last updated {UPDATED}</p>
        <p>PortalOps watches smart contracts on Portaldot and delivers what they do to your apps. This page says what we keep about you, why, and who else handles it. We do not sell personal data and we do not run advertising or analytics trackers.</p>

        <h2>What we keep</h2>
        <ul>
          <li><b>Plan payments.</b> If you pay for a plan, the sending wallet address, the amount and the block of the transfer. These are also public on the chain.</li>
          <li><b>Your account.</b> The email address you sign up with (or the one GitHub gives us), a one-way scrypt hash of your password (never the password itself), your GitHub id and username if you use GitHub, and your wallet's public address if you use a wallet. If you turn on two-factor sign-in, the secret is stored encrypted and recovery codes are stored hashed.</li>
          <li><b>Your projects.</b> Contract addresses, the ABI or metadata you upload, the events we read from the public chain, your webhook addresses, and your webhook signing secrets (stored encrypted). API keys are stored only as hashes: we cannot show one again after you create it.</li>
          <li><b>Deliveries.</b> For each webhook attempt: when, the status code, and a short, sanitised copy of your server's answer, so you can debug it.</li>
          <li><b>Security records.</b> A log of account actions (sign-ins, key creation, and similar) and short-lived request counters used to stop abuse. These are tied to network addresses (IPs).</li>
          <li><b>Support messages.</b> What you write on the Support page and the email address you give.</li>
        </ul>

        <h2>Cookies and your browser</h2>
        <p>One sign-in cookie (HttpOnly, so scripts cannot read it) and, only while you sign in with GitHub, one short-lived cookie that protects that sign-in. Your browser's local storage keeps interface preferences such as the selected project and sidebar state. Your browser also loads fonts from Google Fonts.</p>

        <h2>Who else handles data</h2>
        <ul>
          <li><b>Render</b> hosts the application (United States).</li>
          <li><b>Neon</b> hosts the database (United States).</li>
          <li><b>Resend</b> sends our emails (sign-in links, support replies) when email is turned on.</li>
          <li><b>GitHub</b> if you choose "Continue with GitHub".</li>
          <li><b>Anthropic</b>, only if AI explanations are turned on for the server and you ask for one: it receives the evidence about one failed delivery (never your secrets or event contents).</li>
          <li><b>Portaldot nodes.</b> We read public chain data from them. When you use "Verify against the chain", your browser asks the public node directly.</li>
        </ul>

        <h2>How long we keep it</h2>
        <p>Sign-in sessions last seven days and expired ones are deleted. Everything else is kept until you ask us to delete it. We have no automatic deletion schedule yet.</p>

        <h2>Your choices</h2>
        <p>You can ask to see, correct or delete your data through <Link href="/support">Support</Link> (choose "My account or my data"). Blockchain data is public and permanent: we can delete our copy, not the chain's.</p>

        <h2>Security</h2>
        <p>Secrets are encrypted, passwords are hashed, connections use HTTPS, and webhook deliveries are signed. To report a vulnerability privately, use the link on the <Link href="/support">Support</Link> page.</p>

        <h2>Changes</h2>
        <p>If this changes in a way that matters, we will update the date above and say so in the product.</p>
      </article>
    </SiteShell>
  );
}

export function Terms() {
  return (
    <SiteShell>
      <article className="legal">
        <h1 className="lp-h1" style={{ fontSize: 40, margin: 0, letterSpacing: "-0.03em" }}>Terms of use</h1>
        <p className="updated">Last updated {UPDATED}</p>
        <p>By using PortalOps you agree to these terms. They are short on purpose.</p>

        <h2>What PortalOps is</h2>
        <p>PortalOps reads events from Portaldot smart contracts and sends them to your applications. It is an early-stage service. Networks it reads, including testnets, can change, reset or fail, and PortalOps reports what the chain says without changing it.</p>

        <h2>Your account</h2>
        <p>Keep your sign-in details, API keys and webhook secrets safe, and tell us if you think they were exposed. You are responsible for what happens under your account.</p>

        <h2>Acceptable use</h2>
        <ul>
          <li>Do not attack, overload or probe PortalOps or anyone else's systems through it, including by pointing webhooks at addresses you do not control.</li>
          <li>Do not use it to break the law or to harm others.</li>
          <li>Do not put passwords, secret phrases or other people's private data in messages, project names or contract metadata.</li>
        </ul>
        <p>We may limit or suspend access that harms the service or other people.</p>

        <h2>Paid plans</h2>
        <p>Where plans are open, you pay by sending POT on Portaldot V3 Live from the wallet linked to your account to the address shown on the Plan page. A plan runs for the time that amount buys, and does not renew by itself. Transfers on a blockchain cannot be reversed. If you paid and your plan did not change, or you think you should be refunded, write to <Link href="/support">Support</Link>.</p>

        <h2>No guarantees</h2>
        <p>The service is provided as it is, with no promise of uptime, delivery time or completeness. Do not rely on it as the only safeguard for money or safety. Events can arrive late, repeat or, if the chain reorganises, be marked orphaned: build your application for that (the documentation explains how).</p>

        <h2>Liability</h2>
        <p>To the extent the law allows, we are not liable for indirect or consequential losses, or for losses caused by blockchain networks, your own contracts, or third-party services. Nothing here limits liability that cannot legally be limited.</p>

        <h2>Your content</h2>
        <p>You keep ownership of what you bring (contracts, metadata, project settings). You allow us to store and process it to run the service for you. Verified contract source you publish in the registry is public by design.</p>

        <h2>Changes and contact</h2>
        <p>We may update these terms and will change the date above. Questions: <Link href="/support">Support</Link>. How we handle personal data: <Link href="/privacy">Privacy</Link>.</p>
      </article>
    </SiteShell>
  );
}
