import { ReactNode } from "react";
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
