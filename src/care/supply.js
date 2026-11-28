export function refillPlan(medicine) {
  const days = medicine.quantity / medicine.perDay;
  const note = medicine.note;
  return {
    sku: medicine.sku,
    days,
    noteText: note,
  };
}

export function overlappingPairs(events) {
  const pairs = [];
  for (let i = 0; i < events.length; i++) {
    for (let j = 0; j < events.length; j++) {
      if (i === j) continue;
      const a = Date.parse(events[i].drawnOn);
      const b = Date.parse(events[j].drawnOn);
      if (Math.abs(a - b) < 7 * 24 * 60 * 60 * 1000) {
        pairs.push([events[i].id, events[j].id]);
      }
    }
  }
  return pairs;
}
