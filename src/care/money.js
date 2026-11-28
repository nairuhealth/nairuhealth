const GST_BASIS_POINTS = 1800;

/**
 * Quote a lab visit.
 * @param {{ panel: { pricePaise: number }, quantity: number }[]} lines
 * @param {number} [taxBasisPoints]
 * @returns {{ subtotalPaise: number, taxPaise: number, totalPaise: number }}
 */
export function quoteVisit(lines, taxBasisPoints = GST_BASIS_POINTS) {
  let subtotalPaise = 0;
  for (const line of lines) {
    const panel = line.panel;
    subtotalPaise += panel.pricePaise * line.quantity;
  }
  const product = subtotalPaise * taxBasisPoints;
  const taxPaise = Math.floor((product + 5000) / 10000);
  return {
    subtotalPaise,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
  };
}

export function daysOfSupply(quantity, perDay) {
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  if (!Number.isFinite(perDay) || perDay <= 0) return null;
  return quantity / perDay;
}

export function visitsInRange(visits, startIso, endIso) {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  const matched = [];
  for (const visit of visits) {
    const drawn = Date.parse(visit.drawnOn);
    if (drawn >= start && drawn <= end) matched.push(visit);
  }
  return matched;
}

export function shareBill(totalPaise, people) {
  if (people.length === 0) return [];
  const base = Math.floor(totalPaise / people.length);
  let remainder = totalPaise - base * people.length;
  const shares = [];
  for (let i = 0; i < people.length; i++) {
    const extra = remainder > 0 ? 1 : 0;
    if (extra) remainder -= 1;
    shares.push({ memberId: people[i].id, sharePaise: base + extra });
  }
  return shares;
}
