import { useSearchParams } from "react-router-dom";
import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import CnpjBatchDialog from "@/components/crm/CnpjBatchDialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, CalendarClock, CircleDollarSign, ContactRound, ListTodo, Plus, RefreshCw, Search, UserRound, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { edgeErrorMessage } from "@/lib/edgeError";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import CrmBolsaoPanel from "@/components/CrmBolsaoPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Contact = {
  id: string; full_name: string; phone: string | null; email: string | null;
  company: string | null; source: string; lifecycle_stage: string; assigned_to: string | null;
  tags: string[]; updated_at: string;
  cnpj?: string | null; cnpj_razao_social?: string | null; cnpj_situacao?: string | null; cnpj_abertura?: string | null;
  cnpj_porte?: string | null; cnpj_capital?: number | null; cnpj_consultado_em?: string | null; qualification_score?: number | null;
  cnpj_endereco?: string | null; cnpj_telefone?: string | null; cnpj_email?: string | null;
};
type TimelineEvent = { id: string; event_type: string; summary: string; details: Record<string, unknown>; channel: string; occurred_at: string };
type Task = { id: string; title: string; status: string; priority: string; due_at: string | null };
type Opportunity = { id: string; contact_id: string; title: string; stage: string; amount: number | null; currency: string; probability: number };

const STAGES = [
  { value: "new", label: "Nova" },
  { value: "qualified", label: "Qualificada" },
  { value: "proposal", label: "Proposta" },
  { value: "negotiation", label: "Negociação" },
  { value: "won", label: "Ganha" },
  { value: "lost", label: "Perdida" },
];
const stageLabel = (value: string) => STAGES.find(s => s.value === value)?.label ?? value;
const money = (value: number | null, currency: string) => value == null ? "Valor por definir" : new Intl.NumberFormat("pt-PT", { style: "currency", currency }).format(value);

export default function CrmPage() {
  const { user, isAdmin } = useAuth();
  const [params, setParams] = useSearchParams(), asked = params.get("tab"), section = asked === "pipeline" || asked === "queue" ? asked : "contacts";
  const crmDb = supabase as any;
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [selected, setSelected] = useState<Contact | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [sellerOptions, setSellerOptions] = useState<{ user_id: string; seller_name: string }[]>([]);
  const [selectedOwner, setSelectedOwner] = useState("");
  const [batchOpen, setBatchOpen] = useState(false);
  const [cnpjInput, setCnpjInput] = useState("");
  const [cnpjBusy, setCnpjBusy] = useState(false);
  const [ownerReason, setOwnerReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [contactDialog, setContactDialog] = useState(false);
  const [opportunityDialog, setOpportunityDialog] = useState(false);
  const [note, setNote] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [contactForm, setContactForm] = useState({ full_name: "", phone: "", email: "", company: "", cnpj: "" });
  const [opportunityForm, setOpportunityForm] = useState({ contact_id: "", title: "", amount: "" });

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(startLoading());
    try {
      const [contactResult, opportunityResult] = await Promise.all([
        crmDb.from("crm_contacts").select("id, full_name, phone, email, company, source, lifecycle_stage, assigned_to, tags, updated_at, cnpj, cnpj_razao_social, cnpj_situacao, cnpj_abertura, cnpj_porte, cnpj_capital, cnpj_consultado_em, qualification_score, cnpj_endereco, cnpj_telefone, cnpj_email").order("updated_at", { ascending: false }).limit(300),
        crmDb.from("crm_opportunities").select("id, contact_id, title, stage, amount, currency, probability").order("updated_at", { ascending: false }).limit(300),
      ]);
      if (contactResult.error) throw contactResult.error;
      if (opportunityResult.error) throw opportunityResult.error;
      setContacts((contactResult.data ?? []) as Contact[]);
      setOpportunities((opportunityResult.data ?? []) as Opportunity[]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar o CRM.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  const loadContactDetail = useCallback(async (contact: Contact) => {
    setSelected(contact);
    setSelectedOwner(contact.assigned_to ?? "");
    const [events, contactTasks, channels] = await Promise.all([
      crmDb.from("crm_timeline_events").select("id, event_type, summary, details, channel, occurred_at").eq("contact_id", contact.id).order("occurred_at", { ascending: false }).limit(100),
      crmDb.from("crm_tasks").select("id, title, status, priority, due_at").eq("contact_id", contact.id).order("due_at", { ascending: true }).limit(50),
      crmDb.from("crm_contact_channels").select("conversation_id").eq("contact_id", contact.id).not("conversation_id", "is", null),
    ]);
    if (events.error) toast.error("Não foi possível carregar a actividade do cliente.");
    if (contactTasks.error) toast.error("Não foi possível carregar as tarefas.");
    if (channels.error) toast.error("Não foi possível carregar os canais ligados ao cliente.");

    const conversationIds = (channels.data ?? []).map((item: { conversation_id: string | null }) => item.conversation_id).filter(Boolean) as string[];
    let messageEvents: TimelineEvent[] = [];
    if (conversationIds.length > 0) {
      const { data: messages, error: messagesError } = await crmDb.from("whatsapp_messages")
        .select("id, direction, content, media_type, created_at")
        .in("conversation_id", conversationIds)
        .order("created_at", { ascending: false })
        .limit(100);
      if (messagesError) toast.error("Não foi possível carregar as mensagens WhatsApp do cliente.");
      else messageEvents = (messages ?? []).map((message: { id: string; direction: string; content: string | null; media_type: string | null; created_at: string }) => ({
        id: `whatsapp-${message.id}`,
        event_type: message.direction === "in" ? "whatsapp.received" : "whatsapp.sent",
        summary: `${message.direction === "in" ? "Cliente" : "Equipa"}: ${message.content || (message.media_type ? "[ficheiro multimédia]" : "[mensagem sem texto]")}`,
        details: {},
        channel: "WhatsApp",
        occurred_at: message.created_at,
      }));
    }
    const allEvents = [...((events.data ?? []) as TimelineEvent[]), ...messageEvents]
      .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
      .slice(0, 150);
    setTimeline(allEvents);
    setTasks((contactTasks.data ?? []) as Task[]);
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);
  useOnDataChanged(loadData);

  useEffect(() => {
    if (!isAdmin) return;
    const loadSellers = async () => {
      const [roles, assignments] = await Promise.all([
        crmDb.from("user_roles").select("user_id").eq("role", "seller"),
        crmDb.from("seller_assignments").select("user_id, seller_name"),
      ]);
      if (roles.error || assignments.error) {
        toast.error("Não foi possível carregar a lista de vendedores.");
        return;
      }
      const activeIds = new Set((roles.data ?? []).map((r: { user_id: string }) => r.user_id));
      const unique = new Map<string, { user_id: string; seller_name: string }>();
      (assignments.data ?? []).forEach((a: { user_id: string; seller_name: string }) => {
        if (activeIds.has(a.user_id) && !unique.has(a.user_id)) unique.set(a.user_id, a);
      });
      setSellerOptions([...unique.values()]);
    };
    void loadSellers();
  }, [isAdmin]);

  const filteredContacts = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return contacts;
    return contacts.filter(c => [c.full_name, c.phone, c.email, c.company].some(v => v?.toLocaleLowerCase().includes(term)));
  }, [contacts, search]);

  const createContact = async () => {
    const cnpjDigits = contactForm.cnpj.replace(/\D/g, "");
    if (!user || (!contactForm.full_name.trim() && !cnpjDigits)) return;
    setSaving(true);
    try {
      if (cnpjDigits) {
        // Com CNPJ: importa pela Receita Federal (razão social, endereço, situação) e cria a ficha.
        const { data: imp, error: ierr } = await supabase.functions.invoke("crm-cnpj-import", {
          body: { cnpj: cnpjDigits, contact_name: contactForm.full_name.trim() || undefined, phone: contactForm.phone.trim() || undefined, email: contactForm.email.trim() || undefined },
        });
        if (ierr) throw new Error(await edgeErrorMessage(ierr));
        if (imp?.error) throw new Error(imp.error);
        if (imp?.already_exists) { toast.info(imp.message || "Este CNPJ já está no CRM."); return; }
        toast.success("Cliente importado pelo CNPJ.");
        setContactDialog(false);
        setContactForm({ full_name: "", phone: "", email: "", company: "", cnpj: "" });
        await loadData();
        if (imp?.contact?.id) { const { data: full } = await crmDb.from("crm_contacts").select("*").eq("id", imp.contact.id).single(); if (full) await loadContactDetail(full as Contact); }
        return;
      }
      const { data, error } = await crmDb.from("crm_contacts").insert({
        full_name: contactForm.full_name.trim(),
        phone: contactForm.phone.trim() || null,
        email: contactForm.email.trim() || null,
        company: contactForm.company.trim() || null,
        source: "manual",
        assigned_to: user.id,
        created_by: user.id,
      }).select("id, full_name, phone, email, company, source, lifecycle_stage, assigned_to, tags, updated_at, cnpj, cnpj_razao_social, cnpj_situacao, cnpj_abertura, cnpj_porte, cnpj_capital, cnpj_consultado_em, qualification_score, cnpj_endereco, cnpj_telefone, cnpj_email").single();
      if (error) throw error;
      toast.success("Cliente criado no CRM.");
      setContactDialog(false);
      setContactForm({ full_name: "", phone: "", email: "", company: "", cnpj: "" });
      await loadData();
      if (data) await loadContactDetail(data as Contact);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String((error as any)?.message || "Não foi possível criar o cliente."));
    } finally { setSaving(false); }
  };

  const addNote = async () => {
    if (!selected || !user || !note.trim()) return;
    setSaving(true);
    try {
      const { error } = await crmDb.from("crm_timeline_events").insert({
        contact_id: selected.id, event_type: "note.created", summary: note.trim(),
        details: {}, channel: "crm", actor_user_id: user.id,
      });
      if (error) throw error;
      setNote("");
      await loadContactDetail(selected);
      toast.success("Nota adicionada ao histórico.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar a nota.");
    } finally { setSaving(false); }
  };

  const addTask = async () => {
    if (!selected || !user || !taskTitle.trim()) return;
    setSaving(true);
    try {
      const { error } = await crmDb.from("crm_tasks").insert({
        contact_id: selected.id, title: taskTitle.trim(), owner_user_id: user.id, created_by: user.id,
      });
      if (error) throw error;
      setTaskTitle("");
      await loadContactDetail(selected);
      toast.success("Tarefa criada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a tarefa.");
    } finally { setSaving(false); }
  };

  const setTaskStatus = async (task: Task, status: string) => {
    const { error } = await crmDb.from("crm_tasks").update({ status, completed_at: status === "done" ? new Date().toISOString() : null }).eq("id", task.id);
    if (error) toast.error("Não foi possível actualizar a tarefa.");
    else if (selected) await loadContactDetail(selected);
  };

  const consultCnpj = async (force = false) => {
    if (!selected) return;
    setCnpjBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("crm-cnpj-enrich", { body: { contact_id: selected.id, cnpj: cnpjInput || undefined, force } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const { data: fresh, error: rerr } = await crmDb.from("crm_contacts").select("id, full_name, phone, email, company, source, lifecycle_stage, assigned_to, tags, updated_at, cnpj, cnpj_razao_social, cnpj_situacao, cnpj_abertura, cnpj_porte, cnpj_capital, cnpj_consultado_em, qualification_score, cnpj_endereco, cnpj_telefone, cnpj_email").eq("id", selected.id).single();
      if (rerr) throw rerr;
      setSelected(fresh as Contact);
      setContacts(list => list.map(c => c.id === selected.id ? (fresh as Contact) : c));
      setCnpjInput("");
      toast.success(`CNPJ consultado. Score de qualificação: ${data.score}/100`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível consultar o CNPJ.");
    } finally { setCnpjBusy(false); }
  };

  const transferContact = async () => {
    if (!selected || !selectedOwner || selectedOwner === selected.assigned_to) return;
    setSaving(true);
    try {
      const { error } = await crmDb.rpc("crm_transfer_contact", {
        _contact_id: selected.id,
        _new_owner: selectedOwner,
        _reason: ownerReason.trim() || null,
      });
      if (error) throw error;
      const next = { ...selected, assigned_to: selectedOwner };
      setSelected(next);
      setOwnerReason("");
      await loadData();
      await loadContactDetail(next);
      toast.success("Responsável actualizado. O histórico anterior foi preservado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível transferir o cliente.");
    } finally { setSaving(false); }
  };

  const createOpportunity = async () => {
    if (!user || !opportunityForm.contact_id || !opportunityForm.title.trim()) return;
    setSaving(true);
    try {
      const { error } = await crmDb.from("crm_opportunities").insert({
        contact_id: opportunityForm.contact_id, title: opportunityForm.title.trim(),
        amount: opportunityForm.amount ? Number(opportunityForm.amount) : null,
        owner_user_id: user.id, created_by: user.id,
      });
      if (error) throw error;
      setOpportunityDialog(false);
      setOpportunityForm({ contact_id: "", title: "", amount: "" });
      await loadData();
      toast.success("Oportunidade criada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a oportunidade.");
    } finally { setSaving(false); }
  };

  const moveOpportunity = async (opportunity: Opportunity, stage: string) => {
    const { error } = await crmDb.from("crm_opportunities").update({ stage }).eq("id", opportunity.id);
    if (error) toast.error("Não foi possível mover a oportunidade.");
    else await loadData();
  };

  const contactNames = useMemo(() => new Map(contacts.map(c => [c.id, c.full_name])), [contacts]);

  return (
    <main className="space-y-6 p-4 sm:p-6 lg:p-8">
      <CnpjBatchDialog open={batchOpen} onOpenChange={setBatchOpen} onDone={() => void loadData()} />
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wider text-primary"><ContactRound className="h-4 w-4" /> NEXUSPRO CRM</div>
          <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">Clientes e oportunidades</h1>
          <p className="mt-1 text-sm text-muted-foreground">Uma ficha por cliente, ligada às conversas WhatsApp existentes e ao histórico comercial.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void loadData()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Actualizar</Button>
          <Button variant="outline" onClick={() => setBatchOpen(true)}>Importar CNPJs</Button>
          <Button onClick={() => setContactDialog(true)}><Plus className="mr-2 h-4 w-4" />Novo cliente</Button>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="flex items-center gap-3 p-4"><UserRound className="h-5 w-5 text-primary" /><div><p className="text-xs text-muted-foreground">Clientes acessíveis</p><p className="text-2xl font-semibold">{contacts.length}</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4"><CircleDollarSign className="h-5 w-5 text-primary" /><div><p className="text-xs text-muted-foreground">Oportunidades abertas</p><p className="text-2xl font-semibold">{opportunities.filter(o => !["won", "lost"].includes(o.stage)).length}</p></div></CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4"><ListTodo className="h-5 w-5 text-primary" /><div><p className="text-xs text-muted-foreground">Em negociação</p><p className="text-2xl font-semibold">{opportunities.filter(o => o.stage === "negotiation").length}</p></div></CardContent></Card>
      </div>

      <Tabs value={section} onValueChange={(v) => setParams((p) => { p.set("tab", v); return p; }, { replace: true })} className="space-y-4">
        <TabsList><TabsTrigger value="contacts">Clientes</TabsTrigger><TabsTrigger value="pipeline">Funil comercial</TabsTrigger><TabsTrigger value="queue">Bolsão de atendimento</TabsTrigger></TabsList>
        <TabsContent value="contacts" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.9fr)]">
          <Card className="min-w-0">
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Search className="h-4 w-4" />Pesquisar clientes</CardTitle><Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Nome, telefone, email ou empresa..." /></CardHeader>
            <CardContent className="space-y-2">
              {loading ? <p className="py-8 text-center text-sm text-muted-foreground">A carregar...</p> :
                filteredContacts.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Nenhum cliente encontrado. Crie uma ficha ou aguarde a ligação de conversas WhatsApp.</p> :
                filteredContacts.map(contact => <button key={contact.id} onClick={() => void loadContactDetail(contact)} className={`w-full rounded-xl border p-3 text-left transition hover:border-primary/50 hover:bg-muted/40 ${selected?.id === contact.id ? "border-primary bg-primary/5" : "border-border"}`}>
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-medium text-foreground">{contact.full_name}</p><p className="mt-1 truncate text-xs text-muted-foreground">{contact.phone || contact.email || "Sem contacto registado"}</p>{contact.company && <p className="mt-1 truncate text-xs text-muted-foreground">{contact.company}</p>}</div><Badge variant="outline">{contact.lifecycle_stage}</Badge></div>
                  <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground"><span className="capitalize">{contact.source}</span>{contact.assigned_to === user?.id && <span>· Na sua carteira</span>}</div>
                </button>)}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            {!selected ? <CardContent className="flex min-h-64 flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground"><UserRound className="h-8 w-8" /><p className="font-medium text-foreground">Seleccione um cliente</p><p className="text-sm">O histórico, tarefas e dados de contacto aparecem aqui.</p></CardContent> :
              <>
                <CardHeader><div className="flex items-start justify-between gap-2"><div className="min-w-0"><CardTitle className="truncate text-lg">{selected.full_name}</CardTitle><p className="mt-1 text-xs text-muted-foreground">{selected.company || "Cliente"} · {selected.source}</p></div><Badge>{selected.lifecycle_stage}</Badge></div></CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2"><p><span className="text-muted-foreground">Telefone:</span> {selected.phone || "Não informado"}</p><p><span className="text-muted-foreground">Email:</span> {selected.email || "Não informado"}</p></div>
                  <div className="rounded-lg border border-border p-3">
                    <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4" />Receita Federal (CNPJ)
                      {selected.qualification_score != null && <Badge variant="outline" className="ml-auto">Score {selected.qualification_score}/100</Badge>}
                    </p>
                    {selected.cnpj_situacao ? <div className="space-y-1 text-xs">
                      <p><span className="text-muted-foreground">CNPJ:</span> {selected.cnpj} · <span className={/baixad|inapt|suspens|nula/i.test(selected.cnpj_situacao) ? "font-semibold text-destructive" : "font-semibold text-emerald-600"}>{selected.cnpj_situacao}</span></p>
                      {selected.cnpj_razao_social && <p><span className="text-muted-foreground">Razão social:</span> {selected.cnpj_razao_social}</p>}
                      {selected.cnpj_abertura && <p><span className="text-muted-foreground">Abertura:</span> {selected.cnpj_abertura.split("-").reverse().join("/")}{selected.cnpj_porte ? ` · ${selected.cnpj_porte}` : ""}</p>}
                      {selected.cnpj_capital != null && <p><span className="text-muted-foreground">Capital social:</span> {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(selected.cnpj_capital)}</p>}
                      {selected.cnpj_endereco && (() => {
                        const q = encodeURIComponent(`${selected.cnpj_razao_social || selected.company || ""} ${selected.cnpj_endereco}`.trim());
                        return <div className="mt-2 space-y-2">
                          <p><span className="text-muted-foreground">Endereço (Receita):</span> {selected.cnpj_endereco}</p>
                          {(selected.cnpj_telefone || selected.cnpj_email) && <p><span className="text-muted-foreground">Contato (Receita):</span> {[selected.cnpj_telefone, selected.cnpj_email].filter(Boolean).join(" · ")}</p>}
                          <iframe title="Localização da empresa" src={`https://www.google.com/maps?q=${q}&output=embed`} className="h-48 w-full rounded-md border border-border" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                          <div className="flex flex-wrap gap-3">
                            <a className="text-primary underline" href={`https://www.google.com/maps/search/?api=1&query=${q}`} target="_blank" rel="noopener noreferrer">Abrir no Google Maps (Street View pelo bonequinho)</a>
                          </div>
                        </div>;
                      })()}
                      {/baixad|inapt|suspens|nula/i.test(selected.cnpj_situacao) && <p className="text-destructive">Empresa com situação irregular: atenção em crédito e prazo.</p>}
                    </div> : <p className="text-xs text-muted-foreground">Ainda não consultado. Informe o CNPJ para validar a empresa na Receita Federal.</p>}
                    <div className="mt-3 flex gap-2">
                      <Input value={cnpjInput} onChange={e => setCnpjInput(e.target.value)} placeholder={selected.cnpj || "CNPJ (somente números ou formatado)"} className="h-8 text-xs" />
                      <Button size="sm" onClick={() => void consultCnpj(!!selected.cnpj_situacao)} disabled={cnpjBusy || (!cnpjInput && !selected.cnpj)}>{cnpjBusy ? "Consultando..." : selected.cnpj_situacao ? "Atualizar" : "Consultar"}</Button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4" />Responsável da carteira</p>
                    <p className="text-xs text-muted-foreground">{selected.assigned_to ? (sellerOptions.find(s => s.user_id === selected.assigned_to)?.seller_name || (selected.assigned_to === user?.id ? "A sua carteira" : "Vendedor atribuído")) : "Sem responsável. Disponível para atribuição autorizada."}</p>
                    {isAdmin && <div className="mt-3 space-y-2">
                      <Select value={selectedOwner} onValueChange={setSelectedOwner}>
                        <SelectTrigger><SelectValue placeholder="Seleccione o novo vendedor" /></SelectTrigger>
                        <SelectContent>{sellerOptions.map(seller => <SelectItem key={seller.user_id} value={seller.user_id}>{seller.seller_name}</SelectItem>)}</SelectContent>
                      </Select>
                      <Input value={ownerReason} onChange={e => setOwnerReason(e.target.value)} placeholder="Motivo da transferência (opcional)" />
                      <Button size="sm" onClick={() => void transferContact()} disabled={saving || !selectedOwner || selectedOwner === selected.assigned_to}>Confirmar transferência</Button>
                    </div>}
                    <p className="mt-2 text-[11px] text-muted-foreground">A atribuição não expira por falta de actividade. Apenas uma transferência autorizada ou a desactivação do vendedor altera a carteira.</p>
                  </div>
                  <div className="space-y-2"><h3 className="flex items-center gap-2 text-sm font-semibold"><Activity className="h-4 w-4" />Histórico do cliente</h3><div className="max-h-52 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
                    {timeline.length === 0 ? <p className="text-xs text-muted-foreground">Ainda não existem eventos registados.</p> : timeline.map(event => <div key={event.id} className="border-l-2 border-primary/40 pl-3"><p className="text-sm text-foreground">{event.summary}</p><p className="text-[11px] text-muted-foreground">{new Date(event.occurred_at).toLocaleString("pt-PT")} · {event.channel}</p></div>)}
                  </div><div className="flex gap-2"><Input value={note} onChange={e => setNote(e.target.value)} placeholder="Adicionar nota ao histórico..." /><Button size="icon" onClick={() => void addNote()} disabled={saving || !note.trim()} aria-label="Adicionar nota"><Plus className="h-4 w-4" /></Button></div></div>
                  <div className="space-y-2"><h3 className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="h-4 w-4" />Tarefas e próximos contactos</h3><div className="flex gap-2"><Input value={taskTitle} onChange={e => setTaskTitle(e.target.value)} placeholder="Nova tarefa ou follow-up..." /><Button size="icon" onClick={() => void addTask()} disabled={saving || !taskTitle.trim()} aria-label="Criar tarefa"><Plus className="h-4 w-4" /></Button></div><div className="space-y-2">{tasks.map(task => <div key={task.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 p-2"><div className="min-w-0"><p className="truncate text-sm">{task.title}</p><p className="text-[11px] text-muted-foreground">{task.due_at ? new Date(task.due_at).toLocaleString("pt-PT") : "Sem prazo"} · {task.priority}</p></div><Select value={task.status} onValueChange={value => void setTaskStatus(task, value)}><SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">Pendente</SelectItem><SelectItem value="in_progress">Em curso</SelectItem><SelectItem value="done">Concluída</SelectItem><SelectItem value="cancelled">Cancelada</SelectItem></SelectContent></Select></div>)}</div></div>
                </CardContent>
              </>}
          </Card>
        </TabsContent>

        <TabsContent value="pipeline" className="space-y-4">
          <div className="flex justify-end"><Button onClick={() => setOpportunityDialog(true)} disabled={contacts.length === 0}><Plus className="mr-2 h-4 w-4" />Nova oportunidade</Button></div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {STAGES.map(stage => <Card key={stage.value} className="min-w-0"><CardHeader className="pb-2"><CardTitle className="flex items-center justify-between text-sm">{stage.label}<Badge variant="secondary">{opportunities.filter(o => o.stage === stage.value).length}</Badge></CardTitle></CardHeader><CardContent className="space-y-2">
              {opportunities.filter(o => o.stage === stage.value).map(opportunity => <div key={opportunity.id} className="space-y-2 rounded-lg border border-border p-3"><p className="font-medium text-sm">{opportunity.title}</p><p className="text-xs text-muted-foreground">{contactNames.get(opportunity.contact_id) || "Cliente"}</p><p className="text-sm font-semibold">{money(opportunity.amount, opportunity.currency)}</p><Select value={opportunity.stage} onValueChange={value => void moveOpportunity(opportunity, value)}><SelectTrigger className="h-8"><SelectValue /></SelectTrigger><SelectContent>{STAGES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent></Select></div>)}
              {opportunities.filter(o => o.stage === stage.value).length === 0 && <p className="py-5 text-center text-xs text-muted-foreground">Sem oportunidades</p>}
            </CardContent></Card>)}
          </div>
        </TabsContent>
        <TabsContent value="queue">
          <CrmBolsaoPanel contacts={contacts} onChanged={loadData} />
        </TabsContent>
      </Tabs>

      <Dialog open={contactDialog} onOpenChange={setContactDialog}>
        <DialogContent><DialogHeader><DialogTitle>Novo cliente</DialogTitle><DialogDescription>A ficha será atribuída à sua carteira e poderá ser ligada a outros canais nas próximas etapas.</DialogDescription></DialogHeader>
          <div className="space-y-3"><Input value={contactForm.full_name} onChange={e => setContactForm(v => ({ ...v, full_name: e.target.value }))} placeholder="Nome completo *" /><Input value={contactForm.phone} onChange={e => setContactForm(v => ({ ...v, phone: e.target.value }))} placeholder="Telefone" /><Input type="email" value={contactForm.email} onChange={e => setContactForm(v => ({ ...v, email: e.target.value }))} placeholder="Email" /><Input value={contactForm.company} onChange={e => setContactForm(v => ({ ...v, company: e.target.value }))} placeholder="Empresa" /><Input value={contactForm.cnpj} onChange={e => setContactForm(v => ({ ...v, cnpj: e.target.value }))} placeholder="CNPJ (opcional: preenche pela Receita Federal)" /></div>
          <DialogFooter><Button variant="outline" onClick={() => setContactDialog(false)}>Cancelar</Button><Button onClick={() => void createContact()} disabled={saving || (!contactForm.full_name.trim() && !contactForm.cnpj.replace(/\D/g, "")) }>{saving ? "A guardar..." : "Criar cliente"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={opportunityDialog} onOpenChange={setOpportunityDialog}>
        <DialogContent><DialogHeader><DialogTitle>Nova oportunidade</DialogTitle><DialogDescription>Associe uma oportunidade a um cliente existente.</DialogDescription></DialogHeader>
          <div className="space-y-3"><Select value={opportunityForm.contact_id} onValueChange={value => setOpportunityForm(v => ({ ...v, contact_id: value }))}><SelectTrigger><SelectValue placeholder="Seleccione o cliente" /></SelectTrigger><SelectContent>{contacts.map(c => <SelectItem key={c.id} value={c.id}>{c.full_name}</SelectItem>)}</SelectContent></Select><Input value={opportunityForm.title} onChange={e => setOpportunityForm(v => ({ ...v, title: e.target.value }))} placeholder="Nome da oportunidade" /><Input type="number" min="0" step="0.01" value={opportunityForm.amount} onChange={e => setOpportunityForm(v => ({ ...v, amount: e.target.value }))} placeholder="Valor previsto" /></div>
          <DialogFooter><Button variant="outline" onClick={() => setOpportunityDialog(false)}>Cancelar</Button><Button onClick={() => void createOpportunity()} disabled={saving || !opportunityForm.contact_id || !opportunityForm.title.trim()}>Criar oportunidade</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
