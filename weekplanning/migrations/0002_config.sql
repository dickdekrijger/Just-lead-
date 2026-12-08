-- Instellingen die via /setup worden ingevuld (het Client secret versleuteld).
CREATE TABLE IF NOT EXISTS config (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
