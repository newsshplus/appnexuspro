import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { isSiteOrderWithSeller, fetchPedidosRefeitos } from "@/lib/auditApi";
import { isCountableSale } from "@/lib/salesRules";

/**
 * NFs faturadas que ainda aguardam validação do administrador (Site / Tele Vendas do Magento em nome de vendedor
 * que não é HF/Horus, ou NF refeita após cancelamento do site) e ainda não foram validadas.
 * Alimenta a visão "sem pendentes" (meta e comissão) em Pagamento, Metas, Relatórios e War Room.
 */
export function usePendingNfs(rows: any[]): Set<string> {
  const { canAudit, accessReady } = useAuth();
  const [validated, setValidated] = useState<Set<string>>(new Set());
  const [refeitos, setRefeitos] = useState<Set<string>>(new Set());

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
      if (nf && isCountableSale(d) && (isSiteOrderWithSeller({ ...d, vendedora: d.vendedora || d.representante }) || refeitos.has(nf))) set.add(nf);
    });
    return set;
  }, [rows, refeitos]);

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
