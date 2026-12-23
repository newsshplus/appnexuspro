import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { downloadCsv } from "@/lib/csv";
import { edgeErrorMessage } from "@/lib/edgeError";
import { fetchAll } from "@/pages/intelligence/shared";
import { digits, eanAdvice, fixFor, groupProducts, ncmAdvice, ncmFormat, skuKey, taxOf, validEan, validNcm, type CodeProduct, type CodeRow, type Fix, type Kind, type NcmInfo, type Used } from "../../supabase/functions/_shared/china-codes";

const db = supabase as any, SHEET = "https://docs.google.com/spreadsheets/d/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4";
const when = (r: CodeRow) => `${r.sheet}${r.quote ? `, pedido ${r.quote}` : ""}${r.day ? `, ${new Date(r.day * 864e5).toISOString().slice(0, 10).split("-").reverse().join("/")}` : ", sem data"}`;
const times = (n: number) => (n === 1 ? "1 linha" : `${n} linhas`);
type View = "ncm-varios" | "ean-varios" | "ean-falta" | "ncm-falta" | "ean-nenhum" | "ncm-nenhum" | "ean-ruim" | "ean-repetido" | "todos";
interface Item { p: CodeProduct; site: string; twins: string[] }

/** NCM na tabela oficial, com imposto de importação e IPI. Aceita com ou sem pontos, como cada tabela gravou. */
async function loadNcm(list: string[]): Promise<Map<string, NcmInfo>> {
  const out = new Map<string, NcmInfo>(); if (!list.length) return out;
  const read = async (table: string, column: string, fields: string) => { const all: any[] = []; for (let i = 0; i < list.length; i += 60) { const { data, error } = await db.from(table).select(fields).in(column, list.slice(i, i + 60).flatMap((n) => [n, ncmFormat(n)])); if (error) return null; all.push(...(data || [])); } return all; };
  const [dir, tipi, tec] = await Promise.all([read("ncm_directory", "codigo", "codigo,descricao"), read("tipi_ncm", "ncm", "ncm,ex,descricao,aliquota"), read("tec_ii", "ncm", "ncm,descricao,ii_percent")]);
  // Tabela vazia ou inacessível não prova que o NCM não existe.
  const known = !!(dir?.length || tipi?.length);
  for (const n of list) { const d = dir?.find((x) => digits(x.codigo) === n), t = tipi?.find((x) => digits(x.ncm) === n && !String(x.ex || "").trim()), c = tec?.find((x) => digits(x.ncm) === n); out.set(n, { exists: d || t || c ? true : known ? false : null, text: d?.descricao || t?.descricao || c?.descricao || "", ii: String(c?.ii_percent ?? ""), ipi: String(t?.aliquota ?? "") }); }
  return out;
}

function Editor({ item, kind, info, admin, email, onSaved }: { item: Item; kind: Kind; info: Map<string, NcmInfo>; admin: boolean; email: string; onSaved: () => void }) {
  const { p, site } = item, isNcm = kind === "ncm", used: Used[] = isNcm ? p.ncms : p.eans, tip = isNcm ? ncmAdvice(p, info) : eanAdvice(p, site);
  const [pick, setPick] = useState(tip?.value || ""), [other, setOther] = useState(""), [open, setOpen] = useState(false), [off, setOff] = useState<string[]>([]), [busy, setBusy] = useState(false), [ai, setAi] = useState<any[] | null>(null), [asking, setAsking] = useState(false);
  const typed = digits(other), value = other ? typed : pick, good = isNcm ? validNcm(value) : validEan(value), show = (v: string) => (isNcm ? ncmFormat(v) : v), id = (r: CodeRow) => `${r.sheet}|${r.row}`;
  const all = good ? p.rows.map((r) => ({ r, f: fixFor(r, kind, value) })) : [], change = all.filter((x): x is { r: CodeRow; f: Fix } => typeof x.f !== "string"), stay = all.filter((x) => typeof x.f === "string" && x.f !== "já está certo"), chosen = change.filter((x) => !off.includes(id(x.r)));
  const last = isNcm ? p.lastNcm : used[0]?.last, options = !isNcm && site && !used.some((u) => u.value === site) && validEan(site) ? [site] : [];
  const save = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("china-sheet-fix", { body: { action: "apply", kind, value, targets: chosen.map(({ r }) => ({ sheet: r.sheet, row: r.row, sku: r.sku, code: r.code, now: isNcm ? r.ncms : r.eans })) } });
      if (error || data?.error) { toast.error(error ? await edgeErrorMessage(error) : data.error); return; }
      const n = data.saved?.length || 0, s = data.skipped || []; if (n) toast.success(`${n === 1 ? "1 célula gravada" : `${n} células gravadas`} na planilha.`);
      if (s.length) toast.warning(`${s.length} não ${s.length === 1 ? "foi gravada" : "foram gravadas"}: ${s[0].sheet}, linha ${s[0].row}: ${s[0].why}.`); if (n) { setOpen(false); onSaved(); }
    } catch (e: any) { toast.error(`Não foi possível gravar: ${e?.message || "falha na conexão"}`); } finally { setBusy(false); }
  };
  const ask = async () => {
    setAsking(true);
    try {
      const { data, error } = await supabase.functions.invoke("classify-ncm", { body: { mode: "audit", description: `${p.name}. Códigos: ${[p.sku, ...p.codes].filter(Boolean).slice(0, 4).join(", ")}. NCMs já usados na importação, do mais recente para o mais antigo: ${p.ncms.map((n) => `${ncmFormat(n.value)} (${info.get(n.value)?.text || "sem descrição"})`).join("; ") || "nenhum"}. Produto importado da China para revenda. Diga qual NCM descreve melhor o produto; imposto menor só vale se a descrição servir.` } });
      if (error || data?.error) toast.error(error ? await edgeErrorMessage(error) : data.error); else setAi((data?.cenarios || []).filter((c: any) => validNcm(digits(c.ncm))).slice(0, 3));
    } catch (e: any) { toast.error(`A análise falhou: ${e?.message || "sem conexão"}`); } finally { setAsking(false); }
  };
  const line = (v: string, body: string, extra?: string) => { const i = isNcm ? info.get(v) : undefined, tax = taxOf(i), n = i?.exists === false; return <label key={v} className={`flex cursor-pointer items-start gap-2 rounded-md border p-2 ${!other && pick === v ? "border-primary" : ""}`}><input type="radio" className="mt-0.5" name={`${p.key}-${kind}`} checked={!other && pick === v} onChange={() => { setPick(v); setOther(""); setOff([]); }} /><span className="min-w-0 break-words"><b className="font-mono text-sm">{show(v)}</b>{last && used.find((u) => u.value === v)?.last === last && <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 font-semibold">último utilizado</span>}{tip?.value === v && <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-600">sugestão</span>}<span className="block text-muted-foreground">{body}</span>
    {isNcm && (n ? <span className="block font-semibold text-rose-600">Não existe na tabela de NCM do sistema.</span> : i?.text ? <span className="block">{i.text}</span> : null)}{isNcm && !n && (i?.ii || i?.ipi) ? <span className="block text-muted-foreground">Imposto de importação {i?.ii || "?"}%, IPI {i?.ipi || "?"}%{tax !== null && `, os dois juntos ${tax.toFixed(1)}%`}</span> : null}{extra && <span className="block">{extra}</span>}</span></label>; };
  return (
    <div className="space-y-2"><p className="font-bold">{isNcm ? "NCM" : "EAN"}{used.length > 1 && <span className="text-rose-600"> · {used.length} diferentes no mesmo produto</span>}{used.length > 0 && (isNcm ? p.noNcm : p.noEan).length > 0 && <span className="text-amber-600"> · falta em {times((isNcm ? p.noNcm : p.noEan).length)}</span>}</p>
      {!isNcm && p.badEan.length > 0 && <p className="text-rose-600">EAN digitado errado: {p.badEan.slice(0, 3).map((r) => `${r.eans[0]} (${r.sheet}, linha ${r.row})`).join(", ")}.</p>}
      {!used.length && !options.length && <p className="text-muted-foreground">Nenhum {isNcm ? "NCM" : "EAN"} em nenhuma aba{isNcm ? "" : ", nem no site"}.{isNcm && p.hs.length > 0 && ` O fornecedor informou o código HS ${p.hs.join(", ")}: os 6 primeiros números ajudam, mas ele não é o NCM do Brasil.`}</p>}
      {options.map((v) => line(v, "Cadastrado no site, ainda não está na planilha"))}
      {used.map((u) => { const note = isNcm && u.last.ncmCell.replace(/[\d.\s]/g, "").length > 3 ? `Anotado na planilha: "${u.last.ncmCell.slice(0, 160)}"` : ""; return line(u.value, `${times(u.rows.length)}. Última vez: ${when(u.last)}${u.value === site && !isNcm ? ". É o EAN do site" : ""}`, note); })}
      {tip && <p><b>Sugestão: {show(tip.value)}</b>, porque {tip.why}.{tip.note && <span className="block text-amber-600">{tip.note}</span>}</p>}
      {isNcm && <div className="space-y-1"><Button size="sm" variant="outline" disabled={asking || !p.name} onClick={() => void ask()}>{asking ? "Analisando..." : "Analisar com IA"}</Button>
        {ai && (ai.length ? ai.map((c, i) => <div key={i} className="rounded-md bg-muted/40 p-2"><b className="font-mono">{ncmFormat(digits(c.ncm))}</b> <span className="text-muted-foreground">risco {String(c.risco || "?").toLowerCase()}, certeza {c.confianca ?? "?"}%</span><p className="break-words">{String(c.embasamento_nesh || c.justificativa || "").slice(0, 400)}</p><Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setOther(ncmFormat(digits(c.ncm)))}>Usar este</Button></div>) : <p className="text-amber-600">A IA não devolveu um NCM válido.</p>)}
        {ai && <p className="text-muted-foreground">Opinião da IA, que pode errar. Quem confirma é o despachante.</p>}</div>}
      <label className="block">{used.length || options.length ? "Ou informe outro" : "Informar"}<Input className="h-9 max-w-[220px] font-mono" inputMode="numeric" placeholder={isNcm ? "0000.00.00" : "13 números"} value={other} onChange={(e) => { setOther(e.target.value); setOff([]); }} /></label>
      {other && !good && <p className="text-rose-600">{isNcm ? "O NCM tem 8 números." : typed.length < 12 ? "O EAN tem 13 números." : "O último número não confere. Veja se digitou certo."}</p>}
      {good && (change.length === 0 ? <p className={stay.length ? "text-amber-600" : "text-emerald-600"}>{stay.length ? "Nada que eu possa trocar com segurança." : "Todas as linhas já estão com este valor."}</p> : <Button size="sm" variant={open ? "outline" : "default"} onClick={() => setOpen(!open)}>{open ? "Fechar" : `Ver o que muda (${change.length})`}</Button>)}
      {open && good && change.length > 0 && <div className="space-y-2 rounded-md border p-2"><div className="max-h-64 divide-y overflow-y-auto">{change.map(({ r, f }) => <label key={id(r)} className="flex items-start gap-2 py-1.5"><input type="checkbox" className="mt-0.5" checked={!off.includes(id(r))} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((x) => x !== id(r)) : [...o, id(r)]))} /><span className="min-w-0 break-words"><b>{f.sheet}, célula {f.cell}</b><span className="block text-muted-foreground">{f.before || "vazio"} → <span className="font-semibold text-foreground">{f.after}</span></span></span></label>)}</div>
        <div className="flex flex-wrap gap-2">{admin && email && <Button size="sm" disabled={busy || !chosen.length} onClick={() => void save()}>{busy ? "Gravando..." : `Gravar na planilha (${chosen.length})`}</Button>}<Button size="sm" variant="outline" disabled={!chosen.length} onClick={() => downloadCsv(`correcao-${kind}-${p.sku || "produto"}.csv`, ["Aba", "Célula", "Antes", "Depois"], chosen.map(({ f }) => [f.sheet, f.cell, f.before, f.after]))}>Baixar lista</Button></div></div>}
      {good && stay.length > 0 && <p className="text-amber-600">Não mexo em {times(stay.length)}: {[...new Set(stay.map((x) => x.f as string))].join("; ")}. ({stay.slice(0, 3).map((x) => `${x.r.sheet}, linha ${x.r.row}`).join("; ")}{stay.length > 3 && "..."})</p>}
    </div>);
}

/** EAN e NCM de cada produto em todas as abas do Compras China: o que falta, o que diverge e a correção escolhida por uma pessoa. */
export default function ChinaCodes({ rows, onSaved }: { rows: CodeRow[]; onSaved: () => unknown }) {
  const { isAdmin } = useAuth(), [view, setView] = useState<View>("ncm-varios"), [find, setFind] = useState(""), [open, setOpen] = useState(""), [show, setShow] = useState(30);
  const products = useMemo(() => groupProducts(rows), [rows]), ncms = useMemo(() => [...new Set(products.flatMap((p) => p.ncms.map((n) => n.value)))].sort(), [products]);
  const feed = useQuery({ queryKey: ["feed-gtin"], staleTime: 30 * 60_000, retry: false, queryFn: async () => new Map((await fetchAll<any>((a, b) => db.from("google_feed_products").select("id,product_id,gtin").not("gtin", "is", null).order("id").range(a, b))).map((r) => [skuKey(r.product_id), digits(r.gtin)])) });
  const table = useQuery({ queryKey: ["china-ncm", ncms.join()], enabled: ncms.length > 0, staleTime: 60 * 60_000, retry: false, queryFn: () => loadNcm(ncms) });
  const account = useQuery({ queryKey: ["china-sheet-account"], enabled: isAdmin, staleTime: 60 * 60_000, retry: false, queryFn: async () => { const { data, error } = await supabase.functions.invoke("china-sheet-fix", { body: { action: "status" } }); if (error) throw error; return data as { configured: boolean; email: string }; } });
  const items = useMemo((): Item[] => { const by = new Map<string, Set<string>>(); for (const p of products) for (const e of p.eans) by.set(e.value, (by.get(e.value) || new Set()).add(p.sku || p.codes[0] || "sem código")); return products.map((p) => ({ p, site: (p.sku && feed.data?.get(skuKey(p.sku))) || "", twins: [...new Set(p.eans.flatMap((e) => [...(by.get(e.value) || [])]))].filter((s) => s !== (p.sku || p.codes[0] || "sem código")) })); }, [products, feed.data]);
  const VIEWS: [View, string, (i: Item) => boolean][] = [
    ["ncm-varios", "NCM diferente", (i) => i.p.ncms.length > 1], ["ean-varios", "EAN diferente", (i) => i.p.eans.length > 1 || (validEan(i.site) && i.p.eans.some((e) => e.value !== i.site))],
    ["ean-falta", "EAN falta em parte", (i) => (i.p.eans.length > 0 || validEan(i.site)) && i.p.noEan.length > 0], ["ncm-falta", "NCM falta em parte", (i) => i.p.ncms.length > 0 && i.p.noNcm.length > 0],
    ["ean-ruim", "EAN errado", (i) => i.p.badEan.length > 0], ["ean-repetido", "Mesmo EAN em 2 SKUs", (i) => i.twins.length > 0],
    ["ean-nenhum", "Sem EAN", (i) => !i.p.eans.length && !validEan(i.site)], ["ncm-nenhum", "Sem NCM", (i) => !i.p.ncms.length], ["todos", "Todos", () => true]];
  const low = find.trim().toLowerCase(), test = VIEWS.find((v) => v[0] === view)![2], list = items.filter((i) => (low ? `${i.p.sku} ${i.p.codes.join(" ")} ${i.p.name} ${i.p.eans.map((e) => e.value).join(" ")} ${i.p.ncms.map((n) => `${n.value} ${ncmFormat(n.value)}`).join(" ")}`.toLowerCase().includes(low) : test(i)));
  const email = account.data?.configured ? account.data.email : "", info = table.data || new Map<string, NcmInfo>();
  if (!rows.length) return <Card className="p-4 text-sm text-muted-foreground">Atualize os dados para ler os códigos da planilha.</Card>;
  return (
    <Card className="space-y-3 p-3 text-xs sm:p-4"><div><h3 className="text-base font-bold">EAN e NCM por produto</h3><p className="text-muted-foreground">{rows.length.toLocaleString("pt-BR")} linhas de {new Set(rows.map((r) => r.sheet)).size} abas, juntadas pelo SKU ou pelo código do fabricante, seja qual for a coluna. Nada muda na planilha sem você escolher e confirmar.</p></div>
      {isAdmin && account.data && <p className="rounded-md bg-muted/40 p-2">{email ? <>Para gravar daqui, compartilhe a <a className="font-semibold underline" href={SHEET} target="_blank" rel="noreferrer">planilha</a> com <b className="break-all">{email}</b> como Editor e ative a Google Sheets API no Google Cloud. Só na primeira vez.</> : "Para gravar daqui, conecte a conta de serviço do Google na tela do GA4. Enquanto isso, use Baixar lista."}</p>}
      {isAdmin && account.error && <p className="text-amber-600">Não consegui conferir a gravação agora. Baixar lista continua funcionando.</p>}
      {(feed.error || table.error || (table.data && ncms.length > 0 && [...table.data.values()].every((i) => i.exists === null))) && <p className="text-amber-600">{feed.error ? "Não consegui ler os EANs do site. " : ""}{table.error || table.data ? "Não consegui conferir a tabela de NCM do sistema, então a validade e os impostos podem não aparecer." : ""}</p>}
      <div className="flex flex-wrap gap-1.5">{VIEWS.map(([k, l, t]) => <Button key={k} size="sm" className="h-8 px-2.5 text-xs" variant={!low && view === k ? "default" : "outline"} onClick={() => { setView(k); setFind(""); setOpen(""); setShow(30); }}>{l} ({items.filter(t).length})</Button>)}</div>
      <Input aria-label="Buscar SKU, código, EAN, NCM ou nome" className="h-9 max-w-sm" placeholder="Buscar SKU, código, EAN, NCM ou nome" value={find} onChange={(e) => { setFind(e.target.value); setShow(30); }} />
      {!list.length ? <p className="py-4 text-center text-muted-foreground">{low ? "Nada encontrado com essa busca." : "Nenhum produto nesta situação."}</p> : list.slice(0, show).map((i) => { const { p } = i, on = open === p.key; return (
        <div key={p.key} className="rounded-lg border p-3"><button type="button" aria-expanded={on} className="flex w-full items-start justify-between gap-2 text-left" onClick={() => setOpen(on ? "" : p.key)}><span className="min-w-0 break-words"><b className="text-sm">{p.name.split("\n")[0].slice(0, 110) || "Sem nome"}</b><span className="block text-muted-foreground">{p.sku ? `SKU ${p.sku}` : "Sem SKU"}{p.codes.length > 0 && ` · código ${p.codes.slice(0, 3).join(", ")}`} · {times(p.rows.length)} em {[...new Set(p.rows.map((r) => r.sheet))].slice(0, 3).join(", ")}</span>
          <span className="block">EAN: {p.eans.length ? p.eans.map((e) => e.value).join(", ") : validEan(i.site) ? `${i.site} (só no site)` : "nenhum"} · NCM: {p.ncms.length ? p.ncms.map((n) => ncmFormat(n.value)).join(", ") : "nenhum"}</span></span><span className="shrink-0 font-semibold text-primary">{on ? "Fechar" : "Conferir"}</span></button>
          {on && <div className="mt-3 grid gap-4 border-t pt-3 lg:grid-cols-2">{i.twins.length > 0 && <p className="text-amber-600 lg:col-span-2">O mesmo EAN também está em: {i.twins.slice(0, 5).join(", ")}. Veja se é o mesmo produto com dois SKUs ou EAN copiado por engano.</p>}<Editor key={`e${i.site}`} item={i} kind="ean" info={info} admin={isAdmin} email={email} onSaved={() => void onSaved()} /><Editor key={`n${!!table.data}`} item={i} kind="ncm" info={info} admin={isAdmin} email={email} onSaved={() => void onSaved()} /></div>}</div>); })}
      {list.length > show && <Button variant="outline" size="sm" className="w-full" onClick={() => setShow((n) => n + 30)}>Mostrar mais ({list.length - show})</Button>}
    </Card>);
}
