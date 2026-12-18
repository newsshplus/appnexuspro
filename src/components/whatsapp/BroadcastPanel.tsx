import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type Inbox = { id: string; name: string };
type Campaign = { id: string; name: string; status: string; inbox_id: string; message: string; counts?: Record<string, number> };

const LABEL: Record<string, string> = { draft: "Rascunho", running: "Enviando", paused: "Pausada", done: "Concluída", cancelled: "Cancelada" };

/** Disparo em massa cauteloso: horário comercial, poucos envios por rodada, respeita quem pediu para sair. */
export default function BroadcastPanel({ inboxes }: { inboxes: Inbox[] }) {
  const [list, setList] = useState<Campaign[]>([]);
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState("");
  const [inboxId, setInboxId] = useState(inboxes[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const [numbers, setNumbers] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await (supabase as any).from("whatsapp_broadcasts").select("id,name,status,inbox_id,message").order("created_at", { ascending: false }).limit(20);
    if (error) { setMissing(true); return; }
    const rows: Campaign[] = data ?? [];
    for (const c of rows) {
      const { data: r } = await (supabase as any).from("whatsapp_broadcast_recipients").select("status").eq("broadcast_id", c.id).limit(5000);
      const counts: Record<string, number> = {};
      (r ?? []).forEach((x: any) => { counts[x.status] = (counts[x.status] || 0) + 1; });
      c.counts = counts;
    }
    setList(rows);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!inboxId && inboxes[0]) setInboxId(inboxes[0].id); }, [inboxes, inboxId]);

  if (missing) return null; // SQL ainda não aplicado ou sem permissão

  const create = async () => {
    const lines = numbers.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rec = lines.map((l) => { const [phone, ...n] = l.split(/[;,\t]/); return { phone: (phone || "").replace(/\D/g, ""), name: n.join(" ").trim() || null }; }).filter((r) => r.phone.length >= 10);
    if (!name.trim() || !message.trim() || !inboxId || !rec.length) { toast.error("Preencha nome, caixa, mensagem e ao menos um telefone válido."); return; }
    setSaving(true);
    const { data: u } = await supabase.auth.getUser();
    const { data: b, error } = await (supabase as any).from("whatsapp_broadcasts").insert({ inbox_id: inboxId, name: name.trim(), message: message.trim(), created_by: u.user?.id ?? null }).select("id").single();
    if (error || !b) { setSaving(false); toast.error(error?.message ?? "Erro ao criar"); return; }
    const uniq = Array.from(new Map(rec.map((r) => [r.phone, r])).values());
    const { error: e2 } = await (supabase as any).from("whatsapp_broadcast_recipients").insert(uniq.map((r) => ({ broadcast_id: b.id, ...r })));
    setSaving(false);
    if (e2) { toast.error(e2.message); return; }
    toast.success(`Campanha criada com ${uniq.length} contato(s). Revise e clique em Iniciar.`);
    setName(""); setMessage(""); setNumbers(""); void load();
  };

  const setStatus = async (id: string, status: string) => {
    const { error } = await (supabase as any).from("whatsapp_broadcasts").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) toast.error(error.message); else void load();
  };

  return (
    <Card className="mt-6">
      <CardHeader><CardTitle className="text-sm">Disparo em massa</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-xs">
        <div className="grid gap-2 md:grid-cols-2">
          <Input placeholder="Nome da campanha" value={name} onChange={(e) => setName(e.target.value)} />
          <select value={inboxId} onChange={(e) => setInboxId(e.target.value)} className="h-9 rounded-md border bg-background px-2">
            {inboxes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <textarea placeholder="Mensagem (use {nome} para o primeiro nome)" value={message} onChange={(e) => setMessage(e.target.value)} rows={4} className="rounded-md border bg-background p-2" />
          <textarea placeholder={"Um contato por linha:\n11999998888;Maria\n21988887777;João"} value={numbers} onChange={(e) => setNumbers(e.target.value)} rows={4} className="rounded-md border bg-background p-2 font-mono" />
        </div>
        <Button size="sm" disabled={saving} onClick={create}>Criar campanha (rascunho)</Button>
        <p className="text-[10px] text-muted-foreground">Envio só entre 9h e 18h (Brasília), até 15 contatos a cada 5 minutos, com pausa de 4–10 s entre mensagens. Quem responde "sair/parar/stop" é excluído automaticamente. Use apenas com contatos que autorizaram receber mensagens. Não disponível na API oficial da Meta (exige templates aprovados).</p>
        <div className="space-y-2">
          {list.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2">
              <div>
                <div className="font-semibold">{c.name} <Badge variant="secondary">{LABEL[c.status] ?? c.status}</Badge></div>
                <div className="text-muted-foreground">{c.counts?.sent ?? 0} enviadas · {c.counts?.pending ?? 0} pendentes · {c.counts?.failed ?? 0} falhas · {c.counts?.skipped ?? 0} ignoradas</div>
              </div>
              <div className="flex gap-1">
                {(c.status === "draft" || c.status === "paused") && <Button size="sm" className="h-7 text-[10px]" onClick={() => setStatus(c.id, "running")}>Iniciar</Button>}
                {c.status === "running" && <Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => setStatus(c.id, "paused")}>Pausar</Button>}
                {c.status !== "done" && c.status !== "cancelled" && <Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={() => setStatus(c.id, "cancelled")}>Cancelar</Button>}
              </div>
            </div>
          ))}
          {!list.length && <p className="text-muted-foreground">Nenhuma campanha ainda.</p>}
        </div>
      </CardContent>
    </Card>
  );
}
