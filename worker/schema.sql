CREATE TABLE IF NOT EXISTS clients (
  client_id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS account_reminders (
  client_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  account_name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  reminder_time TEXT NOT NULL,
  timezone TEXT NOT NULL,
  planned_on_dates TEXT NOT NULL,
  last_sent_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (client_id, account_id),
  FOREIGN KEY (client_id) REFERENCES clients(client_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_account_reminders_enabled
  ON account_reminders (enabled);
