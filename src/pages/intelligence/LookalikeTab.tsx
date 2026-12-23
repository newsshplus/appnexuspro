import { useEffect, useMemo, useState } from "react";
import { UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { downloadCsv } from "@/lib/csv";
import { lookalikes, type LookCandidate, type LookSale } from "@/lib/intelligence/lookalike";
import { Empty, Loading, brl, fetchAll, pct } from "./shared";

const MAX = 20000;

/** Clientes de uma compra só com o mesmo perfil de quem volta a comprar. */
export default function LookalikeTab() {
  const [rows, setRows] = useState<LookSale[]>([]);
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<LookCandidate | null>(null);

  useEffect(() => {
    let alive = true;
    const since = new Date(Date.now() - 730 * 86400000).toISOString().slice(0, 10);
    fetchAll<LookSale>((a, b) => (supabase as any).from("sales_orders").select("numero_pedido, data_pedido, cliente, nome_cliente, customer_phone, estado, tipo_cliente, canal, valor_faturavel, vendedora")
      .eq("is_faturavel", true).gte("data_pedido", since).order("data_pedido", { ascending: false }).order("id").range(a, b), MAX)
      .then((r) => alive && setRows(r)).catch((e) => toast.error("Erro ao comparar os clientes: " + (e?.message || e))).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, []);

  const r = useMemo(() => lookalikes(rows), [rows]);
  const reach = r?.candidates.filter((c) => c.phone) ?? [];
  const first = target?.name.trim().split(/\s+/)[0] || "";
  return (
    <div className="p-3 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-lg font-black flex items-center gap-2"><UsersRound className="h-5 w-5 text-primary" /> Clientes parecidos com os que voltam</h2>
          <p className="text-xs text-muted-foreground">Quem comprou uma vez só, mas tem o mesmo perfil de quem compra de novo. Usa as notas faturadas dos últimos 2 anos, sem marketplace.</p>
        </div>
        {reach.length > 0 && <Button size="sm" variant="outline" onClick={() => downloadCsv("clientes-parecidos.csv", ["Cliente", "Telefone", "Vendedor", "Última compra", "Total", "Por quê"], reach.map((c) => [c.name, c.phone, c.seller, c.lastDay, c.total, c.reasons.join(" · ")]))}>CSV</Button>}
      </div>
      {loading ? <Loading /> : !r ? <Empty>Ainda não há clientes suficientes para comparar: são precisos pelo menos 20 que voltaram a comprar e 20 que não voltaram.</Empty> : (
        <>
          <p className="text-xs"><b>{pct(r.base)}</b> dos {r.learned} clientes analisados voltaram a comprar.{rows.length >= MAX && ` Considera só as ${MAX.toLocaleString("pt-BR")} linhas de nota mais recentes.`}</p>
          <Card className="p-3 space-y-2 text-xs">
            <h3 className="text-sm font-black">Quem mais volta</h3>
            {r.traits.filter((t) => t.rate > r.base).slice(0, 6).map((t) => (
              <div key={t.key + t.value} className="flex justify-between gap-2"><span>{t.label}: <b>{t.value}</b> <span className="text-muted-foreground">({t.n} clientes)</span></span><b>{pct(t.rate)}</b></div>))}
            <p className="text-[11px] text-muted-foreground">Grupos pequenos são puxados para a média, para poucos casos não enganarem.</p>
          </Card>
          <h3 className="text-sm font-black">{reach.length} clientes para chamar</h3>
          {reach.length === 0 ? <Empty>Nenhum cliente de compra única com telefone tem perfil acima da média.</Empty> : reach.slice(0, 60).map((c) => (
            <Card key={c.key} className="flex items-center justify-between gap-3 p-3 text-xs">
              <div className="min-w-0"><p className="font-bold text-sm break-words">{c.name}</p><p>{brl(c.total)} em {c.lastDay.split("-").reverse().join("/")}{c.seller && ` · ${c.seller}`}</p><p className="text-muted-foreground">{c.reasons.join(" · ")}</p></div>
              <Button size="sm" variant="outline" className="shrink-0" onClick={() => setTarget(c)}>Chamar</Button>
            </Card>))}
          {reach.length > 60 && <p className="text-[11px] text-muted-foreground">Mostrando os 60 primeiros. O CSV traz todos.</p>}
          {r.candidates.length > reach.length && <p className="text-[11px] text-muted-foreground">Outros {r.candidates.length - reach.length} têm o perfil, mas estão sem telefone na planilha.</p>}
        </>
      )}
      <WhatsAppSendModal analysis="parecido" open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.name || ""} contactPhone={target?.phone || ""} onSuccess={() => setTarget(null)}
        defaultMessage={`Olá${first ? `, ${first}` : ""}! Tudo certo com a sua última compra? Se estiver precisando de mais alguma coisa, posso separar as opções para você.`} />
    </div>
  );
}
