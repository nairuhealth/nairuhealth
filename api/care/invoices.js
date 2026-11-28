import { handleInvoiceRequest } from "../../src/care/invoices.js";

export default function handler(req, res) {
  const memberId = typeof req.query?.memberId === "string" ? req.query.memberId : "";
  const result = handleInvoiceRequest({ method: req.method, memberId, body: req.body });
  res.status(result.status).json(result.body);
}
