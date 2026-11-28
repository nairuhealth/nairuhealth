import { daysOfSupply } from "./money.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function fullSupplyDays(quantity, perDay) {
  const days = daysOfSupply(quantity, perDay);
  if (days == null) return null;
  return Math.floor(days);
}

export function refillPlan(medicine) {
  return {
    sku: medicine.sku,
    days: daysOfSupply(Number(medicine.quantity), Number(medicine.perDay)),
    noteText: medicine.note ?? "",
  };
}

const SAVE_REQUESTS_KEY = "care-ledger-pending-saves";
const SAVE_RECEIPTS_KEY = "care-ledger-receipts";
const pendingSaves = new Map();
const savedReceipts = new Map();
const inflightSaves = new Set();
const saveErrors = new Map();
const saveListeners = new Set();
let saveRevision = 0;

function notifySaves() {
  saveRevision += 1;
  for (const listener of [...saveListeners]) listener();
}

export function subscribeLedgerSaves(listener) {
  saveListeners.add(listener);
  return () => saveListeners.delete(listener);
}

export function ledgerSaveRevision() {
  return saveRevision;
}

export function saveInFlight(quoteKey) {
  return inflightSaves.has(quoteKey);
}

export function quoteSaveError(quoteKey) {
  return saveErrors.get(quoteKey) || null;
}

export function noteQuoteSaveError(quoteKey, message) {
  if (message) saveErrors.set(quoteKey, message);
  else saveErrors.delete(quoteKey);
  notifySaves();
}

export function beginSave(quoteKey) {
  inflightSaves.add(quoteKey);
  saveErrors.delete(quoteKey);
  notifySaves();
}

export function endSave(quoteKey) {
  inflightSaves.delete(quoteKey);
  notifySaves();
}

function readStoredRequests() {
  try {
    if (typeof sessionStorage === "undefined") return;
    const raw = sessionStorage.getItem(SAVE_REQUESTS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    for (const [key, id] of Object.entries(parsed)) {
      if (typeof key === "string" && typeof id === "string" && id) pendingSaves.set(key, id);
    }
  } catch {
    /* ignore unreadable storage */
  }
}

function readStoredReceipts() {
  try {
    if (typeof sessionStorage === "undefined") return;
    const raw = sessionStorage.getItem(SAVE_RECEIPTS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    for (const [key, receipt] of Object.entries(parsed)) {
      if (receipt && typeof receipt.invoiceId === "string" && Number.isSafeInteger(receipt.amount)) {
        savedReceipts.set(key, receipt);
      }
    }
  } catch {
    /* ignore unreadable storage */
  }
}

function writePendingSaves() {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(SAVE_REQUESTS_KEY, JSON.stringify(Object.fromEntries(pendingSaves)));
  } catch {
    /* ignore private mode or a full store */
  }
}

function writeReceipts() {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(SAVE_RECEIPTS_KEY, JSON.stringify(Object.fromEntries(savedReceipts)));
  } catch {
    /* ignore private mode or a full store */
  }
}

export function forgetCachedSaves() {
  pendingSaves.clear();
  savedReceipts.clear();
}

export function resetSaveRequests() {
  pendingSaves.clear();
  savedReceipts.clear();
  inflightSaves.clear();
  saveErrors.clear();
  writePendingSaves();
  writeReceipts();
  notifySaves();
}

export function savedReceipt(quoteKey) {
  readStoredReceipts();
  return savedReceipts.get(quoteKey) || null;
}

export function rememberReceipt(quoteKey, receipt) {
  readStoredRequests();
  readStoredReceipts();
  savedReceipts.set(quoteKey, receipt);
  if (receipt.requestId) pendingSaves.set(quoteKey, receipt.requestId);
  writePendingSaves();
  writeReceipts();
  notifySaves();
  return receipt;
}

export function clearSavedQuote(quoteKey) {
  readStoredRequests();
  readStoredReceipts();
  savedReceipts.delete(quoteKey);
  pendingSaves.delete(quoteKey);
  saveErrors.delete(quoteKey);
  writePendingSaves();
  writeReceipts();
  notifySaves();
}

export function saveOutcome(status, ok) {
  if (ok && Number.isInteger(status) && status >= 200 && status < 300) return "accepted";
  if (!Number.isInteger(status) || status >= 500 || status === 0) return "unknown";
  return "rejected";
}

export function rememberSaveRequest(quoteKey, outcome, requestId) {
  readStoredRequests();
  const current = pendingSaves.get(quoteKey) || "";
  if (outcome == null || outcome === "unknown" || outcome === "rejected") {
    if (current) return { quoteKey, id: current };
    if (outcome != null) return { quoteKey, id: "" };
    const id = crypto.randomUUID();
    pendingSaves.set(quoteKey, id);
    writePendingSaves();
    return { quoteKey, id };
  }
  if (!requestId || current === requestId) pendingSaves.delete(quoteKey);
  writePendingSaves();
  return { quoteKey, id: pendingSaves.get(quoteKey) || "" };
}

export function overlappingPairs(events) {
  const ordered = events
    .map((event) => ({ id: event.id, drawn: Date.parse(event.drawnOn) }))
    .sort((a, b) => a.drawn - b.drawn);
  const pairs = [];
  let start = 0;
  for (let end = 0; end < ordered.length; end++) {
    while (ordered[end].drawn - ordered[start].drawn >= WEEK_MS) start += 1;
    for (let i = start; i < end; i++) {
      pairs.push([ordered[i].id, ordered[end].id]);
    }
  }
  return pairs;
}
