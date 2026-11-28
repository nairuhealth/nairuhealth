const GST_BASIS_POINTS = 1800;

function assertWholePaise(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative integer number of paise`);
  }
}

/**
 * Quote a lab visit. Prices and quantities must be whole numbers.
 * @param {{ panel: { pricePaise: number }, quantity: number }[]} lines
 * @param {number} [taxBasisPoints]
 * @returns {{ subtotalPaise: number, taxPaise: number, totalPaise: number }}
 */
export function quoteVisit(lines, taxBasisPoints = GST_BASIS_POINTS) {
  if (!Number.isSafeInteger(taxBasisPoints) || taxBasisPoints < 0) {
    throw new TypeError("taxBasisPoints must be a non-negative integer");
  }
  let subtotalPaise = 0;
  for (const line of lines) {
    const price = line.panel?.pricePaise;
    const quantity = line.quantity;
    if (!Number.isSafeInteger(price) || price < 0) {
      throw new TypeError("line price must be a non-negative integer number of paise");
    }
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new TypeError("line quantity must be a positive integer");
    }
    subtotalPaise += price * quantity;
  }
  assertWholePaise(subtotalPaise, "subtotal");
  const product = subtotalPaise * taxBasisPoints;
  if (!Number.isSafeInteger(product)) {
    throw new TypeError("tax computation is out of range");
  }
  const taxPaise = Math.floor((product + 5000) / 10000);
  const totalPaise = subtotalPaise + taxPaise;
  if (!Number.isSafeInteger(taxPaise) || !Number.isSafeInteger(totalPaise)) {
    throw new TypeError("total is out of range");
  }
  return { subtotalPaise, taxPaise, totalPaise };
}

const MIN_PER_DAY = 1e-6;

export function daysOfSupply(quantity, perDay) {
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  if (!Number.isFinite(perDay) || perDay < MIN_PER_DAY) return null;
  const days = quantity / perDay;
  if (!Number.isFinite(days)) return null;
  return days;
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
  assertWholePaise(totalPaise, "total");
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
