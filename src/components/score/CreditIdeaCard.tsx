import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { supabase } from "@/integrations/supabase/client";
import { withCustomerKeys } from "@/lib/customer-segments";
import { creditIdea, fitOrder } from "@/lib/intelligence/creditIdea";
import { companyKey, type Analysis } from "@/lib/intelligence/creditLimit";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { Loading, brl } from "@/pages/intelligence/shared";
import { mergePolicyConfig } from "../../../supabase/functions/_shared/credit-policy";
import { leadCode } from "../../../supabase/functions/_shared/recovery";

const NONE: Record<string, 1> = {}, text = (v: any) => String(v && typeof v === "object" ? v.descricao || v.nome || "" : v ?? "");
interface Props { company: any; document: string; score: number; amount: number; onUse: (order: number, entryPct: number, installments: number) => void }

/** Ideia de crédito para a empresa consultada. Só orienta: quem decide é a análise de crédito. */
export default function CreditIdeaCard({ company, document, score, amount, onUse }: Props) {
  const doc = document.replace(/\D/g, ""), late = useSavedConfig("credito_atrasos", NONE), policy = useSavedConfig<any>("credit_policy_config", {}), first = useSavedConfig<{ value?: number }>("credito_primeira", {}), [edit, setEdit] = useState("");
  const sales = useQuery({ queryKey: ["credit-idea-sales"], staleTime: 10 * 60_000, retry: false, queryFn: async () => withCustomerKeys((await loadPurchaseRows(730)).rows) });
  const last = useQuery({ queryKey: ["credit-idea", doc], enabled: doc.length === 14, retry: false, queryFn: async () => { const { data, error } = await (supabase as any).from("credit_analyses").select("id,company_name,document_type,verdict,created_at,snapshot").eq("document_number", doc).order("created_at", { ascending: false }).limit(1); if (error) throw error; return (data?.[0] ?? null) as Analysis | null; } });
  const cfg = useMemo(() => mergePolicyConfig(policy.value), [policy.value]), firstLimit = Number(first.value.value) || cfg.maxValueThreeInstallments;
  const mine = useMemo(() => { const names = [companyKey(text(company.razao_social)), companyKey(text(company.nome_fantasia))].filter((n) => n.length >= 5); return ((sales.data || []) as any[]).filter((r) => names.includes(companyKey(r.name))); }, [sales.data, company]);
  const codes = useMemo(() => [...new Set([`cnpj:${doc}`, ...mine.map((r) => r.key).filter(Boolean)])].map(leadCode), [mine, doc]), isLate = codes.some((c) => late.value[c]);
  const status = text(company.descricao_situacao_cadastral || company.situacao).toUpperCase(), name = text(company.razao_social) || text(company.nome_fantasia) || "Empresa";
  const idea = useMemo(() => creditIdea({ company: name, isCnpj: doc.length === 14, active: status === "ATIVA", openedAt: company.data_inicio_atividade || company.data_abertura || null, capital: parseFloat(company.capital_social) || null, systemScore: score, sales: mine, analysis: last.data ?? null, late: isLate, firstLimit }, cfg), [name, doc, status, company, score, mine, last.data, isLate, firstLimit, cfg]);
  if (sales.isLoading || last.isLoading || late.loading || policy.loading || first.loading) return <Loading />;
  // Sem ler atrasos, análises ou política, um valor aqui poderia liberar crédito para quem não deve.
  if (sales.error || last.error || late.failed || policy.failed || first.failed) return <Card className="p-4 text-xs">Não consegui ler as vendas, as análises ou as regras agora, então não sugiro crédito. <Button size="sm" variant="outline" onClick={() => location.reload()}>Tentar de novo</Button></Card>;
  const fit = fitOrder(idea, amount, cfg);
  const mark = async () => { try { await late.save((c) => { const n = { ...c }; for (const k of codes) if (isLate) delete n[k]; else n[k] = 1; return n; }); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } };
  const saveFirst = async () => { const value = Number(edit.replace(/\./g, "").replace(",", ".")); if (!(value > 0)) { toast.error("Informe um valor maior que zero."); return; } try { await first.save(() => ({ value })); setEdit(""); toast.success("Teto salvo."); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } };
  return (
    <Card className="space-y-3 p-4 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black">Ideia de crédito para esta empresa</h3><span className="rounded-full border px-2 py-0.5 font-semibold">{idea.provisional ? "Provisória, sem Serasa" : `Risco ${idea.risk}`}</span></div>
      {idea.limit > 0 ? <>
        <div><p className="text-muted-foreground">Até quanto deixar a prazo, somando o que já estiver em aberto</p><b className="text-2xl">{brl(idea.limit)}</b></div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Pedido de até", brl(idea.order)], [`Entrada (${idea.entryPct}%)`, brl(idea.entry)], ["Parcelas", `${idea.installments}x de ${brl(idea.parcel)}`], ["Pela política", idea.policy?.maxDecision || "-"]].map(([k, v]) => <div key={k} className="rounded-lg border p-2"><p className="text-muted-foreground">{k}</p><b className="break-words">{v}</b></div>)}</div>
        <Button size="sm" className="w-full sm:w-auto" onClick={() => onUse(idea.order, idea.entryPct, idea.installments)}>Usar estes valores na análise</Button></>
        : <div className="rounded-lg border border-rose-500/40 bg-rose-500/5 p-3"><b className="text-sm text-rose-600">Não liberar a prazo agora</b><ul className="list-disc pl-4">{idea.blocks.map((b) => <li key={b}>{b}</li>)}</ul><p className="mt-1">Ofereça Pix ou boleto à vista com 10% de desconto, ou cartão em até 10x.</p></div>}
      {fit && <p className="rounded-lg bg-muted/40 p-2"><b>Pedido de {brl(amount)}: </b>{fit.kind === "vista" ? "venda à vista ou no cartão." : fit.kind === "ok" ? `cabe no limite, com entrada de ${brl(fit.entry)} (${fit.entryPct}%).` : `só cabe com entrada de ${brl(fit.entry)} (${fit.entryPct}%).`}</p>}
      <p><b>De onde vem: </b>{idea.source === "historico" ? "histórico de compras" : "teto inicial"}{idea.buys ? ` (${idea.buys} dias de compra, ${brl(idea.bought)} em 2 anos)` : " (nenhuma compra encontrada com esse nome)"}. {idea.why.join("; ")}.</p>
      {idea.raise.length > 0 && <div><b>Para liberar mais</b><ul className="list-disc pl-4">{idea.raise.map((r) => <li key={r}>{r}</li>)}</ul></div>}
      <div className="flex flex-wrap items-end gap-2"><Button size="sm" variant="outline" disabled={!late.ready} onClick={() => void mark()}>{isLate ? "Tirar atraso" : "Já atrasou"}</Button>
        <label className="space-y-1"><span className="block text-muted-foreground">Teto da primeira compra a prazo</span><Input className="h-9 w-40" inputMode="decimal" placeholder={brl(firstLimit)} value={edit} onChange={(e) => setEdit(e.target.value)} /></label>{edit && <Button size="sm" variant="outline" onClick={() => void saveFirst()}>Salvar teto</Button>}</div>
      <p className="text-muted-foreground">As compras são encontradas pelo nome da empresa. O sistema não recebe os boletos em aberto nem os atrasados: desconte o que a empresa já deve. A decisão final continua na análise de crédito.</p>
    </Card>);
}
