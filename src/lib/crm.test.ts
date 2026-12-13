import { describe, expect, it } from "vitest";

const normalizePhone = (value: string | null | undefined) => {
  const normalized = (value ?? "").replace(/\D/g, "");
  return normalized || null;
};

describe("CRM contact normalization", () => {
  it("normalizes phone numbers without changing their digits", () => {
    expect(normalizePhone("+351 912-345-678")).toBe("351912345678");
    expect(normalizePhone("(11) 99999-0000")).toBe("11999990000");
  });

  it("returns null for missing or non-numeric phone values", () => {
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("abc")).toBeNull();
  });
});
