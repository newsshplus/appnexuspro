import { describe, expect, it } from "vitest";
import { edgeErrorMessage } from "./edgeError";

describe("edgeErrorMessage", () => {
  it("explains an empty HTTP failure instead of exposing the generic SDK message", async () => {
    expect(await edgeErrorMessage({ context: new Response("", { status: 504 }) })).toContain("HTTP 504");
  });

  it("preserves plain text diagnostics", async () => {
    expect(await edgeErrorMessage({ context: new Response("WORKER_LIMIT", { status: 500 }) })).toBe("WORKER_LIMIT");
  });

  it("prefers provider details over a generic error", async () => {
    expect(await edgeErrorMessage({ context: new Response(JSON.stringify({ error: "Provider request failed", details: "Missing orders permission" }), { status: 403 }) })).toBe("Missing orders permission");
  });

  it("identifies the Magento server DNS failure", async () => {
    const error = { context: new Response(JSON.stringify({ error: "name resolution failed" }), { status: 500 }) };
    expect(await edgeErrorMessage(error)).toContain("DNS");
  });

  it("preserves the actual Magento permission failure", async () => {
    const error = { message: "Edge Function returned a non-2xx status code", context: new Response(JSON.stringify({ error: "Magento_Catalog::products permission denied" }), { status: 500 }) };
    expect(await edgeErrorMessage(error)).toBe("Magento_Catalog::products permission denied");
  });
});