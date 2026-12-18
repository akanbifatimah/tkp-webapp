# TKP Hub Admin: API contract (front end ↔ backend)

This is what the admin front end calls. The mock layer (`src/mocks/handlers/`) implements exactly this, so the backend can be checked against it. Sections are added module by module.

Behaviour follows TKP Connect's spec where it exists (`integration-app/harris-consult/04-app-functions-and-api.md`, IDs such as API-A1 are quoted). Where this contract differs from TKP Connect, it says so.

---

## 1. Conventions

| Topic | Rule |
|---|---|
| Base URL | `VITE_API_BASE_URL`, default `/api/v1`. All paths below are relative to it |
| Format | JSON in and out, UTF-8. Field names in camelCase |
| Auth | `Authorization: Bearer <token>` on every call except sign-in and `GET /settings/public` |
| Times | ISO 8601 in UTC (`2026-11-15T20:05:00Z`). The front end shows church time (America/Chicago). Calendar dates such as a service date are `YYYY-MM-DD` |
| Idempotency | Writes that must not double up (Save log, assignments) send `Idempotency-Key: <uuid>`. A repeat with the same key returns the first result (TKP Connect BR-18) |
| Concurrency | Records that can be edited by two people carry `rowVer`. Send it back on save; a stale value returns **409 `CONFLICT`** (BR-19) |
| Paging | List endpoints take `page` (from 1) and `pageSize`, and return `{ "items": [], "page": 1, "pageSize": 25, "total": 0 }`. Filtering and sorting happen on the server |
| Auditing | The server writes the audit row (sign-ins, searches, guest views, assignments, saves, exports: FI-09). The front end never writes audit rows itself |

### Error envelope

Every error response has this shape:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Friendly text the front end can show as is",
    "fields": { "contact.phone": ["Too short"] }
  }
}
```

`fields` is optional and keyed by the request field's path. **Differs from TKP Connect**, which returns `{ "error": "message" }`; the front end still reads that form if it arrives.

| Status | `code` | Meaning |
|---|---|---|
| 400 | `BAD_REQUEST` | Malformed request |
| 401 | `UNAUTHENTICATED` / `INVALID_CREDENTIALS` | No valid session, or sign-in failed. On 401 the front end ends the session and shows Sign in, then returns to the page (UI-G6) |
| 403 | `FORBIDDEN` / `MUST_CHANGE_PASSWORD` | Signed in but not allowed (API-A7 for the second) |
| 404 | `NOT_FOUND` | |
| 409 | `CONFLICT` | Stale `rowVer`, or the record changed state (e.g. journey closed) |
| 422 | `VALIDATION_FAILED` | With `fields` |
| 5xx | `SERVER_ERROR` | The front end shows the message and keeps what the person typed (UI-G4) |

---

## 2. Sign-in and session

### `POST /auth/sign-in`

API-A1. One message for every failure, including inactive people.

Request:

```json
{ "email": "grace.adeyemi@example.com", "password": "••••••••" }
```

200:

```json
{
  "token": "<opaque or JWT>",
  "expiresAt": "2026-11-18T21:05:00Z",
  "member": {
    "id": "u01",
    "fullName": "Grace Adeyemi",
    "email": "grace.adeyemi@example.com",
    "roles": ["tech_admin"],
    "connectTeam": "integration",
    "isTeamAdmin": false,
    "mustChangePassword": false
  }
}
```

401: `{ "error": { "code": "INVALID_CREDENTIALS", "message": "Invalid email or password" } }`

**Staff get a second step (M6, PRD §2 rule 6 and A-2: MFA mandatory for staff).** When the password is right and the person holds any role other than `tkp_member`, the server does **not** start a session. It emails a 6-digit code and answers 200:

```json
{ "mfa": { "ticket": "<opaque, single-use>", "method": "email", "sentTo": "g•••@example.com", "expiresAt": "2026-11-20T15:10:00Z", "resendAt": "2026-11-20T15:00:30Z" } }
```

Audit `mfa.code_sent`. `sign_in` is written only when the code is accepted. TKP Members get the session straight away, as before. The method (email code) is to be confirmed with TKP; an authenticator app would keep the same `ticket` + `code` contract.

**Remember this device for 30 days (TKP, 2026-11-26).** Staff asked not to type a code at every sign-in. The code screen has "Remember this device for 30 days", ticked by default.

- **Remembering:** `POST /auth/mfa/verify` takes `remember: true` and a readable `deviceLabel` ("Edge on Windows"). The session answer then adds `device: { token, expiresAt }`. The browser keeps the token for that email (`localStorage`). Audited as `mfa.device_remembered`.
- **Using it:** `POST /auth/sign-in` takes `deviceToken`. If it belongs to this person, is under 30 days old and nothing has revoked it, the session starts with no code. The `sign_in` audit row then names the remembered device.
- **What forgets it:** changing or resetting the password, "Sign out everywhere", and deactivating the account. All of these set the account's revocation time, and a device remembered before then no longer counts. An ordinary sign-out does **not** forget it.
- **When the server ignores the token**, it answers with the usual `mfa` challenge, and the browser drops the token.
- **Backend:** store only a hash of the token, with the person, label, created, expires and last used. Send it as an HttpOnly cookie, or keep it in the body as here.
- **Mock only:** remembered devices are saved in the browser so they survive a page reload. The rest of the mock data resets.

### `POST /auth/mfa/verify`

Request: `{ "ticket": "…", "code": "123456" }`. 200: the same as a sign-in with a session (`token`, `expiresAt`, `member`); audit `sign_in`; `lastSignInAt` is stamped.

| Status | `code` | `message` | Notes |
|---|---|---|---|
| 401 | `MFA_INVALID` | That code is not right. Check the latest email and try again. | `fields.code: ["4 tries left"]`; audit `mfa.failed` |
| 401 | `MFA_LOCKED` | Too many wrong codes. Sign in again to get a new code. | After 5 wrong codes the ticket is dead |
| 401 | `MFA_EXPIRED` | That code has expired. Sign in again to get a new one. | Code older than 10 minutes, unknown or used ticket, or the person was deactivated meanwhile |

The front end does **not** treat these 401s as "session ended" (there is no session yet).

### `POST /auth/mfa/resend`

Request: `{ "ticket": "…" }`. 200: a new `mfa` object (same ticket, new code; the old code stops working and the try counter restarts).

| Status | `code` | Notes |
|---|---|---|
| 429 | `TOO_SOON` | Less than 30 seconds since the last code |
| 429 | `TOO_MANY_CODES` | At most 3 codes per sign-in, so resending cannot buy unlimited guesses |
| 401 | `MFA_EXPIRED` | As above |

**`member` differs from TKP Connect's API-A8** in one way: `roles` is an array (the PRD allows several roles per person; the front end shows a role switcher when there is more than one). TKP Connect people have exactly one.

| Field | Values |
|---|---|
| `roles[]` | `tech_admin`, `tech_team`, `lead_pastor`, `church_admin`, `church_office_admin`, `church_office`, `integration_admin`, `integration_team`, `welcome_lead`, `welcome_team`, `tkp_member`, and for the PRD modules `registrar`, `course_author`, `grader`, `project_lead`, `prayer_coordinator` |
| `connectTeam` | `church_office`, `integration`, `both`, or `null` (doc 02) |
| `isTeamAdmin` | true for Church Office Admin and Integration Admin |

### `POST /auth/token/renew`

API-A2. The token lasts 1 hour; the front end renews it 5 minutes before expiry. The server refuses renewal past the 12-hour ceiling from the original sign-in (401). Response: same as sign-in.

### `POST /auth/sign-out`

204. Ends the session on the server.

### `GET /me`

API-A3/A8. Re-reads the person on every call; a deactivated person or a revoked session gets 401.

200: `{ "member": { …same as above… } }`

### `POST /auth/change-password`

TKP Connect `auth-change-password` (API-A5, A6). Allowed while a temporary password is still in use.

Request: `{ "currentPassword": "…", "newPassword": "…" }`

200: `{ "signedOut": true }`. The server stamps the person's sessions-revoked time, so **every** session ends, including this one, and the person signs in again (API-A6). It also clears `mustChangePassword` and writes the audit row `password.change`.

| Status | `code` | `message` | Notes |
|---|---|---|---|
| 400 | `BAD_REQUEST` | Current and new password are required | |
| 403 | `WRONG_PASSWORD` | Your current password is not correct | 403, not 401: the person is signed in, and a 401 would end the session and lose the form |
| 422 | `PASSWORD_RULES` | That password does not meet the requirements | Also returns `fields.newPassword` (the rule labels) and `failed: [{ "key", "label" }]` |
| 422 | `SAME_PASSWORD` | That is already your password. Please choose a different one. | |

**Password rules** (server-side; the page shows them as a live checklist). The keys match TKP Connect's `shared/password-policy.js`:

| `key` | Rule |
|---|---|
| `len` | At least 8 characters |
| `case` | One uppercase and one lowercase letter |
| `num` | One number |
| `sym` | One symbol (! ? # $ and so on) |
| `deny` | Not built on a password you were given. Matched case-insensitively as a substring against the issued-password list (`temppass123`, `welcome2026`, `tkpconnect`) |

**Differs from TKP Connect:** TKP Connect returns 400 `{ "error": "…", "failed": [...] }`; here it is 422 inside the error envelope.

### Temporary passwords (API-A7)

When the Tech Admin issues a temporary password, `member.mustChangePassword` is `true`. While it is, every route **except** `POST /auth/change-password`, `POST /auth/token/renew` and `GET /me` answers:

`403 { "error": { "code": "MUST_CHANGE_PASSWORD", "message": "Choose your own password before you continue." } }`

The front end sends the person to `/account/password` before anything else. TKP Connect built this rule but switched it off until an in-app *Change password* button existed (PL-06). TKP Hub has that button, so the rule is **on**.

### `GET /settings/public`

No auth. For the *Forgot password?* panel (UI-S1: no self-service reset).

200: `{ "resetContact": "Grace Adeyemi", "resetRelay": "Joy Ibekwe", "idleMinutes": 30 }` (`resetRelay` may be `null`). Only these public fields; the rest of Settings needs `GET /admin/settings`.

`idleMinutes` drives the idle sign-out (PRD 4.3 "short idle timeout"): after that long without activity the front end warns for one minute, then calls `POST /auth/sign-out` and shows Sign in with "You were signed out after N minutes without activity", returning to the same page afterwards. The backend should also expire idle sessions on its side.

### Token storage (for the backend team to decide)

The front end keeps the token in memory, mirrored to `sessionStorage` so a reload keeps the session and closing the tab ends it. If the backend prefers an **httpOnly cookie** (closer to TKP Connect's API-A4), the front end already sends `credentials: "include"`; only `src/lib/session.ts` would change.

---

## 3. Connect

Follows TKP Connect API-C1…C6 (`integration-app/harris-consult/04-app-functions-and-api.md`). The behaviour and every refusal message are the live app's. The mock server in `src/mocks/connect-api.ts` implements all of it, and `src/mocks/connect-api.test.ts` lists the expected behaviour as tests (FI-50…FI-70).

**Differs from TKP Connect in naming only:**
- `team` is `church_office` or `integration`, not "Church Office" / "Integration Team".
- People ids are strings.
- Errors use the envelope in §1. Codes are listed per endpoint; the messages are TKP Connect's.

**Who may do what** (doc 02):
- Whole-team roles (Tech Admin, Tech Team, Lead Pastor, Church Admin) open both teams and see every guest.
- Team admins see every guest of their own team.
- Everyone else sees only guests assigned to them.
- Only the assignee for a team saves a log.
- A team role without a follow-up team gets `403 NO_FOLLOW_UP_TEAM` "You are not on a follow-up team yet. Ask the team lead to add you."
- Roles without Connect get `403 FORBIDDEN` "Access Denied, restricted to the church office or integration team members only".

### `GET /connect/queue?team=&date=&type=` (API-C1)

`date` is `YYYY-MM-DD` or `all`. `type` (added Nov 2026) is a service name such as `Sunday 2nd Service`, or `all`; Sundays have more than one service. A type not held on the chosen date falls back to `all`. The response echoes `serviceType` and lists `serviceTypes`, the types with Active journeys on the chosen date. The default is the **latest service date that has Active journeys**. Rows are Active journeys only, ordered by service date (newest first), last name, then first name. Capped at 1,500 (`truncated`).

```json
{
  "me": { "id": "u08", "fullName": "Joy Ibekwe" },
  "team": "integration", "teams": ["integration"], "date": "2026-11-15", "dates": ["2026-11-15", "2026-11-08"],
  "serviceType": "all", "serviceTypes": ["Sunday 1st Service", "Sunday 2nd Service"],
  "seesWholeTeam": true, "canAssign": true,
  "members": [{ "id": "u09", "fullName": "Tobi Martins", "isTeamAdmin": false }],
  "totalGuests": 8, "truncated": false,
  "rows": [{
    "connectId": 106, "guestId": 5106, "serviceDate": "2026-11-15", "serviceType": "Sunday 1st Service",
    "firstName": "Victor", "lastName": "Harris", "phone": "(281) 555-0139", "email": "victor.harris@example.com",
    "preferredContact": "WhatsApp", "cellGroup": "Red",
    "clockStartAt": "2026-11-15T16:42:00Z", "status": "Active", "phase": 1, "weekNo": 1,
    "coMemberId": "u06", "coName": "Pastor Femi Popoola", "itMemberId": "u10", "itName": "Hannah Greene",
    "coContacted": false, "coAttempts": 0, "coLastCallOutcome": null, "coNextAction": null,
    "itContacted": true, "done": { "p1": 2, "p2": 0, "p3": 0 }, "overdue48": false, "returned2ndVisit": false
  }]
}
```

- `email` and `preferredContact` (added Nov 2026) come from the welcome form. `preferredContact` is the guest’s **Way to Contact**: `Phone Call`, `Text Message`, `WhatsApp`, `Email`, or `null` on older entries. Connect offers Email as a way to contact alongside Call, Text and WhatsApp.
- `weekNo` follows BR-15: whole weeks since the service date + 1, in church time.
- `overdue48` follows BR-13: Active, Phase 1, no *48 Hr Welcome* tick, more than 48 h since `clockStartAt`. Changed for TKP (18 Dec 2026): a follow-up logged by either team within those 48 h also counts, so the guest is not overdue (the church office calls first).
- `coContacted` means at least one saved Church Office log.

### `POST /connect/assign` (API-C2)

Request: `{ "connectId": 106, "team": "integration", "memberId": "u09" }`. `memberId: null` un-assigns.

200: `{ connectId, coMemberId, coName, itMemberId, itName }`. Audited as `connect.assign`.

| Status | `code` | Message |
|---|---|---|
| 403 | `FORBIDDEN` | Only the team admin can assign guests. |
| 400 | `BAD_REQUEST` | That person is not on this team. |
| 404 | `NOT_FOUND` | Guest not found in Connect. |

### `GET /connect/guests/{connectId}?team=` (API-C3)

200: `{ me, team, teams, canSave, guest, myList }`.

- `canSave` is true only for the assignee of that team while the journey is Active.
- `guest` holds the queue-row fields plus:
  - `closedReason`
  - `state`: `coWantsMembership`, `coNoReason`, `coNoOtherDetails`, `coNextAction`, `itMembership`, `itWorkforce`, `itDepartmentId`, `itLifeGroup`, `multi{SpBelieversClass…OtNotApplicable}`, `returned2ndVisit`, `returnVisitDate`
  - `checklist`: each of the 15 step keys → `{ at, byId, by }` or `null`
  - `coNote`: the latest Church Office log
  - `legacyNotes[]`
  - `returnDates[]`: up to 26 service dates after the first visit
  - `rowVer`
- `myList` is the caller's own Active guests on the same service date, in queue order. It drives Previous / Next.

Audited as `connect.guest.view`. The prayer request is never included (BR-30).

### `POST /connect/log` (API-C4)

The browser sends an `Idempotency-Key` header with the same value as `clientRequestId`.

```json
{
  "connectId": 106, "team": "integration", "clientRequestId": "uuid", "rowVer": "3",
  "method": "Phone Call", "callOutcome": "Reached", "note": "…",
  "stepsTicked": ["P1Culture"], "stepsUnticked": [],
  "phase": 1, "membership": "Interested", "workforce": "Interested", "departmentId": 2, "lifeGroup": "Undecided",
  "multi": { "SpBelieversClass": true, "SpWaterBaptism": false, "SpMatureChristian": false, "SpNotApplicable": false,
             "OtCounseling": false, "OtPastoralContact": false, "OtFinancialCare": false, "OtFollowUp": false, "OtNotApplicable": true },
  "returned2ndVisit": false, "returnVisitDate": null
}
```

A Church Office log sends `wantsMembership`, `noReason`, `noOtherDetails`, `sopStep` and `nextAction` instead of the Integration fields.

200: `{ "logId": 812, "duplicate": false, "status": "Active", "phase": 1, "rowVer": "4" }`. Repeating the same `clientRequestId` returns the first result with `duplicate: true`.

**State changes** (TKP Connect `usp_ConnectSaveLog`):
- Non-null answers win (BR-09).
- The first tick keeps its time and author; an un-tick clears it.
- The phase follows the *Complete* ticks (BR-12).
- These close the journey (BR-11): `nextAction = "Not Interested in Becoming a Member"`, or `membership = "Not Interested"`. With Not Interested, every other Integration outcome is ignored.
- *Phase 3 Complete* marks the journey Completed.
- The department is kept only when Workforce = Interested.

| Status | `code` | Message |
|---|---|---|
| 400 | `VALIDATION_FAILED` | How did you reach out? is required |
| 400 | `VALIDATION_FAILED` | That outcome does not match how you reached out. (BR-08) |
| 400 | `VALIDATION_FAILED` | Spiritual Outcome: Not Applicable cannot be combined with other options |
| 400 | `VALIDATION_FAILED` | Choose the return visit date |
| 400 | `VALIDATION_FAILED` | A checklist item does not belong to this team. |
| 403 | `NOT_ASSIGNEE` | Only the Integration Team person assigned to this guest can save a log. (or "Church office") |
| 404 | `NOT_FOUND` | Guest not found in Connect. |
| 409 | `JOURNEY_CLOSED` | This guest's journey is closed. Reopen it before logging. |
| 409 | `CONFLICT` | Someone else saved this guest a moment ago. Reload and try again. |

On any refusal the front end keeps everything typed. On 409 it offers **Reload and keep my note**.

### `GET /connect/logs?team=&connectId=` (API-C5)

200: `{ team, all, logs[] }`, newest first. Whole-team viewers of that team get every log (`all: true`); everyone else gets only their own.

Each log has: `logId`, `connectId`, `team`, `authorId`, `author`, `savedAt`, `guest`, `serviceDate`, `method`, `callOutcome`, `sopStep`, `wantsMembership`, `noReason`, `nextAction`, `phase`, `membership`, `workforce`, `department`, `lifeGroup`, `spiritual[]`, `other[]`, `note`, `returned2ndVisit`, `returnVisitDate`, `stepsTicked[]`, `stepsUnticked[]`.

### `GET /connect/departments` (API-C6)

200: `{ "departments": [{ "id": 1, "name": "Choir / Music Ministry" }] }`. The mock uses the departments named in script A.3.1 until the church sends its list (TKP Connect Q14).

---

## 4. Welcome

Follows TKP Connect API-W1…W4. The mock server is `src/mocks/welcome-api.ts`, with its tests in `src/mocks/welcome-api.test.ts` (FI-30…FI-36).

**Counting rules** (TKP Connect doc 01 §5 and §8.1, owned by the Integration Team; dashboards must not recompute them another way):
- One entry per person per service date; if they submitted twice, the latest counts (BR-02).
- **Membership intent** is "Would you like to become a member?", or else "Will you give a thought…". *Maybe* counts as *Undecided*.
- **Young adults** are 16–35; **Adults** are 36 and over.
- **Referral** means "Invited By Someone".
- **Not on cell map** means the ZIP isn't on the cell list (blank ZIPs included).
- **Average rating** is the mean of each guest's answered ratings. A blank rating is "no answer", never 0 (BR-23).

### `GET /welcome/overview?date=&scope=` (API-W1)

`date` defaults to the latest service date. `scope` is `service`, `mtd` or `ytd`.

```json
{
  "meta": { "date": "2026-11-15", "scope": "service", "currentStart": "2026-11-15", "currentEnd": "2026-11-15", "priorStart": "2026-11-08", "priorEnd": "2026-11-08" },
  "kpis": {
    "current": { "guests": 9, "female": 4, "male": 5, "youngAdults": 3, "adults": 6, "membershipYes": 1, "membershipUndecided": 3,
                 "willComeAgainYes": 5, "referrals": 2, "notOnCellMap": 3, "repeatGuests": 0, "avgRating": 8.0 },
    "prior": { "…": "same keys" }
  },
  "cells": { "current": { "Red": 2, "Yellow": 2, "Blue": 1, "Green": 1, "N/A": 3 }, "prior": { "…": "same keys" } },
  "chart": [{ "date": "2026-11-15", "type": "Sunday 1st Service", "guests": 4 }],
  "dates": ["2026-11-15", "2026-11-10", "2026-11-08"]
}
```

**Prior period:**
- `service`: the previous service date on the same weekday (`null` if there is none).
- `mtd` / `ytd`: the same span last year.

**Chart:**
- `service`: the last 16 service dates up to `date`.
- `mtd`: this month's service dates.
- `ytd`: one row per month and service type, with `date` = the 1st of the month.

### `GET /welcome/guests?phone=&name=&date=&cell=&type=&member=` (API-W2)

At least one parameter is required.

| Parameter | Meaning |
|---|---|
| `phone` | Digits only; matches any part of the number. At least 3 digits |
| `name` | Every word must match the start of the first or last name, so "ruth mensah" and "mensah ruth" both work |
| `date` | Service date |
| `cell` | `Red` · `Yellow` · `Blue` · `Green` · `None` |
| `type` | Service type |
| `member` | `Yes` · `Undecided` · `No` |

200: `{ items, total, truncated }`, newest first, capped at 1,000. Each item has: `id`, `serviceDate`, `serviceType`, `firstName`, `lastName`, `phone`, `gender`, `ageBracket`, `city`, `zip`, `cellGroup`, `howHeard`, `membershipIntent`, `visitNumber`, `connectId`. Audited as `welcome.search`.

| Status | `code` | Message |
|---|---|---|
| 400 | `VALIDATION_FAILED` | Type a phone number or a name, or pick a filter. |
| 400 | `VALIDATION_FAILED` | Type at least 3 digits of the phone number. |

### `GET /welcome/guests/{id}` (API-W3 · the guest record drawer)

200: `{ guest }`. That is the item above, plus `middleName`, `email`, `address`, `apt`, `state`, `maritalStatus`, `ageGroup`, `howHeardOther`, `invitedBy`, `invitingCellGroup`, `willComeAgain`, `bestTimeToVisit`, `comments`, `ratings`, `followUpNotes[{ by, text }]` (legacy, read-only) and `entriesWithPhone`.

**Never includes the prayer request** (BR-30). Audited as `welcome.view`.

### `GET /welcome/guests/{id}/entry` (API-W4 · View entry)

For roles that may use Guest lookup. 200: `{ entry }`, the welcome form exactly as submitted, with blanks as `null`.

- The `entry` fields are listed in `src/features/connect/types.ts` → `GuestEntry`. The response also has `membershipIntent` and `connectId`.
- **Ratings** use the keys `Music`, `Preaching`, `Comfort`, `Hospitality`, `ChurchEnvironment`, `ThePeople`, `Traffic` and `Parking`, each 0–10 or `null`.
- This is the **only** response that carries `prayerRequest`.
- If the person submitted twice that day, the latest entry is returned and `entriesThatDay` says how many there were.
- It never returns follow-up, author, IP or geolocation columns.
- Audited as `welcome.entry.view`.

### `POST /welcome/guests/{id}/export` (D8 · guest PDF export)

**New; not in TKP Connect,** where the button is disabled. The front end calls this **before** it prints the View entry pop-up, so every export is logged.

200: `{ "logged": true }`. Audited as `welcome.entry.export`.

| Status | `code` | Message |
|---|---|---|
| 403 | `FORBIDDEN` | Your role cannot export guest records. |
| 404 | `NOT_FOUND` | Guest not found. |

Which roles may export is still to be confirmed with the product owner. Until then: Tech Admin, Lead Pastor, Church Admin, Church Office Admin, Integration Admin and Welcome Lead.

---

## 5. LCM Metrics

Follows TKP Connect API-W5 (`itg.usp_WelcomeLcmMetrics`). This is the monthly Leadership Council Meeting report. It has **totals only**: no guest names or phones; the only names are inviters. For roles with LCM access (doc 02). The mock is `src/mocks/lcm-api.ts`, with its tests in `src/mocks/lcm-api.test.ts`.

### `GET /welcome/lcm?month=YYYY-MM&type=`

- `month` defaults to the **last full month** in church time.
- A month still in progress has `asOf` = today and is compared with the **same number of days** of the previous month.
- `type` filters by service type.

| Field | Content |
|---|---|
| `meta` | `{ month, priorMonth, year, asOf, inProgress, serviceType }` |
| `periods[]` | `Month over month`, `Year to date`, `Week over week` (7 days to `asOf` vs the 7 before) and `Year over year (month)`. Each is `{ comparison, currentStart, currentEnd, priorStart, priorEnd, current, prior, change, pctChange }`; `pctChange` is `null` when prior = 0 ("new") |
| `kpis` | `{ current, prior }` for the month and the prior month (same keys as Overview) |
| `monthly[]` | `{ year, month, guests }`, January to `month`, for this year and last year |
| `weekly[]` | `{ weekStart, weekEnd, guests }`, the 12 weeks ending `asOf` |
| `breakdowns` | For each of `Gender`, `AgeGroup`, `AgeBracket`, `MaritalStatus`, `ServiceType`, `City`, `CellGroup`, `HowHeard`, `MembershipIntent`, `WillComeAgain`, `Zip5`: `[{ value, month, priorMonth, ytd, priorYtd }]`. Blanks are `"Not given"` |
| `emergingZips[]` | Map 1: every Greater Houston ZIP with guests this year, cell ZIPs included: `{ zip, city, county, cellGroup ("N/A" if not a cell ZIP), isEmerging, hasOutline, lat, lon, ytd, priorYtd, last90, prior90, firstSeen, lastSeen, signal }` |
| `ratings[]` | `{ dimension, sort, month, prior, twelveMonth, monthLow }` for Music, Preaching, Comfort, Hospitality, Church environment, The people, Parking and Traffic. `monthLow` = how many rated it 0–5 |
| `ratingTrend[]` | `{ dimension, month: "YYYY-MM", avg, count }` over 12 months |
| `topInviters[]` | `{ name, guests }`, year to date, from "Who invited you" on referral rows |
| `howByMonth[]` | `{ month: "YYYY-MM", source, guests }` over 12 months |
| `serviceByDate[]` | `{ date, type, guests }` for the month's service dates |
| `otherAnswers[]` | `{ text, guests }`: the month's "Other" answers in the guests' own words |
| `visitorCities[]` | Map 2: `{ city, state, country, guests, lat, lon, zips[] }`. `lat`/`lon` are `null` without a US ZIP; the page places those guests on their country |
| `outcomes[]` | Follow-up and growth: nine measures in a fixed order, described below |

**Emerging ZIPs (BR-21).** An emerging ZIP is in Greater Houston (the 9-county metro plus every cell ZIP) but not on the cell list. It gets one signal:
- **Emerging**: YTD ≥ 10 and ≥ 3× the same period last year.
- **Growing**: the last 90 days beat the previous 90.
- **Watch**: otherwise.

`signal` is `null` for cell ZIPs.

Audited as `welcome.lcm.view`.

### Follow-up and growth (`outcomes[]`)

**New; not in TKP Connect,** which listed these as "Suggested metrics to add" with no numbers. Added on 2026-11-24. The mock is `src/mocks/lcm-outcomes.ts`. Totals only.

Each item:

```json
{
  "key": "return30", "label": "Came back within 30 days",
  "measures": "First-time guests confirmed back at a service within 30 days.",
  "source": "A later welcome form, or Connect “Returned for 2nd visit”",
  "unit": "%", "higherIsBetter": true,
  "cohort": "2026-09",
  "current": { "count": 4, "of": 29, "value": 13.8 },
  "prior": { "count": 2, "of": 26, "value": 7.7, "cohort": "2026-08" },
  "open": 0,
  "breakdown": [{ "label": "Phone", "count": 34, "of": 36, "note": null }]
}
```

- **The cohort.** Most measures look at **first-time guests** (`visitNumber` = 1) and count what happened to them inside a fixed window.
  - When the window needs time to close, the cohort is an earlier month (`cohort` ≠ `meta.month`), so the leadership meeting sees a settled number.
  - `prior` is the cohort one month earlier.
  - Measures with lag 0 use the same-days rule as the rest of the report.
- **Counting.** Events are counted up to the end of the window, not up to `asOf`.
- **`open`** is the number of cohort guests whose window has not closed yet (measured against now) and who have not been counted. A number with `open` > 0 can still go up.
- **`value`** is `count / of × 100`, rounded to 1 decimal. It is `null` when `of` = 0.
- **The `type` filter** applies to the cohort. A guest who comes back to a *different* service still counts as back.

| `key` | Lag | Cohort (`of`) | Counted (`count`) | Window |
|---|---|---|---|---|
| `contact48h` | 0 | First-time guests | Earliest of: any Connect log `savedAt`, checklist `CoWelcomeCall`, checklist `P1Welcome48h`, within 48 h of `submittedAt` | 48 h from the form |
| `return30` | 1 | First-time guests | A later form entry from the same person (`visitNumber` > 1), or `returnVisitDate`, within 30 days of the service date | 30 days |
| `return90` | 3 | First-time guests | Same, within 90 days | 90 days |
| `cellPlacement` | 1 | First-time guests | The first log with Life Group = "Joined Cell Group" (else the Phase 1 sign-off when the guest's Life Group is "Joined Cell Group"), within 28 days | 28 days |
| `conversion` | 3 | First-time guests | Journey `status` = Completed (all three integration phases) | 12 weeks |
| `undecided` | 1 | First-time guests whose form said "Undecided" (or "Maybe") about membership | Connect later recorded wants membership "Yes", or Integration membership "Interested" | none |
| `per100` | 0 | Total headcount of the month's services (to `asOf`, by `type`) | First-time guests in the month. `unit` = "per 100" | none |
| `completeness` | 0 | Every form in the month, repeat visits included | Phone, ZIP and age bracket all filled in. `breakdown` gives each field | none |
| `lowRatings` | 0 | Forms in the month that rated at least one area | Rated any area **5 or below** out of 10. `higherIsBetter` = false. `breakdown` gives each area with guests rated ≤ 5, out of those who rated it, with `note` = the department the alert goes to | none |

**New data the backend needs:**
- **Service headcounts:** a small new table `{ date, serviceType, headcount }`, one row per service held. TKP does not collect headcounts today; the mock seeds placeholder numbers. Who enters them (ushers after each service?) and where is open.
- **Low-rating owners:** area → department. The mock uses placeholders (Music → Choir / Music Ministry, Preaching → Lead Pastor's office, Comfort, Parking and Traffic → Ushering / Protocol, Hospitality and The people → Welcome Team, Church environment → Facilities).
- **Low-rating alerts.** The PRD routes each low rating to the department head. Sending the alert (email or in-app, when the form arrives) is a backend job. The report only counts the low ratings.

**Open questions:**
- **Conversion.** Connect has no member database, so `conversion` counts finished integration journeys. When the member database (or orientation attendance) is available, count "became a member or attended orientation" instead and update `source`.
- **Headcounts.** Who records them, and from which date?
- **Owners.** Confirm the department for each rating area, and the 5-out-of-10 threshold.

### `GET /welcome/zipgeo?all=1`

The Greater Houston ZIP outlines for Map 1: `{ features: [{ zip, state, county, cellGroup, lat, lon, geometry }], missing: [] }`. These are public U.S. Census ZCTA outlines (TKP Connect `itg.ZipGeo`).

The US state and world country outlines for Map 2 are static public files the front end ships in `public/geo/` (licences in `public/geo/README.md`). They need no API.

### `POST /welcome/lcm/export` (LCM export)

**New; not in TKP Connect,** where the button is disabled (FI-40). Turned on on 2026-11-19. The front end calls this **before** it prints the report, so every export is logged. The report has totals only, so everyone who can open LCM Metrics may export it.

Request: `{ "month": "2026-10", "type": null }`. 200: `{ "logged": true }`. Audited as `welcome.lcm.export`. 403 `FORBIDDEN` for roles without LCM access.

---

## 6. Planned Connect tabs (DRAFT)

TKP Connect lists four Connect tabs as **PLANNED** (doc 05 UI-C4…C7). Their designs and metric definitions are still open on TKP's side (doc 09 Q10–Q13). These endpoints are drafts built from what the repo agrees so far; each page says so. The mock server is `src/mocks/connect-plans.ts`, with its tests in `src/mocks/connect-plans.test.ts`.

**Phase board** needs no new endpoint. It uses `GET /connect/queue?team=&date=all` and groups the rows by `phase`. It is read-only: phases move only with the *Phase n Complete* ticks (BR-12).

### `GET /connect/guest-track` (UI-C4)

Shows guests before or between visits, with the Guest Track text that is due. The three texts are TKP's script library keys `gt-48h`, `gt-return2` and `gt-return3`.

200: `{ me, seesAll, rows[] }`. Each row has: `connectId`, `guestId`, `firstName`, `lastName`, `phone`, `serviceDate`, `serviceType`, `clockStartAt`, `daysSince`, `stage`, `returnVisitDate`, `coMemberId`, `coName`, `itMemberId`, `itName`.

Whole-team viewers see every Active guest; everyone else sees guests assigned to them in either team.

| `stage` | Rule (DRAFT, from each script's "when" note) |
|---|---|
| `48h` | Within 48 hours of the form, no return yet |
| `invite2` | Days 3–6 after the first visit, no return yet |
| `awaiting` | Days 7–27, no second visit confirmed |
| `invite3` | Up to 3 days after a confirmed return visit |

**Open:** who sends each text, and whether "sent" should be recorded.

### `GET /connect/journey/{connectId}` (UI-C5)

One guest's whole journey. Open to Connect roles, and to the Welcome Lead and Welcome Team as **view only** (doc 02 matrix). Audited as `connect.journey.view`.

200: `{ me, guest, visits[], department, howHeard, logs[], events[] }`.
- `guest`: the API-C3 guest fields.
- `visits[]`: every welcome-form entry of this person.
- `logs[]`: both teams, newest first.
- `events[]`: `{ at, kind, text, by }`, newest first. `kind` is one of `form`, `contact` (first contact, with hours after the form), `tick`, `phase` (Moved to Phase 2/3), `return`, `closed` and `completed`.

**Not available without new data:** a full assignment history. TKP Connect stores only the current assignee.

### `GET /connect/metrics?period=YYYY-MM|ytd` (UI-C7)

The cohort is the guests whose first visit falls in the period (the default is the last full month).

A ratio `{ done, due }` counts a guest as **due** once the metric's window has ended, and **done** if it happened within the window.

| Field | DRAFT definition (doc 01 §8.2) |
|---|---|
| `kpis[]` | Phase 1 checklist ticked by Q10's proposed deadlines: 48 Hr Welcome within 48 h of the form; Initial Welcome Call by day 3; Culture, Relationship and Phase 1 Complete by the end of week 2 |
| `funnel[]` | How many in the cohort have each Phase 1 step ticked at all |
| `contact48` · `medianHoursToFirstContact` | First saved log (either team) within 48 h of the form; the median hours to it (and the prior period's) |
| `return30` | *Returned for 2nd visit* with a return date within 30 days of the first visit |
| `cell60` | Life Group Outcome "Joined Cell Group" logged within 60 days |
| `integration90` | Membership Outcome "Interested" logged within 90 days |
| `lossByStage[]` | Closed journeys in the cohort: by the Church Office call, or by the phase they were in |
| `retention[]` | The last 6 first-visit months: guests, Active, Completed, Closed |
| `integrationByMonth[]` | **Live (FI-70):** by service month: total, Interested, Not interested (Integration, or Church Office "Not Interested in Becoming a Member"), Undecided, not yet asked |
| `workload[]` | For each member of the teams the caller can open: open guests; overdue (Integration = 48 h overdue, Church Office = not yet contacted); 48-hour rate over the last 90 days (Church Office = first contact; Integration = the 48 Hr Welcome tick); logs in the last 30 days |

**Who may see it (Q12, open):** every Connect role, as the doc 02 matrix shows until it is answered. Audited as `connect.metrics.view`.

---

## 7. Admin (M6)

PRD SA-1, SA-3, CA-3, F-5, F-12. Permission keys (`src/lib/permissions.ts`):

| Key | Who | Opens |
|---|---|---|
| `dashboard.view` | Tech Admin, Church Admin | `GET /dashboard` (their home page) |
| `admin.users` | Tech Admin | Users, Roles, every `/admin/users` call |
| `admin.audit` | Tech Admin, Tech Team | `GET /admin/audit` |
| `admin.settings` | Tech Admin | `GET` / `PUT /admin/settings` |

Anyone else gets `403 FORBIDDEN`. Every change below is audited **with old and new values** in `meta: { before, after }` (only the fields that changed).

### `GET /dashboard`

The Figma dashboard (node `125:4815`) filled with TKP Connect data. Sections follow permissions, so each role gets its own dashboard.

```json
{
  "asOf": "2026-11-20T15:00:00Z",
  "latestServiceDate": "2026-11-17",
  "tiles": {
    "guestsOnRecord": 488, "firstSeen": "2024-06-02",
    "newThisMonth": 21, "newSameMonthLastYear": 22,
    "contacted48": { "done": 27, "of": 29 },
    "overdue48": 10
  },
  "trend": [{ "month": "2025-12", "firstVisits": 19, "returnVisits": 3 }],
  "cells": [{ "cell": "Red", "guests": 49, "active": 16 }],
  "attention": [{ "connectId": 123, "name": "Caleb Taylor", "serviceDate": "2026-08-23", "serviceType": "Sunday 1st Service", "hoursSince": 2110, "coName": "New Volunteer", "itName": null }],
  "attentionTotal": 10,
  "accounts": { "active": 15, "temporary": 1, "deactivated": 1, "signedInThisWeek": 13 },
  "activity": []
}
```

| Field | Definition (to confirm with TKP) |
|---|---|
| `guestsOnRecord` | Connect journeys, one per person (everyone who has filled in the form) |
| `newThisMonth` | Form entries with visit number 1 in the current church-time month; `newSameMonthLastYear` is the same month a year earlier |
| `contacted48` | Guests whose 48 hours ended in the last 30 days (`of`), and those with a saved log from either team **or** the 48 Hr Welcome tick before the 48 hours ran out (`done`) |
| `overdue48` / `attention` | TKP Connect BR-13, except that a follow-up logged within 48 h also clears it (18 Dec 2026); `attention` holds the 6 oldest |
| `trend` | The last 12 months of form entries: visit 1 vs visit 2 or later |
| `cells` | This year's form entries by home cell (ZIP map; `N/A` = not on the cell map), and Active journeys per cell |
| `accounts` | `null` unless the caller has `admin.users` |
| `activity` | The latest 6 audit entries (same shape as `GET /admin/audit` items); `null` unless the caller has `admin.audit` |

### `GET /admin/users?q=&role=&status=&page=&pageSize=`

`status`: `active`, `temporary` (must change their password), `deactivated`, or `all`. Sorted by name. Never returns passwords.

200: `{ "items": [AdminUser], "page", "pageSize", "total", "counts": { "active": 15, "temporary": 1, "deactivated": 1 } }`

`AdminUser`: `{ id, fullName, email, phone, roles[], connectTeam, status, createdAt, lastSignInAt, rowVer }`

### `POST /admin/users`

Accounts are created only here: there is no self sign-up. Request: `{ fullName, email, phone|null, roles[], connectTeam|null }`.

201: `{ "user": AdminUser, "temporaryPassword": "Meadow-5006$k" }`. The temporary password passes the password rules, is returned **once** and is never readable again. The person must replace it at first sign-in (API-A7). Audit `user.create`; the password is never written to the audit log.

| Status | `code` | When |
|---|---|---|
| 409 | `EMAIL_TAKEN` | `fields.email`: Someone already uses this email address |
| 422 | `VALIDATION_FAILED` | `fields.fullName` (2–120 characters), `fields.email`, `fields.roles` (at least one; TKP Member cannot be combined with staff roles), `fields.connectTeam` |

### `PUT /admin/users/{id}`

Request: the same fields plus `rowVer`. 200: `{ "user": AdminUser }`. Audit `user.update` with the changed fields. Role changes take effect at the person's next request (API-A3 re-reads them).

| Status | `code` | When |
|---|---|---|
| 409 | `CONFLICT` | Stale `rowVer` |
| 409 | `SELF_DEMOTE` | Removing your own Tech Admin role |
| 409 | `LAST_TECH_ADMIN` | It would leave no active Tech Admin |
| 409 / 422 | as for create | |

**Sensitive-grant guard (PRD SA-1):** the front end asks for a second confirmation before giving anyone Tech Admin.

### `POST /admin/users/{id}/deactivate` · `POST /admin/users/{id}/reactivate`

200: `{ "user": AdminUser }`. Deactivating stamps the sessions-revoked time, so the person is signed out at their next request and cannot sign in (API-A1, A3). Their logs and Connect assignments stay. Audits `user.deactivate` / `user.reactivate`. 409 `SELF_DEACTIVATE`, 409 `LAST_TECH_ADMIN`. The front end confirms first.

### `POST /admin/users/{id}/reset-password`

UI-S1: no self-service reset. 200: `{ "user", "temporaryPassword" }` (shown once). The old password stops working, every session ends and `mustChangePassword` is set. Audit `user.password.reset`. 409 `SELF_RESET` (use Change password), 409 `DEACTIVATED`.

### `POST /admin/users/{id}/sign-out-everywhere`

PRD A-5, done for someone else (a lost phone, a shared computer). 200: `{ "user" }`. The password is unchanged. Audit `user.sessions.revoke`.

### `GET /admin/audit?q=&actorId=&category=&from=&to=&page=&pageSize=`

Read-only and immutable: there is no edit or delete endpoint. Newest first. `from` / `to` are church-time dates (`YYYY-MM-DD`, inclusive). `q` matches the action, the person and the target.

| `category` | Actions |
|---|---|
| `sign-in` | `sign_in`, `sign_in_failed`, `sign_out`, `password.*`, `mfa.*` |
| `welcome` | `welcome.*` except exports |
| `connect` | `connect.*` |
| `exports` | `*.export` |
| `users` | `user.*` |
| `settings` | `settings.*` |

200: `{ "items": [AuditEntry], "page", "pageSize", "total", "actors": [{ "id", "fullName" }], "retentionDays": 730 }`

`AuditEntry`: `{ id, at, actorId, actorName, action, target, targetLabel, meta }`. `targetLabel` is the server's readable name for the target (a person's name, "Guest #5446", "Connect #480", "Settings"), so the front end never looks targets up itself. `actorName` is `null` for failed sign-ins.

### `GET /admin/settings` · `PUT /admin/settings`

```json
{
  "settings": {
    "resetContact": "Grace Adeyemi", "resetRelay": "Joy Ibekwe",
    "idleMinutes": 30, "forcePasswordChange": true, "auditRetentionDays": 730,
    "mfaForStaff": true, "timeZone": "America/Chicago",
    "rowVer": 1, "updatedAt": null, "updatedBy": null
  }
}
```

`PUT` takes `{ resetContact, resetRelay|null, idleMinutes, forcePasswordChange, auditRetentionDays, rowVer }` and returns the same shape. `mfaForStaff` and `timeZone` are read-only: MFA for staff is a PRD rule, not a switch. `forcePasswordChange` is the API-A7 rule in §2. Audit `settings.update`.

| Status | `code` | When |
|---|---|---|
| 409 | `CONFLICT` | Stale `rowVer` (another admin saved first) |
| 422 | `VALIDATION_FAILED` | `resetContact` 2–80 characters; `resetRelay` up to 80; `idleMinutes` 15, 30 or 60; `auditRetentionDays` 365, 730, 1825 or 2555 |

---

## 8. Cells and ZIPs, Services (M7)

PRD W-12, W-13, W-2, W-11, IL-5, CA-2, G-4. Permission keys:

| Key | Who | Opens |
|---|---|---|
| `config.cells` | Tech Admin, Church Admin, Integration Admin | Admin › Cells and ZIPs, every `/welcome/cell-map` call |
| `config.services` | Tech Admin, Church Admin | Admin › Services, every change to `/welcome/services` |

Every change is audited with old and new values (audit category `welcome`). Anyone else gets `403 FORBIDDEN`.

### `GET /welcome/cell-map`

```json
{
  "cells": [{ "cell": "Red", "entries": 88, "thisYear": 49,
              "zips": [{ "zip": "77450", "city": "Katy", "county": "Harris", "entries": 23, "thisYear": 12, "lastSeen": "2026-10-18" }] }],
  "unmapped": [{ "zip": "77082", "city": "Houston", "county": "Harris", "entries": 21, "thisYear": 15, "lastSeen": "2026-11-15" }],
  "outOfArea": 15, "noZip": 13,
  "rowVer": 3, "updatedAt": "2026-11-20T15:02:00Z", "updatedBy": "Esther Coleman"
}
```

`cells` is always Red, Yellow, Blue, Green (the four cells are fixed; adding a fifth is an open question). `unmapped` lists Greater Houston ZIPs (on the ZipGeo list, or 77xxx) that guests gave but no cell covers, busiest this year first (PRD W-11). `outOfArea` and `noZip` count entries that stay N/A. `city` / `county` come from ZipGeo, else the city most guests wrote. The whole map has one `rowVer`.

### `PUT /welcome/cell-map/zips/{zip}` · `DELETE /welcome/cell-map/zips/{zip}?rowVer=`

`PUT` body: `{ "cell": "Green", "rowVer": 3 }`. Adds the ZIP to a cell or moves it from another. `DELETE` takes it off the map. 200 for both:

```json
{ "zip": "77082", "cell": "Green", "from": null, "recalculated": 21, "rowVer": 4 }
```

**W-12: a changed mapping recalculates the cell group of every form entry with that ZIP, past months included** (`recalculated` = entries changed), so Welcome, LCM Metrics (including `/welcome/zipgeo`'s `cellGroup`), Connect and the dashboard follow at once. Audits `welcome.cellmap.set` / `welcome.cellmap.remove` with `before: { cell }`, `after: { cell, recalculated }` (`"N/A"` = no cell). An unchanged mapping changes nothing and is not audited. The front end confirms a removal first.

| Status | `code` | When |
|---|---|---|
| 409 | `CONFLICT` | Stale `rowVer` (someone changed the map) |
| 404 | `NOT_FOUND` | `DELETE` of a ZIP that is not on the map |
| 422 | `VALIDATION_FAILED` | `fields.zip` (5 digits), `fields.cell` (Red, Yellow, Blue or Green) |

### `GET /welcome/services`

Readable by `config.services` and by anyone who filters Welcome by service (`welcome.overview.view`, `welcome.lookup.view`, `welcome.lcm.view`); the guest form reads the same list (PRD G-4). Active services first, in form order, then retired ones.

```json
{
  "items": [{
    "id": "svc-1", "name": "Sunday 1st Service", "shortName": "1st service",
    "kind": "weekly", "day": 0, "time": "09:30", "startsOn": null, "endsOn": null,
    "shortForm": false, "active": true, "sortOrder": 1,
    "entries": 221, "lastUsed": "2026-11-15", "onForm": true,
    "rowVer": 1, "updatedAt": null
  }],
  "formToday": ["Sunday 1st Service", "Sunday 2nd Service", "Tuesday Bible Study", "Power Night", "Other"]
}
```

| Field | Meaning |
|---|---|
| `kind` | `weekly` (needs `day` 0 = Sunday … 6 and `time` `HH:MM`, church time) or `special` |
| `startsOn` / `endsOn` | Special events: the dates the form offers it, inclusive. Both `null` = on the form until retired |
| `shortForm` | Uses the short guest form (PRD W-2) |
| `onForm` | Active, and weekly or inside its dates (church date) |
| `entries` / `lastUsed` | Form entries naming this service |
| `formToday` | What the form lists today, in order; it always ends with `Other` |

### `POST /welcome/services` · `PUT /welcome/services/{id}`

Body: `{ name, shortName, kind, day, time, startsOn, endsOn, shortForm }` (`PUT` adds `rowVer`). `shortName` defaults to the first 20 characters of `name`. `POST` → 201 `{ "service" }`, added at the end of the active list. `PUT` → 200 `{ "service", "renamedEntries" }`.

**A new name applies to past entries too**: an entry points at its service, so its name follows (`renamedEntries` = entries now showing the new name). Audits `welcome.service.create` / `welcome.service.update` (changed fields only, plus `renamedEntries`).

| Status | `code` | When |
|---|---|---|
| 409 | `NAME_TAKEN` | `fields.name`: another service (active or retired) has this name, ignoring case |
| 409 | `CONFLICT` | Stale `rowVer` |
| 422 | `VALIDATION_FAILED` | `fields.name` (2–60, not "Other"), `fields.shortName` (up to 20), `fields.kind`, `fields.day`, `fields.time`, `fields.startsOn` / `fields.endsOn` (valid dates, both or neither, last ≥ first) |

### `POST /welcome/services/{id}/retire` · `POST /welcome/services/{id}/restore`

200 `{ "service" }`. Retired services leave the form; their entries stay and still count in every report. A restored service goes to the end of the active list. Audits `welcome.service.retire` / `welcome.service.restore`. 409 `LAST_SERVICE`: the form must keep at least one active service. The front end confirms a retire first.

### `DELETE /welcome/services/{id}`

200 `{ "deleted": true }`. Only for a service no entry names (a typo); anything else is retired. Audit `welcome.service.delete` with `before: { name }`. 409 `IN_USE` (has entries: retire it instead), 409 `LAST_SERVICE`. The front end confirms first.

### `PUT /welcome/services/order`

Body: `{ "ids": ["svc-2", "svc-1", …] }`, every active service exactly once (else 422 `VALIDATION_FAILED`, `fields.ids`). 200: the same shape as `GET /welcome/services`. Audit `welcome.service.reorder` with the old and new order (only when it changed).

## 9. QR codes (M7)

PRD 5.8 (QR-1 to QR-10), 6.14 (Q-1 to Q-8), 8.3 "QR code edge cases". Screen: Welcome › QR codes (`/welcome/qr`) and its print screen (`/welcome/qr/print`). Permission keys:

| Key | Who | Opens |
|---|---|---|
| `qr.view` | Tech Admin, Church Admin, Integration Admin, Welcome Lead, Welcome Team, Lead Pastor, Tech Team | The list, the detail and the scan counts |
| `qr.print` | Tech Admin, Church Admin, Integration Admin, Welcome Lead, Welcome Team | The print screen and `POST /welcome/qr-codes/print` |
| `qr.manage` | Tech Admin, Church Admin, Integration Admin | Every change, and `POST /welcome/qr-codes/check` |

The PRD says "church_admin and integration_lead create and edit; welcome_team can view and print; pastor_exec sees scan counts only". Here Integration Admin stands for the integration lead and Lead Pastor for pastor_exec. Tech Admin manages everything and Tech Team reads, as everywhere. Anyone else gets `403 FORBIDDEN`.

**Times.** `activeFrom` and `expiresAt` are UTC instants (ISO 8601). Screens show and enter them in church time (America/Chicago), and daylight saving is handled. `timeZone` is returned for clarity.

**Status (QR-1, QR-10).** The stored `state` is `draft`, `live` or `paused`. `status` is worked out on every read and every scan, so a code never stays Active past its expiry and no scheduled job is needed:

| `status` | When |
|---|---|
| `draft` | `state = draft` (saved, not turned on) |
| `paused` | `state = paused` |
| `scheduled` | live, and now < `activeFrom` |
| `expired` | live, and `expiresAt` ≤ now |
| `active` | live otherwise |

### The short address (QR-2, QR-3), backend only

Each new code gets a permanent `slug` (6 characters, without 0, O, 1 or I) and prints `https://go.tkp.example/{slug}`. **The domain is a placeholder** until TKP confirms it. The address never changes, so staff can change the destination or dates without reprinting.

`GET https://go.tkp.example/{slug}` is public (no sign-in). It:
- Reads the code and its dates **at request time**. Send `Cache-Control: no-store`, or a `max-age` of 60 or less, so a date change always takes effect.
- Returns `302` to the destination URL when the code is `active`.
- Returns `200` with the **inactive code page** (portal, PRD Q-8) when the code is `scheduled`, `paused`, `expired`, `draft`, deleted or unknown. The page shows a short message ("not active yet, starts …", "this code has ended" or "not active") and links to the guest form and Plan a Visit. It is never a blank error.
- Counts the scan (QR-6) with **no personal data**: one counter per code, church date, service running at the time, and outcome (`inactive` true or false). It stores no IP address, device, cookie or location. Rate-limit per IP in memory only.
- Takes "service at scan time" to be, in order:
  1. an active special event whose dates include today;
  2. a weekly service on today's weekday, from 60 minutes before its start to 2½ hours after;
  3. none ("Outside service times").

Legacy codes (QR-7) have no slug. Their printed address is today the church website form. At cutover it must redirect to the TKP Hub guest form (PRD transition plan, step 4). The backend or web host does that redirect, and counts it like any other scan.

**Mock only:** `GET /public/qr/{slug}` backs the "Try a scan" demo button, which exists only in mock mode. It returns `{ "outcome": "redirect", "url" }` or `{ "outcome": "inactive", "reason", "startsAt", "links": [{ "label", "url" }] }`, where `reason` is `not_started`, `expired`, `paused`, `draft` or `unknown`. The real backend does not need it.

**Destinations.** The portal base is a placeholder too.

| `destination` | Opens |
|---|---|
| `guest_form` | `/welcome`, plus `?service={id}` when a service is linked |
| `short_form` | `/welcome?form=short` |
| `plan_visit` | `/plan-a-visit` |
| `event` | `/events/{serviceId}` (a special event from §8) |
| `course` | `/learn/courses/{courseId}`: the published Grow classes (§13) |
| `prayer_wall` | `/prayer` |

### `GET /welcome/qr-codes`

```json
{
  "items": [{
    "id": "qr-2", "name": "Welcome desk table card",
    "slug": "HELLO7", "shortUrl": "https://go.tkp.example/HELLO7", "legacy": false,
    "destination": "guest_form", "targetId": null,
    "destinationLabel": "Guest form", "destinationUrl": "https://hub.tkp.example/welcome",
    "serviceId": null, "serviceName": null,
    "activeFrom": "2026-10-04T13:00:00.000Z", "expiresAt": null, "timeZone": "America/Chicago",
    "state": "live", "status": "active",
    "note": "Two cards on each welcome desk.", "caption": "New here? Scan to say hello",
    "createdAt": "…", "createdBy": "Esther Coleman", "updatedAt": "…", "updatedBy": null, "rowVer": 1,
    "scans": { "total": 412, "last30": 35, "lastAt": "2026-11-22" }
  }],
  "counts": { "active": 2, "scheduled": 2, "paused": 1, "draft": 1, "expired": 1 },
  "targets": { "event": [{ "id": "svc-5", "name": "168 Hours of Praise", "hint": "2027-01-03 to 2027-01-09" }],
               "course": [{ "id": "c-nb", "name": "New Believers Class", "hint": "Sundays · 9:30 am · Online" }] },
  "services": [{ "id": "svc-1", "name": "Sunday 1st Service" }],
  "can": { "manage": true, "print": true }
}
```

- Items are sorted Active, Scheduled, Paused, Draft, Expired, then by name.
- `scans` counts active scans only.
- `can` tells the screen which buttons to show.
- The front end refetches every minute, so a status change shows on screen.

**QR-8: errors, not warnings (TKP, 2026-11-25).** TKP asked for no warning labels: a problem either blocks saving until it is fixed, or isn't flagged at all. This changes PRD QR-8 and 8.3 ("warn, do not block"):
- **The code stops before its service** blocks saving, as `422 VALIDATION_FAILED` with `fields.expiresAt`. It is checked on create, full edit and the quick date edit (`PUT …/dates`). The service is the linked one; for an `event` code, the event counts as the service.
  - Weekly service: the code expires before the end of the next occurrence after max(now, `activeFrom`). A service counts as 2 hours long. The message reads "It would stop before the next … (date). Move the expiry after that service, or choose no particular service." or "It would stop during …".
  - Special event with dates: the code expires before 23:59 church time on the event's last day.
  - No expiry, or an expiry already in the past (an expired code), is never a problem.
- **Two codes for the same place** (the old `overlap` warning) is no longer flagged. Several printed codes opening the guest form (table cards, posters, the printed code) is normal.
- Codes no longer carry a `warnings` field.

### `GET /welcome/qr-codes/{id}`

Feeds the detail screen (QR-6):

```json
{
  "code": { "…": "as in the list" },
  "byDay": [{ "date": "2026-09-25", "scans": 0, "inactive": 0 }],
  "byService": [{ "service": "Sunday 1st Service", "scans": 260 }, { "service": "Outside service times", "scans": 9 }],
  "inactiveTotal": 3
}
```

| Field | Meaning |
|---|---|
| `byDay` | The last 60 church days, oldest first, including days with no scans |
| `byService` | All time, busiest first |
| `inactiveTotal` | Scans that reached the inactive page |

404 `NOT_FOUND` when the code does not exist.

### `POST /welcome/qr-codes` · `PUT /welcome/qr-codes/{id}`

Body: `{ name, destination, targetId, serviceId, activeFrom, expiresAt, caption, note }`. `PUT` adds `rowVer`. `POST` also takes:
- `draft`: true saves without turning the code on.
- `legacyUrl`: the link a code that is **already printed** opens (QR-7). The screen has one "Add a QR code" form that asks "Is this code already printed?" (TKP, 2026-11-25). "Yes" shows this field and requires it; "No" leaves it out, and the code gets a new short link. A legacy code is never a draft, and its link can't be changed later.

- `POST` returns 201 `{ "code" }` with a new slug (legacy codes get none). A live code with no `activeFrom` starts now; a draft keeps it null.
- `PUT` returns 200 `{ "code" }`. The slug never changes, so printed copies keep working (PRD 8.3). If nothing changed, nothing is audited.
- `caption` is printed with the code. It defaults by destination, for example "New here? Scan to say hello".

Audit actions:
- `welcome.qr.create` and `welcome.qr.legacy`: `after` holds the name, destination, dates, state and `legacyUrl`.
- `welcome.qr.update`: only the fields that changed (name, destination, service, activeFrom, expiresAt, note, caption).
- `welcome.qr.renew`: an edit that moves an expired code's dates so it works again. QR-4 allows reactivating, and requires it to be logged.

| Status | `code` | When |
|---|---|---|
| 409 | `NAME_TAKEN` | `fields.name`: another code already has this name, ignoring case |
| 409 | `CONFLICT` | Stale `rowVer` |
| 422 | `VALIDATION_FAILED` | Any of the field rules below |

Field rules behind `VALIDATION_FAILED`:
- `fields.name`: 2 to 60 characters.
- `fields.destination`: one of the six destinations.
- `fields.targetId`: an active special event, or a course.
- `fields.serviceId`: a service that exists.
- `fields.activeFrom`, `fields.expiresAt`: ISO instants, and **the expiry must come after the start**.
- `fields.expiresAt`: the code must keep working until its service or event is over (QR-8, above).
- `fields.caption`: up to 60 characters.
- `fields.note`: up to 500 characters.
- `fields.legacyUrl`: an http or https URL that is not already registered.

### `POST /welcome/qr-codes/check`

Needs `qr.manage`. The body is the form so far, plus `id` when editing. Returns 200 `{ "fields": { "expiresAt": "It would stop before the next Sunday 1st Service (…)" } }`, or `{ "fields": {} }` when all is well. The form calls it 400 ms after people stop typing, shows the message under Expires, and keeps Save off until it is fixed. The save checks again on the server.

### `PUT /welcome/qr-codes/{id}/dates`

The quick edit from the list (QR-4). It also backs the Extend buttons (+1 day, +1 week, +30 days), for a code that would expire during a live service (PRD 8.3).

- Body: `{ "activeFrom", "expiresAt", "rowVer" }`. Returns 200 `{ "code" }`.
- Audits `welcome.qr.dates` with the old and new dates, or `welcome.qr.renew` when an expired code works again.
- Errors: 409 `CONFLICT`; 422 `VALIDATION_FAILED` (`fields.expiresAt`: "The expiry must be after the start").

### `POST /welcome/qr-codes/{id}/publish` · `/pause` · `/resume`

Body: `{ "rowVer" }`. Returns 200 `{ "code" }`.

| Action | Effect | Audit |
|---|---|---|
| `publish` | Turns a draft on; the start is now if none was set | `welcome.qr.publish` |
| `pause` | Stops a live code at once; scans see the inactive page. The screen offers Undo. | `welcome.qr.pause` |
| `resume` | Switches a paused code back on | `welcome.qr.resume` |

Each audit records `before: { state }` and `after: { state }`. Errors: 409 `CONFLICT`; 409 `NOT_LIVE` when pausing a draft.

### `DELETE /welcome/qr-codes/{id}`

Returns 200 `{ "deleted": true }`.
- The address then shows the inactive page, and the scan counters are deleted with the code.
- Audit `welcome.qr.delete`, with `before` holding the name, destination, dates and state.
- 409 `LEGACY_CODE`: the code printed around the church today cannot be deleted, only paused.
- The front end asks for confirmation first, in plain words.

### `POST /welcome/qr-codes/print`

Needs `qr.print`. Body: `{ "ids": ["qr-1", "qr-2"], "layout": "table_card", "copies": 2 }`, where `layout` is `poster`, `table_card`, `bulletin`, `sticker` or `plain`. Returns 200 `{ "logged": true }` and audits `welcome.qr.print` (category `exports`). 422 `VALIDATION_FAILED` for `fields.ids` or `fields.layout`.

The sheets themselves (QR-5) are drawn by the front end as vector SVG on US Letter:
- Each code uses error correction level H, with the logo, caption and short address.
- The browser's print dialog saves a print-quality PDF.

| Layout | Per page | Printed code size |
|---|---|---|
| Poster | 1 | 5.5 in |
| Table card | 2 | 3 in |
| Bulletin insert | 4 | 2 in |
| Sticker | 12 | 1.5 in |
| Plain | as many as fit | 0.75–4 in, chosen on screen |

The screen warns when one square of a code would print smaller than 0.75 mm, and when a chosen code is not active. A server-side PDF generator (PRD Q-4, batch jobs) can replace this later without changing the screen.

**Open questions:**
- The domains for the short address and the portal.
- The address on today's printed code (seeded as a placeholder).
- Whether Tech Team should see QR codes.

---

## 10. Duplicate guests (M7)

PRD W-14 (duplicate detection by verified phone or email, never the name alone, with a review and merge screen), A-1 (one Person ID per person), WT-4 and WT-7, and 8.1 ("same phone or email submitted twice: link as a duplicate candidate; never auto-merge on name alone"). Screen: Welcome › Duplicates (`/welcome/duplicates`). The mock is `src/mocks/duplicates-api.ts`, with its tests in `src/mocks/duplicates-api.test.ts`.

| Key | Who | Opens |
|---|---|---|
| `welcome.duplicates.view` | Tech Admin, Church Admin, Integration Admin, Welcome Lead, Tech Team | The list and the merge history |
| `welcome.duplicates.merge` | Tech Admin, Church Admin, Integration Admin, Welcome Lead (TKP, 2026-11-25) | Merge, undo a merge, "not the same person", put back |

Anyone else gets `403 FORBIDDEN`.

**A record** is one person's Connect journey (`connectId`, TKP Connect `itg.Connect`), with all their form entries (`vw_WelcomeGuest`) and follow-up logs (`itg.ConnectLog`).

### How records are matched (A-1)

**Decided by TKP (2026-11-25):** match on the phone and email as typed, once normalised; the welcome form does not verify them. When guests verify a phone or email (portal sign-in), prefer the verified value.

Two records are a **candidate pair** when any phone or email on any of their form entries is the same once normalised:
- **Phone:** digits only. 10 digits becomes `+1` and the digits; 11 digits starting with 1 becomes `+` and the digits; anything else with 8 or more digits becomes `+` and the digits. Fewer than 8 digits is ignored. So `(832) 555-0167`, `+1 832-555-0167` and `832.555.0167` match.
- **Email:** trimmed and lower-cased.
- **Names never link records,** alone or together with anything else. A differing name sets `namesDiffer` so the screen can warn.

Groups are the connected sets of candidate pairs (three records can be one group), leaving out pairs marked "not the same person". The real backend should check new form entries against this as they arrive and **never merge on its own** (PRD 8.1).

### `GET /welcome/duplicates`

```json
{
  "groups": [{
    "id": "135-588",
    "reasons": [{ "kind": "phone", "value": "(832) 555-0167" }, { "kind": "email", "value": "funmi.okoro@example.com" }],
    "namesDiffer": true,
    "people": [{
      "connectId": 135, "name": "Funmilayo Okoro",
      "fields": { "firstName": "Funmilayo", "lastName": "Okoro", "phone": "(832) 555-0167", "email": "funmi.okoro@example.com", "address": "…", "city": "Katy", "zip": "77494" },
      "firstVisit": "2026-10-25", "lastVisit": "2026-10-25", "visits": 1, "serviceTypes": ["Sunday 1st Service"],
      "journey": { "status": "Active", "closedReason": null, "phase": 3, "churchOffice": "Pastor Femi Popoola", "integration": "Tobi Martins", "steps": 12 },
      "logs": 3, "rowVer": 1
    }],
    "suggestedJourney": 135,
    "newest": "2026-11-08"
  }],
  "dismissed": [{ "key": "146-589", "ids": [146, 589], "names": ["Kunle Durojaiye", "Bisi Durojaiye"], "reasons": [], "by": "Esther Coleman", "at": "…", "note": "Husband and wife share the home phone." }],
  "merges": [{ "id": "…", "at": "…", "by": "Esther Coleman", "keptId": 124, "keptName": "Marcus Adeleke",
               "merged": [{ "connectId": 587, "name": "Marcus Adeleke" }], "undoneAt": null, "undoneBy": null, "blocked": null }],
  "can": { "merge": true }
}
```

- `people` are sorted by first visit, oldest first.
- `visits` counts different service dates.
- `steps` counts the ticked checklist items.
- `logs` counts follow-up notes.
- `suggestedJourney` is the journey furthest along: Completed, then Active, then Closed; then by phase, steps and notes.
- Groups are sorted with the newest first visit first.
- `merges` is every merge, newest first. `blocked` says why one cannot be undone now (see undo below).
- Audited as `welcome.duplicates.view`.

### `POST /welcome/duplicates/merge`

```json
{ "keepId": 135, "mergeIds": [588], "journeyFrom": 588,
  "fields": { "firstName": 135, "phone": 588 },
  "rowVers": { "135": 1, "588": 1 } }
```

| Field | Meaning |
|---|---|
| `keepId` | The record that stays. Its `connectId` survives |
| `mergeIds` | The records merged into it |
| `journeyFrom` | Whose follow-up journey carries on |
| `fields` | For each of `firstName`, `lastName`, `phone`, `email`, `address`, `city` and `zip`, the record whose value to keep. Address brings its apartment; city brings its state. A field left out keeps the kept record's value |

Effect, in one transaction:
1. The chosen journey (status, phase, assignees, attempts, checklist, outcomes) is copied onto the kept record.
2. Every form entry and every follow-up log of the merged records moves to the kept record. The logs show the kept name.
3. Visit numbers are recounted by service date. The first visit becomes the earliest one. If there is more than one date, the person is marked as returned, with the second date as `returnVisitDate`. That feeds LCM "Came back within 30 / 90 days".
4. The merged records leave every list and count: Connect queues, metrics, Welcome and LCM. They are kept as `status = Closed`, `closedReason = "Merged"`, with `mergedInto`, `mergedAt` and `mergedById`, for the audit trail.
5. `rowVer` of the kept record goes up by 1.

Returns 200 `{ "mergeId": "…", "kept": { …person }, "merged": [588] }`. The backend stores, with the merge, what undo needs: every record as it was, the owner and visit number of each form entry, the owner and guest name of each log, and the kept record's `rowVer` right after the merge. Audited as `welcome.duplicates.merge`:
- `before.records` lists every record (name, contact fields, visits, journey status and phase);
- `after` holds the kept id, merged ids, `journeyFrom`, the chosen values and the visit count.

| Status | `code` | When |
|---|---|---|
| 404 | `NOT_FOUND` | A record no longer exists (merged already) |
| 409 | `CONFLICT` | A `rowVers` entry is stale |
| 409 | `NOT_DUPLICATE` | The records no longer share a phone or email (someone edited them, or marked the pair). Merging is only allowed inside one current group |
| 422 | `VALIDATION_FAILED` | No `mergeIds`; `journeyFrom` or a `fields` value is not one of these records |

The screen asks for confirmation first, naming every record and the consequence. The success toast offers Undo.

### `POST /welcome/duplicates/merges/{mergeId}/undo`

Undo a merge (TKP asked for it, 2026-11-25). No body. Effect:
1. The merged records come back to every list, as they were, with `rowVer` + 1.
2. Every form entry and log that existed at the merge goes back to its owner, with its visit number and guest name.
3. Logs and entries added to the kept record **after** the merge stay with the kept record.
4. The kept record gets back its own details and journey, **unless follow-up was saved on it since** (its `rowVer` moved on from the merge). Then it keeps its current journey, gets back its details only, and the response says `journeyKept: true`.

Returns 200 `{ "restored": [588], "journeyKept": false }`. Audited as `welcome.duplicates.unmerge`.

| Status | `code` | When |
|---|---|---|
| 404 | `NOT_FOUND` | No such merge |
| 409 | `ALREADY_UNDONE` | Undone already |
| 409 | `MERGED_AGAIN` | The kept record was merged into another one since (undo that one first), or a merged record is back already |

The screen asks first (not red: nothing is lost) and lists merges under **Merged**.

### `POST /welcome/duplicates/dismiss`

"Not the same person", for example a couple sharing the home phone. Body: `{ "ids": [146, 589], "note": "Husband and wife share the home phone." }`, where `note` is optional (up to 300 characters).
- Every pair in `ids` is remembered and never suggested again.
- Returns 200 `{ "dismissed": ["146-589"] }`.
- Audited as `welcome.duplicates.dismiss`.
- Errors: 422 `VALIDATION_FAILED` for fewer than 2 records, or records that don't exist.

### `DELETE /welcome/duplicates/dismissed/{key}`

Puts a pair back in the review list (the screen's "Put back for review" and the toast's Undo). `key` is the two `connectId`s, sorted, joined with `-`. Returns 200 `{ "restored": true }`, audited as `welcome.duplicates.restore`. Errors: 404 `NOT_FOUND`.

**Decided (TKP, 2026-11-25):** match on typed values until guests verify them; the Welcome Lead merges too; merges can be undone.

---

## 11. Import (M7)

PRD W-16 ("import wizard for past guest entries and follow-up tracker records with column matching, preview and error report"), WT-5, WT-7, 4.4 "Spreadsheet parsing". It is built as the **shared import engine** that the programme import (EV-23 to EV-29) and positions upload (P-4) reuse, so it follows their rules:
- the steps: start, columns and settings, preview and fix, confirm;
- file safety;
- partial import;
- undo;
- "importing the same file again creates no duplicates".

Screens: Welcome › Import (`/welcome/import`) and the wizard (`/welcome/import/{id}`). The mock is `src/mocks/import-api.ts` (rules) and `src/mocks/import-parse.ts` (reading files), with tests in `src/mocks/import-api.test.ts`.

| Key | Who |
|---|---|
| `welcome.import` | Tech Admin, Church Admin, Integration Admin, Welcome Lead (TKP, 2026-11-25): past guest entries |
| `welcome.import.followups` | Tech Admin, Church Admin, Integration Admin: follow-up tracker records (Connect notes) too |

Everyone else gets `403 FORBIDDEN`. Someone without `welcome.import.followups` gets 403 when uploading follow-up records, never sees those imports in the list, and can't open or undo them. `can.followups` in the list tells the screen whether to offer them. **Imports never send anything** to guests or staff, and never publish anything.

### Files (PRD EV-26, 4.4)

- **Formats:** `.xlsx` and `.csv` only.
  - `.xlsm`, `.xls` and `.xlsb` are refused with 415 `UNSUPPORTED_FILE`. The message says to save the file as .xlsx.
- **Limits:** up to 10 MB (413 `FILE_TOO_LARGE`) and 5,000 rows per sheet (422 `TOO_MANY_ROWS`). An empty file is 422 `EMPTY_FILE`; one that can't be read is 422 `UNREADABLE_FILE`.
- **Parsing.** The backend parses in a sandboxed background job, with memory and time limits.
  - It reads cached cell values only and **never evaluates a formula**.
  - It rejects macros, embedded objects and external links, and virus-scans the file.
  - Excel dates arrive as dates.
- **CSV:** UTF-8 with or without a byte order mark. The delimiter (`,` `;` or tab) is detected. Quoted cells may contain the delimiter, `""` and line breaks.
- **Storage.** The uploaded file goes to private storage. It is deleted after the retention period (default 30 days, a Setting).
- **Drafts.** A staged draft is **private to whoever uploaded it** and expires after 24 hours.

### What a row becomes

**Past guest entries** (`kind: "guests"`). One row is one visit (one welcome-form entry).

| Field | Notes |
|---|---|
| `serviceDate` (required) | A date in any common form: `2025-03-02`, `3/2/2025` (the `dateOrder` setting says month or day first), `Mar 2, 2025`, `2 March 2025`, or an Excel serial number such as `45601` (as Excel writes it into CSV). A future date is an error |
| `serviceType` | Must name a service from §8 (any letter case), else the `defaultService` setting. Otherwise an error that can be fixed in place |
| `firstName`, `lastName`, `phone`, `email`, `gender`, `maritalStatus`, `ageBracket`, `address`, `city`, `state`, `zip`, `country`, `howHeard`, `whoInvitedYou`, `willComeAgain`, `likeToBecomeMember`, `prayerRequest`, `comments` | Phones are normalised as in §10, then shown as `(832) 555-0901`. Choices take common short forms (`F`, `M`, `Y`, `N`). A value that isn't recognised is left out with a **warning**; it never blocks the row |
| `rating.Music` … `rating.Traffic` | Whole numbers from 0 to 10; anything else is left out with a warning |

- **Matching (A-1).** A row is matched to an existing guest **by phone or email, never by name**. If the name differs, the row gets a warning.
  - When the phone or email belongs to two records (a duplicate not merged yet), the row links to the oldest and warns.
- **One person, several rows.** Rows in the same file with the same phone or email are one new guest ("Same new guest as row 3").
- **Row key.** A row's key is the person and the service date (BR-02).
  - The same key twice in one file is an error on the later row.
  - A key that already exists is `unchanged` when every filled-in value matches, else `update`, with the list of `changes`.
  - **A blank cell never clears a value.**
- **Errors:** no service date, an unknown service, or no name, phone or email at all. A row with a name but no phone or email gets a warning: it can't be matched or followed up.
- **New guests.**
  - With `followUp: "history"` (the default), a person is created with their journey closed as `Imported history`, so no follow-up clock starts.
  - With `"start"`, people whose visit was in the last 14 days get an active, unassigned journey; older ones are still history.
- **Visit numbers** are recounted for every person touched. A second date marks the person as returned, which feeds LCM "Came back within 30 / 90 days".

**Follow-up tracker records** (`kind: "followups"`). One row is one contact: a Connect log (§3).

| Field | Notes |
|---|---|
| `date` (required) | A date with an optional time (`6:30 PM`, `18:30`) in church time; no time means noon. Stored as a UTC instant |
| `phone` / `email` | Finds the guest. **One of them is required**, and the guest must already exist: "Import their guest entry first" |
| `guestName` | Shown, and compared for a warning; **never used to match** |
| `team` | `Church office` (also `CO`) or `Integration` (also `IT`), else the `defaultTeam` setting |
| `caller` | Matched to a TKP Hub user by full name. Otherwise saved **by name only**, with a warning |
| `method`, `callOutcome`, `wantsMembership`, `lifeGroup`, `note` | `method` defaults to Phone Call |

- **Row key:** guest, the minute of `date`, and team.
- **What it adds:** logs only (marked "Imported from the follow-up tracker"). The guest's journey, checklist and assignees don't change.

**Columns that match nothing.** They go into `comments` / `note` as `Header: value` (`unmapped: "notes"`, the default), or are left out (`"ignore"`).

### `GET /welcome/imports`

Returns `{ items: ImportSummary[], can: { import } }`, newest first: committed and undone imports, plus **your own** drafts.

```json
{ "id": "…", "kind": "guests", "fileName": "Welcome cards 2025.xlsx", "fileSize": 3394, "status": "committed",
  "createdAt": "…", "createdBy": "Esther Coleman", "counts": { "total": 10, "new": 7, "update": 0, "unchanged": 0, "error": 3, "warnings": 2 },
  "result": { "added": 7, "updated": 0, "unchanged": 0, "failed": 3, "newGuests": 5 },
  "committedAt": "…", "committedBy": "Esther Coleman", "undoneAt": null, "undoneBy": null, "undoUntil": "…", "expiresAt": "…" }
```

`status` is `draft`, `committed`, `undone` or `discarded`.

### `POST /welcome/imports` (upload and analyse)

Multipart, with `kind` (`guests` or `followups`) and `file`. Returns 201 with the job (below):
- the first sheet with rows is chosen;
- the header row is found (the first of the first 10 rows with two or more text cells);
- columns are matched;
- the preview is built.

Audited as `welcome.import.upload`. The real backend may answer 202 and finish the analysis in the background; the screen then polls `GET /welcome/imports/{id}`.

### `GET /welcome/imports/{id}` · `PATCH /welcome/imports/{id}`

The job: the summary above, plus:

| Field | Content |
|---|---|
| `sheets[]` | `{ name, rows }`; `sheet` is the chosen one |
| `columns[]` | `{ index, header, samples (up to 3), field, confidence }`, where `confidence` is 1 for a known header name, 0.6 for a partial match (shown as "Check this"), 0 for none |
| `fileHeaders[]` | The header cells, kept after commit for the error file |
| `settings` | `{ headerRow, dateOrder: "MDY" \| "DMY", unmapped: "notes" \| "ignore", mode: "add" \| "update", defaultService, followUp: "history" \| "start", defaultTeam: "church_office" \| "integration" }` |
| `rows[]` | `{ rowNo (as Excel numbers it), status: new \| update \| unchanged \| error, values, cells (as in the file), errors: [{ field, message }], warnings[], match, changes: [{ field, from, to }], fixed[] }` |
| `services[]` | Service names, for the settings and fixes |
| `mine` | Whether you uploaded it |

`PATCH` takes any of the following and returns the new job:

| Key | Effect |
|---|---|
| `sheet` | Re-detects the header row and the columns, and clears fixes |
| `mapping` | `{ "<column index>": "<field>" \| null }`. One column per field: choosing a field takes it off any other column |
| `settings` | Partial. A new `headerRow` re-matches the columns |
| `fixes` | `[{ rowNo, field, value }]`: fix in place; the row is checked again |

Errors:
- 404 `NOT_FOUND` for someone else's draft, or a discarded or expired one;
- 409 `NOT_DRAFT` once it has been imported;
- 422 `VALIDATION_FAILED`.

The real backend should page `rows` (`?status=&page=`) for big files.

### `POST /welcome/imports/{id}/commit`

Body `{ "mode": "add" | "update", "idempotencyKey": "…" }`, also sent as the `Idempotency-Key` header.
- **Partial import:** `new` rows go in. `update` rows go in only with `mode: "update"`. `error` rows don't, and are listed in the error file.
- **Idempotent:** the same key again returns the first result. A different key on a committed job is 409 `NOT_DRAFT`.
- Returns the summary with `result`.
- Audited as `welcome.import.commit`, with `after` holding added, updated, failed and new guests.
- The job keeps, for undo: what it created, what it changed (before and after), and the `rowVer` of each record it touched.

**Error file.** The front end builds it from `rows` with `status = error`: the original cells, then "Row in the file" and "What to fix". It is saved as CSV, and **any cell that starts with `=`, `+`, `-` or `@` gets a leading `'`** so a spreadsheet never runs it (formula injection, EV-31).

### `POST /welcome/imports/{id}/undo`

Body `{ "force": false }`. Allowed for 30 days after commit (else 409 `UNDO_EXPIRED`). Undo:
- removes the entries, logs and new guests it added, and the logs on those new guests;
- puts back the entries it changed;
- restores visit numbers and the returned flag on guests it touched, unless they changed since.

If something it added was worked on since (follow-up saved on a new guest, a changed visit changed again, a new guest merged away), the answer is 409 `CHANGED_SINCE`, with `fields.changed` listing each item in plain words. The screen shows the list and asks again; `force: true` then undoes anyway (EV-28: "undo it only with a warning and a list").

Other errors: 409 `ALREADY_UNDONE`, 409 `NOT_COMMITTED`. Audited as `welcome.import.undo`.

### `DELETE /welcome/imports/{id}`

Discards a draft: the staged file and fixes are deleted. Audited as `welcome.import.discard`. 409 `NOT_DRAFT` once imported (undo instead). The screen asks first.

**Templates and samples.** The start screen offers a CSV template per kind: field names as headers and one fictional example row, so every column matches on upload. In mock mode it also links two **fictional** sample files in `public/samples/`:
- `tkp-guests-sample.xlsx`: two sheets, a title row, messy headers, every kind of error;
- `tkp-followups-sample.csv`: rows for the seeded duplicate guests, plus an unknown phone and an unknown caller.

### The TKP Hub standard layout (adopted, 2026-11-25)

The old follow-up tracker's export is not available, so TKP adopted the template's columns as **the** layout for any file brought in: the tracker export, old guest lists, and the welcome-desk spreadsheets. Files in this layout match every column with no checking. Other layouts still work through column matching.

- **Past guest entries:** Service date, Service, First name, Last name, Phone, Email, Gender, Marital status, Age range, Address, City, State, ZIP, Country, How they heard about us, Who invited them, Will come again, Would like to become a member, Prayer request, Comments, Rating: Music, Rating: Preaching, Rating: Comfort, Rating: Hospitality, Rating: Church environment, Rating: The people, Rating: Parking, Rating: Traffic.
- **Follow-up tracker records:** Date and time, Guest phone, Guest email, Guest name, Team, Caller, Method, Outcome, Wants membership, Life group, Note.

Only the date (and, for follow-up records, a phone or email) is required; the rest may be left out or empty. The templates on the start screen are this layout, with one fictional example row. A test checks that every template column matches its field.

**Defaults confirmed by TKP (2026-11-25):** dates are read month first (US), and new guests from a file are added as history (no follow-up starts). Both can still be changed per import.

---

## 12. Reports hub (M7)

PRD PL-2 to PL-5, W-9 ("scheduled share to teams"), W-10, W-11, 8.3 ("reports hub, share a report, leadership monthly pack preview, executive snapshot"), and 8.2 ("rebuild the Power BI pages … replace manual PDF/CSV forwarding with scheduled report sharing"). Screens: Reports › Library (`/reports`), one report (`/reports/{id}`) and Reports › Schedules (`/reports/schedules`). The mock is `src/mocks/reports-api.ts`, with its tests in `src/mocks/reports-api.test.ts`.

| Key | Who |
|---|---|
| `reports.view` | Everyone who sees LCM Metrics: Tech Admin, Tech Team, Lead Pastor, Church Admin, Church Office Admin, Integration Admin, Welcome Lead |
| `reports.share` | Tech Admin, Church Admin, Integration Admin, Welcome Lead, Lead Pastor: share now, and create, change, pause, send and delete schedules |

Each report also has its own key (below). The library lists only the reports the person may open.

**Totals only, and groups under five are never shown alone (PL-1):**
- cities with fewer than 5 guests (this year and last) fold into one row, `"Fewer than 5 each (N places)"`, with `grouped: N`;
- a retention month with fewer than 5 first-time guests is `hidden: true`, with its numbers zeroed;
- inviters with only one guest are left out, as in LCM.

### The library

| `id` | Report | Key | Where | Periods | Share as |
|---|---|---|---|---|---|
| `lcm-pack` | Leadership monthly pack | `welcome.lcm.view` | `/welcome/lcm` (§5) | last full month, this month so far | link, PDF |
| `ratings-referrals` | Ratings and referrals (W-10) | `reports.view` | hub | last full month, last 3 / 6 full months, year to date | link, PDF, CSV |
| `ytd-service-location` | Year to date by service and location (W-11, PL-2) | `reports.view` | hub | year to date | link, PDF, CSV |
| `retention` | Retention (PL-3, C-13) | `reports.view` | hub | last 3 / 6 full months, year to date | link, PDF, CSV |
| `team-metrics` | Follow-up team metrics | `connect.metrics.view` | `/connect/metrics` | n/a | not shared |
| `executive` | Executive snapshot | `dashboard.view` | `/dashboard` | n/a | not shared |

**Periods** are resolved in church time when the report runs:

| Period | Months |
|---|---|
| `last_full_month` | Last month |
| `month_to_date` | This month to today |
| `last_3_months`, `last_6_months` | The full months before this one |
| `year_to_date` | January to today |

The answer carries `range: { from, to, label, inProgress }`, for example `"Aug – Oct 2026"`.

### `GET /reports`

Returns `{ reports: [ReportDef + { schedules, lastShared }], can: { share } }`.

### `GET /reports/{id}?period=&type=`

`type` filters by service. It must be a service from §8, else 422. A missing or wrong `period` falls back to the report's first period. Returns `{ id, data }`. Audited as `reports.view`.

- **`ratings-referrals`:**
  - `guests`, and `rated` (guests who rated at least one area).
  - `ratings[]`: `{ area, average (0–10, a blank is no answer), rated, low (5 or below), owner }`, where `owner` is the department its low-rating alert goes to (§5).
  - `howHeard[]`, `cities[]` (small places grouped) and `cells[]`, each `{ label, guests, share, grouped? }`.
  - `inviters[]`: `{ name, guests }`, two or more guests, top 10.
- **`ytd-service-location`:** first-time guests (`visitNumber = 1`) from 1 January to today, against the same days last year.
  - `thisYear`, `lastYear`, and `byMonth[]` as `{ month, thisYear, lastYear }`.
  - `byService[]`, `byCell[]` and `byCity[]` (small places grouped), each `{ label, guests, prior, grouped? }`.
- **`retention`:** for each first-visit month in the period, first-time guests confirmed back within 30 days of their first visit.
  - Each cohort is `{ month, firstTime, back, rate, viaForm, viaConnect, viaBoth, open, hidden }`, with `total: { firstTime, back, rate }`.
  - **Signals:** `viaForm` means a later form entry from the same person; `viaConnect` means Connect "Returned for 2nd visit" with a return date in the window; `viaBoth` means both.
  - `open`: guests whose 30 days aren't over and who aren't back yet.

### `POST /reports/{id}/export`

Body `{ "format": "pdf" | "csv", "period", "type" }`. The screen calls it **before** it prints or downloads, so every export is logged. Returns `{ "logged": true }`. Audited as `reports.export` (category exports).
- The CSV is built by the front end from the same data, with the period on top. Cells starting with `= + - @` are prefixed with `'`.
- The PDF uses the browser's print (the LCM print path).

### Share now: `GET /reports/{id}/recipients` · `POST /reports/{id}/share`

`recipients` lists active staff (not member-only accounts) as `{ id, name, roles, eligible, reason }`. **Only people who may open the report themselves are eligible**: a share never widens access.

`share` takes `{ period, serviceType, format: "link" | "pdf" | "csv", recipients: [ids], message }` and returns 201 with the run. Audited as `reports.share` (category exports).

**Errors:**
- 422 `VALIDATION_FAILED`: `fields.recipients` lists, for example, "Naomi Bello can't open this report". Also returned for a period or format the report doesn't offer.
- 422 `NOT_SHAREABLE`: team metrics and the executive snapshot.
- 403 without `reports.share`.

**Delivery (backend).** Email to each recipient's staff address:
- `link`: a link to the report in TKP Hub; they sign in to see it. This is the default for anything personal.
- `pdf` / `csv`: the file is attached, generated by the background job (PRD 4.4 "report exports", 8.2 "very large exports: background jobs, streaming, size caps").
- Never sent to anyone outside the staff list.

### Schedules: `/reports/schedules`

| Call | Body or effect | Audit |
|---|---|---|
| `GET` | `{ items: Schedule[], runs: ReportRun[] (newest 30), can: { share } }`, limited to reports the person may open | |
| `POST` | `{ reportId, name (2–80, unique), period, serviceType, frequency: "monthly" \| "weekly", day (monthly 1–28; weekly 0 = Sunday … 6), time ("HH:MM" church time), format, recipients, message }` → 201 | `reports.schedule.create` |
| `PUT /{id}` | The same plus `rowVer`. 409 `CONFLICT` if stale | `reports.schedule.update` (changed fields only) |
| `POST /{id}/pause` · `/resume` | `{ rowVer }` | `.pause` / `.resume` |
| `POST /{id}/run` | Send now (the job does the same at `nextRunAt`) | `reports.schedule.run` (category exports) |
| `DELETE /{id}` | The screen asks first. Runs already sent stay in the history | `reports.schedule.delete` |

- **`Schedule`:** `{ id, reportId, reportTitle, name, period, serviceType, frequency, day, time, format, recipients: [{ id, name }], message, active, nextRunAt (null when paused), lastRun, createdBy, createdAt, rowVer }`.
- **`ReportRun`:** `{ id, at, reportId, reportTitle, scheduleId, scheduleName, period (the resolved label), format, sentTo: [names], by ("Schedule" or a person), status: "sent" | "skipped", note }`.
- **Days** stop at 28 so every month has one.
- **Next run.** `nextRunAt` is the next church-time occurrence after now; daylight saving is handled.
- **Recipients checked at send time.** Each run, and each send now, checks the recipients again. Anyone who can no longer open the report is skipped and named in `note`. If no one is left, the run is `skipped`.

**Mock data:** two schedules ("LCM pack for the leadership council", monthly on the 2nd at 08:00, PDF to four people; and a paused weekly one), plus past runs. Separately, to give retention its follow-up signal, about one guest in nine has "Returned for 2nd visit" set, within four weeks of their first visit.

**Open questions:**
- **Sender** and reply-to address for report emails.
- **PDF attachments.** Should they be allowed, or links only? Links keep the numbers behind sign-in.
- **Reconciliation.** The Power BI figures each hub report must match before Power BI is turned off (8.2).

---

## 13. Grow: classes, sessions and rosters (M8 step 1)

PRD LMS-1 to LMS-8, WEB-9 to WEB-11, WEB-13, WEB-17, RG-1, RG-4 and access rule §2.3.

Figma Grow screens:
- `135:20362`: dashboard
- `135:20953`: classes
- `135:22921`: create a class
- `135:21567` and `136:29273`: class page
- `135:22208`: session

Screens:
- Grow › Dashboard: `/grow`
- Grow › Classes: `/grow/classes`
- One class: `/grow/classes/{id}`, with tabs Sessions, Roster and Resources
- The class form: `/grow/classes/new` and `/grow/classes/{id}/edit`
- The session editor: `/grow/classes/{id}/sessions/{sessionId|new}`

The mock is `src/mocks/grow-api.ts`, with its tests in `src/mocks/grow-api.test.ts`.

The screens say **class**; the API says **course**. A class is one cohort, such as "Growth Class (Cohort 2026-B)"; the next cohort is a new course.

### Who

| Key | Who | Lets them |
|---|---|---|
| `learn.view` | Tech Admin, Tech Team, Church Admin, Registrar, Course Author, Grader | Grow dashboard and classes |
| `learn.all` | Tech Admin, Tech Team, Church Admin, Registrar | See every class. Without it, only the classes they teach or grade (PRD U12) |
| `learn.manage` | Tech Admin, Registrar | Create, change, publish, archive and delete classes; registration; rosters and waitlists |
| `learn.author` | Tech Admin, Registrar, Course Author | Sessions, uploads and resources. A Course Author only for the classes they **teach** |
| `learn.export` | Tech Admin, Church Admin, Registrar | Export rosters (logged) |

- **Teachers are Course Authors** assigned to the class (TKP, 2026-11-25). They can also mark it (step 3), but never their own work.
- Church Admin views and exports, never edits (PRD §2 rule 3).
- A class someone can't see answers **404**, not 403: hidden means hidden.
- Members keep `grow.view`. It shows the learner side's "coming" page until the member portal is built.

### Rules we added where the PRD is silent

Grow follows the **Figma Grow flow** (TKP, 2026-11-26): pastoral classes, attendance, reflection assessments reviewed by a pastor, and certificates. It doesn't follow the PRD's exam engine, so there are no timers, attempts or appeals. Where the Figma is silent, we filled the gaps. Each choice:

1. **Status comes from the dates.** The stored `state` is `draft`, `published` or `archived`. The `status` the API returns adds:
   - `open`: published, before the first meeting;
   - `in_session`: from the first meeting to the end of the last;
   - `completed`: after the last meeting.

   Self-paced classes stay `open`.
2. **Creating makes a draft** with one blank session per meeting, dated weekly from the first session. The class page publishes it.
3. **Publish checks for a class** (RG-1):
   - a teacher;
   - for meeting classes: the day, time and start date, plus the place when it meets in person;
   - at least one session;
   - session 1 has content;
   - the attendance rule fits the session count.
4. **A session is empty** when it has no video, handout, summary or takeaway.
   - An empty session can't be published, and a published one can't be emptied.
   - A live online session also needs its time and join link before it can be published.
5. **Publishing a class doesn't publish its sessions.** People see published sessions only, so content can be added week by week. In Figma, session 6 is still a draft while the class is in session.
6. **Changing a session people have opened** (RG-1: "edits to live courses apply to new lessons unless confirmed"). The save must include `applyTo`:
   - `"new"`: people who haven't opened it get the new version; the rest keep theirs.
   - `"everyone"`: everyone gets the new version.

   Without it the answer is `422 APPLY_TO_REQUIRED`. Each such change raises `version`.
7. **Prerequisites are pathway steps,** not one class (LMS-3), because each class is a new cohort. The Registrar can let someone in without them by giving a reason of 5 characters or more. The reason is kept on the enrolment and in the audit log.
8. **Members-only classes** turn away External Students with `422 MEMBERS_ONLY` (PRD S-2).
9. **Automatic waitlist.**
   - When a seat frees up (someone leaves, or the seats go up), the first in line gets it. This is audited as `learn.enrol.promote` with `automatic: true`.
   - While seats are free, the Registrar can also seat someone out of turn.
   - Seats can't go below the number of people already enrolled.
10. **Changing the schedule** moves only the sessions that haven't met yet.
    - Once a class has started, its start date is fixed.
    - After publishing, the format can't switch between meeting and self-paced.
11. **Archive and delete.**
    - Archive is for finished classes, or open classes nobody has joined. A class in session is refused with `422 IN_USE`.
    - Delete is only for drafts nobody has joined.
12. **Leaving needs a reason.** The enrolment stays as `withdrawn`, and someone who left can be added again.
13. **Terms** run January–April (Spring), May–August (Summer) and September–December (Autumn). The dashboard shows the week of the term.

### `GET /learn/overview`

```json
{
  "term": { "label": "Autumn 2026 term", "week": 13 },
  "tiles": { "enrolled": 174, "waitlisted": 3, "running": 2, "sessionsThisWeek": 2 },
  "attention": [{ "id": "unpub-…", "kind": "unpublished", "title": "…", "detail": "…", "courseId": "c-growth", "action": "Add content" }],
  "week": [{ "courseId": "c-growth", "sessionId": "c-growth-s6", "title": "Growth Class (Cohort 2026-B)", "sessionTitle": "6. Covenant Community and Commissioning",
             "at": "2026-11-29T17:45:00.000Z", "where": "Live online", "enrolled": 54, "teachers": ["Doyin Olusanya"] }],
  "can": { "manage": true }
}
```

It covers only the classes the person may see.
- **Attention** (`kind`: `draft`, `unpublished` or `full`) lists:
  - draft classes;
  - sessions meeting in the next 7 days that aren't published;
  - full classes with people waiting.
- **Week** lists the live sessions in the next 7 days.

### Classes

| Call | Body or effect | Audit |
|---|---|---|
| `GET /learn/courses` | `{ items: CourseSummary[], scope: "all" or "assigned", can: { manage }, options: { teachers, graders } }` | |
| `POST /learn/courses` | `CourseInput` → 201 `{ course }`, a draft | `learn.course.create` |
| `GET /learn/courses/{id}` | `CourseDetail`, with `sessions`, `checks`, `progress`, `resources`, `can: { manage, author, export }` | |
| `PUT /learn/courses/{id}` | `CourseInput` + `rowVer` → `{ course, moved, promoted: [names] }`. 409 if stale | `learn.course.update` (changed fields only) |
| `POST /learn/courses/{id}/publish` | `{ rowVer }`. `422 PUBLISH_CHECKS` lists what's missing | `learn.course.publish` |
| `POST /learn/courses/{id}/registration` | `{ open, rowVer }`, published classes only | `learn.registration.open` / `.close` |
| `POST /learn/courses/{id}/archive` | `{ rowVer }` | `learn.course.archive` |
| `DELETE /learn/courses/{id}` | Drafts nobody has joined | `learn.course.delete` |

**`CourseInput`:**

| Field | Rule |
|---|---|
| `title` | 3–80 characters, unique among classes that aren't archived |
| `description` | Up to 500 characters |
| `step` | 1–7, or null |
| `format` | `live`, `recorded`, `reading` or `mixed` |
| `audience` | `everyone` or `members` |
| `prerequisiteSteps` | Pathway steps, each earlier than `step` |
| `teacherIds` | At least one active Course Author |
| `graderIds` | Graders or Course Authors |
| `schedule.day` | 0 = Sunday |
| `schedule.time` | "HH:MM", church time |
| `schedule.where` | `online` or `in_person` |
| `schedule.place` | Where an in-person class meets |
| `schedule.startsOn` | Falls on `schedule.day`; null while the term isn't set |
| `schedule.sessionCount` | 1–52 |
| `schedule.lengthMin` | 15–480 |
| `seats` | 1–1000, or null for no limit |
| `waitlist` | true or false |
| `completion.attendance` | Up to `sessionCount` |
| `completion.assessment` | `none`, `final` or `every` |
| `welcomeNote` | Up to 1,000 characters |

For self-paced formats, `day`, `time` and `startsOn` are null.

**Field errors** use dotted keys, such as `schedule.day`, `schedule.startsOn` and `completion.attendance`.

### Sessions

| Call | Body or effect | Audit |
|---|---|---|
| `POST /learn/courses/{id}/sessions` | `SessionInput` → 201 `{ session, course }`: a draft at position `number`; the rest move along | `learn.session.create` |
| `PUT /learn/sessions/{id}` | `SessionInput` + `rowVer`, plus `applyTo` (rule 6) | `learn.session.update`, with `applyTo` and `version` |
| `POST /learn/sessions/{id}/publish` | `{ rowVer }`. `422 PUBLISH_CHECKS` lists what's missing | `learn.session.publish` |
| `POST /learn/sessions/{id}/unpublish` | `{ rowVer }`, only while nobody has opened it | `learn.session.unpublish` |
| `DELETE /learn/sessions/{id}` | Drafts only, never the last session. The rest move up | `learn.session.delete` |

**`SessionInput`:**

| Field | Rule |
|---|---|
| `title` | 2–100 characters |
| `number` | Position in the class, 1-based |
| `kind` | `live`, `recorded` or `reading` |
| `startsAt` | ISO; live sessions only |
| `joinUrl` | https; live online sessions only |
| `durationMin` | 1–600, optional |
| `speaker` | Up to 80 characters |
| `summary` | Up to 1,000 characters |
| `video` | `{ kind: "file", file: Upload }`, `{ kind: "link", url }` with a YouTube or Vimeo link, or null |
| `scripture` | Up to 120 characters |
| `handouts` | Up to 10 uploads |
| `takeaways` | Up to 5, each up to 200 characters |

A `Session` adds `{ id, courseId, state, publishedAt, opened, version, empty, rowVer }`. `opened` counts the people still on the class who have opened it.

**Join link** (LMS-6): the learner side shows it 15 minutes before `startsAt`. The backend sends the reminders.

### Uploads and resources

**`POST /learn/uploads`** takes multipart `purpose` and `file`, and returns 201 `{ file: { id, name, size, type } }`.

| `purpose` | Allowed |
|---|---|
| `video` | MP4, MOV or M4V, up to 2 GB |
| `handout` | PDF, up to 25 MB |
| `resource` | PDF, Word, Excel or PowerPoint, up to 25 MB |

Anything else is a 422 with `fields.file`.

**Backend:**
- Store uploads in object storage.
- **Virus-scan each file before it can be published** (PRD 4.4).
- Serve files through short-lived links, only to people on the class.
- Large videos should upload directly to storage with a signed URL. The API contract stays the same.

**Class resources:** `POST /learn/courses/{id}/resources` with `{ file }` (up to 20 per class), and `DELETE /learn/courses/{id}/resources/{fileId}`. Audited as `learn.resource.add` and `learn.resource.remove`.

### Rosters and registration controls

| Call | Body or effect | Audit |
|---|---|---|
| `GET /learn/courses/{id}/roster` | `{ courseId, title, seats, publishedSessions, items: Enrolment[], can: { manage, export } }` | |
| `GET /learn/courses/{id}/people?q=` | Up to 12 people, by name or email: `{ id, name, email, learner, enrolled, missing }`. `missing` lists the pathway steps they haven't finished | |
| `POST /learn/courses/{id}/roster` | `{ personId, waive }` → 201 `{ enrolment }`: enrolled, or waitlisted when the class is full | `learn.enrol.add` / `.waitlist` |
| `POST /learn/enrolments/{id}/withdraw` | `{ reason }` → `{ enrolment, promoted }` | `learn.enrol.withdraw` |
| `POST /learn/enrolments/{id}/promote` | Gives a waiting person a seat now. `422 FULL` if no seat is free | `learn.enrol.promote` |
| `POST /learn/courses/{id}/roster/export` | Called **before** the CSV downloads | `learn.roster.export` (category: exports) |

**`Enrolment`:**

| Field | Meaning |
|---|---|
| `id`, `personId`, `name`, `email` | Who |
| `learner` | An External Student |
| `status` | `enrolled`, `waitlisted`, `withdrawn` or `completed` |
| `enrolledAt` | When they joined |
| `position` | Place on the waitlist |
| `opened` | Published sessions they have opened |
| `waived` | The reason a prerequisite was waived |
| `withdrawnReason` | Why they left |

**Errors:**

| Code | When |
|---|---|
| `ALREADY_ENROLLED` | They're already on the class |
| `MEMBERS_ONLY` | An External Student, for a members-only class |
| `PREREQUISITE` | A pathway step isn't finished and no reason was given (`fields.waive`) |
| `FULL` | No seat is free and there's no waitlist |
| `CLOSED` | The class has finished |

**Audit log:** a new "Grow" filter. The target shows the class name.

**QR codes:** codes that open a course (§9) now list the published classes.

### Mock data

Seven classes on the pathway, dated from today:

| Class | State |
|---|---|
| Growth Class | In session; session 6 is still a draft |
| New Believers | In session; session 5 is ready but not published |
| Doctrinal Foundations | Opens in two weeks; full, with 3 people waiting |
| School of Disciples | Starts next week |
| Water Baptism | Finished |
| School of Ministry | A draft, for January |
| A prayer class | Self-paced |

There are 180 fictional people. About one in seven is an External Student.

Demo accounts:
- **Registrar:** Tolu Ajayi
- **Course Authors (teachers):** Doyin Olusanya, Folabi Adewale, Ayo Oladipo, Olusegun Ogunleye, Esther Oyelaran
- **Grader:** Kemi Adebayo

**Next in M8:**
- step 2: attendance and the assessment builder (§14, built);
- step 3: grading (§15, built);
- step 4: certificates and the drop-off report (§16, built);
- step 5: the cohort forum (§17, built).

**Open questions:**
- **Terms.** Does TKP name its terms Spring, Summer and Autumn, starting in January, May and September?
- **Pathway.** Are the seven steps and their order right?
- **External Students.** Which classes may they join? We assumed every class that isn't members-only.

---

## 14. Grow: attendance, session page and assessments (M8 step 2)

This step follows the Figma Grow flow (TKP, 2026-11-26).

Figma screens:
- `135:24429`: Mark attendance
- `136:26483`: Session detail
- `135:23449` and `135:24058`: Assessment builder

Screens:
- Session page: `/grow/classes/{id}/sessions/{sessionId}`. The session editor moved to `…/edit`.
- Attendance: `…/sessions/{sessionId}/attendance`
- The class page's **Assessments** tab
- The builder: `/grow/classes/{id}/assessments/new?after={n}` and `/grow/classes/{id}/assessments/{assessmentId}`

The mock is `src/mocks/grow-teaching.ts`, with its tests in `src/mocks/grow-teaching.test.ts`.

**Who.** Class teachers (Course Authors) and the Registrar mark attendance and build assessments. Graders and Church Admin can see both, but can't change them. A class someone can't see answers 404.

### Attendance

Each person on the class gets **Joined**, **Recording** or **Missed**. Joined and Recording both count as attended, for the completion rule `completion.attendance`.

Rules we added where the Figma is silent:

1. **Suggested marks from the join log.** The meeting platform's join log and the video player's watch log give a suggestion for each person:
   - any live join suggests Joined;
   - watching at least 80% of the recording suggests Recording;
   - anything else suggests Missed.

   A first sheet starts from these suggestions. "Reset to join logs" puts them back, and "Mark all joined" sets everyone to Joined. A live join shorter than half the session carries a note ("Joined for only 10 of 60 minutes …"), as in the Figma.
2. **Saving.** "Save and come back later" saves part-way (`state: "draft"`). **"Save attendance"** needs everyone marked (`state: "saved"`).
3. **Grace period: 7 days after the session ends.** The Figma says "Members marked 'Missed' have 7 days to watch the class stream." Within that time, someone saved as Missed who watches at least 80% of the recording **counts automatically**, without anyone changing the mark. The sheet shows `auto: true` for them.
4. **After the grace period** the marks lock. Only the Registrar can change them, and must give a reason of 5 characters or more, which is audited.
5. Attendance opens when a live session **starts**. Recorded sessions have none.

| Call | Body or effect | Audit |
|---|---|---|
| `GET /learn/sessions/{id}/attendance` | `AttendanceSheet`. `422 NOT_STARTED` before the session starts | |
| `PUT /learn/sessions/{id}/attendance` | `{ marks: { [enrolmentId]: "joined" \| "recording" \| "missed" \| null }, final, rowVer, reason }`. `rowVer` is 0 for a first save. Returns the sheet | `learn.attendance.draft` / `learn.attendance.save`: counts before and after, how many changed, and the reason when locked |

**`AttendanceSheet`:** `{ sessionId, courseId, courseTitle, sessionTitle, number, startsAt, lengthMin, state: "not_started" | "draft" | "saved", savedAt, savedBy, graceEndsAt, locked, rows, can: { edit, override }, rowVer }`.

Each row is `{ enrolmentId, name, mark, suggested, log, flag, auto }`. Examples of `log`: "Joined 11:44 am · full duration (60 min)", "Watched the recording Nov 23 (100% completed)", "No log detected".

**Errors:**

| Code | When |
|---|---|
| `VALIDATION_FAILED` | A final save with people unmarked ("44 people aren't marked yet") |
| `LOCKED` | A teacher, after the grace period |
| `VALIDATION_FAILED` with `fields.reason` | The Registrar, after the grace period, with no reason |
| `CONFLICT` | Someone else saved since this sheet was loaded |

**Elsewhere:**
- Session rows on the class page show "N% attended" or "Attendance not marked".
- The roster gains `attended` (sessions marked Joined or Recording).
- The dashboard lists every session that has met, isn't saved and is still in its grace period. The item's `to` goes straight to the sheet.
- The dashboard tile **"Joined live"** counts live joins in the last 7 days. It replaces "Sessions this week", as in the Figma.

**Backend:** pull the join log from the meeting platform (Zoom or similar) after each session, and the watch log from the video player. Join each log row to a person by their TKP Hub account; the join link is personal per enrolment for this reason.

### Session page: `GET /learn/sessions/{id}`

`{ session, course: { id, title, status, teachers, enrolled, format, where, lengthMin }, stats, attendance, assessments, can: { author, attendance } }`

- **`stats`:** `{ attendanceRate, attended, marked, submissions, expected, videoWatch }`.
  - `submissions` is null when no published assessment opens after this session.
  - `videoWatch` is the average percentage watched by people who watched the recording.
- **`attendance`:** `{ state, savedAt, savedBy, due }`, or null when the session takes no attendance.
- **`assessments`:** the assessments that open after this session, as `{ id, title, status }`.

The Figma's "Forum activity" card arrives with the forum (step 5), and "View submissions" with review (step 3).

### Assessments

Response types, from the Figma:

| `kind` | Shown as | Response |
|---|---|---|
| `short` | Short reflection | Short answer; members respond with 2–4 sentences |
| `choice` | Multiple choice | 2–8 options |
| `scale` | Spiritual check-in | 1–5: Struggling, Okay, Steady, Growing, Thriving |

Each question has `{ id, kind, prompt, required, options }`.

**`AssessmentInput`:**

| Field | Rule |
|---|---|
| `title` | 3–100 characters |
| `afterSession` | The 1-based session it opens after |
| `windowDays` | 3, 7, 14, 21 or 28 |
| `final` | true or false |
| `questions` | Up to 20 |

The Figma chip "Recommended: 3–5 items" is guidance only.

Rules we added where the Figma is silent:

1. **When it opens.** For a class that meets, it opens when its session **ends** and closes `windowDays` later. For a self-paced class it opens as each person finishes that session. If the session moves, the assessment moves with it.
2. **Status:** `draft`, then `scheduled` (published, not yet open), then `open`, then `closed`.
3. **Two-step builder.** Step 1 is the Figma form. Step 2 previews the assessment as members will see it, with the dates and who receives it, then publishes.
4. **Drafts can be incomplete.** Publishing needs:
   - a title;
   - at least one question;
   - every prompt filled in;
   - multiple-choice questions with at least two options, none empty and none repeated;
   - at least one required question;
   - a session with a date, for classes that meet.

   `problems` lists what is missing.
5. **Once it opens, the questions and the session are fixed.** Only the window (and the title) can change, and the window can't close it in the past. Changing the questions gives `422 QUESTIONS_LOCKED`.
6. **One final assessment per class.** Marking another one final moves the flag. The answer names the assessment that lost it in `movedFinal`.
7. **Undoing publication.** A scheduled assessment can go back to draft. An open one can't. Only drafts can be deleted.

| Call | Body or effect | Audit |
|---|---|---|
| `POST /learn/courses/{id}/assessments` | `AssessmentInput` → 201 `{ assessment, movedFinal }`, a draft | `learn.assessment.create` |
| `GET /learn/assessments/{id}` | `Assessment` | |
| `PUT /learn/assessments/{id}` | `AssessmentInput` + `rowVer` → `{ assessment, movedFinal }` | `learn.assessment.update` |
| `POST /learn/assessments/{id}/publish` · `/unpublish` | `{ rowVer }` | `learn.assessment.publish` / `.unpublish` |
| `DELETE /learn/assessments/{id}` | Drafts only | `learn.assessment.delete` |

An **`Assessment`** adds `{ id, courseId, courseTitle, status, opensAt, closesAt, publishedAt, createdBy, submissions, problems, questionsLocked, can: { edit }, rowVer }`. `CourseDetail.assessments` lists the class's assessments.

**Mock data:**
- Growth Class has an open "Session 5 reflection" and the scheduled final "Class Reflection" (the Figma example).
- Doctrinal Foundations has an unfinished draft.
- Join logs and saved attendance exist for every session that has met, except the newest session of each class still running.

**Open questions:**
- **Meeting platform.** Which one does TKP use (Zoom?), and can its join log be read automatically?
- **Recording.** Is 80% of the recording the right bar for "watched"?
- **Grace period.** Should it be 7 days for every class?

---

## 15. Grow: the pastor's review (M8 step 3)

This step follows the Figma Grow flow (TKP, 2026-11-26).

Figma screens:
- `135:25044`: Assessment Submission (the list)
- `136:27588`: Assessment Review (one person)

Screens:
- `/grow/classes/{id}/assessments/{assessmentId}/submissions`
- `…/submissions/{submissionId}`

They open from the dashboard, the assessment ("Review answers"), the session page ("View submissions") and the class's Assessments tab. The mock is `src/mocks/grow-review.ts`, with its tests in `src/mocks/grow-review.test.ts`.

**Who reviews:** the class's teachers, its assigned graders and the Registrar. Church Admin and Tech Team can read only.

### The list: `GET /learn/assessments/{id}/submissions`

`{ assessment, counts: { all, review, returned, pending, excused }, items, pending, lastReminder, can: { review, remind, excuse } }`

- **`items`:** submissions, those waiting for review first. Each is `{ id, enrolmentId, name, submittedAt, state, outcome, reviewer, preview }`, where `state` is `submitted`, `in_review` (saved for later) or `returned`, and `preview` is the start of their first short answer.
- **`pending`:** people on the class who haven't answered, as `{ enrolmentId, name, attended, sessions, watched, excused }`. `watched` is the best share of the session's recording they've watched.
- **Filters** follow the Figma: Not submitted, All submissions, Needs pastoral review, Approved and returned. Search covers names and answers. The list sorts oldest first, newest first or by name.

### One submission: `GET /learn/submissions/{id}`

`{ id, assessment: { id, title, courseId, courseTitle, questions }, name, firstName, submittedAt, attended, sessions, answers, state, outcome, note, shareNote, reviewer, returnedAt, history, queue: { prev, next, left }, can: { review, blocked }, rowVer }`

- **`answers`** are keyed by question id:
  - short: the text;
  - multiple choice: the option index;
  - check-in: 1–5.
- **`queue`** steps through the answers still waiting for review. After returning one, the screen opens the next.

### Review: `PUT /learn/submissions/{id}/review`

`{ outcome, note, shareNote, release, rowVer, reason }`, returning the submission.

Rules we added where the Figma is silent:

1. **Outcomes** (the Figma's "Passed: well done", plus two more):

   | `outcome` | Shown as | Effect |
   |---|---|---|
   | `passed` | Passed: well done | Counts for the certificate |
   | `follow_up` | Let's talk: a pastor will follow up | A pastor follows up |
   | `resubmit` | Try again: reopen it for them | Their answers open again until the assessment closes |

   Anything but Passed needs a note of 10 characters or more, with "Share my note" on, so they know what to do next.
2. **Saving and returning.** "Save for later" (`release: false`) saves a draft review (`in_review`). "Return to {name}" (`release: true`) needs an outcome. They then see the outcome, and the note if it's shared.
3. **Changing a returned review** (PRD RG-2, "score change log") needs a reason of 5 characters or more. The change is kept in `history` and audited as `learn.review.change` with the outcome before and after. A returned review can't go back to "saved for later".
4. **No self-review** (PRD RG-2, "self-grading block"). If the learner's email is the reviewer's, the answer is `403 SELF_REVIEW` and someone else reviews it.
5. `409 CONFLICT` if someone else reviewed it first.

Audit: `learn.review.save`, `learn.review.return` and `learn.review.change`, each with the person, the outcome and whether the note was shared.

### Reminders and excusing

- **`POST /learn/assessments/{id}/remind`:** the Figma's "Send gentle reminder email". It goes to everyone who hasn't answered and isn't excused, only while the assessment is open (`422 NOT_OPEN`), and at most **once a day** per assessment (`422 TOO_SOON`). Returns `{ sent }`. Audited as `learn.review.remind`.
- **`PUT /learn/assessments/{id}/excused/{enrolmentId}`** with `{ reason }`, and **`DELETE`** to take it back. This is the Figma's "Excused: Out of state travel". Excused people get no reminders, and the assessment doesn't hold back their certificate (step 4). Someone who has already answered can't be excused (`422 ANSWERED`). Audited as `learn.review.excuse` and `learn.review.unexcuse`.

**Dashboard:** "{class}: N answers need your review" goes to people who can review that class.

**Mock data:** Growth Class's "Session 5 reflection" has:
- 8 answers waiting for review;
- the rest returned by Pastor Doyin, a few of them "Let's talk";
- several people who haven't answered, one of them excused for travel.

**Backend:** the learner app sends answers to an endpoint of its own (out of scope here). Emails use the church's sender (still open, §12).

**Open questions:**
- **Outcomes.** Are Passed, Let's talk and Try again the right three?
- **Notes.** Should notes always be shared, or stay optional as in the Figma?

---

## 16. Grow: certificates and the drop-off report (M8 step 4)

This step follows the Figma Grow flow (TKP, 2026-11-26).

Figma screens:
- `136:28021` and `136:28427`: Certificate Review
- `136:28729`: Drop-Off Reports
- `131:12926`: the member's view of a certificate, used for what a certificate shows

The PRD covers LMS-9 (certificates with a unique code and a public verify page), G-12 (the verify endpoint) and PL-1 (small groups hidden).

Screens:
- Grow › Certificates: `/grow/certificates`, for anyone with `learn.view`, limited to their classes
- Grow › Drop-off report: `/grow/drop-off`, needs `learn.all`

The mock is `src/mocks/grow-certs.ts`, with its tests in `src/mocks/grow-certs.test.ts`.

### Who is ready

A person is **ready** when they are on the class, have no valid certificate for it, and meet its completion rules (§13):
- **Attendance:** sessions marked Joined or Recording (§14) reach `completion.attendance`. For self-paced classes, a session counts once it's opened.
- **Assessment rule:**
  - `none`: nothing needed;
  - `final`: the final assessment returned as Passed, or excused;
  - `every`: every published assessment Passed or excused (§15).

Readiness doesn't wait for the last session. The Figma's "Attended 11 of 12 (make-up completed)" shows people can be ready early.

`GET /learn/certificates` returns `{ ready, inProgress, issued, can: { issue } }`:
- **`ready`:** `{ enrolmentId, name, courseId, courseTitle, attended, needed, sessions, assessment, step, teacher, pastor }`. `assessment` reads, for example, "Class Reflection passed", "Assessments passed", "No assessment needed" or "Excused from …".
- **`inProgress`:** `{ enrolmentId, name, courseId, courseTitle, missing }`. `missing` reads, for example, "Attend or watch 2 more sessions", "Answer Class Reflection" or "Class Reflection: waiting for review".
- **`issued`:** `Certificate[]`, newest first. Certificates from older cohorts (`courseId: null`) are listed only for people with `learn.all`.

### Issue, reissue, revoke

Only the Registrar (`learn.manage`) issues, reissues and revokes. The Figma's "Individual verification required" means there's no "issue all": each certificate is issued on its own, after the preview.

| Call | Body or effect | Audit |
|---|---|---|
| `POST /learn/enrolments/{id}/certificate` | Issue, optionally with `{ name?, teacher?, pastor? }`: how those print, corrected on the preview. Blank or missing keeps the default (the person's name, the class teachers, the Lead Pastor); each is at most 80 characters, the name at least 2 (`422 VALIDATION_FAILED` with `fields`). The person's own record isn't changed. Checks readiness again (`422 NOT_READY` lists what's missing; `422 ALREADY_ISSUED`) → 201 `{ certificate }` | `learn.certificate.issue` (any corrected field, before and after) |
| `POST /learn/certificates/{id}/reissue` | `{ reason, name }`. A **new copy with a new serial**; the old one becomes `replaced` (the Figma rule). `name` can correct a spelling | `learn.certificate.reissue` (old and new serial, name, reason) |
| `POST /learn/certificates/{id}/revoke` | `{ reason }`. Status `revoked`; the record stays | `learn.certificate.revoke` |
| `POST /learn/certificates/{id}/print` | Called before the PDF is downloaded | `learn.certificate.export` (category: exports) |

**`Certificate`:** `{ id, serial, name, courseId, courseTitle, step, teacher, pastor, teacherSignature, pastorSignature, issuedAt, issuedBy, status, replaces, replacedBy, reason, verifyUrl }`, where `status` is `valid`, `replaced` or `revoked`.

**Signatures.** Each staff member keeps one signature, drawn or uploaded on **My signature** (`/account/signature`, from the sidebar footer):

| Endpoint | What it does | Audit |
|---|---|---|
| `GET /me/signature` | `{ signature }`: an image URL, or `null` | |
| `PUT /me/signature` | `{ signature }`: a PNG or JPEG. The browser crops it and makes the paper transparent first; at most about 220 KB (`422 VALIDATION_FAILED`) | `account.signature.save` |
| `DELETE /me/signature` | Removes it | `account.signature.remove` |

- **Ready rows** carry `teacherSignature` and `pastorSignature`: the saved ones. The teacher's only when the class has exactly one teacher, since one person's signature shouldn't stand for several.
- **Issuing** takes `teacherSignature` and `pastorSignature` too. Missing means the saved one, `null` means none, and an image means that one, for this certificate only (the person's saved signature isn't changed). The audit records `saved`, `added` or `none` for each, not the image.
- **Issued certificates keep a copy** of the signatures they were issued with, so changing or removing a saved signature never alters them. A reissue keeps the same signatures. Certificates issued before signatures existed have none.
- The mock stores images as data URLs; a real backend keeps the files in storage and returns their URLs.

Rules we added where the Figma is silent:
1. **Serials** run per calendar year: `TKP-2026-089`, as in the Figma.
2. **Issuing completes the step.** The enrolment becomes `completed`, and the person's pathway step counts as finished, which meets later classes' prerequisites (§13).
3. **Revoking** puts the enrolment back to `enrolled`. It also removes the finished step, unless another valid certificate covers it.
4. **The certificate shows:**
   - the church crest;
   - "Certificate of completion";
   - the name, the class and the pathway step;
   - the class teacher and the parish pastor (the Lead Pastor account), each with their signature when there is one;
   - the ID and issue date (the verify address isn't printed: the QR code carries it);
   - a QR code to the verify page.

   The flow is review → issue → download. **Issue certificate** opens the certificate as it will print, with the name, class teacher and parish pastor editable; issuing gives it its serial and QR code, and the same dialog then offers **Download PDF** (A4 landscape, made in the browser). A server-generated PDF (PRD 4.4, "certificate PDFs") can replace this without changing the screen.
5. **Both reasons** (reissue and revoke) need 5 characters or more, for the pastoral audit. Nothing is ever deleted.

### Public verify (PRD G-12, U17)

`GET /public/certificates/{serial}`. No sign-in, case-insensitive. Returns name, course, date and status only:
- `{ serial, name, course, issuedOn, status }`, where `status` is `valid`, `replaced` or `revoked`;
- or `{ serial, status: "unknown" }` for a serial that doesn't exist.

The printed link is `https://hub.tkp.example/verify/{serial}`, a placeholder like the QR domains in §9. The verify page belongs to the public web portal.

### Drop-off report: `GET /learn/reports/drop-off?period=12m|year|all`

`{ period, from, tracked, steps, insight, followUps, can: { copy } }`

- **`steps`** has one row per pathway step: `{ step, label, started, movedOn, rate, hidden, nextOffered }`.
  - `started`: people who started the step in the period, counting finished steps and current enrolments.
  - `movedOn`: of those, people who have ever started the next step.
  - When nobody has ever started the next step (it isn't offered yet), `movedOn` and `rate` are null. There's no drop to measure.
  - **PL-1:** a step with fewer than 5 people is `hidden`, with its numbers zeroed.
- **`insight`:** the step with the lowest `rate`, as `{ from, to, movedOn, started }`. This is the Figma's "Most people stop between Water Baptism and Growth Class – 42 of 96".
- **`followUps`:** the Figma's "Follow-ups this week", as `{ id, title, detail, count, names }`. The lists are:
  - the two biggest groups of "finished {step} in the last 4 months but haven't started {next}";
  - for each class still running, people with no live join or recording watched in **21 days**.

  `names` is filled only for people with `learn.export`.
- **`POST /learn/reports/drop-off/copy`** with `{ list }` logs "Copy list" before the names reach the clipboard. Audited as `learn.dropoff.export` (category: exports).

### Dashboard

- **Tiles:** **"Awaiting certificates"** (from the Figma) replaces "Waiting for a seat". The waitlist count moves into its hint.
- **Alerts:**
  - "{n} people finished {class}: certificates ready to issue". It names the rule met, as the Figma does ("Requirements met: …"), and goes to `/grow/certificates`.
  - For people with `learn.all`: "{n} people haven't joined any session in 3 weeks", going to the drop-off report.

**Mock data:**
- Water Baptism Class finished three weeks ago. Most people who came to both sessions already have certificates; four are ready.
- Seven self-paced prayer learners are ready.
- Earlier cohorts have certificates in the register (`TKP-2026-061` onwards).
- Everyone has a dated pathway history, so the report's periods differ.

**Open questions:**
- **Certificate design.** One for every class, or one per class (PRD "certificate templates")? And who signs: the class teacher and the Lead Pastor?
- **Verify address.** The domain for the public verify page.
- **Pathway.** Is "moved on" right as "started the next step"? Or should it be "finished the next step"?

---

## 17. Grow: the cohort forum (M8 step 5)

This step follows the Figma Grow flow (TKP, 2026-11-26).

Figma screens:
- `136:29952`: Cohort Community and Forum
- `136:30735`: Forum thread detail

The forum isn't in the PRD. TKP included it on 2026-11-25.

Screens:
- `/grow/classes/{id}/forum`: opened from "Class forum" on the class page, the dashboard and the session page's "Forum activity"
- `/grow/classes/{id}/forum/{threadId}`

The mock is `src/mocks/grow-forum.ts`, with its seed in `src/mocks/seed/forum.ts` and its tests in `src/mocks/grow-forum.test.ts`.

**Who:**
- **Learners post** from the member app (not in this console).
- **Staff read, reply as pastors and moderate** here: the class's teachers and the Registrar.
- **Graders, Church Admin and Tech Team** can read only. They never see hidden posts.

### `GET /learn/courses/{id}/forum?filter=&q=&sort=&page=&pageSize=`

`{ course: { id, title, enrolled, moderators }, stats: { threads, needsPastor, participation, participants }, counts, pinned, items, page, pageSize, total, can: { moderate, reply } }`

- **`pageSize`:** 5–100, default 10 (the table’s rows-per-page choice).

- **`filter`:** `all`, `pastor` ("Pastor replies needed"), `reflection`, `prayer`, `question` or `testimony`. The Figma has the first five; testimonies are the Figma's "Uplifting testimony" tag.
- **`q`:** searches titles, posts and author names.
- **`sort`:** `activity` (latest activity), `newest` or `replies`.
- **`pinned`:** shown above the list on the unfiltered first view.
- **`participation`:** the share of enrolled people who posted or replied in the last 30 days.

**`ThreadSummary`:** `{ id, kind, session, title, excerpt, body, author: { name, staff, role }, createdAt, lastActivityAt, lastBy, replies, amens, pinned, locked, hidden, needsPastor, shepherdDone, pastoral }`.
- `pastoral` is the latest pastoral reply, shown under the thread as in the Figma.
- `amens` are the Figma's "Blessings", which learners give from the app.

### `GET /learn/forum/threads/{id}`

The summary plus `{ courseId, courseTitle, posts: [{ id, author, body, createdAt, pastoral, amens, hidden }], can: { moderate, reply, editPrompt } }`. Replies come oldest first. The screen shows the latest six, with "View all N replies".

**Post text** is plain text. A blank line starts a new paragraph. A line starting `> ` is a Scripture passage, which the composer's "Insert passage" adds.

### Pastoral replies and prompts

| Call | Body or effect | Audit |
|---|---|---|
| `POST /learn/forum/threads/{id}/replies` | `{ body }` (2–4,000 characters). Staff replies are always pastoral, and can be posted on a locked thread | `learn.forum.reply` |
| `POST /learn/courses/{id}/forum` | `{ title (5–160), body (10–4,000), session, pin }`. A staff reflection prompt, like the Figma's pinned "Session 5 Reflection Prompt" | `learn.forum.prompt` |
| `PUT /learn/forum/threads/{id}` | `{ title, body }`, staff prompts only ("Edit message"). Members' posts are never edited: `422 NOT_EDITABLE` | `learn.forum.edit` |

**Drafts.** "Save as draft" and the autosave ("Draft saved") keep the reply **on this device** (`localStorage`). A draft doesn't go to the server until it's posted.

### Moderation

Rules we added where the Figma is silent:

1. **"Needs a pastor."** A question or prayer request waits for a pastor until a pastor replies or someone marks it **"shepherd done"**. "Mark shepherd done" is from the Figma and is for when the pastor followed up another way, such as a call. It can be undone.
2. **Pinning.** One pinned conversation per class. Pinning another unpins the old one.
3. **Locking** stops the cohort replying. Pastors still can.
4. **Hiding** needs a reason of 5 characters or more and works on a whole conversation or one reply.
   - The cohort stops seeing it, and the author isn't told.
   - Moderators still see it, marked with who hid it and why, and can **restore** it.
   - Nothing is deleted. A hidden conversation is also unpinned.
5. The Figma's "**Private message**" button isn't built. It needs a messaging module (and the member's consent to be contacted), which isn't in scope yet.

| Call | Body | Audit |
|---|---|---|
| `PUT /learn/forum/threads/{id}/pinned` · `/locked` · `/shepherdDone` | `{ on }` | `learn.forum.pin` / `.unpin`, `.lock` / `.unlock`, `.shepherd` / `.unshepherd` |
| `PUT /learn/forum/threads/{id}/hidden` · `PUT /learn/forum/posts/{id}/hidden` | `{ reason }` to hide; `{ reason: null }` to restore | `learn.forum.hide` / `.restore` |

**Elsewhere:**
- **Dashboard:** "{class}: N questions and prayer requests wait for a pastor", for that class's teachers and the Registrar. It goes to the forum filtered by `pastor`.
- **Session page:** the "Forum activity" card counts the conversations about that session.

**Mock data:** Growth Class has:
- the pinned Session 5 prompt with 18 replies;
- three conversations waiting for a pastor, including the Figma's "stillness" question;
- testimonies with Pastor Doyin's replies;
- one conversation that's already shepherded, and one hidden;
- enough reflections to fill two pages.

New Believers has three conversations.

**Open questions:**
- **Learner posting rules.** Can members post anonymously? Who can see prayer requests: the cohort, or only the pastors?
- **Private messages.** Should "Private message" use email, SMS or in-app messages, and with what consent?
- **Notifications.** Should a pastoral reply notify the person who asked?

---

## 18. Care: Prayer Wall moderation (M9 step 1)

PRD 5.4 (PR-1 to PR-12), OS-1 and OS-2. There's no admin Figma for this; the request card follows the member Prayer Wall (Figma G4, `220:1441`), including its categories, "18 praying" and Pray.

Screens:
- Care › Prayer Wall: `/care`
- Care › Private requests: `/care/private`

The mock is `src/mocks/prayer-api.ts`, with its seed in `src/mocks/seed/prayer.ts` and its tests in `src/mocks/prayer-api.test.ts`.

### Who (TKP, 2026-11-26)

| Key | Who | Lets them |
|---|---|---|
| `prayer.view` | Tech Admin, Tech Team, Church Admin, Prayer Coordinator | The moderation queue |
| `prayer.moderate` | Tech Admin, Church Admin, Prayer Coordinator | Approve, edit, remove, restore, notes, "Who posted?" |
| `prayer.private` | **Prayer Coordinator only** | Private requests to the prayer team |
| `prayer.settings` | Tech Admin, Church Admin | Prayer Wall settings |

- **Private requests are the one thing the Tech Admin doesn't see.** TKP chose to keep them to the prayer team.
- **Demo moderators:** Folasade Ayeni and Tiwa Bakare, after the Figma's "Intercessory Prayer Secretaries".
- **Members** keep `care.view`, which shows the learner side's "coming" page.

### Request states

`pending`, then `published`, `hidden` or `removed`:
- **`pending`:** waiting for a coordinator. Every new request starts here while the setting is **hold for review**, TKP's choice. A request that trips the care check starts here in either mode.
- **`published`:** on the wall.
- **`hidden`:** taken off the wall automatically after enough reports (PR-5), waiting for a coordinator.
- **`removed`:** taken down by a coordinator, or because its retention period ended. It's kept for the purge days, then deleted for good (PR-11). It can be restored until then.

### Staff routes

| Call | Body or effect | Audit |
|---|---|---|
| `GET /care/prayer?filter=review\|published\|removed\|all&q=&category=` | `{ items, counts, week, settings, can }`. The `review` filter covers pending and hidden requests, those flagged by the care check first | |
| `POST /care/prayer/{id}/approve` | `{ rowVer }`. Onto the wall. On a hidden request, its reports are dismissed and a note records how many | `prayer.approve` |
| `PUT /care/prayer/{id}` | `{ text, category, reason, rowVer }`. A light edit (names, contact details). The original wording is kept in the record | `prayer.edit` (before and after) |
| `POST /care/prayer/{id}/remove` | `{ reason, rowVer }`. Soft removal, kept for `purgeDays` | `prayer.remove` |
| `POST /care/prayer/{id}/restore` | `{ rowVer }`. A removed request goes back on the wall | `prayer.restore` |
| `POST /care/prayer/{id}/notes` | `{ text }`. Seen by moderators only | `prayer.note` |
| `GET /care/prayer/{id}/poster` | Who posted (PR-7): `{ kind, name, email, device, posts, removed }`. For abuse handling only; **every look is logged** | `prayer.identity.view` |
| `PUT /care/prayer/settings` | `{ mode: "hold" \| "publish", reportThreshold (1–20), distressWords (1–60), retentionDays (7–730), purgeDays (1–90), rowVer }` | `prayer.settings.update` (changed fields) |

**Private requests (PR-3, OS-2):**

| Call | Body or effect | Audit |
|---|---|---|
| `GET /care/prayer/private?status=` | Open requests by default. Requests flagged by the care check come first | |
| `POST /care/prayer/private/{id}/prayed` | "I've prayed over this", once per team member. A new request becomes "Being prayed for" | `prayer.private.prayed` |
| `PUT /care/prayer/private/{id}/status` | `{ status, rowVer, note }`. Status is `new`, `praying`, `follow_up` or `closed`; `follow_up` needs a note on what's needed | `prayer.private.status` |
| `POST /care/prayer/private/{id}/notes` | `{ text }` | `prayer.private.note` |

The audit log has a "Care" filter.

### Public routes, for the portal and the member app (no sign-in)

| Call | Rules |
|---|---|
| `GET /public/prayer?category=&page=` | Published requests only, newest first, 20 a page, cacheable (PR-1). Returns `{ id, name ("Anonymous" if they chose it), category, text, createdAt, prayed, answered }`. It never says who posted (PR-7) |
| `POST /public/prayer` | `{ text (5–600), category, name, anonymous, private, contact, human, device }`. See the rules below |
| `POST /public/prayer/{id}/prayed` | `{ device }`. One "Pray" per device or person; who prayed is never exposed (PR-6) |
| `POST /public/prayer/{id}/report` | `{ device, reason }`. One report per device. At `reportThreshold` the request becomes `hidden` (PR-5), audited as `prayer.auto_hide` |

**Rules for posting a request:**
- **Human check:** required; `422 HUMAN_CHECK` without it. The real backend uses a CAPTCHA token.
- **Rate limit:** 3 requests an hour per device; more is `429 TOO_MANY` (PR-2).
- **Contact details are refused (PR-10):** phone numbers, emails, links and street addresses return 422 with a message saying what to take out.
- **Care check (PR-9):** if the text matches a care-check word, the answer has `showCareResources: true`, so the app shows the care resources panel. The request is held for a person whatever the mode. Only the matched words are stored, nothing more.
- **Private requests** (`private: true`) go to the prayer team and never appear on the wall.

### Rules we added where the PRD is silent

1. **The care check holds a request even in "publish at once" mode.** Someone who may be in distress should be read by a person before anything else happens.
2. **Approving a hidden request dismisses its reports**, with a note recording how many.
3. **Edits keep the original wording** and need a reason. Members' words are never lost.
4. **Retention runs before every read** in the mock. The real backend runs it as a nightly job:
   - a request on the wall longer than `retentionDays` is removed, with the reason "On the wall for N days";
   - a removed request is deleted for good after `purgeDays`.
5. **Default care-check words:** suicide, kill myself, end my life, no reason to live, hurt myself, self-harm, can't go on, abuse, unsafe at home. Admins change the list in Settings.

### Mock data

- 5 requests waiting for review, including one tripping the care check ("no reason to live").
- 2 requests hidden by reports.
- 16 requests on the wall, some marked answered.
- 1 removed request.
- 6 private requests, one tripping the care check ("unsafe at home").

### TKP's answers (2026-11-26)

- **Care resources panel:** phone numbers. Admins keep the list in Settings (`careResources: [{ label, phone }]`). A public post that trips the care check gets them back as `careResources`. The seeded numbers are placeholders until TKP gives its own: a fictional church line, and 988 (the US Suicide and Crisis Lifeline).
- **Settings:** 3 reports, 180 days on the wall and 30 days before deletion are confirmed.
- **Answered:** moderators can mark a request answered too, for accountability, with `PUT /care/prayer/{id}/answered { answered, rowVer }`. It records **who marked it and when** (`answeredBy`), audited as `prayer.answered` / `prayer.unanswered`. A poster's own mark (PR-8) shows as "The person who posted it".

### Open questions

- The church's own care numbers and who answers them.

---

## 19. Serve: Projects (M9 step 2)

This step **follows the Figma, not the PRD's applications** (TKP, 2026-11-26). The Figma member screens are:
- `241:5344`: PJ1 Projects
- `241:5571`: PJ3 Project Detail
- `241:5692`: PJ4 Position Detail
- `245:7719`: PJ5 Create a Project Post

In the Figma, members post projects, which are "reviewed by the pastoral team within 3 days". People take part by contacting the coordinator directly (Call, WhatsApp or Email). That means PRD P-7 to P-9 aren't built: there are no in-app applications, applicant statuses or applicant board. P-4 (bulk upload) isn't built either, since the Figma has no such screen.

There are no admin Figma screens. The admin page shows the post as the app will show it, beside a review panel.

Screens:
- Serve › Projects: `/serve`
- One project: `/serve/projects/{id}`
- The form: `/serve/projects/new` and `/serve/projects/{id}/edit`

The mock is `src/mocks/project-api.ts`, with its seed in `src/mocks/seed/projects.ts` and its tests in `src/mocks/project-api.test.ts`.

### Who

| Key | Who | Lets them |
|---|---|---|
| `projects.view` | Tech Admin, Tech Team, Lead Pastor, Church Admin, Project Lead | Projects |
| `projects.all` | Tech Admin, Tech Team, Lead Pastor, Church Admin | Every project. Without it, only the projects they lead |
| `projects.review` | Tech Admin, Lead Pastor, Church Admin ("the pastoral team") | Approve, ask for changes, decline, feature, assign the Project Lead; their own projects go live at once |
| `projects.lead` | Project Lead | Their projects: edit, mark positions filled or closed, close and reopen. Their new projects wait for review |

- **Demo Project Lead:** Emmanuel Kalu (the Figma's "Emmanuel K."), who leads the Livestream Upgrade.
- **Members** keep `serve.view`, which shows the learner side's "coming" page.

### Statuses

| `status` | Meaning |
|---|---|
| `submitted` | Waiting for review. Due within **3 days** of `submittedAt` (`reviewDueAt`); past that it's `overdue` |
| `changes` | Sent back with a message |
| `live` | On the app's Projects page |
| `declined` | Not published, with a reason the member sees |
| `closed` | Taken down; can be reopened |

**Positions** are `open`, `filled` (set by hand) or `closed` (by hand, or once its closing date has passed, worked out daily in church time; P-11).
- `closingSoon` means 7 days or less are left, the Figma's "Closing soon (5 days left)".
- `contactTaps` counts taps on Call, WhatsApp and Email. It never records who tapped, and it isn't sent to the app.

### Staff routes

| Call | Body or effect | Audit |
|---|---|---|
| `GET /serve/projects?status=&q=&ministry=` | `{ items, counts (+ overdue), stats: { openPositions, openSpots, contactTaps }, scope, can }`. Posts waiting come first, oldest first | |
| `GET /serve/projects/{id}` | `ProjectDetail`: the post, `positions`, `problems`, `history`, `can`, `options.leads` | |
| `POST /serve/projects` | `ProjectInput`. From the pastoral team it's `live` at once; from a Project Lead it's `submitted` | `projects.create` |
| `PUT /serve/projects/{id}` | `ProjectInput` + `rowVer`. A position keeps its state and its contact count | `projects.edit` (what changed) |
| `POST /serve/projects/{id}/approve` | `{ rowVer }`. `422 NOT_READY` while `problems` isn't empty | `projects.approve` |
| `POST /serve/projects/{id}/changes` | `{ message (10+), rowVer }` | `projects.changes` |
| `POST /serve/projects/{id}/decline` | `{ reason (10+), rowVer }` | `projects.decline` |
| `PUT /serve/projects/{id}/featured` | `{ on, rowVer }`. **One featured at a time** (Figma PJ1 "Featured project"); featuring one unfeatures the other | `projects.feature` / `.unfeature` |
| `POST /serve/projects/{id}/close` · `/reopen` | `{ reason, rowVer }` / `{ rowVer }` | `projects.close` / `.reopen` |
| `PUT /serve/projects/{id}/lead` | `{ leadId, rowVer }`. An active Project Lead, or null | `projects.lead` |
| `PUT /serve/projects/{id}/positions/{positionId}` | `{ state: "open" \| "filled" \| "closed", rowVer }`. A position can't reopen after its closing date has passed | `projects.position` |

**`ProjectInput`:** these are the Figma PJ5 fields.

| Field | Rule |
|---|---|
| `name` | 3–80 characters |
| `description` | 20–1,500 characters |
| `ministry` | Media, Music, Education, Outreach, Children, Hospitality, Prayer, Facilities or Other (the Figma tags) |
| `startDate` | Required |
| `targetFinish` | Optional; after `startDate` |
| `cover` | Upload |
| `positions` | 1–12 of `{ title, responsibilities (one per line), skills[], commitment (free text, as in the Figma), format: "In person (Katy)" \| "Remote" \| "Hybrid", openings (1+), closingDate }` |
| `contact` | `{ coordinators, role, phone, whatsapp, email, howToApply }`. A phone number **or** an email is required |

The audit log has a "Serve" filter.

### Ready to publish (`problems`)

Approve stays off until the post is complete. These are blocking errors, never warnings, per TKP's rule. The checks are:
- a name and a short description;
- a start date, with the target finish after it;
- a named coordinator, and a phone number or email;
- at least one position;
- each open position has a title, responsibilities, at least one opening, a time commitment, and a closing date that hasn't passed.

The reviewer can ask the member to fix the post, or edit it themselves.

### Routes for the member app (P-5: members only)

| Call | Rules |
|---|---|
| `GET /public/projects` | Live projects, the featured one first, with only their open positions. No contact counts |
| `POST /public/projects` | The PJ5 form plus `confirmed: true` ("I'm a TKP member and these details are accurate"). Answers 201 `{ id, reviewBy }`, which is 3 days on. The app shows "Reviewed by the pastoral team within 3 days" |
| `POST /public/projects/positions/{id}/contact` | Counts one tap on Call, WhatsApp or Email |

Guests and External Students get `403 MEMBERS_ONLY`.

### Rules we added where the Figma is silent

1. **The 3-day promise** shows as a deadline on each waiting post, with overdue ones counted on the tiles.
2. **Projects the pastoral team creates go live directly.** A Project Lead's go through review, like a member's.
3. **A Project Lead** sees and manages only the projects they're assigned to. They can't approve, decline or feature.
4. **"Filled"** is set by hand: with no in-app applications, TKP Hub can't count acceptances.
5. **Contact taps** are the only measure of interest, and stay anonymous.

### Mock data

| State | Projects |
|---|---|
| Live (5) | Impact House Classroom Team (featured), Livestream Upgrade Initiative (Figma PJ3/PJ4, with the "Closing soon" Sound and Video Volunteer), 168 Hours of Praise, Redeemer Tutoring, King's Touch Outreach |
| Waiting for review (3) | the Food Drive (complete), Parking Ministry Refresh (overdue, incomplete), Choir Robes |
| Other | 1 with changes requested, 1 declined, 1 closed |

### Open questions

- **The pastoral team.** Is it Lead Pastor, Church Admin and Tech Admin, or a named group?
- **Messages to the member.** Should "Ask for changes" and "Decline" reach the member by email as well as in the app?
- **Cover photos.** Size limits and image moderation. The mock keeps only the file name.


---

## 20. Events and the programme builder: 168 Hours of Praise (M10 step 1)

Built from **PRD §5.9** (EV-1 to EV-4, EV-33, EV-36, EV-37). There are no Figma screens, so the screens are ours, in the TKP Hub look. Where PRD §8.4 leaves a question open, we use its suggested default until TKP decides. The mobile app reuses these shapes, so keep them stable.

Screens:
- `/events`: the list.
- `/events/{id}`: one event.
- `/events/new`: a new event.
- `/events/{id}/setup/{1–6}`: the six-step wizard.

The mock is `src/mocks/event-api.ts`, with its seed in `src/mocks/seed/events.ts` and its tests in `src/mocks/event-api.test.ts`.

### Who (EV-33)

| Key | Who | Lets them |
|---|---|---|
| `events.view` | Tech Admin, Tech Team, Lead Pastor, Church Admin, Department Leader, Event Team | Open Events |
| `events.all` | Tech Admin, Tech Team, Church Admin | Every event. Without it, only the events they lead or are on the team for |
| `event.create` | Tech Admin, Church Admin, Department Leader (own department only) | New events. The creator becomes the Event owner |
| `event.manage` | Tech Admin, Church Admin | Change any event and its team; add owners; turn off publishing approval |
| `event.template` | Tech Admin, Church Admin | Save an event as a template (EV-3) |
| `event.view_summary` | Lead Pastor (`pastor_exec`) | Totals and readiness only. `grants`, `contact` and `history` come back empty; `teamCount` is still given |

**Roles on one event** are grants scoped to that event (`grants[]`), optionally with an end time (A-3). Once a grant ends, the event disappears for that person.

| Role | Can | Notes |
|---|---|---|
| `owner` | Change the setup, the team, the programme and the music | Only `event.manage` or the department's leader can add or remove owners |
| `programme` | Slots, ministers, statuses, imports | From step 2 onwards |
| `music` | Bands, positions, line-ups, backup singers | From step 3 onwards |
| `duty` | The live view during their shift | **An end time is required** |
| `viewer` | See the event | |

A grant can also allow `contacts` (reveal phone numbers and emails, written to the log).

Demo logins (`Welcome1!`):
- Bisi Coker, Department Leader (Music), owner of 168HOP 2026: `bisi.coker@example.com`
- Kunle Ojo, programme coordinator: `kunle.ojo@example.com`
- Sola Adeniran, music coordinator: `sola.adeniran@example.com`
- Funmi Lawal, duty manager until Jan 1: `funmi.lawal@example.com`

### Records

- **`type`**: `standard` (a start and an end) or `programmed` (slots).
- **`visibility`**: `draft`, `internal` or `public`. Publishing comes in a later step; every event here is still a draft or was seeded.
- **Series:** a series has one edition a year. The edition is the start year in the event's time zone. A second edition in the same year gives `422` on `seriesId` or `firstStart`.
- **Time (EV-37):** everything is stored in UTC and shown in the event's `timeZone` (default `America/Chicago`). Days and weekdays come from the local date. Daylight saving is handled. An end at 00:00 is written "midnight", as in the team's workbook.
- **Slots (EV-4, EV-5):** `{ id, startsAt, endsAt, title, type: ministration|choir|family|prayer, status: open|pencilled|invited|confirmed|declined|cancelled|completed, isPublic, version }`. Slots don't overlap; gaps are allowed and counted (`days[].gaps`).
- **`days[]`:** per local day, `{ date, slots, firstStart, lastEnd, byStatus, gaps }`.
- **`readiness[]`:** the checklist that publishing will wait for:
  - basics (name, department, contact, and the venue and/or stream link to match the place);
  - slots (or dates, for a standard event);
  - an owner;
  - the music positions;
  - a linked service;
  - the confirmation timing;
  - setup finished.

### Routes

| Call | Body or effect | Audit |
|---|---|---|
| `GET /events?when=upcoming\|drafts\|past\|all&q=&type=` | `{ items, counts, stats: { upcomingSlots, next }, scope: all\|summary\|mine, can: { create, departments } }` | |
| `GET /events/templates` | `{ items, series, departments }`. The built-in **168 Hours of Praise** template comes first | |
| `POST /events` | Basics + `type` + `templateId`. Creates a `draft`; the creator is the owner | `events.create` |
| `GET /events/{id}` | `EventDetail` | |
| `PUT /events/{id}/basics` | `{ name 3–80, description ≤1500, place, venue, streamUrl (https), department, contact { name, email, phone }, timeZone, seriesId \| newSeries, cover }` + `rowVer` | `events.basics` |
| `PUT /events/{id}/dates` | Standard events: `{ startsAt, endsAt }`. 31 days at most | `events.dates` |
| `POST /events/{id}/slots/generate` | `{ firstStart, slotMinutes 15–480, count 1–1000 \| until, replace }`. `409 SLOTS_EXIST` until `replace: true` (the screen asks first) | `events.slots` |
| `PUT /events/{id}/roles` | `{ positions[], coverRoles[] }`. Positions can be renamed, reordered and hidden, **never removed** (EV-8). Names are unique. 20 positions and 6 cover roles at most | `events.roles` |
| `POST /events/{id}/grants` · `DELETE /events/{id}/grants/{grantId}` | `{ staffId, role, contacts, expiresAt }`. `409 ALREADY_ON_TEAM` if they already hold that role | `events.grant` / `events.revoke` |
| `PUT /events/{id}/audience` | `{ sharing: { audience, approvalRequired, namesAfterConfirmed, showBand, showBackup }, serviceId }`. A service links to **one** event | `events.audience` |
| `POST /events/{id}/service` | Creates a special service on the event's dates, with `shortForm` on (EV-36) | `events.service` |
| `PUT /events/{id}/programme` | `{ rules: { consecutiveLimit 1–24, unconfirmedDays 1–60 }, confirmations: { askDays 1–90, reminderHours ⊂ [168,72,48,24,2], channels ⊂ email\|whatsapp\|text } }` | `events.programme` |
| `POST /events/{id}/finish` | Marks the setup finished. It stays a draft | `events.finish` |
| `POST /events/{id}/template` | `{ name 3–60, unique }`. Saves the slot pattern (types and titles), positions, cover roles and settings. **Never people, notes or statuses** | `events.template` |
| `DELETE /events/{id}` | Only events that were never published (`409 PUBLISHED`) | `events.delete` |

Every change needs the current `rowVer` (`409 STALE`). The audit log has an "Events" filter.

**The service link (EV-36):** when the slots or dates move, the linked special service's `startsOn` and `endsOn` move with them, so the guest form and the QR expiry check (QR-8) stay right. In the mock, the 168 Hours of Praise service now runs Dec 24–31, 2026, matching the PRD.

### Defaults we used (PRD §8.4, until TKP decides)

| # | Question | Default used |
|---|---|---|
| 3 | Who approves publishing | Church Admin. Approval is on for public events, and only Church Admin can turn it off |
| 4 | Band and backup names in public | Off. Ministers only, after they confirm. Youth choirs show a group name only |
| 5 | The 8th band column (G-DRUMS) | The label "G-Drums", which can be renamed per event |
| 7 | December 2026 or 2027 | The module is built for admins, with the 2026 edition in the mock; the 2027 edition can be created now |
| 8 | Channels | Email (automatic) plus prepared WhatsApp and text messages (sent by a person) |

### Still to come (M10)

- **Step 2 (now built, §21):** the programme grid, the slot editor, ministers, the directory and the checks.
- **Step 3 (now built, §22):** bands, line-ups, backup singers and cover shifts (EV-8 to EV-10).
- **Step 4 (now built, §23):** the import wizard, the template, the workbook layout, undo, and copying from the 2025 edition (EV-23 to EV-30).
- **Step 5:** publishing, confirmations, change control and exports (EV-14, EV-15, EV-19, EV-22, EV-31).
- **Step 6:** the duty manager's live view, now and next, and the summary for leadership (EV-17, EV-21).


---

## 21. The programme: grid, slots, people and checks (M10 step 2)

Built from **PRD §5.9**: EV-4 (split and merge), EV-5 to EV-7, EV-11 to EV-13, EV-34 and EV-35. Screens:
- `/events/{id}/programme`: the grid and the timeline.
- `/events/people`: the people directory.

The mock is `src/mocks/programme-api.ts`, with the checks in `src/mocks/programme-checks.ts`, the directory seed in `src/mocks/seed/event-people.ts` and the tests in `src/mocks/programme-api.test.ts`.

### Who

| Can | Who |
|---|---|
| See the programme, with names | Anyone who sees the event **except** totals-only access (the Lead Pastor gets `403`; EV-33 `event.view_summary` means no names) |
| Change slots and people (`can.edit`, `event.schedule.edit`) | The Event owner, the Programme coordinator, the department's leader, Church Admin and Tech Admin |
| See the directory | Tech Admin, Tech Team, Church Admin, Department Leaders, and anyone on an event team except duty managers and viewers |
| Add or change people in the directory | Church Admin, Tech Admin, Department Leaders, Event owners, Programme coordinators |
| Reveal phone numbers and emails (`event.contacts.view`) | Church Admin, Tech Admin, and anyone whose event-team role has **"Can see phone numbers and emails"** ticked |

To try it, use `kunle.ojo@example.com` (can change the programme and see contacts) and `sola.adeniran@example.com` (can only look). The password is `Welcome1!`.

### The programme

`GET /events/{id}/programme` returns `{ event, slots, days, checks, can: { edit, contacts, directory, editDirectory } }`. Each slot looks like this:

```
{ id, startsAt, endsAt, minutes, title, type, status, isPublic, publicNote, internalNote, invitedAt, version,
  participants: [{ id, personId, name, title, role: minister|co_minister|host, label, hasContact, group }],
  display, level: error|flag|info|null }
```

- **`display`** is the line shown in the programme. If the first person has a `label`, that label stands for the slot ("Min. Grace Eze / Min. Ruth Danjuma", the workbook's way of writing a shared hour). Otherwise it is "Title Name" for each person, joined with " / ".
- **Contacts are never in the programme**; only `hasContact` is.

### Changing slots (row-level autosave with a version check, EV-11)

| Call | Body | Audit |
|---|---|---|
| `PATCH /events/{id}/slots/{slotId}` | Any of `{ title ≤80, type, status, isPublic, publicNote ≤300, internalNote ≤500 }` + `version` → `{ slot, checks, days }` | `events.slot.edit`, with old and new values (EV-34) |
| `PUT /events/{id}/slots/{slotId}/people` | `{ participants: [{ personId, role, label }], version }`, in order, 6 at most | `events.slot.people` |
| `POST /events/{id}/slots/bulk` | `{ items: [{ id, version }], patch: { status \| type \| isPublic } }` → `{ programme, changed, skipped[] }` | `events.slot.bulk` |
| `POST /events/{id}/slots/{slotId}/split` | `{ version }`. Splits the slot in two; the second half starts Open with nobody in it. Not for slots under 30 minutes | `events.slot.split` |
| `POST /events/{id}/slots/{slotId}/merge` | `{ version, nextVersion }`. Merges with the slot straight after; its people join. `409 NO_NEXT` if there is no such slot | `events.slot.merge` |

Rules:
- **Each row has its own `version`.** A save with an old version gets `409 STALE`, and the screen reloads the programme so you see the other person's change. Bulk changes skip stale rows and list them.
- **Pencilled, Invited, Confirmed and Declined need someone in the slot** (`422`). Taking everyone out sets the slot back to Open.
- **Setting Invited records `invitedAt`.** The "not confirmed after N days" check counts from then.
- **Undo** reverses the last change, using the same call with the old values. On the screen it's the Undo button, or Ctrl+Z when you're not typing.
- **The same person in overlapping slots, in any event, isn't saved** (`422`, which names the other slot). If one arrives another way (for example an import, later), it shows as an error check and blocks publishing.

### Checks (EV-13)

The checks are worked out on every read:

| `kind` | Level | When |
|---|---|---|
| `clash` | error | The same person is in overlapping slots, in this event or any other. Blocks publishing: readiness item "No one booked in two places at once" |
| `consecutive` | flag | Someone has more than `rules.consecutiveLimit` back-to-back slots (default 3) |
| `no_contact` | flag | Someone in a slot has no phone number or email |
| `unconfirmed` | flag | Invited more than `rules.unconfirmedDays` ago (default 7) and not confirmed |
| `empty` | flag | Nobody is in a non-prayer slot |
| `open_prayer` | info | An Open prayer slot with nobody named |
| `gap` | info | A gap between slots |

Every check comes with its slot ids. The screen shows its level in words and with an icon, never by colour alone (EV-38).

### The directory (EV-7)

| Call | Body | Audit |
|---|---|---|
| `GET /events/people?q=&tag=&inactive=` | `{ items, total, can: { edit, reveal } }`. The search covers name, title and church, **never contact details**. Emails come back masked as `g•••@example.org` and phones as `•••-••28` | |
| `POST /events/people` | `{ name, title, organisation, email, phone, country, notes, tags[], youth, consent: { email, whatsapp, text } }` → `{ person, assumedUs }` | `events.person.create` |
| `PUT /events/people/{pid}` | The same + `rowVer`. A blank email or phone keeps the saved one | `events.person.edit` |
| `POST /events/people/{pid}/reveal` | → `{ email, phone }` in full | `events.contacts.reveal` (written to the log every time) |

- **Phone numbers are stored in international format.** A ten-digit number is taken as American, and the screen says so; a number starting with `+` keeps its country code. They are shown in national format.
- **Duplicates** are found by email or phone, never by name alone (A-1): `409 DUPLICATE` names the existing entry. The review-and-merge screen (EV-40) comes later.
- **Consent** is recorded per channel, with the date and who recorded it (F-4).
- **Tags:** minister, musician, singer, choir director, duty manager, group.
- **`youth: true`** marks a youth choir; the public programme shows its group name only (EV-35).
- **On a real backend, contact fields are field-level encrypted.**

### Mock data

- **The directory:** 34 fictional people: 21 ministers, 6 groups (including the TKP Youth Choir), 3 musicians, 2 choir directors and 2 duty managers, plus 2 duplicate entries from the 2025 workbook (§23).
- **168 Hours of Praise 2026:**
  - most hours have a minister, and every ninth has a co-minister;
  - the noon hours have a family and the 9 pm hours a choir;
  - about one hour in five is still open.
- **Seeded so the checks have something to show:**
  - Minister Tola Ade has 4 night hours in a row;
  - Seun Afolabi has no contact details;
  - some ministers were invited on Nov 10 and haven't confirmed;
  - Christmas night at 7 pm is shared, with a joined label.
- **168 Hours of Praise 2025** is complete, with every hour Completed.

### Still to come (M10)

- **Step 3 (now built, §22):** bands, line-ups, backup singers and cover shifts (EV-8 to EV-10).
- **Step 4 (now built, §23):** import, the template, the workbook layout, undo, copying from 2025, and directory duplicates (EV-23 to EV-30, EV-40).
- **Step 5 (now built, §24):** publishing, confirmations, change control and exports.
- **Step 6 (now built, §25):** the live view.


---

## 22. Bands, line-ups, backup singers and cover shifts (M10 step 3)

Built from **PRD §5.9**: EV-8 (bands, positions and line-ups), EV-9 (backup team) and EV-10 (cover shifts). Screens:
- `/events/{id}/music`: Band Formation. The line-up board by day, the bands, and typed names to link.
- `/events/{id}/cover`: Cover Shifts. One section per cover role, with an hour-by-hour coverage grid, the gaps and the shifts.
- The programme's slot panel shows the band, line-up, backup and cover for the slot, read-only, with links to these two pages.

The mock is `src/mocks/music-api.ts`; the shared pieces (names, a slot's music and cover, cover gaps) are in `src/mocks/music-core.ts`; the tests are in `src/mocks/music-api.test.ts`.

### Who

| Can | Who |
|---|---|
| See both pages | Anyone who sees the programme (the Lead Pastor's totals-only access gets `403`) |
| Change bands, line-ups and backup (`event.music.edit`, `can.edit` on the board) | The Event owner, the Music coordinator, the department's leader, Church Admin and Tech Admin |
| Change cover shifts (`event.schedule.edit`) | The Event owner, the Programme coordinator, the department's leader, Church Admin and Tech Admin |
| Link a typed name to the directory | Anyone who can change either the music or the schedule |
| Reveal a shift's phone number | `event.contacts.view` (as for the directory). Logged as `events.contacts.reveal` |

`GET /events/{id}/programme` now also returns `can.music`.

### Names: a directory person or typed text (EV-8)

Every name on a line-up, a backup team or a cover shift is `{ personId, freeText }`: a directory person, **or** a name typed the way the workbook has it, with no account. Typed names show in italics on the board and are listed under "Names to link".

### Bands and the board

| Call | Body | Audit |
|---|---|---|
| `GET /events/{id}/music` | → `{ event: { showBand, showBackup, … }, positions, bands, slots, days, unlinked, can: { edit, directory, editDirectory } }` | |
| `POST /events/{id}/bands` | `{ name 2–40, code 1–4 letters or numbers, colour, icon, label ≤60 }`. Names and codes are unique in the event. 12 bands at most | `events.band.create` |
| `PUT /events/{id}/bands/{bandId}` | The same + `version` | `events.band.edit` |
| `DELETE /events/{id}/bands/{bandId}` | `{ version }`. `409 IN_USE` while any slot uses the band (the screen disables Delete and says why) | `events.band.delete` |
| `PUT /events/{id}/slots/{slotId}/music` | `{ bandId, lineup: [{ positionId, state, personId, freeText }], backup: [{ personId, freeText }], version }` → `{ slot, bands, unlinked }` | `events.slot.music` |
| `POST /events/{id}/music/copy` | `{ fromSlotId, items: [{ id, version }], backup }`. Copies the band and line-up (and the backup if asked) | `events.music.copy` |
| `POST /events/{id}/music/band` | `{ items: [{ id, version }], bandId \| null }`. Sets the band only; line-ups stay | `events.music.band` |
| `POST /events/{id}/music/link` | `{ freeText, personId }` → `{ linked, unlinked }` | `events.music.link` |

- **Colours:** maroon, gold, blue, green, orange, navy, red, grey. **Icons:** note, microphone, piano, guitar, drum, star. A band's colour always shows with its code and name (EV-38).
- **Each position on a slot is `assigned` (a name), `open` (FREE in the workbook) or `not_needed` (NA).** A position with no record is Open.
- **Hidden positions** don't show on the board; the board doesn't send them, so their names are kept.
- **Version check:** the line-up shares the slot's `version` with the programme grid, so a change on either page makes the other reload (`409 STALE`). Copy and bulk band skip stale slots and list them.
- **One person, one seat per slot:** the same directory person, or the same typed name, can't be in two positions or on both the line-up and the backup of one slot (`422`, naming the first place). Inactive directory people can't be added.
- **Backup:** 12 singers at most, in order.
- **Linking** replaces the typed name with the directory person in every line-up, backup team and cover shift of the event. Names are compared without case or extra spaces. Where that person is already in the same slot, the typed name stays there.
- **Copy** on the screen copies to the next 1 to N slots of the same day ("the rest of the day"). If it would replace existing line-ups, it asks first.

### Cover shifts (EV-10)

| Call | Body | Audit |
|---|---|---|
| `GET /events/{id}/cover` | → `{ event, roles, shifts, slots, days, gaps: [{ roleId, startsAt, endsAt, slotIds }], can: { edit, contacts, directory, editDirectory } }` | |
| `POST /events/{id}/cover-shifts` | `{ roleId, personId \| freeText, phone, startsAt, endsAt }` → `{ cover, assumedUs }` | `events.cover.create` |
| `PATCH /events/{id}/cover-shifts/{shiftId}` | The same + `version` + `keepPhone` | `events.cover.edit` |
| `DELETE /events/{id}/cover-shifts/{shiftId}` | `{ version }`. The screen asks first | `events.cover.delete` |
| `POST /events/{id}/cover-shifts/{shiftId}/reveal` | → `{ phone }` in full | `events.contacts.reveal` |

- **A shift spans whole slots:** it starts when a slot starts and ends when one ends (`422` otherwise).
- **Shifts in one role can't overlap** (`422`, which names the other shift).
- **Gaps** are the runs of slots no shift covers in a role. Each is a flag on the Cover Shifts page and a `cover_gap` flag in the programme checks (EV-13).
- **Phones:** a shift for a directory person uses their directory number unless one is typed for the shift. Phones come back masked (`•••-••90`); a ten-digit number is taken as American. On edit, a blank phone with the same person keeps the saved one (`keepPhone`).
- **Editing a shift updates every slot in its range:** slots read their cover from the shifts, so nothing is copied onto slots.
- **"Extend to the end of the day"** (the PRD's "apply to the rest of the day") runs a shift to the last slot of its day, or up to the next shift in the role.
- **Replacing the slots** in setup step 2 removes the cover shifts, and the confirmation says so.

### Mock data

- **168 Hours of Praise 2026:**
  - **Four bands:** Glory Band (GB, mornings and evenings), Zion Band (ZB, nights), Judah Band (JB, afternoons) and Youth Band (YB, some 9 pm hours).
  - **Line-ups:** a mix of directory musicians and typed names. Some positions are Open (Zion's Piano 2, Judah's Guitar, every fourth Glory hour's Piano 2), and some are Not needed.
  - **Not covered yet:** open prayer has no band, and Dec 30, 7 to 10 am, has no band yet.
  - **Choir directors:** Toyin Ige and Chuka Eze take turns by day; nobody covers Dec 29.
  - **Duty managers:** 12-hour shifts, 7 to 7, between Wale Ajayi, Kemi Olatunji and a typed name with a shift phone. Nobody covers Dec 30, 7 pm to Dec 31, 7 am.
- **168 Hours of Praise 2025** is complete, with no gaps.
- **Every name is fictional.**

### Still to come (M10)

- **Step 4:**
  - import, including the workbook's band formation sheet and the comma-joined band column;
  - the template, with bands and the cover pattern;
  - copying from 2025;
  - directory duplicates (EV-23 to EV-30, EV-40).
- **Step 5:**
  - publishing, which uses `showBand` and `showBackup`;
  - confirmations and change control;
  - exports, including the band sheet and the cover and duty sheet as PDF and Excel. The tables' Print and CSV work now.
- **Step 6:** the live view, with the line-up, backup and cover now and next, and Find cover.


---

## 23. Imports, the template, copying an edition and directory duplicates (M10 step 4)

Built from **PRD §5.9**: EV-23 to EV-30 and EV-40, with the import rules table for the 168HOP workbook.

**Screens:**
- `/events/{id}/import`: upload, the template, a sample file and the import history. Reached from the **Import** button on the programme and the event page.
- `/events/{id}/import/{importId}`: the wizard.
- Setup step 2: **Copy from an edition**.
- `/events/people/duplicates`: from **Duplicates** on the People Directory.

**Code:**
- The mock is `src/mocks/programme-import.ts`.
- The parser rules are in `src/mocks/hop-parse.ts`, one test each in `src/mocks/hop-parse.test.ts`.
- The duplicates are in `src/mocks/people-dupes.ts`.
- The copy is `copyEdition` in `src/mocks/event-api.ts`.
- The template and the sample workbook are built in `src/features/events/import-samples.ts`, with `src/lib/xlsx-write.ts`.
- The end-to-end tests are in `src/mocks/programme-import.test.ts`.

### Who

| Can | Who |
|---|---|
| Import, fix, commit and undo | `event.schedule.edit`: the Event owner, Programme coordinator, the department's leader, Church Admin, Tech Admin |
| See imports and their previews | Anyone who sees the programme. Contacts in the preview are masked without `event.contacts.view` |
| Copy from an edition | Whoever manages the event (owner, the department's leader, Church Admin, Tech Admin) |
| Review and merge duplicates | Directory editors. Anyone who sees the directory can look (contacts masked) |

### The import (EV-23 to EV-29)

| Call | Body | Audit |
|---|---|---|
| `GET /events/{id}/imports` | → `{ event, items, can: { import } }` | |
| `POST /events/{id}/imports` | multipart `file`. `.xlsx` or `.csv` only (`422 MACROS` for `.xlsm`, `FILE_TYPE`, `FILE_TOO_LARGE` over 10 MB, `TOO_MANY_ROWS` over 5,000, `UNREADABLE`) → the draft `ProgrammeImport` | `events.import.upload` |
| `GET /programme-imports/{importId}` | → `ProgrammeImport`: sheets, layout and confidence, columns, settings, rows with outcomes and checks, removed slots, cover shifts, directory rows, notes, counts | |
| `PATCH /programme-imports/{importId}` | `{ sheets: { name: role }, columns: [{ index, field }], settings, fixes: { rowId: { date, time, minister } \| null } }` | |
| `DELETE /programme-imports/{importId}` | Discards a draft | `events.import.discard` |
| `POST /programme-imports/{importId}/commit` | `{ mode: add\|update\|replace, confirmName, idempotencyKey }` | `events.import.commit` |
| `POST /programme-imports/{importId}/undo` | `{ force }`. `409 CHANGED_SINCE` with `fields.changed` listing what was edited since | `events.import.undo` |

**The wizard:**
1. **Sheets.** Each sheet's meaning is suggested from its name and header row, with a confidence:
   - Schedule, Band formation, Cover shifts, Directory, Honorarium, Lookups, Read me, Skip.
   - A sheet we're unsure of, like **Comprehensive List**, starts as Skip until someone confirms it (PRD 8.4).
2. **Columns and settings.**
   - **Columns:** each Schedule column gets a field and a confidence. **Remember these columns** saves the mapping for the event's department, keyed by the header row (EV-29). Unrecognised columns go into the internal note, or are ignored.
   - **Status for a named slot:** Pencilled by default, or Confirmed.
   - **What a trailing `*` means:** Highlight by default, Pencilled, or a note. PRD 8.4: the team should confirm this.
   - **The Open and Not needed words:** `FREE` and `NA, N/A` by default.
   - **Moving the file's year:** "Move the file's 2025 dates to 2026", which keeps the calendar dates.
3. **Preview and fix.**
   - **Outcomes:** each row is **Added**, **Changed** (with what changes), **Unchanged**, **Skipped** (add mode) or **Error**, with its checks.
   - **Fix in place:** a row's date, time or minister can be fixed. The fix is kept with the import; the file isn't changed.
   - **Error file:** a CSV of the rows left out.
   - Cover shifts and Directory rows are shown in their own tables.
4. **Confirm.**
   - Choose the mode and see what will happen.
   - **Replace the whole schedule** needs the event's name typed, lists the slots to be removed and asks again.

**Commit rules (EV-27):**
- **Matching:** a slot's key is the event plus its start time in UTC. Importing the same file again updates by key; two rows with the same key are an error.
- **Modes:**
  - **Add new only** leaves existing slots alone.
  - **Update matching** changes matching slots and adds new times.
  - **Replace** removes slots not in the file.
- **Bad rows:** a new time that overlaps an existing slot is an error. Rows with errors are left out and the rest go in.
- **People:**
  - Ministers are matched to the directory by email or phone (never by name); otherwise they're added as new directory entries, once per file.
  - Musicians and backup singers stay typed names, to link later (§22).
- **Bands and positions:**
  - Bands named in the file are matched by name or code, or created.
  - Positions not in the event are added.
- **Cover shifts:** a shift from the file replaces any shift it overlaps in the same role (in add mode, the existing one stays).
- **Never publishes or notifies:** an import never changes the event's visibility and never messages anyone.
- **Idempotent:** the same `idempotencyKey` returns the same result.

**Undo (EV-28):**
- Each commit keeps a snapshot of every slot it touched or removed, plus the positions, bands, cover roles and shifts.
- Undo for 30 days:
  - added slots are removed;
  - touched and removed slots are restored;
  - people the import added are removed unless something else uses them now.
- If a touched slot or the shifts were edited since, undo answers `409 CHANGED_SINCE` with the list. The screen shows it and asks before forcing.

**File handling (EV-26):**
- No formula is ever run: cached values only.
- Hidden rows are read like the rest. Flagging them needs the backend's parser; the browser library doesn't report them.
- External links and virus scanning belong to the backend. The mock shows "scanned, no threats".
- The file is kept privately for 30 days (`fileDeleteAt`).

### Workbook rules (EV-25, PRD import table)

All in `hop-parse.ts`, one test each:

| In the file | How it's read |
|---|---|
| Title and blank rows | Ignored. A year in a title row (`168 HOURS OF PRAISE 2025 SCHEDULE`) is a hint |
| Month banner (`DEC`) | Ignored |
| Day header (`WEDNESDAY 24TH DECEMBER`) | Sets the date for the rows below. A weekday that doesn't match the date is an error showing both. No year: the title's, then the event's. Another year: moved if the setting says so. With no day headers, dates follow row order from the event's first day |
| Time | `7pm-8pm`, `7pm - 8pm`, `7 PM to 8 PM`, `11pm-12midnight`, `12am-1am`, `12noon - 1pm`, `19:00-20:00`, `7-8pm`. An end not after the start is the next day. `12am` and `12pm` are flagged to check; a length other than the slot length is a warning |
| Minister | Split on `/`, `&`, "and" and a comma before a name. The original text is the display label. Titles, including misspellings (`Pst`, `Minster`, `Revd`), go to the title. `(text)` is the slot title. `Family hour - …` and `Choir - …` set the type and match the group. A trailing `*` is the marker. `FREE` is Open. `Open prayer` is an Open prayer slot. **TBC/TBA:** Pencilled needs someone named, so the slot stays Open with "TBC in the file." in its note |
| Email | Lower-cased; several allowed, the first is primary. A bad one is a warning |
| Phone | Ten digits are US, with a note. A country code (`+234…`, `234…`) is kept. An unreadable number is a warning |
| BAND / CONTACT | Used only without a band formation sheet: band, then positions in order. Low confidence (a note) |
| Band formation sheet | The header row gives the positions; repeated headers are numbered (Piano 1, Piano 2). Rows join the schedule by row order when the counts match, otherwise by the minister's name (titles and punctuation removed, a likeness score) in the order names appear. A match under 85% is a warning; under 60% is left out with a note |
| Position cells | Blank or `FREE` is Open; `NA`/`N/A` is Not needed (the words can be changed). `A OR B` keeps both, with a warning. A single letter is a warning |
| Backup team | Split on commas, initials kept. A choir's name is the group |
| Choir director, duty managers | Filled down over blanks and ditto marks (`"`, `do`) until the next value or the day's end. A time beside the name (`(7pm - 12midnight)`, `6am-12noon`) is the shift window. A phone in the cell is split off. Shifts must line up with slots and not overlap |
| Honorarium | Always skipped, with a note: it needs `event.honorarium.edit`, which no role has by default |

### The template (EV-24)

**Download the template (.xlsx)** builds it for the event in the browser:
- **Read me:** formats and rules.
- **Schedule:** Date, Start, End, Title, Type, Status, Minister, Email, Phone, Public, Backup team, Notes.
- **Band formation:** Date, Start, Band, then this event's positions.
- **Cover shifts:** Role, Name, Phone, Start date and time, End date and time.
- **Directory:** Title, Name, Church, Email, Phone, Tags.
- **Lookups.**

It has drop-downs for Type, Status, Public, Band and Role, a frozen header and made-up example rows. Rows join by Date and Start, so no guessing is needed.

**Download a sample in the workbook layout** gives a made-up file in the shape of the team's 2025 workbook, to try the importer. `fflate`, which builds the file, moved from `devDependencies` to `dependencies`.

### Copy from an edition (EV-30)

| Call | Body | Audit |
|---|---|---|
| `GET /events/{id}/editions` | → `{ items: [{ id, name, startsAt, endsAt, slots, people, bands, shifts }] }`, the same series first | |
| `POST /events/{id}/copy` | `{ sourceId, firstStart, people, replace, rowVer }` → `EventDetail`. `409 SLOTS_EXIST` until `replace`; `409 PUBLISHED` for a published event | `events.copy` |

- **What's copied:**
  - the slots (times, types, titles, public), every one moved by the same offset;
  - the music positions, bands and cover roles.
- **Where it starts:** the screen offers the same date, the same weekday (e.g. Wed, Dec 23) or any time.
- **People** (optional) come as **Pencilled**, with line-ups, backup and cover shifts.
- **Without people:**
  - every slot is Open;
  - a seat someone had is Open again (Not needed stays);
  - no cover shifts are copied.
- **Never copied:** statuses (confirmations), notes, honorarium and history.
- **Linked service:** its dates move with the slots.

### Directory duplicates (EV-40)

| Call | Body | Audit |
|---|---|---|
| `GET /events/people/duplicates` | → `{ groups, merged, dismissed, can: { merge } }` | |
| `POST /events/people/merge` | `{ keepId, ids, fields: { field: sourceId }, rowVers }` | `events.people.merge` |
| `POST /events/people/merges/{mergeId}/undo` | `{ force }`. `409 CHANGED_SINCE` if moved slots were edited since | `events.people.unmerge` |
| `POST /events/people/not-duplicates` · `DELETE …/{key}` | `{ ids: [a, b] }` | `events.people.not_duplicate` |

- **Groups** are entries that share an email or a phone, **never a name alone** (A-1). A group whose names differ is marked "check first".
- **Merging:**
  - The kept entry takes the chosen title, name, church, email and phone.
  - Tags and consent are combined.
  - Every participant, line-up seat, backup singer and cover shift moves to the kept entry. A person in the same slot twice becomes one.
  - The others become inactive, with `mergedInto` set.
- **Undo** restores the entries and every moved use.
- **Mock data:** two entries from the 2025 workbook duplicate existing people:
  - Pst Michael Thompson shares a phone, and his 2025 hours use the duplicate;
  - Sis Bukola Adewumi shares an email.
- **Directory size:** the directory now has 36 entries.

### Still to come (M10)

- **Step 5 (now built, §24):** publishing, confirmations, change control and exports. The Excel export is in the template's shape, so a file round-trips.
- **Step 6 (now built, §25):** the live view.


---

## 24. Publishing, confirmations, change control and exports (M10 step 5)

Built from **PRD §5.9**: EV-14 (confirmations), EV-15 (publishing), EV-16 (the public programme), EV-19 (calendar files), EV-22 (change control) and EV-31 (exports).

**Screens:**
- The event page's **Publishing** panel.
- `/events/{id}/public`: the public preview.
- `/events/{id}/confirmations`.
- `/events/{id}/exports`.
- `/confirm/{token}`: the page behind a confirmation link, **no sign-in**.
- The change dialog on the programme.

**Code:**
- `src/mocks/publish-api.ts`: publishing, the public projection, the outbox and change control.
- `src/mocks/confirm-api.ts`: confirmations.
- `src/mocks/export-api.ts`: exports, `.ics` files and feeds.
- `src/mocks/seed/confirmations.ts`: the seeded requests.
- `src/mocks/publish.test.ts`: the tests.

**New permission keys:** `event.publish` and `event.contacts.export`. Church Admin and Tech Admin have both; no other role does by default.

### Who

| Can | Who |
|---|---|
| Publish, schedule, unpublish (`can.publish`, `can.unpublish`) | Church Admin and Tech Admin (`event.publish`) always. The Event owner and the department's leader only when approval isn't needed (internal, or public with approval turned off, which only Church Admin can do) |
| Ask to publish (`can.requestPublish`) | The Event owner and the department's leader when approval is on |
| Approve or decline (`can.approve`) | `event.publish` |
| Ask for confirmations, record replies, send reminders | `event.schedule.edit` (owner, programme coordinator, the department's leader, admins) |
| Export | Anyone who sees the programme. The Lead Pastor (totals only) can take the public programme and the whole-event calendar file only |
| Export contacts | `event.contacts.export`, with a confirmation. Logged |
| A private calendar feed | Anyone on the event team, for themselves |

### Publishing (EV-15)

| Call | Body | Audit |
|---|---|---|
| `POST /events/{id}/publish` | `{ publishAt: null \| ISO, rowVer }`. `409 NOT_READY` (with `fields.readiness`) until every readiness item is done. Without direct rights it becomes a request: `approval.state = pending`, and Church Admin gets an in-app message | `events.publish`, `events.publish.schedule`, `events.publish.request` |
| `POST /events/{id}/approval` | `{ approve, note, rowVer }`. Declining needs a note. Approving publishes now, or at the time the request asked for | `events.publish.approve` / `.decline` |
| `DELETE /events/{id}/schedule` | `{ rowVer }`. Cancels a scheduled publish, or withdraws a request | `events.publish.cancel` |
| `POST /events/{id}/unpublish` | `{ reason, rowVer }`. Back to a draft; it stays "ever published" (so it can't be deleted) | `events.unpublish` |
| `GET /events/{id}/public-preview` | The public programme, for the team, before or after publishing | |

- **Where it publishes:** the target comes from setup step 4 (internal or public).
- **Scheduling:** a scheduled time is chosen in the church time zone and stored in UTC. The real backend runs a job; the mock publishes on the next read after the time.
- **`EventDetail` additions:**
  - `publish: { target, publishAt, publishedAt, publishedBy, approval, slug }`;
  - `can.publish`, `can.requestPublish`, `can.approve`, `can.unpublish` and `can.programme`.

### The public programme (EV-16) · for the website and the mobile app

| Call | Notes |
|---|---|
| `GET /public/events/{slug}/programme?q=&day=` | No sign-in. Only a **Public** event (`404` otherwise). `Cache-Control: max-age` is 30 seconds while live, 300 otherwise. → `{ event: { slug, name, description, place, venue, streamUrl, timeZone, startsAt, endsAt, live }, days: [{ date, slots }], maxAge }` |
| `GET /public/events/{slug}/calendar.ics?scope=event\|day\|slot&day=&slotId=` | No sign-in |

- **Each slot is an allow-list:** `{ id, startsAt, endsAt, title, type, who, note, band, backup, open }`.
  - `who` shows only when the slot is public and, with "names after confirmed" on (the default), only once it's Confirmed or Completed. Declined slots show no name.
  - Youth choirs show the group's name only.
  - `band` and `backup` are `null` unless the sharing settings turn them on.
- **Never returned:** contacts, internal notes or honorarium.
- **Hidden slots:** cancelled slots and slots not marked public are left out.
- **Times:** in UTC; clients show the event's time zone and may switch to the viewer's own (EV-37).
- **The slug** is made from the name: `168-hours-of-praise-2026`.

### Confirmations (EV-14)

| Call | Body | Audit |
|---|---|---|
| `GET /events/{id}/confirmations` | → `{ event, rows, counts, outbox, can: { ask, contacts } }`. One row per person per slot, with their consent channels, the latest request and the next reminder | |
| `POST /events/{id}/confirmations` | `{ keys: ["slotId\|personId"] }` or `{ due: true }`, plus `origin` → `{ asked, prepared, skipped, confirmations }` | `events.confirm.ask` |
| `POST /events/{id}/confirmations/reminders` | Sends the reminders that are due | `events.confirm.remind` |
| `POST /events/{id}/confirmations/record` | `{ key, answer: confirm\|decline, via: phone\|whatsapp\|text\|email\|in_person, reason }` | `events.confirm.record` |
| `GET /public/confirm/{token}` | No sign-in → `{ event, slot, timeZone, startsAt, endsAt, name, role, status, repliedAt, open }` | |
| `POST /public/confirm/{token}` | No sign-in. `{ answer, reason }`. **Single use:** `409 USED`, `410 EXPIRED` (the slot has started), `410 WITHDRAWN` (no longer in the slot) | `events.confirm.yes` / `.no` |

**Sending:**
- **Email** goes out with the single-use link `/confirm/{token}`. The token is stored hashed on a real backend.
- **WhatsApp and text** become **prepared messages**, with a `wa.me` or `sms:` link to open on a phone, or text to copy on a computer. A person sends them. The links and phone numbers show only with contact access.
- **Consent:** only channels the person agreed to (F-4, C-15) **and** the event uses. Someone with none is skipped, with the reason recorded.
- **Asking** sets an Open or Pencilled slot to **Invited**.
- **Timing:** by default, ask 21 days before; remind 7 days, 48 hours and 2 hours before. The real backend sends on a schedule. The screen's "Ask everyone due" and "Send reminders due" send what's due now.

**Replies:**
- A slot is **Confirmed** when everyone in it has confirmed.
- One "can't make it" sets it to **Declined** at once and alerts the owner and programme coordinators (in-app), with the reason.
- Every reply keeps its time and how it came (the link, a call, WhatsApp…).

**The outbox:** `db.eventOutbox` stands in for the notification engine. Every request, reminder, alert, change notice and publish message is listed, with a status:
- Sent;
- Ready to send (prepared);
- Not sent, and why.

**Seed:** 168 Hours of Praise 2026's Invited slots have waiting requests; its Confirmed slots were confirmed by link.

### Change control (EV-22)

On a published event, a change people would notice needs a `change: { reason, notify: ["people" | "team"], quiet }` object:
- **Which changes:** title, type, status, public, public note, or who's in the slot.
- **Which calls:** `PATCH …/slots/{slotId}`, `PUT …/slots/{slotId}/people` and `POST …/slots/bulk`.

Rules:
- **Without it:** `428 CHANGE_CONTROL`. The screen then asks who to tell.
- **Within 24 hours:** a slot that starts within 24 hours, or has passed, needs a reason (`422 REASON_NEEDED`).
- **Who's told:**
  - **"people":** each person in the slot, by the channel they agreed to. Email is sent; WhatsApp and text are prepared.
  - **"team":** the owner and programme coordinators, in TKP Hub.
  - **A quiet edit** (a typo) tells nobody.
- **History:** every change goes in the event's history, with its reason.
- **Not covered:** internal notes, line-ups and cover shifts. Band and backup names aren't public by default.

### Exports and calendar files (EV-19, EV-31)

| Call | Body | Audit |
|---|---|---|
| `GET /events/{id}/exports` | → `{ event, people, feeds, log, can: { contacts, feeds } }` | |
| `POST /events/{id}/exports` | `{ kind, contacts, confirmed, personId, day, format }` → `{ fileName, title, subtitle, tables: [{ title, columns, rows }], contacts }`. Contacts need `event.contacts.export` (`403`) and `confirmed: true` (`428 CONFIRM_CONTACTS`) | `events.export` |
| `GET /events/{id}/calendar?scope=event\|day\|slot\|person&day=&slotId=&personId=` | → `{ fileName, text }` (an `.ics`). Names only, never contacts | `events.export` |
| `POST /events/{id}/feeds` · `DELETE /events/{id}/feeds/{feedId}` | A private feed for the signed-in team member, and revoking it | `events.feed.create` / `.revoke` |
| `GET /public/feeds/{token}.ics` | No sign-in; the token is the key. `404` once revoked; `410` once the person's access to the event ends | |

**Kinds:**
- **`run`:** every slot with its people, status, band, cover and internal note, plus contacts if included.
- **`public`:** exactly the public programme.
- **`band`:** band sheet with positions (FREE / NA) and backup.
- **`cover`:** a table per cover role, with phones if contacts are included.
- **`person`:** one person's slots, seats and shifts.
- **`workbook`:** the import template's Schedule, Band formation and Cover shifts sheets.

**Rules:**
- **The workbook round-trips.** Importing an exported workbook changes nothing (tested).
- **Files are written in the browser:** PDF with jsPDF (`src/lib/pdf-table.ts`), Excel with `src/lib/xlsx-write.ts` (always text cells), CSV with `toCsv` (cells starting `= + - @` get a leading `'`). So no formula ever runs.
- **Contacts:** the subtitle of a file with contacts says so.
- **Honorarium** is never exported.
- **Logging:** every export and calendar file is in the audit log and on the Exports page.

### Fixed along the way

The seeded events shared one array for their bands, cover shifts, feeds and settings, so adding to one changed them all. Each now gets its own.

### Still to come (M10)

- **Step 6 (now built, §25):** the live view and the leadership summary (EV-17, EV-21), with now and next, statuses, Find cover, and the duty manager's call, text and WhatsApp buttons.


---

## 25. The live view, now and next, and the leadership summary (M10 step 6)

Built from **PRD §5.9**:
- **EV-17:** now and next, and live statuses;
- **EV-21:** the live view for duty managers;
- **PRD 7.2:** "Leadership views: totals and trends only; no names or phone numbers".
- **PRD 8.4 answer 6 (default):** a duty manager sees only the contacts for their shift and the next slot.

**Screens:**
- `/events/{id}/live`: the live view.
- `/events/{id}/summary`: the leadership summary.
- The **Live now** strip on the event page and the events list, shown only while an event is live.

**Code:** the mock is `src/mocks/live-api.ts`; the tests are in `src/mocks/live-api.test.ts`.

### Who

| Can | Who |
|---|---|
| The live view, statuses, notes, handover, Find cover (`event.ops`, `can.live`) | Duty managers (the `duty` grant expires after the event plus a buffer, A-3: their access stops by itself), the Programme coordinator, the Event owner, the department's leader, Church Admin, Tech Admin |
| Call, Text, WhatsApp a person | Anyone with contact access, for anyone. A duty manager without it: only the people on now, the next slot and on cover now (`403` otherwise). Every lookup is logged as `events.contacts.reveal` |
| The summary | Anyone who sees the event, including the Lead Pastor (totals only) |
| The staff Live now strip | Anyone who sees the event; totals-only viewers get no names |

### Now and next (EV-17)

| Call | Notes |
|---|---|
| `GET /public/events/{slug}/now` | No sign-in; a **Public** event only. → `{ live, phase: before\|live\|after, now: { startsAt, endsAt, title, who, state, lateMinutes }, next: { startsAt, endsAt, title, who }, position: { index, total }, maxAge }`. `Cache-Control: max-age=30` while live. `who` follows the public allow-list (§24). **"Minister absent" is never shown publicly** |
| `GET /events/{id}/now` | The same for staff (the strip); `who` is null for totals-only viewers |

- "Now" is worked out on the server, in UTC. Clients refresh every 30 to 60 seconds; the live view every 30.
- **Mock only:** every live, now and summary call takes `at` (ISO), so the team can practise before December. The screen calls it "Practise at another time". The real backend uses its own clock and ignores `at`.

### The live view (EV-21)

| Call | Body | Audit |
|---|---|---|
| `GET /events/{id}/live?at=` | → `{ event, serverNow, phase, now, next, later (4), handover, access: { role, until }, can: { ops, contactsAll } }`. Each slot: people (role, has a phone, consent), band and line-up, backup, who's on cover, its live state and notes, `version` | |
| `POST /events/{id}/live/{slotId}/status` | `{ state: started\|late\|finished\|absent, lateMinutes (late: 1–120), version, at }`. Only for the slot on now or next (`409 NOT_LIVE`); `409 STALE` on an old version | `events.live.status` |
| `POST /events/{id}/live/{slotId}/notes` | `{ text ≤300 }` | `events.live.note` |
| `POST /events/{id}/live/handover` | `{ text ≤1000 }`. The event team gets it in TKP Hub | `events.live.handover` |
| `POST /events/{id}/live/contact` | `{ personId, at }` → `{ name, phone, tel, sms, whatsapp, email, channels }` | `events.contacts.reveal` |
| `GET /events/{id}/live/cover?slotId=` | Find cover → `{ slot, people, openLater }` | |
| `POST /events/{id}/live/{slotId}/cover` | `{ personId, version, at }`. Puts them in the slot as Confirmed; clears "absent"; the team is told | `events.live.cover` |

**Statuses:**
- **Running late** says by how much (5, 10, 15 or 30 minutes on screen).
- **Finished** makes the slot Completed.
- **Minister absent** and **Running late** alert the event team in TKP Hub straight away.
- Every status is in the event's history.

**Find cover:**
- It lists directory ministers, singers and groups who **aren't on anywhere at that time** (the clash check from §21).
- People already on the programme that day come first, then those with a phone number.
- It also shows the slots still open later that day.

**One-tap contacts (C-4):**
- **On a phone,** Call, Text and WhatsApp open `tel:`, `sms:` and `wa.me` links.
- **On a computer,** the number shows with Copy, plus the links.

**On the screen:**
- Large type: "On now" with time left counting down, and "Up next" with time to start.
- Time left is counted against the server's clock, not the device's.

**Offline:**
- The last live view is kept on the device (`localStorage`) and shown with an "Offline" banner when the connection drops.
- Statuses and notes made offline wait on the device ("Waiting to send"). They are sent in order when the device is back online, with the version check.
- A change someone else overtook is dropped and named in a message.

### The leadership summary

`GET /events/{id}/summary?at=` returns **totals only, never names or phone numbers**:

| Field | What it holds |
|---|---|
| `totals` | Confirmed or done, waiting (pencilled or invited), open, can't make it, and slots with someone (counting open prayer) |
| `byDay` | The same four counts per day |
| `confirmations` | Asked, replied, confirmed, declined, waiting, and the median hours to reply |
| `cover` | Hours covered and gaps, per role |
| `music` | Slots with a band, and open band positions |
| `live` | Hour N of 168, and started, late, finished and absent counts |
| `readiness` | Items done of the total |
| `previous` | The last edition in the series: slots, with someone, confirmed |

**The chart:**
- A stacked column of the four groups by day.
- The colours were checked with the dataviz palette validator (all checks pass): green, gold, blue, red.
- The chart always has a legend.
- **Show as a table** gives the same numbers as a table (sortable, printable, CSV).

### Done for M10

Steps 1 to 6 of 168 Hours of Praise are built (§20 to §25).

**From the PRD, not built in this admin app:**
- **The member-facing parts:** viewer reminders and follows (EV-18) and the serving schedule in Serve (EV-20). They belong to the mobile app and the member portal.
- **Not built:** honorarium (EV-32, "could", granted by name only), self-service claims and swaps (EV-41, "could"), and the event bus (EV-39), which belongs to the backend.

---

## 26. The 168 Hours of Praise module (168HOP), standalone

Built from the **168 Hours of Praise Module Implementation Brief** (December 2026) and TKP's answers of 2026-12-08. It **replaces** the 168 parts of §20 to §25 for 168 Hours of Praise: 168HOP is now a roster module of its own, not a kind of event.

- **What it is:** the Choir Director schedules people, they see their times, Duty Managers run the event and approve hours, and the director exports approved hours. Payments happen outside the app.
- **Who can open it:** only people on the roster. General church members and guests can't, even through the API. It has no public programme, no Follow and no Live Now for the congregation.
- **Where it runs:** every screen is on **both** the web admin and the mobile app (TKP, 2026-12-08).
- **2026:** Thursday 24 December, 7 pm, to Thursday 31 December, 7 pm, US Central (168 continuous hours).
- **Server rules:** every permission and rule below is enforced on the server, never only by hiding screens.

All routes are under `/hop`. §1 (conventions, error envelope, `rowVer`, `Idempotency-Key`, paging) applies.

The mock implements every route as plain functions the backend can be checked against:

| File | Covers |
|---|---|
| `src/features/hop/hop-types.ts` | Roles, permission keys, statuses and every response shape. The app copies it unchanged |
| `src/mocks/hop-core.ts` | Who the caller is on the roster, what they may see, and the delivery log |
| `src/mocks/hop-model.ts` | Seats, assignments, duty blocks and the five checks |
| `src/mocks/hop-members.ts`, `hop-import.ts`, `hop-schedule.ts` | Members and invites, the CSV imports, setup and the schedule |
| `src/mocks/hop-me.ts`, `hop-live.ts`, `hop-hours.ts` | My schedule, the board, approvals and the time report |
| `src/mocks/seed/hop.ts` | 168 Hours of Praise 2026: 168 one-hour slots (one missing, for the gap check), three bands and 35 people (12 of them ministers without an account) |

Tests: `src/mocks/hop-roster.test.ts` and `hop-day.test.ts`, one or more per acceptance criterion.

Demo logins (`Welcome1!`): Bisi Coker, Choir Director (`bisi.coker@example.com`); Funmi Lawal and Kunle Ojo, Duty Managers; Tunde Kalejaiye, band (`tunde.kalejaiye@example.com`); Yemi Popoola, Protocol (`yemi.popoola@example.com`); Caleb Johnson, Choir Backup. Esther Coleman (Church Admin) can start a new year.

### Who

A person can hold several roles; permissions add up. Roles belong to one 168HOP event (a new year starts empty unless it is duplicated).

| Role (`role`) | Sees | Can |
|---|---|---|
| `choir_director` | Everything, including all time logs | Set up the event; add, import, edit and deactivate members; send invites; build and publish the schedule; approve hours **as backup** when no other Duty Manager is available; export approved hours |
| `duty_manager` | The full roster with contacts, all time logs | Run the Now and next board; call and track who is next; record actual times; clock people in and out on their behalf; approve, adjust or reject hours |
| `minister` | Own slots, and the band and backup for them | Confirm or decline a slot. **May never sign in**: ministers get their times by email and answer through the confirmation link |
| `backup` (Choir Backup) | Own schedule and the slots they support | Confirm or decline; clock in and out |
| `band` | Own schedule, instrument and slots | Confirm or decline; clock in and out |
| `protocol` | Upcoming ministers and their contacts | Acknowledge a call; mark a minister Contacted, En route or Arrived; clock in and out |

**Hours (TKP, 2026-12-08):** band, backup, Duty Managers and Protocol clock in and out themselves. A minister's hours come from the actual start and end times the Duty Manager records for their slot. All hours go through the same approval.

**Permission keys.** These belong to one 168HOP event and come from the person's roles on its roster; they are not account roles. `GET /hop/me` returns them, and `features/hop/hop-types.ts` holds the table:

| Key | Roles |
|---|---|
| `hop.access` | Anyone on the roster, active |
| `hop.admin` | `choir_director` |
| `hop.roster.all` | `choir_director`, `duty_manager` |
| `hop.contacts.all` | `choir_director`, `duty_manager` |
| `hop.contacts.ministers` | `protocol` (upcoming ministers only) |
| `hop.live` | `duty_manager`, `protocol` (Protocol sees ministers only) |
| `hop.clock` | `band`, `backup`, `duty_manager`, `protocol` |
| `hop.approve` | `duty_manager`; `choir_director` as backup |
| `hop.export` | `choir_director` |

**Accounts.** Everyone on a roster has the account role `hop_member` (permission `hop.view`, which shows the module). A 168HOP-only account isn't staff, so it signs in without the emailed code. The Tech Admin and Church Admin have `hop.create`: they start a year (`POST /hop/events`) and add its first Choir Director in Members, with the director's setup powers but without being on the roster themselves. After that, the director manages the roster.

A person not on the roster gets **403 `NOT_ON_ROSTER`** ("You're not on the 168 Hours of Praise roster. Ask the Choir Director.") from every `/hop` route.

### Records

| Record | Fields |
|---|---|
| `HopEvent` | `id`, `name`, `year`, `timeZone`, `startsAt`, `endsAt`, `status` (`draft`, `published`, `closed`), `publishedAt`, `unpublishedChanges` (count), `settings`, `rowVer` |
| `HopSettings` | `memberReminders` minutes before a duty (default `[1440, 120]`: 24 h and 2 h); `callPrompts` minutes before a slot for the Duty Manager and Protocol (default `[60, 30]`); `clockInOpens` minutes before a duty (default `60`); `tempPasswordDays` (default `7`); `messages` (the wording of each email and push, with placeholders) |
| `Position` | `id`, `key` (the CSV column, such as `piano_1`), `label` ("Piano 1"), `order`, `active` |
| `Band` | `id`, `code` (the CSV value, such as `TKP`), `name`, `defaultLineup` (`{ positionId: memberId }`) |
| `HopMember` | `id`, `userId` (the TKP Hub account; `null` for a minister without one), `shortName` (unique in the event; the Schedule CSV uses it), `fullName`, `email`, `phone` (E.164), `roles[]`, `positionIds[]`, `active`, `invite` (`status`: `not_sent`, `sent`, `failed`, `accepted`; `sentAt`, `failReason`), `flag` (`phone_conflict` or `null`), `hasApp` (a push token is registered), `rowVer` |
| `Slot` | `id`, `startsAt`, `endsAt` (any length; may cross midnight), `ministerId`, `bandId`, `lineup[]` (`{ positionId, memberId, state }` with `state` `assigned`, `open` or `na`), `backupIds[]`, `choirDirectorId` (the daily choir director), `dutyManagerId`, `protocolId`, `note`, `rowVer` |
| `Assignment` | `id`, `slotId`, `memberId`, `role`, `positionId`, `answer` (`pending`, `confirmed`, `declined`), `reason`, `answeredAt`, `replacedById` |
| `DutyBlock` | Worked out by the server, never stored: one person's back-to-back assignments in the same role joined into one block. `id` (stable: member + role + first slot), `memberId`, `role`, `startsAt`, `endsAt`, `slotIds[]` |
| `MinisterStatus` | Per slot: `status` (`none`, `contacted`, `en_route`, `arrived`, `ministering`), `by`, `at`, `actualStart`, `actualEnd`, `note`, `version` |
| `TimeLog` | `id`, `memberId`, `role`, `blockId`, `scheduledStart`, `scheduledEnd`, `clockIn`, `clockOut`, `source` (`self`, `on_behalf`, `minister_actual`), `offline` (queued while offline: needs review), `status` (`clocked_in`, `pending`, `approved`, `rejected`), `original` (`{ clockIn, clockOut }`, kept whenever times are adjusted), `adjustment` (`{ by, at, reason }`), `approvedBy`, `approvedAt`, `backupApproval` (true when the Choir Director approved as backup), `rejectReason`, `flags[]` (`missing_clock_out`, `offline_review`), `rowVer` |
| `Delivery` | `id`, `kind` (see Notifications), `memberId`, `channel` (`email`, `push`), `status` (`queued`, `sent`, `delivered`, `failed`), `at`, `error` |

**Times:** stored in UTC; shown in the event's time zone. A slot from 23:00 to 00:00 ends at midnight **the next day**. The Schedule CSV is read the same way: an end time at or before the start time is on the next day.

### Members, matching and invites

There is no self sign-up. The director adds people by form or CSV; name, email, phone and at least one role are required.

**Matching (brief, step 2):** by **email first, then phone**.
- Email matches a TKP Hub user: the user gets the 168HOP role and keeps their password (`match: "existing_user"`). No second account and no password reset.
- Only the phone matches, and the email differs: the member is saved with `flag: "phone_conflict"` and **never merged automatically**. The director resolves it.
- No match: a new account is made with the 168HOP role and a random temporary password (`match: "new"`). The password is stored only as a hash, is single use, and expires after `tempPasswordDays`. First sign-in forces a change (§2, API-A7).

A 168HOP-only user sees this module plus whatever TKP Hub shows guests.

| Route | Does |
|---|---|
| `GET /hop/events/{id}/members?q=&role=&invite=&active=&page=&pageSize=` | The member list. `invite` filters by invite status |
| `POST /hop/events/{id}/members` | Add one. 200: `{ member, match }`. 422 `VALIDATION_FAILED` (`fields`), 409 `SHORT_NAME_TAKEN` |
| `PUT /hop/events/{id}/members/{mid}` | Edit (`rowVer`). Changing the email or phone runs matching again |
| `POST /hop/events/{id}/members/{mid}/deactivate` · `/reactivate` | Deactivate: they lose access at once; their future assignments become `open` and show as unfilled. Their time logs stay |
| `POST /hop/events/{id}/members/{mid}/resolve` | For `phone_conflict` (the member row lists the candidates in `conflictWith: [{ userId, name }]`): `{ "action": "use_existing", "userId" }` or `{ "action": "new_account" }` |
| `POST /hop/events/{id}/invites` | `{ "memberIds": [] }` or `{ "all": true }`; also used to **resend**. Imports never send invites. 200: `{ results: [{ memberId, status, error }] }`. The mock adds `demoPassword` for a new user so a demo can sign in as them; the real server only emails it |

**What an invite sends:** a new user gets their email address, a temporary password and the app download links; resending issues a new temporary password. An existing user gets only their new assignment. The email includes a *Forgot password* link. Invite status moves `not_sent` → `sent` → `accepted` (first sign-in), or `failed` when the email bounces.

### CSV imports

Two files, **in order: People, then Schedule**. Both are checked in full first; **nothing is saved while any row has an error** (acceptance criterion 1).

| Route | Does |
|---|---|
| `GET /hop/events/{id}/templates/people.csv` · `/schedule.csv` | The templates. The schedule template has one column per **active** position |
| `POST /hop/events/{id}/imports` | Multipart `{ kind: "people" \| "schedule", file }`. 200: `{ importId, kind, rows: [{ row, values, errors[], warnings[], match }], counts: { ok, errors, warnings } }` |
| `POST /hop/events/{id}/imports/{importId}/commit` | Saves everything. 422 `IMPORT_HAS_ERRORS` while any row has an error. A Schedule import before any People import: 409 `PEOPLE_FIRST`. A People row whose email is already on the roster updates that person (roles and positions are added). A Schedule import **replaces the whole schedule**; a person whose place didn't change keeps their answer |
| `DELETE /hop/events/{id}/imports/{importId}` | Discard the preview |

**People** (`short_name, full_name, email, phone, roles, positions`):
- `roles` and `positions` hold several values separated by `;`. Roles are the labels in *Who* ("Minister", "Band", "Choir Backup", "Duty Manager", "Choir Director", "Protocol"); positions are position labels ("Piano 1").
- Errors: a missing required value, an invalid email, a phone that isn't international (`+…`), an unknown role or position, a short name used twice in the file or already in the event.
- Each row reports its `match`, as in *Matching*.

**Schedule** (`date, start_time, end_time, minister, band, <one column per position>, backup_team, daily_choir_director, duty_manager, protocol`):
- People are given by **short name**. `backup_team` may hold several short names separated by `;`.
- In a position column: a short name assigns them, `OPEN` means the position must be filled (an unfilled warning), `NA` means the position isn't used in that slot, and blank also means unassigned.
- `band` is a band `code`. A band with a default line-up fills the positions the row leaves blank.
- Errors: an unknown short name, a person without the role the column needs, a bad date or time, an unknown band code. Warnings are the schedule checks below.
- The import writes the same slots and assignments as manual editing, so an imported schedule can be edited by hand afterwards.

### The schedule

| Route | Does |
|---|---|
| `GET /hop/events/{id}/slots?day=` | Slots with their assignments and answers |
| `POST /hop/events/{id}/slots` · `PUT /hop/events/{id}/slots/{sid}` · `DELETE …/{sid}?rowVer=` | Manual editing (`rowVer`). Choosing a band fills its default line-up where positions are empty |
| `GET /hop/events/{id}/checks` | Warnings: `double_booked` (one person in two places at once), `overlap` (slots overlapping), `gap` (hours of the 168 with no slot), `unfilled` (an `open` position, or no minister), `no_duty_manager` (a slot with nobody on duty). Each has `slotIds`, `memberId` where it applies, and a message. Warnings never block publishing |
| `POST /hop/events/{id}/publish` | Nothing is visible to members until the first publish. The first publish notifies everyone with their times. Later edits are held as `unpublishedChanges`; publishing again notifies **only the people affected**, with what changed |
| `POST /hop/events/{id}/duplicate` | `{ "year", "startsAt" }`: a new draft event with the positions, bands, members and settings, and **no** slots' answers or time logs. Choose `withSlots: true` to copy the slots too (moved to the new dates, answers reset) |

**Declines:** a declined assignment alerts the director and the Duty Manager on shift. Either can name a replacement: `POST /hop/events/{id}/slots/{sid}/replace { assignmentId, memberId }`. The replacement is a new `pending` assignment and gets notified.

### My schedule (every role)

| Route | Does |
|---|---|
| `GET /hop/me` | Events the person is on, with `roles`, `permissions`, `nextDuty` (for the countdown) and `blocks[]` (their duty blocks, with each slot, their assignment and its answer, and their time log if any) |
| `POST /hop/me/assignments/{aid}/answer` | `{ "answer": "confirm" \| "decline", "reason" }`. 409 `ALREADY_ANSWERED`; 409 `STARTED` once the slot has begun |
| `POST /hop/me/clock-in` | `{ eventId, blockId, clientTime, offline }` with `Idempotency-Key`. The server records **its own time**; `offline: true` (sent from the offline queue) keeps `clientTime` as the claimed time and flags the log `offline_review`. 422 `CLOCK_IN_NOT_OPEN` before `clockInOpens` minutes ahead; 409 `ALREADY_CLOCKED_IN` |
| `POST /hop/me/clock-out` | `{ eventId, timeLogId, clientTime, offline }`. The log becomes `pending` |
| `POST /hop/me/time-logs/{id}/resubmit` | After a rejection: `{ eventId, clockIn, clockOut, note }`. Back to `pending`; the original times are kept |
| `GET /public/hop/confirm/{token}` · `POST …` | Ministers without the app: the single-use confirmation link (the rules of §24 *Confirmations*: 409 `USED`, 410 `EXPIRED` or `WITHDRAWN`) |

**One clock-in covers a whole duty block** (back-to-back slots). A block that ends without a clock-out is flagged `missing_clock_out` for the Duty Manager.

### The full roster and the Now and next board

| Route | Does |
|---|---|
| `GET /hop/events/{id}/roster?day=&memberId=&role=&bandId=` | By day, with filters. Contacts are included for `hop.contacts.all` |
| `GET /hop/events/{id}/roster/offline` | The whole roster **with contacts**, for the phone to cache (brief: "Cache the roster and contacts on the device"). Only for `hop.roster.all`. The app stores it encrypted and deletes it at sign-out or when the person's access ends (`cacheUntil`) |
| `GET /hop/events/{id}/live?at=` | `hop.live` or `hop.roster.all` (the Choir Director watches; only `hop.live` acts). `now` and `next[]` (the next few slots), each with minister, band, backup, protocol, every answer, the minister's status, and tap-to-call contacts; the caller's shift; `openItems` and `pendingApprovals` for handover. Protocol gets ministers only. `at` is for practice in demo builds only |
| `POST /hop/events/{id}/slots/{sid}/minister-status` | `{ status, version }`: `contacted`, `en_route`, `arrived` (Duty Manager or Protocol) or `ministering` (Duty Manager). 409 `CONFLICT` on a stale `version` |
| `PUT /hop/events/{id}/slots/{sid}/actual` | `{ actualStart, actualEnd, note }` (Duty Manager). This also writes the minister's time log (`source: "minister_actual"`, `pending`). The note is the slot's `liveNote`: it isn't a schedule change, so publishing ignores it |
| `POST /hop/events/{id}/prompts/{pid}/ack` | Protocol acknowledges a next-minister call prompt |
| `POST /hop/events/{id}/clock-on-behalf` | `{ memberId, blockId, clockIn, clockOut }` (Duty Manager); `slotId` in place of `blockId` picks their duty that includes that slot. `source: "on_behalf"` |
| `POST /hop/events/{id}/handover` | `{ text }`. The next Duty Manager sees it with the open items and pending approvals |

### Approvals and the time report

| Route | Does |
|---|---|
| `GET /hop/events/{id}/time-logs?status=&memberId=&day=&flag=` | All logs (`hop.roster.all`) |
| `POST /hop/events/{id}/time-logs/approve` | `{ ids: [] }` (bulk). Approved logs are **locked** and exportable |
| `POST /hop/events/{id}/time-logs/{lid}/adjust` | `{ clockIn, clockOut, reason, rowVer }`, then approved. `original` keeps the first times; `adjustment` records who and why |
| `POST /hop/events/{id}/time-logs/{lid}/reject` | `{ reason }` (required). The member corrects and resubmits |
| `GET /hop/events/{id}/time-report?from=&to=&memberId=` | All logs and totals per person |
| `POST /hop/events/{id}/time-report/export` | CSV of **approved** hours: `name, role, position, date, in, out, total, approver` (`hop.export`) |

Approval rules:
- **Nobody approves their own hours:** 403 `SELF_APPROVAL`. Another Duty Manager does, or the Choir Director.
- **The Choir Director approves as backup.** "Available" isn't defined in the brief, so for now the server allows it at any time and records `backupApproval: true`; the time report shows each backup approval.
- An approved log can't change: 409 `LOCKED`.

### Notifications

Push goes to anyone with the app (`POST /me/push-tokens { token, platform }` registers a phone). Email covers invites, assignments and changes. Every delivery is logged; `GET /hop/events/{id}/deliveries?status=failed` shows the director anyone who couldn't be reached.

| Trigger (`kind`) | To | Channel |
|---|---|---|
| `invite` (new user) | The member | Email with sign-in details, their schedule and the download links |
| `published` (existing user) | The member | Email and push with their times |
| `changed` (a slot changed or was cancelled) | The people affected, and the Duty Manager | Email and push |
| `reminder` (`memberReminders` before a duty) | Minister, band, backup | Push; email if they have no app |
| `call_prompt` (`callPrompts` before a slot) | Duty Manager, Protocol | Email and push |
| `missed_clock_in` | The member, and the Duty Manager | Email and push |
| `approval_waiting` | Duty Manager; Choir Director when none is available | Email and push |
| `approval_result` (approved or rejected) | The member | Email and push |
| `declined` | Choir Director, and the Duty Manager on shift | Email and push |

### Setup

`GET /hop/events` · `POST /hop/events` · `GET /hop/events/{id}` · `PUT /hop/events/{id}` (name, dates, time zone, `settings`) · `GET|PUT /hop/events/{id}/positions` (`{ items: [{ id?, key, label, active }] }`, in order) · `GET|POST|PUT|DELETE /hop/events/{id}/bands`. All `hop.admin`, except `GET /hop/events/{id}`, which anyone on the roster may read: it includes `my: { memberId, roles, permissions }`, the caller's permissions on that event (a Tech Admin or Church Admin who isn't on the roster gets `hop.access` and `hop.admin`). Each person in a slot carries `assignmentId` and, after a decline, `reason`. Positions, bands, dates and reminder times are data, so **changing them needs no app release** (acceptance criterion 8).

### Errors added by this module

| Status | `code` | When |
|---|---|---|
| 403 | `NOT_ON_ROSTER` | Not on this event's roster, or deactivated |
| 403 | `SELF_APPROVAL` | Approving, adjusting or rejecting your own hours |
| 409 | `SHORT_NAME_TAKEN` | The short name is already used in this event |
| 409 | `PEOPLE_FIRST` | A Schedule import before any People import |
| 409 | `ALREADY_ANSWERED` · `STARTED` | Answering an assignment twice, or after its slot began |
| 409 | `ALREADY_CLOCKED_IN` · `LOCKED` | Clocking in twice; changing an approved log |
| 422 | `IMPORT_HAS_ERRORS` | Committing an import with errors |
| 422 | `CLOCK_IN_NOT_OPEN` | Clocking in earlier than `clockInOpens` |

### Defaults we used where the brief is silent

| Topic | Default |
|---|---|
| Choir Director "as backup" | Allowed at any time, recorded as `backupApproval` |
| Blank position in the Schedule CSV | Unassigned, the same as `OPEN` for the unfilled warning |
| Changes after publishing | Held until the director publishes again, then sent only to those affected |
| Offline clock-ins | The server time is when it arrives; the phone's time is kept as the claimed time, and the log is flagged for review |
| Daily choir director | The same `choir_director` role as the module admin (TKP, 2026-12-08) |

### What happens to §20 to §25

- The public programme, Follow, Live Now and Watch live are **no longer used for 168**: general members are out of scope.
- The rest of Events (§20 to §25) stays for other events until TKP decides otherwise.
- The new module reuses the logic already built there: slot times, checks, publishing, the confirmation link, the live board, the offline queue and copying an edition.
