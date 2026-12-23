// Empresas recém-abertas pela CNPJá (sem rede, para poder ser testada). Formato conferido na biblioteca oficial @cnpja/sdk 1.9.1.
import { isValidCnpj, onlyDigits, type CnpjInfo } from "./cnpj.ts";

export const SEGMENTS = [
  { id: "oficina", label: "Oficinas e autopeças", codes: ["4520001", "4530703", "4543900"] },
  { id: "ferragem", label: "Ferragens e material de construção", codes: ["4744001", "4744005", "4744099", "4672900"] },
  { id: "obra", label: "Construtoras e reformas", codes: ["4120400", "4330402", "4330404", "4330499"] },
  { id: "instalador", label: "Eletricistas, hidráulica e ar-condicionado", codes: ["4321500", "4322301", "4322302"] },
  { id: "metal", label: "Serralherias, solda e usinagem", codes: ["2542000", "2512800", "2539001"] },
  { id: "madeira", label: "Marcenarias", codes: ["3101200"] },
  { id: "logistica", label: "Depósitos e transportadoras", codes: ["5211799", "4930202"] },
  { id: "locacao", label: "Locação e manutenção de máquinas", codes: ["7732201", "7739099", "3314710"] },
  { id: "mercado", label: "Mercados", codes: ["4711302", "4712100"] },
] as const;
export const UFS = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");
export const PAGE = 20;
export interface NewCompany { cnpj: string; name: string; alias: string; opened: string; size: string; equity: number | null; activity: string; city: string; uf: string; phone: string; mobile: boolean; email: string; accountant: boolean; crm?: "mine" | "other" }
export interface Filters { segments: string[]; codes: string; uf: string; ddd: string; days: number; mei: boolean; phone: boolean }

/** Monta a pesquisa. Devolve texto quando falta algo, para não gastar crédito com busca aberta demais. */
export function searchQuery(f: Partial<Filters>, now = new Date()): URLSearchParams | string {
  const typed = String(f.codes || "").split(/[,;\s]+/).filter(Boolean).map((c) => c.replace(/\D/g, ""));
  if (typed.some((c) => c.length !== 7)) return "Cada código de atividade (CNAE) tem 7 números.";
  const codes = [...new Set([...SEGMENTS.filter((s) => (f.segments || []).includes(s.id)).flatMap((s) => [...s.codes]), ...typed])].slice(0, 30);
  if (!codes.length) return "Escolha pelo menos um tipo de empresa.";
  const uf = String(f.uf || ""), ddd = String(f.ddd || "").replace(/\D/g, ""), days = [15, 30, 60, 90, 180].includes(Number(f.days)) ? Number(f.days) : 60;
  if (uf && !UFS.includes(uf)) return "Estado inválido."; if (ddd && !/^[1-9][1-9]$/.test(ddd)) return "O DDD tem 2 números.";
  const p = new URLSearchParams({ limit: String(PAGE), "mainActivity.id.in": codes.map(Number).join(","), "founded.gte": new Date(now.getTime() - (days + 0.125) * 86400_000).toISOString().slice(0, 10), "status.id.in": "2", "head.eq": "true" });
  if (uf) p.set("address.state.in", uf); if (ddd) p.set("phones.area.in", ddd); if (f.phone !== false) p.set("phones.ex", "true"); if (!f.mei) p.set("company.simei.optant.eq", "false");
  return p;
}
/** MEI traz o CPF no fim da razão social: não mostra nem guarda. */
const cleanName = (v: unknown) => String(v || "").replace(/\s+\d{11}$/, "").trim().slice(0, 160);
const contact = (r: any) => {
  const phones: any[] = Array.isArray(r?.phones) ? r.phones : [], emails: any[] = Array.isArray(r?.emails) ? r.emails : [], p = phones.find((x) => x?.type === "MOBILE") || phones[0], e = emails.find((x) => x?.ownership !== "ACCOUNTING") || emails[0];
  return { phone: p?.number ? `${p.area || ""}${p.number}`.replace(/\D/g, "") : "", mobile: p?.type === "MOBILE", email: String(e?.address || "").toLowerCase().slice(0, 160), accountant: e?.ownership === "ACCOUNTING" };
};
export function readCompany(r: any): NewCompany | null {
  const cnpj = onlyDigits(r?.taxId); if (!isValidCnpj(cnpj)) return null;
  return { cnpj, name: cleanName(r.company?.name) || cnpj, alias: cleanName(r.alias), opened: String(r.founded || "").slice(0, 10), size: String(r.company?.size?.text || "").slice(0, 40), equity: Number(r.company?.equity) || null, activity: String(r.mainActivity?.text || "").slice(0, 160), city: String(r.address?.city || "").slice(0, 80), uf: String(r.address?.state || "").slice(0, 2), ...contact(r) };
}
/** Mesmo formato da consulta gratuita, para a importação do CRM servir às duas fontes. E-mail do contador fica de fora. */
export function officeInfo(r: any): CnpjInfo | null {
  const c = readCompany(r); if (!c) return null; const a = r.address || {};
  return { cnpj: c.cnpj, razao_social: c.name, situacao: String(r.status?.text || "").toUpperCase() || null, abertura: c.opened || null, porte: c.size || null, capital: c.equity, cnae: c.activity || null, endereco: [[a.street, a.number].filter(Boolean).join(", "), a.details, a.district, [a.city, a.state].filter(Boolean).join("/"), a.zip && `CEP ${String(a.zip).replace(/^(\d{5})(\d{3})$/, "$1-$2")}`].filter(Boolean).join(" - ") || null, telefone: c.phone || null, email: c.accountant ? null : c.email || null };
}
export function apiProblem(status: number): string {
  if (status === 401 || status === 403) return "A CNPJá recusou a chave. Um administrador precisa conferir a chave cadastrada.";
  if (status === 402) return "Os créditos da CNPJá acabaram. Eles renovam no mês que vem, ou com um plano maior.";
  if (status === 429) return "Muitas buscas seguidas, ou os créditos da CNPJá acabaram. Espere um minuto e tente de novo.";
  if (status === 400) return "A CNPJá não aceitou esses filtros. Confira os códigos de atividade.";
  return "A CNPJá não respondeu agora. Tente de novo em alguns minutos.";
}
