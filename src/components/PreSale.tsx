import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Ship } from "lucide-react";
import { toast } from "sonner";
import CustomerNote from "@/components/CustomerNote";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCrossSell } from "@/hooks/useCrossSell";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { demandForecast } from "@/lib/intelligence/demand";
import { preSale, type Arriving, type PreItem } from "@/lib/intelligence/preSale";
import { buyersFor } from "@/lib/intelligence/productMoves";
import { seasonQuery } from "@/lib/intelligence/queries";
import { brl, brl2, fetchAll } from "@/pages/intelligence/shared";
import { mailto } from "../../supabase/functions/_shared/recovery";

const br = (d: Date) => d.toLocaleDateString("pt-BR"), key = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, "");
const RESERVED: Record<string, number> = {};
const offer = (i: PreItem, name = "") => `Olá${name ? `, ${name.split(/\s+/)[0]}` : ""}!\n\n${i.name} está a caminho e deve chegar ao nosso estoque por volta de ${br(i.eta)}. Estamos separando unidades antes da chegada.${i.price ? `\n\nValor: ${brl2(i.price)} em até 10x${i.priceVista ? ` ou ${brl2(i.priceVista)} no Pix ou boleto` : ""}.` : ""}\n\nA data é uma previsão e pode mudar com o transporte. Quer que eu reserve para você?`;

/** Pré-venda do que está no navio: quanto dá para prometer, com que data e quem já demonstrou interesse. Nada é enviado sozinho. */
export default function PreSale({ products, bufferDays }: { products: Arriving[]; bufferDays: number }) {
  const season = useQuery(seasonQuery), sold = useCrossSell(true), cfg = useSavedConfig("pre_venda_reservas", RESERVED);
  const wait = useQuery({ queryKey: ["waitlist-open"], staleTime: 60_000, retry: false, queryFn: () => fetchAll<{ sku: string; quantity: number; contact_name: string | null; contact_phone: string | null }>((a, b) => (supabase as any).from("whatsapp_product_waitlist").select("id,sku,quantity,contact_name,contact_phone").eq("status", "waiting").order("id").range(a, b)) });
  const [keep, setKeep] = useState(30), [open, setOpen] = useState<string | null>(null), [qty, setQty] = useState("");
  const list = useMemo(() => {
    const f = season.data ? demandForecast(season.data, new Date(), 180) : null, w = new Map<string, number>(); (wait.data || []).forEach((x) => w.set(key(x.sku), (w.get(key(x.sku)) || 0) + (Number(x.quantity) || 1)));
    return preSale(products, new Map((f?.products || []).map((p) => [key(p.sku), p])), w, cfg.value, keep, bufferDays);
  }, [products, season.data, wait.data, cfg.value, keep, bufferDays]);
  const buyers = useMemo(() => (sold.data ? buyersFor(sold.data.rows) : null), [sold.data]);
  const reserve = async (i: PreItem) => { const n = Math.round(Number(qty)); if (!Number.isFinite(n) || n < 0) return; try { await cfg.save((c) => ({ ...c, [i.sku]: n })); toast.success("Total reservado salvo."); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } };
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Ship className="h-4 w-4" />Vender antes de chegar</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap items-end gap-3"><label className="text-xs">Guardar para atraso ou avaria (%)<Input type="number" min={0} max={90} className="h-9 w-24" value={keep} onChange={(e) => setKeep(Math.max(0, Math.min(90, Number(e.target.value) || 0)))} /></label>
          <Button size="sm" variant="outline" disabled={!list.length} onClick={() => downloadCsv("pre-venda.csv", ["SKU", "Produto", "Chega ao estoque", "A caminho", "Estoque", "Dias sem produto", "Lista de espera", "Reservado", "Pode vender"], list.map((i) => [i.sku, i.name, br(i.eta), i.coming, i.stock, i.gapDays, i.wait, i.reserved, i.free]))}>CSV</Button></div>
        {(cfg.failed || wait.isError) && <p className="text-xs text-amber-600">Não consegui ler {[cfg.failed && "as reservas", wait.isError && "a lista de espera"].filter(Boolean).join(" e ")}. A quantidade livre pode estar maior que a real: confira antes de prometer.</p>}
        {!list.length ? <p className="text-muted-foreground">Nenhuma compra a caminho com previsão de chegada na planilha.</p> : <p><b>{brl(list.reduce((a, i) => a + i.value, 0))}</b> em produtos que já podem ser oferecidos. Primeiro, os que vão faltar no estoque antes da chegada.</p>}
        {list.slice(0, 40).map((i) => { const isOpen = open === i.sku, people = isOpen ? (wait.data || []).filter((w) => key(w.sku) === i.sku) : [], like = isOpen && buyers ? buyers(i.sku, i.name, 8) : []; return (
          <div key={i.sku} className="space-y-2 rounded-md border p-3 text-xs">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><b className="break-words text-sm">{i.name}</b><p className="text-muted-foreground">{i.sku} · chega por volta de {br(i.eta)} · {i.coming} a caminho · {i.stock} em estoque</p>{i.gapDays > 0 && <p className="font-semibold text-rose-600">{i.outIn === 0 ? "Já está sem estoque" : `Deve ficar ${i.gapDays} dias sem estoque`}</p>}{(i.wait > 0 || i.reserved > 0) && <p>{i.wait} na lista de espera, {i.reserved} reservadas</p>}</div><div className="shrink-0 text-right"><b className="text-sm">{i.free} livres</b>{i.value > 0 && <p>{brl(i.value)}</p>}</div></div>
            <Button size="sm" variant="outline" onClick={() => { setOpen(isOpen ? null : i.sku); setQty(String(i.reserved || "")); }}>{isOpen ? "Fechar" : "Oferecer"}</Button>
            {isOpen && <div className="space-y-2 border-t pt-2">
              <div className="flex flex-wrap items-end gap-2"><Button size="sm" onClick={() => navigator.clipboard.writeText(offer(i)).then(() => toast.success("Texto copiado."), () => toast.error("O navegador não deixou copiar."))}>Copiar oferta</Button><label>Total já reservado<Input type="number" min={0} className="h-9 w-24" value={qty} onChange={(e) => setQty(e.target.value)} /></label><Button size="sm" variant="outline" disabled={!cfg.ready || qty === ""} onClick={() => void reserve(i)}>Salvar</Button></div>
              {[...people.map((p) => ({ name: p.contact_name || "Cliente", phone: p.contact_phone || "", email: "", why: `está na lista de espera (${p.quantity})` })), ...like.map((p) => ({ name: p.name, phone: p.phone, email: p.email, why: `comprou ${p.bought}` }))].map((p, n) => <div key={n} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"><span className="min-w-0 break-words"><b>{p.name || p.email}</b><span className="block text-muted-foreground">{p.why}{p.phone ? ` · ${p.phone}` : ""}</span></span><span className="flex gap-1">{p.email && <a className="inline-flex h-8 items-center rounded-md border px-2" href={mailto(p.email, { subject: `${i.name}: reserva antes da chegada`, body: offer(i, p.name) })}>E-mail</a>}<CustomerNote person={{ name: p.name, phone: p.phone, email: p.email }} /></span></div>)}
              {!people.length && !like.length && <p className="text-muted-foreground">Nenhum cliente com interesse conhecido neste tipo de produto.</p>}
              <p className="text-muted-foreground">Ao reservar, anote o cliente com a data de {br(i.eta)}: o retorno aparece em Meu dia.</p></div>}
          </div>); })}
        <p className="text-xs text-muted-foreground">A data soma {bufferDays} dias à previsão do navio. O preço é o do site: valor cheio em até 10x e o à vista no Pix ou boleto. A reserva não baixa estoque no Magento.</p>
      </CardContent>
    </Card>);
}
