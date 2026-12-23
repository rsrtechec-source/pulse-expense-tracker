CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'employee' CHECK (role IN ('admin', 'manager', 'employee', 'customer')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users
  ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'manager', 'employee', 'customer'));

CREATE TABLE IF NOT EXISTS expenses (
  id BIGSERIAL PRIMARY KEY,
  project_name VARCHAR(180) NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_type VARCHAR(40) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Other',
  description TEXT NOT NULL DEFAULT '',
  paid_by VARCHAR(160) NOT NULL,
  paid_by_consolidated VARCHAR(160) NOT NULL DEFAULT '',
  paid_for VARCHAR(160) NOT NULL,
  vendor VARCHAR(180) NOT NULL DEFAULT '',
  receipt_url TEXT,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  archived_at TIMESTAMPTZ,
  archived_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  sheets_sync_status VARCHAR(24) NOT NULL DEFAULT 'synced',
  sheets_sync_error TEXT NOT NULL DEFAULT '',
  sheets_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS paid_by_consolidated VARCHAR(160) NOT NULL DEFAULT '';
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS vendor VARCHAR(180) NOT NULL DEFAULT '';
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS archived_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS sheets_sync_status VARCHAR(24) NOT NULL DEFAULT 'synced';
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS sheets_sync_error TEXT NOT NULL DEFAULT '';
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS sheets_synced_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS receipt_files (
  id UUID PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INTEGER NOT NULL,
  data BYTEA NOT NULL,
  uploaded_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  expense_id BIGINT,
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  actor_name VARCHAR(160) NOT NULL DEFAULT '',
  action VARCHAR(32) NOT NULL,
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_project ON expenses(project_name);
CREATE INDEX IF NOT EXISTS idx_expenses_payment_type ON expenses(payment_type);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);
CREATE INDEX IF NOT EXISTS idx_expenses_created_by ON expenses(created_by);
CREATE INDEX IF NOT EXISTS idx_expenses_paid_by ON expenses(paid_by);
CREATE INDEX IF NOT EXISTS idx_expenses_paid_by_consolidated ON expenses(paid_by_consolidated);
CREATE INDEX IF NOT EXISTS idx_expenses_vendor ON expenses(vendor);
CREATE INDEX IF NOT EXISTS idx_expenses_archived ON expenses(archived_at);
CREATE INDEX IF NOT EXISTS idx_audit_expense_id ON expense_audit_logs(expense_id);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reset_token_hash ON password_reset_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_reset_user_id ON password_reset_tokens(user_id);

CREATE TABLE IF NOT EXISTS sheets_sync_queue (
  id BIGSERIAL PRIMARY KEY,
  expense_id BIGINT,
  action VARCHAR(24) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sheets_queue_retry ON sheets_sync_queue(next_retry_at);
