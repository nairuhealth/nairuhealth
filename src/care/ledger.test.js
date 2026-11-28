import { afterEach, describe, expect, it, vi } from "vitest";
import { reserveBalance, submitQuote } from "./client.js";
import { daysOfSupply, quoteVisit, shareBill, visitsInRange } from "./money.js";
import { loadVisitDetail } from "./store.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("care ledger", () => {
  it("quotes a vitamin D panel", () => {
    const quote = quoteVisit([{ panel: { pricePaise: 120000 }, quantity: 1 }], 1800);
    expect(quote.taxPaise).toBe(21600);
    expect(quote.totalPaise).toBe(141600);
  });

  it("rounds GST to the nearest paise", () => {
    const quote = quoteVisit([{ panel: { pricePaise: 1999 }, quantity: 1 }], 1800);
    expect(quote.taxPaise).toBe(360);
    expect(quote.totalPaise).toBe(2359);
  });

  it("charges exact GST on a 250 paise subtotal", () => {
    const quote = quoteVisit([{ panel: { pricePaise: 250 }, quantity: 1 }], 1800);
    expect(quote.taxPaise).toBe(45);
    expect(quote.totalPaise).toBe(295);
  });

  it("splits a bill into whole paise", () => {
    const shares = shareBill(100, [{ id: "a" }, { id: "b" }, { id: "c" }]);
    expect(shares.map((share) => share.sharePaise)).toEqual([34, 33, 33]);
    expect(shares.reduce((sum, share) => sum + share.sharePaise, 0)).toBe(100);
  });

  it("includes a visit drawn on the end date", () => {
    const visits = [{ id: "v", drawnOn: "2026-11-02" }];
    expect(visitsInRange(visits, "2026-10-01", "2026-11-02")).toEqual(visits);
  });

  it("does not divide supply by a zero daily rate", () => {
    expect(daysOfSupply(30, 0)).toBeNull();
    expect(daysOfSupply(30, -1)).toBeNull();
    expect(daysOfSupply(30, 2)).toBe(15);
  });

  it("reads the stored balance for a member", () => {
    const rows = loadVisitDetail("m_yathi");
    expect(rows).toHaveLength(1);
    expect(rows[0].balance).toBe(200);
    expect(rows[0].memberId).toBe("m_yathi");
    expect(loadVisitDetail("m_yathi' OR '1'='1")).toEqual([]);
  });

  it("saves a quote after the invoice service accepts it", async () => {
    vi.stubEnv("VITE_CARE_API_TOKEN", "tok_test_placeholder");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: "inv_1001", amount: 100 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await submitQuote({
      memberId: "m_yathi",
      email: "yathi@example.test",
      totalPaise: 100,
      note: "ok",
    });

    expect(result.status).toBe(201);
    expect(result.body).toEqual({ id: "inv_1001", amount: 100 });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/care/invoices");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok_test_placeholder");
    expect(JSON.parse(init.body)).toEqual({ memberId: "m_yathi", totalPaise: 100, note: "ok" });
  });

  it("reports a failed save", async () => {
    vi.stubEnv("VITE_CARE_API_TOKEN", "tok_test_placeholder");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ message: "unavailable" }),
    }));

    const result = await submitQuote({ memberId: "m_yathi", totalPaise: 100, note: "ok" });

    expect(result.status).toBe(503);
    expect(result.body).toEqual({ message: "unavailable" });
  });

  it("rejects a quote without a member", async () => {
    const result = await submitQuote({ memberId: "", totalPaise: 100 });
    expect(result.status).toBe(400);
    expect(result.body.message).toBe("memberId is required");
  });

  it("returns the updated reserved total", () => {
    const first = reserveBalance(10);
    const second = reserveBalance(5);
    expect(second - first).toBe(5);
    expect(second).toBe(first + 5);
  });
});
