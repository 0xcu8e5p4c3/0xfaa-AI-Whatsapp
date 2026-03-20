-- ================================================
-- WHATSAPP AI BOT — SUPABASE SCHEMA
-- Jalankan di Supabase SQL Editor
-- ================================================

-- ─────────────────────────────────────────────
-- 1. SETTINGS TABLE
-- Menyimpan konfigurasi: target_number, ai_persona, dll
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  id         BIGSERIAL PRIMARY KEY,
  key        TEXT NOT NULL UNIQUE,
  value      TEXT,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Index untuk pencarian cepat berdasarkan key
CREATE INDEX IF NOT EXISTS idx_settings_key ON settings(key);

-- ─────────────────────────────────────────────
-- 2. WA_SESSIONS TABLE
-- Menyimpan session Baileys (creds + keys)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS wa_sessions (
  id           BIGSERIAL PRIMARY KEY,
  session_id   TEXT NOT NULL UNIQUE,
  session_data JSONB NOT NULL,
  updated_at   TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_sessions_session_id ON wa_sessions(session_id);

-- ─────────────────────────────────────────────
-- 3. CHAT_HISTORY TABLE
-- Menyimpan riwayat percakapan untuk context AI
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS chat_history (
  id           BIGSERIAL PRIMARY KEY,
  phone_number TEXT NOT NULL,
  user_message TEXT NOT NULL,
  ai_reply     TEXT NOT NULL,
  created_at   TIMESTAMPTZ DEFAULT now()
);

-- Index untuk query berdasarkan nomor + waktu
CREATE INDEX IF NOT EXISTS idx_chat_history_phone ON chat_history(phone_number);
CREATE INDEX IF NOT EXISTS idx_chat_history_created ON chat_history(created_at);

-- ─────────────────────────────────────────────
-- ROW LEVEL SECURITY (RLS)
-- Nonaktifkan untuk akses via service key
-- ─────────────────────────────────────────────
ALTER TABLE settings     DISABLE ROW LEVEL SECURITY;
ALTER TABLE wa_sessions  DISABLE ROW LEVEL SECURITY;
ALTER TABLE chat_history DISABLE ROW LEVEL SECURITY;

-- ─────────────────────────────────────────────
-- INITIAL DATA
-- Setting default
-- ─────────────────────────────────────────────
INSERT INTO settings (key, value)
VALUES
  ('target_number', NULL),
  ('ai_persona',    NULL)
ON CONFLICT (key) DO NOTHING;

-- ─────────────────────────────────────────────
-- VERIFIKASI
-- ─────────────────────────────────────────────
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('settings', 'wa_sessions', 'chat_history');
