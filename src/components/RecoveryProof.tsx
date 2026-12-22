import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { recoveryProof } from "@/lib/intelligence/recoveryProof";
import { brl } from "@/pages/intelligence/shared";
import type { Contact, Purchase } from "../../supabase/functions/_shared/recovery";

const one = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const VERDICT = { cedo: "Ainda é cedo para concluir: são precisos 30 contatos comparáveis.", funciona: "O contato traz venda a mais. A diferença dificilmente é acaso.", sem_prova: "Ainda não há prova: a diferença pode ser acaso.", atrapalha: "Quem recebeu contato comprou menos. Vale rever o texto, a oferta e o momento." };

/** Prova da recuperação: contatados contra clientes na mesma situação que não receberam contato. */
export default function RecoveryProof({ contacts, rows }: { contacts: Contact[]; rows: Purchase[] }) {
  const p = useMemo(() => recoveryProof(contacts, rows), [contacts, rows]), rate = (v: number) => `${one((v / p.contacted) * 100)}%`;
  return (
    <Card className="space-y-1.5 p-3 text-xs"><h3 className="text-sm font-black">A venda viria mesmo sem o contato?</h3>
      {!p.contacted ? <p>A comparação aparece quando houver contatos de recompra com 30 dias completos e pelo menos 10 clientes parecidos sem contato.</p> : <>
        <div className="grid grid-cols-2 gap-2"><div><p className="text-muted-foreground">Com contato</p><p className="text-lg font-black">{rate(p.bought)}</p><p className="text-muted-foreground">{p.bought} de {p.contacted} compraram · {brl(p.revenue)}</p></div><div><p className="text-muted-foreground">Parecidos, sem contato</p><p className="text-lg font-black">{rate(p.expected)}</p><p className="text-muted-foreground">seriam {one(p.expected)} · {brl(p.expectedRevenue)}</p></div></div>
        <p className={`font-bold ${p.verdict === "funciona" ? "text-emerald-600" : p.verdict === "atrapalha" ? "text-rose-600" : ""}`}>{VERDICT[p.verdict]}</p>
        {p.verdict === "funciona" && <p>Venda a mais estimada: {one(p.bought - p.expected)} compras e {brl(p.revenue - p.expectedRevenue)}.</p>}</>}
      <p className="text-muted-foreground">Compara clientes com o mesmo número de compras e o mesmo tempo parado, no mesmo dia. Carrinho e orçamento ficam fora porque já havia intenção de comprar.{p.unmatched > 0 && ` ${p.unmatched} contato(s) sem clientes parecidos suficientes.`} Não é um sorteio: se o vendedor escolhe os melhores para ligar, parte da diferença vem disso.</p></Card>);
}
