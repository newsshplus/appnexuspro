import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { computeChurnRisk } from "@/lib/churn-risk";
import { WAVES, buildCustomers, cleanPhone, withCustomerKeys, type Customer, type CustomerRow, type Segment } from "@/lib/customer-segments";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { createBroadcastDraft, filterRecipients } from "@/lib/broadcast-draft";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });
const MAX_CAMPAIGN = 300;

const waLink = (phone: string, text: string) => `https://wa.me/55${cleanPhone(phone)}?text=${encodeURIComponent(text)}`;

/** Clientes que pararam: fora do ritmo normal deles, ou por ondas de tempo sem comprar (com campanha em rascunho). */
export default function ChurnRiskPanel() {
  const { isAdmin } = useAuth();
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [mode, setMode] = useState<string>("ritmo");

  const load = useCallback(async () => {
    setLoading(true); setFailed(false);
    try { const r = await loadPurchaseRows(); setRows(r.rows); setTruncated(r.truncated); }
    catch (e: any) { setFailed(true); toast.error("Erro ao carregar pedidos: " + (e?.message || e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const clients = useMemo(() => computeChurnRisk(withCustomerKeys(rows)).slice(0, 60), [rows]);
  const customers = useMemo(() => buildCustomers(rows), [rows]);
  const wave = WAVES.find((w) => w.id === mode);
  const inWave = useMemo(() => (wave ? customers.filter(wave.match) : []), [customers, wave]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Clientes que pararam de comprar</CardTitle>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>Atualizar</Button>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {[{ id: "ritmo", label: "Fora do ritmo", n: clients.length }, ...WAVES.map((w) => ({ id: w.id, label: w.label, n: customers.filter(w.match).length }))].map((o) => (
            <Button key={o.id} size="sm" variant={mode === o.id ? "default" : "outline"} onClick={() => setMode(o.id)}>{o.label}{!loading && ` (${o.n})`}</Button>))}
        </div>
        <p className="text-sm text-muted-foreground">{wave ? `${wave.hint} Ordenado pelo valor já comprado.` : "Clientes com 3+ pedidos que estão sem comprar há mais de 1,5× o intervalo normal deles (últimos ~2,5 anos). Ordenado pelo valor já comprado."}</p>

        {loading ? <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" /></div>
          : failed ? <p className="text-sm text-destructive">Não foi possível carregar os pedidos. Clique em Atualizar para tentar de novo.</p>
          : wave ? (
            <>
              {isAdmin && inWave.length > 0 && <WaveCampaign key={wave.id} wave={wave} customers={inWave} />}
              {inWave.length === 0 && <p className="text-sm text-muted-foreground">Nenhum cliente nesta onda.</p>}
              {inWave.slice(0, 60).map((c) => (
                <Line key={c.key} name={c.name} phone={c.phone} days={c.daysSince} text={wave.message.replace("{nome}", c.name.split(" ")[0] || "")}
                  detail={`${c.orders} pedido(s) · ${brl(c.total)} · última em ${day(c.lastDate)}${c.lastProduct ? ` · ${c.lastProduct}` : ""}`} />))}
              {inWave.length > 60 && <p className="text-xs text-muted-foreground">Mostrando os 60 de maior valor, de {inWave.length}.</p>}
            </>
          ) : clients.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum cliente em risco encontrado.</p>
          : clients.map((c) => (
            <Line key={c.key} name={c.name} phone={c.phone} days={c.daysSince}
              text={`Olá ${c.name.split(" ")[0] || ""}! Tudo bem? Faz um tempo que não nos falamos e lembrei de você. Precisa repor algo ou quer ver as novidades?`}
              detail={`${c.orders} pedidos · ${brl(c.total)} · compra a cada ~${c.avgIntervalDays} dias · última em ${day(c.lastDate)}`} />))}
        {truncated && <p className="text-xs text-muted-foreground">Base muito grande: os pedidos mais antigos ficaram de fora. As compras recentes estão completas.</p>}
      </CardContent>
    </Card>
  );
}

function Line({ name, phone, days, detail, text }: { name: string; phone: string; days: number; detail: string; text: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
      <div className="min-w-0"><p className="font-medium truncate">{name}</p><p className="text-xs text-muted-foreground">{detail}</p></div>
      <div className="flex items-center gap-2"><Badge variant="destructive">{days} dias sem comprar</Badge>
        {cleanPhone(phone) && <Button size="sm" asChild><a href={waLink(phone, text)} target="_blank" rel="noreferrer">Chamar no WhatsApp</a></Button>}</div>
    </div>
  );
}

function WaveCampaign({ wave, customers }: { wave: Segment; customers: Customer[] }) {
  const [inboxes, setInboxes] = useState<{ id: string; name: string }[]>([]);
  const [inboxId, setInboxId] = useState("");
  const [message, setMessage] = useState(wave.message);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    (supabase as any).from("whatsapp_inboxes").select("id, name, provider").neq("provider", "meta_cloud_api").order("name")
      .then(({ data }: any) => { if (alive) { setInboxes(data || []); setInboxId((data || [])[0]?.id || ""); } });
    return () => { alive = false; };
  }, []);

  const create = async () => {
    if (!inboxId || !message.trim()) return void toast.error("Escolha a caixa e escreva a mensagem.");
    setBusy(true);
    try {
      const { recipients, removed } = await filterRecipients(customers.filter((c) => c.phone).map((c) => ({ phone: c.phone, name: c.name })));
      const chosen = recipients.slice(0, MAX_CAMPAIGN);
      if (!chosen.length) return void toast.error("Ninguém para enviar: sem telefone, já receberam campanha há pouco ou pediram para sair.");
      await createBroadcastDraft({ inboxId, name: `Reativação ${wave.label} · ${new Date().toLocaleDateString("pt-BR")}`, message, recipients: chosen });
      toast.success(`Rascunho criado com ${chosen.length} contato(s)${removed ? `, ${removed} retirado(s)` : ""}. Para enviar, clique em Iniciar no Disparo em massa.`);
    } catch (e: any) { toast.error("Não foi possível criar a campanha: " + (e?.message || e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-xs">
      <p className="font-semibold">Campanha para esta onda</p>
      <textarea aria-label="Mensagem da campanha" value={message} onChange={(e) => setMessage(e.target.value)} rows={3} className="w-full rounded-md border bg-background p-2" />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Caixa de envio" value={inboxId} onChange={(e) => setInboxId(e.target.value)} className="h-9 rounded-md border bg-background px-2">
          {inboxes.length === 0 && <option value="">Nenhuma caixa não oficial</option>}
          {inboxes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <Button size="sm" onClick={() => void create()} disabled={busy || !inboxId}>{busy ? "Criando…" : "Criar rascunho"}</Button>
      </div>
      <p className="text-muted-foreground">Nada é enviado agora. Entram até {MAX_CAMPAIGN} clientes de maior valor, sem quem pediu para sair e sem quem recebeu campanha nos últimos 15 dias.</p>
    </div>
  );
}
