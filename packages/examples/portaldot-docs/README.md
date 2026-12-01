# Samples from Portaldot's documentation

Test fixtures taken from the sample contracts in Portaldot's developer documentation (the EVM quick start and the ink! guide, November 2026). They are here so
PortalOps is tested against the contracts Portaldot itself tells developers to write, not only against our own.

| File | What it is |
| --- | --- |
| `Counter.sol` | The EVM quick-start contract (`NumberChanged` event, an `immutable owner`). MIT, as in the documentation |
| `probe.metadata.json` | `cargo contract build` metadata (ink! 5.1.1) for the documentation's `Probe`: a `CallerRecorded` event with a snake_case field `is_origin` |
| `ledger.metadata.json` | The same for the documentation's `Ledger`: a `Transferred` event with two topic accounts and a `Balance` amount |

`portaldot-docs.test.ts` and `portaldot-docs-ink.test.ts` run PortalOps's decoder, verifier and chain check against them. No network is used.

One thing to know when regenerating the ink! metadata: the documentation's `Ledger` does not build with its own command, `cargo contract build`, because the
linter rejects its unchecked `fb - amount` and `tb + amount`. The metadata here was generated with that one lint allowed in a scratch copy; the event definition,
which is all the tests use, is unaffected. Build with Rust 1.85 (the cargo-contract 5 era); Rust 1.95 fails with `panic_immediate_abort`.
