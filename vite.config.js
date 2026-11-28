import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { handleInvoiceRequest } from "./src/care/invoices.js";

process.env.CARE_MEMBER_ACCESS ??= "m_yathi=placeholder-yathi,m_parent=placeholder-parent";

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function careInvoiceApi() {
  return {
    name: "care-invoice-api",
    configureServer(server) {
      const ledgerFile = join(process.cwd(), "data", "care-ledger.sqlite");
      mkdirSync(dirname(ledgerFile), { recursive: true });
      process.env.CARE_LEDGER_DB ??= ledgerFile;
      server.middlewares.use("/api/care/invoices", (req, res) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const send = (result) => {
          res.statusCode = result.status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(result.body));
        };
        const headerCode = req.headers["x-ledger-access"];
        const accessCode = typeof headerCode === "string" ? headerCode : "";
        if (req.method === "GET") {
          send(handleInvoiceRequest({
            method: "GET",
            memberId: url.searchParams.get("memberId") ?? "",
            accessCode: accessCode || url.searchParams.get("accessCode") || "",
          }));
          return;
        }
        if (req.method !== "POST") {
          send(handleInvoiceRequest({ method: req.method }));
          return;
        }
        readJson(req).then(
          (body) => send(handleInvoiceRequest({ method: "POST", accessCode: accessCode || body.accessCode || "", body })),
          () => send({ status: 400, body: { message: "Invoice request was not valid JSON" } }),
        );
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), careInvoiceApi()],
  test: {
    server: {
      deps: {
        external: ["node:sqlite"],
      },
    },
  },
});
