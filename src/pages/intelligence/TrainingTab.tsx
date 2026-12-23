import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GraduationCap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import MysteryPanel from "@/components/MysteryPanel";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import type { Coaching } from "../../../supabase/functions/_shared/coaching";
import { SCENES, scene } from "../../../supabase/functions/_shared/training";

const db = supabase as any;
interface Msg { me: boolean; text: string } interface Goods { title: string; price: number }
export interface TrainingRun { user_id: string; at: string; scene: string; score: number }
export function trainingTable(runs: TrainingRun[]) {
  const m = new Map<string, TrainingRun[]>(); for (const r of runs) m.set(r.user_id, [...(m.get(r.user_id) || []), r]);
  return [...m].map(([id, l]) => { const by = new Map<string, number[]>(); for (const r of l) by.set(r.scene, [...(by.get(r.scene) || []), r.score]); const avg = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length, worst = [...by].map(([s, x]) => ({ s, v: avg(x) })).sort((a, b) => a.v - b.v)[0]; return { id, n: l.length, avg: avg(l.map((r) => r.score)), last: l.map((r) => r.at).sort().at(-1)!, worst }; }).sort((a, b) => b.n - a.n);
}
const ask = async <T,>(body: object): Promise<T> => { const { data, error } = await supabase.functions.invoke("sales-training", { body }); if (error) throw new Error(await edgeErrorMessage(error)); if (data?.error) throw new Error(data.error); return data as T; };

/** Treino: a IA faz o cliente, o vendedor responde e recebe nota de 0 a 10 com o que melhorar. Nada sai para cliente de verdade. */
export default function TrainingTab() {
  const { isAdmin, user } = useAuth(), client = useQueryClient(), [id, setId] = useState(""), [talk, setTalk] = useState<Msg[]>([]), [text, setText] = useState(""), [busy, setBusy] = useState(""), [note, setNote] = useState<Coaching | null>(null), [goods, setGoods] = useState<Goods | null>(null), end = useRef<HTMLDivElement>(null), turn = useRef(0);
  const list = useQuery({ queryKey: ["training-goods"], staleTime: 60 * 60_000, retry: false, queryFn: async () => { const { data, error } = await db.from("google_feed_products").select("title,price").gt("price", 100).limit(300); if (error) throw error; return (data || []) as Goods[]; } });
  const runs = useQuery({ queryKey: ["training-runs", isAdmin, user?.id], enabled: !!user, staleTime: 60_000, retry: false, queryFn: async () => {
    let b = db.from("activity_logs").select("user_id,details,created_at").eq("action", "treino_vendas").order("created_at", { ascending: false }).limit(1000); if (!isAdmin) b = b.eq("user_id", user!.id); const { data, error } = await b; if (error) throw error;
    const l = (data || []).flatMap((r: any): TrainingRun[] => { try { const d = typeof r.details === "string" ? JSON.parse(r.details) : r.details; return typeof d?.score === "number" ? [{ user_id: r.user_id, at: r.created_at, scene: String(d.scene), score: d.score }] : []; } catch { return []; } });
    const ids = [...new Set(l.map((r: TrainingRun) => r.user_id))], names: Record<string, string> = {}; if (isAdmin && ids.length) { const p = await db.from("profiles").select("user_id,full_name").in("user_id", ids); for (const x of p.data || []) names[x.user_id] = x.full_name; } return { table: trainingTable(l), names }; } });
  const asked = useQuery({ queryKey: ["training-asked", user?.id], enabled: !!user && !isAdmin, staleTime: 60_000, retry: false, queryFn: async () => {
    const read = (d: any) => { try { return String((typeof d === "string" ? JSON.parse(d) : d)?.scene || ""); } catch { return ""; } }, { data, error } = await db.from("activity_logs").select("action,details,created_at").eq("user_id", user!.id).in("action", ["treino_pedido", "treino_vendas"]).order("created_at", { ascending: false }).limit(200); if (error) throw error;
    const rows = (data || []).map((r: any) => ({ ...r, scene: read(r.details) })), done = (r: any) => rows.some((x: any) => x.action === "treino_vendas" && x.scene === r.scene && x.created_at > r.created_at); return [...new Set<string>(rows.filter((r: any) => r.action === "treino_pedido" && scene(r.scene) && !done(r)).map((r: any) => r.scene))]; } });
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [talk.length, busy]);
  const say = async (messages: Msg[], s: string, g: Goods | null) => { const t = ++turn.current; setBusy("reply"); try { const r = await ask<{ text: string }>({ action: "reply", scene: s, product: g?.title, price: g?.price, messages }); if (t === turn.current) setTalk([...messages, { me: false, text: r.text }]); } catch (e: any) { if (t === turn.current) toast.error(e.message); } finally { if (t === turn.current) setBusy(""); } };
  const start = (s: string) => { const l = list.data || [], g = l.length ? l[Math.floor(Math.random() * l.length)] : null; setId(s); setGoods(g); setTalk([]); setNote(null); setText(""); void say([], s, g); };
  const send = () => { const t = text.trim(); if (!t || busy) return; const m = [...talk, { me: true, text: t }]; setTalk(m); setText(""); void say(m, id, goods); };
  const finish = async () => { setBusy("note"); try { setNote(await ask<Coaching>({ action: "finish", scene: id, product: goods?.title, price: goods?.price, messages: talk })); void client.invalidateQueries({ queryKey: ["training-runs"] }); void client.invalidateQueries({ queryKey: ["training-asked"] }); } catch (e: any) { toast.error(e.message); } finally { setBusy(""); } };
  const leave = () => { turn.current++; setId(""); setBusy(""); setNote(null); }, s = scene(id), mine = talk.filter((m) => m.me).length, stuck = !busy && !note && (!talk.length || talk[talk.length - 1].me);
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><GraduationCap className="h-5 w-5 text-primary" /> Treino de vendas</h2><p className="text-muted-foreground">A IA faz o cliente e você vende. No fim sai uma nota de 0 a 10, com o que melhorar. Nenhuma mensagem vai para cliente de verdade.</p></div>
      {!s ? <>{isAdmin && <MysteryPanel goods={list.data || []} />}{asked.data?.map((x) => <Card key={x} className="flex items-center justify-between gap-2 border-primary p-3"><span><b className="block text-sm">Treino pedido pelo gestor</b>{scene(x)!.label}</span><Button size="sm" onClick={() => start(x)}>Começar</Button></Card>)}<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{SCENES.map((x) => <Card key={x.id} className="flex flex-col gap-2 p-3"><b className="text-sm">{x.label}</b><p className="text-muted-foreground">{x.hint}</p><Button size="sm" variant="outline" className="mt-auto self-start" onClick={() => start(x.id)}>Treinar</Button></Card>)}</div>
        {!!runs.data?.table.length && <Card className="divide-y"><h3 className="p-3 text-sm font-black">{isAdmin ? "Quem treinou" : "Seus treinos"}</h3>{runs.data.table.map((r) => <div key={r.id} className="flex justify-between gap-2 p-3"><span>{isAdmin && <b className="block">{runs.data!.names[r.id] || "Usuário sem nome"}</b>}{r.n} {r.n === 1 ? "treino" : "treinos"}, último em {new Date(r.last).toLocaleDateString("pt-BR")}. {r.worst && `Mais difícil: ${scene(r.worst.s)?.label || r.worst.s} (${r.worst.v.toFixed(1).replace(".", ",")})`}</span><b className="shrink-0 text-sm">{r.avg.toFixed(1).replace(".", ",")}</b></div>)}</Card>}</>
        : <Card className="max-w-2xl space-y-3 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="text-sm">{s.label}</b>{goods && <p className="break-words text-muted-foreground">{goods.title}, {Number(goods.price).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em até 10x, 10% a menos no Pix ou boleto</p>}</div><Button size="sm" variant="ghost" onClick={leave}>Sair</Button></div>
          <div className="max-h-[50vh] space-y-2 overflow-y-auto" aria-live="polite">{talk.map((m, i) => <p key={i} className={`w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${m.me ? "ml-auto bg-primary text-primary-foreground" : "bg-muted"}`}>{m.text}</p>)}{busy === "reply" && <p className="text-muted-foreground">O cliente está digitando...</p>}<div ref={end} /></div>
          {stuck && <Button size="sm" variant="outline" onClick={() => void say(talk, id, goods)}>Pedir a resposta de novo</Button>}
          {note ? <div className="space-y-2 border-t pt-3"><p className="text-2xl font-black">{note.score.toFixed(1).replace(".", ",")}</p>{note.checks.map((c) => <p key={c.label} className="flex justify-between gap-2"><span>{c.label}</span><b className={c.points === 2 ? "text-emerald-600" : c.points ? "text-amber-600" : "text-rose-600"}>{["Não", "Em parte", "Sim"][c.points]}</b></p>)}
            {note.good.length > 0 && <div><b>O que foi bem</b>{note.good.map((g) => <p key={g}>{g}</p>)}</div>}{note.improve.length > 0 && <div><b>O que melhorar</b>{note.improve.map((g) => <p key={g}>{g}</p>)}</div>}{note.next && <p className="rounded-md bg-muted p-2"><b>Uma resposta melhor:</b> {note.next}</p>}
            <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => start(id)}>Treinar de novo</Button><Button size="sm" variant="outline" onClick={leave}>Outra situação</Button></div></div>
            : <><Textarea aria-label="Sua resposta" rows={2} maxLength={1000} placeholder="Responda como se fosse no WhatsApp" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
              <div className="flex flex-wrap items-center gap-2"><Button size="sm" disabled={!!busy || !text.trim() || talk.length >= 29} onClick={send}>Enviar</Button><Button size="sm" variant="outline" disabled={!!busy || mine < 3} onClick={() => void finish()}>{busy === "note" ? "Avaliando..." : "Terminar e ver a nota"}</Button>{mine < 3 && <span className="text-muted-foreground">A nota libera depois de 3 respostas.</span>}{talk.length >= 29 && <span className="text-amber-600">Conversa longa: peça a nota.</span>}</div></>}</Card>}
    </div>);
}
