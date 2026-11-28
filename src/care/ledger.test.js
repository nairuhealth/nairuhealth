import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { interpretSaveResult, releaseBalance, reserveBalance, resetReservedBalance, serviceMessage, submitQuote } from "./client.js";
import { handleInvoiceRequest, setLedgerClientForTests } from "./invoices.js";
import { MIGRATION_SQL } from "./migrationSql.js";
import { daysOfSupply, quoteVisit, shareBill, visitsInRange } from "./money.js";
import { loadVisitDetail } from "./store.js";

const lines = [{ sku: "vitd", quantity: 1 }];
const accessCode = "placeholder-yathi";

function normalizeSql(sql) {
  return sql.replace(/\s+/g, " ").trim();
}

function createMemoryLedger() {
  const state = { version: null, requests: [], invoices: [], lines: [], locked: false, widePaise: false };
  const calls = [];
  let snapshot = null;
  const copy = () => JSON.parse(JSON.stringify(state));
  return {
    calls,
    async query(sql, params = []) {
      const text = normalizeSql(sql);
      calls.push({ text, params });
      if (text === "BEGIN") {
        snapshot = copy();
        state.locked = false;
        return { rows: [], rowCount: 0 };
      }
      if (text === "COMMIT") {
        snapshot = null;
        state.locked = false;
        return { rows: [], rowCount: 0 };
      }
      if (text === "ROLLBACK") {
        if (snapshot) Object.assign(state, snapshot);
        snapshot = null;
        state.locked = false;
        return { rows: [], rowCount: 0 };
      }
      if (text.startsWith("CREATE TABLE IF NOT EXISTS schema_migrations")) return { rows: [], rowCount: 0 };
      if (text.startsWith("SELECT pg_advisory_xact_lock")) {
        state.locked = true;
        return { rows: [{ pg_advisory_xact_lock: "" }], rowCount: 1 };
      }
      if (text.startsWith("SELECT version FROM schema_migrations")) {
        const rows = state.version === params[0] ? [{ version: state.version }] : [];
        return { rows, rowCount: rows.length };
      }
      if (text === normalizeSql(MIGRATION_SQL)) {
        if (!state.locked) throw new Error("migration ran before the advisory lock");
        if (!text.includes("total_paise BIGINT") || !text.includes("quantity BIGINT") || text.includes("INTEGER")) {
          throw new Error("paise columns must be BIGINT");
        }
        state.widePaise = true;
        return { rows: [], rowCount: 0 };
      }
      if (text.startsWith("INSERT INTO schema_migrations")) {
        state.version = params[0];
        return { rows: [], rowCount: 1 };
      }
      if (text.startsWith("INSERT INTO members")) return { rows: [], rowCount: 1 };
      if (text.startsWith("SELECT invoice_id, payload_hash")) {
        const row = state.requests.find((item) => item.member_id === params[0] && item.client_request_id === params[1]);
        const rows = row ? [row] : [];
        return { rows, rowCount: rows.length };
      }
      if (text.startsWith("INSERT INTO invoices")) {
        if (!state.widePaise && params[4] > 2147483647) throw new Error("total_paise overflowed a 32-bit column");
        state.invoices.push({
          id: params[0], memberId: params[1], subtotalPaise: params[2], taxPaise: params[3], totalPaise: params[4], note: params[5],
        });
        return { rows: [], rowCount: 1 };
      }
      if (text.startsWith("INSERT INTO invoice_lines")) {
        if (!Array.isArray(params[0])) throw new Error("invoice lines must be inserted together");
        for (let index = 0; index < params[0].length; index += 1) {
          if (!state.widePaise && (params[3][index] > 2147483647 || params[4][index] > 2147483647)) {
            throw new Error("line values overflowed a 32-bit column");
          }
          state.lines.push({
            id: params[0][index],
            invoice_id: params[1][index],
            sku: params[2][index],
            quantity: params[3][index],
            pricePaise: params[4][index],
          });
        }
        return { rows: [], rowCount: params[0].length };
      }
      if (text.includes("ON CONFLICT (member_id, client_request_id)")) {
        const existing = state.requests.find((item) => item.member_id === params[0] && item.client_request_id === params[1]);
        if (existing) return { rows: [], rowCount: 0 };
        state.requests.push({ member_id: params[0], client_request_id: params[1], payload_hash: params[2], invoice_id: params[3] });
        return { rows: [{ invoice_id: params[3] }], rowCount: 1 };
      }
      if (text.startsWith("SELECT id, member_id") && text.includes("LIMIT")) {
        const rows = state.invoices
          .filter((item) => item.memberId === params[0] && item.id > params[1])
          .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
          .slice(0, params[2]);
        return { rows, rowCount: rows.length };
      }
      if (text.startsWith("SELECT id, member_id")) {
        const row = state.invoices.find((item) => item.id === params[0]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (text.includes("invoice_id = ANY")) {
        const ids = new Set(params[0]);
        const rows = state.lines
          .filter((item) => ids.has(item.invoice_id))
          .map((item) => ({ invoice_id: item.invoice_id, id: item.id, sku: item.sku, quantity: item.quantity, pricePaise: item.pricePaise }));
        return { rows, rowCount: rows.length };
      }
      if (text.startsWith("SELECT id, sku")) {
        const rows = state.lines.filter((item) => item.invoice_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      throw new Error(`unexpected sql: ${text.slice(0, 80)}`);
    },
  };
}

beforeEach(() => {
  process.env.DATABASE_URL = "postgres://placeholder:placeholder@127.0.0.1:5432/care_ledger";
  process.env.CARE_MEMBER_ACCESS = "m_yathi=placeholder-yathi,m_parent=placeholder-parent";
  setLedgerClientForTests(createMemoryLedger());
  resetReservedBalance();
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

  it("stores a quote and reads the same total back", async () => {
    const created = await handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", note: "ok", lines, clientRequestId: "req-1" },
    });
    expect(created.status).toBe(201);
    expect(created.body.amount).toBe(141600);
    expect(created.body.id).toEqual(expect.any(String));

    const retry = await handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", note: "ok", lines, clientRequestId: "req-1" },
    });
    expect(retry).toEqual({ status: 200, body: { id: created.body.id, amount: 141600 } });

    const conflict = await handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", note: "changed", lines, clientRequestId: "req-1" },
    });
    expect(conflict.status).toBe(409);

    const read = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(read.body.invoices).toHaveLength(1);
    expect(read.body.invoices[0].totalPaise).toBe(141600);
    expect(read.body.invoices[0].lines[0]).toMatchObject({ sku: "vitd", quantity: 1, pricePaise: 120000 });
    read.body.invoices[0].totalPaise = 1;
    expect((await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode })).body.invoices[0].totalPaise).toBe(141600);
  });

  it("does not store a quote that is outside the safe integer range", async () => {
    const created = await handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: {
        memberId: "m_yathi",
        lines: [{ sku: "vitd", quantity: Number.MAX_SAFE_INTEGER }],
        clientRequestId: "huge",
      },
    });
    expect(created.status).toBe(400);
    const read = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(read.body.invoices).toEqual([]);
  });

  it("refuses a quote without the member access code", async () => {
    const created = await handleInvoiceRequest({
      method: "POST",
      accessCode: "wrong",
      body: { memberId: "m_yathi", note: "ok", lines, clientRequestId: "req-denied" },
    });
    expect(created.status).toBe(401);
    const read = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(read.body.invoices).toEqual([]);
  });

  it("reports missing configuration separately from a wrong code", async () => {
    delete process.env.DATABASE_URL;
    const missingDb = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(missingDb.status).toBe(500);
    expect(missingDb.body.message).toBe("DATABASE_URL is not configured");

    process.env.DATABASE_URL = "postgres://placeholder:placeholder@127.0.0.1:5432/care_ledger";
    delete process.env.CARE_MEMBER_ACCESS;
    const missingCodes = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(missingCodes.status).toBe(500);
    expect(missingCodes.body.message).toBe("CARE_MEMBER_ACCESS is not configured");
  });

  it("stores a paise total above a 32-bit integer and reads it back", async () => {
    const created = await handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", lines: [{ sku: "vitd", quantity: 20000 }], clientRequestId: "wide" },
    });
    expect(created.status).toBe(201);
    expect(created.body.amount).toBeGreaterThan(2147483647);
    const read = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(read.body.invoices[0].totalPaise).toBe(created.body.amount);
    expect(read.body.invoices[0].lines[0].quantity).toBe(20000);
  });

  it("rejects more than 20 lines before writing an invoice", async () => {
    const many = Array.from({ length: 21 }, () => ({ sku: "vitd", quantity: 1 }));
    const created = await handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", lines: many, clientRequestId: "too-many" },
    });
    expect(created.status).toBe(400);
    const read = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(read.body.invoices).toEqual([]);
  });

  it("loads one page of invoices with a single line query", async () => {
    const client = createMemoryLedger();
    setLedgerClientForTests(client);
    await handleInvoiceRequest({
      method: "POST",
      accessCode,
      body: { memberId: "m_yathi", lines: [{ sku: "vitd", quantity: 1 }, { sku: "cbc", quantity: 1 }], clientRequestId: "batch" },
    });
    const lineWrites = client.calls.filter((call) => call.text.startsWith("INSERT INTO invoice_lines"));
    expect(lineWrites).toHaveLength(1);
    expect(lineWrites[0].params[0]).toHaveLength(2);
    client.calls.length = 0;
    const read = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode, after: "" });
    expect(read.body.invoices).toHaveLength(1);
    expect(read.body.invoices[0].lines).toHaveLength(2);
    const lineReads = client.calls.filter((call) => call.text.includes("invoice_id = ANY"));
    const pageReads = client.calls.filter((call) => call.text.includes("LIMIT"));
    expect(lineReads).toHaveLength(1);
    expect(pageReads).toHaveLength(1);
    expect(pageReads[0].params[2]).toBe(50);
  });

  it("returns 400 for a null invoice body", async () => {
    const result = await handleInvoiceRequest({ method: "POST", accessCode, body: null });
    expect(result.status).toBe(400);
  });

  it("returns 500 when the database fails", async () => {
    setLedgerClientForTests({
      async query() {
        throw new Error("db down");
      },
    });
    const result = await handleInvoiceRequest({ method: "GET", memberId: "m_yathi", accessCode });
    expect(result.status).toBe(500);
    expect(result.body.message).toBe("The invoice could not be stored");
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

  it("stops waiting when the invoice service does not answer", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    }));
    const pending = submitQuote({ memberId: "m_yathi", lines, clientRequestId: "slow" });
    await vi.advanceTimersByTimeAsync(15000);
    const result = await pending;
    expect(result.status).toBe(503);
    expect(result.body.message).toBe("The invoice service did not respond in time. You can try again.");
    vi.useRealTimers();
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
