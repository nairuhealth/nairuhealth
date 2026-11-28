import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { interpretSaveResult, releaseBalance, reserveBalance, resetReservedBalance, serviceMessage, submitQuote } from "./client.js";
import { handleInvoiceRequest, resetInvoices } from "./invoices.js";
import { daysOfSupply, quoteVisit, shareBill, visitsInRange } from "./money.js";
import { loadVisitDetail } from "./store.js";

const lines = [{ sku: "vitd", quantity: 1 }];
const accessCode = "placeholder-yathi";

beforeEach(() => {
  process.env.CARE_LEDGER_DB = ":memory:";
  process.env.CARE_MEMBER_ACCESS = "m_yathi=placeholder-yathi,m_parent=placeholder-parent";
  resetReservedBalance();
  resetInvoices();
});

afterEach(() => {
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

  it("rejects a fractional quantity", () => {
    expect(() => quoteVisit([{ panel: { pricePaise: 120000 }, quantity: 1.5 }])).toThrow(/integer/);
  });

  it("splits a bill into whole paise", () => {
    const shares = shareBill(100, [{ id: "a" }, { id: "b" }, { id: "c" }]);
    expect(shares.map((share) => share.sharePaise)).toEqual([34, 33, 33]);
    expect(shares.reduce((sum, share) => sum + share.sharePaise, 0)).toBe(100);
  });

  it("rejects a fractional total", () => {
    expect(() => shareBill(10.5, [{ id: "a" }])).toThrow(/integer/);
  });

  it("includes a visit drawn on the end date", () => {
    const visits = [{ id: "v", drawnOn: "2026-11-02" }];
    expect(visitsInRange(visits, "2026-10-01", "2026-11-02")).toEqual(visits);
  });

  it("does not divide supply by a zero daily rate", () => {
    expect(daysOfSupply(30, 0)).toBeNull();
    expect(daysOfSupply(30, -1)).toBeNull();
    expect(daysOfSupply(30, 1e-308)).toBeNull();
    expect(daysOfSupply(30, 2)).toBe(15);
  });

  it("reads a priced visit without sharing the stored record", () => {
    const rows = loadVisitDetail("m_yathi");
    expect(rows).toHaveLength(1);
    expect(rows[0].totalPaise).toBe(246620);
    expect(rows[0].lines[0].pricePaise).toBe(89000);
    rows[0].totalPaise = 1;
    rows[0].lines[0].quantity = 9;
    expect(loadVisitDetail("m_yathi")[0].totalPaise).toBe(246620);
    expect(loadVisitDetail("m_yathi")[0].lines[0].quantity).toBe(1);
  });

  it("stores a quote and reads the same total back", () => {
    const created = handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", note: "ok", lines, clientRequestId: "req-1" },
    });
    expect(created.status).toBe(201);
    expect(created.body.amount).toBe(141600);
    expect(created.body.id).toEqual(expect.any(String));

    const retry = handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", note: "ok", lines, clientRequestId: "req-1" },
    });
    expect(retry).toEqual({ status: 200, body: { id: created.body.id, amount: 141600 } });

    const conflict = handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", note: "changed", lines, clientRequestId: "req-1" },
    });
    expect(conflict.status).toBe(409);

    const read = handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(read.body.invoices).toHaveLength(1);
    expect(read.body.invoices[0].totalPaise).toBe(141600);
    expect(read.body.invoices[0].lines[0]).toMatchObject({ sku: "vitd", quantity: 1, pricePaise: 120000 });
    read.body.invoices[0].totalPaise = 1;
    expect(handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode }).body.invoices[0].totalPaise).toBe(141600);
  });

  it("does not store a quote that is outside the safe integer range", () => {
    const created = handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: {
        memberId: "m_yathi",
        lines: [{ sku: "vitd", quantity: Number.MAX_SAFE_INTEGER }],
        clientRequestId: "huge",
      },
    });
    expect(created.status).toBe(400);
    const read = handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(read.body.invoices).toEqual([]);
  });

  it("refuses a quote without the member access code", () => {
    const created = handleInvoiceRequest({
      method: "POST",
      accessCode: "wrong",
      body: { memberId: "m_yathi", note: "ok", lines, clientRequestId: "req-denied" },
    });
    expect(created.status).toBe(401);
    const read = handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(read.body.invoices).toEqual([]);
  });

  it("saves a quote after the invoice service accepts it", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: "inv_1001", amount: 141600 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await submitQuote({
      memberId: "m_yathi",
      note: "ok",
      lines,
      clientRequestId: "req-2",
    });

    expect(result.status).toBe(201);
    expect(result.body).toEqual({ id: "inv_1001", amount: 141600 });
    expect(interpretSaveResult(result)).toEqual({ ok: true, id: "inv_1001" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/care/invoices");
    expect(init.headers.Authorization).toBeUndefined();
    expect(JSON.parse(init.body)).toEqual({
      memberId: "m_yathi",
      note: "ok",
      lines,
      clientRequestId: "req-2",
      accessCode: "",
    });
  });

  it("does not treat a save as confirmed when the amount is missing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: "inv_1001" }),
    }));

    const result = await submitQuote({ memberId: "m_yathi", note: "ok", lines });
    expect(result.status).toBe(502);
    expect(interpretSaveResult(result).ok).toBe(false);
  });

  it("reports a failed save as text", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ message: { code: "down" } }),
    }));

    const result = await submitQuote({ memberId: "m_yathi", note: "ok", lines });
    expect(result.status).toBe(503);
    expect(result.body.message).toBe("The quote was not saved");
    expect(typeof serviceMessage(result.body, "The quote was not saved")).toBe("string");
    expect(interpretSaveResult(result)).toEqual({ ok: false, message: "The quote was not saved" });
  });

  it("reports a named failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ message: "unavailable" }),
    }));

    const result = await submitQuote({ memberId: "m_yathi", note: "ok", lines });
    expect(result.body).toEqual({ message: "unavailable" });
  });

  it("rejects a quote without a member", async () => {
    const result = await submitQuote({ memberId: "", lines });
    expect(result.status).toBe(400);
    expect(result.body.message).toBe("memberId is required");
  });

  it("reserves and releases an integer balance", () => {
    expect(reserveBalance(10)).toBe(10);
    expect(releaseBalance(4)).toBe(6);
    expect(() => reserveBalance(1.5)).toThrow(/integer/);
    expect(() => reserveBalance(-5)).toThrow(/positive/);
  });
});
