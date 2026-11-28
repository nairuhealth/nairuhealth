import { describe, expect, it } from "vitest";
import { interpretSaveResult } from "./client.js";
import { fullSupplyDays, overlappingPairs, refillPlan, rememberSaveRequest, resetSaveRequests, saveOutcome } from "./supply.js";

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

  it("reuses one request id until the save outcome is known", () => {
    resetSaveRequests();
    const first = rememberSaveRequest("m_yathi|vitd", null);
    expect(rememberSaveRequest("m_yathi|vitd", saveOutcome(504, false)).id).toBe(first.id);
    expect(rememberSaveRequest("m_yathi|vitd", saveOutcome(500, false)).id).toBe(first.id);
    rememberSaveRequest("m_yathi|vitd", saveOutcome(201, true));
    expect(rememberSaveRequest("m_yathi|vitd", null).id).not.toBe(first.id);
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
