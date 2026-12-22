import { useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { analyzeQuality, type QualityIssue, type QualityReport } from "@/lib/customer-quality";

const LABEL: Record<QualityIssue, string> = { sem_contato: "Sem nenhum contato", sem_telefone: "Sem telefone", telefone_invalido: "Telefone inválido", sem_email: "Sem e-mail", duplicado: "Possível duplicado" };
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const cell = (v: unknown) => { const s = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };

/** Cadastros com problema, do cliente que mais compra para o que menos compra. Só aponta; não altera nada. */
export default function CustomerQualityPanel() {
  const [report, setReport] = useState<QualityReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<QualityIssue | "todos">("todos");
  const load = useCallback(async () => {
    setReport(null); setFailed(false);
    try { setReport(analyzeQuality((await loadPurchaseRows()).rows)); }
    catch (e: any) { setFailed(true); toast.error("Erro ao analisar cadastros: " + (e?.message || e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useOnDataChanged(load);
  const rows = useMemo(() => (report?.rows || []).filter((r) => filter === "todos" || r.issues.includes(filter)), [report, filter]);

  const exportCsv = () => {
    const lines = [["Cliente", "Telefone", "E-mail", "Vendedor", "Pedidos", "Total", "Última compra", "Problemas", "Detalhe"].map(cell).join(";"),
      ...rows.map((r) => [r.name, r.phone, r.email, r.seller, r.orders, r.total.toFixed(2).replace(".", ","), r.lastDate, r.issues.map((i) => LABEL[i]).join(", "), r.detail].map(cell).join(";"))];
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "qualidade-cadastros.csv"; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Qualidade dos cadastros</CardTitle>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={exportCsv} disabled={!rows.length}>Exportar CSV</Button><Button size="sm" variant="outline" onClick={() => void load()}>Atualizar</Button></div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {failed ? <p className="text-destructive">Não foi possível carregar os pedidos. Clique em Atualizar.</p> : !report ? <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" /></div> : report.total === 0 ? <p className="text-muted-foreground">Nenhum pedido faturado encontrado.</p> : (
          <>
            <p className="text-muted-foreground"><b className="text-foreground">{report.reachableValuePct.toFixed(0)}%</b> do valor comprado vem de clientes com telefone válido. {report.ok} de {report.total} cadastros estão completos.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={filter === "todos" ? "default" : "outline"} onClick={() => setFilter("todos")}>Todos ({report.rows.length})</Button>
              {(Object.keys(LABEL) as QualityIssue[]).map((i) => <Button key={i} size="sm" variant={filter === i ? "default" : "outline"} onClick={() => setFilter(i)}>{LABEL[i]} ({report.counts[i]})</Button>)}
            </div>
            {rows.slice(0, 100).map((r) => (
              <div key={r.key} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
                <div className="min-w-0"><p className="truncate font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{r.issues.map((i) => LABEL[i]).join(" · ")}{r.detail && ` · ${r.detail}`}</p></div>
                <p className="text-xs text-muted-foreground">{brl(r.total)} · {r.orders} pedido(s){r.seller && ` · ${r.seller}`}</p>
              </div>))}
            {rows.length > 100 && <p className="text-xs text-muted-foreground">Mostrando 100 de {rows.length}. O CSV traz todos.</p>}
            <p className="text-xs text-muted-foreground">Os dados vêm dos pedidos dos últimos ~2,5 anos. Corrija na origem (Magento, PDV ou planilha): esta tela não altera nem une cadastros.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
