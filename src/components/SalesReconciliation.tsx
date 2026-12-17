import { useState } from "react";
import { Loader2, SearchCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { loadSheetOrders } from "@/services/salesSheetSync";

/**
 * Conciliação planilha × sistema (a mesma base do Power BI).
 * Lê a planilha de vendas AGORA (sem gravar nada), lê o banco no mesmo período e mostra, por status,
 * quanto cada lado soma e quais notas explicam a diferença.
 */

const brl = (n: number) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const idKey = (s: unknown) => String(s ?? "").trim().replace(/\.0+$/, "").toLowerCase();

interface Props {
  dateFrom: string;
  dateTo: string;
}

interface Agg { value: number; count: number }
type Side = "sheet" | "db";

function groupLabel(status: unknown): string {
  const s = norm(status);
  if (s === "" || s === "faturada") return "Faturada";
  if (s.startsWith("cancel")) return "Cancelada";
  if (s.startsWith("dev")) return "Devolvida";
  return String(status).trim() || "Faturada";
}

function summarize(rows: any[]) {
  const byGroup = new Map<string, Agg>();
  const interna: Agg = { value: 0, count: 0 };
  const byOrder = new Map<string, { value: number; status: string; empresa: string; vendedora: string; data: string }>();
  for (const r of rows) {
    const label = groupLabel(r.status);
    const v = Number(r.valor_sem_frete) || 0;
    const g = byGroup.get(label) || { value: 0, count: 0 };
    g.value += v; g.count += 1;
    byGroup.set(label, g);
    if (label === "Faturada" && norm(r.categoria) === "interna") { interna.value += v; interna.count += 1; }
    const k = idKey(r.numero_pedido);
    const o = byOrder.get(k) || { value: 0, status: label, empresa: r.empresa || "", vendedora: r.vendedora || "", data: String(r.data_pedido || "").slice(0, 10) };
    o.value += v;
    byOrder.set(k, o);
  }
  return { byGroup, interna, byOrder };
}

async function loadDbRows(from: string, to: string): Promise<any[]> {
  const all: any[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await supabase
      .from("sales_orders")
      .select("id,numero_pedido,data_pedido,status,categoria,empresa,vendedora,valor_sem_frete")
      .gte("data_pedido", from)
      .lte("data_pedido", to)
      .order("id", { ascending: true })
      .range(offset, offset + 999);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    offset += 1000;
    if (data.length < 1000) break;
  }
  return all;
}

export function SalesReconciliation({ dateFrom, dateTo }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<null | {
    sheet: ReturnType<typeof summarize>;
    db: ReturnType<typeof summarize>;
    onlySheet: Array<[string, any]>;
    onlyDb: Array<[string, any]>;
    differ: Array<[string, any, any]>;
    sheetRows: number;
    dbRows: number;
  }>(null);

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await loadSheetOrders();
      if (!loaded.ok) throw new Error(loaded.message);
      const from = dateFrom.slice(0, 10);
      const to = dateTo.slice(0, 10);
      const sheetRows = loaded.mapped.filter((r: any) => String(r.data_pedido).slice(0, 10) >= from && String(r.data_pedido).slice(0, 10) <= to);
      const dbRows = await loadDbRows(from, to);
      const sheet = summarize(sheetRows);
      const db = summarize(dbRows);

      const onlySheet: Array<[string, any]> = [];
      const onlyDb: Array<[string, any]> = [];
      const differ: Array<[string, any, any]> = [];
      sheet.byOrder.forEach((s, k) => {
        const d = db.byOrder.get(k);
        if (!d) onlySheet.push([k, s]);
        else if (Math.abs(s.value - d.value) > 0.01 || s.status !== d.status) differ.push([k, s, d]);
      });
      db.byOrder.forEach((d, k) => { if (!sheet.byOrder.has(k)) onlyDb.push([k, d]); });
      const byAbs = (a: number, b: number) => Math.abs(b) - Math.abs(a);
      onlySheet.sort((a, b) => byAbs(a[1].value, b[1].value));
      onlyDb.sort((a, b) => byAbs(a[1].value, b[1].value));
      differ.sort((a, b) => byAbs(a[1].value - a[2].value, b[1].value - b[2].value));
      setResult({ sheet, db, onlySheet, onlyDb, differ, sheetRows: sheetRows.length, dbRows: dbRows.length });
    } catch (e: any) {
      setError(e?.message || "Falha ao conferir a planilha");
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const groups = result
    ? Array.from(new Set([...result.sheet.byGroup.keys(), ...result.db.byGroup.keys()])).sort((a, b) => (a === "Faturada" ? -1 : b === "Faturada" ? 1 : a.localeCompare(b)))
    : [];
  const get = (side: Side, g: string): Agg => (result ? (side === "sheet" ? result.sheet : result.db).byGroup.get(g) : undefined) || { value: 0, count: 0 };
  const total = (side: Side) => groups.reduce((s, g) => s + get(side, g).value, 0);
  const totalCount = (side: Side) => groups.reduce((s, g) => s + get(side, g).count, 0);

  const Diff = ({ a, b }: { a: number; b: number }) => {
    const d = a - b;
    return <span className={Math.abs(d) < 0.01 ? "text-success" : "text-destructive font-semibold"}>{Math.abs(d) < 0.01 ? "✓ igual" : brl(d)}</span>;
  };

  return (
    <div className="rounded-lg border border-border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><SearchCheck className="w-4 h-4 text-primary" />Conferir com a planilha / Power BI</h3>
          <p className="text-xs text-foreground/80 mt-1">Lê a planilha agora (sem gravar nada) e compara, no período {dateFrom.slice(0, 10)} a {dateTo.slice(0, 10)}, o que a planilha soma com o que o sistema tem.</p>
        </div>
        <Button size="sm" onClick={run} disabled={loading} className="gap-2">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <SearchCheck className="w-4 h-4" />}
          {loading ? "Conferindo..." : "Conferir agora"}
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {result && (
        <div className="space-y-5">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Planilha (Power BI)</TableHead>
                <TableHead className="text-right">Sistema</TableHead>
                <TableHead className="text-right">Diferença</TableHead>
                <TableHead className="text-right whitespace-nowrap">Linhas (planilha / sistema)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((g) => (
                <TableRow key={g}>
                  <TableCell className="font-medium">{g}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{brl(get("sheet", g).value)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{brl(get("db", g).value)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap"><Diff a={get("sheet", g).value} b={get("db", g).value} /></TableCell>
                  <TableCell className="text-right whitespace-nowrap">{get("sheet", g).count} / {get("db", g).count}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                <TableCell>Total</TableCell>
                <TableCell className="text-right whitespace-nowrap">{brl(total("sheet"))}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{brl(total("db"))}</TableCell>
                <TableCell className="text-right whitespace-nowrap"><Diff a={total("sheet")} b={total("db")} /></TableCell>
                <TableCell className="text-right whitespace-nowrap">{totalCount("sheet")} / {totalCount("db")}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-foreground/80">Faturada de categoria "Interna" (o sistema não conta)</TableCell>
                <TableCell className="text-right whitespace-nowrap">{brl(result.sheet.interna.value)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{brl(result.db.interna.value)}</TableCell>
                <TableCell />
                <TableCell className="text-right whitespace-nowrap">{result.sheet.interna.count} / {result.db.interna.count}</TableCell>
              </TableRow>
              <TableRow className="font-semibold">
                <TableCell>Faturamento válido do sistema (Faturada − Interna)</TableCell>
                <TableCell className="text-right whitespace-nowrap">{brl(get("sheet", "Faturada").value - result.sheet.interna.value)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{brl(get("db", "Faturada").value - result.db.interna.value)}</TableCell>
                <TableCell className="text-right whitespace-nowrap"><Diff a={get("sheet", "Faturada").value - result.sheet.interna.value} b={get("db", "Faturada").value - result.db.interna.value} /></TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>

          {result.onlySheet.length === 0 && result.onlyDb.length === 0 && result.differ.length === 0 ? (
            <p className="text-sm text-success">✓ Nenhuma nota diverge entre a planilha e o sistema neste período.</p>
          ) : (
            <div className="grid gap-5 lg:grid-cols-3">
              <OrderList title={`Só na planilha (${result.onlySheet.length}) — não chegaram ao sistema`} rows={result.onlySheet.slice(0, 40).map(([k, s]) => [k, s.empresa, s.status, brl(s.value)])} />
              <OrderList title={`Só no sistema (${result.onlyDb.length}) — sumiram/foram renomeadas na planilha`} rows={result.onlyDb.slice(0, 40).map(([k, d]) => [k, d.empresa, d.status, brl(d.value)])} />
              <OrderList title={`Valor ou status diferente (${result.differ.length})`} rows={result.differ.slice(0, 40).map(([k, s, d]) => [k, `${s.status} → ${d.status}`, brl(s.value), brl(d.value)])} extra="planilha / sistema" />
            </div>
          )}
          <p className="text-xs text-foreground/70">Planilha: {result.sheetRows} linhas no período · Sistema: {result.dbRows} linhas no período. Se "Só na planilha" aparecer, use Atualizar para sincronizar.</p>
        </div>
      )}
    </div>
  );
}

function OrderList({ title, rows, extra }: { title: string; rows: string[][]; extra?: string }) {
  return (
    <div className="min-w-0">
      <h4 className="text-xs font-semibold text-foreground mb-2">{title}</h4>
      {rows.length === 0 ? (
        <p className="text-xs text-foreground/70">Nenhuma.</p>
      ) : (
        <div className="max-h-64 overflow-auto rounded border border-border">
          <table className="w-full text-xs">
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-border/60 last:border-0">
                  {r.map((c, j) => <td key={j} className={j === 0 ? "px-2 py-1 font-mono" : "px-2 py-1 whitespace-nowrap"}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {extra && <p className="text-[11px] text-foreground/60 mt-1">{extra}</p>}
    </div>
  );
}
