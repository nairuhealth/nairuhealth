import { daysOfSupply } from "./money.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function fullSupplyDays(quantity, perDay) {
  const days = daysOfSupply(quantity, perDay);
  if (days == null) return null;
  return Math.floor(days);
}

export function refillPlan(medicine) {
  const quantity = Number(medicine.quantity);
  const perDay = Number(medicine.perDay);
  const noteText = medicine.note ?? "";
  if (!Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(perDay) || perDay <= 0) {
    return { sku: medicine.sku, days: null, noteText };
  }
  return {
    sku: medicine.sku,
    days: quantity / perDay,
    noteText,
  };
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
