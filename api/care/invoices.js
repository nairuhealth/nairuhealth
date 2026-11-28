import { handleInvoiceRequest } from "../../src/care/invoices.js";
import { MAX_INVOICE_BODY_BYTES, invoiceBodyFailure, readLimitedJson } from "../../src/care/readBody.js";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};

function declaredLength(headers) {
  const raw = headers?.["content-length"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const length = Number(value);
  return Number.isFinite(length) ? length : 0;
}

export default async function handler(req, res) {
  try {
    if (req.method === "POST") {
      if (declaredLength(req.headers) > MAX_INVOICE_BODY_BYTES) {
        res.status(413).json({ message: "Invoice request is too large" });
        return;
      }
      let body = req.body;
      if (typeof body === "string" || Buffer.isBuffer(body)) {
        if (Buffer.byteLength(body) > MAX_INVOICE_BODY_BYTES) {
          res.status(413).json({ message: "Invoice request is too large" });
          return;
        }
        try {
          body = body.length === 0 ? {} : JSON.parse(body.toString("utf8"));
        } catch (error) {
          const failure = invoiceBodyFailure(error);
          res.status(failure.status).json(failure.body);
          return;
        }
      } else if (body == null && typeof req.on === "function") {
        try {
          body = await readLimitedJson(req);
        } catch (error) {
          const failure = invoiceBodyFailure(error);
          res.status(failure.status).json(failure.body);
          return;
        }
      } else if (body != null && typeof body === "object" && !Array.isArray(body)) {
        if (Buffer.byteLength(JSON.stringify(body)) > MAX_INVOICE_BODY_BYTES) {
          res.status(413).json({ message: "Invoice request is too large" });
          return;
        }
      }
      if (body == null || typeof body !== "object" || Array.isArray(body)) {
        res.status(400).json({ message: "Invoice request was not valid JSON" });
        return;
      }
      const header = req.headers?.["x-ledger-access"];
      const accessCode = typeof header === "string" ? header : "";
      const result = await handleInvoiceRequest({
        method: "POST",
        accessCode: accessCode || body.accessCode || "",
        body,
      });
      res.status(result.status).json(result.body);
      return;
    }
    const header = req.headers?.["x-ledger-access"];
    const accessCode = typeof header === "string" ? header : "";
    const memberId = typeof req.query?.memberId === "string" ? req.query.memberId : "";
    const after = typeof req.query?.after === "string" ? req.query.after : "";
    const result = await handleInvoiceRequest({ method: req.method, memberId, accessCode, after });
    res.status(result.status).json(result.body);
  } catch {
    res.status(500).json({ message: "The invoice could not be stored" });
  }
}
