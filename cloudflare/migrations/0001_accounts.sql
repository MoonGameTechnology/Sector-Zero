CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  login TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE saves (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  snapshot TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE auth_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX auth_limits_expiry ON auth_limits(expires_at);

-- Keep explicit headroom in a free D1 database. Unverified registrations have no row.
CREATE TABLE storage_budget (id INTEGER PRIMARY KEY CHECK(id = 1), used_bytes INTEGER NOT NULL, max_bytes INTEGER NOT NULL);
INSERT INTO storage_budget VALUES (1, 0, 104857600);
CREATE TRIGGER accounts_capacity BEFORE INSERT ON accounts
WHEN (SELECT count(*) FROM accounts) >= 10000
BEGIN SELECT RAISE(ABORT, 'E_ACCOUNT_LIMIT'); END;
CREATE TRIGGER saves_capacity_insert BEFORE INSERT ON saves
WHEN (SELECT used_bytes + length(CAST(NEW.snapshot AS BLOB)) > max_bytes FROM storage_budget WHERE id = 1)
BEGIN SELECT RAISE(ABORT, 'E_STORAGE_LIMIT'); END;
CREATE TRIGGER saves_capacity_update BEFORE UPDATE OF snapshot ON saves
WHEN (SELECT used_bytes - length(CAST(OLD.snapshot AS BLOB)) + length(CAST(NEW.snapshot AS BLOB)) > max_bytes FROM storage_budget WHERE id = 1)
BEGIN SELECT RAISE(ABORT, 'E_STORAGE_LIMIT'); END;
CREATE TRIGGER saves_usage_insert AFTER INSERT ON saves BEGIN
  UPDATE storage_budget SET used_bytes = used_bytes + length(CAST(NEW.snapshot AS BLOB)) WHERE id = 1;
END;
CREATE TRIGGER saves_usage_update AFTER UPDATE OF snapshot ON saves BEGIN
  UPDATE storage_budget SET used_bytes = used_bytes - length(CAST(OLD.snapshot AS BLOB)) + length(CAST(NEW.snapshot AS BLOB)) WHERE id = 1;
END;
CREATE TRIGGER saves_usage_delete AFTER DELETE ON saves BEGIN
  UPDATE storage_budget SET used_bytes = used_bytes - length(CAST(OLD.snapshot AS BLOB)) WHERE id = 1;
END;
