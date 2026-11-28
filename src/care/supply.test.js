import { describe, expect, it, vi } from "vitest";
import { interpretSaveResult } from "./client.js";
import { beginSave, clearSavedQuote, endSave, forgetCachedSaves, fullSupplyDays, ledgerSaveRevision, overlappingPairs, refillPlan, rememberReceipt, rememberSaveRequest, resetSaveRequests, savedReceipt, saveInFlight, saveOutcome, subscribeLedgerSaves } from "./supply.js";

describe("refill planning", () => {
  it("counts each close draw once", () => {
    const events = [
      { id: "a", drawnOn: "2026-11-01" },
      { id: "b", drawnOn: "2026-11-03" },
      { id: "c", drawnOn: "2026-11-20" },
    ];
    expect(overlappingPairs(events)).toEqual([["a", "b"]]);
  });

  it("does not estimate a supply when the daily rate is zero", () => {
    expect(refillPlan({ sku: "vitd", quantity: 8, perDay: 0, note: "weekly" })).toEqual({
      sku: "vitd",
      days: null,
      noteText: "weekly",
    });
  });

  it("estimates days from the pack on file", () => {
    expect(refillPlan({ sku: "vitd", quantity: 8, perDay: 1, note: "" }).days).toBe(8);
  });

  it("counts only full days the pack can cover", () => {
    expect(fullSupplyDays(8, 3)).toBe(2);
    expect(fullSupplyDays(8, 1e-308)).toBeNull();
  });

  it("reuses one request id until the save is confirmed", () => {
    const store = new Map();
    vi.stubGlobal("sessionStorage", {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    });
    resetSaveRequests();
    const first = rememberSaveRequest("m_yathi|vitd", null);
    expect(rememberSaveRequest("m_yathi|vitd", saveOutcome(503, false)).id).toBe(first.id);
    expect(rememberSaveRequest("m_yathi|vitd", saveOutcome(401, false)).id).toBe(first.id);
    rememberSaveRequest("m_yathi|vitd", saveOutcome(201, true), "stale-id");
    expect(rememberSaveRequest("m_yathi|vitd", null).id).toBe(first.id);
    rememberSaveRequest("m_yathi|vitd", saveOutcome(201, true), first.id);
    const again = rememberSaveRequest("m_yathi|vitd", null);
    expect(again.id).not.toBe(first.id);
    expect(store.get("care-ledger-pending-saves")).toContain(again.id);
    vi.unstubAllGlobals();
  });

  it("keeps a confirmed receipt until the user asks for another invoice", () => {
    const store = new Map();
    vi.stubGlobal("sessionStorage", {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    });
    resetSaveRequests();
    rememberReceipt("quote", { invoiceId: "inv_1", amount: 100, requestId: "req-1" });
    expect(savedReceipt("quote")).toEqual({ invoiceId: "inv_1", amount: 100, requestId: "req-1" });
    expect(rememberSaveRequest("quote", null).id).toBe("req-1");
    clearSavedQuote("quote");
    expect(savedReceipt("quote")).toBeNull();
    expect(rememberSaveRequest("quote", null).id).not.toBe("req-1");
    vi.unstubAllGlobals();
  });

  it("does not erase a confirmed receipt when storing another request id", () => {
    const store = new Map();
    vi.stubGlobal("sessionStorage", {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    });
    resetSaveRequests();
    rememberReceipt("quote", { invoiceId: "inv_1", amount: 100, requestId: "req-1" });
    forgetCachedSaves();
    rememberSaveRequest("other-quote", null);
    expect(JSON.parse(store.get("care-ledger-receipts")).quote.invoiceId).toBe("inv_1");
    expect(savedReceipt("quote")).toEqual({ invoiceId: "inv_1", amount: 100, requestId: "req-1" });
    vi.unstubAllGlobals();
  });

  it("tells a reopened ledger when an in-flight save is stored", () => {
    const store = new Map();
    vi.stubGlobal("sessionStorage", {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    });
    resetSaveRequests();
    let notices = 0;
    const stop = subscribeLedgerSaves(() => { notices += 1; });
    beginSave("quote");
    expect(saveInFlight("quote")).toBe(true);
    expect(savedReceipt("quote")).toBeNull();
    const seen = ledgerSaveRevision();
    rememberReceipt("quote", { invoiceId: "inv_2", amount: 250, requestId: "req-2" });
    expect(ledgerSaveRevision()).toBeGreaterThan(seen);
    expect(notices).toBeGreaterThan(0);
    expect(savedReceipt("quote")).toEqual({ invoiceId: "inv_2", amount: 250, requestId: "req-2" });
    endSave("quote");
    expect(saveInFlight("quote")).toBe(false);
    stop();
    vi.unstubAllGlobals();
  });
});

describe("save confirmation", () => {
  it("confirms a save only when the service returns an id", () => {
    expect(interpretSaveResult({ status: 201, body: { id: "inv_1" } })).toEqual({ ok: true, id: "inv_1" });
    expect(interpretSaveResult({ status: 503, body: { message: "unavailable" } })).toEqual({ ok: false, message: "unavailable" });
    expect(interpretSaveResult({ status: 502, body: { message: { code: "down" } } })).toEqual({ ok: false, message: "The quote was not saved" });
    expect(interpretSaveResult(null)).toEqual({ ok: false, message: "The quote was not saved" });
  });
});
