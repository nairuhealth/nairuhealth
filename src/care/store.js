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
  return invoices.filter((row) => row.member_id === memberId);
}

export function loadVisitDetail(memberId) {
  return invoicesForMember(memberId).map((header) => ({
    ...rowToInvoice(header),
    lines: linesByVisit.get(header.id) ?? [],
  }));
}

export function rowToInvoice(row) {
  return {
    id: row.id,
    memberId: row.member_id,
    balance: row.balance,
    note: row.note,
  };
}

export function describeStore() {
  return "care-ledger";
}
