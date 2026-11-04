import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { isSiteOrderWithSeller, fetchPedidosRefeitos, magentoPlatformOf } from "@/lib/auditApi";
import { isCountableSale } from "@/lib/salesRules";
import { enrichMagentoShipping } from "@/lib/magentoShipping";

/**
 * NFs faturadas que ainda aguardam validação do administrador (Site / Tele Vendas do Magento em nome de vendedor
 * que não é HF/Horus, ou NF refeita após cancelamento do site) e ainda não foram validadas.
 * Alimenta a visão "sem pendentes" (meta e comissão) em Pagamento, Metas, Relatórios e War Room.
 */
export function usePendingNfs(rows: any[]): Set<string> {
  const { canAudit, accessReady } = useAuth();
  const [validated, setValidated] = useState<Set<string>>(new Set());
  const [refeitos, setRefeitos] = useState<Set<string>>(new Set());
  const [platforms, setPlatforms] = useState<Map<string, string>>(new Map());

  // Plataforma real (Mercado Livre, Magalu, Amazon…) dos pedidos do Magento referenciados: elas não pedem validação.
  // Pedido sem dados de envio gravados é buscado no Magento sob demanda (uma vez por sessão por pedido).
  const refsKey = useMemo(() => [...new Set((rows || []).map((r) => String(r?.requisicao_parceiro ?? "").trim()).filter(Boolean))].sort().join("|"), [rows]);
  const needRefsKey = useMemo(() => [...new Set((rows || [])
    .filter((r) => isSiteOrderWithSeller({ ...r, vendedora: r.vendedora || r.representante }))
    .map((r) => String(r?.requisicao_parceiro ?? "").trim()).filter(Boolean))].sort().join("|"), [rows]);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let alive = true;
    (async () => {
      const refs = refsKey ? refsKey.split("|") : [];
      const map = new Map<string, string>();
      const hasInfo = new Set<string>();
      for (let i = 0; i < refs.length; i += 200) {
        const { data } = await supabase.from("magento_orders" as any)
          .select("increment_id, magento_order_id, shipping_description, shipping_method, payment_method, source_platform")
          .in("increment_id", refs.slice(i, i + 200));
        ((data || []) as any[]).forEach((m) => {
          const p = magentoPlatformOf(m);
          if (p) { map.set(String(m.increment_id), p); map.set(String(m.magento_order_id), p); }
          if (m.shipping_description || m.shipping_method) hasInfo.add(String(m.increment_id));
        });
      }
      if (!alive) return;
      setPlatforms(map);
      // Pedidos que podem exigir validação e ainda sem dados de envio: busca no Magento (e recarrega).
      const missing = (needRefsKey ? needRefsKey.split("|") : []).filter((r) => !hasInfo.has(r));
      if (!(await enrichMagentoShipping(missing))) return;
      if (alive) setReload((n) => n + 1);
    })().catch((e) => console.warn("[pendentes/plataformas]", e));
    return () => { alive = false; };
  }, [refsKey, needRefsKey, reload]);

  const range = useMemo(() => {
    let min = "9999-99-99", max = "0000-00-00";
    (rows || []).forEach((r) => {
      const d = String(r?.data_pedido || r?.data || "").slice(0, 10);
      if (!d) return;
      if (d < min) min = d;
      if (d > max) max = d;
    });
    return max === "0000-00-00" ? null : { from: min, to: max };
  }, [rows]);

  useEffect(() => {
    if (!canAudit || !accessReady || !range) { setRefeitos(new Set()); return; }
    let alive = true;
    fetchPedidosRefeitos(range.from, range.to)
      .then((r) => { if (alive) setRefeitos(new Set(r.map((x) => String(x.numero_pedido).trim()))); })
      .catch((e) => console.warn("[pendentes/refeitos]", e));
    return () => { alive = false; };
  }, [canAudit, accessReady, range?.from, range?.to]);

  const candidates = useMemo(() => {
    const set = new Set<string>();
    (rows || []).forEach((d) => {
      const nf = String(d?.numero_pedido ?? "").trim();
      if (nf && isCountableSale(d) && (isSiteOrderWithSeller({ ...d, vendedora: d.vendedora || d.representante }, platforms.get(String(d.requisicao_parceiro ?? "").trim())) || refeitos.has(nf))) set.add(nf);
    });
    return set;
  }, [rows, refeitos, platforms]);

  const key = useMemo(() => [...candidates].sort().join("|"), [candidates]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const nfs = key ? key.split("|") : [];
      const done = new Set<string>();
      for (let i = 0; i < nfs.length; i += 200) {
        const { data } = await supabase.from("sales_validations" as any).select("numero_pedido").in("numero_pedido", nfs.slice(i, i + 200));
        ((data || []) as any[]).forEach((r) => done.add(String(r.numero_pedido).trim()));
      }
      if (alive) setValidated(done);
    })().catch((e) => console.warn("[pendentes/validações]", e));
    return () => { alive = false; };
  }, [key]);

  return useMemo(() => new Set([...candidates].filter((nf) => !validated.has(nf))), [candidates, validated]);
}
