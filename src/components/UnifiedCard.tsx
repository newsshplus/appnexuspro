import ReachOut from "@/components/ReachOut";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ANALYSES, type Unified } from "@/lib/intelligence/contacts";
import { brl } from "@/pages/intelligence/shared";

/** Um cliente com todos os motivos para falar com ele. O texto do e-mail e o roteiro seguem o motivo principal. */
export default function UnifiedCard({ u }: { u: Unified }) {
  const [main, ...more] = u.motives;
  return (
    <Card className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{u.person.name || "Cliente"}</b>{u.seller && <p className="text-muted-foreground">{u.seller}</p>}</div>{u.expected !== null && <div className="shrink-0 text-right"><b className="text-sm">{brl(u.expected)}</b><p className="text-muted-foreground">deve render</p></div>}</div>
      <div><Badge variant="secondary" className="text-[10px]">{ANALYSES[main.analysis].label}</Badge><p className="mt-1 break-words">{main.why}</p></div>
      {more.length > 0 && <details><summary className="cursor-pointer font-semibold">Mais {more.length} {more.length === 1 ? "motivo" : "motivos"}: {more.map((m) => ANALYSES[m.analysis].label).join(", ")}</summary><ul className="mt-1 space-y-1">{more.map((m) => <li key={m.id} className="break-words"><b>{ANALYSES[m.analysis].label}:</b> {m.why}</li>)}</ul></details>}
      <ReachOut id={main.id} person={u.person} title={main.title} why={main.why} subject={main.subject} body={main.body} lead={main.lead} /></Card>);
}
