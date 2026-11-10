import { describe, expect, it } from "vitest";
import { magentoResultFailure } from "./magento-result";

describe("Magento operation confirmation", () => {
  it("does not confirm the legacy simulated connection", () => {
    expect(magentoResultFailure({ success: true, message: "Conexão simulada com sucesso para magento2" })).not.toBeNull();
  });
  it("does not confirm partial synchronization as success", () => {
    expect(magentoResultFailure({ success: true, warning: "name resolution failed" })).toBe("name resolution failed");
  });
  it("does not discard a products error returned in a successful HTTP response", () => {
    expect(magentoResultFailure({ error: "Magento products 401" })).toBe("Magento products 401");
  });
  it("allows a confirmed operation without assuming zero products means failure", () => {
    expect(magentoResultFailure({ success: true })).toBeNull();
  });
});