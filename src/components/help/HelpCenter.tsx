import { useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { Search, HelpCircle, Sparkles } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { HELP_CATEGORIES, HELP_TOPICS, type HelpMedia, type HelpTopic } from "@/data/help-content";
import { cn } from "@/lib/utils";

interface HelpCenterProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const matchesRoute = (topic: HelpTopic, pathname: string, search: string) => {
  if (!topic.routes?.length) return false;
  const full = pathname + search;
  return topic.routes.some(r => {
    if (r.includes("?")) return full.startsWith(r) || full === r;
    return pathname === r || pathname.startsWith(r + "/");
  });
};

export function HelpCenter({ open, onOpenChange }: HelpCenterProps) {
  const [query, setQuery] = useState("");
  const location = useLocation();

  const contextual = useMemo(
    () => HELP_TOPICS.filter(t => matchesRoute(t, location.pathname, location.search)),
    [location.pathname, location.search]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter(t =>
      [t.title, t.summary, t.purpose, t.howTo, t.supportTip, t.category, ...(t.steps ?? []), ...(t.troubleshooting ?? []).map(x => x.problem + " " + x.solution)].join(" ").toLowerCase().includes(q)
    );
  }, [query]);

  const grouped = useMemo(() => {
    const map = new Map<string, HelpTopic[]>();
    for (const cat of HELP_CATEGORIES) map.set(cat, []);
    for (const t of filtered) map.get(t.category)?.push(t);
    return map;
  }, [filtered]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-[560px] p-0 flex flex-col gap-0">
        <SheetHeader className="p-5 border-b border-border">
          <SheetTitle className="flex items-center gap-2 text-base">
            <HelpCircle className="w-4 h-4 text-primary" />
            Central de Ajuda
          </SheetTitle>
          <SheetDescription className="text-xs">
            Manual do sistema — o que cada área faz, como usar e dicas para atender o cliente.
          </SheetDescription>
          <div className="relative mt-2">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              placeholder="Buscar tópico, feature, dúvida..."
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="pl-8 h-9 text-[13px]"
            />
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!query && <SystemSummary onPick={setQuery} />}

          {contextual.length > 0 && !query && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary uppercase tracking-wide mb-2">
                <Sparkles className="w-3 h-3" />
                Nesta tela
              </div>
              <div className="space-y-2">
                {contextual.map(t => (
                  <TopicCard key={t.id} topic={t} defaultOpen />
                ))}
              </div>
            </div>
          )}

          <Accordion
            type="multiple"
            defaultValue={query ? HELP_CATEGORIES : []}
            className="space-y-1"
          >
            {HELP_CATEGORIES.map(cat => {
              const items = grouped.get(cat) || [];
              if (!items.length) return null;
              return (
                <AccordionItem key={cat} value={cat} className="border border-border rounded-lg px-3">
                  <AccordionTrigger className="text-[13px] font-semibold hover:no-underline py-3">
                    <span className="flex items-center gap-2">
                      {cat}
                      <Badge variant="secondary" className="text-[10px] h-4 px-1.5">
                        {items.length}
                      </Badge>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-2 pb-3">
                    {items.map(t => <TopicCard key={t.id} topic={t} />)}
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>

          {filtered.length === 0 && (
            <div className="text-center text-sm text-muted-foreground py-12">
              Nenhum tópico encontrado para "{query}".
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function TopicCard({ topic, defaultOpen = false }: { topic: HelpTopic; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-md border border-border/70 bg-card overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] font-medium text-foreground hover:bg-muted/40 transition-colors"
      >
        <span className="flex flex-col">
          <span>{topic.title}</span>
          {!open && topic.summary && <span className="text-[11px] font-normal text-muted-foreground">{topic.summary}</span>}
        </span>
        <span className={cn("text-[10px] text-muted-foreground transition-transform", open && "rotate-90")}>▶</span>
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-2.5 text-[12px] leading-relaxed">
          {topic.summary && <Row label="Resumo" text={topic.summary} accent />}
          {topic.media && topic.media.length > 0 && (
            <div className="space-y-2">
              {topic.media.map(m => <MediaBlock key={m.src} media={m} />)}
            </div>
          )}
          <Row label="O que é / Para que serve" text={topic.purpose} />
          <Row label="Como usar" text={topic.howTo} />
          {topic.steps && topic.steps.length > 0 && (
            <ListRow label="Passo a passo" items={topic.steps} ordered />
          )}
          {topic.filters && topic.filters.length > 0 && (
            <ListRow label="Filtros disponíveis" items={topic.filters} />
          )}
          {topic.shortcuts && topic.shortcuts.length > 0 && (
            <ListRow label="Atalhos & botões" items={topic.shortcuts} />
          )}
          {topic.updates && <Row label="Como é atualizado" text={topic.updates} />}
          {topic.troubleshooting && topic.troubleshooting.length > 0 && (
            <div>
              <div className="text-[10px] uppercase tracking-wider font-semibold mb-1 text-destructive">
                Problemas comuns
              </div>
              <ul className="space-y-1.5">
                {topic.troubleshooting.map((t, i) => (
                  <li key={i} className="text-foreground/85 border-l-2 border-destructive/40 pl-2">
                    <div className="font-medium text-[11.5px]">{t.problem}</div>
                    <div className="text-muted-foreground text-[11.5px]">→ {t.solution}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Row label="Dica para suporte" text={topic.supportTip} accent />
        </div>
      )}
    </div>
  );
}

function Row({ label, text, accent }: { label: string; text: string; accent?: boolean }) {
  return (
    <div>
      <div className={cn(
        "text-[10px] uppercase tracking-wider font-semibold mb-0.5",
        accent ? "text-primary" : "text-muted-foreground"
      )}>{label}</div>
      <div className="text-foreground/85">{text}</div>
    </div>
  );
}

function ListRow({ label, items, ordered }: { label: string; items: string[]; ordered?: boolean }) {
  const ListTag = ordered ? "ol" : "ul";
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider font-semibold mb-1 text-muted-foreground">
        {label}
      </div>
      <ListTag className={cn(
        "space-y-1 text-foreground/85 pl-4",
        ordered ? "list-decimal" : "list-disc"
      )}>
        {items.map((it, i) => <li key={i} className="text-[11.5px] leading-snug">{it}</li>)}
      </ListTag>
    </div>
  );
}

function MediaBlock({ media }: { media: HelpMedia }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null; // arquivo ainda não adicionado em public/help/
  return (
    <figure className="rounded-md border border-border/70 overflow-hidden bg-muted/30">
      {media.type === "video" ? (
        <video
          src={media.src}
          controls
          preload="none"
          playsInline
          className="w-full"
          onError={() => setFailed(true)}
        />
      ) : (
        <img
          src={media.src}
          alt={media.caption}
          loading="lazy"
          className="w-full h-auto"
          onError={() => setFailed(true)}
        />
      )}
      <figcaption className="px-2 py-1 text-[11px] text-muted-foreground">{media.caption}</figcaption>
    </figure>
  );
}

function SystemSummary({ onPick }: { onPick: (q: string) => void }) {
  const [open, setOpen] = useState(false);
  const summaries = HELP_TOPICS.filter(t => t.summary);
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between text-left text-[13px] font-semibold"
      >
        <span>Resumo do sistema ({HELP_TOPICS.length} tópicos)</span>
        <span className={cn("text-[10px] text-muted-foreground transition-transform", open && "rotate-90")}>▶</span>
      </button>
      <p className="text-[11.5px] text-muted-foreground mt-1">
        Vendas, faturamento, comissões, estoque, compras da China, WhatsApp, telefone, fiscal e IA em um só painel.
      </p>
      {open && (
        <ul className="mt-2 space-y-1.5">
          {summaries.map(t => (
            <li key={t.id} className="text-[11.5px]">
              <button onClick={() => onPick(t.title)} className="text-left hover:underline">
                <span className="font-medium text-foreground">{t.title}</span>
                <span className="text-muted-foreground"> — {t.summary}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
