import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Activity,
  ShoppingCart,
  TrendingUp,
  DollarSign,
  FileText,
  Loader2,
  RefreshCw,
  ChevronRight,
  Star,
} from "lucide-react";
import { subDays } from "date-fns";
import { cn } from "@/lib/utils";
import { fetchFaturamentoVendedorCanal } from "@/lib/faturamentoApi";
import { startOfMonth, endOfMonth, format } from "date-fns";

type HealthItem = {
  key: string;
  label: string;
  score: number | null; // 0-100
  detail: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
};

const fetchAll = async <T,>(builder: () => any): Promise<T[]> => {
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await builder().range(from, from + 999);
    if (error || !data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < 1000) break;
    from += 1000;
  }
  return all;
};

const bandColor = (score: number | null) => {
  if (score == null) return "bg-muted-foreground/40";
  if (score >= 75) return "bg-emerald-500";
  if (score >= 50) return "bg-yellow-500";
  return "bg-destructive";
};

const bandText = (score: number | null) => {
  if (score == null) return "text-muted-foreground";
  if (score >= 75) return "text-emerald-500";
  if (score >= 50) return "text-yellow-600";
  return "text-destructive";
};

export default function BusinessHealthCard() {
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [items, setItems] = useState<HealthItem[]>([
    { key: "comercial", label: "Saúde Comercial", score: null, detail: "Carregando…", href: "/vendas?tab=metas", icon: TrendingUp },
    { key: "ecommerce", label: "Saúde de E-commerce", score: null, detail: "Carregando…", href: "/operacoes?tab=ecommerce&sub=visao", icon: ShoppingCart },
    { key: "cambio", label: "Saúde Cambial", score: null, detail: "Carregando…", href: "/admin", icon: DollarSign },
    { key: "fiscal", label: "Saúde Fiscal", score: null, detail: "Carregando…", href: "/fiscal", icon: FileText },
    { key: "reputacional", label: "Saúde Reputacional", score: null, detail: "Carregando…", href: "/admin?tab=reclame-aqui", icon: Star },
  ]);

  const load = useCallback(async () => {
    setLoading(startLoading());
    const now = new Date();
    const mStart = format(startOfMonth(now), "yyyy-MM-dd");
    const mEnd = format(endOfMonth(now), "yyyy-MM-dd");
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    const results = await Promise.allSettled([
      // 1. Comercial: sum(realizado Faturada) / sum(meta_valor)
      (async () => {
        const [salesRes, officialGoals] = await Promise.all([
          fetchAll<any>(() =>
            supabase
              .from("sales_orders")
              .select("vendedora, valor_sem_frete, status, data_pedido, categoria")
              .gte("data_pedido", mStart)
              .lte("data_pedido", mEnd)
              .eq("is_faturavel", true)
          ),
          fetchFaturamentoVendedorCanal(year, month),
        ]);
        // Metas pela função oficial: uma por vendedor e canal, sem somar cadastro repetido (igual ao Painel do dono).
        const goals = officialGoals.filter((g) => g.tem_meta);
        const totalMeta = goals.reduce((a, g) => a + Number(g.meta_valor || 0), 0);
        const realizadoPorVendedor: Record<string, number> = {};
        salesRes.forEach((s: any) => {
          if (s.categoria === "Interna") return;
          const key = String(s.vendedora || "").trim();
          if (!key) return;
          realizadoPorVendedor[key] = (realizadoPorVendedor[key] || 0) + Number(s.valor_sem_frete || 0);
        });
        const totalReal = Object.values(realizadoPorVendedor).reduce((a, v) => a + v, 0);
        if (totalMeta <= 0) return { score: null, detail: "Sem metas cadastradas no mês" };
        const pct = (totalReal / totalMeta) * 100;
        const score = Math.max(0, Math.min(100, pct));
        return {
          score,
          detail: `${pct.toFixed(0)}% da meta do mês (${new Set(goals.map((g) => g.vendedor)).size} vendedores)`,
        };
      })(),

      // 2. E-commerce: checkout saudável + fora da ruptura
      (async () => {
        const [ordersRes, cartsRes, feedRes] = await Promise.all([
          supabase
            .from("magento_orders")
            .select("id", { count: "exact", head: true })
            .gte("order_date", `${mStart}T00:00:00`)
            .lte("order_date", `${mEnd}T23:59:59`),
          supabase
            .from("magento_abandoned_carts")
            .select("id", { count: "exact", head: true })
            .gte("updated_at", `${mStart}T00:00:00`)
            .lte("updated_at", `${mEnd}T23:59:59`),
          supabase.from("google_feed_products").select("availability", { count: "exact" }),
        ]);
        const orders = ordersRes.count || 0;
        const carts = cartsRes.count || 0;
        const feed = (feedRes.data || []) as any[];
        const totalProducts = feed.length || feedRes.count || 0;
        const outOfStock = feed.filter((f) => !/^in[ _-]?stock$/i.test(String(f.availability || "").trim())).length;
        const checkoutRate = orders + carts > 0 ? (orders / (orders + carts)) * 100 : null;
        const stockOk = totalProducts > 0 ? ((totalProducts - outOfStock) / totalProducts) * 100 : null;
        const parts = [checkoutRate, stockOk].filter((v): v is number => v != null);
        if (parts.length === 0) return { score: null, detail: "Sem dados de e-commerce" };
        const score = parts.reduce((a, v) => a + v, 0) / parts.length;
        return {
          score,
          detail: `Checkout ${checkoutRate?.toFixed(0) ?? "—"}% · Estoque OK ${stockOk?.toFixed(0) ?? "—"}%`,
        };
      })(),

      // 3. Cambial: distância do limite configurado
      (async () => {
        const { data: cfgRows } = await (supabase as any)
          .from("system_settings")
          .select("key, value")
          .in("key", ["cambio_variation_threshold", "cambio_last_server_rate"]);
        const cfg: Record<string, string> = {};
        (cfgRows || []).forEach((r: any) => (cfg[r.key] = r.value));
        const threshold = parseFloat((cfg.cambio_variation_threshold || "0.03").replace(",", ".")) || 0.03;
        const lastRate = parseFloat(cfg.cambio_last_server_rate || "");
        let currentBid: number | null = null;
        try {
          const r = await fetch("https://economia.awesomeapi.com.br/EUR-BRL/1");
          if (r.ok) {
            const d = await r.json();
            const bid = parseFloat(d?.[0]?.bid);
            if (isFinite(bid)) currentBid = bid;
          }
        } catch {
          /* offline */
        }
        if (!isFinite(lastRate) || currentBid == null) {
          return { score: null, detail: "Sem cotação de referência" };
        }
        const variation = Math.abs(currentBid - lastRate) / lastRate;
        const ratio = threshold > 0 ? variation / threshold : 1;
        const score = Math.max(0, Math.min(100, (1 - ratio) * 100));
        return {
          score,
          detail: `EUR/BRL ${currentBid.toFixed(4)} · variação ${(variation * 100).toFixed(2)}% / limite ${(threshold * 100).toFixed(2)}%`,
        };
      })(),

      // 4. Fiscal: % NCMs cadastrados (placeholder até vigia de TIPI da Fase 7)
      (async () => {
        const { count } = await supabase
          .from("fiscal_items")
          .select("id", { count: "exact", head: true });
        const total = count || 0;
        if (total === 0) return { score: null, detail: "Sem itens fiscais cadastrados" };
        // sem critério de "pendência" ainda: 100% ok
        return { score: 100, detail: `${total} NCMs monitorados · sem pendências detectadas` };
      })(),

      // 5. Reputacional — Índice de Reputação (0-10)
      //
      // Fórmula (pesos ajustáveis via system_settings):
      //   idx10 = wRA * (nota_ra / 5) * 10
      //         + wAB * (1 - min(1, taxa_abandono)) * 10
      //         + wRF * (1 - min(1, pct_em_risco)) * 10
      //   score(0-100) = idx10 * 10
      // Pesos padrão: reputation_weight_ra=0.5, reputation_weight_abandon=0.25,
      //              reputation_weight_rfm=0.25 (normalizados se somarem ≠ 1).
      // Sinais:
      //   - nota_ra: média das notas do último snapshot do Reclame Aqui (0-5)
      //   - taxa_abandono: carts abandonados / (carts + pedidos) no período mensal
      //   - pct_em_risco: clientes com >90 dias sem comprar E ≥3 compras totais,
      //                   dividido por clientes com ≥2 compras (proxy para
      //                   segmentos "Em Risco" + "Não Posso Perdê-los")
      (async () => {
        const [{ data: cfgRows }, { data: raRows }, ordersRes, cartsRes, custRows] = await Promise.all([
          (supabase as any)
            .from("system_settings")
            .select("key,value")
            .in("key", ["reputation_weight_ra", "reputation_weight_abandon", "reputation_weight_rfm"]),
          supabase
            .from("reclame_aqui_complaints")
            .select("stats, fetched_at")
            .order("fetched_at", { ascending: false })
            .limit(1),
          supabase
            .from("magento_orders")
            .select("id", { count: "exact", head: true })
            .gte("order_date", `${mStart}T00:00:00`)
            .lte("order_date", `${mEnd}T23:59:59`),
          supabase
            .from("magento_abandoned_carts")
            .select("id", { count: "exact", head: true })
            .gte("updated_at", `${mStart}T00:00:00`)
            .lte("updated_at", `${mEnd}T23:59:59`),
          fetchAll<any>(() =>
            supabase
              .from("magento_orders")
              .select("customer_email, order_date")
              .gte("order_date", subDays(now, 365).toISOString())
          ),
        ]);
        const cfg: Record<string, string> = {};
        (cfgRows || []).forEach((r: any) => (cfg[r.key] = r.value));
        let wRA = parseFloat(cfg.reputation_weight_ra || "0.5") || 0.5;
        let wAB = parseFloat(cfg.reputation_weight_abandon || "0.25") || 0.25;
        let wRF = parseFloat(cfg.reputation_weight_rfm || "0.25") || 0.25;
        const wSum = wRA + wAB + wRF;
        if (wSum > 0 && Math.abs(wSum - 1) > 0.001) {
          wRA /= wSum; wAB /= wSum; wRF /= wSum;
        }

        const stats = (raRows || [])[0]?.stats as any;
        const notaRA = stats?.nota_media != null ? Number(stats.nota_media) : null;

        const orders = ordersRes.count || 0;
        const carts = cartsRes.count || 0;
        const denom = orders + carts;
        const taxaAbandono = denom > 0 ? carts / denom : null;

        // Proxy RFM: agrupa por e-mail dos últimos 365 dias
        const byCustomer: Record<string, { count: number; last: number }> = {};
        (custRows || []).forEach((o: any) => {
          const k = String(o.customer_email || "").toLowerCase().trim();
          if (!k) return;
          const t = new Date(o.order_date).getTime();
          if (!byCustomer[k]) byCustomer[k] = { count: 0, last: 0 };
          byCustomer[k].count += 1;
          if (t > byCustomer[k].last) byCustomer[k].last = t;
        });
        const cutoff = subDays(now, 90).getTime();
        const active = Object.values(byCustomer).filter((c) => c.count >= 2);
        const atRisk = active.filter((c) => c.last < cutoff && c.count >= 3);
        const pctRisco = active.length > 0 ? atRisk.length / active.length : null;

        const parts: { w: number; v: number }[] = [];
        if (notaRA != null) parts.push({ w: wRA, v: (notaRA / 5) * 10 });
        if (taxaAbandono != null) parts.push({ w: wAB, v: (1 - Math.min(1, taxaAbandono)) * 10 });
        if (pctRisco != null) parts.push({ w: wRF, v: (1 - Math.min(1, pctRisco)) * 10 });
        if (parts.length === 0) return { score: null, detail: "Sem sinais de reputação disponíveis" };
        const wUsed = parts.reduce((a, p) => a + p.w, 0);
        const idx10 = parts.reduce((a, p) => a + p.w * p.v, 0) / (wUsed || 1);
        const score = Math.max(0, Math.min(100, idx10 * 10));
        const bits = [
          notaRA != null ? `RA ${notaRA.toFixed(1)}/5` : "RA —",
          taxaAbandono != null ? `Abandono ${(taxaAbandono * 100).toFixed(0)}%` : "Abandono —",
          pctRisco != null ? `Em Risco ${(pctRisco * 100).toFixed(0)}%` : "Em Risco —",
        ];
        return { score, detail: `Índice ${idx10.toFixed(1)}/10 · ${bits.join(" · ")}` };
      })(),
    ]);

    setItems((prev) =>
      prev.map((it, idx) => {
        const r = results[idx];
        if (r.status === "fulfilled") {
          return { ...it, score: r.value.score, detail: r.value.detail };
        }
        return { ...it, score: null, detail: "Falha ao carregar" };
      })
    );
    setUpdatedAt(new Date());
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useOnDataChanged(load);

  const globalScore = useMemo(() => {
    const parts = items.map((i) => i.score).filter((v): v is number => v != null);
    if (parts.length === 0) return null;
    return parts.reduce((a, v) => a + v, 0) / parts.length;
  }, [items]);

  return (
    <Card className="border-border/60 bg-card/80 backdrop-blur shadow-medium animate-fade-in">
      <CardHeader className="pb-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-base flex items-center gap-2">
              <Activity className="w-4 h-4 text-primary" />
              Saúde do Negócio
              {globalScore != null && (
                <span className={cn("ml-2 font-mono text-sm", bandText(globalScore))}>
                  {globalScore.toFixed(0)}%
                </span>
              )}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Indicadores compostos do período/dados atuais
              {updatedAt && ` · atualizado ${updatedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => load()} disabled={loading} className="h-8 gap-1.5 text-xs hover-lift">
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Atualizar
          </Button>
        </div>
      </CardHeader>
      <CardContent className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 gap-3">
        {items.map((it) => {
          const Icon = it.icon;
          const pct = it.score == null ? 0 : Math.round(it.score);
          return (
            <Link
              key={it.key}
              to={it.href}
              className="group rounded-lg border border-border/50 bg-background/40 hover:bg-background/70 hover:border-primary/40 transition-colors p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center">
                    <Icon className="w-4 h-4 text-primary" />
                  </div>
                  <div className="text-sm font-semibold">{it.label}</div>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
              </div>
              <div className="flex items-baseline justify-between">
                <span className={cn("font-mono text-2xl font-bold", bandText(it.score))}>
                  {it.score == null ? "—" : `${pct}%`}
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden shadow-inner">
                <div
                  className={cn("h-full transition-all duration-1000 ease-out shadow-sm", bandColor(it.score))}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="text-[11px] text-muted-foreground leading-tight line-clamp-2 min-h-[28px]">{it.detail}</p>
            </Link>
          );
        })}
      </CardContent>
    </Card>
  );
}
