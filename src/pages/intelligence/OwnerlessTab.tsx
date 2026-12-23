import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { UserX } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePurchaseRows } from "@/hooks/usePurchaseRows";
import { useTeam } from "@/hooks/useQuotes";
import { supabase } from "@/integrations/supabase/client";
import { ownerless, showDay, type CrmOwner, type LooseGroup } from "@/lib/intelligence/lot9";
import { Empty, Loading, brl, fetchAll } from "./shared";

const label = (g: LooseGroup) => (g.why === "sem" ? "A venda não traz vendedor" : g.why === "parou" ? `Última venda em ${showDay(g.lastSale!)}` : "Vende, mas sem usuário ligado a este nome");
/** Clientes que ninguém ativo está cuidando, para o gestor entregar um a um. */
export default function OwnerlessTab() {
  const rows = usePurchaseRows(), team = useTeam(), [pick, setPick] = useState(""), [show, setShow] = useState(20);
  const crm = useQuery({ queryKey: ["crm-owners"], staleTime: 2 * 60_000, retry: false, queryFn: () => fetchAll<CrmOwner>((a, b) => (supabase as any).from("crm_contacts").select("phone_normalized,email_normalized,assigned_to").not("assigned_to", "is", null).order("id").range(a, b), 50000) });
  const groups = useMemo(() => (rows.data && team.data && crm.data ? ownerless(rows.data.rows, team.data, crm.data) : null), [rows.data, team.data, crm.data]);
  if (rows.isLoading || team.isLoading || crm.isLoading) return <Loading />;
  if (!groups) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas e o CRM agora. <button type="button" className="font-semibold underline" onClick={() => { void rows.refetch(); void team.refetch(); void crm.refetch(); }}>Tentar de novo</button></Empty></div>;
  const g = groups.find((x) => x.seller === pick) ?? groups[0], total = groups.reduce((a, x) => a + x.clients.length, 0);
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><UserX className="h-5 w-5 text-primary" /> Carteira sem dono</h2><p className="text-muted-foreground">Clientes que compraram nos últimos 12 meses e hoje não têm um vendedor ativo cuidando. Comece pelos que mais compraram.</p></div>
      {!g ? <Empty>Todos os clientes do último ano têm um vendedor ativo.</Empty> : <>
        <p className="text-sm"><b>{total.toLocaleString("pt-BR")} {total === 1 ? "cliente" : "clientes"}</b>, que compraram {brl(groups.reduce((a, x) => a + x.year, 0))} em 12 meses.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{groups.slice(0, 12).map((x) => <button key={x.seller || "-"} type="button" aria-pressed={x === g} onClick={() => { setPick(x.seller); setShow(20); }} className={`rounded-lg border p-3 text-left ${x === g ? "border-primary bg-primary/10" : "bg-card"}`}><span className="flex justify-between gap-2"><b className="min-w-0 break-words">{x.seller || "Sem vendedor"}</b><b className="shrink-0">{brl(x.year)}</b></span><span className="block text-muted-foreground">{x.clients.length} {x.clients.length === 1 ? "cliente" : "clientes"} · {label(x)}</span></button>)}</div>
        {g.why === "vinculo" && <p className="text-amber-600">Se esta pessoa ainda trabalha na loja, ligue o nome ao usuário dela no Admin em vez de repassar os clientes.</p>}
        <h3 className="text-sm font-black">{g.seller || "Sem vendedor"}</h3>
        {g.clients.slice(0, show).map((c) => <Card key={c.person.key} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{c.person.name || "Cliente"}</b><p className="text-muted-foreground">{c.orders} {c.orders === 1 ? "compra" : "compras"} em 24 meses, a última em {showDay(c.last)}</p>{c.product && <p className="break-words">Último produto: {c.product}</p>}</div><div className="shrink-0 text-right"><b className="text-sm">{brl(c.year)}</b><p className="text-muted-foreground">em 12 meses</p></div></div>
          <ReachOut id={`semdono-${c.person.key}`} person={c.person} title={`Cliente novo na sua carteira: ${brl(c.year)} em 12 meses`} why={`${g.seller ? `Era atendido por ${g.seller}` : "Estava sem vendedor"}. Última compra em ${showDay(c.last)}${c.product ? `: ${c.product}` : ""}. Apresente-se e pergunte se precisa de algo.`} subject="Seu novo contato na loja" body={`Passo a cuidar do seu atendimento aqui na loja.${c.product ? ` Vi que a sua última compra foi ${c.product}.` : ""} Deu tudo certo?\n\nQuando precisar de orçamento, reposição ou ajuda com algum pedido, pode falar direto comigo.`} /></Card>)}
        {g.clients.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({g.clients.length - show})</Button>}</>}
      <p className="text-muted-foreground">Vale o vendedor da última compra. Conta como parado quem está há mais de 45 dias sem vender: férias ou afastamento também aparecem aqui. Quem já está no CRM com um vendedor ativo não entra. "Passar para..." cria a tarefa e transfere o contato no CRM; não altera vendas já feitas, metas nem comissão.</p>
    </div>);
}
