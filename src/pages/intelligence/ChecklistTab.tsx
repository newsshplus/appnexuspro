import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ClipboardList, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { supabase } from "@/integrations/supabase/client";
import { CHECKS, checkReport, type Check, type Mark, type Marks, type Probe } from "@/lib/intelligence/checklist";
import { Empty, Loading } from "./shared";

const db = supabase as any, NONE: Marks = {};
const parse = (v: unknown): any => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } }, size = (v: any): number => (Array.isArray(v) ? v.length : Array.isArray(v?.transportadoras) ? v.transportadoras.length : 0);
/** Só olha se as chaves existem: o valor de uma credencial nunca é lido aqui. */
async function probe(): Promise<Probe> {
  const must = async (q: PromiseLike<any>) => { const r = await q; if (r.error) throw r.error; return r; }, soft = async (q: PromiseLike<any>) => { try { const r = await q; return r.error ? { data: [], count: 0 } : r; } catch { return { data: [], count: 0 }; } };
  const [keys, open, hours, alerts, sellers, order, sent] = await Promise.all([
    must(db.from("system_settings").select("key").in("key", ["ga4_service_account_json", "ga4_property_id", "cnpja_api_key", "lucro_custos", "caixa_config"]).not("value", "is", null).neq("value", "")),
    must(db.from("system_settings").select("key,value").in("key", ["chatbot_faq", "carrier_tracking_config", "customer_app_config", "daily_digest_config", "magento_carts_status"])),
    soft(db.from("crm_business_hours").select("weekday").eq("is_open", true)), soft(db.from("alert_rules").select("id").eq("ativo", true)), soft(db.from("seller_assignments").select("user_id")),
    soft(db.from("magento_orders").select("order_date").order("order_date", { ascending: false }).limit(1)), soft(db.from("whatsapp_messages").select("id").eq("direction", "out").not("sent_by", "is", null).limit(1)) ]);
  const v = new Map<string, any>((open.data || []).map((x: any) => [x.key, parse(x.value)])), carts = v.get("magento_carts_status"), digest = v.get("daily_digest_config");
  return { keys: new Set((keys.data || []).map((k: any) => k.key)), faq: size(v.get("chatbot_faq")), carriers: size(v.get("carrier_tracking_config")), hours: hours.data?.length || 0, cartHours: Number(digest?.cart_recovery_hours) || 0, cartsAt: carts?.at || "", cartsError: carts?.error || "", alertsOn: alerts.data?.length || 0, sellers: new Set((sellers.data || []).map((x: any) => x.user_id)).size, ordersAt: order.data?.[0]?.order_date || "", sentMsgs: sent.data?.length || 0, appOn: !!v.get("customer_app_config")?.enabled };
}

/** Lista do que falta configurar e testar, com o que o sistema consegue conferir sozinho. */
export default function ChecklistTab() {
  const navigate = useNavigate(), saved = useSavedConfig<Marks>("testes_pendencias", NONE), auto = useQuery({ queryKey: ["checklist-probe"], staleTime: 60_000, retry: 1, queryFn: probe }), [all, setAll] = useState(false), [busy, setBusy] = useState(""), [notes, setNotes] = useState<Record<string, string>>({});
  if (saved.loading || auto.isLoading) return <Loading />;
  if (saved.failed) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler o que já foi testado. Recarregue a página.</Empty></div>;
  const now = Date.now(), marks = saved.value, done = CHECKS.filter((c) => marks[c.id]?.s === "ok").length, bad = CHECKS.filter((c) => marks[c.id]?.s === "erro").length;
  const set = async (id: string, m: Mark | null) => { setBusy(id); try { await saved.save((cur) => { const next = { ...cur }; if (m) next[id] = m; else delete next[id]; return next; }); } catch { toast.error("Não foi possível salvar."); } finally { setBusy(""); } };
  const copy = async () => { try { await navigator.clipboard.writeText(checkReport(marks, auto.data)); toast.success("Lista copiada."); } catch { toast.error("Não foi possível copiar."); } };
  const row = (c: Check) => { const m = marks[c.id], a = auto.data && c.auto?.(auto.data, now); return (
    <div key={c.id} className="space-y-1.5 py-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{c.title}</b><span className={`shrink-0 font-semibold ${m?.s === "ok" ? "text-emerald-600" : m ? "text-rose-600" : "text-muted-foreground"}`}>{m?.s === "ok" ? "Certo" : m ? "Com problema" : c.kind === "fazer" ? "Fazer" : "Testar"}</span></div>
      <p className="break-words">{c.how}</p>{a && <p className={`break-words ${a.ok ? "text-emerald-600" : "text-amber-600"}`}>O sistema vê: {a.text}</p>}
      <div className="flex flex-wrap gap-1.5">{c.to && <Button size="sm" variant="outline" className="h-8" onClick={() => navigate(c.to!)}>Abrir</Button>}{m ? <Button size="sm" variant="outline" className="h-8" disabled={busy === c.id} onClick={() => void set(c.id, null)}>Desmarcar</Button> : <><Button size="sm" className="h-8" disabled={busy === c.id} onClick={() => void set(c.id, { s: "ok", at: new Date().toISOString() })}>Certo</Button><Button size="sm" variant="outline" className="h-8" disabled={busy === c.id} onClick={() => void set(c.id, { s: "erro", at: new Date().toISOString() })}>Deu problema</Button></>}</div>
      {m?.s === "erro" && <div className="flex gap-1.5"><input aria-label={`O que aconteceu em ${c.title}`} maxLength={300} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-base sm:text-sm" placeholder="O que aconteceu? Sem senha nem dado de cliente" value={notes[c.id] ?? m.note ?? ""} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} /><Button size="sm" className="h-9" disabled={busy === c.id} onClick={() => void set(c.id, { ...m, note: (notes[c.id] ?? m.note ?? "").trim() })}>Salvar</Button></div>}</div>); };
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><ClipboardList className="h-5 w-5 text-primary" /> Testes e pendências</h2><p className="text-muted-foreground">Tudo o que falta configurar e testar com os seus dados reais. Marque conforme fizer e copie a lista para mandar o resultado.</p></div>
      <div className="flex flex-wrap items-center gap-2"><Button size="sm" onClick={() => void copy()}><Copy className="mr-1 h-3.5 w-3.5" />Copiar lista</Button><Button size="sm" variant="outline" onClick={() => setAll(!all)}>{all ? "Esconder o que está certo" : "Mostrar o que está certo"}</Button><span className="font-semibold">{done} de {CHECKS.length} certos{bad > 0 && `, ${bad} com problema`}</span></div>
      {auto.isError && <p className="text-amber-600">Não foi possível conferir as configurações sozinho agora. <button type="button" className="underline" onClick={() => void auto.refetch()}>Tentar de novo</button></p>}
      {[...new Set(CHECKS.map((c) => c.group))].map((g) => { const l = CHECKS.filter((c) => c.group === g && (all || marks[c.id]?.s !== "ok")); return l.length > 0 && <Card key={g} className="divide-y px-3"><h3 className="py-3 text-sm font-black">{g} ({l.length})</h3>{l.map(row)}</Card>; })}
    </div>);
}
