CREATE TABLE IF NOT EXISTS store_orders(
  order_id TEXT PRIMARY KEY,
  proof TEXT NOT NULL,
  app TEXT NOT NULL,
  mode TEXT NOT NULL,
  sku TEXT NOT NULL,
  price INTEGER NOT NULL CHECK(price > 0),
  currency TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  invoice TEXT,
  purchase TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(mode,invoice),
  UNIQUE(mode,purchase)
);
