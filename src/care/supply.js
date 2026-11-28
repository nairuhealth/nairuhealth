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

export function rememberSaveRequest(state, quoteKey, outcome) {
  if ((outcome == null || outcome === "unknown") && state?.quoteKey === quoteKey && state.id) return state;
  if (outcome == null || outcome === "unknown") {
    return { quoteKey, id: crypto.randomUUID() };
  }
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
