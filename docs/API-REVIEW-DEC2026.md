# API additions from the TKP review (17 Dec 2026)

Same conventions as `API.md` (§1 error envelope, rowVer where stated, every change audited).
Amounts are whole US cents. Dates are `yyyy-mm-dd` in church time.

## Give an Item: the giver edits or withdraws

| Route | Who | Notes |
|---|---|---|
| `PUT /give/{id}` | the giver | Body: any `OfferForm` fields. Only while `offered` or `question` (else `409 DECIDED`). The category must stay with the same team (`422`). The team is notified. |
| `POST /give/{id}/withdraw` | the giver | Body `{ reason? }`. Until `received` (`409 RECEIVED`). New status `withdrawn`; the team is notified. |

## Go › Burden Bearers (was Management 360)

| Route | Who | Notes |
|---|---|---|
| `POST /mgt/burden/gifts` | `mgt.burden` | Record a walk-in gift: `WalkInForm`. Goes straight to `received` and into stock (`walkIn: true`). |
| `POST /mgt/stock` | `mgt.burden` | Add stock (bought or counted): `NewStockForm`, reason `purchase` or `count`. |
| `POST /mgt/stock/adjustments` | `mgt.burden` | `{ stockLineId, change, reason, note }`. Reasons: purchase, count (add); damaged, expired (take away); correction (either way, note required). Never below zero. |
| `POST /mgt/stock/{id}/move` | `mgt.burden` | `{ location }`: an open store. |
| `GET/POST /mgt/stores`, `PUT /mgt/stores/{id}`, `POST /mgt/stores/{id}/close|reopen` | `mgt.burden` or `mgt.all` | A store with stock can't close (`409 NOT_EMPTY`); one store must stay open. Renaming moves its stock. Receiving a gift needs an open store. |
| `GET /mgt/burden/team` | the team, `burden.team` | `{ items, canManage, candidates }`. |
| `POST /mgt/burden/team`, `POST /mgt/burden/team/{userId}/deactivate|reactivate`, `DELETE /mgt/burden/team/{userId}` | `burden.team` (Super Admin, Church Admin) | An active team member gets `mgt.burden`. |

Pages moved: `/mgt/burden*` → `/go/burden*`, `/mgt/pastoral` → `/care/pastoral` (old links redirect; notifications use the new ones).

## Finance

Permissions: `finance.view` (totals, Senior Pastor), `finance.donors` (who gave), `finance.manage` (record, void, send). Role `finance_team` has all three; so do Super Admin, Tech Admin and Church Admin.

| Route | Who | Notes |
|---|---|---|
| `GET /finance/overview?from&to` | `finance.view` | Totals, by fund, by month, by method, the period before; `topGivers` only with `finance.donors`. |
| `GET /finance/contributions?from&to&fund&method&memberId&status` | `finance.donors` | Plus `people` (the giver picker) with `finance.manage`. |
| `POST /finance/contributions`, `PUT /finance/contributions/{id}` | `finance.manage` | Cash, check (number required), Zelle, bank transfer. Card gifts come from the processor: never edited, only voided. |
| `POST /finance/contributions/{id}/void` | `finance.manage` | `{ reason }` (5+ characters). Stays on record; leaves totals and statements. |
| `GET /finance/givers?from&to` | `finance.donors` | Per member: total, gifts, tithe, regular tither (tithed in half the months or more). |
| `POST /finance/statements` | `finance.donors` | `{ from, to, fund?, memberIds?, tithersOnly? }` → one statement per giver. |
| `POST /finance/statements/send` | `finance.manage` | Same body; emails a PDF each (Brevo). Returns `{ sent, noEmail }`. |
| `GET /finance/me?year` | signed in | My giving: gifts that year, recurring gifts, `years`. |
| `GET /finance/me/statement?from&to` | signed in | Their own statement. |
| `POST /finance/me/statement/email` | signed in | `{ from, to }`: emails it to them. |
| `POST /finance/give` | signed in | `{ fund, amount, frequency: once|weekly|monthly, note }`. Production: the church's payment processor takes the card first. |
| `POST /finance/me/recurring/{id}/stop` | the giver | Gifts already made stay. |

Statement wording (US, cash gifts to a church): dates and amounts, and "No goods or services were provided in exchange for these contributions, other than intangible religious benefits." Church name, address and EIN come from Admin › Settings (still placeholders until TKP sends them).

## TKP 360 sub-admin modules

`tasks`, `calendar`, `assets`, `incidents`, `announcements`, `reports`, `burden`, `pastoral` (was five). `announcements` grants `mgt.announce`; `tasks` grants `mgt.tasks`; `calendar` grants `mgt.calendar`.

## Places (rooms and grounds)

| Route | Who | Notes |
|---|---|---|
| `GET /mgt/places` | `mgt.view` | `{ items: string[] }`: where assets are kept and incidents happen. Starts with the eight church places. |
| `POST /mgt/places` | `mgt.view` | `{ name }` (2–60 characters, unique ignoring case) → `{ items, name }`. Used by "Add place" on Move an asset, Report an incident and receiving a durable gift. |

Receiving a durable gift now needs a place (`422` without one).
