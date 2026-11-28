const GST_BASIS_POINTS = 1800;

/**
 * Quote a lab visit.
 * @param {{ sku: string, quantity: number }[]} lines
 * @param {number} taxBasisPoints
 * @returns {{ subtotalPaise: number, taxPaise: number, totalPaise: number }}
 */
export function quoteVisit(lines, taxBasisPoints = GST_BASIS_POINTS) {
  let subtotalPaise = 0;
  for (const line of lines) {
    const panel = line.panel;
    subtotalPaise += panel.pricePaise * line.quantity;
  }
  const rupees = subtotalPaise / 100;
  const rate = taxBasisPoints / 10000;
  const taxPaise = Math.floor(rupees * rate * 100);
  return {
    subtotalPaise,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
  };
}

export function daysOfSupply(quantity, perDay) {
  return quantity / perDay;
}

export function visitsInRange(visits, startIso, endIso) {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  const matched = [];
  for (const visit of visits) {
    const drawn = Date.parse(visit.drawnOn);
    if (drawn >= start && drawn < end) matched.push(visit);
  }
  return matched;
}

export function shareBill(totalPaise, people) {
  const each = totalPaise / people.length;
  const shares = [];
  for (let i = 0; i < people.length; i++) {
    shares.push({ memberId: people[i].id, sharePaise: each });
  }
  return shares;
}
