import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronRight, HelpCircle, MapPin, Search } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { HELP_GROUPS, HELP_TOPICS, searchHelp, topicsForPage, type HelpTopic } from "@/data/help";
import { cn } from "@/lib/utils";

interface HelpCenterProps { open: boolean; onOpenChange: (open: boolean) => void }
type Zoom = { src: string; caption: string } | null;

/** Abas internas abertas na página, para telas em que elas não mudam o endereço. */
const openTabs = () => Array.from(document.querySelectorAll('main [role="tab"][data-state="active"], main button[aria-current="page"]')).map((e) => (e.textContent || "").trim());

export default function HelpCenter({ open, onOpenChange }: HelpCenterProps) {
  const { pathname, search } = useLocation(), navigate = useNavigate();
  const [query, setQuery] = useState(""), [picked, setPicked] = useState<HelpTopic | null>(null), [zoom, setZoom] = useState<Zoom>(null), [tabs, setTabs] = useState<string[]>(openTabs);
  const body = useRef<HTMLDivElement>(null);

  // Ao abrir, ou ao trocar de página, volta para a ajuda da tela atual.
  useLayoutEffect(() => { if (open) { setTabs(openTabs()); setPicked(null); setQuery(""); } }, [open, pathname, search]);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [picked, query, open]);

  const here = useMemo(() => topicsForPage(pathname, search, tabs), [pathname, search, tabs]);
  const found = useMemo(() => searchHelp(query), [query]);
  const term = query.trim(), current = picked || (term ? null : here[0]) || null;
  const related = here.filter((t) => t !== current).slice(0, 8);
  const groups = useMemo(() => { const g = here[0]?.group; return g ? [g, ...HELP_GROUPS.filter((x) => x !== g)] : HELP_GROUPS; }, [here]);
  const pick = (t: HelpTopic) => { setPicked(t); setQuery(""); };
  const go = (url: string) => { onOpenChange(false); navigate(url); };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[640px]" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => { if (zoom) e.preventDefault(); }} onEscapeKeyDown={(e) => { if (zoom) e.preventDefault(); }}>
          <SheetHeader className="space-y-1 border-b border-border p-4 text-left">
            <SheetTitle className="flex items-center gap-2 text-lg"><HelpCircle className="h-5 w-5 text-primary" />Central de Ajuda</SheetTitle>
            <SheetDescription className="text-sm">Tutoriais de {HELP_TOPICS.length} assuntos. A página aberta vem primeiro.</SheetDescription>
            <div className="relative pt-2">
              <Search className="absolute left-3 top-1/2 h-4 w-4 text-muted-foreground" />
              <Input type="search" aria-label="Procurar na ajuda" placeholder="O que você quer fazer?" value={query} onChange={(e) => { setQuery(e.target.value); setPicked(null); }} className="h-10 pl-9 text-sm" />
            </div>
          </SheetHeader>

          <div ref={body} className="flex-1 space-y-6 overflow-y-auto p-4">
            {picked && <Button size="sm" variant="ghost" className="-ml-2 gap-1" onClick={() => setPicked(null)}><ArrowLeft className="h-4 w-4" />Voltar para esta página</Button>}

            {term ? (
              <section aria-label="Resultados">
                <p className="mb-2 text-sm text-muted-foreground">{found.length ? `${found.length} ${found.length === 1 ? "resultado" : "resultados"}` : `Nada encontrado para "${term}". Tente uma palavra só, como "meta" ou "frete".`}</p>
                <TopicList topics={found} onPick={pick} showMenu />
              </section>
            ) : (
              <>
                {current && <section aria-label={picked ? "Tutorial" : "Nesta página"}>
                  {!picked && <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-primary"><MapPin className="h-4 w-4" />Nesta página</p>}
                  <Tutorial key={current.id} topic={current} onZoom={setZoom} onGo={picked && current.url && current !== here[0] ? go : undefined} />
                </section>}
                {!picked && related.length > 0 && <section aria-label="Também nesta página"><h3 className="mb-2 text-sm font-semibold">Também nesta página</h3><TopicList topics={related} onPick={pick} /></section>}
                <section aria-label="Todos os assuntos">
                  <h3 className="mb-2 text-sm font-semibold">{here.length ? "Outras páginas" : "Todos os assuntos"}</h3>
                  <div className="divide-y rounded-lg border">
                    {groups.map((g) => { const list = HELP_TOPICS.filter((t) => t.group === g); return (
                      <details key={g} className="group">
                        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-sm font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden"><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" /><span className="min-w-0 flex-1">{g}</span><span className="text-xs text-muted-foreground">{list.length}</span></summary>
                        <div className="px-2 pb-2"><TopicList topics={list} onPick={pick} /></div>
                      </details>
                    ); })}
                  </div>
                </section>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <Dialog open={!!zoom} onOpenChange={(v) => { if (!v) setZoom(null); }}>
        <DialogContent className="max-h-[95vh] w-[96vw] max-w-[1200px] overflow-auto p-3">
          <DialogTitle className="pr-8 text-sm">{zoom?.caption}</DialogTitle>
          <DialogDescription className="sr-only">Imagem ampliada</DialogDescription>
          {zoom && <img src={zoom.src} alt={zoom.caption} className="h-auto w-full min-w-[640px] rounded border" />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function TopicList({ topics, onPick, showMenu }: { topics: HelpTopic[]; onPick: (t: HelpTopic) => void; showMenu?: boolean }) {
  return (
    <ul className="space-y-1">
      {topics.map((t) => (
        <li key={t.id}>
          <button type="button" onClick={() => onPick(t)} className="w-full rounded-md px-3 py-2 text-left hover:bg-muted/60">
            <span className="block text-sm font-medium">{t.title}</span>
            {t.ask && <span className="block text-xs text-muted-foreground">{t.ask}</span>}
            {showMenu && <span className="block text-xs text-muted-foreground">{t.menu}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Tutorial({ topic: t, onZoom, onGo }: { topic: HelpTopic; onZoom: (z: Zoom) => void; onGo?: (url: string) => void }) {
  const images = t.img ?? [[t.id, `Tela ${t.title}`] as [string, string]];
  return (
    <article className="space-y-5 text-sm leading-relaxed">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-semibold leading-tight">{t.title}</h2>{t.admin && <Badge variant="secondary">Administrador</Badge>}</div>
        {t.ask && <p className="text-muted-foreground">{t.ask}</p>}
        <p className="text-xs text-muted-foreground">{t.menu}</p>
        {onGo && t.url && <Button size="sm" className="mt-2" onClick={() => onGo(t.url!)}>Abrir esta página</Button>}
      </header>
      <p>{t.what}</p>
      {t.when && <Part title="Quando usar"><p>{t.when}</p></Part>}
      {images.map(([file, caption]) => <Picture key={file} src={`/help/telas/${file}.webp`} caption={caption} onZoom={onZoom} />)}
      <Part title="Passo a passo"><ol className="space-y-2">{t.steps.map((s, i) => <li key={i} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold">{i + 1}</span><span className="pt-0.5">{s}</span></li>)}</ol></Part>
      {t.gif?.map(([file, caption]) => <Picture key={file} src={`/help/gif/${file}.gif`} caption={caption} onZoom={onZoom} moving />)}
      {!!t.read?.length && <Part title="O que significa cada item"><dl className="divide-y rounded-lg border">{t.read.map(([k, v]) => <div key={k} className="px-3 py-2 sm:grid sm:grid-cols-[10rem_1fr] sm:gap-3"><dt className="font-medium">{k}</dt><dd className="text-muted-foreground">{v}</dd></div>)}</dl></Part>}
      {!!t.problems?.length && <Part title="Se algo der errado"><ul className="space-y-3">{t.problems.map(([p, s]) => <li key={p}><p className="font-medium">{p}</p><p className="text-muted-foreground">{s}</p></li>)}</ul></Part>}
      {!!t.tips?.length && <Part title="Bom saber"><ul className="list-disc space-y-1 pl-5">{t.tips.map((x) => <li key={x}>{x}</li>)}</ul></Part>}
    </article>
  );
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="space-y-2"><h3 className="font-semibold">{title}</h3>{children}</section>;

function Picture({ src, caption, onZoom, moving }: { src: string; caption: string; onZoom: (z: Zoom) => void; moving?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <figure className="overflow-hidden rounded-lg border">
      <button type="button" className="block w-full cursor-zoom-in" aria-label={`Ampliar: ${caption}`} onClick={() => onZoom({ src, caption })}>
        <img src={src} alt={caption} loading="lazy" className={cn("h-auto w-full bg-muted", moving ? "aspect-[1280/800]" : "aspect-[5/4] object-cover object-top")} onError={() => setFailed(true)} />
      </button>
      <figcaption className="border-t px-3 py-2 text-xs text-muted-foreground">{moving ? "Vídeo curto: " : ""}{caption}. Dados de exemplo. Toque para ampliar.</figcaption>
    </figure>
  );
}
