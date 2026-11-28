import { SAMPLE_VISITS, panelBySku } from "./catalog.js";
import { quoteVisit } from "./money.js";

function seedInvoice(visit) {
  const priced = visit.lines.map((line) => {
    const panel = panelBySku(line.sku);
    return {
      sku: line.sku,
      quantity: line.quantity,
      pricePaise: panel.pricePaise,
      panel,
    };
  });
  const quote = quoteVisit(priced);
  return {
    id: visit.id,
    member_id: visit.memberId,
    subtotal_paise: quote.subtotalPaise,
    tax_paise: quote.taxPaise,
    total_paise: quote.totalPaise,
    note: visit.note,
    lines: priced.map((line) => ({
      sku: line.sku,
      quantity: line.quantity,
      pricePaise: line.pricePaise,
    })),
  };
}

const invoices = SAMPLE_VISITS.map(seedInvoice);

function copyInvoice(row) {
  return {
    ...row,
    lines: row.lines.map((line) => ({ ...line })),
  };
}

export function invoicesForMember(memberId) {
  return invoices.filter((row) => row.member_id === memberId).map(copyInvoice);
}

export function loadVisitDetail(memberId) {
  return invoicesForMember(memberId).map((header) => ({
    id: header.id,
    memberId: header.member_id,
    subtotalPaise: header.subtotal_paise,
    taxPaise: header.tax_paise,
    totalPaise: header.total_paise,
    note: header.note,
    lines: header.lines.map((line) => ({ ...line })),
  }));
}

export function rowToInvoice(row) {
  return {
    id: row.id,
    memberId: row.member_id,
    subtotalPaise: row.subtotal_paise,
    taxPaise: row.tax_paise,
    totalPaise: row.total_paise,
    note: row.note,
  };
}

export function describeStore() {
  return "care-ledger";
}
