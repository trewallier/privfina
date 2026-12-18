# 0059 — Commercial investment partial sale and offering-position holdings

Status: accepted

Date: 2026-12-18

Supersedes: executable premature-sale shape of 0058 (settle roll, price models, and MÁPP net-par window remain; whole-bundle truncation is replaced by partial face + position ledger)

Related: 0015, 0017, 0040, 0051, 0056, 0058, ROADMAP §5i

## Context

- ADR 0058 ships whole-position premature sale on a single commercial buy bundle: optional `saleDate` truncates all later flows and appends one sale inflow.
- Users need denomination-aligned **partial** face sells (remainder continues to maturity) and sells that may span **multiple buys** of the same offering up to the account balance.
- Product YAML today documents premature sale only as free-text `assumptions`; registry `supportsPrematureSale` / `earlySalePriceModel` are hand-authored and can drift.
- Alternatives considered: storing `lots[]`/`sales[]` inside product YAML (rejected — portfolio state, not product definition); overloading pedagogical `InvestmentInstrumentInput.saleDate`/`saleValue` (rejected — different contract).

## Decision

### Ownership split

1. **Product YAML / schema (`secondaryMarket`, `specVersion: v2alpha4`)** — family rules only: `transferable`, `prematureSale.priceModel`, settle calendar id, `partialFaceAllowed`, optional MÁPP `netParWindow`. Never author lots, sales, or running balance in product specs.
2. **Engine TypeScript** — brand-new position interfaces (`GovsecBuyLot`, `GovsecSaleLeg`, FIFO allocation, `availableFaceAsOf`, `reconcileGovsecPosition`, partial lifecycle scaling). Keep proceeds helpers from ADR 0058 parameterized by **sold face**.
3. **Persistence / SPA** — buy bundles stay commercial investments; sell legs are separate `investment` bundles with `config.legKind: 'premature-sale'`, `saleFaceHuf`, optional `saleAllRemainingBound`, and proceeds metadata. Auto-group membership uses `listStatus.folders[].systemKey` (export schema v6). The configured list **presents** each `systemKey` group as a **security position card** (buy/sell summary lines), not as user-folder chrome. User-created folders without `systemKey` keep normal folder UI.

### Behaviour

- Position key: `marketFamily` + `marketSeriesId`.
- Lot matching: FIFO by purchase/settlement date (then bundle id).
- Partial remainder: scale post-settle coupon/principal on affected buys by remaining/original face; sale inflow lives on the sell leg.
- Sell-all-remaining binds the sold-face input to `availableFaceAsOf` as of the sale settle date and rebinds when earlier legs change.
- Default commercial label: `{family short} {series name}` (parenthetical from `displayName`/`formTitle` + published series `name`).
- Offering identity fields (treasury product, market series, label, category, description) sit above the Buy/Sell leg sections and lock when a position has more than one buy leg. Buy starts below the label/category/description row.
- Security position card: card-level hide/edit/delete (no duplicate for now); leg lines are edit/remove only and are not independently draggable between cards. Card edit opens the earliest buy (else earliest sell). Remaining face is the primary amount; characteristic net is secondary (labeled). Leg cash amounts are a dedicated nowrap column; buy characteristic uses remaining schedule sum (or purchase cost from `lifecycleSourceFlows` after a full exit), not buy `netProfitLossHuf`. Security cards may nest under user folders (`parentFolderId` + `folderChildOrder`); user folders still cannot nest other user folders.
- Chart include: buy/sell legs under a nested security contribute only when the item eye and every ancestor folder on `parentFolderId` are included (session gates). Nested cards dim with the parent folder exclude. Duplicating a user folder does **not** clone nested `systemKey` securities (membership stays on the originals; security cards omit Duplicate).

## Consequences

- Govsec product YAMLs stamp `v2alpha4` and mirror `secondaryMarket` into embedded `*-product-spec.js`; registry reads sale flags from the mirror with a parity test.
- ADR 0058 full-exit remains the special case `saleFaceHuf = original face`.
- Chart marks use remaining face after FIFO sells; marking stops for a buy only when remaining face is 0.
- Composer host stays under ADR 0056 budgets via extracted adapters; no `if (productCode === …)` in core generators.
- Export v6 `systemKey` folders remain the membership container; only the Flows list chrome changes from folder to security card. Nesting fields (`parentFolderId`, `folderChildOrder`) round-trip in the same `listStatus` envelope.
