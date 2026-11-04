import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { fetchAuditoriaPedido, type AuditoriaPedido, type NfFull, type NfItem } from "@/lib/auditApi";

const brl = (v: number | null | undefined) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");
const dh = (d?: string | null) => (d ? new Date(d).toLocaleString("pt-BR") : "—");

function Campo({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{k}</div>
      <div className="text-sm font-medium break-words">{v === null || v === undefined || v === "" ? "—" : v}</div>
    </div>
  );
}

function Itens({ itens, titulo }: { itens: NfItem[]; titulo: string }) {
  if (!itens?.length) return null;
  return (
    <div className="mt-3">
      <div className="text-xs font-bold uppercase text-muted-foreground mb-1">{titulo}</div>
      <div className="rounded-md border divide-y">
        {itens.map((i, k) => (
          <div key={k} className="flex flex-wrap items-center gap-x-3 px-3 py-1.5 text-sm">
            <span className="font-mono font-bold">{i.sku || "sem SKU"}</span>
            <span className="flex-1 min-w-[200px]">{i.descricao || "sem descrição"}</span>
            <span className="font-mono">{Number(i.qtd || 0)}×</span>
            <span className="font-mono font-bold">{brl(i.valor)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Ficha completa da NF: tudo o que o auditor precisa sem sair da tela. */
export function NfFicha({ nf, destaque }: { nf: NfFull; destaque?: "cancelada" | "atual" | "depois" }) {
  const cor = destaque === "cancelada" ? "border-destructive/60 bg-destructive/5" : destaque === "depois" ? "border-amber-500/60 bg-amber-500/5" : "border-primary/40";
  return (
    <div className={`rounded-lg border-2 p-4 ${cor}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-lg font-black text-primary">NF {nf.numero_pedido}</span>
        <Badge variant={nf.status_class === "cancelada" || nf.status_class === "devolvida" ? "destructive" : "outline"} className="text-sm">{nf.status}</Badge>
        <span className="font-mono text-sm">{dia(nf.data)}</span>
        <span className="ml-auto font-mono text-lg font-black">{brl(nf.valor_sem_frete)}</span>
      </div>

      <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-3">
        <Campo k="Vendedor" v={<b>{nf.vendedor}</b>} />
        <Campo k="Canal / categoria" v={[nf.categoria, nf.canal].filter(Boolean).join(" · ")} />
        <Campo k="Empresa" v={nf.empresa} />
        <Campo k="Tipo de cliente" v={nf.tipo_cliente} />
        <Campo k="Cliente" v={nf.nome_cliente || nf.cliente} />
        <Campo k="E-mail" v={nf.email} />
        <Campo k="Telefone" v={nf.telefone} />
        <Campo k="Cidade / UF" v={[nf.cidade, nf.estado].filter(Boolean).join(" / ")} />
        <Campo k="Forma de pagamento" v={nf.forma_pagto || nf.payment_method} />
        <Campo k="Transportadora / frete" v={[nf.transportadora, nf.tipo_frete].filter(Boolean).join(" · ")} />
        <Campo k="Valor sem frete / frete" v={`${brl(nf.valor_sem_frete)} / ${brl(nf.valor_frete)}`} />
        <Campo k="Total / desconto" v={`${brl(nf.valor_total)} / ${brl(nf.desconto)}`} />
        <Campo k="Ref. Magento (requisição)" v={nf.requisicao_parceiro} />
        <Campo k="Importada no sistema em" v={dh(nf.importado_em)} />
      </div>
      {nf.observacoes && <div className="mt-3 rounded bg-secondary p-2 text-sm"><b>Observações:</b> {nf.observacoes}</div>}
      <Itens itens={nf.itens} titulo="Itens da NF" />

      <div className="mt-3 rounded-md border border-blue-500/30 bg-blue-500/5 p-3">
        <div className="text-xs font-bold uppercase text-blue-600 mb-2">Pedido no Magento (site)</div>
        {nf.magento ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-3">
              <Campo k="Pedido" v={nf.magento.increment_id} />
              <Campo k="Status no Magento" v={<b>{nf.magento.status}</b>} />
              <Campo k="Data do pedido" v={dh(nf.magento.data)} />
              <Campo k="Plataforma" v={nf.magento.plataforma} />
              <Campo k="Cliente no site" v={nf.magento.cliente} />
              <Campo k="E-mail no site" v={nf.magento.email} />
              <Campo k="Total / frete / desconto" v={`${brl(nf.magento.total)} / ${brl(nf.magento.frete)} / ${brl(nf.magento.desconto)}`} />
              <Campo k="Pagamento / cupom" v={[nf.magento.pagamento, nf.magento.cupom && `cupom ${nf.magento.cupom}`].filter(Boolean).join(" · ")} />
            </div>
            {(() => {
              // Só pedidos de plataforma (Mercado Livre, Magalu, Amazon…) têm entrega comparável; Site/loja própria apenas mostra os dados.
              const e = nf.magento.entrega;
              const plataforma = nf.magento.plataforma && nf.magento.plataforma !== "Site" ? nf.magento.plataforma : null;
              const n = (v?: string | null) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
              const temEntrega = !!(e && (e.cidade || e.uf));
              const confere = plataforma && temEntrega && n(e!.cidade) === n(nf.cidade) && n(e!.uf) === n(nf.estado);
              return (
                <div className="mt-3 rounded border p-2 text-sm">
                  <div className="text-xs font-bold uppercase text-muted-foreground mb-1">Entrega</div>
                  <div><b>Envio no Magento:</b> {nf.magento.envio || "—"}</div>
                  <div><b>Plataforma:</b> {plataforma ? `${plataforma} (identificada pelo envio)` : nf.magento.envio ? "Loja própria (Site) — o envio não é de nenhuma plataforma" : "Não identificada: os dados de envio do pedido não vieram do Magento"}</div>
                  {temEntrega && (
                    <div><b>Endereço do pedido:</b> {[e!.nome, e!.rua, e!.cidade && `${e!.cidade}/${e!.uf || ""}`, e!.cep].filter(Boolean).join(" · ")}</div>
                  )}
                  {plataforma && (
                    temEntrega ? (
                      <div className={`mt-1 font-bold ${confere ? "text-emerald-600" : "text-destructive"}`}>
                        {confere ? "✔ Entrega confere com a NF" : `✖ Entrega NÃO confere: NF ${nf.cidade || "—"}/${nf.estado || "—"} × plataforma ${e!.cidade || "—"}/${e!.uf || "—"}`}
                      </div>
                    ) : (
                      <div className="mt-1 text-muted-foreground">Sem dados de entrega do pedido (rode Atualizar Tudo para trazê-los).</div>
                    )
                  )}
                </div>
              );
            })()}
            {nf.magento.observacao_cliente && <div className="mt-2 rounded bg-secondary p-2 text-sm"><b>Observação do cliente:</b> {nf.magento.observacao_cliente}</div>}
            <Itens itens={nf.magento.itens} titulo="Itens do pedido no site" />
          </>
        ) : (
          <div className="text-sm text-muted-foreground">
            {nf.requisicao_parceiro ? `Referência ${nf.requisicao_parceiro}, mas o pedido não está na base do Magento (rode Sincronizar Magento).` : "Esta NF não tem pedido do Magento (NF manual ou outro canal)."}
          </div>
        )}
      </div>

      <div className="mt-3 text-sm">
        {nf.validacao ? (
          <span className="rounded bg-emerald-500/10 px-2 py-1 font-semibold text-emerald-600">✔ Validada por {nf.validacao.por || "auditor"} em {dh(nf.validacao.em)}{nf.validacao.obs ? ` — ${nf.validacao.obs}` : ""}</span>
        ) : (
          <span className="rounded bg-destructive/10 px-2 py-1 font-semibold text-destructive">Ainda não validada</span>
        )}
      </div>
    </div>
  );
}

interface Props { open: boolean; onOpenChange: (v: boolean) => void; numero: string | null }

export default function PedidoAuditDialog({ open, onOpenChange, numero }: Props) {
  const [data, setData] = useState<AuditoriaPedido | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !numero) return;
    let alive = true;
    setLoading(true); setError(null); setData(null); setAviso(null);
    (async () => {
      let r = await fetchAuditoriaPedido(numero);
      // NF (ou NFs de origem/depois) com referência do Magento mas sem dados de envio: busca no Magento e recarrega a ficha.
      const falta = [r?.atual, ...(r?.origens || []), ...(r?.depois || [])]
        .filter((n): n is NonNullable<typeof n> => !!n && !!n.requisicao_parceiro && !(n.magento?.envio))
        .map((n) => n.requisicao_parceiro as string);
      if (falta.length > 0) {
        const resp = await supabase.functions.invoke("magento-order-shipping", { body: { refs: falta } });
        if (resp.error) {
          setAviso(`Não consegui buscar o envio no Magento: ${await edgeErrorMessage(resp.error)}`);
        } else {
          const problemas = ((resp.data?.results || []) as any[]).filter((x) => !x.found || x.gravado === false)
            .map((x) => `${x.ref}: ${x.error || (x.found === false ? "pedido não encontrado no Magento" : "buscado, mas não gravado — aplique o SQL da Fase 4")}`);
          if (problemas.length) setAviso(`Busca no Magento — ${problemas.join(" | ")}`);
        }
        r = await fetchAuditoriaPedido(numero);
      }
      return r;
    })()
      .then((r) => { if (alive) setData(r); })
      .catch((e) => { if (alive) setError(e?.message || "Falha ao carregar"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, numero]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl"><ShieldAlert className="w-6 h-6 text-destructive" /> Auditoria da NF {numero}</DialogTitle>
          <DialogDescription className="text-sm">
            Ficha completa da NF e das NFs canceladas/devolvidas do mesmo cliente nos 60 dias anteriores, para avaliar sem sair da tela.
          </DialogDescription>
        </DialogHeader>
        {loading && <div className="py-8 text-center text-sm text-muted-foreground">Carregando…</div>}
        {error && <div className="text-sm text-destructive">{error}</div>}
        {aviso && <div className="rounded border border-amber-500/50 bg-amber-500/10 p-2 text-sm text-amber-700 dark:text-amber-400">{aviso}</div>}
        {!loading && !error && !data?.atual && <div className="py-6 text-sm text-muted-foreground">Sem dados (ou você não tem permissão de auditoria).</div>}
        {data?.atual && (
          <div className="space-y-5">
            {data.origens.length > 0 && (
              <section>
                <h3 className="mb-2 text-base font-bold text-destructive">NF cancelada/devolvida de origem ({data.origens.length})</h3>
                <div className="space-y-3">{data.origens.map((n) => <NfFicha key={n.numero_pedido} nf={n} destaque="cancelada" />)}</div>
              </section>
            )}
            <section>
              <h3 className="mb-2 text-base font-bold text-primary">{data.origens.length ? "NF analisada (refeita)" : "NF analisada"}</h3>
              <NfFicha nf={data.atual} destaque="atual" />
            </section>
            {data.depois.length > 0 && (
              <section>
                <h3 className="mb-2 text-base font-bold text-amber-600">Pedidos do mesmo cliente depois ({data.depois.length})</h3>
                <div className="space-y-3">{data.depois.map((n) => <NfFicha key={n.numero_pedido} nf={n} destaque="depois" />)}</div>
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
