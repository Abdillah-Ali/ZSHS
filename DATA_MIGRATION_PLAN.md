# Data Migration Plan — Review Only

No migration is authorized or performed. Keep the Google spreadsheet read-only and available until acceptance and rollback window close.

## Inventory and source-to-target mapping

The database helper names 14 sheets but only defines exact headers for newly created `DraftReports`. It dynamically uses row 1 as headers elsewhere. The mapping below is therefore based on properties actually read/written in supplied code. Before building a loader, export each sheet's literal header row and reconcile unrecognized/extra columns; do not discard them.

| Google Sheet | Observed source fields/columns from code | Proposed target |
|---|---|---|
| Users | `UserID`, `FullName`, `Username`, `PasswordHash`, `PasswordSalt`, `Role`, `Department`, `IsActive`, `AssignedShiftID` (setup adds the latter), `CreatedAt`, `LastLogin`; possible other columns not exposed | `users.legacy_user_id`, `full_name`, `username`, normalized username, password metadata only if safe, role, department, active, `shifts` mapping, timestamps. Preserve all unknowns in controlled import archive. |
| ShiftReports | `ShiftReportID`, `ReportDate`, `WeekNumber`, `PeriodStart`, `PeriodEnd`, `ShiftName`, `SubmittedBy`, `SubmissionDate`, `ReportStatus`, `GeneralComments`, `Conclusion`, prepared/supervisor name/signature/date/comments, `CreatedAt`, `UpdatedAt` | `shift_reports` fields; `SubmittedBy` maps via legacy user ID; `ShiftName` via confirmed setting/legacy mapping; status translated to controlled enum with raw status retained in import audit if unknown. |
| CallStatistics | `StatisticsID`, `ShiftReportID`, `TotalIncomingCalls`, `TotalHandledCalls`, `TotalMissedCalls`, `TotalDisconnectedCalls`, `TotalCallbacks`, `TotalFullyResolvedCalls`, `AverageResponseTime`, `TargetResponseTime`, `ResponseTimeUnit`, `ResponseTimeAssessment`, `AdditionalComments`, `CreatedAt` | `call_statistics`; `StatisticsID` to legacy ID and report FK. |
| MissedCallFollowUp | `FollowUpID`, `ShiftReportID`, `FollowUpDate`, `TotalCallsFollowedUp`, `CustomersReached`, `CustomersNotReached`, `CustomerReference`, `FollowUpStatus`, `ActionTaken`, `AdditionalNotes`, `CreatedAt` | `missed_call_followups`, direct field mapping. |
| Challenges | `ChallengeID`, `ShiftReportID`, `ChallengeType`, `ChallengeDescription`, `ChallengeSource`, `ImpactOnService`, `ActionTaken`, `Recommendation`, `CreatedAt` | `challenges`, direct mapping. |
| Complaints | `ComplaintID`, `ShiftReportID`, `Category`, `Description`, `NumberOfCustomers`, `ActionTaken`, `AdditionalNotes`, `CreatedAt` | `complaints`, direct mapping. |
| Cases | `CaseID`, `ShiftReportID`, `CaseReference`, `CaseDescription`, `CaseCategory`, `DepartmentReferred`, `SubmissionDate`, `CaseStatus`, `ResolutionDetails`, `FeedbackStatus`, `CaseCount`, `CreatedAt`, `UpdatedAt` | `cases`, direct mapping. Five summary statuses are written as separate rows; preserve zero/missing distinction and raw text. |
| FAQs | `FAQID`, `ShiftReportID`, `Question`, `NumberOfCustomers`, `UnderstandingChallenge`, `ImprovementRecommendation`, `IsRecurringChallenge`, `RecurringChallengeDetails`, `CreatedAt` | `faqs`, direct mapping. |
| ActionPoints | `ActionPointID`, `ShiftReportID`, `Matter`, `RecommendedAction`, `ImplementationPeriod`, `ResponsibleDepartment`, `ActionStatus`, `AdditionalNotes`, `CreatedAt`, `UpdatedAt` | `action_points`, direct mapping. |
| DailyReports | Observed generated fields: `DailyReportID`, `ReportDate`, six call totals, `AverageResponseTime`, `ConsolidatedChallenges`, `ConsolidatedComplaints`, `ConsolidatedCases`, `ConsolidatedFAQs`, `ConsolidatedRecommendations`, `ConsolidatedActionPoints`, `Conclusion`, `ReportStatus`, `GeneratedAt`, `GeneratedBy`; inspect exact full payload/headers | `daily_reports.snapshot` JSONB and indexed date/status/generated metadata; retain exact legacy values rather than recompute historical snapshots. |
| WeeklyReports | Sheet is named and referenced in setup, but reviewed Apps Script does not establish exact columns/writes. | `weekly_reports.legacy_payload` JSONB plus dates when safely identified; obtain actual header row before mapping. |
| AuditLogs | `LogID`, `UserID`, `Username`, `Action`, `Description`, `RelatedRecordID`, `IPAddress`, `Timestamp` | `audit_logs`; map actor when possible, retain legacy username/IDs, timestamp as source-local with timezone unresolved, IP only if valid. |
| Settings | `SettingName`, `SettingValue`, `IsActive`, and update metadata used in admin configuration | Shift rows to `shifts` after parsing JSON; other settings to `system_settings`. Preserve raw value on parse/validation failure. |
| DraftReports | Exact headers: `DraftReportID`, `UserID`, `RelatedReportID`, `ReportDate`, `ShiftName`, `DraftData`, `CreatedAt`, `UpdatedAt` | `report_drafts`; JSON parse `DraftData` only when valid, preserve original text in staged archive on invalid JSON; map IDs and shift. |

## Migration sequence

1. Obtain authorized, timestamped, read-only exports of every sheet and its header row; preserve an untouched encrypted source snapshot and row numbers.
2. Profile row counts, duplicate/blank IDs, formulas, mixed types, dates, unknown headers, invalid statuses, missing references, and PII. Produce a report before load.
3. Create a staging representation outside production tables, preserving source sheet, row number, raw row JSON and source spreadsheet timezone. No production writes until design approval.
4. Load shifts/settings and users into ID crosswalks; preserve legacy string IDs. Resolve duplicate usernames, missing roles/shift assignments and invalid accounts manually.
5. Load reports, then child rows; keep original values and map legacy statuses. Import daily/weekly report snapshots as historical artifacts.
6. Import drafts separately; enforce ownership and 100,000-character constraint, flag oversized or malformed drafts rather than truncate.
7. Import audit records last; preserve actor labels even when a user is absent. Never import tokens, Apps Script cache sessions, or plaintext credentials.
8. Run dry-run reconciliation: per-sheet row counts, rejected/quarantined rows, FK coverage, unique username/report-date conflicts, child cardinality, totals, date extrema, and sampled report/document comparisons.
9. Freeze the legacy sheet for final delta or use a carefully scheduled final snapshot; compare counts/checksums; obtain acceptance.
10. Cut over only after restore rehearsal. Keep source unchanged and define rollback to legacy application; do not dual-write without an approved consistency design.

## Authentication migration

Legacy uses custom PBKDF2-HMAC-SHA256 (120,000 iterations), per-user salt and a Script Properties pepper. Its derived format/pepper and target-runtime compatibility need verification. Default plan: do not migrate hashes; create inactive/invitation-required accounts and require secure reset. If hash migration is proposed, test equivalence with a controlled sample and migrate only with pepper safely escrowed, never expose it or copy it into logs. Existing six-hour sessions/rate-limit counters are ephemeral and should not be migrated.

## Validation and rollback

Maintain immutable source snapshot, mapping version, run ID, row-level outcome and sanitized error code. Require exact expected-vs-loaded counts per source; zero unreviewed FK failures; all target uniqueness conflicts resolved; numeric values within checks; sampled Kiswahili PDFs/DOCX compared against legacy templates. Backup/PITR and restore drills must be proven. Rollback means stop new writes and return to the unchanged legacy system; retain new database snapshot for investigation, never overwrite Sheets.

## Second review additions

- Dated draft/report creation must first claim `(user_id, report_date)` in `report_date_claims`; its primary key handles concurrent attempts. Reuse/lock existing claim to update a draft or submit; never insert a second identity. Draft uniqueness is independent of shift.
- The prior cross-table `EXISTS` triggers were removed as race-prone.
- Historical duplicate user/date reports, duplicate usernames/daily snapshots, staff without shifts, invalid numbers/statuses, orphan children, invalid IPs and malformed draft JSON may fail constraints. Quarantine and resolve under documented authority; never silently drop or coerce.
- Preserve report fields not normalized in the initial mapping in `shift_reports` and child tables as listed in the source-specific mapping. Header exports remain mandatory to find extra/custom columns.
