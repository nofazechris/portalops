# Changelog

Notable changes, newest first. The npm packages (`@portalops/sdk`, `@portalops/mcp`) follow [semantic versioning](https://semver.org); the app is
deployed continuously from `main`.

## Unreleased

- **Fix: events on Portaldot V3 Live could not be read.** Its public node refuses the range call PortalOps used (`state_queryStorage`), so V3 Live projects received no events and POT plan payments could not be seen. PortalOps now reads each block's events with a call the node allows, and still uses the faster range call where it is permitted (the testnet).
- **Retry settings in the dashboard.** Attempts, first and longest retry delay, and timeout can be set when creating a webhook and changed later with **Edit** on its page. Before, only the API and SDK could change them.
- **Plans paid in POT** on Portaldot V3 Live: send POT from your linked wallet; the worker records the finalized transfer and turns the plan on. Off until the operator sets `PORTALOPS_BILLING_ADDRESS`.
- **A second front door through Cloudflare** (`deploy/cloudflare-worker`): a small Worker that forwards to the app, for networks that cannot reach the Render address. The app trusts the visitor address it reports only with the shared `PORTALOPS_PROXY_SECRET`.
- **Portaldot V3 Live support.** A project can now choose Portaldot V3 Live (`wss://live-v3-node.portaldot.dev`, chain id 780780777) as its network. It watches Rust (ink!) contracts there through the native node; the node is recognised by its genesis block and is only connected to when a project uses it, and a testnet outage no longer stops V3 Live projects. Solidity stays on the testnet (no public EVM RPC is known for V3 Live). Events from it carry `network: "portaldot-v3-live"`. `PORTALDOT_LIVE_NATIVE_RPC_URL=""` turns it off.
- **Support and policies.** A Support page (`/support`) with quick answers and a contact form: messages are stored, announced by email when `PORTALOPS_SUPPORT_EMAIL` is set, and answered with `npm run support`; signed-in senders see the answer in the app. Also `/status` (live API, worker and chain state), `/privacy` and `/terms`, written from what the software really stores. These are plain-language drafts, not legal advice.
- **`scripts/deploy-ink/mainnet.mjs`**: deploys the ink! `PortalPing` contract to a chosen network. Without `--send` it only simulates (and reports the exact deposit); with it, it asks for the secret phrase in the terminal (hidden, never stored), shows the cost and waits for you to type DEPLOY.
- **Sign in with a Portaldot wallet.** Connect a Substrate wallet extension and sign a one-time message: no password, no transaction, no fee. The message names the site, purpose and address, expires in five minutes and works once; two-factor and rate limits still apply. Existing accounts can link and remove a wallet in Settings. Uses the standard wallet-extension interface with no new dependency.
- **Correction on mainnet:** there is a third chain, `PortaldotV3 Live` (`wss://live-v3-node.portaldot.dev`, EVM chain id 780780777), found in Portaldot's own explorer configuration. The earlier note only covered the original mainnet. No public EVM RPC was found for it.
- **`npm run network:check`**: a read-only check of any Portaldot network (Solidity, ink! 5, address prefix, token, block time) with a plain verdict and exit code, built from what we found probing mainnet. Field notes section 8 records the result: mainnet (runtime 1002) has no EVM and refuses ink! 5, and V3 is a separate testnet chain, as the Portaldot team confirmed.
- **Tested against Portaldot's own documentation samples** (`packages/examples/portaldot-docs/`): the EVM quick-start `Counter` (including its `immutable` field) and the ink! `Probe` and `Ledger` contracts. This found and fixed three things:
  ink! event fields keep the contract's own spelling (`is_origin` was returned as `isOrigin`); ink! `Balance` amounts are always decimal strings (the library returned a number while small and a hex string past 2^53, about 90 tPOT); and the contract verifier now prefers an exact match over a same-code one when two EVM versions compile identically (their `cancun` Counter was reported as `shanghai`).
- **Correction: the testnet accepts newer EVM versions.** The field notes, three guides and two script comments said to compile for `paris` because `PUSH0` was unsupported. That was an untested assumption and it was wrong: `PUSH0`, `MCOPY` and `TSTORE` run, and a contract compiled for `shanghai` or `cancun` deploys (a node estimate succeeded; `PortalPing` is also 16 bytes smaller). The examples stay on `paris`, since the deployed contracts use it and their artifacts must stay identical.
- **Fix: signed test deliveries were reported as duplicates.** The playground and dashboard "send test" put a fixed `portalops-event-id: test` in the header (only the body had a unique id), and the built-in receiver de-duplicates on the header, so every test after the first came back 200 but was logged as a duplicate. Each test now carries its own event and delivery id in both places.
- **Verify against the chain**: every EVM event can be checked against the transaction receipt from the public RPC (transaction, status, block hash, contract, topics, data, and that decoding the chain's own log gives the same fields). It runs in the visitor's own browser, so it does not trust PortalOps, and `GET /events/:id/verify` offers the same for the API. The page's security policy now allows exactly one extra origin: the public RPC.
- **Verified contract registry** (`/registry`): submit a contract's Solidity source and its address; PortalOps compiles it on a worker thread and stores it only if it matches the code on chain. Verified contracts get a public page with source, ABI and live activity, and events are decoded by name for anyone who watches them without pasting an ABI. Our two deployed contracts are verified at start-up.
- **Playground ping**: send a real transaction from the page (free from a small demo wallet, or from your own) and watch it travel through capture, decoding, finality and delivery.
- **Rust (ink!) contracts**: a native reader for `Contracts.ContractEmitted` events, decoded with the contract's metadata; register by SS58 address and
  metadata file. Verified against real testnet events.
- **Security**: API keys expire (90 days by default); two-factor sign-in (TOTP with recovery codes); bounded parallel deliveries; optional database-backed
  rate limits for several API instances.
- **Contract metadata upload** (ABI, compiler artifact or ink! metadata, auto-detected).
- **Delivery diagnostics** (also in the SDK and Claude tools, released as 0.2.0): rule-based cause, confidence and checklist for every failed delivery; optional AI explanation that shows the exact evidence it would send.
- **`npm run verify:evidence`**: re-checks every on-chain claim against the public testnet RPC (and the live service with `--live`), including that each deployed contract's code is byte for byte what the repository's Solidity compiles to.
- Line endings are LF everywhere (`.gitattributes`), so committed contract artifacts match their sources on every platform.
- Node version check before `npm test`; `.nvmrc`; `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`.

## 0.2.0 (SDK and Claude server)

- `@portalops/sdk`: `deliveries.diagnosis(id)` and `deliveries.explain(id)`; `contracts.add` accepts `type: "ink"` with the contract metadata; the contract list reports
  each contract's `runtimeType`.
- `@portalops/mcp`: new tool `portalops_diagnose_delivery` (eleven tools in all); registers ink! contracts; the example catalog includes the Arena game.

## 0.1.0 (SDK and Claude server)

- First npm release of `@portalops/sdk` (typed REST client and webhook signature verification) and `@portalops/mcp` (ten Claude tools).

## Earlier

- Arena game example and **Arena Lab** (graded challenges and a delivery simulator); tutorials and a game-development guide.
- Public playground, documentation site, pitch deck, landing page, three demo videos.
- Deployed `PortalQuest` and `PortalPing` to the Portaldot V3.0 testnet and captured, decoded and delivered their events end to end.
- Core pipeline: ingestion with reorg handling and real finality, signed webhooks with retry and replay, SSRF guard, encrypted secrets, accounts with email
  verification and GitHub sign-in, project API keys, PostgreSQL and SQLite stores.
