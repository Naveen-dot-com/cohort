-- Cohort — MBA Academic Portal
-- Cloudflare D1 (SQLite) Initial Schema Migration
--
-- Covers:
--   1. All entities extracted from MBA_Student_Portal_Login.html
--   2. Future-proof structural tables & nullable columns mirroring the
--      AKTU-One-View PDF layout (institutes, courses, branches, academic
--      sessions, Hindi name, gender, declaration dates, back-paper attempts,
--      grace-pass flags, MOOCs certifications, and upload history).
--
-- STRICT POLICY: Schema only. Zero PDF data is seeded in 0001_seed_html_only.sql.
-- Note: Cloudflare D1 executes migration files inside its own transaction,
-- so explicit BEGIN/COMMIT statements are intentionally omitted.

-- ---------------------------------------------------------------------------
-- 1. Institutional Hierarchy (Populated by future PDF/CSV uploads)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS institutes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  short_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS courses (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS branches (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id  INTEGER NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  code       TEXT NOT NULL,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(course_id, code)
);

CREATE TABLE IF NOT EXISTS academic_sessions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  label             TEXT NOT NULL UNIQUE,
  exam_type         TEXT NOT NULL DEFAULT 'INITIAL'
                    CHECK (exam_type IN ('INITIAL', 'REGULAR', 'CARRYOVER', 'SPECIAL')),
  semesters_covered TEXT,
  is_active         INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ---------------------------------------------------------------------------
-- 2. Curriculum: Specializations, Subjects & Syllabus Units
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS specializations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  faculty_name  TEXT,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS subjects (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  code              TEXT NOT NULL UNIQUE,
  normalized_code   TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  syllabus_title    TEXT,
  subject_type      TEXT NOT NULL CHECK (subject_type IN ('Theory', 'Practical', 'Project', 'Audit')),
  semester_number   INTEGER NOT NULL CHECK (semester_number BETWEEN 1 AND 4),
  credits           INTEGER NOT NULL DEFAULT 3,
  max_internal      INTEGER NOT NULL DEFAULT 30,
  max_external      INTEGER NOT NULL DEFAULT 70,
  max_total         INTEGER NOT NULL DEFAULT 100,
  is_compulsory     INTEGER NOT NULL DEFAULT 0 CHECK (is_compulsory IN (0, 1)),
  is_qualifying     INTEGER NOT NULL DEFAULT 0 CHECK (is_qualifying IN (0, 1)),
  specialization_id INTEGER REFERENCES specializations(id) ON DELETE SET NULL,
  display_order     INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_subjects_semester ON subjects(semester_number, display_order);
CREATE INDEX IF NOT EXISTS idx_subjects_spec ON subjects(specialization_id);

CREATE TABLE IF NOT EXISTS syllabus_units (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  unit_key   TEXT NOT NULL,
  heading    TEXT NOT NULL,
  content    TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(subject_id, unit_key)
);

CREATE INDEX IF NOT EXISTS idx_syllabus_units_subject ON syllabus_units(subject_id, sort_order);

-- ---------------------------------------------------------------------------
-- 3. Students & Specializations
--    PDF-format columns (hindi_name, gender, institute_id, course_id,
--    branch_id) remain NULL for all HTML-seeded records.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS students (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  roll_no          TEXT NOT NULL UNIQUE,
  enrollment_no    TEXT UNIQUE,
  name             TEXT NOT NULL,
  hindi_name       TEXT,
  father_name      TEXT,
  gender           TEXT CHECK (gender IS NULL OR gender IN ('M', 'F', 'O')),
  institute_id     INTEGER REFERENCES institutes(id) ON DELETE SET NULL,
  course_id        INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  branch_id        INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  admission_status TEXT NOT NULL DEFAULT 'ACTIVE'
                   CHECK (admission_status IN ('ACTIVE', 'CANCELLED', 'WITHDRAWN')),
  status_note      TEXT,
  source_page      INTEGER,
  result_status    TEXT NOT NULL DEFAULT 'PENDING'
                   CHECK (result_status IN ('PASS', 'PCP', 'PWG', 'FAIL', 'PENDING', 'CANCELLED')),
  total_marks      INTEGER,
  max_marks        INTEGER NOT NULL DEFAULT 2000,
  overall_cgpa     REAL,
  photo_data_url   TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_students_name ON students(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_students_status ON students(admission_status, result_status);
CREATE INDEX IF NOT EXISTS idx_students_total ON students(total_marks DESC);

CREATE TABLE IF NOT EXISTS student_specializations (
  student_id        INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  specialization_id INTEGER NOT NULL REFERENCES specializations(id) ON DELETE RESTRICT,
  slot_order        INTEGER NOT NULL DEFAULT 1 CHECK (slot_order IN (1, 2)),
  PRIMARY KEY (student_id, specialization_id)
);

CREATE INDEX IF NOT EXISTS idx_student_specs_spec ON student_specializations(specialization_id);

-- ---------------------------------------------------------------------------
-- 4. Academic Results (One-View Session Summary, Semester Headers, Marks, COP)
-- ---------------------------------------------------------------------------

-- Mirrors the PDF "One View Result" session banner (future multi-session imports)
CREATE TABLE IF NOT EXISTS student_session_results (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id      INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  session_id      INTEGER NOT NULL REFERENCES academic_sessions(id) ON DELETE CASCADE,
  semesters_label TEXT,
  result_status   TEXT CHECK (result_status IS NULL OR result_status IN ('PASS', 'PCP', 'PWG', 'FAIL', 'PENDING')),
  marks_obtained  INTEGER,
  max_marks       INTEGER NOT NULL DEFAULT 2000,
  cop_codes       TEXT,
  is_latest       INTEGER NOT NULL DEFAULT 1 CHECK (is_latest IN (0, 1)),
  UNIQUE(student_id, session_id)
);

-- Mirrors the PDF per-semester metadata header (declared_on is NULL in seed)
CREATE TABLE IF NOT EXISTS student_semester_results (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id         INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  session_id         INTEGER NOT NULL REFERENCES academic_sessions(id) ON DELETE CASCADE,
  semester_number    INTEGER NOT NULL CHECK (semester_number BETWEEN 1 AND 4),
  parity             TEXT NOT NULL CHECK (parity IN ('Odd', 'Even')),
  total_subjects     INTEGER NOT NULL DEFAULT 0,
  theory_subjects    INTEGER NOT NULL DEFAULT 0,
  practical_subjects INTEGER NOT NULL DEFAULT 0,
  marks_obtained     INTEGER,
  max_marks          INTEGER NOT NULL DEFAULT 1000,
  result_status      TEXT,
  sgpa               REAL,
  declared_on        TEXT,
  UNIQUE(student_id, session_id, semester_number)
);

CREATE INDEX IF NOT EXISTS idx_sem_results_student ON student_semester_results(student_id, semester_number);

-- Mirrors the PDF subject marks table (supports back paper, grace E#, ABS, attempts)
CREATE TABLE IF NOT EXISTS student_marks (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id         INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  semester_result_id INTEGER NOT NULL REFERENCES student_semester_results(id) ON DELETE CASCADE,
  subject_id         INTEGER NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  subject_type       TEXT NOT NULL CHECK (subject_type IN ('Theory', 'Practical', 'Project', 'Audit')),
  internal_marks     INTEGER,
  external_marks     INTEGER,
  total_marks        INTEGER,
  is_internal_absent INTEGER NOT NULL DEFAULT 0 CHECK (is_internal_absent IN (0, 1)),
  is_external_absent INTEGER NOT NULL DEFAULT 0 CHECK (is_external_absent IN (0, 1)),
  back_paper_marks   INTEGER,
  back_paper_code    TEXT,
  is_grace_pass      INTEGER NOT NULL DEFAULT 0 CHECK (is_grace_pass IN (0, 1)),
  grade              TEXT,
  is_cop_failed      INTEGER NOT NULL DEFAULT 0 CHECK (is_cop_failed IN (0, 1)),
  attempt_number     INTEGER NOT NULL DEFAULT 1,
  recorded_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(student_id, semester_result_id, subject_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_marks_student_sem ON student_marks(student_id, semester_result_id);
CREATE INDEX IF NOT EXISTS idx_marks_subject ON student_marks(subject_id);

-- Normalized Carry Over Papers (COP) lifecycle
CREATE TABLE IF NOT EXISTS student_carry_over_papers (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id         INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id         INTEGER NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  origin_semester    INTEGER NOT NULL CHECK (origin_semester BETWEEN 1 AND 4),
  status             TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLEARED')),
  cleared_session_id INTEGER REFERENCES academic_sessions(id) ON DELETE SET NULL,
  cleared_at         TEXT,
  UNIQUE(student_id, subject_id)
);

CREATE INDEX IF NOT EXISTS idx_cop_student ON student_carry_over_papers(student_id, status);

-- Future-proof table mirroring the PDF "MOOCs Certifications" box (0 rows seeded)
CREATE TABLE IF NOT EXISTS student_moocs_certifications (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id     INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_title   TEXT NOT NULL,
  provider       TEXT,
  course_code    TEXT,
  certificate_id TEXT,
  duration_weeks INTEGER,
  score_percent  REAL,
  completed_on   TEXT,
  credits_earned REAL,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_moocs_student ON student_moocs_certifications(student_id);

-- Future-proof audit log for PDF / CSV / JSON result batch imports (0 rows seeded)
CREATE TABLE IF NOT EXISTS schema_uploads (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id        INTEGER REFERENCES academic_sessions(id) ON DELETE SET NULL,
  source_filename   TEXT NOT NULL,
  source_type       TEXT NOT NULL CHECK (source_type IN ('PDF', 'CSV', 'JSON')),
  records_processed INTEGER NOT NULL DEFAULT 0,
  uploaded_by       TEXT NOT NULL,
  uploaded_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ---------------------------------------------------------------------------
-- 5. Authentication, Sessions, Rate Limiting & Admin Audit Trail
-- ---------------------------------------------------------------------------

-- One registered credential row per student (UNIQUE PK blocks duplicate sign-ups)
CREATE TABLE IF NOT EXISTS student_accounts (
  student_id    INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  registered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login_at TEXT,
  reset_count   INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Opaque bearer session tokens stored as SHA-256 hashes (never plaintext)
CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  role         TEXT NOT NULL CHECK (role IN ('student', 'faculty', 'admin')),
  student_id   INTEGER REFERENCES students(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_student ON sessions(student_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- Lightweight D1-backed sliding-window rate limiter for auth endpoints
CREATE TABLE IF NOT EXISTS auth_attempts (
  key               TEXT PRIMARY KEY,
  attempts          INTEGER NOT NULL DEFAULT 0,
  window_started_at INTEGER NOT NULL,
  locked_until      INTEGER NOT NULL DEFAULT 0
);

-- Institutional audit trail for registrations, logins, resets & uploads
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  action         TEXT NOT NULL,
  actor_role     TEXT NOT NULL CHECK (actor_role IN ('student', 'faculty', 'admin', 'system')),
  target_roll_no TEXT,
  details        TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs(created_at DESC);
