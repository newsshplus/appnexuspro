import { useMemo, useState } from "react";
import { Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useQuotes";
import { noteCustomer, passLead, type Person } from "@/lib/intelligence/passLead";
import { useTouches } from "@/hooks/useTouches";
import { ANALYSES, HOW, analysisOf, codesOf, lastTouch } from "@/lib/intelligence/contacts";
import { REASONS, mailto, type How, type Lead, type Reason } from "../../supabase/functions/_shared/recovery";

const SLOT = "nexus_contatos_feitos";
const read = (): Record<string, { at: number; text: string }> => { try { return JSON.parse(localStorage.getItem(SLOT) || "{}"); } catch { return {}; } };
const tomorrow = () => { const d = new Date(Date.now() + 86400_000); while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const COMPANY = /\b(ltda|eireli|epp|mei?|s\/a|s\.a|com[eé]rcio|comercial|ind[uú]stria|distribuidora|agropecu[aá]ria|metal[uú]rgica|serralheria|marcenaria|transportadora|posto|restaurante|padaria|cl[ií]nica|hospital|materiais|m[aá]quinas|ferramentas|servi[cç]os|transportes|constru\S*|prefeitura|munic[ií]pio|condom[ií]nio|associa\S*|cooperativa|supermercado|mercado|loja|oficina|auto|igreja|escola|hotel|fazenda|grupo|empresa)(?=\s|$|\.)/i;
/** Primeiro nome para a saudação; empresa fica sem nome, para não sair "Olá, Distribuidora!". */
export const firstName = (n: string | null | undefined) => { const f = String(n || "").trim().split(/\s+/)[0]; return !f || COMPANY.test(String(n)) || /^(cliente|visitante)$/i.test(f) ? "" : f.charAt(0).toUpperCase() + f.slice(1).toLowerCase(); };

/** E-mail que a pessoa revisa e envia, ligação com roteiro, lembrete no Meu dia ou repasse a um vendedor. Nada sai sozinho. O contato fica registrado para todas as análises. */
export default function ReachOut({ id, person, title, why, subject, body, lead }: { id: string; person: Person; title: string; why: string; subject: string; body: string; lead?: Lead }) {
  const { user, isAdmin, sellerAssignment } = useAuth(), team = useTeam(), { touches, record } = useTouches(), [busy, setBusy] = useState(false), [script, setScript] = useState(false), [done, setDone] = useState(() => { const x = read()[id]; return x && Date.now() - x.at < 15 * 86400_000 ? x.text : ""; });
  const analysis = analysisOf(id), info = ANALYSES[analysis], codes = codesOf(person).join(), last = useMemo(() => (analysis && touches ? lastTouch(touches, person) : null), [analysis, touches, codes]); // eslint-disable-line react-hooks/exhaustive-deps
  const mark = (text: string) => { setDone(text); try { const all = Object.fromEntries(Object.entries(read()).filter(([, x]) => Date.now() - x.at < 15 * 86400_000)); localStorage.setItem(SLOT, JSON.stringify({ ...all, [id]: { at: Date.now(), text } })); } catch { /* vale só nesta tela */ } };
  const act = async (f: () => Promise<string>) => { setBusy(true); try { const t = await f(); mark(t); toast.success(t); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); } };
  const log = (how: How, reason?: Reason, until?: string) => (analysis && user ? record(person, analysis, how, reason, until, lead) : Promise.resolve());
  // O lembrete ou o repasse já valeu: se só o registro falhar, a pessoa fica sabendo sem repetir a ação.
  const after = async (text: string, how: How, until?: string) => { try { await log(how, undefined, until); return text; } catch { return `${text}, mas o registro do contato falhou`; } };
  const first = firstName(person.name), me = sellerAssignment?.seller_name || "", text = lead ? body : `Olá${first ? `, ${first}` : ""}!\n\n${body}\n\nQualquer dúvida, é só responder este e-mail.\n\n${me || "Equipe de vendas"}`, reach = !!(person.phone || person.email);
  const remind = async () => { await noteCustomer(person, user!.id, `${title}. ${why}`, tomorrow()); return after("Lembrete criado no Meu dia", "agendado", tomorrow()); };
  const outcome = (v: string) => void act(async () => { if (v === "falei") { await log("ligacao"); return "Ligação registrada"; } if (v === "depois") return remind(); const r = v as Reason; await log("sem_interesse", r); return `Registrado: ${REASONS[r][0].toLowerCase()}`; });
  const ago = last ? Math.max(0, Math.floor((Date.now() - 3 * 3600_000) / 86400_000) - last.day) : 0, who = last && last.userId !== user?.id ? team.data?.find(([u]) => u === last.userId)?.[1] || "Outra pessoa" : "Você";
  return (
    <div className="space-y-1.5">
      {last && ago <= 30 && !done && <p className="text-amber-600">{who} já tratou deste cliente {ago === 0 ? "hoje" : ago === 1 ? "ontem" : `há ${ago} dias`}: {last.reason ? REASONS[last.reason][0].toLowerCase() : HOW[last.how]}{ANALYSES[last.analysis] && last.analysis !== analysis ? `, em ${ANALYSES[last.analysis].label}` : ""}.</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        {person.email && <Button asChild size="sm" variant="outline" className="h-8"><a href={mailto(person.email, { subject, body: text })} onClick={() => { if (analysis) void act(async () => { await log("email"); return "E-mail aberto para você enviar"; }); }}><Mail className="mr-1 h-3.5 w-3.5" />E-mail</a></Button>}
        {person.phone && <Button asChild size="sm" variant="outline" className="h-8"><a href={`tel:+55${person.phone}`} onClick={() => setScript(true)}><Phone className="mr-1 h-3.5 w-3.5" />Ligar</a></Button>}
        {reach && <Button size="sm" variant="outline" className="h-8" disabled={busy || !user} onClick={() => void act(remind)}>Lembrar</Button>}
        {reach && analysis && <select aria-label={`Como foi com ${person.name || "cliente"}`} className="h-8 max-w-[9.5rem] rounded-md border bg-background px-2" disabled={busy || !user} value="" onChange={(e) => { if (e.target.value) outcome(e.target.value); }}><option value="">Como foi?</option><option value="falei">Falei com o cliente</option><option value="depois">Não atendeu, lembrar</option>{(Object.keys(REASONS) as Reason[]).map((r) => <option key={r} value={r}>{REASONS[r][0]}</option>)}</select>}
        {reach && isAdmin && <select aria-label={`Passar ${person.name || "cliente"} para`} className="h-8 max-w-[9.5rem] rounded-md border bg-background px-2" disabled={busy} value="" onChange={(e) => { const s = team.data?.find(([u]) => u === e.target.value); if (s) void act(async () => { const r = await passLead(person as Lead, { user_id: s[0] }, user!.id, title, why); return after(`Passado para ${s[1]}${r.notified ? "" : ", sem aviso no sino"}`, "repassado"); }); }}><option value="">Passar para...</option>{(team.data || []).map(([u, n]) => <option key={u} value={u}>{n}</option>)}</select>}
        {!reach && <span className="text-muted-foreground">Sem telefone nem e-mail</span>}{done && <span className="font-semibold text-emerald-600">{done}</span>}
      </div>
      {info && person.phone && (script ? <div className="space-y-1 rounded-md border border-primary/40 bg-primary/5 p-2"><p><b>Abra assim:</b> "Olá{first ? `, ${first}` : ""}! Aqui é {me || "da equipe de vendas"}, da loja. Tem um minuto?"</p><p><b>Por que está ligando:</b> {why}</p><p><b>Pergunte:</b> {info.ask}</p><p><b>Antes de desligar:</b> combine o próximo passo e uma data. Depois marque acima como foi.</p></div> : <button type="button" className="text-muted-foreground underline" onClick={() => setScript(true)}>Ver roteiro da ligação</button>)}
    </div>);
}
