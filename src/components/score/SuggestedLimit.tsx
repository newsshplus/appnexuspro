const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
/** Limite a prazo sugerido para a empresa consultada. É o mesmo valor da avaliação de crédito. */
export default function SuggestedLimit({ value, cpf = false, admin }: { value: number | null; cpf?: boolean; admin: boolean }) {
  if (!admin && !cpf) return null; // o cálculo usa as vendas da loja inteira, que o vendedor não lê
  return (
    <div className="mb-3 w-full rounded-lg border p-3 text-center text-xs"><p className="text-muted-foreground">Limite sugerido a prazo</p>
      {value === null ? <p className="py-1">Em cálculo. Se demorar, veja o aviso na avaliação de crédito.</p> : <b className={`text-2xl ${value > 0 ? "" : "text-rose-600"}`}>{value > 0 ? brl(value) : cpf ? "Só à vista" : "Sem limite agora"}</b>}
      <p className="text-muted-foreground">{cpf ? "Pessoa física não compra a prazo." : "O motivo e as condições estão em Avaliação de crédito desta empresa."}</p></div>);
}
