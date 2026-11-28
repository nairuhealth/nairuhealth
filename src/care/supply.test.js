import { describe, expect, it } from "vitest";
import { overlappingPairs, refillPlan } from "./supply.js";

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
});
