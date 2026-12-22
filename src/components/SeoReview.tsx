import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { betterFields, saveSeo, toSave, type SaveResult, type SeoResult } from "@/lib/seo-client";
import { SEO_FIELDS, cleanHtml, compare, gainPct, mediaOf, type SeoField, type SeoText } from "../../supabase/functions/_shared/seo";

const LABEL: Record<SeoField, string> = { name: "Título do produto", meta_title: "Título no Google", meta_description: "Descrição no Google (meta)", short_description: "Descrição curta", description: "Descrição completa" };
const RICH = "break-words text-sm leading-relaxed [&_h2]:mb-1 [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-bold [&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:font-bold [&_img]:my-2 [&_img]:h-auto [&_img]:max-w-full [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_td]:border [&_td]:p-1 [&_th]:border [&_th]:p-1 [&_ul]:list-disc [&_ul]:pl-5";

/** O texto como o cliente vê no site: sem código e com as fotos, mas sem nada que possa executar. */
function siteHtml(html: string, base: string): string {
  const imgs = (html.match(/<img\b[^>]*>/gi) || []).map((t) => (t.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i) || []).slice(1).find(Boolean) || "").map((s) => (/\{\{media/i.test(s) || /\{\{media/i.test(html) && !s ? "" : s));
  const media = [...html.matchAll(/\{\{media url=(?:&quot;|"|')?([^"'}&\s]+)/gi)].map((m) => base + m[1]);
  const safe = [...new Set([...imgs, ...media])].filter((s) => /^https:\/\//i.test(s)).map((s) => `<img alt="" loading="lazy" src="${s.replace(/[<>"]/g, "")}">`).join("");
  return cleanHtml(html) + safe;
}
function RichEditor({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null), last = useRef<string | null>(null);
  useEffect(() => { if (ref.current && value !== last.current) { ref.current.innerHTML = cleanHtml(value); last.current = value; } }, [value]);
  return <div ref={ref} role="textbox" aria-multiline aria-label={label} contentEditable suppressContentEditableWarning className={`max-h-[28rem] min-h-20 overflow-y-auto rounded-md border bg-background p-3 focus:outline-none focus:ring-2 focus:ring-ring ${RICH}`}
    onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); }}
    onInput={() => { const v = cleanHtml(ref.current?.innerHTML || ""); last.current = v; onChange(v); }} />;
}
function Gain({ before, after }: { before: number; after: number }) {
  const g = gainPct(before, after), up = after > before;
  return <span className={`shrink-0 text-xs font-bold ${up ? "text-emerald-600" : after < before ? "text-rose-600" : "text-muted-foreground"}`}>{before === 0 && after > 0 ? "Novo" : `${g! > 0 ? "+" : ""}${g ?? 0}%`} <span className="font-normal text-muted-foreground">nota {before} → {after}</span></span>;
}

/** Antigo e novo lado a lado, com a melhora de cada campo. Nada vai para o site sem aprovação. */
export default function SeoReview({ result: r, view, title, onSaved }: { result: SeoResult; view: string; title?: string; onSaved?: (sku: string) => void }) {
  const start = useMemo<SeoText>(() => Object.fromEntries(SEO_FIELDS.map((f) => [f, r.generated[f] || cleanOriginal(f, r.original[f])])) as unknown as SeoText, [r]);
  const [texts, setTexts] = useState(start), [chosen, setChosen] = useState<Set<SeoField>>(() => new Set(betterFields(r))), [busy, setBusy] = useState(false), [done, setDone] = useState<SaveResult | null>(null);
  const [size, setSize] = useState(r.size);
  useEffect(() => { setTexts(start); setChosen(new Set(betterFields(r))); setDone(null); setSize(r.size); }, [r, start]);
  const c = useMemo(() => compare(r.original, texts, r.terms), [r, texts]);
  const avg = (k: "before" | "final") => Math.round(SEO_FIELDS.reduce((a, f) => a + (k === "final" && chosen.has(f) ? c[f].after : c[f].before), 0) / SEO_FIELDS.length);
  const sized = size.l !== r.size.l || size.w !== r.size.w || size.h !== r.size.h, weighed = size.weight !== r.size.weight, fields = SEO_FIELDS.filter((f) => chosen.has(f));
  const save = async (undo = false) => {
    setBusy(true);
    try {
      const res = undo && done ? await saveSeo(r.sku, view, Object.fromEntries([...done.saved, ...done.pending].map((f) => [f, done.before[f]])))
        : await saveSeo(r.sku, view, toSave(r, texts, fields), { ...(weighed ? { weight: size.weight } : {}), ...(sized ? { dimensions: `Comp: ${size.l}, Larg: ${size.w}, Alt: ${size.h}` } : {}) });
      if (undo) { setDone(null); toast[res.pending.length ? "warning" : "success"](res.pending.length ? "Parte do texto antigo não voltou. Confira no Magento." : "Texto antigo de volta no site."); }
      else { setDone(res); onSaved?.(r.sku); toast[res.pending.length ? "warning" : "success"](res.pending.length ? `O Magento não mudou: ${res.pending.map((f) => LABEL[f]).join(", ")}.` : "Gravado e conferido no Magento."); }
    } catch (e: any) { toast.error(`Não foi possível gravar: ${e?.message || "falha"}`); } finally { setBusy(false); }
  };
  const set = (f: SeoField, v: string) => { setTexts((t) => ({ ...t, [f]: v })); setChosen((s) => new Set(s).add(f)); };
  return (
    <Card className="min-w-0 space-y-4 p-3 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="break-words font-bold">{title || r.original.name}</h3><p className="text-xs text-muted-foreground">{r.sku}{r.enabled ? "" : " · desativado no site"}</p>{r.diagnosis && <p className="mt-1 max-w-2xl text-xs">{r.diagnosis}</p>}</div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto"><span className="mr-2"><Gain before={avg("before")} after={avg("final")} /></span>
          {done ? <><span className="text-xs font-bold text-emerald-600">{done.pending.length ? "Gravado em parte" : "Gravado no site"}</span><Button size="sm" variant="outline" disabled={busy} onClick={() => void save(true)}><Undo2 className="mr-1 h-3.5 w-3.5" />Desfazer</Button></>
            : <Button size="sm" disabled={busy || (!fields.length && !sized && !weighed) || (chosen.has("name") && !texts.name.trim())} onClick={() => void save()}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}Aprovar e gravar ({fields.length})</Button>}</div>
      </div>
      <div className="space-y-1 text-xs">
        <p>{r.sources.length ? <><b>Termos usados</b> ({r.sources.join(", ")}): {r.terms.join(", ") || "nenhum descreve exatamente este produto"}.</> : <span className="text-amber-600">Não consegui pesquisar as palavras-chave agora. O texto usou só o nome do produto.</span>}</p>
        {r.related.length > 0 && <p className="text-muted-foreground">Outras pesquisas parecidas, para sua ideia: {r.related.join(", ")}.</p>}
        {r.lost.length > 0 && <p className="text-amber-600">Confira: estes números do texto antigo não estão no novo: {r.lost.join(", ")}.</p>}
      </div>
      {SEO_FIELDS.map((f) => { const rich = f === "description" || f === "short_description", on = chosen.has(f), media = rich ? mediaOf(r.original[f]) : [], tips = on ? c[f].still : c[f].missing;
        return <section key={f} className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" className="h-4 w-4 accent-primary" checked={on} disabled={!!done} onChange={() => setChosen((s) => { const n = new Set(s); if (!n.delete(f)) n.add(f); return n; })} />{LABEL[f]}</label><Gain before={c[f].before} after={c[f].after} /></div>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="min-w-0"><p className="mb-1 text-xs text-muted-foreground">Como está hoje</p>{!r.original[f].trim() ? <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Vazio</p> : rich ? <div className={`max-h-[28rem] overflow-y-auto rounded-md bg-muted/40 p-3 ${RICH}`} dangerouslySetInnerHTML={{ __html: siteHtml(r.original[f], r.mediaBase) }} /> : <p className="break-words rounded-md bg-muted/40 p-3 text-sm">{r.original[f]}</p>}</div>
            <div className={`min-w-0 ${on ? "" : "opacity-60"}`}><p className="mb-1 text-xs text-muted-foreground">Novo{done ? "" : " (clique para ajustar)"}{!r.generated[f] ? ": a IA não trouxe um texto confiável, este é o atual" : ""}</p>
              {done && rich ? <div className={`rounded-md border p-3 ${RICH}`} dangerouslySetInnerHTML={{ __html: cleanHtml(texts[f]) }} /> : rich ? <RichEditor label={LABEL[f]} value={texts[f]} onChange={(v) => set(f, v)} /> : f === "meta_description" ? <Textarea aria-label={LABEL[f]} rows={3} disabled={!!done} value={texts[f]} onChange={(e) => set(f, e.target.value)} /> : <Input aria-label={LABEL[f]} disabled={!!done} value={texts[f]} onChange={(e) => set(f, e.target.value)} />}
              {media.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{media.length} {media.length === 1 ? "foto, vídeo ou arquivo do texto antigo continua" : "fotos, vídeos ou arquivos do texto antigo continuam"} no fim.</p>}</div></div>
          {!on && !done && r.generated[f] && <p className="text-xs text-muted-foreground">{c[f].better ? "Desmarcado: fica como está hoje." : "O texto atual já está melhor ou igual: fica como está."}</p>}
          {tips.length > 0 && <p className="text-xs text-muted-foreground">Para subir a nota: {tips.join("; ")}.</p>}
        </section>; })}
      <section className="space-y-2 border-t pt-3"><p className="text-sm font-bold">Medidas e peso no Magento</p><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{([["l", "Comprimento"], ["w", "Largura"], ["h", "Altura"], ["weight", "Peso (kg)"]] as const).map(([k, l]) => <label key={k} className="text-xs text-muted-foreground">{l}<Input inputMode="decimal" className="h-9" disabled={!!done} value={size[k]} onChange={(e) => setSize({ ...size, [k]: e.target.value })} /></label>)}</div></section>
    </Card>);
}
function cleanOriginal(f: SeoField, v: string) { return f === "description" || f === "short_description" ? cleanHtml(v) : v; }
