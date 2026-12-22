# ZHSF Call Centre Reporting System — Legacy Analysis

**Status:** Review artifact only. No application/database changes or migration performed.

## Scope and evidence

Reviewed supplied Apps Script modules for database access, authentication/access control, administration, staff reporting, drafts, PDF/DOCX generation, login/dashboard HTML, and styles. Also inspected repository README, frontend React starter, backend Hono Worker, package manifests, and Cloudflare configurations. The database helper verifies named sheets and appends missing `Users.AssignedShiftID`; it does not declare canonical headers for most legacy sheets. Accordingly, mappings below distinguish fields demonstrably read/written from fields that require a source-sheet header export.

## Existing feature inventory

| Capability | Observed implementation |
|---|---|
| Entry/login | Apps Script `doGet` serves Login template; `include` allowlists Styles and JavaScript; app metadata returned by `getApplicationInfo`. |
| Session/auth | Roles STAFF/ADMIN; PBKDF2-HMAC-SHA256, 120,000 iterations, unique salts and script-property pepper; six-hour cache sessions; active-account and current-role revalidation; username-keyed lock after 10 failed attempts for 900 seconds; logout/password change invalidates session(s). Login updates `LastLogin`. |
| Administration | One-time initial ADMIN setup; three configured shifts; save shift configuration; assign staff; create/update staff; activate/deactivate staff. Admin backend describes administration-only access. |
| Shifts | IDs `SHIFT_1` through `SHIFT_3`; defaults 06:00–14:00, 14:00–22:00, and 22:00–06:00. Names are Kiswahili in legacy config. Stored in Settings as SettingName and JSON SettingValue with active metadata. |
| Staff dashboard | Returns user identity/department, assigned shift and times, report count and daily-report count. Staff report functions check ownership. |
| Shift report | Saves report header plus related section rows. Fields include report date, week number, period dates, shift, submitter, submission date, status, general comments, conclusion, prepared-by name/signature/date, supervisor name/comments/signature/date, creation/update timestamps. |
| Statistics | Incoming, handled, missed, disconnected, callbacks, fully resolved; average/target response time, unit, assessment, comments. Values pass through numeric/text coercion helpers. |
| Follow-up | One inserted summary record per save: date, followed-up calls, customers reached/not reached, action details. Customer reference/status/additional notes are blank in the current form mapping. |
| Challenges/complaints | Service and general challenges are stored as separate challenge records. Complaints form text is inserted as one record; legacy code uses fixed category and zero customers. Several structured fields are blank. |
| Cases | Five status counts are emitted as separate `Cases` rows only when count > 0: received, resolved, unresolved, referred, awaiting feedback. Referred-case details are placed in description. |
| FAQs/action points | FAQ record created when details or recurring challenge exists; recurring flag/details stored. Action point record created if text exists, with fixed pending status and several blank fields. |
| Drafts | Separate DraftReports; ownership checked on every operation; related report ownership checked; assigned shift cannot be changed; serialized data maximum 100,000 characters; one matching draft per user/date/shift (or related report); get/list/delete APIs. |
| Reports/history | Staff listing and detail are scoped to current user. Save/update replaces related section records. Legacy duplicate check is user + report date + shift name. |
| Consolidation | Daily report combines shift statistics and narrative sections and stores generated material in DailyReports; existing record for date is updated. Period report accepts max seven days and sums daily totals; response-time averages average positive daily averages without weighting. |
| Audit | Audit rows include generated LogID, UserID, Username, Action, Description, RelatedRecordID, blank IPAddress, Timestamp. Reports and period generation invoke audit helper. |
| PDF/DOCX | Separate generators for shift, daily, and 1–7-day reports. DOCX pipeline creates/formats Google Docs then exports DOCX. Kiswahili headings and section labels are embedded in generator code. |
| Current new app | Frontend remains Vite/React starter. Hono has a health endpoint and `pg` database helper; this is not yet the legacy feature set. |

## Observed report fields and calculations

Statistics fields: `TotalIncomingCalls`, `TotalHandledCalls`, `TotalMissedCalls`, `TotalDisconnectedCalls`, `TotalCallbacks`, `TotalFullyResolvedCalls`, `AverageResponseTime`, `TargetResponseTime`, `ResponseTimeUnit`, `ResponseTimeAssessment`, `AdditionalComments`.

Follow-up fields: `FollowUpDate`, `TotalCallsFollowedUp`, `CustomersReached`, `CustomersNotReached`, `CustomerReference`, `FollowUpStatus`, `ActionTaken`, `AdditionalNotes`.

Challenge fields: `ChallengeType`, `ChallengeDescription`, `ChallengeSource`, `ImpactOnService`, `ActionTaken`, `Recommendation`. Complaint fields: `Category`, `Description`, `NumberOfCustomers`, `ActionTaken`, `AdditionalNotes`. Case fields: `CaseReference`, `CaseDescription`, `CaseCategory`, `DepartmentReferred`, `SubmissionDate`, `CaseStatus`, `ResolutionDetails`, `FeedbackStatus`, `CaseCount`. FAQ fields: `Question`, `NumberOfCustomers`, `UnderstandingChallenge`, `ImprovementRecommendation`, `IsRecurringChallenge`, `RecurringChallengeDetails`. Action fields: `Matter`, `RecommendedAction`, `ImplementationPeriod`, `ResponsibleDepartment`, `ActionStatus`, `AdditionalNotes`.

The daily aggregator sums count fields across source reports and concatenates narrative fields. It calculates response time as an unweighted arithmetic mean of positive source averages. Period aggregation sums daily counts and averages positive daily averages (also unweighted). These rules can misrepresent weighted response times and must be approved/replaced only after confirming source metric semantics. Cases are status-count rows, and consolidation must sum `CaseCount`, not count rows.

## Conflicts and requirement precedence

1. Legacy staff duplicate detection permits same staff/date across different shifts. New requirement explicitly supersedes it: enforce one report per `(user_id, report_date)` irrespective of shift.
2. Legacy STAFF reporting module says ADMIN has no access to report functions. New requirement supersedes: ADMIN can view all staff reports and approve/reject edit requests; STAFF still only sees own individual reports.
3. Legacy application has Kiswahili interface messages/labels. New requirement supersedes: all application UI, errors, forms, and previews English; downloaded PDF/DOCX labels and generated prose Kiswahili. User-authored narrative remains unchanged, not machine-translated.
4. Legacy daily material is persisted/updated; new design should prefer computed consolidation with optional immutable export metadata to prevent stale duplicate aggregates. Historical DailyReports still need migration.
5. Legacy has no observed report-edit request workflow/history. New workflow requires new tables and backend-enforced approval.
6. Legacy custom period field `weekNumber` and WeeklyReports exist, while requested ranges are user-selected 1–7 days. Keep historical weekly records; new period summaries should be derived by date range.

## Security findings and recommendations

- PBKDF2 parameters are stronger than plaintext but custom Apps Script crypto and pepper are platform-specific. Do not migrate password hashes unless equivalence and pepper custody are verified. Prefer forced password reset/invitation; use a maintained password KDF supported in the target runtime, and preserve rate limiting/session revocation.
- Cache-backed sessions disappear on eviction and do not provide durable revocation/audit semantics. Store opaque hashed session tokens, expiry/revocation and rotate on password changes; use secure HttpOnly cookies, CSRF protection where cookie-authenticated, and rate limiting.
- Legacy authorization checks ownership for reports/drafts, a good invariant to retain. Repeat authorization in every API query/mutation; never trust IDs/role sent by browser.
- Parameterize SQL; never log request bodies, password material, token, or connection strings. Use least-privilege DB role, secret bindings, TLS, bounded request payloads, and generic client errors.
- Audit IP is blank in source. Only capture client address if justified and privacy-approved; protect audit rows from update/delete by application role.
- Backups: enable Neon backup/PITR according to plan, schedule encrypted exports to approved storage, define retention and restore drills, and test recovery before cutover.

## Language and document design

Use English React labels/validation/status. Keep report data language-neutral. Create a server-side Kiswahili document-template layer that maps canonical fields to the observed Swahili headings in both generators. Preserve entered narratives byte-for-byte (after safe Unicode normalization only if explicitly approved). PDF and DOCX should share one report model/template definition to prevent terminology drift. Existing DOCX source provides labels such as `Tarehe ya Kuwasilisha`, `Jumla ya Simu Zilizopokelewa`, `Simu Zilizohudumiwa`, case/status and action labels; retain exact generator labels after full final template review.

## Migration and validation risks

The Apps Script database module does not define complete source headers for all sheets. Google Sheets may have variable columns, formula cells, mixed Date/string values, blank rows, duplicate IDs, and locale/time-zone effects. User IDs are prefixed strings (`USR...`), not UUIDs. Preserve legacy IDs in `legacy_id` columns and map to UUIDs. Never infer missing facts from sheet names. Reconcile every sheet's actual header row and records before an import dry run. Preserve raw source snapshot and row numbers for traceability; never delete or edit the old spreadsheet.

## Second technical review — corrections

The first proposal's pair of cross-table `EXISTS` triggers was not concurrency-safe: under common transaction isolation, concurrent draft/report transactions could each see no competing row. `DATABASE_SCHEMA.sql` now removes those triggers and introduces a shared `report_date_claims` primary key `(user_id, report_date)`. Draft and report rows reference the same claim, and the unlinked-draft unique index excludes shift. Concurrent claims race on a single unique key; the loser must reuse/lock the existing claim or return a conflict. Do not allow code paths that insert draft/report rows without first claiming the date.

Lifecycle states, admin approval, revisions, original-version retention, independent aggregation, 1–7 inclusive date periods and migration-blocking constraints are documented in `DATABASE_DESIGN.md`. The schema was inspected as text only; it has not been parser-validated by executing SQL and is not implementation-ready. Runtime role/state authorization still needs protected transaction routines and grants.

## Final blocker review

### Confirmed requirements

- A staff/date may have at most one report, independent of shift.
- STAFF reads own reports/drafts only and cannot directly mutate submitted report data.
- ADMIN can view all reports and review edit requests.
- Rejections do not alter report data or revision history; revisions must be attributable and retain original submission.
- No schema execution or app/infrastructure changes occurred.

### Recommended defaults (approval still required)

- A saved draft reserves its staff/date until submitted or explicitly archived. Unsaved browser state does not reserve.
- Keep archived claim rows permanently; active partial unique index excludes archived rows. Archive only after grace-period review and audit.
- Use Hono `pg` transactions for orchestration, with least-privilege DB role and direct write privileges revoked where feasible. Use DB functions only if auth identity can be passed through a trusted, non-spoofable mechanism.
- Staff sees aggregate daily statistics only until multi-staff narrative access is approved.

### Textual race scenarios (not tested)

1. Two same-date draft saves: both insert the claim; unique partial index serializes. Winner inserts draft; loser locks claim and updates existing draft or returns conflict. Draft unique index is a second guard.
2. Two same-date submissions: claim unique and report unique keys serialize; loser loads existing report; no second row.
3. Draft save vs report submission: both contend on same user/date claim. If draft wins, submit must operate on that claim and transition it; if report wins, draft request reuses/returns existing report, never inserts a new independent claim.
4. Two admins: both lock request; first transitions pending; second sees non-pending and cannot decide.
5. Edit vs report operation: both lock claim/report in consistent order (claim then report then request). State check serializes writes; use retry for deadlock/serialization errors.
6. Expired edit: transaction checks database `now()` after locking request; no payload write; closes/revokes approval with audit. A stale client timestamp is not trusted.

These are intended behaviors only. No concurrency test or PostgreSQL execution has occurred.

## Final consistency corrections

- `report_drafts` now requires non-null report date and claim ID, stores active/archive state and archive timestamp, and has a partial unique index only for active drafts. Archived rows remain as history. Claim state participates in deferred composite FKs: active draft → `draft` claim; archived draft → `archived` claim; report → `consumed` claim.
- Authorized archive transaction locks draft/claim, verifies no report depends on claim, then changes both to archived. New claim/draft may then exist for same user/date. The canonical report unique `(user_id,report_date)` prevents a second submitted report permanently.
- A consumed claim cannot be released. Exactly-one dependent row is not fully declarative; transactional lifecycle routines plus reconciliation/alerts are required.
- `report_edit_drafts` stores one durable working JSON snapshot per approved request. Autosaves never update the submitted report; request/report locks serialize save vs finalization. Finalization atomically snapshots, applies edit, appends revision, closes request and returns report to submitted.
- Removed all `ON DELETE CASCADE` from report-history relationships; use RESTRICT. Ordinary application role must be denied physical deletes of submitted reports, revisions, audit, claims and request history.
- `pgcrypto` is not required; `gen_random_uuid()` is built-in on PostgreSQL 13+. Confirm Neon major version. No extension statement remains.

### Technical review status

Text review only. PostgreSQL parser validation and all race tests remain unperformed. Ready for a **separate parser-validation review in a disposable Neon branch only after business decisions and routine/grant design are approved**; not ready to execute or implement.
