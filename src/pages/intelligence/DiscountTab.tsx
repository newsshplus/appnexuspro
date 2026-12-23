import { useEffect, useMemo, useState } from "react";
import { BadgePercent, Scale, ShieldCheck, TrendingDown } from "lucide-react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { conversionByBucket, discountPct, type DiscOrder } from "@/lib/intelligence/discounts";
import DiscountEffectCard from "@/components/DiscountEffectCard";
import { Empty, Kpi, Loading, READ_OK, ReadFailed, ReadPartial, brl, must, pct, soft, type ReadState } from "./shared";

interface Req { status: string; requested_pct: number; requested_by: string }

/** #3 — Inteligência de desconto: quanto custa, se converte e quem concede mais. */
export default function DiscountTab() {
  const { isAdmin, user } = useAuth();
  const [days, setDays] = useState(90);
  const [orders, setOrders] = useState<DiscOrder[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [loading, setLoading] = useState(true);
  const [read, setRead] = useState<ReadState>(READ_OK);
  const [again, setAgain] = useState(0), retry = () => setAgain((n) => n + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); const parts: string[] = [];
      try {
        const since = new Date(Date.now() - days * 86400000).toISOString();
        const [o, r] = await Promise.all([
          must<DiscOrder>((supabase as any).from("pdv_orders").select("seller_id, seller_name, subtotal, discount_value, total_value, status, items").gte("created_at", since).limit(5000)),
          soft<Req>(parts, "pedidos de desconto", must<Req>((supabase as any).from("pdv_discount_requests").select("status, requested_pct, requested_by").gte("created_at", since).limit(2000))),
        ]);
        if (alive) { setOrders(o); setReqs(r); setRead({ failed: false, parts }); }
      } catch (e: any) { if (!alive) return; setRead({ failed: true, parts: [] }); toast.error("Erro ao carregar descontos: " + (e?.message || e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [days, again]);

  const mine = useMemo(() => (isAdmin ? orders : orders.filter((o) => o.seller_id === user?.id)), [orders, isAdmin, user?.id]);
  const buckets = useMemo(() => conversionByBucket(mine), [mine]);

  const kpi = useMemo(() => {
    const paid = mine.filter((o) => o.status === "paid");
    const withDisc = mine.filter((o) => discountPct(o) > 0.001);
    const noDisc = mine.filter((o) => discountPct(o) <= 0.001);
    const rate = (l: DiscOrder[]) => (l.length ? (l.filter((o) => o.status === "paid").length / l.length) * 100 : 0);
    const cost = paid.reduce((a, o) => a + Number(o.discount_value || 0), 0);
    const gross = paid.reduce((a, o) => a + Number(o.total_value || 0) + Number(o.discount_value || 0), 0);
    return { cost, costPct: gross ? (cost / gross) * 100 : 0, rateWith: rate(withDisc), rateWithout: rate(noDisc), nWith: withDisc.length, nWithout: noDisc.length };
  }, [mine]);

  const bySeller = useMemo(() => {
    const m = new Map<string, { name: string; n: number; pcts: number[]; paid: number; cost: number }>();
    mine.forEach((o) => {
      const k = o.seller_id || "—";
      const s = m.get(k) || { name: o.seller_name || "Vendedor", n: 0, pcts: [], paid: 0, cost: 0 };
      s.n++; s.pcts.push(discountPct(o));
      if (o.status === "paid") { s.paid++; s.cost += Number(o.discount_value || 0); }
      m.set(k, s);
    });
    return [...m.values()].map((s) => ({ ...s, avg: s.pcts.reduce((a, b) => a + b, 0) / (s.pcts.length || 1) })).sort((a, b) => b.cost - a.cost);
  }, [mine]);

  const bySku = useMemo(() => {
    const m = new Map<string, { sku: string; name: string; n: number; sum: number; units: number }>();
    mine.forEach((o) => (o.items || []).forEach((i) => {
      const d = Number(i.discount_percent || 0); if (!i.sku || d <= 0) return;
      const s = m.get(i.sku) || { sku: i.sku, name: i.name || "", n: 0, sum: 0, units: 0 };
      s.n++; s.sum += d; s.units += Number(i.quantity || 1); m.set(i.sku, s);
    }));
    return [...m.values()].map((s) => ({ ...s, avg: s.sum / s.n })).sort((a, b) => b.n - a.n).slice(0, 10);
  }, [mine]);

  const approvals = useMemo(() => {
    const dec = reqs.filter((r) => r.status === "approved" || r.status === "rejected");
    return { total: reqs.length, approved: dec.filter((r) => r.status === "approved").length, rejected: dec.filter((r) => r.status === "rejected").length, avg: reqs.length ? reqs.reduce((a, r) => a + Number(r.requested_pct), 0) / reqs.length : 0 };
  }, [reqs]);

  const insight = (() => {
    const useful = buckets.filter((b) => b.orders >= 3);
    if (useful.length < 2) return "Poucos pedidos para concluir. Quando houver mais volume, esta leitura aponta a faixa de desconto que realmente fecha.";
    const best = [...useful].sort((a, b) => b.rate - a.rate)[0];
    const zero = buckets[0];
    if (zero.orders >= 3 && best.label !== zero.label && best.rate - zero.rate < 8) return `Descontar pouco muda pouco: a faixa “${best.label}” converte ${pct(best.rate)} contra ${pct(zero.rate)} sem desconto. Vale segurar o desconto e vender valor.`;
    return `A faixa “${best.label}” é a que mais converte (${pct(best.rate)}). Acima dela o desconto custa margem sem fechar mais.`;
  })();

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><BadgePercent className="h-5 w-5 text-primary" /> Inteligência de desconto</h2>
          <p className="text-xs text-muted-foreground">Quanto o desconto custa, se ele fecha venda e quem concede mais.</p>
        </div>
        <div className="flex gap-2">{[30, 90, 180].map((d) => <button key={d} onClick={() => setDays(d)} className={`h-8 px-3 text-xs rounded border ${days === d ? "bg-primary text-primary-foreground" : "bg-background"}`}>{d} dias</button>)}</div>
      </div>

      {isAdmin && <DiscountEffectCard days={days} />}
      {isAdmin && <h3 className="text-sm font-black">Propostas do PDV</h3>}
      {!loading && !read.failed && <ReadPartial parts={read.parts} onRetry={retry} />}
      {loading ? <Loading /> : read.failed ? <ReadFailed onRetry={retry} /> : mine.length === 0 ? <Empty>Sem propostas do PDV no período.</Empty> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi icon={TrendingDown} label="Desconto concedido (pagas)" value={brl(kpi.cost)} sub={`${pct(kpi.costPct, 1)} do valor de tabela`} tone="text-amber-600" />
            <Kpi icon={Scale} label="Conversão com desconto" value={pct(kpi.rateWith)} sub={`${kpi.nWith} propostas`} />
            <Kpi icon={Scale} label="Conversão sem desconto" value={pct(kpi.rateWithout)} sub={`${kpi.nWithout} propostas`} />
            {isAdmin && <Kpi icon={ShieldCheck} label="Liberações pedidas" value={approvals.total} sub={`${approvals.approved} liberadas · ${approvals.rejected} recusadas · média ${pct(approvals.avg, 1)}`} />}
          </div>

          <Card className="p-3 text-xs border-primary/30 bg-primary/5">💡 {insight}</Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Faixa de desconto</th><th className="p-2 text-right">Propostas</th><th className="p-2 text-right">Pagas</th><th className="p-2 text-right">Conversão</th><th className="p-2 text-right">Desconto dado (pagas)</th></tr></thead>
              <tbody>{buckets.map((b) => <tr key={b.label} className="border-b last:border-0"><td className="p-2 font-bold">{b.label}</td><td className="p-2 text-right">{b.orders}</td><td className="p-2 text-right">{b.paid}</td><td className="p-2 text-right">{b.orders ? pct(b.rate) : "—"}</td><td className="p-2 text-right font-mono">{brl(b.discountCost)}</td></tr>)}</tbody>
            </table>
          </Card>

          <div className="grid lg:grid-cols-2 gap-3">
            {isAdmin && (
              <Card className="overflow-x-auto">
                <p className="p-2 text-xs font-black uppercase tracking-widest">Por vendedor</p>
                <table className="w-full text-xs">
                  <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Vendedor</th><th className="p-2 text-right">Propostas</th><th className="p-2 text-right">Desc. médio</th><th className="p-2 text-right">Pagas</th><th className="p-2 text-right">Custo</th></tr></thead>
                  <tbody>{bySeller.map((s) => <tr key={s.name} className="border-b last:border-0"><td className="p-2 font-bold">{s.name}</td><td className="p-2 text-right">{s.n}</td><td className="p-2 text-right">{pct(s.avg, 1)}</td><td className="p-2 text-right">{s.paid}</td><td className="p-2 text-right font-mono">{brl(s.cost)}</td></tr>)}</tbody>
                </table>
              </Card>
            )}
            <Card className="overflow-x-auto">
              <p className="p-2 text-xs font-black uppercase tracking-widest">SKUs mais descontados</p>
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">SKU</th><th className="p-2">Produto</th><th className="p-2 text-right">Vezes</th><th className="p-2 text-right">Desc. médio</th></tr></thead>
                <tbody>{bySku.length === 0 ? <tr><td className="p-3 text-muted-foreground" colSpan={4}>Nenhum item com desconto.</td></tr> : bySku.map((s) => <tr key={s.sku} className="border-b last:border-0"><td className="p-2 font-mono">{s.sku}</td><td className="p-2 max-w-[200px] truncate">{s.name}</td><td className="p-2 text-right">{s.n}</td><td className="p-2 text-right">{pct(s.avg, 1)}</td></tr>)}</tbody>
              </table>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
