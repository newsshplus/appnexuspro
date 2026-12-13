import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarDays, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type SlaRow = {
  id: string; contact_id: string; conversation_id: string; inbox_id: string;
  owner_user_id: string | null; status: string; started_at: string; due_at: string;
  pooled_at: string | null; claimed_by: string | null; claimed_at: string | null;
};
type ContactRow = { id: string; full_name: string; phone: string | null; assigned_to: string | null };
type BusinessHour = { weekday: number; is_open: boolean; opens_at: string; closes_at: string };
type Holiday = { holiday_date: string; label: string };
const DAYS = ["Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado", "Domingo"];
const db = supabase as any;
const fmt = (value: string | null) => value ? new Date(value).toLocaleString("pt-PT") : "—";

export default function CrmBolsaoPanel() {
  const { user, isAdmin } = useAuth();
  const [rows, setRows] = useState<SlaRow[]>([]);
  const [contacts, setContacts] = useState<Record<string, ContactRow>>({});
  const [hours, setHours] = useState<BusinessHour[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [slaMinutes, setSlaMinutes] = useState("30");
  const [timezone, setTimezone] = useState("Europe/Lisbon");
  const [holidayDate, setHolidayDate] = useState("");
  const [holidayLabel, setHolidayLabel] = useState("");
  const [events, setEvents] = useState<any[]>([]);
  const [sellerNames, setSellerNames] = useState<Record<string, string>>({});
  const [recoveredWonCount, setRecoveredWonCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [poolResult, eventResult, settingsResult, hoursResult, holidaysResult] = await Promise.all([
        db.from("crm_response_sla").select("*").eq("status", "pool").order("pooled_at", { ascending: true }).limit(200),
        db.from("crm_response_sla_events").select("sla_id, contact_id, conversation_id, event_type, actor_user_id, previous_owner_id, new_owner_id, occurred_at, details").order("occurred_at", { ascending: false }).limit(1000),
        db.from("crm_business_settings").select("timezone, response_sla_minutes").eq("id", 1).maybeSingle(),
        db.from("crm_business_hours").select("weekday, is_open, opens_at, closes_at").order("weekday"),
        db.from("crm_business_holidays").select("holiday_date, label").order("holiday_date"),
      ]);
      if (poolResult.error) throw poolResult.error;
      if (eventResult.error) throw eventResult.error;
      setRows((poolResult.data ?? []) as SlaRow[]);
      setEvents(eventResult.data ?? []);
      if (settingsResult.error) throw settingsResult.error;
      if (settingsResult.data) {
        setSlaMinutes(String(settingsResult.data.response_sla_minutes));
        setTimezone(settingsResult.data.timezone);
      }
      if (hoursResult.error) throw hoursResult.error;
      setHours((hoursResult.data ?? []) as BusinessHour[]);
      if (holidaysResult.error) throw holidaysResult.error;
      setHolidays((holidaysResult.data ?? []) as Holiday[]);
      const ids = [...new Set([
        ...(poolResult.data ?? []).map((r: SlaRow) => r.contact_id),
        ...(eventResult.data ?? []).map((e: any) => e.contact_id),
      ])];
      if (ids.length) {
        const { data, error } = await db.from("crm_contacts").select("id, full_name, phone, assigned_to").in("id", ids);
        if (error) throw error;
        setContacts(Object.fromEntries((data ?? []).map((c: ContactRow) => [c.id, c])));
      } else setContacts({});
      const { data: sellerData } = await db.from("seller_assignments").select("user_id, seller_name");
      setSellerNames(Object.fromEntries((sellerData ?? []).map((s: any) => [s.user_id, s.seller_name])));
      const recoveredIds = [...new Set((eventResult.data ?? []).filter((e: any) => e.event_type === "claimed").map((e: any) => e.contact_id))];
      if (recoveredIds.length) {
        const { data: wonData, error: wonError } = await db.from("crm_opportunities").select("id").in("contact_id", recoveredIds).eq("stage", "won");
        if (!wonError) setRecoveredWonCount(wonData?.length ?? 0);
      } else setRecoveredWonCount(0);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar o bolsão.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const claim = async (row: SlaRow) => {
    if (!user || busyId) return;
    setBusyId(row.id);
    try {
      const { error } = await db.rpc("crm_claim_bolsao_contact", { _sla_id: row.id });
      if (error) throw error;
      toast.success("Lead assumido. A carteira e o histórico foram actualizados.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível assumir o lead.");
      await load();
    } finally { setBusyId(null); }
  };

  const saveSettings = async () => {
    const minutes = Number(slaMinutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240 || !timezone.trim()) {
      toast.error("Indique um prazo entre 1 e 240 minutos e um fuso horário válido.");
      return;
    }
    setSavingSettings(true);
    try {
      const { error } = await db.from("crm_business_settings").upsert({
        id: 1, response_sla_minutes: minutes, timezone: timezone.trim(), updated_at: new Date().toISOString(), updated_by: user?.id,
      });
      if (error) throw error;
      toast.success("Configuração do prazo guardada.");
      await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível guardar."); }
    finally { setSavingSettings(false); }
  };

  const saveHour = async (hour: BusinessHour) => {
    try {
      const { error } = await db.from("crm_business_hours").upsert(hour);
      if (error) throw error;
      toast.success("Horário actualizado.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível guardar o horário."); }
  };

  const addHoliday = async () => {
    if (!holidayDate || !holidayLabel.trim()) return;
    try {
      const { error } = await db.from("crm_business_holidays").insert({ holiday_date: holidayDate, label: holidayLabel.trim(), created_by: user?.id });
      if (error) throw error;
      setHolidayDate(""); setHolidayLabel("");
      toast.success("Feriado adicionado. O relógio do SLA vai respeitar esta data.");
      await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível adicionar o feriado."); }
  };

  const removeHoliday = async (date: string) => {
    const { error } = await db.from("crm_business_holidays").delete().eq("holiday_date", date);
    if (error) toast.error(error.message); else await load();
  };

  const pooled = events.filter(e => e.event_type === "pooled");
  const claimed = events.filter(e => e.event_type === "claimed");
  const responded = events.filter(e => e.event_type === "human_response");
  const ownerName = (id: string | null) => id ? (id === user?.id ? "A si" : sellerNames[id] || id.slice(0, 8) + "…") : "Sem responsável";
  const eventLabel: Record<string, string> = { pooled: "Lead perdido por falta de resposta", claimed: "Lead recuperado", human_response: "Resposta humana registada", timer_started: "Contagem de resposta iniciada", cancelled: "Contagem cancelada" };

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-semibold">Bolsão de atendimento</h2><p className="text-sm text-muted-foreground">Leads sem resposta humana dentro do prazo comercial, prontos para recuperação.</p></div>
      <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Actualizar</Button>
    </div>
    <div className="grid gap-3 sm:grid-cols-5">
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Disponíveis agora</p><p className="text-2xl font-semibold">{rows.length}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Encaminhados ao bolsão</p><p className="text-2xl font-semibold">{pooled.length}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Recuperados</p><p className="text-2xl font-semibold">{claimed.length}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Resposta humana registada</p><p className="text-2xl font-semibold">{responded.length}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Vendas após recuperação</p><p className="text-2xl font-semibold">{recoveredWonCount}</p></CardContent></Card>
    </div>

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Users className="h-4 w-4" />Leads disponíveis</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {loading ? <p className="py-6 text-center text-sm text-muted-foreground">A carregar...</p> :
          rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Não existem leads no bolsão neste momento.</p> :
          rows.map(row => {
            const contact = contacts[row.contact_id];
            return <div key={row.id} className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2"><p className="font-medium">{contact?.full_name || "Cliente WhatsApp"}</p><Badge variant="secondary">Sem resposta humana</Badge></div>
                <p className="text-sm text-muted-foreground">{contact?.phone || "Telefone não disponível"}</p>
                <p className="text-xs text-muted-foreground">Responsável anterior: {ownerName(row.owner_user_id)} · No bolsão desde {fmt(row.pooled_at)}</p>
                <p className="text-xs text-muted-foreground">Prazo inicial: {fmt(row.due_at)}</p>
              </div>
              <Button onClick={() => void claim(row)} disabled={busyId !== null} className="shrink-0">{busyId === row.id ? "A assumir..." : "Assumir lead"}</Button>
            </div>;
          })}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle className="text-base">Relatório de perdas e recuperações</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {events.filter(e => ["pooled", "claimed", "human_response"].includes(e.event_type)).slice(0, 20).map((event: any, index: number) => {
          const contact = contacts[event.contact_id];
          return <div key={event.sla_id + event.event_type + event.occurred_at + index} className="flex flex-col gap-1 border-b border-border py-2 last:border-0 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="text-sm font-medium">{contact?.full_name || "Cliente WhatsApp"} · {eventLabel[event.event_type] || event.event_type}</p>
              <p className="text-xs text-muted-foreground">Responsável anterior: {ownerName(event.previous_owner_id)} · Novo responsável: {ownerName(event.new_owner_id)}</p></div>
            <span className="text-xs text-muted-foreground">{fmt(event.occurred_at)}</span>
          </div>;
        })}
        {events.filter(e => ["pooled", "claimed", "human_response"].includes(e.event_type)).length === 0 && <p className="text-sm text-muted-foreground">Ainda não existem perdas ou recuperações registadas.</p>}
      </CardContent>
    </Card>

    {isAdmin && <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" />Regras e horário comercial</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-[160px_1fr_auto]">
          <div><label className="mb-1 block text-xs text-muted-foreground">Prazo de resposta (minutos)</label><Input type="number" min="1" max="240" value={slaMinutes} onChange={e => setSlaMinutes(e.target.value)} /></div>
          <div><label className="mb-1 block text-xs text-muted-foreground">Fuso horário IANA</label><Input value={timezone} onChange={e => setTimezone(e.target.value)} placeholder="Europe/Lisbon" /></div>
          <div className="flex items-end"><Button onClick={() => void saveSettings()} disabled={savingSettings}>{savingSettings ? "A guardar..." : "Guardar regras"}</Button></div>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Dias e horários</p>
          {DAYS.map((day, index) => {
            const value = hours.find(h => h.weekday === index + 1) ?? { weekday: index + 1, is_open: index < 5, opens_at: "09:00:00", closes_at: "18:00:00" };
            return <div key={day} className="grid items-center gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_120px_120px_120px_auto]">
              <span className="text-sm">{day}</span>
              <Select value={value.is_open ? "open" : "closed"} onValueChange={v => setHours(prev => [...prev.filter(h => h.weekday !== value.weekday), { ...value, is_open: v === "open" }].sort((a,b) => a.weekday-b.weekday))}>
                <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="open">Aberto</SelectItem><SelectItem value="closed">Fechado</SelectItem></SelectContent>
              </Select>
              <Input type="time" value={value.opens_at.slice(0,5)} onChange={e => setHours(prev => [...prev.filter(h => h.weekday !== value.weekday), { ...value, opens_at: e.target.value }].sort((a,b) => a.weekday-b.weekday))} />
              <Input type="time" value={value.closes_at.slice(0,5)} onChange={e => setHours(prev => [...prev.filter(h => h.weekday !== value.weekday), { ...value, closes_at: e.target.value }].sort((a,b) => a.weekday-b.weekday))} />
              <Button size="sm" variant="outline" onClick={() => void saveHour({ ...value, opens_at: value.opens_at.slice(0,5), closes_at: value.closes_at.slice(0,5) })}>Guardar</Button>
            </div>;
          })}
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium flex items-center gap-2"><CalendarDays className="h-4 w-4" />Feriados e dias sem expediente</p>
          <div className="grid gap-2 sm:grid-cols-[180px_1fr_auto]"><Input type="date" value={holidayDate} onChange={e => setHolidayDate(e.target.value)} /><Input value={holidayLabel} onChange={e => setHolidayLabel(e.target.value)} placeholder="Nome do feriado" /><Button onClick={() => void addHoliday()} disabled={!holidayDate || !holidayLabel.trim()}>Adicionar</Button></div>
          {holidays.map(h => <div key={h.holiday_date} className="flex items-center justify-between gap-2 text-sm"><span>{new Date(h.holiday_date + "T12:00:00").toLocaleDateString("pt-PT")} · {h.label}</span><Button size="sm" variant="ghost" onClick={() => void removeHoliday(h.holiday_date)}>Remover</Button></div>)}
        </div>
        <p className="flex items-start gap-2 text-xs text-muted-foreground"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />Mensagens automáticas não contam como primeira resposta. O relógio só termina quando uma pessoa autorizada envia uma mensagem. Fora do horário, fins de semana e feriados, o tempo fica suspenso.</p>
      </CardContent>
    </Card>}
  </div>;
}
