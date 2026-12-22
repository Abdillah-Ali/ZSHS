-- ZHSF proposed schema. REVIEW ONLY: do not execute until approved.
BEGIN;
-- gen_random_uuid() is built into supported PostgreSQL versions (13+); Neon
-- version must still be checked before parser validation. No extension needed.

CREATE TABLE shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_shift_id text UNIQUE,
  name text NOT NULL,
  starts_at_local time NOT NULL,
  ends_at_local time NOT NULL,
  timezone_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (name <> '')
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_user_id text UNIQUE,
  username text NOT NULL,
  username_normalized text NOT NULL UNIQUE,
  full_name text NOT NULL,
  department text,
  role text NOT NULL CHECK (role IN ('ADMIN','STAFF')),
  assigned_shift_id uuid REFERENCES shifts(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  password_hash text,
  password_hash_scheme text,
  password_changed_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (role <> 'STAFF' OR assigned_shift_id IS NOT NULL)
);
CREATE INDEX users_active_role_idx ON users(role,is_active);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(expires_at>created_at)
);
CREATE INDEX auth_sessions_user_expiry_idx ON auth_sessions(user_id,expires_at) WHERE revoked_at IS NULL;
CREATE TABLE auth_login_attempts (
  username_key text PRIMARY KEY,
  failed_count integer NOT NULL DEFAULT 0 CHECK(failed_count>=0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE report_date_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  report_date date NOT NULL,
  state text NOT NULL CHECK(state IN ('draft','consumed','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  UNIQUE(id,user_id,report_date,state),
  CHECK ((state='archived') = (archived_at IS NOT NULL))
);
CREATE UNIQUE INDEX one_active_date_claim ON report_date_claims(user_id,report_date) WHERE state IN ('draft','consumed');
CREATE INDEX report_claims_recovery_idx ON report_date_claims(state,updated_at);

CREATE TABLE shift_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_report_id text UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  shift_id uuid NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
  report_date date NOT NULL,
  claim_id uuid NOT NULL UNIQUE,
  claim_state text NOT NULL DEFAULT 'consumed' CHECK(claim_state='consumed'),
  legacy_week_number integer,
  legacy_period_start date,
  legacy_period_end date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','edit_open','withdrawn')),
  submission_at timestamptz,
  general_comments text,
  conclusion text,
  prepared_by_name text,
  prepared_by_signature text,
  prepared_date date,
  supervisor_name text,
  supervisor_comments text,
  supervisor_signature text,
  supervisor_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,report_date),
  FOREIGN KEY(claim_id,user_id,report_date,claim_state) REFERENCES report_date_claims(id,user_id,report_date,state) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  CHECK (legacy_period_end IS NULL OR legacy_period_start IS NULL OR legacy_period_end >= legacy_period_start),
  CHECK ((status IN ('submitted','edit_open') AND submission_at IS NOT NULL) OR status IN ('draft','withdrawn'))
);
CREATE INDEX shift_reports_date_status_idx ON shift_reports(report_date,status);
CREATE INDEX shift_reports_user_date_idx ON shift_reports(user_id,report_date DESC);

CREATE TABLE call_statistics (
  shift_report_id uuid PRIMARY KEY REFERENCES shift_reports(id) ON DELETE RESTRICT,
  total_incoming_calls bigint NOT NULL DEFAULT 0 CHECK(total_incoming_calls>=0),
  total_handled_calls bigint NOT NULL DEFAULT 0 CHECK(total_handled_calls>=0),
  total_missed_calls bigint NOT NULL DEFAULT 0 CHECK(total_missed_calls>=0),
  total_disconnected_calls bigint NOT NULL DEFAULT 0 CHECK(total_disconnected_calls>=0),
  total_callbacks bigint NOT NULL DEFAULT 0 CHECK(total_callbacks>=0),
  total_fully_resolved_calls bigint NOT NULL DEFAULT 0 CHECK(total_fully_resolved_calls>=0),
  average_response_time numeric(14,3) CHECK(average_response_time>=0),
  target_response_time numeric(14,3) CHECK(target_response_time>=0),
  response_time_unit text,
  response_time_assessment text,
  additional_comments text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE missed_call_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_followup_id text UNIQUE,
  shift_report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  follow_up_date date, total_calls_followed_up bigint NOT NULL DEFAULT 0 CHECK(total_calls_followed_up>=0),
  customers_reached bigint NOT NULL DEFAULT 0 CHECK(customers_reached>=0),
  customers_not_reached bigint NOT NULL DEFAULT 0 CHECK(customers_not_reached>=0),
  customer_reference text, follow_up_status text, action_taken text, additional_notes text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX missed_followups_report_idx ON missed_call_followups(shift_report_id);

CREATE TABLE challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_challenge_id text UNIQUE,
  shift_report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  challenge_type text, challenge_description text, challenge_source text, impact_on_service text,
  action_taken text, recommendation text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX challenges_report_idx ON challenges(shift_report_id);
CREATE TABLE complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_complaint_id text UNIQUE,
  shift_report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  category text, description text, number_of_customers bigint NOT NULL DEFAULT 0 CHECK(number_of_customers>=0),
  action_taken text, additional_notes text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX complaints_report_idx ON complaints(shift_report_id);
CREATE TABLE cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_case_id text UNIQUE,
  shift_report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  case_reference text, case_description text, case_category text, department_referred text,
  submission_date date, case_status text, resolution_details text, feedback_status text,
  case_count bigint NOT NULL DEFAULT 1 CHECK(case_count>=0), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cases_report_status_idx ON cases(shift_report_id,case_status);
CREATE TABLE faqs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_faq_id text UNIQUE,
  shift_report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  question text, number_of_customers bigint NOT NULL DEFAULT 0 CHECK(number_of_customers>=0),
  understanding_challenge text, improvement_recommendation text,
  is_recurring_challenge boolean NOT NULL DEFAULT false, recurring_challenge_details text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX faqs_report_idx ON faqs(shift_report_id);
CREATE TABLE action_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_action_point_id text UNIQUE,
  shift_report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  matter text, recommended_action text, implementation_period text, responsible_department text,
  action_status text, additional_notes text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX action_points_report_idx ON action_points(shift_report_id);

CREATE TABLE report_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_draft_id text UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  related_report_id uuid REFERENCES shift_reports(id) ON DELETE RESTRICT,
  claim_id uuid NOT NULL UNIQUE,
  claim_state text NOT NULL DEFAULT 'draft' CHECK(claim_state IN ('draft','archived')),
  state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','archived')),
  archived_at timestamptz,
  report_date date NOT NULL, shift_id uuid NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
  draft_data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (octet_length(draft_data::text) <= 100000),
  CHECK ((state='archived') = (archived_at IS NOT NULL)),
  CHECK ((state='active' AND claim_state='draft') OR (state='archived' AND claim_state='archived'))
);
ALTER TABLE report_drafts ADD CONSTRAINT report_drafts_claim_fk
  FOREIGN KEY(claim_id,user_id,report_date,claim_state) REFERENCES report_date_claims(id,user_id,report_date,state) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
CREATE UNIQUE INDEX one_active_unlinked_draft_per_user_day ON report_drafts(user_id,report_date) WHERE related_report_id IS NULL AND state='active';
CREATE UNIQUE INDEX one_active_draft_per_related_report ON report_drafts(user_id,related_report_id) WHERE related_report_id IS NOT NULL AND state='active';
CREATE INDEX report_drafts_owner_updated_idx ON report_drafts(user_id,updated_at DESC);

CREATE TABLE report_edit_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_request_id text UNIQUE,
  report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK(length(trim(reason))>0), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled','expired','revoked','completed')),
  requested_at timestamptz NOT NULL DEFAULT now(), reviewed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  decision_at timestamptz, decision_reason text, approved_until timestamptz,
  UNIQUE(id,report_id),
  CHECK ((status='pending' AND reviewed_by IS NULL AND decision_at IS NULL) OR (status<>'pending' AND decision_at IS NOT NULL)),
  CHECK ((status='approved' AND approved_until IS NOT NULL) OR (status<>'approved' AND approved_until IS NULL))
);
CREATE UNIQUE INDEX one_pending_edit_request_per_report ON report_edit_requests(report_id) WHERE status='pending';
CREATE INDEX edit_requests_queue_idx ON report_edit_requests(status,requested_at);

CREATE TABLE report_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  revision_number integer NOT NULL CHECK(revision_number>0), actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  edit_request_id uuid REFERENCES report_edit_requests(id) ON DELETE RESTRICT,
  snapshot jsonb NOT NULL, change_reason text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(report_id,revision_number)
);
CREATE INDEX report_revisions_report_idx ON report_revisions(report_id,revision_number);

CREATE TABLE report_edit_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edit_request_id uuid NOT NULL UNIQUE REFERENCES report_edit_requests(id) ON DELETE RESTRICT,
  report_id uuid NOT NULL REFERENCES shift_reports(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  draft_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(octet_length(draft_data::text)<=100000),
  UNIQUE(id,report_id,edit_request_id)
);
ALTER TABLE report_edit_drafts ADD CONSTRAINT report_edit_drafts_request_report_fk
  FOREIGN KEY(edit_request_id,report_id) REFERENCES report_edit_requests(id,report_id) ON DELETE RESTRICT;
CREATE INDEX report_edit_drafts_owner_updated_idx ON report_edit_drafts(user_id,updated_at DESC);

CREATE TABLE daily_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_daily_report_id text UNIQUE,
  report_date date NOT NULL UNIQUE, status text, generated_at timestamptz, generated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE weekly_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_weekly_report_id text UNIQUE,
  period_start date, period_end date, legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz, updated_at timestamptz,
  CHECK(period_end IS NULL OR period_start IS NULL OR period_end>=period_start)
);
CREATE INDEX weekly_reports_period_idx ON weekly_reports(period_start,period_end);
CREATE TABLE system_settings (
  setting_key text PRIMARY KEY, setting_value jsonb, is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), legacy_log_id text UNIQUE,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL, legacy_username text,
  action text NOT NULL, description text, related_record_type text, related_record_id uuid,
  legacy_related_record_id text, ip_address inet, metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_time_idx ON audit_logs(occurred_at DESC);
CREATE INDEX audit_logs_actor_time_idx ON audit_logs(actor_user_id,occurred_at DESC);

-- No cross-table EXISTS triggers: unsafe under concurrent snapshots. Claims
-- are permanent lifecycle records; archived claims free the partial unique
-- active key without erasing history. Submission links a report to same claim.
COMMIT;

