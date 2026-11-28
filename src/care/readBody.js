export const MAX_INVOICE_BODY_BYTES = 64 * 1024;

export function invoiceBodyFailure(error) {
  if (error?.statusCode === 413) {
    return { status: 413, body: { message: "Invoice request is too large" } };
  }
  return { status: 400, body: { message: "Invoice request was not valid JSON" } };
}

export function readLimitedJson(stream, maxBytes = MAX_INVOICE_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let received = 0;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };
    const stopBuffering = () => {
      if (typeof stream.pause === "function") stream.pause();
      if (typeof stream.removeAllListeners === "function") stream.removeAllListeners("data");
      stream.on("data", () => {});
      if (typeof stream.resume === "function") stream.resume();
    };
    stream.on("data", (chunk) => {
      if (settled) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      received += bytes.length;
      if (received > maxBytes) {
        chunks.length = 0;
        const error = new Error("payload too large");
        error.statusCode = 413;
        stopBuffering();
        finish(error);
        return;
      }
      chunks.push(bytes);
    });
    stream.on("end", () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        finish(null, {});
        return;
      }
      try {
        finish(null, JSON.parse(raw));
      } catch (error) {
        finish(error);
      }
    });
    stream.on("error", (error) => finish(error));
  });
}
