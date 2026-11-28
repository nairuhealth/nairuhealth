import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { MEMBERS, panelBySku } from "./catalog.js";
import { MIGRATION_SQL, MIGRATION_VERSION } from "./migrationSql.js";
import { quoteVisit } from "./money.js";

const { Pool } = pg;

pg.types.setTypeParser(20, (value) => Number(value));

const SQL = {
  bootstrap: `CREATE TABLE IF NOT EXISTS schema_migrations (
    version integer PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`,
  lock: "SELECT pg_advisory_xact_lock($1)",
  migrationVersion: "SELECT version FROM schema_migrations WHERE version = $1",
  insertVersion: "INSERT INTO schema_migrations (version) VALUES ($1)",
  insertMember: "INSERT INTO members (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
  findRequest: `SELECT invoice_id, payload_hash FROM invoice_requests
    WHERE member_id = $1 AND client_request_id = $2 FOR UPDATE`,
  insertInvoice: `INSERT INTO invoices (id, member_id, subtotal_paise, tax_paise, total_paise, note)
    VALUES ($1, $2, $3, $4, $5, $6)`,
  insertLines: `INSERT INTO invoice_lines (id, invoice_id, sku, quantity, price_paise)
    SELECT * FROM UNNEST($1::text[], $2::text[], $3::text[], $4::bigint[], $5::bigint[])`,
  insertRequest: `INSERT INTO invoice_requests (member_id, client_request_id, payload_hash, invoice_id)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (member_id, client_request_id) DO NOTHING
    RETURNING invoice_id`,
  readInvoice: `SELECT id, member_id AS "memberId", subtotal_paise AS "subtotalPaise",
    tax_paise AS "taxPaise", total_paise AS "totalPaise", note
    FROM invoices WHERE id = $1`,
  readLines: `SELECT id, sku, quantity, price_paise AS "pricePaise"
    FROM invoice_lines WHERE invoice_id = $1 ORDER BY id`,
  listPage: `SELECT id, member_id AS "memberId", subtotal_paise AS "subtotalPaise",
    tax_paise AS "taxPaise", total_paise AS "totalPaise", note
    FROM invoices
    WHERE member_id = $1 AND id > $2
    ORDER BY id
    LIMIT $3`,
  readPageLines: `SELECT invoice_id, id, sku, quantity, price_paise AS "pricePaise"
    FROM invoice_lines
    WHERE invoice_id = ANY($1::text[])
    ORDER BY invoice_id, id`,
};

const MAX_INVOICE_LINES = 20;
const INVOICE_PAGE_SIZE = 50;

let pool;
let testClient = null;
let schemaReady = false;

function connectionLost(error) {
  if (!error) return false;
  if (error.message === "Query read timeout") return true;
  const code = String(error.code || "");
  return ["57P01", "57P02", "57P03", "08000", "08003", "08006", "ECONNRESET", "EPIPE", "ETIMEDOUT", "ENETUNREACH", "ECONNREFUSED"].includes(code);
}

export function setLedgerClientForTests(client) {
  testClient = client;
}

function configError() {
  if (!process.env.DATABASE_URL) {
    return { status: 500, body: { message: "DATABASE_URL is not configured" } };
  }
  if (!process.env.CARE_MEMBER_ACCESS) {
    return { status: 500, body: { message: "CARE_MEMBER_ACCESS is not configured" } };
  }
  return null;
}

function configuredAccess() {
  const codes = new Map();
  for (const part of (process.env.CARE_MEMBER_ACCESS ?? "").split(",")) {
    const splitAt = part.indexOf("=");
    if (splitAt > 0) codes.set(part.slice(0, splitAt), part.slice(splitAt + 1));
  }
  return codes;
}

function authorize(memberId, accessCode) {
  if (typeof memberId !== "string" || !MEMBERS.some((member) => member.id === memberId)) {
    return { status: 400, body: { message: "memberId is required" } };
  }
  const expected = configuredAccess().get(memberId);
  if (!expected || accessCode !== expected) {
    return { status: 401, body: { message: "Ledger access was not accepted" } };
  }
  return null;
}

function dropPool(active) {
  schemaReady = false;
  if (pool === active) pool = null;
  if (active) active.end().catch(() => {});
}

function getPool() {
  if (!pool) {
    const active = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
      query_timeout: 10000,
      statement_timeout: 10000,
    });
    active.on("error", (error) => {
      console.error("care ledger connection closed", error?.code || "unknown");
      dropPool(active);
    });
    pool = active;
  }
  return pool;
}

async function withClient(fn) {
  if (testClient) return fn(testClient);
  const active = getPool();
  let client;
  try {
    client = await active.connect();
    const result = await fn(client);
    client.release();
    client = null;
    return result;
  } catch (error) {
    if (client) client.release(connectionLost(error) ? error : undefined);
    if (connectionLost(error)) dropPool(active);
    throw error;
  }
}

async function prepareSchema() {
  if (schemaReady && !testClient) return;
  await withClient((client) => ensureSchema(client));
  if (!testClient) schemaReady = true;
}

async function ensureSchema(client) {
  await client.query("BEGIN");
  try {
    await client.query(SQL.lock, [214201]);
    await client.query(SQL.bootstrap);
    const found = await client.query(SQL.migrationVersion, [MIGRATION_VERSION]);
    if (found.rowCount === 0) {
      await client.query(MIGRATION_SQL);
      await client.query(SQL.insertVersion, [MIGRATION_VERSION]);
    }
    for (const member of MEMBERS) {
      await client.query(SQL.insertMember, [member.id, member.email]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

function payloadHash(memberId, note, lines) {
  const normalized = {
    memberId,
    note,
    lines: [...lines]
      .map((line) => ({ sku: line.sku, quantity: line.quantity }))
      .sort((left, right) => left.sku.localeCompare(right.sku)),
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

async function readInvoice(client, invoiceId) {
  const header = await client.query(SQL.readInvoice, [invoiceId]);
  if (header.rowCount === 0) return null;
  const lines = await client.query(SQL.readLines, [invoiceId]);
  return { ...header.rows[0], lines: lines.rows.map((line) => ({ ...line })) };
}

function priceLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { error: { status: 400, body: { message: "lines are required" } } };
  }
  if (lines.length > MAX_INVOICE_LINES) {
    return { error: { status: 400, body: { message: "A quote can include at most 20 lines" } } };
  }
  const priced = [];
  for (const line of lines) {
    if (!line || typeof line.sku !== "string" || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      return { error: { status: 400, body: { message: "Each line needs an integer quantity" } } };
    }
    const panel = panelBySku(line.sku);
    if (!panel || !Number.isSafeInteger(panel.pricePaise) || panel.pricePaise < 0) {
      return { error: { status: 400, body: { message: "Unknown panel" } } };
    }
    priced.push({ sku: line.sku, quantity: line.quantity, pricePaise: panel.pricePaise, panel });
  }
  return { priced };
}

async function replayRequest(client, memberId, requestId, hash) {
  const winner = await client.query(SQL.findRequest, [memberId, requestId]);
  if (winner.rowCount === 0) {
    return { status: 500, body: { message: "The invoice could not be stored" } };
  }
  if (winner.rows[0].payload_hash !== hash) {
    return { status: 409, body: { message: "This request id was already used for a different quote" } };
  }
  const invoice = await readInvoice(client, winner.rows[0].invoice_id);
  return { status: 200, body: { id: invoice.id, amount: Number(invoice.totalPaise) } };
}

async function storeInvoice(client, input, quote, priced, hash) {
  const requestId = typeof input.clientRequestId === "string" ? input.clientRequestId : "";
  const note = typeof input.note === "string" ? input.note : "";
  await client.query("BEGIN");
  try {
    if (requestId) {
      const existing = await client.query(SQL.findRequest, [input.memberId, requestId]);
      if (existing.rowCount > 0) {
        await client.query("COMMIT");
        if (existing.rows[0].payload_hash !== hash) {
          return { status: 409, body: { message: "This request id was already used for a different quote" } };
        }
        const invoice = await readInvoice(client, existing.rows[0].invoice_id);
        return { status: 200, body: { id: invoice.id, amount: Number(invoice.totalPaise) } };
      }
    }

    const id = randomUUID();
    await client.query(SQL.insertInvoice, [
      id, input.memberId, quote.subtotalPaise, quote.taxPaise, quote.totalPaise, note,
    ]);
    await client.query(SQL.insertLines, [
      priced.map((_, index) => `${id}:${index + 1}`),
      priced.map(() => id),
      priced.map((line) => line.sku),
      priced.map((line) => line.quantity),
      priced.map((line) => line.pricePaise),
    ]);
    if (requestId) {
      const inserted = await client.query(SQL.insertRequest, [input.memberId, requestId, hash, id]);
      if (inserted.rowCount === 0) {
        await client.query("ROLLBACK");
        return replayRequest(client, input.memberId, requestId, hash);
      }
    }
    await client.query("COMMIT");
    return { status: 201, body: { id, amount: quote.totalPaise } };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* the transaction is already closed */ }
    if (connectionLost(error)) throw error;
    if (error?.code === "23505" && requestId) {
      return replayRequest(client, input.memberId, requestId, hash);
    }
    return { status: 500, body: { message: "The invoice could not be stored" } };
  }
}

export async function handleInvoiceRequest({ method, memberId, accessCode, body, after }) {
  const missing = configError();
  if (missing) return missing;
  if (method === "POST" && (body == null || typeof body !== "object" || Array.isArray(body))) {
    return { status: 400, body: { message: "Invoice request was not valid JSON" } };
  }
  try {
    if (method === "GET") {
      const denied = authorize(memberId ?? "", accessCode ?? "");
      if (denied) return denied;
      await prepareSchema();
      const cursor = typeof after === "string" ? after : "";
      return await withClient(async (client) => {
        const page = await client.query(SQL.listPage, [memberId, cursor, INVOICE_PAGE_SIZE]);
        const ids = page.rows.map((row) => row.id);
        const lineRows = ids.length === 0 ? [] : (await client.query(SQL.readPageLines, [ids])).rows;
        const linesByInvoice = new Map();
        for (const line of lineRows) {
          const group = linesByInvoice.get(line.invoice_id) ?? [];
          group.push({ id: line.id, sku: line.sku, quantity: line.quantity, pricePaise: line.pricePaise });
          linesByInvoice.set(line.invoice_id, group);
        }
        const invoices = page.rows.map((row) => ({ ...row, lines: linesByInvoice.get(row.id) ?? [] }));
        return { status: 200, body: { invoices } };
      });
    }
    if (method === "POST") {
      const denied = authorize(body.memberId, accessCode ?? body.accessCode ?? "");
      if (denied) return denied;
      const priced = priceLines(body.lines);
      if (priced.error) return priced.error;
      let quote;
      try {
        quote = quoteVisit(priced.priced);
      } catch {
        return { status: 400, body: { message: "Quote is not a whole number of paise" } };
      }
      const hash = payloadHash(body.memberId, typeof body.note === "string" ? body.note : "", priced.priced);
      await prepareSchema();
      return await withClient((client) => storeInvoice(client, body, quote, priced.priced, hash));
    }
    return { status: 405, body: { message: "Method not allowed" } };
  } catch {
    return { status: 500, body: { message: "The invoice could not be stored" } };
  }
}
