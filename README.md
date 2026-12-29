# treasury.cardanodefi.io

Open-source, verifiable public record of Cardano Treasury funding — unifying **CIP-1694 on-chain Treasury Withdrawals**, **Intersect / Sundae Labs on-chain Vendor Contracts & milestone disbursements**, and **Project Catalyst funded proposals & milestones (Fund 9 – Pilot 2026)** with full **People, Entity, and Proposal search**.

Every displayed total reconciles line-by-line to its exact underlying proposals and public source links. Zero npm runtime dependencies, zero API keys, MIT-licensed code.

## Explore the ledger

Press **⌘K** or **Ctrl+K** to find a name, proposal, address or vendor code. Choose a result to inspect it. Browser Back and Forward move between connected records while preserving the table. Select a headline figure to copy the full value with its source, or use **PNG** to download a summary.

The proposal explorer lists funded records. Search also finds pending treasury withdrawals, which are excluded from enacted totals. In Catalyst, **Completed** filters by published status. **Counted complete** matches the fund totals, which also include projects with recorded milestone completion or full distribution.

## Architecture

- **`scripts/build-data.mjs`** — Pulls live public data from Koios, Sundae Treasury GraphQL (`api.treasury.sundae.fi/graphql`), Project Catalyst Milestone Module (`milestones.projectcatalyst.io`), Project Catalyst (`projectcatalyst.io` submitters/close-out reports, cached incrementally in `data/catalyst-people-cache.json`), and DefiLlama historical ADA prices.
- **`data/treasury.json`** — Macro treasury balance, enacted & active CIP-1694 actions, recipient stake-account audits, Sundae/Intersect vendor contracts & milestone payouts, Catalyst fund summaries, and pipeline health.
- **`data/directory.json`** — Client-searchable, 100% itemized index of **Entities**, **People**, and **Proposals** (separating ADA vs. USD currencies, Authorized vs. Disbursed, and Lead/Entity vs. Co-proposer/Shared attributions).
- **`config/entities.json`** — Open, PR-auditable entity alias & evidence mapping (zero fuzzy auto-merging).
- **`scripts/validate-data.mjs`** — Automated pre-commit & CI invariant verifier (reconciles every entity & person total against itemized proposals, verifies zero `NaN`/`Infinity`, validates config & source URLs).

## Run Locally

```sh
node scripts/dev-server.mjs
```

Open `http://127.0.0.1:8000/`. The frontend loads both snapshots locally as a matching pair. No build step is required.

Run `node --test scripts/test-frontend.mjs` to check the search index, itemized profile amounts, author roles, quarters and fund totals against the bundled data.

To rebuild and validate the datasets:

```sh
node scripts/build-data.mjs && node scripts/validate-data.mjs
```

## License & Data Terms

Code is MIT-licensed. Bundled Inter and Geist Mono fonts follow their respective licenses in `assets/fonts/`. Upstream ledger and governance data remains subject to each public provider's terms (Koios, Sundae/Intersect Treasury, Project Catalyst, DefiLlama).
