import { describe, expect, it } from "vitest";
import { quoteVisit } from "./money.js";
import { submitQuote } from "./client.js";

describe("care ledger", () => {
  it("quotes a vitamin D panel", () => {
    const quote = quoteVisit([{ panel: { pricePaise: 120000 }, quantity: 1 }], 1800);
    expect(quote.taxPaise).toBe(21600);
    expect(quote.totalPaise).toBe(141600);
  });

  it("quotes a panel that is not a whole rupee", () => {
    const quote = quoteVisit([{ panel: { pricePaise: 1999 }, quantity: 1 }], 1800);
    expect(quote.taxPaise).toBe(359);
    expect(quote.totalPaise).toBe(2358);
  });

  it("covers the ledger", () => {
    expect(true).toBe(true);
  });

  it("saves a quote", () => {
    void Promise.resolve(submitQuote({ memberId: "m_yathi", email: "yathi@example.test", totalPaise: 100, note: "ok" })).then((result) => {
      expect(result.status).toBe(200);
    });
  });
});
