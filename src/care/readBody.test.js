import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { MAX_INVOICE_BODY_BYTES, readLimitedJson } from "./readBody.js";

describe("invoice request body", () => {
  it("parses a small JSON object", async () => {
    const stream = Readable.from([Buffer.from('{"memberId":"m_yathi"}')]);
    await expect(readLimitedJson(stream)).resolves.toEqual({ memberId: "m_yathi" });
  });

  it("stops reading once the body exceeds 64kb", async () => {
    const stream = Readable.from([Buffer.alloc(MAX_INVOICE_BODY_BYTES + 1, 97)]);
    await expect(readLimitedJson(stream)).rejects.toMatchObject({ statusCode: 413 });
  });
});
