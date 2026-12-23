import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Cell, NewTitle, Plan, Title } from "@/lib/intelligence/receivables";
import { fetchAll } from "@/pages/intelligence/shared";

const db = supabase as any, KEY = ["receivables"];
export const receivablesQuery = { queryKey: KEY, staleTime: 60_000, retry: false, queryFn: () => fetchAll<Title>((a, b) => db.from("receivables").select("*").order("due_on").order("id").range(a, b), 50000) };
export function useReceivables() {
  const client = useQueryClient(), q = useQuery(receivablesQuery), again = () => client.invalidateQueries({ queryKey: KEY });
  const change = async (ids: string[], v: Partial<Title> & { note?: string }) => { for (let i = 0; i < ids.length; i += 100) { const { data, error } = await db.from("receivables").update(v).in("id", ids.slice(i, i + 100)).select("*"); if (error) throw error; const m = new Map((data as Title[]).map((t) => [t.id, t])); client.setQueryData<Title[]>(KEY, (l) => l?.map((t) => m.get(t.id) ?? t)); if (m.size < ids.slice(i, i + 100).length) throw new Error("você não pode alterar este título"); } };
  const add = async (l: Partial<Title>[]) => { try { for (let i = 0; i < l.length; i += 200) { const { error } = await db.from("receivables").insert(l.slice(i, i + 200)); if (error) throw error; } } finally { await again(); } };
  /** Pode repetir sem medo: o que já entrou é reconhecido pela chave do título. */
  const runPlan = async (p: Plan, closeGone: boolean, today: string) => {
    try {
      for (let i = 0; i < p.add.length; i += 200) { const { error } = await db.from("receivables").insert(p.add.slice(i, i + 200) as NewTitle[]); if (error) throw error; }
      const jobs = [...p.change, ...(closeGone ? p.gone.map((t) => ({ id: t.id, v: { status: "pago" as const, paid_amount: Number(t.amount), paid_on: today, note: "Não veio na última planilha" } })) : [])];
      for (let i = 0; i < jobs.length; i += 10) { const r = await Promise.all(jobs.slice(i, i + 10).map((j) => db.from("receivables").update(j.v).eq("id", j.id))), bad = r.find((x) => x.error); if (bad) throw bad.error; }
    } finally { await again(); }
  };
  const remove = async (id: string) => { const { error } = await db.from("receivables").delete().eq("id", id); if (error) throw error; client.setQueryData<Title[]>(KEY, (l) => l?.filter((t) => t.id !== id)); };
  return { ...q, change, add, runPlan, remove };
}
/** Abre xlsx, xls ou csv. CSV de banco costuma vir em Windows-1252. */
export async function readFile(file: File): Promise<Cell[][][]> {
  if (file.size > 15 * 1024 * 1024) throw new Error("arquivo maior que 15 MB"); const { read, utils } = await import("xlsx"), buf = await file.arrayBuffer(); let wb;
  if (/\.(csv|txt)$/i.test(file.name)) { let t: string; try { t = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { t = new TextDecoder("windows-1252").decode(buf); } wb = read(t, { type: "string", raw: true }); } else wb = read(new Uint8Array(buf), { type: "array" });
  return wb.SheetNames.map((n) => utils.sheet_to_json<Cell[]>(wb.Sheets[n], { header: 1, raw: true, defval: "", blankrows: true }));
}
export interface SaleFound { order: string; date: string; name: string; email: string; phone: string; total: number }
export async function findSale(text: string): Promise<SaleFound[]> {
  const t = text.trim().replace(/[^\w-]/g, ""); if (t.length < 3) throw new Error("digite pelo menos 3 letras ou números do pedido");
  const { data, error } = await db.from("sales_orders").select("id,numero_pedido,data_pedido,nome_cliente,cliente,customer_email,customer_phone,valor_total").or(`numero_pedido.ilike.${t}%,requisicao_parceiro.ilike.${t}%`).order("data_pedido", { ascending: false }).limit(100); if (error) throw error;
  const m = new Map<string, SaleFound>(); for (const r of data || []) { const g = m.get(r.numero_pedido) ?? { order: r.numero_pedido, date: String(r.data_pedido || "").slice(0, 10), name: r.nome_cliente || r.cliente || "", email: r.customer_email || "", phone: r.customer_phone || "", total: 0 }; g.total += Number(r.valor_total) || 0; m.set(r.numero_pedido, g); }
  return [...m.values()].slice(0, 15);
}
