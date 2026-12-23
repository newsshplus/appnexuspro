import { useMemo, useState } from "react";
import { Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { notifySeller } from "@/lib/intelligence/passLead";
import { splitCarts } from "@/lib/intelligence/splitCarts";
import { brl } from "@/pages/intelligence/shared";
import { knownOwner, loadCartOwners } from "../../supabase/functions/_shared/cart-owner";
import { drawRow } from "../../supabase/functions/_shared/cart-pass";

const db = supabase as any;
interface Loose { id: string; value: number; email: string; owner: string | null }
/** Para o gestor: divide os carrinhos que ficaram sem vendedor. Só grava depois de conferir. */
export default function CartSplit({ carts, team, onDone }: { carts: Loose[]; team: [string, string][]; onDone: () => void }) {
  const { user } = useAuth(), [known, setKnown] = useState<Map<string, string> | null>(null), [off, setOff] = useState<Set<string>>(new Set()), [busy, setBusy] = useState(false);
  const plan = useMemo(() => (known ? splitCarts(carts.map((c) => ({ id: c.id, value: c.value, known: known.get(c.id) })), team.map(([id]) => id).filter((id) => !off.has(id))) : []), [known, carts, team, off]), total = plan.reduce((a, p) => a + p.carts.length, 0);
  const open = async () => {
    setBusy(true);
    try {
      const owners = await loadCartOwners(db), found = new Map<string, string>(), queue = [...carts];
      await Promise.all(Array.from({ length: 6 }, async () => { for (let c = queue.shift(); c; c = queue.shift()) { const id = await knownOwner(db, owners, c.email); if (id) found.set(c.id, id); } }));
      // Quem não é vendedor no sistema (o administrador, por exemplo) e quem está ausente começam desmarcados.
      setOff(new Set(team.map(([id]) => id).filter((id) => owners.sellers.length && !owners.pool.includes(id)))); setKnown(found);
    } catch (e: any) { toast.error(`Não foi possível montar a divisão: ${e?.message || "sem conexão"}`); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!user) return; setBusy(true); let ok = 0; const failed: string[] = [], from = new Map(carts.map((c) => [c.id, c.owner]));
    for (const p of plan) {
      let got = 0;
      // Só muda o carrinho que continua com o mesmo dono de quando a lista foi montada.
      for (const owner of new Set(p.carts.map((c) => from.get(c.id) ?? null))) {
        const ids = p.carts.filter((c) => (from.get(c.id) ?? null) === owner).map((c) => c.id), q = db.from("abandoned_carts").update({ assigned_seller_id: p.id }).in("id", ids);
        const { data, error } = await (owner ? q.eq("assigned_seller_id", owner) : q.is("assigned_seller_id", null)).select("id");
        if (error) { failed.push(error.message); continue; } got += data?.length || 0;
        // Só o sorteado entra no prazo de repasse; sem este registro, o carrinho apenas não gira.
        const drawn = (data || []).filter((d: any) => known?.get(d.id) !== p.id).map((d: any) => drawRow(d.id, p.id, user.id)); if (drawn.length) await db.from("activity_logs").insert(drawn);
      }
      ok += got;
      if (got) await notifySeller(p.id, user.id, got, `Você recebeu ${got === 1 ? "um carrinho do site" : `${got} carrinhos do site`} para recuperar. Veja em Inteligência Comercial > Inteligência de Vendas > Vender mais > Carrinhos prioritários.`).catch(() => false);
    }
    setBusy(false); setKnown(null);
    if (ok) toast.success(`${ok} ${ok === 1 ? "carrinho dividido" : "carrinhos divididos"}. Cada vendedor foi avisado no sino.`);
    if (ok < total) toast.error(failed[0] ? `Não foi possível dividir todos: ${failed[0]}` : `${total - ok} não mudaram: já tinham outro vendedor ou o banco não permitiu.`);
    onDone();
  };
  return (
    <Card className="space-y-2 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="flex min-w-0 items-center gap-2 text-sm"><Users className="h-4 w-4 shrink-0 text-primary" /><span><b>{carts.length} {carts.length === 1 ? "carrinho" : "carrinhos"} sem vendedor</b>, {brl(carts.reduce((a, c) => a + c.value, 0))}</span></p>
        {!known && <Button size="sm" variant="outline" className="h-8 text-xs" disabled={busy} onClick={() => void open()}>{busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Sugerir divisão</Button>}</div>
      {known && <>
        <p className="text-muted-foreground">Quem já atende o cliente fica com o carrinho dele. O resto é sorteado, em quantidades iguais. Nada muda até você confirmar.</p>
        {team.map(([id, name]) => { const p = plan.find((x) => x.id === id); return <label key={id} className="flex items-center gap-2"><Checkbox checked={!off.has(id)} disabled={busy} onCheckedChange={(v) => setOff((s) => { const n = new Set(s); if (v === true) n.delete(id); else n.add(id); return n; })} /><span className="min-w-0 flex-1 break-words">{name}</span>{p && <span className="shrink-0 text-right">{p.carts.length} · <b>{brl(p.value)}</b>{p.known > 0 && <span className="block text-muted-foreground">{p.known} já {p.known === 1 ? "é cliente" : "são clientes"}</span>}</span>}</label>; })}
        <div className="flex gap-2"><Button size="sm" className="h-8 text-xs" disabled={busy || !total} onClick={() => void save()}>{busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Dividir {total}</Button><Button size="sm" variant="ghost" className="h-8 text-xs" disabled={busy} onClick={() => setKnown(null)}>Cancelar</Button></div>
      </>}
    </Card>);
}
