import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { withCustomerKeys } from "@/lib/customer-segments";
import { creditBase, type BaseRow } from "@/lib/intelligence/creditBase";
import PurchaseProof from "@/components/score/PurchaseProof";
import { companyKey, creditLimits, type Analysis } from "@/lib/intelligence/creditLimit";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { Empty, Loading, brl, fetchAll } from "@/pages/intelligence/shared";
import { leadCode } from "../../../supabase/functions/_shared/recovery";
import { mergePolicyConfig } from "../../../supabase/functions/_shared/credit-policy";

const NONE: Record<string, 1> = {}, STATUS = { ok: "", falta: "sem análise de crédito", vencida: "análise com mais de 6 meses", cpf: "pessoa física" };

/** Limite de crédito sugerido pelo histórico de compras. Só orienta: a decisão continua na análise de crédito. */
export default function CreditLimits() {
  const late = useSavedConfig("credito_atrasos", NONE), policy = useSavedConfig<any>("credit_policy_config", {}), [find, setFind] = useState(""), [show, setShow] = useState(40);
  const { data, isLoading, error } = useQuery({ queryKey: ["credit-limits"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const [p, a] = await Promise.all([loadPurchaseRows(730), fetchAll<Analysis>((x, y) => (supabase as any).from("credit_analyses").select("id,company_name,document_type,verdict,created_at,snapshot").order("created_at", { ascending: false }).order("id").range(x, y), 3000)]); return { rows: withCustomerKeys(p.rows), analyses: a }; } });
  const min = mergePolicyConfig(policy.value).minFaturamento, base = useMemo(() => (data ? creditBase(data.rows as BaseRow[]) : null), [data]), buyers = useMemo(() => new Map((base?.buyers || []).map((b) => [b.key, b])), [base]);
  const all = useMemo(() => { if (!data || !base) return []; const stop: Record<string, 1> = {}; for (const b of base.buyers) if ([b.key, ...b.old].some((k) => late.value[leadCode(k)])) stop[leadCode(b.key)] = 1; return creditLimits(base.buyers.flatMap((b) => b.rows), data.analyses, stop, leadCode); }, [data, base, late.value]);
  const list = all.filter((r) => !find || companyKey(r.name).includes(companyKey(find)));
  const mark = async (key: string, on: boolean) => { try { await late.save((c) => { const n = { ...c }; if (on) n[leadCode(key)] = 1; else for (const k of [key, ...(buyers.get(key)?.old || [])]) delete n[leadCode(k)]; return n; }); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } };
  if (isLoading || late.loading) return <Loading />;
  if (error) return <Empty>Não foi possível ler as vendas ou as análises agora.</Empty>;
  return (
    <div className="space-y-3">
      <Card className="space-y-2 p-3 text-xs sm:p-4"><h3 className="text-sm font-black">Quanto liberar a prazo para cada cliente</h3>
        <p>Só empresas, somadas pela razão social e pelo estado da nota. Vendas de marketplace e de pessoa física ficam de fora. Toque em "Ver as notas" para conferir cada total.</p>
        <p>Parte de dois meses da compra média, sem passar de 1,5 vez a maior compra do ano. A última análise de crédito e o limite do bureau só diminuem o valor.</p>
        <p className="text-amber-600"><b>Esta lista não desconta o que está em Contas a receber.</b> Se um cliente já atrasou, marque "Já atrasou" para zerar o limite. Antes de liberar, faça a análise de crédito normal.</p>
        <div className="flex flex-wrap gap-2"><Input aria-label="Buscar cliente" className="h-9 max-w-xs" placeholder="Buscar cliente" value={find} onChange={(e) => setFind(e.target.value)} /><Button size="sm" variant="outline" disabled={!list.length} onClick={() => downloadCsv("limites-sugeridos.csv", ["Cliente", "Limite sugerido", "Compras 12 meses", "Média mensal", "Maior compra", "Dias com compra", "Análise", "Motivo"], list.map((r) => [r.name, r.limit, Math.round(r.year), Math.round(r.monthly), Math.round(r.biggest), r.buys, STATUS[r.analysis] || "em dia", r.why.join("; ")]))}>CSV</Button></div></Card>
      {late.failed && <p className="text-xs text-amber-600">Não consegui ler quem já atrasou: esses clientes podem aparecer com limite.</p>}
      {!list.length ? <Empty>{all.length ? "Nenhum cliente com esse nome." : "Nenhum cliente com 3 compras no ano e 6 meses de histórico."}</Empty> : list.slice(0, show).map((r) => <Card key={r.key} className="flex flex-wrap items-start justify-between gap-2 p-3 text-xs"><div className="min-w-0 flex-1 basis-48"><p className="break-words text-sm font-bold">{r.name}{buyers.get(r.key)?.state ? ` (${buyers.get(r.key)!.state})` : ""}</p><p className="text-muted-foreground">{brl(r.year)} em 12 meses, em {r.buys} dias de compra · maior {brl(r.biggest)}</p><p>{r.why.join("; ")}</p><PurchaseProof rows={buyers.get(r.key)?.rows || []} />{STATUS[r.analysis] && <p className="font-semibold text-amber-600">{STATUS[r.analysis]}</p>}</div>
        <div className="flex shrink-0 flex-col items-end gap-1"><b className={`text-lg ${r.limit ? "" : "text-rose-600"}`}>{r.limit ? brl(r.limit) : "Não liberar"}</b>{r.limit > 0 && r.limit <= min && <span className="text-amber-600">abaixo do mínimo para faturar ({brl(min)})</span>}<Button size="sm" variant="outline" className="h-8 text-xs" disabled={!late.ready} onClick={() => void mark(r.key, !r.blocked)}>{r.blocked ? "Tirar atraso" : "Já atrasou"}</Button></div></Card>)}
      {list.length > show && <Button variant="outline" size="sm" className="w-full" onClick={() => setShow((n) => n + 40)}>Mostrar mais ({list.length - show})</Button>}
      {base && <p className="text-xs text-muted-foreground">Vendas dos últimos 2 anos que ficaram de fora: {base.left.market} de marketplace, {base.left.pf} de pessoa física, {base.left.unknown} sem o tipo de cliente na planilha, {base.left.noName} sem nome de empresa e {base.left.repeated} repetidas.</p>}
      <p className="text-xs text-muted-foreground">A análise é ligada ao cliente pelo nome da empresa: nomes diferentes aparecem como "sem análise". A marcação de atraso guarda só um código, sem nome nem documento.</p>
    </div>);
}
