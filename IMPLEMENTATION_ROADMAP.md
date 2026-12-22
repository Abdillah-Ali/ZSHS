# Implementation Roadmap

All stages are gated; current database design and schema are proposals only.

1. **Approve discovery/design** — confirm sheet headers, semantics, permissions, timezone, response-time calculation and report template; approve `DATABASE_DESIGN.md` and `DATABASE_SCHEMA.sql`.
2. **Database implementation** — review SQL in a disposable Neon branch first; apply approved migration only after review; verify constraints, indexes, least-privilege role and restore plan.
3. **Authentication/authorization** — implement secure password KDF/session lifecycle/rate limiting; STAFF/ADMIN middleware; ownership checks and audit events; tests for horizontal/vertical access.
4. **Backend API** — users/shifts, drafts, report CRUD/submission, edit-request workflow, read-only ADMIN reporting and consolidation; parameterized queries and transactional date uniqueness.
5. **English React UI** — replace starter screen with login, role dashboards, English report form, drafts/autosave, history, admin account/shift controls, approval queue; responsive layouts and accessible validation.
6. **Kiswahili PDF/DOCX** — define one approved document model and templates from existing Apps Script generation logic; keep UI English and staff narratives unchanged; verify both formats and totals.
7. **R2 integration** — only if approved/needed for generated files; define object access, lifecycle, retention and authorization; keep credentials private.
8. **Migration rehearsal** — inventory and export Sheets; build dry-run import, reconciliation/quarantine, historical document comparison and rollback; no live data migration until separate approval.
9. **Testing/security** — unit, integration, role matrix, report-date race/uniqueness, migration reconciliation, accessibility, performance, secrets/log review, backup/restore and incident readiness.
10. **Deployment/cutover** — separate explicit approval; deploy to staging first, monitor, validate, then controlled production release. Keep legacy source intact through agreed rollback period.

Dependencies: stage 1 precedes schema application; auth and schema precede APIs; APIs precede integrated UI; report data/API precedes document generation; stable tested system precedes migration rehearsal/cutover. R2 is optional and should not block core reporting unless file retention needs require it.
1. Database design and DDL have undergone a second technical review, including state lifecycle, concurrency, revision traceability, consolidation, constraints and syntax ordering. Schema remains a proposal, not ready to apply.
2. Before implementation approval, review transaction routines/grants for claim creation, submit, edit request/decision, controlled edit and resubmission; test simultaneous same-date requests and immutable revision preservation.
3. Complete source-header inventory and resolve migration constraint conflicts; then parser-test/apply only in an approved disposable Neon branch (not production).

## Final blocker gate

Do not start schema implementation until (a) remaining lifecycle/access decisions in `OPEN_QUESTIONS.md` are approved, (b) exact protected transaction operations and DB grants are designed, including approved-edit working autosaves and immutable finalization, (c) historical conflicts are mapped to quarantine resolution, and (d) Neon PostgreSQL version is confirmed. Then parser-validate in a disposable branch and run concurrent session tests for all six documented races. Textual review alone is not concurrency certification. Only after those gates may the schema be presented for implementation approval.

## Final schema consistency gate

Implementation remains blocked. Before any schema application, approve archive/expiry and edit-window policies; define trusted Hono transaction routines and least-privilege grants; add and review relation-consistency constraints where needed; and verify Neon PostgreSQL version. After those gates, a separate parser-validation review may run in a disposable Neon branch. Parser validation is not application approval. Concurrent transaction tests are a distinct later gate and have not been performed.

## Implementation is still gated

The parser-validation stage is a review-only action in a disposable Neon branch, not permission to create production tables. It may be scheduled as a separate review after remaining business decisions and SQL candidate freeze. Do not apply the schema or start feature implementation until protected transaction/grant design and explicit owner approval are complete. No concurrency guarantee is certified by this document.
