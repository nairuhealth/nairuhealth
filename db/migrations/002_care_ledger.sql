CREATE TABLE members (
  id TEXT PRIMARY KEY,
  email TEXT
);

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  member_id TEXT,
  balance NUMERIC,
  note TEXT
);

CREATE TABLE invoice_lines (
  id TEXT PRIMARY KEY,
  invoice_id TEXT,
  sku TEXT,
  quantity NUMERIC
);
