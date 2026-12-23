import { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Loader2 } from "lucide-react";

export const brl = (v: number | null | undefined) =>
  (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const brl2 = (v: number | null | undefined) =>
  (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const pct = (v: number, d = 0) => `${v.toFixed(d)}%`;

export function Kpi({ icon: Icon, label, value, sub, tone }: { icon: any; label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <Card className="p-2.5 sm:p-3 min-w-0">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground flex items-center gap-1"><Icon className="h-3 w-3" /> {label}</p>
      <p className={`text-lg sm:text-2xl font-black mt-1 ${tone || ""}`}>{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </Card>
  );
}

export function Loading() {
  return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <Card className="p-8 text-center text-xs text-muted-foreground">{children}</Card>;
}

/** Busca todas as linhas de uma query paginando de 1000 em 1000 (limite do PostgREST). */
export async function fetchAll<T = any>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>, max = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export function NeedsSql({ file = "docs/ANALISES_PRODUTO_HORARIO.sql" }: { file?: string }) {
  return <Empty>Esta análise precisa do SQL <b>{file}</b> no Supabase. Depois de rodar, atualize a página.</Empty>;
}

/** Leitura que não pode falhar calada: sem isto, um erro do banco vira lista vazia na tela. */
export async function must<T = any>(q: PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> { const { data, error } = await q; if (error) throw error; return data || []; }
/** Leitura de apoio: se falhar, a análise segue sem ela e `parts` guarda o que faltou, para a tela avisar. */
export async function soft<T = any>(parts: string[], label: string, q: Promise<T[]>): Promise<T[]> { try { return await q; } catch (e: any) { console.error(`Leitura de ${label}:`, e?.message || e); parts.push(label); return []; } }
export interface ReadState { failed: boolean; parts: string[] }
export const READ_OK: ReadState = { failed: false, parts: [] };
export function ReadFailed({ onRetry }: { onRetry: () => void }) {
  return <Card role="alert" className="space-y-3 border-amber-500/50 p-6 text-center text-sm"><p><b>Não foi possível ler os dados agora.</b> Isto não quer dizer que não há nada aqui.</p><Button size="sm" variant="outline" onClick={onRetry}>Tentar de novo</Button></Card>;
}
export function ReadPartial({ parts, onRetry }: { parts: string[]; onRetry: () => void }) {
  return parts.length ? <Card role="alert" className="border-amber-500/50 bg-amber-500/5 p-3 text-xs">Faltou ler: <b>{parts.join(", ")}</b>. A análise abaixo está sem essa parte: tente de novo antes de decidir. <button type="button" className="font-semibold underline" onClick={onRetry}>Tentar de novo</button></Card> : null;
}
