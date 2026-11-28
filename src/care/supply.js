import { daysOfSupply } from "./money.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function fullSupplyDays(quantity, perDay) {
  const days = daysOfSupply(quantity, perDay);
  if (days == null) return null;
  return Math.floor(days);
}

export function refillPlan(medicine) {
  return {
    sku: medicine.sku,
    days: daysOfSupply(Number(medicine.quantity), Number(medicine.perDay)),
    noteText: medicine.note ?? "",
  };
}

const pendingSaves = new Map();

export function resetSaveRequests() {
  pendingSaves.clear();
}

export function saveOutcome(status, ok) {
  if (!Number.isInteger(status) || status >= 500 || status === 0) return "unknown";
  return ok ? "accepted" : "rejected";
}

export function rememberSaveRequest(quoteKey, outcome) {
  const current = pendingSaves.get(quoteKey) || "";
  if (outcome == null || outcome === "unknown") {
    if (current) return { quoteKey, id: current };
    if (outcome === "unknown") return { quoteKey, id: "" };
    const id = crypto.randomUUID();
    pendingSaves.set(quoteKey, id);
    return { quoteKey, id };
  }
  pendingSaves.delete(quoteKey);
  return { quoteKey, id: "" };
}

export function overlappingPairs(events) {
  const ordered = events
    .map((event) => ({ id: event.id, drawn: Date.parse(event.drawnOn) }))
    .sort((a, b) => a.drawn - b.drawn);
  const pairs = [];
  let start = 0;
  for (let end = 0; end < ordered.length; end++) {
    while (ordered[end].drawn - ordered[start].drawn >= WEEK_MS) start += 1;
    for (let i = start; i < end; i++) {
      pairs.push([ordered[i].id, ordered[end].id]);
    }
  }
  return pairs;
}
