# treasury.cardanodefi.io

Open-source, verifiable public record of Cardano Treasury funding — unifying **CIP-1694 on-chain Treasury Withdrawals**, **Intersect / Sundae Labs on-chain Vendor Contracts & milestone disbursements**, and **Project Catalyst funded proposals & milestones (Fund 2 – Pilot 2026)** with full **People, Entity, Proposal and DRep search**.

Every displayed total reconciles line-by-line to its exact underlying proposals and public source links. Zero npm runtime dependencies, zero API keys, MIT-licensed code.

## Explore the ledger

Press **⌘K** or **Ctrl+K** to find a name, proposal, address or vendor code. Choose a result to inspect it. Browser Back and Forward move between connected records while preserving the table. Select a headline figure to copy the full value with its source, or use **PNG** to download a summary.

The proposal explorer defaults to funded records. Choose **CIP-1694** to inspect active actions and final votes on expired or dropped requests. Those records are searchable and excluded from all funded totals. Entity profiles with an audited protocol mapping link to live markets on cardanodefi.io.

In **Project Catalyst**, select a fund to inspect individual projects, milestones, activity dates and available reports. Stalled projects have at least six months without recorded activity and remain part of the active count. Fund completion uses all projects in the fund. Person and entity delivery rates use only resolved projects, calculated as completed ÷ (completed + cancelled).

Inspect the treasury history on **Overview** and monthly disbursements on **Intersect contracts** with the pointer or arrow keys. Press Enter to copy the selected value with its source, or select the chart’s **PNG** button for a 2400 × 1350 image. The **Changelog** reads directly from [config/changelog.json](config/changelog.json).

## DRep ledger

[Open #dreps](https://treasury.cardanodefi.io/#dreps) to compare voting power, participation during each registration window, and CIP-100 anchor coverage. The browser loads [data/dreps.json](https://treasury.cardanodefi.io/data/dreps.json) on demand for the directory, search, DRep records and CIP-1694 inspections. Vote tuples reference the action index and contain a stance, Unix time and optional rationale URL. A Yes vote indicates authorization, without assigning responsibility for delivery.

The read-only `GET /api/account?address=<address>` endpoint accepts public mainnet `stake1…` and `addr1…` addresses. The form sends the address to the endpoint for a Koios lookup without a wallet connection or local persistence. A missing delegation may reflect an unassigned key or a retired DRep.

## Annual reports

The [2026 annual report](https://treasury.cardanodefi.io/reports/2026/) is a static publication in `reports/2026/`. Its interactive charts, PDF, downloadable JSON and social preview use the revised January 2027 edition. The scheduled ledger refresh leaves these files unchanged.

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

Run `node scripts/validate-data.mjs && node --test scripts/test-frontend.mjs` to check snapshot integrity, the changelog, search, funding isolation, profile totals, delivery rates and historical series.

To rebuild and validate the datasets:

```sh
node scripts/build-data.mjs && node scripts/validate-data.mjs
```

## License & Data Terms

Code is MIT-licensed. Bundled Inter and Geist Mono fonts follow their respective licenses in `assets/fonts/`. Upstream ledger and governance data remains subject to each public provider's terms (Koios, Sundae/Intersect Treasury, Project Catalyst, DefiLlama).
