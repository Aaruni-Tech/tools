CREATE TABLE IF NOT EXISTS teleprompter_files (
  tenant TEXT NOT NULL,
  user_id TEXT NOT NULL,
  path TEXT NOT NULL,
  body TEXT NOT NULL,
  uploaded_at INTEGER NOT NULL,
  PRIMARY KEY (tenant, user_id, path)
);
CREATE TABLE IF NOT EXISTS teleprompter_settings (
  tenant TEXT NOT NULL,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (tenant, user_id)
);
