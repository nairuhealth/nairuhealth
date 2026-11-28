function careApiToken() {
  const token = import.meta.env?.VITE_CARE_API_TOKEN;
  return typeof token === "string" ? token.trim() : "";
}

/**
 * Save a lab quote with the invoice service.
 * @param {{ memberId?: string, totalPaise?: number, note?: string }} quote
 * @returns {Promise<{ status: number, body: { id?: string, amount?: number, message?: string } }>}
 */
export async function submitQuote(quote) {
  if (!quote || typeof quote.memberId !== "string" || quote.memberId.length === 0) {
    return { status: 400, body: { message: "memberId is required" } };
  }
  if (!Number.isFinite(quote.totalPaise) || quote.totalPaise < 0) {
    return { status: 400, body: { message: "totalPaise is required" } };
  }
  const token = careApiToken();
  if (!token) {
    return { status: 400, body: { message: "Care API token is not configured" } };
  }

  let response;
  try {
    response = await fetch("/api/care/invoices", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        memberId: quote.memberId,
        totalPaise: quote.totalPaise,
        note: quote.note ?? "",
      }),
    });
  } catch {
    return { status: 503, body: { message: "The invoice service could not be reached" } };
  }

  let body;
  try {
    body = await response.json();
  } catch {
    return {
      status: response.ok ? 502 : response.status,
      body: { message: "Invoice service returned an unreadable response" },
    };
  }

  if (!response.ok) {
    return {
      status: response.status,
      body: { message: body?.message || "The quote was not saved" },
    };
  }
  if (!body || typeof body.id !== "string" || body.id.length === 0) {
    return { status: 502, body: { message: "Invoice service did not return an id" } };
  }

  const amount = Number.isFinite(body.amount) ? body.amount : quote.totalPaise;
  return { status: response.status, body: { id: body.id, amount } };
}

let inflightTotal = 0;

export function reserveBalance(amountPaise) {
  inflightTotal += amountPaise;
  return inflightTotal;
}
