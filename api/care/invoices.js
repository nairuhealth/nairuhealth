import { handleInvoiceRequest } from "../../src/care/invoices.js";

export default function handler(req, res) {
  const memberId = typeof req.query?.memberId === "string" ? req.query.memberId : "";
  const header = req.headers?.["x-ledger-access"];
  const accessCode = typeof header === "string" ? header : "";
  const result = handleInvoiceRequest({
    method: req.method,
    memberId,
    accessCode: accessCode || req.body?.accessCode || "",
    body: req.body,
  });
  res.status(result.status).json(result.body);
}
