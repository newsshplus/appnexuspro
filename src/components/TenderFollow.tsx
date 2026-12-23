import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { RESULTS, TENDER, tenderLink, tenderReminder, tenderResult } from "@/lib/intelligence/lot7";
import type { Tender } from "../../supabase/functions/_shared/tenders";

const db = supabase as any, KEY = ["tender-tasks"], when = (d: string) => new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
interface Task { id: string; title: string; description: string | null; status: string; due_at: string | null; crm_contacts: { full_name: string } | null }
const useTasks = () => { const { user } = useAuth(); return useQuery({ queryKey: [...KEY, user?.id], enabled: !!user, staleTime: 60_000, retry: false, queryFn: async () => { const { data, error } = await db.from("crm_tasks").select("id,title,description,status,due_at,crm_contacts(full_name)").eq("owner_user_id", user!.id).like("title", `${TENDER}%`).order("due_at").limit(200); if (error) throw error; return (data || []) as Task[]; } }); };

/** Cria o órgão no CRM e uma tarefa que aparece no Meu dia dois dias antes do prazo. */
export function FollowButton({ t }: { t: Tender }) {
  const { user } = useAuth(), client = useQueryClient(), tasks = useTasks(), [busy, setBusy] = useState(false), on = tasks.data?.some((x) => tenderLink(x.description) === t.link);
  const follow = async () => {
    setBusy(true);
    try {
      const old = await db.from("crm_contacts").select("id").eq("cnpj", t.key.cnpj).limit(1); if (old.error) throw old.error; let id = old.data?.[0]?.id;
      if (!id) { const add = await db.from("crm_contacts").insert({ full_name: t.org || "Órgão público", company: t.org || null, cnpj: t.key.cnpj, source: "manual", tags: ["Licitação"], assigned_to: user!.id, created_by: user!.id }).select("id").single(); if (add.error) throw add.error; id = add.data.id; }
      const due_at = tenderReminder(t.until), { error } = await db.from("crm_tasks").insert({ contact_id: id, title: `${TENDER}${t.text || t.title}`.slice(0, 180), description: `${t.until ? `Proposta até ${when(t.until)}. ` : ""}${t.place ? `${t.place}/${t.uf}. ` : ""}${t.link}`, priority: "high", due_at, owner_user_id: user!.id, created_by: user!.id }); if (error) throw error;
      await client.invalidateQueries({ queryKey: KEY }); toast.success(`Acompanhando. O aviso aparece no Meu dia em ${when(due_at)}.`);
    } catch (e: any) { toast.error(["23505", "42501"].includes(e?.code) ? "Outra pessoa da equipe já cuida deste órgão no CRM." : `Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); }
  };
  return <Button size="sm" disabled={busy || on || tasks.isLoading || !!tasks.error} onClick={() => void follow()}>{on ? "Acompanhando" : busy ? "Salvando..." : "Acompanhar"}</Button>;
}

export default function TenderFollow() {
  const client = useQueryClient(), q = useTasks(), [busy, setBusy] = useState(""), all = q.data || [], open = all.filter((t) => ["pending", "in_progress"].includes(t.status)), done = RESULTS.map((r) => [r, all.filter((t) => tenderResult(t.description) === r).length] as const);
  const change = async (t: Task, values: object, ok: string) => { setBusy(t.id); try { const { data, error } = await db.from("crm_tasks").update(values).eq("id", t.id).select("id"); if (error) throw error; if (!data?.length) throw new Error("sem permissão"); await client.invalidateQueries({ queryKey: KEY }); toast.success(ok); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(""); } };
  if (q.error) return <p className="text-xs text-amber-600">Não consegui ler as licitações que você acompanha.</p>;
  if (!all.length) return null;
  return (
    <Card className="space-y-2 p-3 text-xs"><div className="flex flex-wrap justify-between gap-2"><h3 className="text-sm font-black">Você acompanha {open.length}</h3><p className="text-muted-foreground">{done.filter(([, n]) => n).map(([r, n]) => `${r}: ${n}`).join(" · ")}</p></div>
      <div className="divide-y">{open.map((t) => <div key={t.id} className="space-y-1.5 py-2"><b className="break-words">{t.title.slice(TENDER.length)}</b><p className="text-muted-foreground">{[t.crm_contacts?.full_name, t.status === "in_progress" && "proposta enviada", t.due_at && `aviso em ${when(t.due_at)}`].filter(Boolean).join(" · ")}</p>
        <div className="flex flex-wrap gap-1.5">{tenderLink(t.description) && <Button asChild size="sm" variant="ghost" className="h-8"><a href={tenderLink(t.description)} target="_blank" rel="noreferrer">Edital</a></Button>}
          {t.status === "pending" && <Button size="sm" variant="outline" className="h-8" disabled={!!busy} onClick={() => void change(t, { status: "in_progress", due_at: new Date(Date.now() + 7 * 86400_000).toISOString() }, "Anotado. Em 7 dias o Meu dia lembra de conferir o resultado.")}>Enviei a proposta</Button>}
          {RESULTS.filter((r) => t.status === "in_progress" || r === "Desistimos").map((r) => <Button key={r} size="sm" variant="outline" className="h-8" disabled={!!busy} onClick={() => void change(t, { status: "done", completed_at: new Date().toISOString(), description: `${t.description || ""} Resultado: ${r}.` }, "Resultado registrado.")}>{r}</Button>)}</div></div>)}</div></Card>);
}
