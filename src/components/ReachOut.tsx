import { useState } from "react";
import { Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useQuotes";
import { noteCustomer, passLead, type Person } from "@/lib/intelligence/passLead";
import { mailto, type Lead } from "../../supabase/functions/_shared/recovery";

const SLOT = "nexus_contatos_feitos";
const read = (): Record<string, { at: number; text: string }> => { try { return JSON.parse(localStorage.getItem(SLOT) || "{}"); } catch { return {}; } };
const tomorrow = () => { const d = new Date(Date.now() + 86400_000); while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const COMPANY = /\b(ltda|eireli|epp|mei?|s\/a|s\.a|com[eé]rcio|comercial|ind[uú]stria|distribuidora|agropecu[aá]ria|metal[uú]rgica|serralheria|marcenaria|transportadora|posto|restaurante|padaria|cl[ií]nica|hospital|materiais|m[aá]quinas|ferramentas|servi[cç]os|transportes|constru\S*|prefeitura|munic[ií]pio|condom[ií]nio|associa\S*|cooperativa|supermercado|mercado|loja|oficina|auto|igreja|escola|hotel|fazenda|grupo|empresa)(?=\s|$|\.)/i;
/** Primeiro nome para a saudação; empresa fica sem nome, para não sair "Olá, Distribuidora!". */
export const firstName = (n: string | null | undefined) => { const f = String(n || "").trim().split(/\s+/)[0]; return !f || COMPANY.test(String(n)) || /^(cliente|visitante)$/i.test(f) ? "" : f.charAt(0).toUpperCase() + f.slice(1).toLowerCase(); };

/** E-mail que a pessoa revisa e envia, ligação, lembrete no Meu dia ou repasse a um vendedor. Nada sai sozinho. */
export default function ReachOut({ id, person, title, why, subject, body }: { id: string; person: Person; title: string; why: string; subject: string; body: string }) {
  const { user, isAdmin, sellerAssignment } = useAuth(), team = useTeam(), [busy, setBusy] = useState(false), [done, setDone] = useState(() => { const x = read()[id]; return x && Date.now() - x.at < 15 * 86400_000 ? x.text : ""; });
  const mark = (text: string) => { setDone(text); try { const all = Object.fromEntries(Object.entries(read()).filter(([, x]) => Date.now() - x.at < 15 * 86400_000)); localStorage.setItem(SLOT, JSON.stringify({ ...all, [id]: { at: Date.now(), text } })); } catch { /* vale só nesta tela */ } };
  const act = async (f: () => Promise<string>) => { setBusy(true); try { const t = await f(); mark(t); toast.success(t); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); } };
  const first = firstName(person.name), text = `Olá${first ? `, ${first}` : ""}!\n\n${body}\n\nQualquer dúvida, é só responder este e-mail.\n\n${sellerAssignment?.seller_name || "Equipe de vendas"}`, reach = !!(person.phone || person.email);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {person.email && <Button asChild size="sm" variant="outline" className="h-8"><a href={mailto(person.email, { subject, body: text })}><Mail className="mr-1 h-3.5 w-3.5" />E-mail</a></Button>}
      {person.phone && <Button asChild size="sm" variant="outline" className="h-8"><a href={`tel:+55${person.phone}`}><Phone className="mr-1 h-3.5 w-3.5" />Ligar</a></Button>}
      {reach && <Button size="sm" variant="outline" className="h-8" disabled={busy || !user} onClick={() => void act(async () => { await noteCustomer(person, user!.id, `${title}. ${why}`, tomorrow()); return "Lembrete criado no Meu dia"; })}>Lembrar</Button>}
      {reach && isAdmin && <select aria-label={`Passar ${person.name || "cliente"} para`} className="h-8 max-w-[9.5rem] rounded-md border bg-background px-2" disabled={busy} value="" onChange={(e) => { const s = team.data?.find(([u]) => u === e.target.value); if (s) void act(async () => { const r = await passLead(person as Lead, { user_id: s[0] }, user!.id, title, why); return `Passado para ${s[1]}${r.notified ? "" : ", sem aviso no sino"}`; }); }}><option value="">Passar para...</option>{(team.data || []).map(([u, n]) => <option key={u} value={u}>{n}</option>)}</select>}
      {!reach && <span className="text-muted-foreground">Sem telefone nem e-mail</span>}{done && <span className="font-semibold text-emerald-600">{done}</span>}
    </div>);
}
