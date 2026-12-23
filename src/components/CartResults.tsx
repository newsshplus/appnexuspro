import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { cartResults, COMPARE_DAYS, type CartContact, type CartRow, type CartTally } from "@/lib/intelligence/cartResults";
import { MIN_CONTACTS } from "@/lib/intelligence/recoveryProof";
import { brl, pct } from "@/pages/intelligence/shared";

const HOW = { whatsapp: "WhatsApp", email: "E-mail", ligacao: "Ligação" } as const;
const VERDICT = { cedo: `Ainda é cedo para concluir: são precisos ${MIN_CONTACTS} carrinhos contatados.`, funciona: "O contato traz venda a mais. A diferença dificilmente é acaso.", sem_prova: "Ainda não há prova: a diferença pode ser acaso.", atrapalha: "Quem recebeu contato comprou menos. Vale rever o texto, a oferta e o momento." };
const wait = (h: number) => (h < 1 ? "menos de 1 hora" : h < 48 ? `${Math.round(h)} hora${Math.round(h) === 1 ? "" : "s"}` : `${Math.round(h / 24)} dias`);
const WAITED = { "4h": "Em até 4 horas", "24h": "De 4 a 24 horas", depois: "Depois de 1 dia" };
const SPEED = { cedo: `Ainda é cedo para comparar: são precisos ${MIN_CONTACTS} contatos no primeiro dia e ${MIN_CONTACTS} depois.`, rapido: "Quem foi procurado no primeiro dia comprou mais. A diferença dificilmente é acaso: vale um prazo curto.", sem_diferenca: "Até aqui, falar no primeiro dia ou depois deu resultado parecido.", depois: "Quem foi procurado depois do primeiro dia comprou mais. Vale rever a pressa no contato." };
const KIND = {
  carrinho: { one: "carrinho", many: "carrinhos", won: ["virou compra", "viraram compra"], note: "Conta o pedido pago no site ou no PDV até 30 dias depois do carrinho, com o mesmo e-mail ou telefone." },
  pedido: { one: "pedido", many: "pedidos", won: ["foi pago", "foram pagos"], note: "Conta o pedido que estava sem pagamento e foi pago, ou outra compra do mesmo cliente em até 30 dias." },
} as const;

/** O que o contato com os carrinhos trouxe: compras, valor, por pessoa e contra os que ninguém procurou. */
export default function CartResults({ rows, contacts, names, team, kind = "carrinho" }: { kind?: keyof typeof KIND; rows: CartRow[]; contacts: CartContact[]; names: Map<string, string>; team: boolean }) {
  const k = KIND[kind], carts = (n: number) => `${n} ${n === 1 ? k.one : k.many}`;
  const r = useMemo(() => cartResults(rows, contacts), [rows, contacts]);
  const line = (x: CartTally, label: string) => <div key={x.id} className="flex items-start justify-between gap-3 py-1.5"><span className="min-w-0 break-words">{label}</span><span className="shrink-0 text-right"><b>{brl(x.revenue)}</b><span className="block text-muted-foreground">{x.bought} de {carts(x.contacted)}{x.contacted >= 20 && ` · ${pct((x.bought / x.contacted) * 100)}`}</span></span></div>;
  return (
    <Card className="space-y-3 p-3 text-xs"><h3 className="text-sm font-black">O contato com os {k.many} está dando resultado?</h3>
      {!r.contacted ? <p>Nenhum contato registrado nos últimos 60 dias. Use E-mail, Chamar no WhatsApp, ou marque em "Como foi?" depois de ligar. O resultado aparece aqui.</p> : <>
        <p className="text-sm"><b>{carts(r.contacted)}</b> com contato, <b>{r.bought}</b> {k.won[r.bought === 1 ? 0 : 1]} e <b className="text-emerald-600">{brl(r.revenue)}</b> em vendas.{r.hours !== null && ` Metade dos contatos saiu em até ${wait(r.hours)}.`}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {team && <div className="divide-y"><p className="pb-1 font-bold">Por pessoa</p>{r.people.map((x) => line(x, names.get(x.id) || "Usuário sem vendedor ligado"))}</div>}
          <div className="divide-y"><p className="pb-1 font-bold">Por forma de contato</p>{r.how.map((x) => line(x, HOW[x.id as keyof typeof HOW] || x.id))}</div>
        </div></>}
      {r.idle.n > 0 && <div className="divide-y"><p className="pb-1 font-bold">Sem nenhum contato: {carts(r.idle.n)}, {brl(r.idle.value)}</p>{team && r.idleBy.some((x) => x.id) && r.idleBy.map((x) => <div key={x.id} className="flex justify-between gap-3 py-1.5"><span className="min-w-0 break-words">{x.id ? names.get(x.id) || "Usuário sem vendedor ligado" : "Sem vendedor"}</span><span className="shrink-0">{x.n} · <b>{brl(x.value)}</b></span></div>)}</div>}
      {team && r.speed.rows.some((x) => x.contacted) && <div className="space-y-1"><p className="font-bold">Falar rápido faz diferença?</p><div className="divide-y">{r.speed.rows.map((x) => <div key={x.id} className="flex justify-between gap-3 py-1.5"><span>{WAITED[x.id]}</span><span className="shrink-0">{x.bought} de {x.contacted}{x.contacted >= 20 && <b> · {pct((x.bought / x.contacted) * 100)}</b>}</span></div>)}</div><p className="font-semibold">{SPEED[r.speed.verdict]}</p><p className="text-muted-foreground">Compras em até {COMPARE_DAYS} dias do primeiro contato. Contatos mais recentes ainda não entram.</p></div>}
      {team && kind === "carrinho" && r.compare && <div className="space-y-1"><p className="font-bold">A compra viria mesmo sem o contato?</p><p>Em {COMPARE_DAYS} dias, compraram {r.compare.bought} dos {carts(r.compare.contacted)} contatados. Entre os que ficaram parados pelo mesmo tempo e ninguém procurou, o normal seria {r.compare.expected.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}.</p><p className="font-semibold">{VERDICT[r.compare.verdict]}</p></div>}
      <p className="text-muted-foreground">Últimos 60 dias. {k.note} A venda é de quem falou por último antes da compra. A porcentagem aparece com 20 {k.many} ou mais.</p>
    </Card>);
}
