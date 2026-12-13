import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarDays, Clock3, RefreshCw, Settings2, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type ContactSummary = {
  id: string;
  full_name: string;
  phone: string | null;
  company: string | null;
  assigned_to: string | null;
};
type QueueItem = {
  id: string;
  contact_id: string;
  conversation_id: string;
  inbox_id: string;
  owner_user_id: string | null;
  started_at: string;
  due_at: string;
  pooled_at: string | null;
  status: string;
};
type BusinessHour = { weekday: number; is_open: boolean; opens_at: string; closes_at: string };
type Holiday = { holiday_date: string; label: string };
type SlaEvent = { id: string; sla_id: string; contact_id: string; event_type: string; previous_owner_id: string | null; new_owner_id: string | null; occurred_at: string };
type WonOpportunity = { contact_id: string; stage: string; updated_at: string };

const WEEKDAYS = [
  { value: 1, label: "Segunda-feira" },
  { value: 2, label: "Terça-feira" },
  { value: 3, label: "Quarta-feira" },
  { value: 4, label: "Quinta-feira" },
  { value: 5, label: "Sexta-feira" },
  { value: 6, label: "Sábado" },
  { value: 7, label: "Domingo" },
];

export default function CrmBolsaoPanel({
  contacts,
  onChanged,
}: {
  contacts: ContactSummary[];
  onChanged: () => void | Promise<void>;
}) {
  const { user, isAdmin, sellerAssignment } = useAuth();
  const crmDb = supabase as any;
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [slaEvents, setSlaEvents] = useState<SlaEvent[]>([]);
  const [wonOpportunities, setWonOpportunities] = useState<WonOpportunity[]>([]);
  const [sellerNames, setSellerNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [timezone, setTimezone] = useState("Europe/Lisbon");
  const [slaMinutes, setSlaMinutes] = useState("30");
  const [schedulerEnabled, setSchedulerEnabled] = useState(false);
  const [schedulerLastRun, setSchedulerLastRun] = useState<string | null>(null);
  const [schedulerLastCount, setSchedulerLastCount] = useState(0);
  const [hours, setHours] = useState<BusinessHour[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [holidayDate, setHolidayDate] = useState("");
  const [holidayLabel, setHolidayLabel] = useState("");

  const contactById = useMemo(() => new Map(contacts.map(contact => [contact.id, contact])), [contacts]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [queueResult, eventResult, opportunityResult, sellerResult] = await Promise.all([
        crmDb.from("crm_response_sla")
          .select("id, contact_id, conversation_id, inbox_id, owner_user_id, started_at, due_at, pooled_at, status")
          .in("status", ["pool", "waiting", "claimed"])
          .order("pooled_at", { ascending: false })
          .limit(200),
        crmDb.from("crm_response_sla_events")
          .select("id, sla_id, contact_id, event_type, previous_owner_id, new_owner_id, occurred_at")
          .in("event_type", ["timer_started", "pooled", "claimed"])
          .order("occurred_at", { ascending: false })
          .limit(1000),
        crmDb.from("crm_opportunities").select("contact_id, stage, updated_at").eq("stage", "won").limit(1000),
        isAdmin ? crmDb.from("seller_assignments").select("user_id, seller_name") : Promise.resolve({ data: [], error: null }),
      ]);
      if (queueResult.error) throw queueResult.error;
      if (eventResult.error) throw eventResult.error;
      if (opportunityResult.error) throw opportunityResult.error;
      setQueue(((queueResult.data ?? []) as QueueItem[]).filter(item => item.status === 'pool' || new Date(item.due_at).getTime() <= Date.now()));
      setSlaEvents((eventResult.data ?? []) as SlaEvent[]);
      setWonOpportunities((opportunityResult.data ?? []) as WonOpportunity[]);
      if (isAdmin) {
        const names: Record<string, string> = {};
        (sellerResult.data ?? []).forEach((seller: { user_id: string; seller_name: string }) => { names[seller.user_id] = seller.seller_name; });
        setSellerNames(names);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar o bolsão.");
    } finally { setLoading(false); }
  }, [isAdmin]);

  const loadBusinessConfig = useCallback(async () => {
    const [settings, hoursResult, holidaysResult] = await Promise.all([
      crmDb.from("crm_business_settings").select("timezone, response_sla_minutes, scheduler_enabled, scheduler_last_run_at, scheduler_last_processed_count").eq("id", 1).maybeSingle(),
      crmDb.from("crm_business_hours").select("weekday, is_open, opens_at, closes_at").order("weekday"),
      crmDb.from("crm_business_holidays").select("holiday_date, label").order("holiday_date"),
    ]);
    if (settings.error || hoursResult.error || holidaysResult.error) {
      toast.error("Não foi possível carregar a configuração do horário comercial.");
      return;
    }
    if (settings.data) {
      setTimezone(settings.data.timezone || "Europe/Lisbon");
      setSlaMinutes(String(settings.data.response_sla_minutes ?? 30));
      setSchedulerEnabled(Boolean(settings.data.scheduler_enabled));
      setSchedulerLastRun(settings.data.scheduler_last_run_at ?? null);
      setSchedulerLastCount(Number(settings.data.scheduler_last_processed_count ?? 0));
    }
    if (isAdmin) {
      setHours((hoursResult.data ?? []) as BusinessHour[]);
      setHolidays((holidaysResult.data ?? []) as Holiday[]);
    }
  }, [isAdmin]);

  useEffect(() => { void loadQueue(); }, [loadQueue]);
  useEffect(() => { void loadBusinessConfig(); }, [loadBusinessConfig]);

  const ownerLabel = (ownerId: string | null) => {
    if (!ownerId) return "Sem responsável";
    if (ownerId === user?.id) return "Você";
    return isAdmin ? (sellerNames[ownerId] || "Vendedor") : "Outro vendedor";
  };
  const formatDuration = (start: string | undefined, end: string) => {
    if (!start) return "Não disponível";
    const minutes = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000));
    if (minutes < 60) return `${minutes} min`;
    const hoursCount = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${hoursCount} h ${rest} min` : `${hoursCount} h`;
  };
  const reportRows = useMemo(() => slaEvents
    .filter(event => event.event_type === "pooled" || event.event_type === "claimed")
    .map(event => {
      const related = slaEvents.filter(item => item.sla_id === event.sla_id && new Date(item.occurred_at) <= new Date(event.occurred_at));
      const start = related.filter(item => item.event_type === "timer_started").sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())[0];
      const lastPool = related.filter(item => item.event_type === "pooled").sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())[0];
      const durationStart = event.event_type === "claimed" ? lastPool?.occurred_at : start?.occurred_at;
      const converted = wonOpportunities.some(opportunity => opportunity.contact_id === event.contact_id && new Date(opportunity.updated_at) >= new Date(event.occurred_at));
      return { ...event, contact: contactById.get(event.contact_id), duration: formatDuration(durationStart, event.occurred_at), converted };
    }), [slaEvents, wonOpportunities, contactById, user?.id, isAdmin, sellerNames, formatDuration]);

  const updateHour = (weekday: number, patch: Partial<BusinessHour>) => {
    setHours(current => current.map(hour => hour.weekday === weekday ? { ...hour, ...patch } : hour));
  };

  const saveBusinessConfig = async () => {
    if (!user || !isAdmin) return;
    const minutes = Number(slaMinutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) {
      toast.error("O SLA deve estar entre 1 e 240 minutos.");
      return;
    }
    setSavingSettings(true);
    try {
      const { error: settingsError } = await crmDb.from("crm_business_settings").upsert({
        id: 1, timezone: timezone.trim() || "Europe/Lisbon",
        response_sla_minutes: minutes, updated_by: user.id, updated_at: new Date().toISOString(),
      }, { onConflict: "id" });
      if (settingsError) throw settingsError;
      const { error: hoursError } = await crmDb.from("crm_business_hours").upsert(
        hours.map(hour => ({ ...hour, opens_at: hour.opens_at.slice(0, 5), closes_at: hour.closes_at.slice(0, 5) })),
        { onConflict: "weekday" },
      );
      if (hoursError) throw hoursError;
      toast.success("Horário comercial e SLA actualizados.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar a configuração.");
    } finally { setSavingSettings(false); }
  };

  const addHoliday = async () => {
    if (!user || !holidayDate || !holidayLabel.trim()) return;
    const { error } = await crmDb.from("crm_business_holidays").insert({
      holiday_date: holidayDate, label: holidayLabel.trim(), created_by: user.id,
    });
    if (error) toast.error(error.message);
    else {
      setHolidays(current => [...current, { holiday_date: holidayDate, label: holidayLabel.trim() }].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date)));
      setHolidayDate("");
      setHolidayLabel("");
      toast.success("Feriado adicionado ao calendário.");
    }
  };

  const removeHoliday = async (date: string) => {
    const { error } = await crmDb.from("crm_business_holidays").delete().eq("holiday_date", date);
    if (error) toast.error(error.message);
    else setHolidays(current => current.filter(holiday => holiday.holiday_date !== date));
  };

  const claimLead = async (item: QueueItem) => {
    if (!sellerAssignment || !user) {
      toast.error("Só vendedores autorizados podem assumir leads do bolsão.");
      return;
    }
    setClaiming(item.id);
    try {
      const { error } = await crmDb.rpc("crm_claim_bolsao_contact", { _sla_id: item.id });
      if (error) throw error;
      toast.success("Lead assumido. Passou para a sua carteira e o novo prazo de resposta começou.");
      await Promise.all([loadQueue(), onChanged()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível assumir o lead.");
      await loadQueue();
    } finally { setClaiming(null); }
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2"><AlertCircle className="h-5 w-5 text-primary" /><h2 className="font-semibold text-foreground">Bolsão de atendimento</h2><Badge variant="secondary">{queue.length} disponíveis</Badge></div>
          <p className="mt-1 text-sm text-muted-foreground">Leads sem resposta humana dentro do SLA. O histórico e a atribuição anterior são preservados até alguém assumir o atendimento.</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Agendador: <span className={schedulerEnabled ? "font-semibold text-emerald-600" : "font-semibold text-amber-600"}>{schedulerEnabled ? "configurado" : "não confirmado"}</span>
            {schedulerLastRun ? ` · Última execução: ${new Date(schedulerLastRun).toLocaleString("pt-PT")} · ${schedulerLastCount} leads enviados ao bolsão` : " · Ainda não há execução registada."}
          </p>
          {!schedulerEnabled && <p className="mt-1 text-xs text-amber-600">O servidor precisa de activar pg_cron ou configurar um agendamento externo para mover automaticamente os leads vencidos.</p>}
        </div>
        <Button variant="outline" onClick={() => void loadQueue()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Actualizar fila</Button>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <Card><CardContent className="flex items-center gap-3 p-4"><Clock3 className="h-5 w-5 text-primary" /><div><p className="text-xs text-muted-foreground">SLA de resposta humana</p><p className="text-xl font-semibold">{slaMinutes} minutos</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4"><UserRoundCheck className="h-5 w-5 text-primary" /><div><p className="text-xs text-muted-foreground">Leads no bolsão</p><p className="text-xl font-semibold">{queue.length}</p></div></CardContent></Card>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        {loading ? <Card><CardContent className="p-6 text-sm text-muted-foreground">A carregar o bolsão...</CardContent></Card> :
          queue.length === 0 ? <Card><CardContent className="flex min-h-40 flex-col items-center justify-center gap-2 p-6 text-center"><UserRoundCheck className="h-8 w-8 text-muted-foreground" /><p className="font-medium">O bolsão está vazio</p><p className="text-sm text-muted-foreground">Quando um lead ultrapassar o prazo sem resposta humana, aparecerá aqui.</p></CardContent></Card> :
          queue.map(item => {
            const contact = contactById.get(item.contact_id);
            return <Card key={item.id} className="min-w-0">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><CardTitle className="truncate text-base">{contact?.full_name || "Contacto WhatsApp"}</CardTitle><CardDescription>{contact?.phone || "Telefone não disponível"}{contact?.company ? ` · ${contact.company}` : ""}</CardDescription></div><Badge variant="outline">{item.status === "pool" ? "No bolsão" : "Prazo vencido"}</Badge></div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                  <div><p>Entrou no bolsão</p><p className="mt-1 font-medium text-foreground">{item.pooled_at ? new Date(item.pooled_at).toLocaleString("pt-PT") : "Prazo vencido, pronto para assumir"}</p></div>
                  <div><p>Prazo original</p><p className="mt-1 font-medium text-foreground">{new Date(item.due_at).toLocaleString("pt-PT")}</p></div>
                </div>
                <p className="text-xs text-muted-foreground">{contact?.assigned_to ? "O responsável anterior fica registado no histórico." : "Este lead ainda não tinha responsável."}</p>
                {sellerAssignment && <Button className="w-full" onClick={() => void claimLead(item)} disabled={claiming === item.id}>{claiming === item.id ? "A assumir..." : "Assumir este lead"}</Button>}
              </CardContent>
            </Card>;
          })}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Relatório de perdas e recuperações</CardTitle><CardDescription>Mostra quem ficou sem responder, quanto tempo demorou a recuperação e se houve uma venda ganha depois do evento.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Leads enviados ao bolsão</p><p className="text-xl font-semibold">{slaEvents.filter(event => event.event_type === "pooled").length}</p></div>
            <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Leads recuperados</p><p className="text-xl font-semibold">{slaEvents.filter(event => event.event_type === "claimed").length}</p></div>
            <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Conversões após o evento</p><p className="text-xl font-semibold">{reportRows.filter(row => row.event_type === "claimed" && row.converted).length}</p></div>
          </div>
          {reportRows.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">Ainda não existem perdas ou recuperações registadas.</p> :
            <div className="space-y-2">{reportRows.slice(0, 100).map(row => <div key={row.id} className="grid gap-2 rounded-lg border border-border p-3 text-sm sm:grid-cols-[1.2fr_1fr_1fr_auto] sm:items-center">
              <div className="min-w-0"><p className="truncate font-medium">{row.contact?.full_name || "Contacto WhatsApp"}</p><p className="text-xs text-muted-foreground">{new Date(row.occurred_at).toLocaleString("pt-PT")}</p></div>
              <div><p className="text-xs text-muted-foreground">{row.event_type === "pooled" ? "Responsável original" : "Recuperado por"}</p><p className="font-medium">{ownerLabel(row.event_type === "pooled" ? row.previous_owner_id : row.new_owner_id)}</p></div>
              <div><p className="text-xs text-muted-foreground">{row.event_type === "pooled" ? "Tempo até ao bolsão" : "Tempo até à recuperação"}</p><p className="font-medium">{row.duration}</p></div>
              <Badge variant={row.converted ? "default" : "outline"}>{row.converted ? "Venda ganha depois" : row.event_type === "pooled" ? "Sem resposta" : "A acompanhar"}</Badge>
            </div>)}</div>}
        </CardContent>
      </Card>

      {isAdmin && <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Settings2 className="h-4 w-4" />Horário comercial e feriados</CardTitle><CardDescription>O relógio do SLA só avança dentro destes períodos. Fins de semana e feriados ficam automaticamente excluídos.</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm"><span className="font-medium">Fuso horário</span><Input value={timezone} onChange={e => setTimezone(e.target.value)} placeholder="Europe/Lisbon" /></label>
            <label className="space-y-1 text-sm"><span className="font-medium">Prazo para resposta humana (minutos)</span><Input type="number" min="1" max="240" value={slaMinutes} onChange={e => setSlaMinutes(e.target.value)} /></label>
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Dias e horários</h3>
            {WEEKDAYS.map(day => {
              const hour = hours.find(item => item.weekday === day.value);
              if (!hour) return null;
              return <div key={day.value} className="grid grid-cols-[minmax(120px,1fr)_auto_1fr_1fr] items-center gap-2 rounded-lg border border-border p-2">
                <span className="text-xs font-medium">{day.label}</span>
                <input type="checkbox" checked={hour.is_open} onChange={e => updateHour(day.value, { is_open: e.target.checked })} aria-label={`Abrir ${day.label}`} />
                <Input type="time" value={hour.opens_at.slice(0, 5)} disabled={!hour.is_open} onChange={e => updateHour(day.value, { opens_at: e.target.value })} />
                <Input type="time" value={hour.closes_at.slice(0, 5)} disabled={!hour.is_open} onChange={e => updateHour(day.value, { closes_at: e.target.value })} />
              </div>;
            })}
          </div>
          <div className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><CalendarDays className="h-4 w-4" />Feriados e dias sem atendimento</h3>
            <div className="grid gap-2 sm:grid-cols-[1fr_1.5fr_auto]">
              <Input type="date" value={holidayDate} onChange={e => setHolidayDate(e.target.value)} />
              <Input value={holidayLabel} onChange={e => setHolidayLabel(e.target.value)} placeholder="Nome do feriado" />
              <Button variant="outline" onClick={() => void addHoliday()} disabled={!holidayDate || !holidayLabel.trim()}>Adicionar</Button>
            </div>
            <div className="flex flex-wrap gap-2">{holidays.map(holiday => <Badge key={holiday.holiday_date} variant="secondary" className="gap-2 py-1">{new Date(`${holiday.holiday_date}T12:00:00`).toLocaleDateString("pt-PT")} · {holiday.label}<button type="button" onClick={() => void removeHoliday(holiday.holiday_date)} className="ml-1 text-muted-foreground hover:text-foreground" aria-label={`Remover feriado ${holiday.label}`}>×</button></Badge>)}</div>
          </div>
          <div className="flex justify-end"><Button onClick={() => void saveBusinessConfig()} disabled={savingSettings || hours.length !== 7}>{savingSettings ? "A guardar..." : "Guardar horário comercial"}</Button></div>
        </CardContent>
      </Card>}
    </div>
  );
}
