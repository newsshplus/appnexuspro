import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Route } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { usePurchaseRows } from "@/hooks/usePurchaseRows";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { leadSources, type CrmLead } from "@/lib/intelligence/lot7";
import { Empty, Loading, brl, fetchAll, pct } from "./shared";

/** De onde vieram os contatos do CRM e quais viraram venda faturada depois disso. */
export default function LeadSourceTab() {
  const { isAdmin, user } = useAuth(), [days, setDays] = useState(180), sales = usePurchaseRows();
  const leads = useQuery({ queryKey: ["lead-sources", days, user?.id], enabled: !!user, staleTime: 5 * 60_000, retry: false, queryFn: () => { const since = new Date(Date.now() - days * 86400_000).toISOString(); return fetchAll<CrmLead>((a, b) => { let q = (supabase as any).from("crm_contacts").select("id,full_name,company,phone,email,cnpj,source,tags,created_at").gte("created_at", since); if (!isAdmin) q = q.eq("assigned_to", user!.id); return q.order("created_at", { ascending: false }).order("id").range(a, b); }); } });
  const list = useMemo(() => (leads.data && sales.data ? leadSources(leads.data, sales.data.rows) : []), [leads.data, sales.data]), blind = list.reduce((a, r) => a + r.blind, 0), best = list.filter((r) => r.ready >= 20 && r.pct !== null).sort((a, b) => b.pct! - a.pct!)[0], error = leads.error || sales.error;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Route className="h-5 w-5 text-primary" /> Origem dos contatos</h2><p className="text-muted-foreground">De cada forma de conseguir contato, quantos viraram venda faturada depois de entrar no CRM. Ajuda a decidir onde a equipe deve gastar o tempo.</p></div>
      <div className="flex flex-wrap gap-1.5">{[90, 180, 365].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}{list.length > 0 && <Button size="sm" variant="outline" onClick={() => downloadCsv("origem-contatos.csv", ["Origem", "Contatos", "Com 30 dias ou mais", "Compraram", "Conversão %", "Vendido", "Dias até comprar", "Já eram clientes", "Sem telefone nem e-mail"], list.map((r) => [r.source, r.contacts, r.ready, r.bought, r.pct === null ? "" : r.pct.toFixed(1).replace(".", ","), r.value.toFixed(2).replace(".", ","), r.days ?? "", r.client, r.blind]))}>CSV</Button>}</div>
      {leads.isLoading || sales.isLoading ? <Loading /> : error ? <Empty>Não foi possível cruzar os contatos com as vendas agora. <button type="button" className="font-semibold underline" onClick={() => { void leads.refetch(); void sales.refetch(); }}>Tentar de novo</button></Empty> : !list.length ? <Empty>Nenhum contato entrou no CRM neste período.</Empty> : <>
        {best && best.bought > 0 && <p className="text-sm">A origem que mais converte é <b>{best.source}</b>: {pct(best.pct!, 1)} compraram.</p>}
        {list.map((r) => <Card key={r.source} className="space-y-1 p-3"><div className="flex items-start justify-between gap-2"><b className="text-sm">{r.source}</b><b className="shrink-0 text-sm">{brl(r.value)}</b></div><p>{r.contacts.toLocaleString("pt-BR")} {r.contacts === 1 ? "contato" : "contatos"}. {r.ready ? <>Dos {r.ready.toLocaleString("pt-BR")} que entraram há 30 dias ou mais, <b>{r.bought.toLocaleString("pt-BR")} {r.bought === 1 ? "comprou" : "compraram"} ({pct(r.pct!, 1)})</b>.</> : "Ainda é cedo para medir a conversão."}{r.ready > 0 && r.ready < 20 && " Amostra pequena."}</p>
          <p className="text-muted-foreground">{[r.days !== null && `metade comprou em até ${Math.round(r.days)} dias`, r.client > 0 && `${r.client} já eram clientes e ficaram fora da conta`].filter(Boolean).join(" · ")}</p></Card>)}
        {blind > 0 && <p className="text-amber-600">{blind} contatos estão sem telefone, e-mail ou CNPJ, então não dá para saber se compraram.</p>}
        <p className="text-muted-foreground">O contato é ligado à venda por telefone, e-mail ou, quando há CNPJ, pela razão social. Quem comprou usando outro telefone não é reconhecido. O valor soma só o que foi comprado depois de entrar no CRM.</p></>}
    </div>);
}
