import { useEffect, useMemo, useState } from "react";
import { Download, SearchX } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { downloadCsv } from "@/lib/csv";
import { isMissingSql } from "@/lib/faturamentoApi";
import { groupMisses, type MissRow, type StoreTerm } from "@/lib/intelligence/searchMisses";
import { Empty, Loading, NeedsSql, fetchAll } from "./shared";

const db = supabase as any;
const ddmm = (s: string) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "—");

/** O que os clientes procuram e a loja não mostra: produto para comprar ou nome para corrigir no cadastro. */
export default function SearchMissesTab() {
  const [days, setDays] = useState(30);
  const [misses, setMisses] = useState<MissRow[]>([]);
  const [store, setStore] = useState<StoreTerm[]>([]);
  const [loading, setLoading] = useState(true);
  const [noSql, setNoSql] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const since = new Date(Date.now() - days * 86400000).toISOString();
      const [m, s] = await Promise.allSettled([
        fetchAll<MissRow>((a, b) => db.from("catalog_search_misses").select("id,term,source,created_at").gte("created_at", since).order("created_at", { ascending: false }).order("id").range(a, b), 10000),
        fetchAll<StoreTerm>((a, b) => db.from("magento_search_terms").select("id,term,uses_count,results_count,report_date").gte("report_date", since.slice(0, 10)).order("report_date", { ascending: false }).order("id").range(a, b), 10000),
      ]);
      if (!alive) return;
      setMisses(m.status === "fulfilled" ? m.value : []); setStore(s.status === "fulfilled" ? s.value : []);
      const missing = m.status === "rejected" && isMissingSql(m.reason);
      setNoSql(missing);
      if (m.status === "rejected" && !missing) toast.error("Erro ao carregar as buscas: " + (m.reason?.message || m.reason));
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [days]);

  const rows = useMemo(() => groupMisses(misses, store), [misses, store]);
  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><SearchX className="h-5 w-5 text-primary" /> Buscas sem resultado</h2>
          <p className="text-xs text-muted-foreground">O que foi pedido no WhatsApp, no chat do site e no PDV e não apareceu no catálogo. Se vocês vendem, corrija o nome no cadastro; se não vendem, é ideia de compra.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[7, 30, 90].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}
          <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv("buscas-sem-resultado.csv", ["Termo", "Atendimento", "PDV", "Loja (acumulado)", "Última vez"], rows.map((r) => [r.term, r.chat, r.pdv, r.store, ddmm(r.last)]))}><Download className="mr-1 h-3.5 w-3.5" /> CSV</Button>
        </div>
      </div>
      {loading ? <Loading /> : (
        <>
          {noSql && <NeedsSql />}
          {rows.length === 0 ? (!noSql && <Empty>Nada registrado no período. O registro começa a contar a partir de agora, a cada busca que não achar produto.</Empty>) : (
            <Card className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Procuraram por</th><th className="p-2 text-right">Atendimento</th><th className="p-2 text-right">PDV</th><th className="p-2 text-right">Loja (acumulado)</th><th className="p-2 text-right">Última vez</th></tr></thead>
                <tbody>{rows.slice(0, 200).map((r) => <tr key={r.key} className="border-b last:border-0"><td className="p-2 font-bold">{r.term}</td><td className="p-2 text-right">{r.chat || "—"}</td><td className="p-2 text-right">{r.pdv || "—"}</td><td className="p-2 text-right">{r.store || "—"}</td><td className="p-2 text-right">{ddmm(r.last)}</td></tr>)}</tbody>
              </table>
            </Card>)}
        </>
      )}
    </div>
  );
}
