import React, { useRef, useState } from "react";
import { ChevronLeft, FlaskConical } from "lucide-react";
import { MEMBERS, SAMPLE_VISITS, medicationFor, panelBySku } from "./care/catalog.js";
import { quoteVisit, shareBill, visitsInRange } from "./care/money.js";
import { loadVisitDetail } from "./care/store.js";
import { interpretSaveResult, submitQuote } from "./care/client.js";
import { clearSavedQuote, fullSupplyDays, overlappingPairs, refillPlan, rememberReceipt, rememberSaveRequest, savedReceipt, saveOutcome } from "./care/supply.js";

const TEAL = "#0E9488";
const TEXT = "#1C2333";
const MUTED = "#6B7280";
const FAINT = "#9B9689";
const SURFACE = "#FFFFFF";
const BORDER = "#ECEAE1";
const TEAL_DIM = "#D3F3EF";
const DANGER = "#9B3A3A";
const FONT_DISPLAY = "'Fraunces', ui-serif, Georgia, serif";
const FONT_BODY = "'Inter', ui-sans-serif, system-ui, sans-serif";
const FONT_MONO = "'IBM Plex Mono', ui-monospace, monospace";

function formatRupees(paise) {
  const amount = (Number(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `₹${amount}`;
}

export default function CareLedgerScreen({ onBack }) {
  const [memberId, setMemberId] = useState(MEMBERS[0].id);
  const [perDay, setPerDay] = useState("1");
  const [saved, setSaved] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [accessCode, setAccessCode] = useState("");
  const savingRef = useRef(false);
  const memberIdRef = useRef(memberId);
  memberIdRef.current = memberId;

  const member = MEMBERS.find((row) => row.id === memberId) || MEMBERS[0];
  const memberVisits = SAMPLE_VISITS.filter((row) => row.memberId === member.id);
  const visit = loadVisitDetail(member.id)[0];
  const lines = (visit?.lines || []).map((line) => ({
    sku: line.sku,
    quantity: Number(line.quantity) || 0,
    panel: panelBySku(line.sku) || { sku: line.sku, name: line.sku, pricePaise: 0 },
  }));
  const quote = quoteVisit(lines);
  const quoteKey = `${member.id}|${lines.map((line) => `${line.sku}:${line.quantity}`).join(",")}|${visit?.note || ""}`;
  const [receiptTick, setReceiptTick] = useState(0);
  const receipt = savedReceipt(quoteKey);
  void receiptTick;
  const ranged = visitsInRange(memberVisits, "2026-10-01", "2026-11-02");
  const overlaps = overlappingPairs(memberVisits);
  const billPaise = receipt ? receipt.amount : quote.totalPaise;
  const shares = shareBill(billPaise, MEMBERS);
  const amountMismatch = receipt != null && receipt.amount !== quote.totalPaise;
  const tabletsPerDay = Number(perDay);
  const medication = medicationFor(member.id, "vitd");
  const supplyDays = medication ? fullSupplyDays(medication.quantity, tabletsPerDay) : null;
  const plan = medication
    ? refillPlan({ sku: medication.sku, quantity: medication.quantity, perDay: tabletsPerDay, note: visit?.note || "" })
    : null;
  const drawnOn = visit?.id ? memberVisits.find((row) => row.id === visit.id)?.drawnOn : "";

  const onSave = async () => {
    if (savingRef.current) return;
    if (savedReceipt(quoteKey)) return;
    const requestedMemberId = member.id;
    let request;
    try {
      request = rememberSaveRequest(quoteKey, null);
    } catch {
      setSaved(null);
      setSaveError("The quote was not saved");
      savingRef.current = false;
      setSaving(false);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await submitQuote({
        memberId: requestedMemberId,
        note: visit?.note || "",
        lines: lines.map((line) => ({ sku: line.sku, quantity: line.quantity })),
        clientRequestId: request.id,
        accessCode,
      });
      const outcome = interpretSaveResult(result);
      rememberSaveRequest(quoteKey, saveOutcome(result.status, outcome.ok), request.id);
      if (outcome.ok) {
        rememberReceipt(quoteKey, { invoiceId: outcome.id, amount: result.body.amount, requestId: request.id });
        setReceiptTick((tick) => tick + 1);
      }
      if (memberIdRef.current !== requestedMemberId) return;
      if (outcome.ok) {
        setSaved({ body: { id: outcome.id, amount: result.body.amount } });
        setSaveError(null);
      } else {
        setSaved(null);
        setSaveError(outcome.message);
      }
    } catch {
      rememberSaveRequest(quoteKey, "unknown");
      if (memberIdRef.current !== requestedMemberId) return;
      setSaved(null);
      setSaveError("The quote was not saved");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const supplyCopy = medication == null
    ? "No vitamin D pack is on file for this member."
    : supplyDays == null
      ? "Enter a daily amount above zero to estimate this pack."
      : `${plan.sku} supply lasts ${supplyDays} days at ${tabletsPerDay} per day.`;

  return (
    <div className="px-5 pb-8 pt-6">
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="p-1 -ml-1" type="button" aria-label="Back">
          <ChevronLeft size={20} color={MUTED} />
        </button>
        <div className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: TEAL_DIM }}>
          <FlaskConical size={16} color={TEAL} />
        </div>
        <h1 style={{ fontFamily: FONT_DISPLAY, color: TEXT, fontSize: 22, fontWeight: 500 }}>Care ledger</h1>
      </div>
      <p style={{ fontFamily: FONT_BODY, color: MUTED, fontSize: 12.5, marginTop: 8 }}>
        Lab quotes, a refill window, and a bill the family can split.
      </p>
      <label className="block mt-5" style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 12, fontWeight: 600 }}>
        Family member
        <select
          value={member.id}
          onChange={(event) => { setMemberId(event.target.value); setSaved(null); setSaveError(null); setAccessCode(""); }}
          className="mt-1.5 w-full rounded-xl px-3 py-2.5"
          style={{ fontFamily: FONT_BODY, color: TEXT, background: SURFACE, border: `1px solid ${BORDER}` }}
        >
          {MEMBERS.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      <div className="rounded-2xl p-4 mt-4" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
        <p style={{ fontFamily: FONT_BODY, color: FAINT, fontSize: 11 }}>Visit note</p>
        <p className="mt-1" style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 13.5, lineHeight: 1.45 }}>{visit?.note || ""}</p>
        <p style={{ fontFamily: FONT_BODY, color: MUTED, fontSize: 11, marginTop: 8 }}>Drawn {drawnOn} · {ranged.length} in the refill window · {overlaps.length} close draws</p>
      </div>
      <div className="rounded-2xl p-4 mt-3" style={{ background: TEAL_DIM, border: `1px solid ${BORDER}` }}>
        <p style={{ fontFamily: FONT_BODY, color: MUTED, fontSize: 11 }}>Quote · currency INR</p>
        <div className="flex items-center justify-between mt-2">
          <span style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 12.5 }}>Subtotal</span>
          <span style={{ fontFamily: FONT_MONO, color: TEXT, fontSize: 12.5 }}>{formatRupees(quote.subtotalPaise)}</span>
        </div>
        <div className="flex items-center justify-between mt-1">
          <span style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 12.5 }}>GST</span>
          <span style={{ fontFamily: FONT_MONO, color: TEXT, fontSize: 12.5 }}>{formatRupees(quote.taxPaise)}</span>
        </div>
        <div className="flex items-center justify-between mt-2">
          <span style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 13.5, fontWeight: 600 }}>Total</span>
          <span style={{ fontFamily: FONT_MONO, color: TEXT, fontSize: 18, fontWeight: 700 }}>{formatRupees(quote.totalPaise)}</span>
        </div>
      </div>
      <p className="mt-4" style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 12, fontWeight: 600 }}>Panels</p>
      <div className="flex flex-col gap-2 mt-2">
        {lines.map((line) => (
          <div key={line.sku} className="rounded-2xl px-3.5 py-3 flex items-center justify-between" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
            <div>
              <p style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 13, fontWeight: 600 }}>{line.panel.name}</p>
              <p style={{ fontFamily: FONT_BODY, color: FAINT, fontSize: 11 }}>Qty {line.quantity}</p>
            </div>
            <span style={{ fontFamily: FONT_MONO, color: TEXT, fontSize: 12.5 }}>{formatRupees(line.panel.pricePaise * line.quantity)}</span>
          </div>
        ))}
      </div>
      <label className="block mt-4" style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 12, fontWeight: 600 }}>
        Vitamin D tablets per day
        <input
          type="number"
          min="1"
          value={perDay}
          onChange={(event) => setPerDay(event.target.value)}
          className="mt-1.5 w-full rounded-xl px-3 py-2.5"
          style={{ fontFamily: FONT_BODY, color: TEXT, background: SURFACE, border: `1px solid ${BORDER}` }}
        />
      </label>
      <p style={{ fontFamily: FONT_BODY, color: MUTED, fontSize: 12.5, marginTop: 8 }}>{supplyCopy}</p>
      <p className="mt-4" style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 12, fontWeight: 600 }}>Family split</p>
      <div className="flex flex-col gap-2 mt-2">
        {shares.map((share) => {
          const person = MEMBERS.find((row) => row.id === share.memberId);
          return (
            <div key={share.memberId} className="rounded-2xl px-3.5 py-3 flex items-center justify-between" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
              <span style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 13 }}>{person?.name}</span>
              <span style={{ fontFamily: FONT_MONO, color: TEXT, fontSize: 12.5 }}>{formatRupees(share.sharePaise)}</span>
            </div>
          );
        })}
      </div>
      <label className="block mt-4" style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 12, fontWeight: 600 }}>
        Ledger access code
        <input
          type="password"
          value={accessCode}
          autoComplete="off"
          onChange={(event) => setAccessCode(event.target.value)}
          className="mt-1.5 w-full rounded-xl px-3 py-2.5"
          style={{ fontFamily: FONT_BODY, color: TEXT, background: SURFACE, border: `1px solid ${BORDER}` }}
        />
      </label>
      <button
        type="button"
        onClick={onSave}
        disabled={saving || accessCode.length === 0 || receipt != null}
        className="w-full mt-5 rounded-2xl py-3"
        style={{ background: TEAL, color: "#FFFFFF", fontFamily: FONT_BODY, fontSize: 14, fontWeight: 600 }}
      >
        Save quote
      </button>
      {receipt ? (
        <div className="mt-3">
          <p style={{ fontFamily: FONT_BODY, color: TEAL, fontSize: 12.5 }}>Saved invoice {receipt.invoiceId} for {formatRupees(receipt.amount)}.</p>
          {amountMismatch ? (
            <p style={{ fontFamily: FONT_BODY, color: DANGER, fontSize: 12.5, marginTop: 4 }}>
              The stored amount does not match the estimate on this screen. Catalog prices may have changed. The family split uses the stored amount.
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => { clearSavedQuote(quoteKey); setSaved(null); setReceiptTick((tick) => tick + 1); }}
            className="mt-2"
            style={{ fontFamily: FONT_BODY, color: MUTED, fontSize: 12.5 }}
          >
            Save another invoice
          </button>
        </div>
      ) : saved ? (
        <p style={{ fontFamily: FONT_BODY, color: TEAL, fontSize: 12.5, marginTop: 8 }}>Saved quote {saved.body?.id}.</p>
      ) : null}
      {saveError ? (
        <p style={{ fontFamily: FONT_BODY, color: DANGER, fontSize: 12.5, marginTop: 8 }}>{saveError}</p>
      ) : null}
    </div>
  );
}
