import { handleInvoiceRequest } from "../../src/care/invoices.js";

function requestBody(body) {
  if (body == null || typeof body !== "object" || Array.isArray(body)) return null;
  return body;
}

export default async function handler(req, res) {
  try {
    const header = req.headers?.["x-ledger-access"];
    const accessCode = typeof header === "string" ? header : "";
    if (req.method === "POST") {
      const body = requestBody(req.body);
      if (!body) {
        res.status(400).json({ message: "Invoice request was not valid JSON" });
        return;
      }
      const result = await handleInvoiceRequest({
        method: "POST",
        accessCode: accessCode || body.accessCode || "",
        body,
      });
      res.status(result.status).json(result.body);
      return;
    }
    const memberId = typeof req.query?.memberId === "string" ? req.query.memberId : "";
    const result = await handleInvoiceRequest({ method: req.method, memberId, accessCode });
    res.status(result.status).json(result.body);
  } catch {
    res.status(500).json({ message: "The invoice could not be stored" });
  }
}
