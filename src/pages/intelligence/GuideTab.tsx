import { Compass } from "lucide-react";
import { Card } from "@/components/ui/card";
import { GUIDE } from "@/lib/intelligence/guide";

/** Índice pelas perguntas que cada análise responde. */
export default function GuideTab({ tabs, groups, open }: { tabs: { value: string; label: string; group: string }[]; groups: string[]; open: (v: string) => void }) {
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Compass className="h-5 w-5 text-primary" /> O que você quer saber?</h2><p className="text-muted-foreground">Toque na pergunta para abrir a análise. No campo Procurar você também pode escrever a pergunta com as suas palavras.</p></div>
      <div className="grid gap-3 lg:grid-cols-2">{groups.map((g) => { const l = tabs.filter((t) => t.group === g && t.value !== "guia"); return l.length > 0 && <Card key={g} className="divide-y p-3"><h3 className="pb-2 text-sm font-black">{g}</h3>{l.map((t) => <button key={t.value} type="button" className="block w-full py-2 text-left" onClick={() => open(t.value)}><b className="block break-words">{GUIDE[t.value]?.[0] ?? t.label}</b><span className="text-muted-foreground">{t.label}</span></button>)}</Card>; })}</div>
    </div>);
}
