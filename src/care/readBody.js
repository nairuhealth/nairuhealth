export const MAX_INVOICE_BODY_BYTES = 64 * 1024;

export function readLimitedJson(stream, maxBytes = MAX_INVOICE_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let received = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      if (typeof stream.destroy === "function") stream.destroy();
      reject(error);
    };
    stream.on("data", (chunk) => {
      if (settled) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      received += bytes.length;
      if (received > maxBytes) {
        const error = new Error("payload too large");
        error.statusCode = 413;
        fail(error);
        return;
      }
      chunks.push(bytes);
    });
    stream.on("end", () => {
      if (settled) return;
      settled = true;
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
    stream.on("error", (error) => fail(error));
  });
}
