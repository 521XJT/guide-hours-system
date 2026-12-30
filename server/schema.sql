-- 示例记忆馆讲解员学时学分统计系统（合成演示） —— SQLite 表结构
-- 合成演示数据库结构（SQLite：TEXT 存 ISO 时间，INTEGER 存布尔）

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

/* ---------------- 学期 ---------------- */
CREATE TABLE IF NOT EXISTS semesters (
  code          TEXT PRIMARY KEY,
  label         TEXT NOT NULL,
  start_date    TEXT,
  end_date      TEXT,
  is_current    INTEGER NOT NULL DEFAULT 0,
  confirmed     INTEGER NOT NULL DEFAULT 0,
  confirmed_by  TEXT,
  confirmed_at  TEXT
);

/* ---------------- 人员 ---------------- */
CREATE TABLE IF NOT EXISTS users (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  student_id          TEXT UNIQUE,
  role                TEXT NOT NULL CHECK (role IN ('guide','admin','teacher')),
  title               TEXT,
  password_hash       TEXT NOT NULL,
  training_completed  INTEGER NOT NULL DEFAULT 0,
  training_at         TEXT,
  join_semester       TEXT,
  violation_count     INTEGER NOT NULL DEFAULT 0,
  warned              INTEGER NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'active',
  created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role, status);

/* ---------------- 会话 ---------------- */
CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

/* ---------------- 值班记录 ---------------- */
CREATE TABLE IF NOT EXISTS duty_records (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL,
  semester_code  TEXT NOT NULL,
  duty_date      TEXT NOT NULL,
  check_in_at    TEXT NOT NULL,
  check_out_at   TEXT,
  minutes        INTEGER NOT NULL DEFAULT 0,
  base_hours     REAL NOT NULL DEFAULT 2,
  raw_hours      REAL NOT NULL DEFAULT 0,
  is_last_shift  INTEGER NOT NULL DEFAULT 0,
  room_cleared   INTEGER,
  is_manual      INTEGER NOT NULL DEFAULT 0,
  note           TEXT,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('active','pending','approved','rejected')),
  violation      INTEGER NOT NULL DEFAULT 0,
  reviewed_by    TEXT,
  reviewed_at    TEXT,
  review_note    TEXT,
  created_at     TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_duty_user_sem ON duty_records(user_id, semester_code);
CREATE INDEX IF NOT EXISTS idx_duty_status ON duty_records(status, semester_code);

/* ---------------- 讲解任务记录 ---------------- */
CREATE TABLE IF NOT EXISTS tour_records (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL,
  semester_code     TEXT NOT NULL,
  tour_date         TEXT NOT NULL,
  start_at          TEXT NOT NULL,
  duration_min      INTEGER NOT NULL,
  unit_name         TEXT NOT NULL,
  visitor_count     INTEGER NOT NULL DEFAULT 0,
  points            REAL NOT NULL DEFAULT 0.5,
  raw_hours         REAL NOT NULL DEFAULT 0,
  has_visitor_sign  INTEGER NOT NULL DEFAULT 0,
  note              TEXT,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  violation         INTEGER NOT NULL DEFAULT 0,
  reviewed_by       TEXT,
  reviewed_at       TEXT,
  review_note       TEXT,
  created_at        TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tour_user_sem ON tour_records(user_id, semester_code);
CREATE INDEX IF NOT EXISTS idx_tour_status ON tour_records(status, semester_code);

/* ---------------- 公益劳动活动 ---------------- */
CREATE TABLE IF NOT EXISTS labor_activities (
  id            TEXT PRIMARY KEY,
  semester_code TEXT NOT NULL,
  title         TEXT NOT NULL,
  activity_date TEXT NOT NULL,
  capacity      INTEGER NOT NULL DEFAULT 6 CHECK (capacity BETWEEN 1 AND 6),
  description   TEXT,
  closed        INTEGER NOT NULL DEFAULT 0,
  created_by    TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS labor_signups (
  id          TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  signed_at   TEXT NOT NULL,
  UNIQUE (activity_id, user_id),
  FOREIGN KEY (activity_id) REFERENCES labor_activities(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

/* ---------------- 公益劳动记录 ---------------- */
CREATE TABLE IF NOT EXISTS labor_records (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  activity_id   TEXT,
  semester_code TEXT NOT NULL,
  labor_date    TEXT NOT NULL,
  duration_min  INTEGER NOT NULL,
  hours         REAL NOT NULL DEFAULT 0,
  card_issued   INTEGER NOT NULL DEFAULT 0,
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  violation     INTEGER NOT NULL DEFAULT 0,
  reviewed_by   TEXT,
  reviewed_at   TEXT,
  review_note   TEXT,
  created_at    TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_labor_user_sem ON labor_records(user_id, semester_code);

/* ---------------- 佐证材料 ---------------- */
CREATE TABLE IF NOT EXISTS attachments (
  id          TEXT PRIMARY KEY,
  owner_type  TEXT NOT NULL CHECK (owner_type IN ('duty','tour','labor','dispute','pending')),
  owner_id    TEXT NOT NULL DEFAULT '',
  kind        TEXT NOT NULL,
  file_path   TEXT NOT NULL,
  mime        TEXT NOT NULL DEFAULT 'image/jpeg',
  size_bytes  INTEGER NOT NULL DEFAULT 0,
  sha256      TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attach_owner ON attachments(owner_type, owner_id);
CREATE INDEX IF NOT EXISTS idx_attach_uploader ON attachments(uploaded_by, owner_type);

/* ---------------- 异议与申诉 ---------------- */
CREATE TABLE IF NOT EXISTS disputes (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('objection','appeal')),
  record_type  TEXT,
  record_id    TEXT,
  submitter_id TEXT NOT NULL,
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  result       TEXT,
  result_text  TEXT,
  handle_note  TEXT,
  handled_by   TEXT,
  handled_at   TEXT,
  created_at   TEXT NOT NULL,
  FOREIGN KEY (submitter_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_disputes_status ON disputes(status, created_at);

/* ---------------- 值班排班 ---------------- */
CREATE TABLE IF NOT EXISTS shift_schedules (
  id            TEXT PRIMARY KEY,
  semester_code TEXT NOT NULL,
  duty_date     TEXT NOT NULL,
  start_time    TEXT NOT NULL,
  end_time      TEXT NOT NULL,
  user_id       TEXT,
  created_by    TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shift_user_date ON shift_schedules(user_id, duty_date);

/* ---------------- 消息 ---------------- */
CREATE TABLE IF NOT EXISTS messages (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  category   TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  link       TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_user ON messages(user_id, is_read, created_at);

/* ---------------- 操作台账 ---------------- */
CREATE TABLE IF NOT EXISTS operation_logs (
  id          TEXT PRIMARY KEY,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  detail      TEXT,
  actor_id    TEXT,
  actor_name  TEXT,
  ip          TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_time ON operation_logs(created_at DESC);

/* ---------------- 规则参数 ---------------- */
CREATE TABLE IF NOT EXISTS rule_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  label      TEXT,
  updated_by TEXT,
  updated_at TEXT
);