-- Web admin panel: Telegram orqali parolsiz kirish va sessiyalar.

CREATE TABLE web_logins (
  nonce       TEXT PRIMARY KEY,                 -- brauzer yaratadi; bot /start login_<nonce> bilan tasdiqlaydi
  status      TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected | used
  telegram_id INTEGER,
  user_agent  TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE web_sessions (
  token_hash  TEXT PRIMARY KEY,                 -- SHA-256(cookie qiymati)
  telegram_id INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
