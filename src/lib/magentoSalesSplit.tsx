import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type Row = Record<string, any>;
const ref = (v: unknown) => String(v ?? "").trim();
const GENERIC_SELLERS = /^(|site|magento|loja virtual|e-?commerce|n\/?a|sem vendedor[a]?|-)$/i;

export interface SplitBucket { orders: number; value: number }
export interface MagentoSplit {
  loading: boolean;
  total: SplitBucket;
  /** Vendas ligadas a um pedido do Magento (por magento_order_id ou número/requisição encontrados em magento_orders). */
  magento: SplitBucket;
  /** Dessas, as que têm vendedor(a) atribuído(a): vendas de vendedores puxadas pelo Magento. */
  sellersViaMagento: SplitBucket;
  /** Vendas sem ligação com o Magento (planilha/PDV/outros). */
  outside: SplitBucket;
  /** A venda (nota do Google Sheets) está ligada a um pedido do Magento, seja qual for a data em que o pedido foi criado lá. */
  isLinked: (row: Row) => boolean;
}

const empty: SplitBucket = { orders: 0, value: 0 };

/** Classifica as vendas (já filtradas como faturáveis) entre ligadas ao Magento e fora dele. */
export function useMagentoSalesSplit(rows: Row[], valueOf: (row: Row) => number): MagentoSplit {
  const [linkedRefs, setLinkedRefs] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  const refs = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows) for (const v of [r.requisicao_parceiro, r.numero_pedido, r.magento_order_id]) { const x = ref(v); if (x) s.add(x); }
    return Array.from(s).slice(0, 4000);
  }, [rows]);

  const refsKey = refs.join("|");
  useEffect(() => {
    let cancelled = false;
    if (!refs.length) { setLinkedRefs(new Set()); return; }
    setLoading(true);
    (async () => {
      const found = new Set<string>();
      try {
        for (let i = 0; i < refs.length; i += 200) {
          const chunk = refs.slice(i, i + 200);
          const { data, error } = await supabase.from("magento_orders").select("increment_id,magento_order_id").in("increment_id", chunk);
          if (error) break;
          for (const o of data || []) { if (o.increment_id) found.add(ref(o.increment_id)); if (o.magento_order_id) found.add(ref(o.magento_order_id)); }
        }
      } catch { /* sem acesso: usa só magento_order_id das próprias vendas */ }
      if (!cancelled) { setLinkedRefs(found); setLoading(false); }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refsKey]);

  return useMemo(() => {
    const total = { ...empty }, magento = { ...empty }, sellers = { ...empty }, outside = { ...empty };
    const seen = { t: new Set<string>(), m: new Set<string>(), s: new Set<string>(), o: new Set<string>() };
    const add = (b: SplitBucket, set: Set<string>, key: string, v: number) => { b.value += v; if (!set.has(key)) { set.add(key); b.orders += 1; } };
    const isLinked = (r: Row) => !!ref(r.magento_order_id) || [r.requisicao_parceiro, r.numero_pedido].some(x => linkedRefs.has(ref(x)));
    rows.forEach((r, idx) => {
      const v = valueOf(r);
      const key = ref(r.numero_pedido) || `row:${idx}`;
      const linked = isLinked(r);
      add(total, seen.t, key, v);
      if (linked) {
        add(magento, seen.m, key, v);
        if (!GENERIC_SELLERS.test(ref(r.vendedora))) add(sellers, seen.s, key, v);
      } else add(outside, seen.o, key, v);
    });
    return { loading, total, magento, sellersViaMagento: sellers, outside, isLinked };
  }, [rows, linkedRefs, loading, valueOf]);
}

/** Total do mês corrente no Magento (todos os pedidos, exceto cancelados/fechados). */
function useMagentoMonth() {
  const [m, setM] = useState<{ orders: number; value: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
        let orders = 0, value = 0;
        for (let from = 0; from < 10000; from += 1000) {
          const { data, error } = await supabase.from("magento_orders").select("total_amount,status").gte("order_date", start).order("order_date", { ascending: true }).range(from, from + 999);
          if (error) return;
          for (const o of data || []) { if (/cancel|closed|fechad/i.test(String(o.status || ""))) continue; orders += 1; value += Number(o.total_amount) || 0; }
          if ((data || []).length < 1000) break;
        }
        if (!cancelled) setM({ orders, value });
      } catch { /* sem dados do Magento */ }
    })();
    return () => { cancelled = true; };
  }, []);
  return m;
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function MagentoSplitStrip({ split, title = "Origem das vendas" }: { split: MagentoSplit; title?: string }) {
  const month = useMagentoMonth();
  const pct = split.total.value > 0 ? Math.round((split.magento.value / split.total.value) * 100) : 0;
  const cell = (label: string, b: SplitBucket, hint?: string) => (
    <div className="min-w-[150px]">
      <div className="text-[12px] font-mono uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-lg font-mono font-bold">{brl(b.value)}</div>
      <div className="text-[12px] text-muted-foreground">{b.orders} pedidos{hint ? ` · ${hint}` : ""}</div>
    </div>
  );
  return (
    <div className="rounded-lg border border-border bg-card p-4 mb-6">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[12px] font-mono uppercase tracking-widest text-muted-foreground">{title}</span>
        {split.loading ? <span className="text-[12px] text-muted-foreground">conferindo com o Magento…</span> : null}
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {cell("Vendas faturadas (todas)", split.total)}
        {month ? cell("Magento: mês corrente (1º até hoje)", month, "todos os pedidos, sem cancelados") : null}
        {cell("Vinculadas ao Magento", split.magento, `${pct}% do valor`)}
        {split.sellersViaMagento.orders !== split.magento.orders || Math.abs(split.sellersViaMagento.value - split.magento.value) > 0.01 ? cell("Vendedores via Magento", split.sellersViaMagento) : null}
        {cell("Fora do Magento (diferença)", split.outside)}
      </div>
      <p className="mt-3 text-[12px] text-muted-foreground leading-snug">
        Como ler: <b>Vendas faturadas</b> = notas do período escolhido na tela (planilha). <b>Vinculadas</b> = dessas notas, as que têm pedido no Magento. <b>Fora do Magento</b> = faturadas − vinculadas (planilha, PDV, outros canais). O card <b>Magento: mês corrente</b> é outra base: todos os pedidos criados no Magento do dia 1º até hoje, mesmo ainda não faturados, por isso não precisa bater com os demais.
      </p>
    </div>
  );
}
