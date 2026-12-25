-- PDP Staff Telegram bot: D1 (SQLite) schema.
-- Vaqtlar: *_at ustunlari UTC ISO-8601; work_date / for_date — Toshkent mahalliy sanasi (YYYY-MM-DD).
-- Jadval vaqtlari daqiqada (0..1439), mahalliy vaqt. days: ISO hafta kunlari, 1=Dushanba … 7=Yakshanba.

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE admins (
  telegram_id INTEGER PRIMARY KEY,
  full_name   TEXT,
  mode        TEXT NOT NULL DEFAULT 'admin',      -- admin xodim ham bo'lsa: 'admin' | 'employee' menyusi
  added_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE departments (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE schedules (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1439),
  end_min   INTEGER NOT NULL CHECK (end_min BETWEEN 0 AND 1439),  -- end <= start: tungi smena (ertasi kuni tugaydi)
  days      TEXT NOT NULL DEFAULT '1,2,3,4,5',
  active    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE employees (
  id                INTEGER PRIMARY KEY,
  code              TEXT UNIQUE,
  full_name         TEXT NOT NULL,
  phone             TEXT UNIQUE,                 -- +998XXXXXXXXX; botga kirish faqat shu raqam orqali
  position          TEXT,
  department_id     INTEGER REFERENCES departments(id),
  schedule_id       INTEGER REFERENCES schedules(id),
  telegram_id       INTEGER UNIQUE,              -- birinchi kirishda bog'lanadi; boshqa akkaunt kira olmaydi
  telegram_username TEXT,
  registered_at     TEXT,
  active            INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE attendance (
  id               INTEGER PRIMARY KEY,
  employee_id      INTEGER NOT NULL REFERENCES employees(id),
  work_date        TEXT NOT NULL,
  sched_start_min  INTEGER,                      -- kelgan paytdagi jadval (keyin jadval o'zgarsa ham tarix buzilmaydi)
  sched_end_min    INTEGER,
  check_in_at      TEXT NOT NULL,
  in_lat REAL, in_lon REAL, in_accuracy REAL, in_distance REAL,
  late_min         INTEGER NOT NULL DEFAULT 0,
  check_out_at     TEXT,
  out_lat REAL, out_lon REAL, out_accuracy REAL, out_distance REAL,
  early_leave_min  INTEGER NOT NULL DEFAULT 0,
  worked_min       INTEGER,
  missed_checkout  INTEGER NOT NULL DEFAULT 0,  -- «Ishni tugatdim» bosilmadi (smena tugagach 4 soat o'tdi)
  UNIQUE (employee_id, work_date)
);
CREATE INDEX attendance_date ON attendance(work_date);

CREATE TABLE requests (
  id          INTEGER PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  kind        TEXT NOT NULL,                     -- sick | family | late | early | other
  for_date    TEXT NOT NULL,
  reason      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected
  decided_by  INTEGER,
  decided_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX requests_date ON requests(for_date, status);

CREATE TABLE request_messages (                  -- adminlarga yuborilgan xabarlar (qaror qilingach tahrirlanadi)
  request_id INTEGER NOT NULL REFERENCES requests(id),
  chat_id    INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  PRIMARY KEY (request_id, chat_id)
);

CREATE TABLE notifications (                     -- eslatmalar bir martadan ortiq ketmasligi uchun
  employee_id INTEGER NOT NULL,
  work_date   TEXT NOT NULL,
  kind        TEXT NOT NULL,
  sent_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (employee_id, work_date, kind)
);

CREATE TABLE reports (                           -- smena boshidan 15 daqiqa keyingi hisobot (bir marta)
  work_date TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  sent_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (work_date, start_min)
);

CREATE TABLE location_attempts (                 -- har bir lokatsiya urinishi (aldashni kuzatish uchun)
  id          INTEGER PRIMARY KEY,
  telegram_id INTEGER NOT NULL,
  employee_id INTEGER,
  at          TEXT NOT NULL,
  lat REAL, lon REAL, accuracy REAL, distance REAL,
  live        INTEGER NOT NULL DEFAULT 0,          -- 0 oddiy lokatsiya, 1 jonli lokatsiya, 2 Mini App (telefon GPS)
  result      TEXT NOT NULL                      -- in | out | outside | forwarded | stale | manual | inaccurate | venue | ...
);
CREATE INDEX location_attempts_at ON location_attempts(at);

CREATE TABLE sessions (
  telegram_id INTEGER PRIMARY KEY,
  state       TEXT,
  data        TEXT,
  updated_at  TEXT NOT NULL
);

CREATE TABLE updates_seen (
  update_id INTEGER PRIMARY KEY,
  at        TEXT NOT NULL
);
