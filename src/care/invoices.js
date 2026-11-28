import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require(["node", "sqlite"].join(":"));
import { MEMBERS, panelBySku } from "./catalog.js";
import { quoteVisit } from "./money.js";

const migrationSql = readFileSync(new URL("../../db/migrations/002_care_ledger.sql", import.meta.url), "utf8");

let db;

function configuredAccess() {
  const raw = process.env.CARE_MEMBER_ACCESS ?? "";
  const codes = new Map();
  for (const part of raw.split(",")) {
    const splitAt = part.indexOf("=");
    if (splitAt <= 0) continue;
    codes.set(part.slice(0, splitAt), part.slice(splitAt + 1));
  }
  return codes;
}

function openDatabase() {
  const location = process.env.CARE_LEDGER_DB || ":memory:";
  if (location !== ":memory:") mkdirSync(dirname(location), { recursive: true });
  const next = new DatabaseSync(location);
  next.exec("PRAGMA foreign_keys = ON");
  const ready = next.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'invoices'").get();
  if (!ready) next.exec(migrationSql);
  const insertMember = next.prepare("INSERT OR IGNORE INTO members (id, email) VALUES (?, ?)");
  for (const member of MEMBERS) insertMember.run(member.id, member.email);
  return next;
}

function database() {
  if (!db) db = openDatabase();
  return db;
}

export function resetInvoices() {
  if (db) db.close();
  db = null;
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

function payloadHash(memberId, note, lines) {
  const normalized = {
    memberId,
    note,
    lines: lines
      .map((line) => ({ sku: line.sku, quantity: line.quantity }))
      .sort((left, right) => left.sku.localeCompare(right.sku)),
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

function readInvoice(ledger, invoiceId) {
  const header = ledger.prepare(`
    SELECT id, member_id AS memberId, subtotal_paise AS subtotalPaise, tax_paise AS taxPaise,
           total_paise AS totalPaise, note
    FROM invoices WHERE id = ?
  `).get(invoiceId);
  if (!header) return null;
  const lines = ledger.prepare(`
    SELECT id, sku, quantity, price_paise AS pricePaise
    FROM invoice_lines WHERE invoice_id = ? ORDER BY id
  `).all(invoiceId).map((line) => ({ ...line }));
  return { ...header, lines };
}

export function invoicesForMember(memberId) {
  const ledger = database();
  const headers = ledger.prepare(`
    SELECT id FROM invoices WHERE member_id = ? ORDER BY id
  `).all(memberId);
  return headers.map((row) => readInvoice(ledger, row.id));
}

function priceLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { error: { status: 400, body: { message: "lines are required" } } };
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

/**
 * Record a quote in the SQL ledger. Callers must already be authorized.
 * @param {object} input
 * @returns {{ status: number, body: { id?: string, amount?: number, message?: string } }}
 */
export function createInvoice(input) {
  const priced = priceLines(input?.lines);
  if (priced.error) return priced.error;

  let quote;
  try {
    quote = quoteVisit(priced.priced);
  } catch {
    return { status: 400, body: { message: "Quote is not a whole number of paise" } };
  }

  const note = typeof input.note === "string" ? input.note : "";
  const requestId = typeof input.clientRequestId === "string" ? input.clientRequestId : "";
  const hash = payloadHash(input.memberId, note, priced.priced);
  const ledger = database();

  const existing = requestId
    ? ledger.prepare(`
        SELECT invoice_id AS invoiceId, payload_hash AS payloadHash
        FROM invoice_requests WHERE member_id = ? AND client_request_id = ?
      `).get(input.memberId, requestId)
    : undefined;
  if (existing) {
    if (existing.payloadHash !== hash) {
      return { status: 409, body: { message: "This request id was already used for a different quote" } };
    }
    const invoice = readInvoice(ledger, existing.invoiceId);
    return { status: 200, body: { id: invoice.id, amount: invoice.totalPaise } };
  }

  const id = randomUUID();
  ledger.exec("BEGIN");
  try {
    ledger.prepare(`
      INSERT INTO invoices (id, member_id, subtotal_paise, tax_paise, total_paise, note)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, input.memberId, quote.subtotalPaise, quote.taxPaise, quote.totalPaise, note);
    const insertLine = ledger.prepare(`
      INSERT INTO invoice_lines (id, invoice_id, sku, quantity, price_paise)
      VALUES (?, ?, ?, ?, ?)
    `);
    priced.priced.forEach((line, index) => {
      insertLine.run(`${id}:${index + 1}`, id, line.sku, line.quantity, line.pricePaise);
    });
    if (requestId) {
      ledger.prepare(`
        INSERT INTO invoice_requests (member_id, client_request_id, payload_hash, invoice_id)
        VALUES (?, ?, ?, ?)
      `).run(input.memberId, requestId, hash, id);
    }
    ledger.exec("COMMIT");
  } catch (error) {
    ledger.exec("ROLLBACK");
    throw error;
  }

  return { status: 201, body: { id, amount: quote.totalPaise } };
}

export function handleInvoiceRequest({ method, memberId, accessCode, body }) {
  if (method === "GET") {
    const denied = authorize(memberId ?? "", accessCode ?? "");
    if (denied) return denied;
    return { status: 200, body: { invoices: invoicesForMember(memberId) } };
  }
  if (method === "POST") {
    const payload = body ?? {};
    const denied = authorize(payload.memberId, accessCode ?? payload.accessCode ?? "");
    if (denied) return denied;
    return createInvoice(payload);
  }
  return { status: 405, body: { message: "Method not allowed" } };
}
