import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Landmark, Trash2, TrendingDown, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCachedData } from "@/hooks/useCachedData";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { receivablesQuery } from "@/hooks/useReceivables";
import { totals } from "@/lib/intelligence/receivables";
import { downloadCsv } from "@/lib/csv";
import { NO_CASH, cashFlow, chinaDue, delayOf, payMix, type CashConfig } from "@/lib/intelligence/cashFlow";
import { cancelQuery, dailySalesQuery, dayAgo } from "@/lib/intelligence/queries";
import { NO_COSTS } from "@/lib/intelligence/realProfit";
import { loadComprasChina, type ComprasChinaData } from "@/pages/ComprasChinaPage";
import { Empty, Kpi, Loading, brl, pct } from "./shared";

const br = (s: string) => s.split("-").reverse().join("/"), local = () => new Date().toLocaleDateString("sv-SE"), num = (s: string, neg = false) => { const t = s.trim(), n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return t === "" || !Number.isFinite(n) || (!neg && n < 0) ? null : n; };

/** Caixa dos próximos 90 dias: o que deve entrar das vendas, o que sai e a semana mais apertada. */
export default function CashFlowTab() {
  const cfg = useSavedConfig<CashConfig>("caixa_config", NO_CASH), costs = useSavedConfig("lucro_custos", NO_COSTS), sales = useQuery(cancelQuery);
  const daily = useQuery(dailySalesQuery);
  const china = useCachedData<ComprasChinaData>("compras_china_v6", loadComprasChina, { maxAgeMs: 10 * 60_000 });
  const c = cfg.value, today = local(), bills = useQuery(receivablesQuery), overdue = useMemo(() => totals(bills.data || [], today).late, [bills.data, today]);
  const mix = useMemo(() => payMix((sales.data || []) as any, dayAgo(90)), [sales.data]), due = useMemo(() => (china.data ? chinaDue(china.data.cronograma, today) : []), [china.data, today]);
  const v = useMemo(() => (daily.data && mix.length ? cashFlow({ daily: daily.data, mix, config: c, tax: costs.value.tax, fees: costs.value.fees, china: due }) : null), [daily.data, mix, c, costs.value, due]);
  const [bal, setBal] = useState(""), [fx, setFx] = useState(""), [delays, setDelays] = useState<Record<string, string>>({}), [bill, setBill] = useState({ name: "", value: "", date: "", monthly: true });
  useEffect(() => { setBal(c.balance == null ? "" : String(c.balance).replace(".", ",")); setFx(c.fx == null ? "" : String(c.fx).replace(".", ",")); setDelays(Object.fromEntries(Object.entries(c.delays).map(([k, n]) => [k, String(n)]))); }, [c]);
  const save = async (change: (x: CashConfig) => CashConfig, ok: string) => { try { await cfg.save(change); toast.success(ok); return true; } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); return false; } };
  const billValue = num(bill.value);
  if (cfg.loading || costs.loading || daily.isLoading || sales.isLoading) return <Loading />;
  const usd = due.reduce((a, d) => a + d.usd, 0), top = v ? Math.max(1, ...v.weeks.map((w) => Math.abs(w.end))) : 1, old = c.balanceAt && (Date.parse(today) - Date.parse(c.balanceAt)) / 86_400_000 > 3;
  const missing = [c.balance == null && "saldo de hoje", !c.bills.length && "contas a pagar (aluguel, salários, fornecedores)", costs.value.tax == null && "imposto (aba Lucro real)", usd > 0 && !c.fx && "dólar, para contar os pagamentos da China"].filter(Boolean) as string[];
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Landmark className="h-5 w-5 text-primary" /> Caixa dos próximos 90 dias</h2><p className="text-xs text-muted-foreground">Vendas já feitas e previstas entram quando o dinheiro cai na conta. O frete cobrado fica fora, porque é repassado.</p></div><Button size="sm" variant="outline" disabled={!v} onClick={() => downloadCsv("caixa-90-dias.csv", ["De", "Até", "Entra", "Sai", "Saldo", "Saldo com venda fraca"], v!.weeks.map((w) => [br(w.from), br(w.to), Math.round(w.in), Math.round(w.out), Math.round(w.end), Math.round(w.endLow)]))}>CSV</Button></div>
      {cfg.failed && <Card className="border-amber-500/60 p-3 text-xs">Não consegui ler o saldo e as contas salvas. Atualize a página antes de usar estes números.</Card>}
      {!cfg.failed && missing.length > 0 && <Card className="border-amber-500/60 p-3 text-xs"><b>A conta ainda não está completa.</b> Falta informar: {missing.join("; ")}.</Card>}
      {overdue > 0 && <Card className="p-3 text-xs">Em Contas a receber há <b>{brl(overdue)}</b> vencidos. Esse dinheiro não entra nesta previsão, porque a data é incerta.</Card>}
      {old && <Card className="border-amber-500/60 p-3 text-xs">O saldo é de {br(c.balanceAt)}. Atualize para a conta começar do valor certo.</Card>}
      {china.error && !china.data && <Card className="border-amber-500/60 p-3 text-xs">Não consegui ler a planilha da China: os pagamentos dela não estão na conta.</Card>}
      {!v ? <Empty>Não foi possível montar a previsão: são precisos pelo menos 3 meses de vendas.</Empty> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Kpi icon={TrendingDown} label="Ponto mais baixo" value={brl(v.low.value)} sub={`em ${br(v.low.date)}`} tone={v.low.value < 0 ? "text-rose-600" : ""} /><Kpi icon={CalendarClock} label="Se a venda for fraca" value={brl(v.prudent.value)} sub={`em ${br(v.prudent.date)}`} tone={v.prudent.value < 0 ? "text-rose-600" : ""} /><Kpi icon={Wallet} label="Entra em 90 dias" value={brl(v.totalIn)} sub="já sem as taxas informadas" /><Kpi icon={Wallet} label="Sai em 90 dias" value={brl(v.totalOut)} sub="só o que foi informado" /></div>
        {v.negative && c.balance != null && <Card className="border-rose-500/60 p-3 text-sm">O caixa fica negativo em <b>{br(v.negative)}</b>. Dá para antecipar vendas, negociar um vencimento ou adiar uma compra antes disso.</Card>}
        <Card className="space-y-2 p-3 text-xs"><h3 className="text-sm font-black">Semana a semana</h3>{v.weeks.map((w) => <div key={w.from}><p className="flex justify-between gap-2"><span>{br(w.from).slice(0, 5)} a {br(w.to).slice(0, 5)}<span className="text-muted-foreground"> · entra {brl(w.in)}, sai {brl(w.out)}</span></span><b className={`shrink-0 ${w.end < 0 ? "text-rose-600" : ""}`}>{brl(w.end)}</b></p><div className="h-1.5 rounded bg-muted"><div className={`h-full rounded ${w.end < 0 ? "bg-rose-600" : "bg-primary"}`} style={{ width: `${(Math.abs(w.end) / top) * 100}%` }} /></div></div>)}</Card>
        {v.big.length > 0 && <Card className="p-3 text-xs"><h3 className="mb-2 text-sm font-black">Maiores saídas</h3>{v.big.map((b, i) => <p key={i} className="flex justify-between gap-2 border-t py-1.5"><span className="min-w-0 break-words">{br(b.date)} · {b.name}</span><b className="shrink-0">{brl(b.value)}</b></p>)}{v.undated > 0 && <p className="mt-2 text-muted-foreground">{brl(v.undated)} da China estão sem vencimento na planilha. Por prudência, contei daqui a 7 dias.</p>}</Card>}
      </>}
      <Card className="space-y-3 p-3 text-xs sm:p-4"><h3 className="text-sm font-black">Saldo, dólar e prazos</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><label>Saldo em conta hoje (R$)<Input inputMode="decimal" className="h-9" value={bal} onChange={(e) => setBal(e.target.value)} /></label><label>Dólar para pagar a China<Input inputMode="decimal" className="h-9" value={fx} onChange={(e) => setFx(e.target.value)} /></label>{mix.map((m) => <label key={m.group}>{m.group} ({pct(m.share * 100)}): dias até receber<Input inputMode="numeric" className="h-9" value={delays[m.group] ?? ""} placeholder={String(delayOf(NO_CASH, m.group))} onChange={(e) => setDelays({ ...delays, [m.group]: e.target.value })} /></label>)}</div>
        <p className="text-muted-foreground">Prazo vazio usa o número em cinza, que é só uma suposição. Se o cartão cai parcelado, informe a média de dias.</p>
        <Button size="sm" disabled={!cfg.ready} onClick={() => void save((x) => ({ ...x, balance: num(bal, true), balanceAt: today, fx: num(fx), delays: Object.fromEntries(Object.entries(delays).filter(([, d]) => num(d) !== null).map(([k, d]) => [k, Math.min(365, Math.round(num(d)!))])) }), "Saldo e prazos salvos.")}>Salvar</Button></Card>
      <Card className="space-y-3 p-3 text-xs sm:p-4"><h3 className="text-sm font-black">Contas a pagar</h3>
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4"><label>Conta<Input className="h-9" value={bill.name} onChange={(e) => setBill({ ...bill, name: e.target.value })} /></label><label>Valor (R$)<Input inputMode="decimal" className="h-9" value={bill.value} onChange={(e) => setBill({ ...bill, value: e.target.value })} /></label><label>{bill.monthly ? "Primeiro vencimento" : "Vencimento"}<Input type="date" className="h-9" value={bill.date} onChange={(e) => setBill({ ...bill, date: e.target.value })} /></label><label className="flex h-9 items-center gap-2"><input type="checkbox" checked={bill.monthly} onChange={(e) => setBill({ ...bill, monthly: e.target.checked })} />Todo mês</label></div>
        <Button size="sm" disabled={!cfg.ready || !bill.name.trim() || !billValue || !bill.date} onClick={() => void save((x) => ({ ...x, bills: [...x.bills, { id: crypto.randomUUID(), name: bill.name.trim(), value: billValue!, date: bill.date, monthly: bill.monthly }] }), "Conta adicionada.").then((ok) => ok && setBill({ name: "", value: "", date: "", monthly: true }))}>Adicionar conta</Button>
        {c.bills.map((b) => <div key={b.id} className="flex items-center justify-between gap-2 border-t pt-2"><span className="min-w-0 break-words"><b>{b.name}</b> · {b.monthly ? `todo dia ${Number(b.date.slice(8, 10))}` : br(b.date)}</span><span className="flex shrink-0 items-center gap-1"><b>{brl(b.value)}</b><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remover ${b.name}`} onClick={() => void save((x) => ({ ...x, bills: x.bills.filter((y) => y.id !== b.id) }), "Conta removida.")}><Trash2 className="h-4 w-4" /></Button></span></div>)}
        <p className="text-muted-foreground">Impostos de importação não têm vencimento na planilha: cadastre aqui.</p></Card>
    </div>);
}
