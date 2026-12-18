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

`tasks`, `calendar`, `assets`, `facilities`, `checks`, `kpis`, `incidents`, `announcements`, `reports`, `import`, `burden`, `pastoral` (was five). `announcements` grants `mgt.announce`; `tasks` grants `mgt.tasks`; `calendar` grants `mgt.calendar`; `facilities`, `checks`, `kpis` and `import` grant `mgt.facilities`, `mgt.checks`, `mgt.kpis` and `mgt.import`. The COO (TKP 360 Admin) and the Super Admin hold all four.

## Places (rooms and grounds)

| Route | Who | Notes |
|---|---|---|
| `GET /mgt/places` | `mgt.view` | `{ items: string[] }`: where assets are kept and incidents happen: the Facilities (below), then any older place. |
| `POST /mgt/places` | `mgt.view` | `{ name }` (2–60 characters, unique ignoring case) → `{ items, name }`. Adds a facility of type Other. Used by "Add place" on Move an asset, Report an incident and receiving a durable gift. |

Receiving a durable gift now needs a place (`422` without one).

# Additions from the review of 18 Dec 2026: the 2027 management tracker

The tracker workbook (TKP_2027_Management_Tracker_Master.xlsx) is imported into Management 360. The pages below hold what it imports; each can also be edited by hand.

Statuses everywhere in the tracker: `not_started`, `in_progress`, `complete`, `blocked`, `na`.

## Facilities

| Route | Who | Notes |
|---|---|---|
| `GET /mgt/facilities` | `mgt.view` | `{ items: Facility[], canEdit }`. `Facility = { id, name, type, departmentId, departmentName, assets, createdAt }`; `assets` counts assets whose location is this facility. |
| `POST /mgt/facilities` | `mgt.facilities` | `{ name, type, departmentId }`. Name 2–60 characters, unique ignoring case. The facility is also a place (the "To where" list for moving assets). |
| `PUT /mgt/facilities/{id}` | `mgt.facilities` | Same body. A rename moves every asset, incident and place with the old name to the new one. |
| `DELETE /mgt/facilities/{id}` | `mgt.facilities` | `409 IN_USE` while assets are recorded there ("Move them first"). |

## KPIs

| Route | Who | Notes |
|---|---|---|
| `GET /mgt/kpis` | `mgt.kpis` | `{ items: Kpi[], canEdit }`. One row per scorecard (`coo`, `admin`, `services`), KRA, indicator and quarter. `score` and `scoreNote` are worked out by the server, never stored from the file. |
| `PUT /mgt/kpis/{id}` | `mgt.kpis` and (`mgt.all` or TKP 360 sub-admin) | `{ actual, evidence, override, corrective }`. An actual needs evidence (`422`). `override` is 0–100. |

Scoring (the workbook's Start here sheet): Higher = actual ÷ numeric target × 100, capped at 100; Zero = 100 when the actual is 0, else 0; Lower = 100 at or under the limit, above it only an approved override scores; Milestone = the acceptance score 0–100; N/A = not scored. No score until both the actual and the evidence are in; an approved override always wins. A quarter's weighted score (weights by KRA) shows only when every applicable indicator in that quarter has a score.

## Process Register (Operations Reports tab)

| Route | Who | Notes |
|---|---|---|
| `GET /mgt/processes` | `mgt.reports` | `{ items: ProcessItem[], canEdit, people }`. `ProcessItem = { id, process, accountableId, accountable, approvalMonth, implementationMonth, approvalStatus, implementationStatus, evidence }`. `accountable` is the person's name, or the text from the import when nobody is matched. |
| `POST /mgt/processes`, `PUT /mgt/processes/{id}` | `mgt.reports` | `{ process, accountableId, approvalMonth, implementationMonth, approvalStatus, implementationStatus, evidence }`. |
| `DELETE /mgt/processes/{id}` | `mgt.reports` | |

## Checks and Monitoring

| Route | Who | Notes |
|---|---|---|
| `GET /mgt/checks` | `mgt.checks` | `{ opChecks, monitoring, actions, canEdit, people }`. |
| `PUT /mgt/checks/{id}` | `mgt.checks` | Operational check: `{ status, completedOn, evidence, verifiedBy }`. Complete needs the date and who verified it. |
| `PUT /mgt/monitoring/{id}` | `mgt.checks` | `{ status, actual, evidence, corrective }`. Cadence is one of Daily, Weekly, Monthly, Quarterly, SLA, Annual milestone, Annual total, Compliance, Major event, Dashboard area. |
| `POST /mgt/actions`, `PUT /mgt/actions/{id}` | `mgt.checks` | Action log: `{ ownerId, issue, rootCause, corrective, due, status, evidence }`. A new action gets the next number as its ID. |
| `DELETE /mgt/actions/{id}` | `mgt.checks` | |
| `GET /mgt/scheduled-checks` | `mgt.assets` or `mgt.all` | Asset checks planned ahead (the tracker's Asset register and Audit readiness rows). Also returned as `scheduled` on `GET /mgt/audits` (only those not started). |

`POST /mgt/audits` takes an optional `scheduledId`: the check starts from the plan, the plan is linked to it, and the plan's calendar entry is replaced by the check's own deadline.

Asset check results now include `other` ("Other (say what in the note)"); the note is required. Only `missing` and `damaged` open an incident.

## Tasks from the tracker

`CalEntry.tracker` is set on tasks made from the Weekly tracker, Monthly tracker and January readiness: `{ kind: "weekly" | "monthly" | "readiness", period, owner, goals, results, trackStatus, evidence, nextAction }`. `owner` is the name as written in the tracker; `assigneeId` is the matched person, or null.

## Import

| Route | Who | Notes |
|---|---|---|
| `GET /mgt/imports` | `mgt.import` | `{ items: MgtImportListItem[] }`, newest first. |
| `POST /mgt/imports` | `mgt.import` | Multipart `file`: .xlsx (every sheet) or .csv (one sheet, named by the file name), up to 10 MB. → `201 MgtImportJob` in `review`. Nothing changes yet. |
| `GET /mgt/imports/{id}` | `mgt.import` | The job: `sheets` (where each goes, or why it is left out, and any required column missing), `names` (each person, department and facility as written, with its match), `rows` (every row as `new`, `update`, `same` or `error` with a plain message), counts, and `options` for matching. |
| `PATCH /mgt/imports/{id}` | `mgt.import` | `{ year?, sheets?: [{ sheet, target \| null }], names?: [{ kind, text, match \| null }] }`. A person match is a user id or `new:{email}` (a user in the same file). A facility match is a facility name or `new`. |
| `POST /mgt/imports/{id}/commit` | `mgt.import` | Runs every `new` and `update` row in this order: users, facilities, assets, KPIs, processes; weekly, monthly, January readiness, key dates; operational checks, action log, monitoring, asset check results. Rows with a problem are left out. `422 NOTHING` if there's nothing to import. |
| `POST /mgt/imports/{id}/undo` | `mgt.import` | Within 30 days of the import: records it added are removed, records it changed go back, users it invited who never signed in are removed. `409 TOO_LATE` after that or when already undone. |
| `DELETE /mgt/imports/{id}` | `mgt.import` | Discards a job still in review. |

How sheets are read: the header is the first of the top six rows that names two or more known columns (the tracker has a title row and, on monitoring sheets, a note row first). A sheet is matched by its name, otherwise by its columns. Left out with a reason: Dashboard, Start here, the A/B/C Appraisal sheets (worked out from the KPIs), Manual tracking summary (counted from the monitoring items), Impact House (tracked apart in the manual). A repeated header (Operational checks' summary block) and Score % are ignored. Rows with nothing but an ID and a status (the Action log's empty numbered rows) are skipped. The year comes from "TKP 2027" in the title row.

What each row becomes, and its key for "already in TKP Hub":

| Sheet | Becomes | Key |
|---|---|---|
| Users | An invited user (`POST /people/users` rules). Someone already on TKP Hub is left as they are: an import never changes roles. | email |
| Facilities | A facility | name |
| Assets | An asset (category Equipment); a location not yet a facility becomes one | tag |
| COO / Admin / Services KPIs | KPI rows; scorecard from the sheet name or a Scorecard column | scorecard + KRA + indicator + quarter |
| Process register | A process | process |
| Weekly tracker | A task due the Friday, 5 pm church time | Week + owner |
| Monthly tracker | A task due the month's last day | month + owner |
| January readiness | A task due on its date | owner + deliverable |
| Key dates | A calendar deadline; "Every Friday" / "Weekly" repeat weekly, "Nth business day following month" repeats monthly | deliverable + date or repeat |
| Operational checks | An operational check; Asset register and Audit readiness rows become scheduled asset checks with a calendar deadline | due + category + check |
| Action log | An action | ID |
| Monitoring sheets | A monitoring item; cadence from the sheet name or a Cadence column | ID |
| Asset check | A result in the asset check with that name (a closed past check is made if there is none) | check name + tag |

# Additions from the review of 18 December 2026

## Tasks: due dates, custom reminders and overdue

- `EntryForm.reminderAt: string[]`: up to 5 ISO date-times, each before the due time (`startsAt`). `422` on `reminderAt` otherwise. They're sent once each, as well as the "minutes before" `reminders`.
- The assignee must belong to the chosen `departmentId` (main or other department), else `422` on `assigneeId` ("X isn't in Facilities"). The page asks for the department first and lists only its people.
- `CalEntry` gains `reminderAt: string[]` and `overdue: boolean`. A task is overdue when it's still open, doesn't repeat, and its due time has passed.
- `TasksResponse.overdue` (count). `TasksResponse.people` and `CalendarResponse.people` are `{ id, name, departmentIds[] }`. `MgtOverview.overdueTasks` (count).
- When a task goes overdue, the person doing it and the department's HOD (or the TKP 360 admins) get one notification each. This only happens if it went overdue in the last 7 days.

## Incidents: several people deal with one

`Incident.assigneeId` and `assigneeName` are replaced by `assigneeIds: string[]` and `assigneeNames: string[]`.

`PUT /mgt/incidents/{id}` takes `{ status?, assigneeIds?: string[], note? }`:
- active staff only; up to 10;
- each newly added person is notified;
- a non-empty list moves a `new` or `triaged` incident to `assigned`, and emptying it moves `assigned` back to `triaged`.

## Announcements: formatting, attachments, email

- `body` is light markdown: `#` and `##` headings, `- ` bullets, `1. ` numbered lists, `**bold**`, `*italic*` and `[text](https://…)` links. Only http, https and mailto links are rendered. It needs at least 10 characters of text once the formatting is stripped; 20,000 characters at most. Notifications carry the plain text.
- `attachments: { name, size, type, url }[]`: up to 5 files, 10 MB each. Accepted types: PDF, Word, Excel, PowerPoint, TXT, CSV, JPG and PNG. In production `url` is a signed link from the file store; the client uploads first.
- `sendEmail: boolean`: when it goes live it's emailed to everyone it's for, with the attachments. The announcement then gets `emailedTo` (the number of people) and `emailedAt`. It's never sent twice.

## Operations report: Tasks and Completion charts

For `kind: "tasks"`, `ReportResult.charts` = `{ status: { approved, waiting, open, overdue }, departments: [{ department, approved, waiting, open, overdue }] }`. The page draws a pie chart and a stacked bar per department. Other kinds have no `charts`.

## Documents and SOPs

Permissions:
- `docs.view`: every staff role (not members).
- `docs.upload`: admins and team leads (Super Admin, Tech Admin, Church Admin, Lead Pastor, COO, HOD, Church Office Admin, Integration Admin, Welcome Lead, Registrar, Prayer Coordinator, Project Lead, Department Leader, Finance Team).
- `docs.approve`: the Super Admin only.

A document belongs to one admin menu section (the sidebar group id: `welcome`, `connect`, `mgt`, `finance`, …). People see the sections they can open.

| Route | Who | Notes |
|---|---|---|
| `GET /documents` | `docs.view` | `{ items: DocItem[], sections, canUpload, canApprove, pending }`. Lists approved documents in their sections plus their own; the approver sees everything. `file.url` is null until approved (the approver always gets it). `?section=` filters. |
| `POST /documents` | `docs.upload` | `{ section, title, kind: sop\|policy\|form\|guide\|other, description?, version?, file }`. One file, same limits as attachments. Title unique within the section. Starts `pending` and the Super Admin is notified. The Super Admin's own uploads are approved at once. |
| `PUT /documents/{id}` | the uploader, or the approver | Same body; `file: null` keeps the current file. A change by anyone but the approver sends it back to `pending`. |
| `POST /documents/{id}/approve` | `docs.approve` | → `approved`; the uploader is notified. From then on everyone in the section can preview and download it. |
| `POST /documents/{id}/reject` | `docs.approve` | `{ note }` (5–500 characters, required). → `rejected`; the uploader is told why. |
| `DELETE /documents/{id}` | the uploader while not approved; the approver always | |
