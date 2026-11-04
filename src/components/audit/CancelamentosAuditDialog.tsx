import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, ShieldAlert } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import PedidoAuditDialog from "@/components/audit/PedidoAuditDialog";
import { Badge } from "@/components/ui/badge";
import { fetchAuditoriaCancelamentos, ALERT_LABEL, type AuditCancelled, type AuditItem } from "@/lib/auditApi";

const brl = (v: number) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (d: string) => (d ? d.split("-").reverse().join("/") : "—");

/** Origem do pedido: veio do Magento (site)? e já foi validado por um auditor? */
function Origem({ req, noMagento, magentoStatus, validado, validadoPor, validadoEm }: {
  req: string | null; noMagento: boolean; magentoStatus: string | null; validado: boolean; validadoPor: string | null; validadoEm: string | null;
}) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
      {noMagento ? (
        <span className="rounded bg-blue-500/10 px-1.5 py-0.5 font-semibold text-blue-600">Pedido do Magento (site) {req}{magentoStatus ? ` · status Magento: ${magentoStatus}` : ""}</span>
      ) : req ? (
        <span className="rounded bg-amber-500/10 px-1.5 py-0.5 font-semibold text-amber-600">Referência Magento {req} (pedido não encontrado na base do Magento)</span>
      ) : (
        <span className="rounded bg-secondary px-1.5 py-0.5 text-muted-foreground">Sem pedido do Magento (NF manual / outro canal)</span>
      )}
      {validado ? (
        <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-semibold text-emerald-600">✔ Validado por {validadoPor || "auditor"}{validadoEm ? ` em ${new Date(validadoEm).toLocaleDateString("pt-BR")}` : ""}</span>
      ) : (
        <span className="rounded bg-destructive/10 px-1.5 py-0.5 font-semibold text-destructive">Não validado</span>
      )}
    </div>
  );
}

function Itens({ itens, fallback }: { itens: AuditItem[]; fallback?: AuditItem[] }) {
  const usaMagento = (!itens?.length || itens.every((i) => !i.sku && !i.descricao)) && !!fallback?.length;
  if (usaMagento) itens = fallback!;
  if (!itens?.length) return <span className="text-muted-foreground">sem itens</span>;
  return (
    <ul className="space-y-0.5">
      {itens.map((i, k) => (
        <li key={k} className="font-mono text-sm">
          <span className="font-bold">{i.sku || "sem SKU"}</span> · {i.descricao || "sem descrição"} · {Number(i.qtd || 0)}× · {brl(i.valor)}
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
  const [ficha, setFicha] = useState<string | null>(null);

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

  // Críticos: mudança de vendedor, mesmo pedido do Magento com outro vendedor, site em nome de vendedor. "recriado" sozinho é informativo.
  const critico = (r: AuditCancelled) => r.alertas.some((a) => a !== "recriado");
  const suspeitos = rows.filter(critico).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[85vh] overflow-y-auto">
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
            <div className="text-sm text-muted-foreground">{rows.length} NF(s) · <b className={suspeitos ? "text-destructive" : ""}>{suspeitos} com alerta crítico</b></div>
            <div className="space-y-3">
              {rows.map((r) => (
                <div key={r.numero_pedido} className={`rounded-lg border p-3 ${critico(r) ? "border-destructive/50 bg-destructive/5" : "border-border"}`}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono font-bold text-primary">NF {r.numero_pedido}</span>
                    <Badge variant="destructive" className="text-xs">{r.status}</Badge>
                    <span className="font-mono">{dia(r.data)}</span>
                    <span>· Vendedor: <b>{r.vendedor || "—"}</b></span>
                    <span>· Canal: {r.canal || "—"}{r.requisicao_parceiro ? ` · Magento ${r.requisicao_parceiro}` : ""}</span>
                    <span className="ml-auto font-mono font-bold text-base">{brl(r.valor)}</span>
                    <button className="text-xs underline text-primary" onClick={() => setFicha(r.numero_pedido)}>ver ficha completa</button>
                  </div>
                  <div className="text-sm mt-1">Cliente: <b>{r.cliente || "—"}</b></div>
                  <div className="mt-1"><Itens itens={r.itens} fallback={r.itens_magento} /></div>
                  <Origem req={r.requisicao_parceiro} noMagento={r.no_magento} magentoStatus={r.magento_status} validado={r.validado} validadoPor={r.validado_por} validadoEm={r.validado_em} />

                  {r.alertas.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {r.alertas.map((a) => (
                        <span key={a} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold ${a === "recriado" ? "bg-secondary text-muted-foreground" : "bg-destructive/10 text-destructive"}`}>
                          <AlertTriangle className="w-3 h-3" /> {ALERT_LABEL[a]}
                        </span>
                      ))}
                    </div>
                  )}

                  {r.substitutos.length > 0 && (
                    <div className="mt-2 space-y-2 border-l-2 border-amber-500/60 pl-3">
                      {r.substitutos.map((s) => (
                        <div key={s.numero_pedido} className="text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <ArrowRight className="w-3 h-3 text-amber-600" />
                            <span className="font-mono font-bold text-primary">NF {s.numero_pedido}</span>
                            <Badge variant="outline" className="text-xs">{s.status}</Badge>
                            <span className="font-mono">{dia(s.data)} (+{s.dias_depois}d)</span>
                            <span>· Vendedor: <b className={s.vendedor_diferente ? "text-destructive" : ""}>{s.vendedor || "—"}</b></span>
                            <span>· Canal: {s.canal || "—"}{s.requisicao_parceiro ? ` · Magento ${s.requisicao_parceiro}` : ""}</span>
                            <span className="ml-auto font-mono font-bold text-base">{brl(s.valor)}</span>
                            <button className="text-xs underline text-primary" onClick={() => setFicha(s.numero_pedido)}>ver ficha completa</button>
                          </div>
                          <div className="mt-0.5"><Itens itens={s.itens} fallback={s.itens_magento} /></div>
                          <Origem req={s.requisicao_parceiro} noMagento={s.no_magento} magentoStatus={s.magento_status} validado={s.validado} validadoPor={s.validado_por} validadoEm={s.validado_em} />
                          {s.mesmo_magento && <div className="mt-1 text-xs font-semibold text-destructive">⚠ Mesmo pedido do Magento da NF cancelada acima, com outro vendedor</div>}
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
      <PedidoAuditDialog open={!!ficha} onOpenChange={(v) => { if (!v) setFicha(null); }} numero={ficha} />
    </Dialog>
  );
}
