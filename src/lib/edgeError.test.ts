import { describe, expect, it } from "vitest";
import { edgeErrorMessage } from "./edgeError";

describe("edgeErrorMessage", () => {
  it("identifies the Magento server DNS failure", async () => {
    const error = { context: new Response(JSON.stringify({ error: "name resolution failed" }), { status: 500 }) };
    expect(await edgeErrorMessage(error)).toContain("DNS");
  });

  it("preserves the actual Magento permission failure", async () => {
    const error = { message: "Edge Function returned a non-2xx status code", context: new Response(JSON.stringify({ error: "Magento_Catalog::products permission denied" }), { status: 500 }) };
    expect(await edgeErrorMessage(error)).toBe("Magento_Catalog::products permission denied");
  });
});