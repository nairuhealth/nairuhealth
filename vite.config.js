import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { handleInvoiceRequest } from "./src/care/invoices.js";
import { readLimitedJson } from "./src/care/readBody.js";

function invoiceMiddleware(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  const send = (result) => {
    res.statusCode = result.status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(result.body));
  };
  const headerCode = req.headers["x-ledger-access"];
  const accessCode = typeof headerCode === "string" ? headerCode : "";
  const fail = () => send({ status: 500, body: { message: "The invoice could not be stored" } });
  if (req.method === "GET") {
    handleInvoiceRequest({
      method: "GET",
      memberId: url.searchParams.get("memberId") ?? "",
      accessCode,
    }).then(send, fail);
    return;
  }
  if (req.method !== "POST") {
    handleInvoiceRequest({ method: req.method }).then(send, fail);
    return;
  }
  readLimitedJson(req).then((body) => {
    if (body == null || typeof body !== "object" || Array.isArray(body)) {
      send({ status: 400, body: { message: "Invoice request was not valid JSON" } });
      return;
    }
    return handleInvoiceRequest({
      method: "POST",
      accessCode: accessCode || body.accessCode || "",
      body,
    }).then(send, fail);
  }, (error) => {
    if (error?.statusCode === 413) {
      send({ status: 413, body: { message: "Invoice request is too large" } });
      return;
    }
    send({ status: 400, body: { message: "Invoice request was not valid JSON" } });
  });
}

function careInvoiceApi() {
  return {
    name: "care-invoice-api",
    configureServer(server) {
      server.middlewares.use("/api/care/invoices", invoiceMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/care/invoices", invoiceMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), careInvoiceApi()],
});
