import http from "node:http";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import handler from "../../api/care/invoices.js";
import { MAX_INVOICE_BODY_BYTES, readLimitedJson } from "./readBody.js";

function jsonResponse() {
  let statusCode = 0;
  let payload = null;
  return {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      payload = body;
    },
    result() {
      return { statusCode, payload };
    },
  };
}

describe("invoice request body", () => {
  it("parses a small JSON object", async () => {
    const stream = Readable.from([Buffer.from('{"memberId":"m_yathi"}')]);
    await expect(readLimitedJson(stream)).resolves.toEqual({ memberId: "m_yathi" });
  });

  it("stops buffering once the body exceeds 64kb", async () => {
    const stream = Readable.from([Buffer.alloc(MAX_INVOICE_BODY_BYTES + 1, 97)]);
    await expect(readLimitedJson(stream)).rejects.toMatchObject({ statusCode: 413 });
  });

  it("returns 413 json from an HTTP server when the body is too large", async () => {
    const server = http.createServer((req, res) => {
      readLimitedJson(req).then(() => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{}");
      }, (error) => {
        const status = error?.statusCode === 413 ? 413 : 400;
        const message = status === 413 ? "Invoice request is too large" : "Invoice request was not valid JSON";
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message }));
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    try {
      const response = await new Promise((resolve, reject) => {
        const req = http.request({ hostname: "127.0.0.1", port, method: "POST", path: "/api/care/invoices" }, resolve);
        req.on("error", reject);
        req.end(Buffer.alloc(MAX_INVOICE_BODY_BYTES + 32, 97));
      });
      const chunks = [];
      for await (const chunk of response) chunks.push(chunk);
      expect(response.statusCode).toBe(413);
      expect(JSON.parse(Buffer.concat(chunks).toString("utf8"))).toEqual({ message: "Invoice request is too large" });
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("rejects an oversized Vercel post before the invoice handler runs", async () => {
    const req = Readable.from([Buffer.alloc(8, 97)]);
    req.method = "POST";
    req.headers = { "content-length": String(MAX_INVOICE_BODY_BYTES + 1), "x-ledger-access": "placeholder-yathi" };
    req.query = {};
    const res = jsonResponse();
    await handler(req, res);
    expect(res.result()).toEqual({ statusCode: 413, payload: { message: "Invoice request is too large" } });
  });
});
