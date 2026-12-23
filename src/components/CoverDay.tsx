import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { brl } from "@/pages/intelligence/shared";
import type { CoverDay as Day } from "../../supabase/functions/_shared/cover-day";
import { brDate, brDay } from "../../supabase/functions/_shared/rotation";

const ask = async (body: object) => { const { data, error } = await supabase.functions.invoke("recovery-list", { body }); if (error) throw new Error(await edgeErrorMessage(error)); if (data?.error) throw new Error(data.error); return data; };
/** O que ficou marcado com o colega ausente. Só aparece para quem está cobrindo. */
export default function CoverDay() {
  const { user } = useAuth(), navigate = useNavigate(), client = useQueryClient(), key = ["cover-day", user?.id], [busy, setBusy] = useState("");
  const q = useQuery({ queryKey: key, enabled: !!user, staleTime: 60_000, retry: 1, queryFn: async (): Promise<Day[]> => (await ask({ action: "cover" })).cover || [] });
  const done = async (id: string) => { setBusy(id); try { await ask({ action: "cover_done", task: id }); toast.success("Retorno concluído. Ficou registrado na ficha do cliente."); await client.invalidateQueries({ queryKey: key }); } catch (e: any) { toast.error(`Não foi possível concluir: ${e?.message || "sem conexão"}`); } finally { setBusy(""); } };
  const call = (phone: string, label = "Ligar") => phone && <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => navigate(`/vendas?tab=chamadas&ligar=${encodeURIComponent(phone)}`)}>{label}</Button>;
  const row = (id: string, title: string, sub: string, actions: React.ReactNode) => <div key={id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"><div className="min-w-0 flex-1 basis-44"><p className="break-words font-medium">{title}</p><p className="break-words text-xs text-muted-foreground">{sub}</p></div><div className="flex gap-2">{actions}</div></div>;
  const day = (iso: string) => brDate(brDay(Date.parse(iso)));
  return <>{q.isError && <p className="text-sm text-amber-600">Não foi possível ver se você está cobrindo alguém. <button type="button" className="underline" onClick={() => void q.refetch()}>Tentar de novo</button></p>}{(q.data || []).map((d) => (
    <Card key={d.id} className="space-y-2 p-3 text-sm"><div><h3 className="font-bold">Você está cobrindo {d.name}</h3><p className="text-xs text-muted-foreground">Até {brDate(d.until)}. Isto ficou marcado ou chegou para {d.name}. Os clientes para recuperar aparecem na lista abaixo, com a etiqueta Cobrindo.</p></div>
      {d.tasks.map((t) => row(t.id, t.title, [t.name, day(t.due_at) === brDate(brDay()) ? "para hoje" : `era para ${day(t.due_at)}`, t.description, !t.phone && t.email].filter(Boolean).join(" · "), <>{call(t.phone)}<Button size="sm" variant="ghost" className="h-8 text-xs" disabled={!!busy} onClick={() => void done(t.id)}>Concluir</Button></>))}
      {d.calls.map((c) => row(c.id, c.phone, `Chamada perdida em ${day(c.at)}${c.times > 1 ? ` · ligou ${c.times} vezes` : ""}`, call(c.phone, "Retornar")))}
      {d.quotes.map((o) => row(o.id, `${o.name} · ${brl(o.value)}`, `Orçamento de ${day(o.at)}, sem resposta`, call(o.phone)))}
    </Card>))}</>;
}
