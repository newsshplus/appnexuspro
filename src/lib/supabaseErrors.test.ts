import { describe, expect, it } from "vitest";
import { isMissingSchemaError } from "./supabaseErrors";

describe("isMissingSchemaError", () => {
  it("reconhece uma tabela ausente no schema cache", () => {
    expect(isMissingSchemaError({
      code: "PGRST205",
      message: "Could not find the table 'public.user_menu_preferences' in the schema cache",
    }, "user_menu_preferences")).toBe(true);
  });

  it("não confunde outra tabela ausente com a tabela esperada", () => {
    expect(isMissingSchemaError({
      code: "PGRST205",
      message: "Could not find the table 'public.other_table' in the schema cache",
    }, "user_menu_preferences")).toBe(false);
  });

  it("não trata erros de permissão como migração pendente", () => {
    expect(isMissingSchemaError({ code: "42501", message: "permission denied" })).toBe(false);
  });
});
