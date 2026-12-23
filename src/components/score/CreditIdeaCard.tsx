import { receivablesQuery } from "@/hooks/useReceivables";
import { debtOf } from "@/lib/intelligence/receivables";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { supabase } from "@/integrations/supabase/client";
import { withCustomerKeys } from "@/lib/customer-segments";
import { creditIdea, creditVerdict, fitOrder } from "@/lib/intelligence/creditIdea";
import { buyerKey, salesOf, type BaseRow } from "@/lib/intelligence/creditBase";
import { type Analysis } from "@/lib/intelligence/creditLimit";
import PurchaseProof from "@/components/score/PurchaseProof";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { Loading, brl } from "@/pages/intelligence/shared";
import { readCreditDocs, type ConfirmedBureau } from "../../../supabase/functions/_shared/credit-docs";
import { evaluateCreditPolicy, mergePolicyConfig } from "../../../supabase/functions/_shared/credit-policy";
import { leadCode } from "../../../supabase/functions/_shared/recovery";

const NONE: Record<string, 1> = {}, text = (v: any) => String(v && typeof v === "object" ? v.descricao || v.nome || "" : v ?? "");
/** O que a pessoa conferiu nos arquivos, como texto dos campos. */
export interface BureauForm { score: string; limit: string; restrictions: "" | "sim" | "nao"; owed: string }
export const EMPTY_BUREAU: BureauForm = { score: "", limit: "", restrictions: "", owed: "" };
const number = (v: string) => { const n = Number(/,/.test(v) ? v.replace(/\./g, "").replace(",", ".") : v.replace(/\.(?=\d{3}(\D|$))/g, "")); return v.trim() && Number.isFinite(n) && n >= 0 ? n : null; };
export const confirmedBureau = (f: BureauForm): ConfirmedBureau => { const score = number(f.score); return { score: score !== null && score <= 1000 ? score : null, limit: number(f.limit), restrictions: f.restrictions ? f.restrictions === "sim" : null }; };
interface Props { company: any; document: string; score: number; amount: number; entryPct: number; installments: number; texts: string[]; names: string[]; unread: number; reading: boolean; onRead: () => void; form: BureauForm; onForm: (f: BureauForm) => void; onAvailable: (value: number | null) => void; onUse: (order: number, entryPct: number, installments: number) => void }

/** Ideia de crédito para a empresa consultada. Só orienta: quem decide é a análise de crédito. */
export default function CreditIdeaCard({ company, document, score, amount, entryPct, installments, texts, names, unread, reading, onRead, form, onForm, onAvailable, onUse }: Props) {
  const doc = document.replace(/\D/g, ""), late = useSavedConfig("credito_atrasos", NONE), policy = useSavedConfig<any>("credit_policy_config", {}), first = useSavedConfig<{ value?: number }>("credito_primeira", {}), [edit, setEdit] = useState("");
  const sales = useQuery({ queryKey: ["credit-idea-sales"], staleTime: 10 * 60_000, retry: false, queryFn: async () => withCustomerKeys((await loadPurchaseRows(730)).rows) });
  const last = useQuery({ queryKey: ["credit-idea", doc], enabled: doc.length === 14, retry: false, queryFn: async () => { const { data, error } = await (supabase as any).from("credit_analyses").select("id,company_name,document_type,verdict,created_at,snapshot").eq("document_number", doc).order("created_at", { ascending: false }).limit(1); if (error) throw error; return (data?.[0] ?? null) as Analysis | null; } });
  const extra = useQuery({ queryKey: ["credit-idea-rules", doc], retry: false, queryFn: async () => { const db = supabase as any, [g, e] = await Promise.all([db.from("system_settings").select("value").eq("key", "credit_grantor_cnpj").maybeSingle(), db.from("credit_policy_exceptions").select("rule_code,reason,authorized_by_email").eq("document_number", doc).gt("expires_at", new Date().toISOString())]); return { grantor: String(g.data?.value || "15718511000110"), exceptions: ((e.data || []) as any[]).map((x) => ({ code: x.rule_code, by: x.authorized_by_email || "administrador", reason: x.reason })) }; } });
  const docs = useMemo(() => readCreditDocs({ systemCnpj: doc, grantorCnpj: extra.data?.grantor || "15718511000110", texts, amount, partners: (Array.isArray(company.qsa) ? company.qsa : []).map((q: any) => String(q?.nome_socio || q?.nome || "")).filter(Boolean), confirmed: confirmedBureau(form) }), [doc, extra.data, texts, amount, company, form]);
  const cfg = useMemo(() => mergePolicyConfig(policy.value), [policy.value]), firstLimit = Number(first.value.value) || cfg.maxValueThreeInstallments;
  const found = useMemo(() => salesOf((sales.data || []) as BaseRow[], { legal: text(company.razao_social), trade: text(company.nome_fantasia), state: text(company.uf || company.estabelecimento?.estado?.sigla || company.estado?.sigla), city: text(company.municipio || company.cidade || company.estabelecimento?.cidade) }), [sales.data, company]), mine = found.rows;
  const codes = useMemo(() => [...new Set([`cnpj:${doc}`, ...mine.map((r) => buyerKey(r.name, r.state)), ...found.old])].map(leadCode), [found, mine, doc]), isLate = codes.some((c) => late.value[c]);
  const bills = useQuery(receivablesQuery), debt = useMemo(() => debtOf(bills.data || [], doc, [text(company.razao_social)], new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)), [bills.data, doc, company]), owed = form.owed.trim() ? number(form.owed) || 0 : debt.owed;
  const status = text(company.descricao_situacao_cadastral || company.situacao).toUpperCase(), name = text(company.razao_social) || text(company.nome_fantasia) || "Empresa";
  const idea = useMemo(() => creditIdea({ company: name, isCnpj: doc.length === 14, active: status === "ATIVA", openedAt: company.data_inicio_atividade || company.data_abertura || null, capital: parseFloat(company.capital_social) || null, systemScore: score, sales: mine, analysis: last.data ?? null, late: isLate || debt.late > 0, firstLimit, owed, live: { score: docs.bureauScore, limit: docs.bureauLimit, restrictions: docs.restrictions } }, cfg), [name, doc, status, company, score, mine, last.data, isLate, firstLimit, cfg, docs, owed, debt.late]);
  const ready = !!(sales.data && last.isSuccess && late.ready && policy.ready && first.ready);
  useEffect(() => { onAvailable(ready ? idea.limit : null); return () => onAvailable(null); }, [ready, idea.limit, onAvailable]);
  const result = useMemo(() => amount > 0 ? evaluateCreditPolicy({ documentType: "cnpj", amount, entryPct, installments, systemScore: score, bureauScore: docs.bureauScore, bureauLimit: docs.bureauLimit, hasRestrictions: docs.restrictions, docChecks: docs.docChecks, docAlerts: docs.docAlerts, availableLimit: idea.limit, openedAt: company.data_inicio_atividade || null, capital: parseFloat(company.capital_social) || null, exceptions: extra.data?.exceptions }, cfg) : null, [amount, entryPct, installments, score, docs, idea, company, extra.data, cfg]);
  if (sales.isLoading || last.isLoading || late.loading || extra.isLoading || policy.loading || first.loading || bills.isLoading) return <Loading />;
  // Sem ler atrasos, análises ou política, um valor aqui poderia liberar crédito para quem não deve.
  if (sales.error || last.error || late.failed || policy.failed || first.failed) return <Card className="p-4 text-xs">Não consegui ler as vendas, as análises ou as regras agora, então não sugiro crédito. <Button size="sm" variant="outline" onClick={() => location.reload()}>Tentar de novo</Button></Card>;
  const fit = fitOrder(idea, amount, cfg), verdict = result && creditVerdict(idea, result), TONE = { ok: "border-emerald-500/40 bg-emerald-500/5 text-emerald-600", aviso: "border-amber-500/40 bg-amber-500/5 text-amber-600", nao: "border-rose-500/40 bg-rose-500/5 text-rose-600" };
  const has = { bureau: docs.found.bureau || names.some((n) => /serasa|spc|bureau|scpc/i.test(n)), qsa: docs.found.qsa || names.some((n) => /qsa|s[oó]cio/i.test(n)), budget: docs.found.budget || names.some((n) => /or[cç]amento|proposta/i.test(n)) }, set = (k: keyof BureauForm, v: string) => onForm({ ...form, [k]: v } as BureauForm);
  const read = (n: number | null, money = false) => n === null ? "não lido" : money ? brl(n) : String(n);
  const mark = async () => { try { await late.save((c) => { const n = { ...c }; for (const k of codes) if (isLate) delete n[k]; if (!isLate) for (const k of [`cnpj:${doc}`, ...mine.map((r) => buyerKey(r.name, r.state))]) n[leadCode(k)] = 1; return n; }); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } };
  const saveFirst = async () => { const value = Number(edit.replace(/\./g, "").replace(",", ".")); if (!(value > 0)) { toast.error("Informe um valor maior que zero."); return; } try { await first.save(() => ({ value })); setEdit(""); toast.success("Teto salvo."); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } };
  return (
    <Card className="space-y-3 p-4 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black">Avaliação de crédito desta empresa</h3><span className="rounded-full border px-2 py-0.5 font-semibold">{idea.provisional ? "Provisória, sem Serasa" : `Risco ${idea.risk}`}</span></div>
      <div className="space-y-2"><div className="flex flex-wrap gap-1.5">{([["Serasa/bureau", has.bureau], ["QSA", has.qsa], ["Orçamento", has.budget]] as const).map(([k, ok]) => <span key={k} className={`rounded-full border px-2 py-0.5 ${ok ? "border-emerald-500/40 text-emerald-600" : "text-muted-foreground"}`}>{ok ? "Anexado: " : "Falta: "}{k}</span>)}</div>
        {unread > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 p-2"><span>{unread === 1 ? "1 arquivo é imagem e ainda não foi lido." : `${unread} arquivos são imagem e ainda não foram lidos.`}</span><Button size="sm" variant="outline" disabled={reading} onClick={onRead}>{reading ? "Lendo..." : "Ler com IA"}</Button></div>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <label className="space-y-1"><span className="block text-muted-foreground">Score do Serasa</span><Input className="h-9" inputMode="numeric" placeholder={read(docs.read.score)} value={form.score} onChange={(e) => set("score", e.target.value)} /></label>
          <label className="space-y-1"><span className="block text-muted-foreground">Limite do Serasa</span><Input className="h-9" inputMode="decimal" placeholder={read(docs.read.limit, true)} value={form.limit} onChange={(e) => set("limit", e.target.value)} /></label>
          <label className="space-y-1"><span className="block text-muted-foreground">Tem restrição?</span><select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={form.restrictions} onChange={(e) => set("restrictions", e.target.value)}><option value="">Conferir</option><option value="nao">Não tem</option><option value="sim">Tem</option></select></label>
          <label className="space-y-1"><span className="block text-muted-foreground">Já deve hoje (R$)</span><Input className="h-9" inputMode="decimal" placeholder={debt.owed ? brl(debt.owed) : "0"} value={form.owed} onChange={(e) => set("owed", e.target.value)} /></label></div>
        {debt.owed > 0 && <p className={debt.late ? "font-semibold text-rose-600" : ""}>Em Contas a receber, esta empresa deve {brl(debt.owed)}{debt.late ? `, com ${brl(debt.late)} atrasado há mais de 7 dias` : ""}.</p>}
        {bills.error && <p className="text-amber-600">Não consegui ler Contas a receber: informe em "Já deve hoje".</p>}
        <p className="text-muted-foreground">Confira com o arquivo e corrija só o que foi lido errado.</p>
        <p><b>Score usado: {idea.scoreUsed ?? "-"}</b> (Serasa {idea.bureauScore ?? "não informado"}, sistema {score}), risco {idea.risk}.</p></div>
      {verdict ? <div className={`space-y-1 rounded-lg border p-3 ${TONE[verdict.tone]}`}><b className="text-base">{verdict.title}</b><p className="text-foreground">Pedido de {brl(result!.amount)}, entrada de {brl(result!.entryValue)} e {brl(result!.financedValue)} a prazo em {result!.installments}x de {brl(result!.installmentValue)}.</p>{verdict.reasons.length > 0 && <ul className="list-disc pl-4 text-foreground">{verdict.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}{verdict.tip && <p className="text-foreground"><b>O que dá para oferecer: </b>{verdict.tip}</p>}</div>
        : <p className="rounded-lg bg-muted/40 p-2">Informe o valor, a entrada e as parcelas, ou anexe o orçamento, para saber se o pedido passa.</p>}
      {docs.docAlerts.some((a) => !verdict?.reasons.includes(a.text)) && <div><b>Confira nos documentos</b><ul className="list-disc pl-4 text-amber-600">{docs.docAlerts.filter((a) => !verdict?.reasons.includes(a.text)).map((a) => <li key={a.code}>{a.text}</li>)}</ul></div>}
      {idea.warnings.map((w) => <p key={w} className="font-semibold text-amber-600">{w}</p>)}
      {idea.limit > 0 ? <>
        <div><p className="text-muted-foreground">Limite disponível a prazo{idea.total > idea.limit ? ` (de ${brl(idea.total)}, menos o que já deve)` : ""}</p><b className="text-2xl">{brl(idea.limit)}</b></div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Sugestão: pedido de até", brl(idea.order)], [`Entrada (${idea.entryPct}%)`, brl(idea.entry)], ["Parcelas", `${idea.installments}x de ${brl(idea.parcel)}`], ["Risco", idea.risk]].map(([k, v]) => <div key={k} className="rounded-lg border p-2"><p className="text-muted-foreground">{k}</p><b className="break-words">{v}</b></div>)}</div>
        <Button size="sm" className="w-full sm:w-auto" onClick={() => onUse(idea.order, idea.entryPct, idea.installments)}>Usar a sugestão na análise</Button></>
        : !verdict && <div className="rounded-lg border border-rose-500/40 bg-rose-500/5 p-3"><b className="text-sm text-rose-600">Não liberar a prazo agora</b><ul className="list-disc pl-4">{idea.blocks.map((b) => <li key={b}>{b}</li>)}</ul><p className="mt-1">Ofereça Pix ou boleto à vista com 10% de desconto, ou cartão em até 10x.</p></div>}
      {!verdict && fit && fit.kind !== "vista" && <p className="rounded-lg bg-muted/40 p-2"><b>Pedido de {brl(amount)}: </b>{fit.kind === "ok" ? `cabe com entrada de ${brl(fit.entry)} (${fit.entryPct}%).` : `só cabe com entrada de ${brl(fit.entry)} (${fit.entryPct}%).`}</p>}
      <p><b>De onde vem: </b>{idea.source === "historico" ? "histórico de compras" : "teto inicial"}{idea.buys ? ` (${idea.buys} dias de compra, ${brl(idea.bought)} em 2 anos)` : " (nenhuma compra encontrada com esse nome)"}. {idea.why.join("; ")}.</p>
      <PurchaseProof rows={mine} days={730} />
      {found.elsewhere.length > 0 && <p className="text-amber-600">Há compras com a mesma razão social em outro estado, que não somei: {found.elsewhere.map((e) => `${e.state} (${brl(e.value)})`).join(", ")}. Pode ser filial ou outra empresa.</p>}
      {idea.raise.length > 0 && <div><b>Para liberar mais</b><ul className="list-disc pl-4">{idea.raise.map((r) => <li key={r}>{r}</li>)}</ul></div>}
      <div className="flex flex-wrap items-end gap-2"><Button size="sm" variant="outline" disabled={!late.ready} onClick={() => void mark()}>{isLate ? "Tirar atraso" : "Já atrasou"}</Button>
        <label className="space-y-1"><span className="block text-muted-foreground">Teto da primeira compra a prazo</span><Input className="h-9 w-40" inputMode="decimal" placeholder={brl(firstLimit)} value={edit} onChange={(e) => setEdit(e.target.value)} /></label>{edit && <Button size="sm" variant="outline" onClick={() => void saveFirst()}>Salvar teto</Button>}</div>
      <p className="text-muted-foreground">As compras são encontradas pela razão social, no mesmo estado. O que ela deve vem de Contas a receber. Se faltar algum boleto lá, informe em "Já deve hoje". A decisão final continua na análise de crédito.</p>
    </Card>);
}
