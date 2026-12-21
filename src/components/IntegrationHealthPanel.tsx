import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, RefreshCw } from "lucide-react";

type Level = "ok" | "warn" | "bad";
type Item = { label: string; detail: string; level: Level };
const db = supabase as any;

const SYNC_LABELS: Record<string, string> = { magento_orders: "Pedidos do Magento", magento_sync: "Produtos/estoque do Magento", freight_sheet: "Planilha de fretes", sales_sheet: "Planilha de vendas" };
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} dia(s)`;
};
const dot = (l: Level) => (l === "ok" ? "bg-emerald-500" : l === "warn" ? "bg-amber-500" : "bg-red-500");

/** Visão única do que está em dia e do que parou: sincronizações, caixas de WhatsApp, linhas SIP e lista de espera. Só lê. */
export default function IntegrationHealthPanel() {
  const [groups, setGroups] = useState<{ title: string; items: Item[] }[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const out: { title: string; items: Item[] }[] = [];
    try {
      const { data } = await db.from("system_settings").select("key,value").like("key", "sync_guard_%_last_at");
      const items: Item[] = (data || []).map((r: any) => {
        const k = String(r.key).replace(/^sync_guard_/, "").replace(/_last_at$/, "");
        const base = Object.keys(SYNC_LABELS).find((b) => k === b || k.startsWith(b + "_"));
        const mins = (Date.now() - Date.parse(r.value)) / 60000;
        return { label: SYNC_LABELS[base || ""] || k, detail: r.value ? ago(r.value) : "nunca", level: !r.value ? "bad" : mins > 24 * 60 ? "bad" : mins > 6 * 60 ? "warn" : "ok" } as Item;
      });
      out.push({ title: "Sincronizações", items: items.length ? items : [{ label: "Sem registros de sincronização", detail: "ainda não rodou", level: "warn" }] });
    } catch { out.push({ title: "Sincronizações", items: [{ label: "Não foi possível ler", detail: "", level: "warn" }] }); }
    try {
      const { data } = await db.from("whatsapp_inboxes").select("name,status,provider");
      out.push({ title: "Caixas de WhatsApp", items: (data || []).map((i: any) => ({ label: i.name, detail: i.status || "sem status", level: !i.status || i.status === "connected" ? "ok" : "bad" })) });
    } catch { /* sem acesso */ }
    try {
      const { data } = await db.from("nexuspro_telephony_sip_accounts").select("account_label,extension,status,is_enabled");
      out.push({ title: "Linhas de telefonia SIP", items: (data || []).map((a: any) => ({ label: `${a.account_label} · ${a.extension}`, detail: a.is_enabled ? a.status : "desativada", level: a.is_enabled && a.status === "ready" ? "ok" : a.is_enabled ? "bad" : "warn" })) });
    } catch { /* sem acesso */ }
    try {
      const { count } = await db.from("whatsapp_product_waitlist").select("id", { count: "exact", head: true }).eq("status", "waiting");
      out.push({ title: "Filas", items: [{ label: "Clientes na lista de espera de produto", detail: String(count ?? 0), level: "ok" }] });
    } catch { /* tabela ainda não criada */ }
    setGroups(out);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Saúde das integrações</CardTitle>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}</Button>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        {groups.map((g) => (
          <div key={g.title} className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.title}</p>
            {g.items.length === 0 ? <p className="text-sm text-muted-foreground">Nada configurado.</p> : g.items.map((i, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
                <span className="flex items-center gap-2 min-w-0"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot(i.level)}`} /><span className="truncate">{i.label}</span></span>
                <Badge variant={i.level === "bad" ? "destructive" : "secondary"}>{i.detail}</Badge>
              </div>))}
          </div>))}
      </CardContent>
    </Card>
  );
}
