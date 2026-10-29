import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, ShieldAlert } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { fetchAuditoriaCancelamentos, ALERT_LABEL, type AuditCancelled, type AuditItem } from "@/lib/auditApi";

const brl = (v: number) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (d: string) => (d ? d.split("-").reverse().join("/") : "—");

function Itens({ itens }: { itens: AuditItem[] }) {
  if (!itens?.length) return <span className="text-muted-foreground">sem itens</span>;
  return (
    <ul className="space-y-0.5">
      {itens.map((i, k) => (
        <li key={k} className="font-mono text-[11px]">
          <span className="font-bold">{i.sku}</span> · {i.descricao || "—"} · {Number(i.qtd || 0)}× · {brl(i.valor)}
        </li>
      ))}
    </ul>
  );
}

interface Props { open: boolean; onOpenChange: (v: boolean) => void; vendedor: string | null; from: string; to: string }

/** Detalhe, por vendedor, dos pedidos cancelados/devolvidos e dos pedidos que o mesmo cliente fez depois. Só auditor. */
export default function CancelamentosAuditDialog({ open, onOpenChange, vendedor, from, to }: Props) {
  const [rows, setRows] = useState<AuditCancelled[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !vendedor) return;
    let alive = true;
    setLoading(true); setError(null);
    fetchAuditoriaCancelamentos(from, to, vendedor === "N/A" ? "" : vendedor)
      .then((r) => { if (alive) setRows(r); })
      .catch((e) => { if (alive) setError(e?.message || "Falha ao carregar a auditoria"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, vendedor, from, to]);

  const suspeitos = rows.filter((r) => r.alertas.length > 0).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldAlert className="w-5 h-5 text-destructive" /> Auditoria de cancelamentos — {vendedor}</DialogTitle>
          <DialogDescription>
            Período {dia(from)} a {dia(to)}. Mostra cada NF cancelada/devolvida e os pedidos que o mesmo cliente fez depois (até 60 dias),
            para identificar pedido do site puxado em nome de vendedor, cancelado e refeito.
          </DialogDescription>
        </DialogHeader>

        {loading && <div className="text-sm text-muted-foreground py-6 text-center">Carregando…</div>}
        {error && <div className="text-sm text-destructive py-4">{error}</div>}
        {!loading && !error && rows.length === 0 && (
          <div className="text-sm text-muted-foreground py-6 text-center">Nenhum cancelamento ou devolução deste vendedor no período (ou você não tem permissão de auditoria).</div>
        )}

        {!loading && rows.length > 0 && (
          <>
            <div className="text-xs text-muted-foreground">{rows.length} NF(s) · <b className={suspeitos ? "text-destructive" : ""}>{suspeitos} com alerta</b></div>
            <div className="space-y-3">
              {rows.map((r) => (
                <div key={r.numero_pedido} className={`rounded-lg border p-3 ${r.alertas.length ? "border-destructive/50 bg-destructive/5" : "border-border"}`}>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-primary">NF {r.numero_pedido}</span>
                    <Badge variant="destructive" className="text-[10px]">{r.status}</Badge>
                    <span className="font-mono">{dia(r.data)}</span>
                    <span>· Vendedor: <b>{r.vendedor || "—"}</b></span>
                    <span>· Canal: {r.canal || "—"}{r.requisicao_parceiro ? ` · Magento ${r.requisicao_parceiro}` : ""}</span>
                    <span className="ml-auto font-mono font-bold">{brl(r.valor)}</span>
                  </div>
                  <div className="text-xs mt-1">Cliente: <b>{r.cliente || "—"}</b></div>
                  <div className="mt-1"><Itens itens={r.itens} /></div>

                  {r.alertas.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {r.alertas.map((a) => (
                        <span key={a} className="inline-flex items-center gap-1 rounded bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                          <AlertTriangle className="w-3 h-3" /> {ALERT_LABEL[a]}
                        </span>
                      ))}
                    </div>
                  )}

                  {r.substitutos.length > 0 && (
                    <div className="mt-2 space-y-2 border-l-2 border-amber-500/60 pl-3">
                      {r.substitutos.map((s) => (
                        <div key={s.numero_pedido} className="text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <ArrowRight className="w-3 h-3 text-amber-600" />
                            <span className="font-mono font-bold text-primary">NF {s.numero_pedido}</span>
                            <Badge variant="outline" className="text-[10px]">{s.status}</Badge>
                            <span className="font-mono">{dia(s.data)} (+{s.dias_depois}d)</span>
                            <span>· Vendedor: <b className={s.vendedor_diferente ? "text-destructive" : ""}>{s.vendedor || "—"}</b></span>
                            <span>· Canal: {s.canal || "—"}{s.requisicao_parceiro ? ` · Magento ${s.requisicao_parceiro}` : ""}</span>
                            <span className="ml-auto font-mono font-bold">{brl(s.valor)}</span>
                          </div>
                          <div className="mt-0.5"><Itens itens={s.itens} /></div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
