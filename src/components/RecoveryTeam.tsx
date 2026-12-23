import { useMemo, useState } from "react";
import { Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { SOURCE_LABEL, reason } from "@/components/RecoveryLeads";
import { useAuth } from "@/hooks/useAuth";
import { useRotation } from "@/hooks/useRotation";
import { notifySeller, passLead } from "@/lib/intelligence/passLead";
import { splitLeads, type Contact, type How, type Lead, type Purchase } from "../../supabase/functions/_shared/recovery";
import { careOf, ownerOf, type Seller } from "../../supabase/functions/_shared/recovery-alert";
import { awayUntil, brDate } from "../../supabase/functions/_shared/rotation";

const EACH = 5;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const norm = (s: string) => s.trim().toLowerCase();

/** Para o gestor: quem está falando com a carteira e o repasse, de uma vez, dos clientes que ficaram sem vendedor. */
export default function RecoveryTeam({ leads, contacts, sellers, rows, register, pool = [] }: { pool?: string[]; leads: Lead[]; contacts: Contact[]; sellers: Seller[]; rows: Purchase[]; register: (l: Lead, how: How) => Promise<void> }) {
  const { user } = useAuth(), { rotation } = useRotation(), off = (id: string) => (rotation ? awayUntil(rotation, id) : null);
  const care = useMemo(() => careOf(leads, contacts, sellers, undefined, pool), [leads, contacts, sellers, pool]);
  const loose = useMemo(() => leads.filter((l) => !ownerOf(l, sellers, pool)), [leads, sellers, pool]);
  const team = useMemo(() => [...new Map(sellers.map((s) => [s.user_id, s])).values()], [sellers]);
  const sold = useMemo(() => new Set(rows.map((r) => norm(r.seller || ""))), [rows]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  // Vínculo com nome que nunca vendeu (o e-mail de um administrador, por exemplo) começa desmarcado.
  const on = (s: Seller) => picked[s.user_id] ?? (sold.has(norm(s.seller_name)) && !off(s.user_id));
  const plan = splitLeads(loose, team.filter(on), EACH), total = plan.reduce((a, p) => a + p.leads.length, 0);

  const distribute = async () => {
    if (!user) return;
    setDone(0);
    let ok = 0; const failed: string[] = [];
    for (const { seller, leads: list } of plan) {
      let got = 0;
      for (const l of list) {
        try {
          await passLead(l, seller, user.id, `Recuperar: ${SOURCE_LABEL[l.source]} · ${brl(l.value)}`, reason(l), true);
          got++; setDone(++ok);
          await register(l, "repassado");
        } catch (e: any) { failed.push(`${seller.seller_name}: ${e?.message || "falha ao gravar"}`); break; }
      }
      if (got) await notifySeller(seller.user_id, user.id, got).catch(() => false);
    }
    setDone(null); setOpen(false);
    if (ok) toast.success(`${ok} cliente${ok === 1 ? " repassado" : "s repassados"}. Cada vendedor vê os seus em Meu dia, nas tarefas de hoje.`);
    if (failed.length) toast.error(`Não foi possível repassar todos. ${failed[0]}`);
  };

  return (
    <Card className="p-3 space-y-2 text-xs">
      <h3 className="text-sm font-black flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> Quem está cuidando da carteira</h3>
      {care.length === 0 && <p>Nenhum cliente ligado a um vendedor com usuário no momento.</p>}
      {care.map((c) => <div key={c.user_id} className="flex justify-between gap-3">
        <span className="min-w-0 break-words"><b>{c.name}</b>{off(c.user_id) && <span className="text-amber-600"> · ausente até {brDate(off(c.user_id)!)}</span>}<br /><span className={c.open && !c.week ? "text-amber-600" : "text-muted-foreground"}>{c.week ? `${c.week} contato${c.week === 1 ? "" : "s"} em 7 dias` : c.last === null ? "nenhum contato ainda" : `último contato há ${c.last} dias`}</span></span>
        <span className="shrink-0 text-right">{c.open} esperando<br /><span className="text-muted-foreground">{brl(c.expected)} esperados</span></span>
      </div>)}
      {loose.length > 0 && <div className="rounded-lg border p-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="min-w-0"><b>{loose.length} cliente{loose.length === 1 ? "" : "s"} sem vendedor</b> com usuário no sistema</p>{!open && <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setOpen(true)}>Distribuir</Button>}</div>
        {open && <>
          <p className="text-muted-foreground">Os de maior valor primeiro, até {EACH} por pessoa, com o valor equilibrado. Cada um vira tarefa de hoje e cliente do vendedor no CRM.</p>
          {team.map((s) => { const n = plan.find((p) => p.seller.user_id === s.user_id); return <label key={s.user_id} className="flex items-center gap-2"><Checkbox checked={on(s)} disabled={done !== null} onCheckedChange={(v) => setPicked((p) => ({ ...p, [s.user_id]: v === true }))} /><span className="min-w-0 flex-1 break-words">{s.seller_name}</span>{n && <span className="shrink-0 text-muted-foreground">{n.leads.length} · {brl(n.leads.reduce((a, l) => a + l.value, 0))}</span>}</label>; })}
          <div className="flex gap-2"><Button size="sm" className="h-8 gap-1 text-xs" disabled={!total || done !== null} onClick={() => void distribute()}>{done !== null && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{done !== null ? `${done} de ${total}` : `Repassar ${total}`}</Button><Button size="sm" variant="ghost" className="h-8 text-xs" disabled={done !== null} onClick={() => setOpen(false)}>Cancelar</Button></div>
        </>}
      </div>}
    </Card>
  );
}
