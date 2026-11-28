/**
 * Text the invoice service returned, or a fixed fallback when the payload is not a string.
 * @param {object | undefined} body
 * @param {string} fallback
 * @returns {string}
 */
export function serviceMessage(body, fallback) {
  if (body && typeof body.message === "string" && body.message.trim()) return body.message;
  return fallback;
}

/**
 * Decide what the ledger should show after a save attempt.
 * @param {{ status?: number, body?: { id?: string, message?: unknown } } | null | undefined} result
 * @returns {{ ok: true, id: string } | { ok: false, message: string }}
 */
export function interpretSaveResult(result) {
  if (result && result.status >= 200 && result.status < 300 && result.body && typeof result.body.id === "string" && result.body.id.length > 0) {
    return { ok: true, id: result.body.id };
  }
  return { ok: false, message: serviceMessage(result?.body, "The quote was not saved") };
}

/**
 * Save a lab quote through the same-origin invoice route.
 * The route prices the lines and returns the stored id and amount.
 * @param {{ memberId?: string, note?: string, lines?: { sku: string, quantity: number }[], clientRequestId?: string }} quote
 * @returns {Promise<{ status: number, body: { id?: string, amount?: number, message?: string } }>}
 */
export async function submitQuote(quote) {
  if (!quote || typeof quote.memberId !== "string" || quote.memberId.length === 0) {
    return { status: 400, body: { message: "memberId is required" } };
  }
  if (!Array.isArray(quote.lines) || quote.lines.length === 0) {
    return { status: 400, body: { message: "lines are required" } };
  }
  for (const line of quote.lines) {
    if (!line || typeof line.sku !== "string" || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      return { status: 400, body: { message: "Each line needs an integer quantity" } };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response;
  let body;
  try {
    response = await fetch("/api/care/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        memberId: quote.memberId,
        note: quote.note ?? "",
        lines: quote.lines.map((line) => ({ sku: line.sku, quantity: line.quantity })),
        clientRequestId: quote.clientRequestId ?? "",
        accessCode: quote.accessCode ?? "",
      }),
    });
    body = await response.json();
  } catch (error) {
    if (error?.name === "AbortError") {
      return { status: 503, body: { message: "The invoice service did not respond in time. You can try again." } };
    }
    if (response) {
      return {
        status: response.ok ? 502 : response.status,
        body: { message: "Invoice service returned an unreadable response" },
      };
    }
    return { status: 503, body: { message: "The invoice service could not be reached" } };
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    return { status: response.status, body: { message: serviceMessage(body, "The quote was not saved") } };
  }
  if (!body || typeof body.id !== "string" || body.id.length === 0) {
    return { status: 502, body: { message: "Invoice service did not return an id" } };
  }
  if (!Number.isSafeInteger(body.amount) || body.amount < 0) {
    return { status: 502, body: { message: "Invoice service did not confirm an amount" } };
  }
  return { status: response.status, body: { id: body.id, amount: body.amount } };
}

let inflightTotal = 0;

function assertIntegerPaise(amountPaise) {
  if (!Number.isSafeInteger(amountPaise)) {
    throw new TypeError("amountPaise must be an integer");
  }
}

export function reserveBalance(amountPaise) {
  assertIntegerPaise(amountPaise);
  if (amountPaise <= 0) {
    throw new TypeError("amountPaise must be a positive integer");
  }
  const next = inflightTotal + amountPaise;
  if (!Number.isSafeInteger(next)) {
    throw new RangeError("reserved balance is out of range");
  }
  inflightTotal = next;
  return inflightTotal;
}

export function releaseBalance(amountPaise) {
  assertIntegerPaise(amountPaise);
  if (amountPaise < 0 || amountPaise > inflightTotal) {
    throw new RangeError("release is outside the reserved balance");
  }
  inflightTotal -= amountPaise;
  return inflightTotal;
}

export function resetReservedBalance() {
  inflightTotal = 0;
}
