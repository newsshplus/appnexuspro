import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { dayAgo } from "@/lib/intelligence/queries";
import { supplierScore, type PriceGroup, type Shipment } from "@/lib/intelligence/supplierScore";
import { fetchAll } from "@/pages/intelligence/shared";

interface Product { supplier: string; sku: string; sold: number }
const n1 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), key = (s: unknown) => String(s ?? "").trim().toUpperCase();

/** Nota de cada fornecedor por prazo, constância, preço e devolução, e pedidos que já passaram do prazo de costume. */
export default function SupplierScore({ shipments, prices, products }: { shipments: Shipment[]; prices: PriceGroup[]; products: Product[] }) {
  const back = useQuery({ queryKey: ["returned-skus"], staleTime: 30 * 60_000, retry: false, queryFn: () => fetchAll<{ sku: string; quantidade: number | null }>((a, b) => (supabase as any).from("sales_orders").select("id,sku,quantidade").eq("status_class", "devolvida").gte("data_pedido", dayAgo(365)).order("id").range(a, b)) });
  const rows = useMemo(() => {
    const returned = new Map<string, number>(); (back.data || []).forEach((r) => returned.set(key(r.sku), (returned.get(key(r.sku)) || 0) + (Number(r.quantidade) || 1)));
    // Produto comprado de mais de um fornecedor não diz de quem veio a unidade devolvida.
    const owners = new Map<string, Set<string>>(), one = new Map<string, Product>(); products.forEach((p) => { if (!p.sku) return; const k = key(p.sku); owners.set(k, (owners.get(k) || new Set<string>()).add(key(p.supplier))); one.set(k, p); });
    const sold = back.data ? [...one].filter(([k]) => owners.get(k)!.size === 1).map(([k, p]) => ({ supplier: p.supplier, sold: p.sold + (returned.get(k) || 0), returned: returned.get(k) || 0 })) : [];
    return supplierScore(shipments, prices, sold);
  }, [shipments, prices, products, back.data]);
  const late = rows.flatMap((r) => r.late.map((l) => ({ ...l, supplier: r.supplier }))).sort((a, b) => b.days - b.usual - (a.days - a.usual)), rated = rows.filter((r) => r.note !== null), rest = rows.length - rated.length;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base"><span className="flex items-center gap-2"><Award className="h-4 w-4" />Nota dos fornecedores</span><Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv("nota-fornecedores.csv", ["Fornecedor", "Pedidos", "Nota", "Prazo", "Constância", "Preço", "Devolução"], rows.map((r) => [r.supplier, r.orders, r.note === null ? "" : n1(r.note), ...["prazo", "constancia", "preco", "devolucao"].map((k) => { const p = r.parts.find((x) => x.key === k); return p ? n1(p.note) : ""; })]))}>CSV</Button></CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {late.length > 0 && <div className="rounded-md border border-amber-500/60 p-3 text-xs"><b className="text-sm">Cobrar agora: {late.length} {late.length === 1 ? "pedido pago passou" : "pedidos pagos passaram"} do prazo de costume</b>{late.slice(0, 10).map((l) => <p key={`${l.supplier}-${l.order}`} className="mt-1 flex justify-between gap-2"><span className="min-w-0 break-words">{l.supplier} · pedido {l.order}</span><span className="shrink-0">{Math.round(l.days)} dias; costuma levar {Math.round(l.usual)}</span></p>)}</div>}
        {back.isError && <p className="text-xs text-amber-600">Não consegui ler as devoluções: a nota está sem essa parte.</p>}
        {!rated.length ? <p className="text-muted-foreground">Ainda não dá para dar nota. São precisos 3 embarques com data de pagamento e de saída da China, em pelo menos 2 fornecedores, ou produtos comparáveis.</p> : <div className="grid gap-2 md:grid-cols-2">{rated.map((r) => <div key={r.supplier} className="rounded-md border p-3 text-xs"><p className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{r.supplier}</b><b className={`shrink-0 text-lg ${r.note! >= 6 ? "text-emerald-600" : r.note! < 4 ? "text-rose-600" : ""}`}>{n1(r.note!)}</b></p>{r.parts.map((p) => <p key={p.key} className="flex justify-between gap-2 border-t py-1"><span><b>{p.label}</b><span className="block text-muted-foreground">{p.fact}</span></span><span className="shrink-0 font-mono">{n1(p.note)}</span></p>)}</div>)}</div>}
        <p className="text-xs text-muted-foreground">Nota de 0 a 10. Em prazo, ritmo e devolução, 5 é a média entre os seus fornecedores. O tempo de navio não conta, porque não depende da fábrica.{rest > 0 && ` ${rest} fornecedor(es) sem dados suficientes.`}</p>
      </CardContent>
    </Card>);
}
