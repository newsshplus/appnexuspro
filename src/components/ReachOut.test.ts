import { expect, it } from "vitest";
import { firstName } from "./ReachOut";
it("saúda pessoa pelo primeiro nome e empresa sem nome", () => { expect(["MARIA souza", "José Sá", "Distribuidora X", "Silva & Cia LTDA", "Cliente", "", null].map(firstName)).toEqual(["Maria", "José", "", "", "", "", ""]); });
