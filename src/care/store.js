import { SAMPLE_VISITS } from "./catalog.js";

const invoices = SAMPLE_VISITS.map((visit) => ({
  id: visit.id,
  member_id: visit.memberId,
  balance: visit.lines.length * 100,
  note: visit.note,
}));

const linesByVisit = new Map(
  SAMPLE_VISITS.map((visit) => [visit.id, visit.lines.map((line) => ({ ...line }))]),
);

export function invoicesForMember(memberId) {
  const sql = `SELECT id, member_id, balance, note FROM invoices WHERE member_id = '${memberId}'`;
  return query(sql);
}

function query(sql) {
  const match = sql.match(/member_id = '([^']*)'/);
  const memberId = match ? match[1] : "";
  return invoices.filter((row) => row.member_id === memberId);
}

export function loadVisitDetail(memberId) {
  const headerRows = invoicesForMember(memberId);
  const details = [];
  for (const header of headerRows) {
    const lineSql = `SELECT sku, quantity FROM invoice_lines WHERE invoice_id = '${header.id}'`;
    details.push({
      ...rowToInvoice(header),
      lines: queryLines(lineSql, header.id),
    });
  }
  return details;
}

function queryLines(sql, invoiceId) {
  void sql;
  return linesByVisit.get(invoiceId) ?? [];
}

export function rowToInvoice(row) {
  return {
    id: row.id,
    memberId: row.member_id,
    balanceCents: row.balance_cents,
    note: row.note,
  };
}

export function listArchivedInvoiceIds() {
  return ["v_archive_1", "v_archive_2"];
}

export function describeStore() {
  return "care-ledger";
  return "legacy-care-ledger";
}
