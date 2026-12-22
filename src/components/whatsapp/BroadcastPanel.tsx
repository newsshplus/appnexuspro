import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { createBroadcastDraft, filterRecipients, type Recipient } from "@/lib/broadcast-draft";
import { buildCustomers, campaignSegments } from "@/lib/customer-segments";
import { UF_GRID, normalizeUf } from "@/lib/customer-regions";
import BroadcastResult from "./BroadcastResult";
import { joinAb, splitAb } from "../../../supabase/functions/_shared/broadcast-ab";
import { loadPurchaseRows } from "@/lib/purchase-rows";

type Inbox = { id: string; name: string };
type Campaign = { id: string; name: string; status: string; inbox_id: string; message: string; counts?: Record<string, number> };

const SEGMENT_OPTIONS = [...campaignSegments([]).map((s) => ({ id: s.id, label: s.label })), { id: "propostas", label: "Orçamento enviado e não pago (3 a 30 dias)" }];
const MAX_SEGMENT = 300;
const QUOTE_MESSAGE = "Olá {nome}! Ainda tem interesse no orçamento que enviamos? Se algo travou, me conta que eu ajudo. Se não quiser receber mensagens, responda SAIR.";

/** Contatos e mensagem sugerida do segmento, do maior valor para o menor. */
async function loadSegment(id: string, uf = ""): Promise<{ list: Recipient[]; message: string }> {
  if (id === "propostas") {
    const db = supabase as any, ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
    const { data, error } = await db.from("pdv_orders").select("id,customer_name,customer_phone,total_value").in("status", ["sent", "awaiting_payment"])
      .gte("created_at", ago(30)).lte("created_at", ago(3)).order("total_value", { ascending: false }).limit(1000);
    if (error) throw error;
    // Quem já recebeu a cobrança automática fica de fora.
    const { data: chased } = await db.from("pdv_quote_chases").select("order_id").gte("sent_at", ago(40)).limit(1000);
    const done = new Set((chased || []).map((c: any) => c.order_id));
    return { message: QUOTE_MESSAGE, list: (data || []).filter((o: any) => o.customer_phone && !done.has(o.id)).map((o: any) => ({ phone: o.customer_phone, name: o.customer_name || null })) };
  }
  const all = buildCustomers((await loadPurchaseRows()).rows);
  const seg = campaignSegments(all).find((s) => s.id === id)!;
  return { message: seg.message, list: all.filter((c) => c.phone && seg.match(c) && (!uf || normalizeUf(c.state) === uf)).map((c) => ({ phone: c.phone, name: c.name })) };
}

const LABEL: Record<string, string> = { draft: "Rascunho", running: "Enviando", paused: "Pausada", done: "Concluída", cancelled: "Cancelada" };

/** Disparo em massa cauteloso: horário comercial, poucos envios por rodada, respeita quem pediu para sair. */
export default function BroadcastPanel({ inboxes }: { inboxes: Inbox[] }) {
  const [list, setList] = useState<Campaign[]>([]);
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState("");
  const [inboxId, setInboxId] = useState(inboxes[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const [messageB, setMessageB] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [numbers, setNumbers] = useState("");
  const [saving, setSaving] = useState(false);
  const [segBusy, setSegBusy] = useState(false);
  const [segUf, setSegUf] = useState("");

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
    const uniq = Array.from(new Map(rec.map((r) => [r.phone, r])).values());
    try { await createBroadcastDraft({ inboxId, name, message: joinAb(message, messageB), recipients: uniq }); }
    catch (e: any) { toast.error(e?.message ?? "Erro ao criar"); return; }
    finally { setSaving(false); }
    toast.success(`Campanha criada com ${uniq.length} contato(s). Revise e clique em Iniciar.`);
    setName(""); setMessage(""); setMessageB(""); setNumbers(""); void load();
  };

  const fillSegment = async (id: string) => {
    if (!id) return;
    if (id === "propostas" && segUf) { toast.error("Orçamentos não têm estado. Escolha \"Todos os estados\" para este segmento."); return; }
    setSegBusy(true);
    try {
      const seg = await loadSegment(id, segUf);
      const { recipients, removed } = await filterRecipients(seg.list);
      const chosen = recipients.slice(0, MAX_SEGMENT);
      setNumbers(chosen.map((r) => `${r.phone};${(r.name || "").replace(/[;,\t\r\n]/g, " ")}`).join("\n"));
      setMessage((m) => m.trim() || seg.message);
      setName((n) => n.trim() || `${SEGMENT_OPTIONS.find((s) => s.id === id)?.label}${segUf ? ` · ${segUf}` : ""} · ${new Date().toLocaleDateString("pt-BR")}`);
      if (chosen.length) toast.success(`${chosen.length} contato(s) carregado(s)${removed ? `; ${removed} retirado(s) por repetição, descanso de 15 dias ou pedido de saída` : ""}.`);
      else toast.info("Nenhum contato disponível neste segmento agora.");
    } catch (e: any) { toast.error("Não foi possível carregar o segmento: " + (e?.message || e)); }
    finally { setSegBusy(false); }
  };

  const setStatus = async (id: string, status: string) => {
    const { error } = await (supabase as any).from("whatsapp_broadcasts").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) toast.error(error.message); else void load();
  };

  return (
    <Card className="mt-6">
      <CardHeader><CardTitle className="text-sm">Disparo em massa</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-xs">
        <label className="flex flex-wrap items-center gap-2">Preencher com um segmento:
          <select defaultValue="" disabled={segBusy} onChange={(e) => { const v = e.target.value; e.target.value = ""; void fillSegment(v); }} className="h-9 max-w-full rounded-md border bg-background px-2">
            <option value="">{segBusy ? "Carregando…" : "Escolher…"}</option>
            {SEGMENT_OPTIONS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select aria-label="Estado do cliente" value={segUf} disabled={segBusy} onChange={(e) => setSegUf(e.target.value)} className="h-9 rounded-md border bg-background px-2">
            <option value="">Todos os estados</option>
            {Object.keys(UF_GRID).sort().map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <div className="grid gap-2 md:grid-cols-2">
          <Input placeholder="Nome da campanha" value={name} onChange={(e) => setName(e.target.value)} />
          <select value={inboxId} onChange={(e) => setInboxId(e.target.value)} className="h-9 rounded-md border bg-background px-2">
            {inboxes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <textarea placeholder="Mensagem (use {nome} para o primeiro nome)" value={message} onChange={(e) => setMessage(e.target.value)} rows={4} className="rounded-md border bg-background p-2" />
          <textarea placeholder="Versão B (opcional): metade dos contatos recebe esta, para você comparar qual traz mais respostas" value={messageB} onChange={(e) => setMessageB(e.target.value)} rows={4} className="rounded-md border bg-background p-2" />
          <textarea placeholder={"Um contato por linha:\n11999998888;Maria\n21988887777;João"} value={numbers} onChange={(e) => setNumbers(e.target.value)} rows={4} className="rounded-md border bg-background p-2 font-mono" />
        </div>
        <Button size="sm" disabled={saving} onClick={create}>Criar campanha (rascunho)</Button>
        <p className="text-[10px] text-muted-foreground">Envio só entre 9h e 18h (Brasília), até 15 contatos a cada 5 minutos, com pausa de 4–10 s entre mensagens. Quem responde "sair/parar/stop" é excluído automaticamente. Use apenas com contatos que autorizaram receber mensagens. Não disponível na API oficial da Meta (exige templates aprovados).</p>
        <div className="space-y-2">
          {list.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2">
              <div>
                <div className="font-semibold">{c.name} <Badge variant="secondary">{LABEL[c.status] ?? c.status}</Badge>{splitAb(c.message).b && <Badge variant="outline" className="ml-1">Teste A/B</Badge>}</div>
                <div className="text-muted-foreground">{c.counts?.sent ?? 0} enviadas · {c.counts?.pending ?? 0} pendentes · {c.counts?.failed ?? 0} falhas · {c.counts?.skipped ?? 0} ignoradas</div>
              </div>
              <div className="flex gap-1">
                {(c.counts?.sent ?? 0) > 0 && <Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => setResult(result === c.id ? null : c.id)}>{result === c.id ? "Fechar" : "Resultado"}</Button>}
                {(c.status === "draft" || c.status === "paused") && <Button size="sm" className="h-7 text-[10px]" onClick={() => setStatus(c.id, "running")}>Iniciar</Button>}
                {c.status === "running" && <Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => setStatus(c.id, "paused")}>Pausar</Button>}
                {c.status !== "done" && c.status !== "cancelled" && <Button size="sm" variant="ghost" className="h-7 text-[10px]" onClick={() => setStatus(c.id, "cancelled")}>Cancelar</Button>}
              </div>
              {result === c.id && <BroadcastResult id={c.id} message={c.message} />}
            </div>
          ))}
          {!list.length && <p className="text-muted-foreground">Nenhuma campanha ainda.</p>}
        </div>
      </CardContent>
    </Card>
  );
}
