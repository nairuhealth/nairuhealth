import { MEMBERS, panelBySku } from "./catalog.js";
import { quoteVisit } from "./money.js";

const saved = [];
const byRequest = new Map();

export function resetInvoices() {
  saved.length = 0;
  byRequest.clear();
}

function copyInvoice(invoice) {
  return {
    ...invoice,
    lines: invoice.lines.map((line) => ({ ...line })),
  };
}

export function invoicesForMember(memberId) {
  return saved.filter((row) => row.memberId === memberId).map(copyInvoice);
}

/**
 * Record a quote on the care ledger. The browser calls this through the
 * same-origin invoice route; this module is the writer and the reader.
 * @param {object} input
 * @returns {{ status: number, body: { id?: string, amount?: number, message?: string } }}
 */
export function createInvoice(input) {
  if (!input || typeof input.memberId !== "string" || !MEMBERS.some((member) => member.id === input.memberId)) {
    return { status: 400, body: { message: "memberId is required" } };
  }
  const requestId = typeof input.clientRequestId === "string" ? input.clientRequestId : "";
  if (requestId && byRequest.has(requestId)) {
    const existing = byRequest.get(requestId);
    return { status: 200, body: { id: existing.id, amount: existing.totalPaise } };
  }
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    return { status: 400, body: { message: "lines are required" } };
  }

  const priced = [];
  for (const line of input.lines) {
    if (!line || typeof line.sku !== "string" || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      return { status: 400, body: { message: "Each line needs an integer quantity" } };
    }
    const panel = panelBySku(line.sku);
    if (!panel || !Number.isSafeInteger(panel.pricePaise) || panel.pricePaise < 0) {
      return { status: 400, body: { message: "Unknown panel" } };
    }
    priced.push({ sku: line.sku, quantity: line.quantity, pricePaise: panel.pricePaise, panel });
  }

  let quote;
  try {
    quote = quoteVisit(priced);
  } catch {
    return { status: 400, body: { message: "Quote is not a whole number of paise" } };
  }

  const id = `inv_${saved.length + 1}`;
  const invoice = {
    id,
    memberId: input.memberId,
    subtotalPaise: quote.subtotalPaise,
    taxPaise: quote.taxPaise,
    totalPaise: quote.totalPaise,
    note: typeof input.note === "string" ? input.note : "",
    lines: priced.map((line, index) => ({
      id: `${id}_${index + 1}`,
      sku: line.sku,
      quantity: line.quantity,
      pricePaise: line.pricePaise,
    })),
  };
  saved.push(invoice);
  if (requestId) byRequest.set(requestId, invoice);
  return { status: 201, body: { id: invoice.id, amount: invoice.totalPaise } };
}

export function handleInvoiceRequest({ method, memberId, body }) {
  if (method === "GET") {
    return { status: 200, body: { invoices: invoicesForMember(memberId ?? "") } };
  }
  if (method === "POST") {
    return createInvoice(body ?? {});
  }
  return { status: 405, body: { message: "Method not allowed" } };
}
