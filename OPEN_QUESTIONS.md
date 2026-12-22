# Open Questions Requiring Confirmation

1. **Canonical sheet headers:** Please provide a current header-only export (and preferably redacted example rows) for all 14 sheets. Apps Script dynamically reads headers; code does not declare full headers, particularly WeeklyReports and historical/extra columns.
2. **Duplicate date rule:** New rule says `UNIQUE(user_id, report_date)` while three shifts exist. Confirm each staff member is assigned exactly one shift per reporting date and that night shift is attributed to its start date. This design follows uniqueness regardless of shift.
3. **Draft reservation:** Should a saved draft reserve that user/date immediately, preventing a second draft/report, or should uniqueness apply only at submission? Proposed SQL reserves date across draft/report.
4. **Report lifecycle:** Legacy stores reports with status `IMEHIFADHIWA` on save and allows updates. Confirm exact submitted/final statuses and who may change status after edit approval.
5. **Edit approval:** Define approved edit window duration, whether one approval allows one submission or repeated saves, whether resubmission requires review, and whether admin decision reason is mandatory.
6. **ADMIN reporting access:** New requirement grants ADMIN all staff report visibility and approval; confirm whether admins can also download/export all individual reports (assumed yes only where explicitly authorized).
7. **Daily access:** Clarify which staff may view daily consolidated content and whether it may include narratives from other staff while individual reports remain restricted.
8. **Shift labels/timezone:** Confirm authoritative English UI names, official Kiswahili document labels, timezone (likely a Zanzibar/IANA zone, not assumed), overnight date attribution, and whether admins can add/rename/deactivate shifts.
9. **Response-time rollup:** Legacy averages positive shift averages equally and then daily averages equally. Confirm measurement unit and proper denominator for weighted aggregate; do not silently change historic calculations.
10. **Statistics semantics:** Confirm whether handled/missed/disconnected/callback/resolved are overlapping categories, and whether `average_response_time` can be fractional. No arithmetic equality constraints proposed.
11. **Cases:** Confirm whether the five `CaseStatus` values are exhaustive and whether `CaseCount=0` rows should be retained. The code only emits positive counts.
12. **Complaint/follow-up detail:** Current form stores one complaint narrative with customer count zero and one follow-up summary with blank reference/status/notes. Confirm intended structured multi-entry fields before redesigning UI.
13. **Document templates:** Confirm official organization wording, logo asset, sign-off roles/fields and exact Kiswahili labels. Do not invent logo/signature or translate staff narrative automatically.
14. **Historical dates/time:** Confirm Apps Script project timezone and source date conventions. `reportDate_` constructs noon-local dates; timestamps lack an explicit timezone in sheet cells.
15. **Passwords:** Confirm reset/invitation policy and whether legacy pepper is available under secure custody. Proposed default is forced reset, not hash import.
16. **Settings/weekly reports:** Provide exact non-shift Settings keys and WeeklyReports columns/calculation rules; current code does not define them sufficiently.
17. **Audit/privacy:** Confirm retention period, whether IP capture is permitted, and which actor/action fields are required. Legacy IP is blank.
18. **Signatures:** Are prepared/supervisor signature fields typed names, uploaded signatures, or formal approval? Legacy stores text only; R2 should not be assumed.
19. **Retention/deletion:** Specify account/report/draft/audit retention and legal hold rules. Proposed schema preserves historical reports and avoids cascade deletion from users.
20. **Data quality conflicts:** Decide resolution authority for duplicate IDs/usernames, orphan section rows, invalid status values, malformed JSON drafts, missing users, and report-date duplicates before migration.

## Risks needing approval

- Applying a one-report-per-user/date constraint may expose existing duplicate records; migration must quarantine/reconcile, not delete automatically.
- Legacy custom password handling is platform-specific; forced reset may require staff coordination.
- Existing unweighted response-time rollups may not represent actual service performance.
- Source Google Sheet headers and timezone have not been independently exported/verified, so the mapping is code-derived and incomplete until inventory sign-off.
- Cross-table draft/report date enforcement has concurrency complexity; application transactions and constraint tests are required before production use.
21. **Draft claim lifetime:** Does an abandoned saved draft indefinitely reserve its user/date, or may an admin/user archive it to release the claim? Unsaved browser state reserves nothing.
22. **Approved edit scope:** Confirm whether approval authorizes one save/resubmission, multiple autosaves until resubmission, and a timeout; who may withdraw an approved request.
23. **Full daily narrative visibility:** Confirm if STAFF can view a consolidated document containing other staff narratives. Safe default: ADMIN-only full consolidation until explicitly authorized.
24. **Claim collision response:** On concurrent request conflict, should API return the existing draft/report for that user or a conflict response? Both are safe if no second row is created.

## Second-review blockers

- Shared date claim solves duplicate races at the DB key level only if all writes require the claim FK and transactional flow. Role/ownership/state authorization is not expressed by these DDL constraints.
- Physical report deletes must be prohibited to protect revisions/history; the current cascade child FKs are only safe under that policy.
- SQL parser/runtime execution has not been performed. A disposable-branch validation is required after design approval.
- 
25. **Abandoned draft expiry:** Approve grace period and authority for archiving a saved draft/date claim. Recommended: retain draft, then archive only through audited recovery, preserving claim history.
26. **Approved edit window:** Specify approval duration, whether admin may set a different duration, and status for expired/revoked/completed requests.
27. **Autosave retention:** Confirm whether approved edit autosaves must survive session/device changes. If yes, the proposal needs a report-edit working snapshot table keyed by report/request.
28. **Database authorization mechanism:** Approve Hono transaction orchestration with a least-privilege role/direct writes revoked, or require protected PostgreSQL functions. Worker authentication identity must be trusted and not supplied by request payload.
29. **Claim repair:** Approve operational process for dangling/stuck claims: dry-run discrepancy report, audit entry, admin sign-off, then archive or repair. No automatic claim deletion.

## Final-review technical blockers

- `report_drafts.report_date` is now NOT NULL and must reference an exact claim via composite FK; `claim_id` is required. Claim rows use state and permanent audit history; archived state releases only the partial unique active key.
- State transitions and role/owner validation still need protected procedures and grants. `report_edit_drafts` now provides persistent autosave structure, but exact relation checks remain transaction-enforced.
- Claim/report race scenarios are design reasoning, not empirically tested. Must be tested with concurrent PostgreSQL sessions in an approved disposable branch.
- `gen_random_uuid()` is built into PostgreSQL 13+, making pgcrypto unnecessary; verify Neon major version before validation.
- No parser execution took place. SQL is not ready for implementation.
30. **Archive then re-draft:** Confirm recommended behavior: archived draft/claim remain historical; a new active claim/draft may be created for that date, but any existing canonical report permanently prevents another report.
31. **Claim orphan recovery:** Approve a monitored reconciliation job that reports claim/draft/report mismatch and requires admin-approved repair; no automatic release/deletion.
32. **Edit-draft retention:** Confirm whether the working snapshot is retained as archived history after completion/revocation or deleted by a controlled retention job. Recommended: preserve metadata and final snapshot, deny ordinary deletion.
33. **Edit expiry semantics:** Confirm duration, whether expiry is materialized by a scheduled job or lazily on next locked request, and whether the user may submit an unchanged original after expiry (recommended yes; original remains submitted).

