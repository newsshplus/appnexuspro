import { beforeEach, describe, expect, it } from "vitest";
import { clearMenuPreferenceCache, readMenuPreferenceCache, writeMenuPreferenceCache } from "./menuPreferenceCache";

describe("cache da organização do menu", () => {
  beforeEach(() => window.localStorage.clear());

  it("mantém a organização por utilizador", () => {
    const layout = { groupOrder: ["vendas", "conta"] };
    expect(writeMenuPreferenceCache("user-1", layout)).toBe(true);
    expect(readMenuPreferenceCache("user-1")).toEqual(layout);
    expect(readMenuPreferenceCache("user-2")).toBeNull();
  });

  it("limpa somente a organização do utilizador restaurado", () => {
    writeMenuPreferenceCache("user-1", { collapsed: true });
    writeMenuPreferenceCache("user-2", { collapsed: false });
    clearMenuPreferenceCache("user-1");
    expect(readMenuPreferenceCache("user-1")).toBeNull();
    expect(readMenuPreferenceCache("user-2")).toEqual({ collapsed: false });
  });
});
