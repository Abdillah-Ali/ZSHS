# ZHSF Call Centre Reporting System — Proposed Database Architecture

Review companion: `SYSTEM_ANALYSIS.md`, `DATABASE_SCHEMA.sql`, `DATA_MIGRATION_PLAN.md`, `IMPLEMENTATION_ROADMAP.md`, `OPEN_QUESTIONS.md`.

## Architecture

React/Vite JavaScript client → Hono REST API on Cloudflare Workers → `pg` through existing Hyperdrive → Neon PostgreSQL. R2 is optional for generated document objects after authorization/retention approval. No D1, Google Apps Script runtime, or Google Sheets database in the target. All authorization is server-side; public client never receives DB credentials.

## Entity overview

`users` are assigned a `shifts` row. A user has at most one canonical `shift_reports` row per report date, independent of shift. One report has one statistics row and multiple rows in each narrative section table. Draft snapshots belong to a user and optionally a report. Edit requests reference reports and requesting/reviewing users. Revisions are immutable snapshots. Daily and weekly tables preserve legacy generated snapshots; newly generated daily/period reports should derive from source shift reports. Audit events reference actors and targets without owning their retention.

## Constraint and access decisions

- Exactly `ADMIN` and `STAFF` roles.
- `UNIQUE(user_id, report_date)` on shift reports; shift is not in this key.
- Drafts are separate JSON snapshots capped at the observed 100,000-character limit. Active claim and draft indexes exclude archived rows; a new claim may follow an archived one, while report uniqueness is permanent.
- All report/history foreign keys use RESTRICT; ordinary runtime roles must not physically delete history. Account deactivation and controlled archive/withdrawal are preferred.
- Counts are nonnegative; no unsupported arithmetic rules among call categories.
- STAFF can query only own report IDs, drafts and authorized daily reports; ADMIN may view all staff reports and review requests. These permissions must be implemented in API transactions and verified against direct-ID attacks.

## Tables and full DDL

The complete proposed SQL is in `DATABASE_SCHEMA.sql`. It defines shifts, users, report claims, shift reports and sections, saved drafts, edit requests and working drafts, immutable revisions, daily/weekly snapshots, settings and audit logs.

## Important design decisions

1. Legacy IDs remain in unique `legacy_*_id` columns while new rows use UUID primary keys; a crosswalk supports imports.
2. The report is the canonical submitted identity. Draft JSON is recoverable working state and does not duplicate report section rows.
3. The code writes daily consolidated summaries but they can become stale. Retain snapshots for history while compute current reports from source sections.
4. Do not persist arbitrary user-selected period summaries unless an audit/export record is required; period reports are range queries over daily/source data.
5. All staff-entered text remains unmodified. UI strings are English; document headings/labels are Kiswahili from approved templates.
6. Timestamps use `timestamptz`; reporting dates use `date`. Confirm Apps Script timezone and overnight shift attribution before import.

## Lifecycle and transactional contract

| State | Durable representation | Transition |
|---|---|---|
| Unsaved report | No database row; browser-only form state | Save creates date claim and draft. |
| Saved draft | One non-null `report_drafts.claim_id` references a `report_date_claims` row in `draft` state; report_date is non-null | Autosave locks claim and updates same draft. Submit links a canonical report to the same claim, moves claim to `consumed`, writes normalized sections and initial immutable revision, and deletes the active draft within one transaction. |
| Submitted | `shift_reports.status='submitted'`, non-null submission timestamp; immutable revision 1 snapshot | Staff can request an edit; cannot update report/children directly. |
| Awaiting edit approval | Submitted report remains unchanged plus pending `report_edit_requests` row | Admin decision transaction changes request to approved/rejected; rejection leaves report and revisions untouched. |
| Approved for editing | Request approved with `approved_until`; report status `edit_open`; request identifies permitted edit. | Staff autosaves against the existing report and request until expiry. Each autosave locks both rows and writes working state without changing submitted revision history. |
| Revised/resubmitted | Updated report returns to `submitted`; append next immutable `report_revisions` snapshot with author and approved request; timestamp advances while original revision remains | A later change requires another request/approval. |

### Claim lifecycle

`report_date_claims` has a UUID identity, owner/date and state `draft|consumed|archived`; partial unique index permits one non-archived claim per user/date. Creating a saved draft inserts the claim first and a draft referencing its `(claim_id,user_id,report_date)` in the same transaction. If the insert conflicts, lock/read the existing claim and update its existing draft; if it is consumed, return the existing submitted report/conflict. Claim is never transferred to another user/date. Submission reuses the same claim and changes its state to `consumed`; no delete/reinsert window exists. An archived draft is marked archived and its claim state changed to archived atomically, freeing the active partial unique key while preserving claim history. Reports cannot be archived/released by ordinary staff. Unsaved browser form has no claim.

Abandoned drafts remain claims until the approved retention rule expires. A scheduled recovery process may archive drafts older than a configured threshold only after a grace period, creating an audit event; no automatic permanent deletion. Recovery procedure: find old `draft` claims with no draft/report, lock row, record audit/recovery reason, then mark archived. Such a missing child indicates interrupted/legacy corruption and must be investigated; do not silently release. Claims whose state disagrees with child rows need a reconciliation job with dry-run report and admin sign-off before repair. Add operational metrics/alerts for claim-to-draft/report mismatch and age.

### Edit transaction sequence

1. STAFF opens edit request. Transaction locks report `FOR UPDATE`, verifies authenticated actor is active STAFF and owner, status submitted, no pending/edit-open request, and nonempty reason; insert pending request. No report/revision mutation.
2. ADMIN decision. Transaction locks request then report; verifies active ADMIN, request pending, report submitted, and not expired. Reject sets decision fields/status only. Approve sets approved status and `approved_until` (duration remains a business decision), and report `edit_open`. Concurrent admin loses after lock and sees non-pending status; no second decision.
3. Approved edit autosave. Transaction locks request and report; verifies owner, active admin-approved request, `now() < approved_until`, report `edit_open`. Validate payload and update working report/sections. Autosaves do not append finalized revisions. A temporary working snapshot/draft is keyed to report/request; add this relation before implementation if autosave must survive across sessions. No edit to original revision.
4. Final resubmission. Lock request/report; repeat authorization and expiry checks; serialize against autosaves; capture complete pre-edit submitted snapshot if not already immutable; save final new report/section state, append next revision with actor and request, then set report submitted, new submission timestamp, request completed/closed and clear approval window in one transaction.
5. If expired, atomically close request as expired (add explicit status or separate expiry outcome), restore/retain submitted state, and reject write. If cancellation/withdrawal before admin decision, staff may cancel pending request; admin may revoke approved window, with audit and report returned to submitted. Never mutate report on reject/cancel/expiry.

The proposal currently lacks an edit working-draft table and explicit `expired/completed/revoked` request statuses. These are blockers to encoding this exact lifecycle; add them after approval of semantics. The database should expose narrowly scoped PostgreSQL functions for claim/submit/review/edit finalization, or Hono transactions over `pg` with a non-owner role and revoked direct writes. Given Workers + `pg`, Hono transactions are operationally simpler, but direct SQL write privileges must be restricted; authentication context must not be client-spoofable. Security-definer functions need careful fixed `search_path` and trusted identity propagation and are not automatically safer.

## Concurrency-safe uniqueness

`report_date_claims` has partial unique `(user_id,report_date)` for draft/consumed states; archived claims are excluded. `shift_reports` independently has permanent unique `(user_id,report_date)`. Active unlinked drafts have unique `(user_id,report_date)`; archived draft rows are excluded. Dated draft fields are now `NOT NULL` and the composite FK requires an exact claim identity/owner/date. Transaction inserts claim and dependent row atomically. A submission reuses the claim, not releases/reacquires. These keys prevent duplicate identities, but full state/authorization sequencing is not yet encoded and concurrency has not been empirically tested.

## Consolidation visibility

Daily totals are computed from submitted reports for the date and all three configured shift IDs, with at most one report per user/date. SUM each source count once; group/order by shift; preserve narrative provenance; no joining multiple one-to-many child tables before aggregation (which multiplies counts). Use separate aggregate subqueries or aggregate each section independently. Custom periods use inclusive `start_date..end_date`, require `end-start+1` between 1 and 7, and do not require calendar-week alignment. ADMIN may access all reports. STAFF may access own individual report only. A daily output containing others' narratives requires an explicit access policy; until approved, expose only approved aggregate statistics or restrict full daily consolidation to ADMIN. Do not leak multi-staff narrative through a staff export.

## Constraint review

Potential migration blockers: unique username and `(user_id,report_date)` can fail on existing duplicates; check constraints can reject negative/malformed numeric values, invalid roles/statuses or staff without shift; UUID foreign keys need crosswalks and orphan resolution; `INET` rejects malformed legacy IP strings; JSONB parsing can fail for malformed DraftData; unique daily date can reject duplicate daily snapshots. Stage/import raw rows first and quarantine; do not silently drop or coerce. Nullable fields are intentionally used for legacy omissions. Report/history FKs use RESTRICT, preventing accidental parent deletion. The proposed schema does not yet enforce that an edit approver is ADMIN or requester/report owner matches; that requires approved transactional procedures and grants (SQL checks cannot inspect caller role safely without a trusted auth context).

## Known limits

Exact source headers for most sheets are dynamic and absent from supplied code; see the field-by-field provisional mapping and questions in `DATA_MIGRATION_PLAN.md` and `OPEN_QUESTIONS.md`. The SQL is a proposal only and requires design approval, review in a disposable database branch, concurrency testing and migration rehearsal. Do not execute it yet.

## Second review corrections and status

The old SQL used cross-table `EXISTS` triggers for draft/report exclusion. Such checks can race because both concurrent transactions may observe an empty opposite table. The revised SQL uses the shared unique date-claim primary key and same-key foreign keys. A transaction begins with an insert into `report_date_claims`; conflict handling locks/loads the existing claim and does not create a second draft/report. The independent-draft unique index is `(user_id, report_date)`, not shift-inclusive. Canonical reports retain their own `UNIQUE(user_id,report_date)`.

The schema is **not ready for implementation**. It has not been executed (per instruction), and it does not itself enforce actor role, ownership, approval-window expiry, or immutable revisions. Those require reviewed transaction procedures, runtime DB grants and tests. Migration header exports and questions listed in `OPEN_QUESTIONS.md` also remain prerequisites.

## Second review: SQL syntax and integrity notes

Textual inspection found plain PostgreSQL identifiers and statement order: referenced base tables precede FKs; `report_edit_requests` precedes revision FK; each trigger function precedes its trigger. No HTML entities or escaped identifiers were found. The SQL was deliberately not executed, so PostgreSQL parser acceptance is not claimed.

The original cross-table `EXISTS` triggers were removed because they are unsafe race guards. The revised `report_date_claims` composite primary key is the serialization constraint; FKs require claims for dated report/draft rows, and both report and unlinked draft have per-user/date unique indexes. Transaction routines must acquire/reuse this key and lock report/request rows. FKs and checks can reject legacy duplicates/orphans/invalid values; stage them and quarantine for approved resolution. Historical preservation requires denying physical report deletes despite child cascades. `pgcrypto` extension availability/privilege must be confirmed before any implementation; alternatively UUIDs can be generated by the application.

## Consistency correction (supersedes earlier lifecycle text)

### Claim/draft lifecycle

The schema now keeps archived draft rows with `state='archived'`, `claim_state='archived'`, and `archived_at`; the active-draft unique indexes filter `state='active'`. Claim state is also part of the deferred composite FK. Archiving is a single protected transaction: lock draft and claim; verify no canonical report references claim; mark draft archived and claim archived; commit. The deferred FK permits the two state values to change together. A new draft can then create a new claim UUID for the same staff/date. `shift_reports UNIQUE(user_id,report_date)` permanently prevents a second canonical report even after claim archival.

`report_drafts.report_date` and `claim_id` are non-null. A draft's FK includes claim ID, owner, date and state, so an active draft can reference only a `draft` claim, and an archived draft only an `archived` claim. Reports' deferred FK requires a `consumed` claim. These constraints enforce row-to-claim direction and at-most-one active draft/report. They do not declaratively enforce that every claim has exactly one matching dependent row (PostgreSQL CHECK/FK cannot require a child row). Protected transaction routines create/transition both rows atomically; a reconciliation query/alert detects orphan or duplicate-state claims.

A consumed claim is not archived/released. A draft claim transitions to consumed in the same transaction that inserts the canonical report and deletes the active draft. Both FKs are deferred so claim/report/draft can be transitioned atomically. Claim archival is disallowed when any report exists. Never reuse or transfer claim ID to another user/date.

### Approved edit working snapshot

A new `report_edit_drafts` row stores one durable JSON snapshot per approved request (`edit_request_id UNIQUE`) and owner, report, timestamps. Autosaves upsert the same row, not `shift_reports` or section tables. Each save locks request then report then edit-draft row in consistent order, checks owner, approved status, report `edit_open`, and database `now() < approved_until`. Finalization uses the same lock order, copies current submitted report to an immutable revision, applies the final edit snapshot, appends the next revision tied to author/request, marks request completed and report submitted, then removes/archives the working snapshot, all in one transaction. Autosave racing with finalization serializes on request/report locks; whichever acquires first commits, the other rechecks state and either saves before finalization or fails after completion. This is specified behavior, not tested behavior.

### Physical deletion policy

Every report child FK now uses `ON DELETE RESTRICT`; drafts/edit-drafts/revisions/requests also restrict deletion of parent report/request/user. Ordinary application role must have no `DELETE` on `shift_reports`, `report_revisions`, `audit_logs`, claims, or report history tables; grant only explicit column/table operations or expose controlled transaction routines. Soft withdrawal/archive is preferred. No FK cascade is used. Any future retention purge needs separately approved privileged job, legal hold checks, and audit evidence; ordinary operations never purge history.

### Guarantees and limits

Declarative: non-null owner/date/claim; state checks; composite deferred FKs; unique active claim, one active draft per date, one report per user/date, one edit draft/request, and unique revision number. Transaction-only: claim creation, exact-child transitions, no claim archival with report, auth/role/owner, approval expiry, request decision serialization, immutable revisions and atomic edit finalization. Reconciliation: orphan claims, claim state/child mismatches and historical rows that violate the intended lifecycle. No PostgreSQL concurrency tests were run.

## Current corrected defaults and unresolved decisions

**Confirmed:** one canonical report per staff/date; STAFF owns individual reports; ADMIN can view all and review edits; deleted history must not be reachable by ordinary runtime operations.

**Recommended defaults (approval still required):** saved drafts reserve date; archiving is an audited soft archive after a grace period and preserves claim/draft rows; claim IDs are immutable and never transferred; no report claim is released after submission; approved edit snapshots persist across devices; request expiry closes the edit window without modifying the submitted report; physical deletes are denied to runtime role.

**Decisions still requiring approval:** draft archive authority/grace duration; approved edit duration and cancellation/revocation policy; whether approved edit-draft snapshots are retained after completion or archived; staff access to multi-person daily narrative; retention/legal-hold/purge policy. Previous question wording treating the schema as a complete solution is superseded by these explicit defaults/decisions.

## Current technical blockers

- FKs/unique indexes ensure dependent-row shape and at-most-one, but cannot require exactly one child per claim. Protected transaction routines and reconciliation are required.
- `report_edit_drafts` must be connected to request/report/user consistently; DDL cannot prove owner matches report owner or request's report. Transaction authorization and optionally composite FKs remain required.
- Runtime DB grants must prohibit physical deletes and direct submitted-report updates. DDL currently does not define roles/grants because credentials/role provisioning require separate approved environment work.
- No SQL was parsed/executed and no concurrency behavior tested.

## Consistency correction summary

The report-date index now filters active draft rows, and archived draft rows remain stored. Claims move `draft → consumed` on submit or `draft → archived` on authorized archive; no consumed claim is released. A new active claim can follow an archived claim, while the permanent canonical report unique constraint prevents a second report.

The dedicated `report_edit_drafts` table supports one durable snapshot per approved request. It does not modify submitted report rows. Save/finalize must lock request then report, check owner/status/expiry using database time, and atomically finalize a revision. Exact status/owner consistency across the edit draft and its request remains transaction-enforced.

Removed obsolete statements that suggested `pgcrypto` extension provisioning or that the whole proposal was ready for implementation. `gen_random_uuid()` is PostgreSQL built-in from v13; Neon version confirmation remains prudent. Parser validation can be considered as a separate review in a disposable branch after remaining decisions and protected routine/grant design are approved; it is not yet authorized here and has not occurred.


## Consistency gate (current)

`DATABASE_SCHEMA.sql` now includes active/archive draft state, archived-at timestamp, state-bearing deferred claim FKs, permanent report/date uniqueness, durable `report_edit_drafts`, and RESTRICT deletion behavior. It contains no required extension statement. Parser review in disposable branch is the next *technical review* only after confirming this corrected SQL is the candidate and deciding whether schema-only parsing is permitted; it is not implementation authorization. Transaction semantics and concurrent races remain untested.

## Cascade/deletion correction

The current SQL uses `ON DELETE RESTRICT` for all FKs; no cascade remains. Runtime DB role must be granted no physical DELETE on claims, drafts, reports, edit requests/drafts, revisions, audit logs or report section tables. Soft archive/withdrawal retains evidence. Any eventual purge is a separate privileged retention operation requiring approval, legal-hold evaluation, backup, and audit.
