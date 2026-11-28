export const MIGRATION_VERSION = 3;

export const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  email TEXT
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members (id),
  subtotal_paise BIGINT NOT NULL,
  tax_paise BIGINT NOT NULL,
  total_paise BIGINT NOT NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices (id),
  sku TEXT NOT NULL,
  quantity BIGINT NOT NULL,
  price_paise BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoice_requests (
  member_id TEXT NOT NULL REFERENCES members (id),
  client_request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES invoices (id),
  PRIMARY KEY (member_id, client_request_id)
);

CREATE INDEX IF NOT EXISTS invoices_member_id_idx ON invoices (member_id);
CREATE INDEX IF NOT EXISTS invoice_lines_invoice_id_idx ON invoice_lines (invoice_id);
`;
