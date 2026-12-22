"use client";

import { Suspense, useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { AnimatedCard, AnimatedPage } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sparkles, MessageSquare, Send, Paperclip, Mic, MicOff, Search, CheckCheck, Clock, Loader2, ImageIcon, Inbox as InboxIcon, UserRound, Bot, History,
  Phone, FileText, FileAudio, LockKeyhole, Link2, Plus, Trash2, ListChecks, ArrowLeft, Users, UserSearch
} from "lucide-react";
import { toast } from "sonner";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
const ConversationNotesPanel = lazy(() => import("@/components/ConversationNotesPanel"));
const ContactTimeHint = lazy(() => import("@/components/ContactTimeHint"));
const RepurchaseHint = lazy(() => import("@/components/RepurchaseHint"));
const Customer360Panel = lazy(() => import("@/components/Customer360Panel"));
import { edgeErrorMessage } from "@/lib/edgeError";

interface Inbox {
  id: string;
  name: string;
  instance_name: string;
  status: string;
  provider?: string;
}

const TelephonyPage = lazy(() => import("@/pages/TelephonyPage"));

const inboxSigla = (name: string) => (name || "?").replace(/[^A-Za-z0-9 ]/g, "").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
const INBOX_COLORS = ["bg-emerald-600", "bg-sky-600", "bg-violet-600", "bg-amber-600", "bg-rose-600", "bg-teal-600"];
const inboxColor = (id: string) => INBOX_COLORS[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % INBOX_COLORS.length];

type ListFilter = "all" | "unread" | "human" | "pending" | "bot";
const LIST_FILTERS: Array<{ value: ListFilter; label: string }> = [
  { value: "all", label: "Todas" },
  { value: "unread", label: "Não lidas" },
  { value: "human", label: "Humano" },
  { value: "pending", label: "Aguardando" },
  { value: "bot", label: "Bot" },
];

interface Conversation {
  id: string;
  inbox_id: string;
  contact_phone: string;
  contact_name: string | null;
  contact_avatar: string | null;
  last_message_at: string;
  last_message_preview: string;
  unread_count: number;
  status: string;
  assigned_to?: string | null;
  assigned_team_id?: string | null;
  bot_paused_until?: string | null;
  handoff_status?: "none" | "pending" | "accepted" | "resolved";
  handoff_reason?: string | null;
  handoff_requested_at?: string | null;
  conv_status?: "open" | "pending" | "resolved" | null;
  contact_kind?: "lead" | "personal" | null;
  label?: string | null;
}

interface HandoffEvent {
  id: string;
  event_type: "requested" | "accepted" | "resumed";
  reason: string | null;
  actor_user_id: string | null;
  created_at: string;
}

interface Message {
  id: string;
  conversation_id: string;
  direction: "in" | "out";
  content: string | null;
  media_url: string | null;
  media_type: string | null;
  media_name: string | null;
  status: string;
  created_at: string;
  sent_by: string | null;
}

interface TelephonyCall {
  id: string;
  assigned_user_id: string;
  direction: "inbound" | "outbound" | "internal";
  status: string;
  remote_party: string | null;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
}

interface PrivateCallSummary {
  call_session_id: string;
  summary_text: string;
  key_points: string[];
  follow_up_items: string[];
  generated_at: string;
}

interface PrivateCallRecording {
  id: string;
  call_session_id: string;
  status: string;
  retention_until: string | null;
}

interface PrivateCallConsent {
  call_session_id: string;
  caller_status: string;
  callee_status: string;
  notice_presented_at: string | null;
  notice_version: string;
  withdrawn_at: string | null;
}

interface PrivateRecordingPolicy {
  enabled: boolean;
  retention_days: number | null;
  notice_version: string | null;
}

export default function WhatsappInbox() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const { isEnabled, loading: flagsLoading } = useFeatureFlags();

  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const [selectedInboxId, setSelectedInboxId] = useState<string>("");
  const [teamNames, setTeamNames] = useState<Record<string,string>>({});
  const [myTeamIds, setMyTeamIds] = useState<string[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [handoffEvents, setHandoffEvents] = useState<HandoffEvent[]>([]);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [privateCalls, setPrivateCalls] = useState<TelephonyCall[]>([]);
  const [privateCallSummaries, setPrivateCallSummaries] = useState<PrivateCallSummary[]>([]);
  const [privateCallRecordings, setPrivateCallRecordings] = useState<PrivateCallRecording[]>([]);
  const [privateCallConsents, setPrivateCallConsents] = useState<PrivateCallConsent[]>([]);
  const [recordingPolicy, setRecordingPolicy] = useState<PrivateRecordingPolicy | null>(null);
  const [privateAudioUrls, setPrivateAudioUrls] = useState<Record<string, string>>({});
  const [privateCallsLoading, setPrivateCallsLoading] = useState(false);
  const [privateTelephonyReady, setPrivateTelephonyReady] = useState(false);
  const [linkCandidates, setLinkCandidates] = useState<TelephonyCall[]>([]);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [summaryDialogCall, setSummaryDialogCall] = useState<TelephonyCall | null>(null);
  const [summaryTranscript, setSummaryTranscript] = useState("");
  const [noticeDialogCall, setNoticeDialogCall] = useState<TelephonyCall | null>(null);
  const [noticeReadConfirmed, setNoticeReadConfirmed] = useState(false);
  const [consentDialogCall, setConsentDialogCall] = useState<TelephonyCall | null>(null);
  const [consentParticipant, setConsentParticipant] = useState<"caller" | "callee">("caller");
  const [consentAction, setConsentAction] = useState<"grant" | "refuse" | "withdraw">("grant");
  const [consentMethod, setConsentMethod] = useState("verbal");
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const pendingConversation = useRef<Conversation | null>(null);
  const [ficha360Open, setFicha360Open] = useState(false);
  const continueOnDirectNumber = async () => {
    if (!selectedConversation) return;
    const { data, error } = await supabase.functions.invoke("whatsapp-bridge", { body: { conversation_id: selectedConversation.id } });
    if (error || (data as any)?.error) toast.error((data as any)?.error || "Não foi possível continuar pelo número direto.");
    else toast.success("Aviso enviado. A conversa continua no número direto da empresa.");
  };

  const [loadingInboxes, setLoadingInboxes] = useState(true);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [sending, setSending] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const [interactiveDialogOpen, setInteractiveDialogOpen] = useState(false);
  const [interactiveKind, setInteractiveKind] = useState<"buttons" | "list" | "carousel">("buttons");
  const [interactiveBody, setInteractiveBody] = useState("");
  const [interactiveTitle, setInteractiveTitle] = useState("");
  const [interactiveButtonText, setInteractiveButtonText] = useState("Ver opções");
  const [interactiveButtons, setInteractiveButtons] = useState([{ id: "opcao_1", text: "" }]);
  const [interactiveRows, setInteractiveRows] = useState([{ id: "opcao_1", title: "", description: "" }]);
  const [interactiveCards, setInteractiveCards] = useState([{ imageUrl: "", title: "", body: "", buttonText: "Ver produto", url: "" }]);
  const [searchTerm, setSearchTerm] = useState("");
  const [mode, setMode] = useState<"chat" | "calls">("chat");
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [quickReplies, setQuickReplies] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("wa_quick_replies") || "[]"); } catch { return []; } });
  const [quickOpen, setQuickOpen] = useState(false);
  const saveQuickReplies = (list: string[]) => { setQuickReplies(list); try { localStorage.setItem("wa_quick_replies", JSON.stringify(list)); } catch { /* ignora */ } };
  const [listTab, setListTab] = useState<"recent" | "active" | "resolved">("recent");
  const [suggestions, setSuggestions] = useState<{ tone: string; text: string }[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // O canal realtime é criado uma vez por caixa; sem ref ele enxergava sempre a conversa aberta no momento da criação.
  const selectedConversationRef = useRef<Conversation | null>(null);
  useEffect(() => { selectedConversationRef.current = selectedConversation; }, [selectedConversation]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);

  // 1. Carregar Inboxes acessíveis para o usuário
  useEffect(() => {
    const loadInboxes = async () => {
      if (!user) return;
      setLoadingInboxes(true);
      try {
        let accessibleInboxes: Inbox[] = [];

        if (isAdmin) {
          const { data } = await (supabase as any).from("whatsapp_inboxes").select("id, name, instance_name, status, provider").order("name");
          accessibleInboxes = data || [];
        } else {
          const { data: perms } = await (supabase as any)
            .from("whatsapp_inbox_permissions")
            .select("inbox_id")
            .eq("user_id", user.id);

          const inboxIds = (perms || []).map((p: any) => p.inbox_id);
          if (inboxIds.length > 0) {
            const { data } = await (supabase as any)
              .from("whatsapp_inboxes")
              .select("id, name, instance_name, status, provider")
              .in("id", inboxIds)
              .order("name");
            accessibleInboxes = data || [];
          }
        }

        setInboxes(accessibleInboxes);
        const { data: teams } = await (supabase as any).from("whatsapp_teams").select("id,name").eq("is_active", true);
        setTeamNames(Object.fromEntries((teams || []).map((team: any) => [team.id, team.name])));
        const { data: myTeams } = await (supabase as any).from("whatsapp_team_members").select("team_id").eq("user_id", user.id).eq("is_active", true);
        setMyTeamIds((myTeams || []).map((item: any) => item.team_id));
        if (accessibleInboxes.length > 0) {
          setSelectedInboxId(accessibleInboxes[0].id);
        }
      } catch (e: any) {
        toast.error("Erro ao carregar caixas de entrada: " + e.message);
      } finally {
        setLoadingInboxes(false);
      }
    };

    loadInboxes();
  }, [user, isAdmin]);

  // 2. Carregar conversas da Inbox selecionada
  useEffect(() => {
    if (!selectedInboxId) {
      setConversations([]);
      setSelectedConversation(null);
      return;
    }

    const loadConversations = async (reset = true) => {
      if (reset) setLoadingConversations(true);
      try {
        const { data } = await (supabase as any)
          .from("whatsapp_conversations")
          .select("*")
          .eq("inbox_id", selectedInboxId)
          .order("last_message_at", { ascending: false })
          .limit(50);

        setConversations(data || []);
        if (reset) {
          const wanted = pendingConversation.current;
          pendingConversation.current = null;
          if (wanted?.inbox_id === selectedInboxId) handleSelectConversation(wanted);
          else { setSelectedConversation(null); setMessages([]); }
        }
      } catch (e: any) {
        toast.error("Erro ao carregar conversas: " + e.message);
      } finally {
        setLoadingConversations(false);
      }
    };

    loadConversations();

    // Real-time: novas mensagens e mudanças de status (enviado/entregue/lido) desta caixa
    const channel = supabase
      .channel(`whatsapp-messages-${selectedInboxId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "whatsapp_messages", filter: `inbox_id=eq.${selectedInboxId}` },
        (payload) => {
          const newMsg = payload.new as Message;
          const open = selectedConversationRef.current;
          const isOpen = open?.id === newMsg.conversation_id;

          if (isOpen) {
            setMessages((prev) => (prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]));
            if (newMsg.direction === "in") {
              (supabase as any).from("whatsapp_conversations").update({ unread_count: 0 }).eq("id", newMsg.conversation_id);
            }
            setTimeout(scrollToBottom, 50);
          }

          setConversations((prev) => {
            const exists = prev.some((c) => c.id === newMsg.conversation_id);
            if (!exists) {
              // Conversa nova (cliente que nunca escreveu antes): recarrega a lista.
              loadConversations(false);
              return prev;
            }
            const updated = prev.map((c) =>
              c.id === newMsg.conversation_id
                ? {
                    ...c,
                    last_message_preview: newMsg.content || "[mídia]",
                    last_message_at: newMsg.created_at,
                    unread_count: newMsg.direction === "in" && !isOpen ? c.unread_count + 1 : c.unread_count,
                  }
                : c
            );
            return updated.sort((x, y) => +new Date(y.last_message_at) - +new Date(x.last_message_at));
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "whatsapp_messages", filter: `inbox_id=eq.${selectedInboxId}` },
        (payload) => {
          const upd = payload.new as Message;
          setMessages((prev) => prev.map((m) => (m.id === upd.id ? { ...m, status: upd.status } : m)));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedInboxId]);

  const loadMessages = useCallback(async (conversationId: string) => {
    try {
      const { data } = await (supabase as any)
        .from("whatsapp_messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true })
        .limit(100);
      setMessages(data || []);
      setTimeout(scrollToBottom, 100);
    } catch (e: any) {
      toast.error("Erro ao carregar mensagens: " + e.message);
    }
  }, []);

  const loadHandoffEvents = useCallback(async (conversationId: string) => {
    const { data, error } = await (supabase as any).from("whatsapp_handoff_events")
      .select("id, event_type, reason, actor_user_id, created_at")
      .eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(20);
    if (error) { toast.error("Não foi possível carregar o histórico de transferência: " + error.message); return; }
    setHandoffEvents(data || []);
  }, []);

  const loadPrivateCalls = useCallback(async (conversationId: string) => {
    if (!user) return;
    setPrivateCallsLoading(true);
    setPrivateTelephonyReady(false);
    setPrivateCalls([]);
    setPrivateCallSummaries([]);
    setPrivateCallRecordings([]);
    setPrivateCallConsents([]);
    setPrivateAudioUrls({});
    setRecordingPolicy(null);
    try {
      const db = supabase as any;
      const policyResult = await db.from("nexuspro_telephony_recording_policy")
        .select("enabled, retention_days, notice_version").eq("id", true).maybeSingle();
      if (policyResult.error) throw policyResult.error;
      setRecordingPolicy(policyResult.data as PrivateRecordingPolicy | null);
      const callResult = await db.from("nexuspro_telephony_call_sessions")
        .select("id, assigned_user_id, direction, status, remote_party, started_at, ended_at, duration_seconds")
        .eq("whatsapp_conversation_id", conversationId)
        .order("started_at", { ascending: false }).limit(20);
      if (callResult.error) throw callResult.error;
      const calls = (callResult.data || []) as TelephonyCall[];
      setPrivateCalls(calls);
      const ids = calls.map((call) => call.id);
      if (!ids.length) {
        setPrivateCallSummaries([]);
        setPrivateCallRecordings([]);
        setPrivateCallConsents([]);
        setPrivateAudioUrls({});
        setPrivateTelephonyReady(true);
        return;
      }
      const [summaryResult, recordingResult, consentResult] = await Promise.all([
        db.from("nexuspro_telephony_call_summaries")
          .select("call_session_id, summary_text, key_points, follow_up_items, generated_at")
          .in("call_session_id", ids),
        db.from("nexuspro_telephony_recordings")
          .select("id, call_session_id, status, retention_until").in("call_session_id", ids),
        db.from("nexuspro_telephony_recording_consents")
          .select("call_session_id, caller_status, callee_status, notice_presented_at, notice_version, withdrawn_at").in("call_session_id", ids),
      ]);
      if (summaryResult.error) throw summaryResult.error;
      if (recordingResult.error) throw recordingResult.error;
      if (consentResult.error) throw consentResult.error;
      setPrivateCallSummaries(summaryResult.data || []);
      setPrivateCallRecordings(recordingResult.data || []);
      setPrivateCallConsents(consentResult.data || []);
      setPrivateAudioUrls({});
      setPrivateTelephonyReady(true);
    } catch (error: any) {
      setPrivateTelephonyReady(false);
      const code = String(error?.code ?? "");
      const message = String(error?.message ?? "");
      const missingSchema = ["42P01", "42703", "PGRST204", "PGRST205"].includes(code) ||
        /does not exist|schema cache|could not find the .* column/i.test(message);
      if (!missingSchema) toast.error("Não foi possível carregar as notas privadas das chamadas: " + (message || "erro desconhecido"));
    } finally {
      setPrivateCallsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!selectedConversation?.id || !user) {
      setPrivateCalls([]);
      setPrivateCallSummaries([]);
      setPrivateCallRecordings([]);
      setPrivateCallConsents([]);
      setPrivateAudioUrls({});
      setRecordingPolicy(null);
      setPrivateTelephonyReady(false);
      return;
    }
    void loadPrivateCalls(selectedConversation.id);
  }, [selectedConversation?.id, user, loadPrivateCalls]);

  const openLinkCallDialog = async () => {
    if (!selectedConversation || !user || !privateTelephonyReady) return;
    try {
      const { data, error } = await (supabase as any).from("nexuspro_telephony_call_sessions")
        .select("id, assigned_user_id, direction, status, remote_party, started_at, ended_at, duration_seconds")
        .eq("assigned_user_id", user.id).is("whatsapp_conversation_id", null)
        .in("status", ["created", "ringing", "answered", "completed"])
        .order("started_at", { ascending: false }).limit(30);
      if (error) throw error;
      const contactDigits = selectedConversation.contact_phone.replace(/\D/g, "");
      const matches = ((data || []) as TelephonyCall[]).filter((call) =>
        (call.remote_party || "").replace(/\D/g, "") === contactDigits && Boolean(contactDigits)
      );
      setLinkCandidates(matches);
      setLinkDialogOpen(true);
    } catch (error: any) {
      toast.error("Não foi possível procurar chamadas recentes: " + (error?.message || "erro desconhecido"));
    }
  };

  const linkCallToConversation = async (call: TelephonyCall) => {
    if (!selectedConversation || !user) return;
    setPrivateCallsLoading(true);
    try {
      const { error } = await supabase.functions.invoke("telephony-link-call", {
        body: { call_session_id: call.id, conversation_id: selectedConversation.id },
      });
      if (error) throw error;
      toast.success("Chamada associada. O registo e o resumo ficarão privados nesta conversa.");
      setLinkDialogOpen(false);
      await loadPrivateCalls(selectedConversation.id);
    } catch (error: any) {
      toast.error("Não foi possível associar a chamada: " + await edgeErrorMessage(error));
    } finally {
      setPrivateCallsLoading(false);
    }
  };

  const openNoticeDialog = (call: TelephonyCall) => {
    setNoticeDialogCall(call);
    setNoticeReadConfirmed(false);
  };

  const saveNoticePresented = async () => {
    if (!noticeDialogCall || !noticeReadConfirmed) return;
    try {
      const { error } = await supabase.functions.invoke("telephony-recording-consent", {
        body: { call_session_id: noticeDialogCall.id, action: "present_notice", notice_read: true },
      });
      if (error) throw error;
      toast.success("Aviso registado. Agora é necessário obter o consentimento dos dois participantes.");
      setNoticeDialogCall(null);
      setNoticeReadConfirmed(false);
      if (selectedConversation) await loadPrivateCalls(selectedConversation.id);
    } catch (error: any) {
      toast.error("Não foi possível registar o aviso: " + await edgeErrorMessage(error));
    }
  };

  const openCallConsentDialog = (call: TelephonyCall, participant: "caller" | "callee", action: "grant" | "refuse" | "withdraw") => {
    setConsentDialogCall(call);
    setConsentParticipant(participant);
    setConsentAction(action);
    setConsentConfirmed(false);
  };

  const saveCallConsent = async () => {
    if (!consentDialogCall || (consentAction === "grant" && !consentConfirmed)) return;
    try {
      const { error } = await supabase.functions.invoke("telephony-recording-consent", {
        body: {
          call_session_id: consentDialogCall.id,
          action: consentAction,
          participant: consentParticipant,
          method: consentAction === "grant" ? consentMethod : undefined,
          confirmed: consentAction === "grant" ? consentConfirmed : undefined,
        },
      });
      if (error) throw error;
      toast.success(consentAction === "grant" ? "Consentimento registado." : consentAction === "refuse" ? "Recusa registada." : "Consentimento retirado. A gravação será eliminada.");
      setConsentDialogCall(null);
      setConsentConfirmed(false);
      if (selectedConversation) await loadPrivateCalls(selectedConversation.id);
    } catch (error: any) {
      toast.error("Não foi possível actualizar o consentimento: " + await edgeErrorMessage(error));
    }
  };

  const openPrivateRecording = async (recording: PrivateCallRecording) => {
    try {
      const { data, error } = await supabase.functions.invoke("telephony-recording-access", {
        body: { action: "signed_url", recording_id: recording.id },
      });
      if (error) throw error;
      if (!data?.signed_url) throw new Error("O acesso temporário não foi emitido.");
      setPrivateAudioUrls((current) => ({ ...current, [recording.id]: data.signed_url }));
    } catch (error: any) {
      toast.error("Não foi possível abrir a gravação: " + await edgeErrorMessage(error));
    }
  };

  const generatePrivateCallSummary = async () => {
    if (!summaryDialogCall || !selectedConversation) return;
    setPrivateCallsLoading(true);
    try {
      const { error } = await supabase.functions.invoke("telephony-call-summary", {
        body: { call_session_id: summaryDialogCall.id, transcript: summaryTranscript },
      });
      if (error) throw error;
      toast.success("Resumo privado adicionado à conversa.");
      setSummaryDialogCall(null);
      setSummaryTranscript("");
      await loadPrivateCalls(selectedConversation.id);
    } catch (error: any) {
      toast.error("Não foi possível gerar o resumo: " + await edgeErrorMessage(error));
    } finally {
      setPrivateCallsLoading(false);
    }
  };

  const handleTakeover = async () => {
    if (!selectedConversation || !user || handoffBusy) return;
    if (selectedConversation.assigned_team_id && !isAdmin && !myTeamIds.includes(selectedConversation.assigned_team_id)) {
      toast.error("Esta conversa pertence a outra fila. Peça ao administrador para o adicionar ao sector correspondente."); return;
    }
    setHandoffBusy(true);
    try {
      const { data: claimedId, error: claimError } = await (supabase as any).rpc("claim_whatsapp_conversation", {
        _conversation_id: selectedConversation.id,
      });
      if (claimError) throw claimError;
      const { data, error } = await (supabase as any).from("whatsapp_conversations").select("*").eq("id", claimedId).single();
      if (error) throw error;
      await (supabase as any).from("whatsapp_handoff_events").insert({
        organization_id: (selectedConversation as any).organization_id,
        inbox_id: selectedConversation.inbox_id,
        conversation_id: selectedConversation.id,
        event_type: "accepted",
        reason: selectedConversation.handoff_reason || "Atendimento assumido manualmente.",
        actor_user_id: user.id,
      });
      setSelectedConversation(data);
      setConversations((prev) => prev.map((c) => c.id === data.id ? data : c));
      await loadHandoffEvents(data.id);
      toast.success("Atendimento assumido. O bot ficará pausado nesta conversa.");
    } catch (e: any) { toast.error("Não foi possível assumir: " + e.message); }
    finally { setHandoffBusy(false); }
  };

  const handleResumeBot = async () => {
    if (!selectedConversation || !user || handoffBusy) return;
    if (selectedConversation.assigned_to && selectedConversation.assigned_to !== user.id && !isAdmin) {
      toast.error("Só a pessoa responsável ou um administrador pode retomar o bot."); return;
    }
    setHandoffBusy(true);
    try {
      const { data, error } = await (supabase as any).from("whatsapp_conversations")
        .update({ assigned_to: null, bot_paused_until: null, handoff_status: "resolved", handoff_resolved_at: new Date().toISOString(), handoff_resolved_by: user.id })
        .eq("id", selectedConversation.id).select("*").single();
      if (error) throw error;
      const { error: eventError } = await (supabase as any).from("whatsapp_handoff_events").insert({
        organization_id: (selectedConversation as any).organization_id,
        inbox_id: selectedConversation.inbox_id,
        conversation_id: selectedConversation.id,
        event_type: "resumed",
        reason: "Atendimento humano concluído. Bot retomado manualmente.",
        actor_user_id: user.id,
      });
      if (eventError) throw eventError;
      setSelectedConversation(data);
      setConversations((prev) => prev.map((c) => c.id === data.id ? data : c));
      await loadHandoffEvents(data.id);
      toast.success("Bot retomado nesta conversa.");
    } catch (e: any) { toast.error("Não foi possível retomar o bot: " + e.message); }
    finally { setHandoffBusy(false); }
  };

  // Link direto (?conversa=id), usado pelo "Meu dia": abre a conversa na caixa certa.
  const wantedId = searchParams.get("conversa");
  useEffect(() => {
    if (!wantedId || loadingInboxes) return;
    void (async () => {
      const { data } = await (supabase as any).from("whatsapp_conversations").select("*").eq("id", wantedId).maybeSingle();
      if (!data || !inboxes.some((i) => i.id === data.inbox_id)) toast.error("Você não tem acesso à caixa desta conversa.");
      else {
        pendingConversation.current = data;
        if (data.inbox_id === selectedInboxId) handleSelectConversation(data); else setSelectedInboxId(data.inbox_id);
      }
      setSearchParams((p) => { const n = new URLSearchParams(p); n.delete("conversa"); return n; }, { replace: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedId, loadingInboxes]);

  const handleSelectConversation = (conversation: Conversation) => {
    setSelectedConversation(conversation);
    loadHandoffEvents(conversation.id);
    setSuggestions([]);
    loadMessages(conversation.id);
    if (conversation.unread_count > 0) {
      (supabase as any).from("whatsapp_conversations").update({ unread_count: 0 }).eq("id", conversation.id);
      setConversations((prev) => prev.map((c) => (c.id === conversation.id ? { ...c, unread_count: 0 } : c)));
    }
  };

  const handleSendMessage = async () => {
    if (!selectedConversation || !newMessage.trim()) return;
    setSending(true);

    try {
      const content = newMessage.trim();
      const { data, error } = await supabase.functions.invoke("whatsapp-send", {
        body: {
          inbox_id: selectedInboxId,
          conversation_id: selectedConversation.id,
          content,
        },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setNewMessage("");
    } catch (e: any) {
      toast.error("Erro ao enviar: " + e.message);
    } finally {
      setSending(false);
    }
  };

  const handleSendInteractive = async () => {
    if (!selectedConversation || !interactiveBody.trim()) {
      toast.error("Escreva o texto principal da mensagem.");
      return;
    }
    const provider = inboxes.find((inbox) => inbox.id === selectedInboxId)?.provider || "evolution_api";
    if (provider === "go_evolution_api" || provider === "evolution_api") {
      toast.error("O fornecedor desta caixa ainda não tem suporte validado a mensagens interactivas.");
      return;
    }
    if (interactiveKind === "buttons" && (interactiveButtons.length < 1 || interactiveButtons.length > 3 || interactiveButtons.some((button) => !button.text.trim()))) {
      toast.error("Adicione entre 1 e 3 botões e preencha todos os textos.");
      return;
    }
    if (interactiveKind === "list" && (!interactiveTitle.trim() || interactiveRows.length < 1 || interactiveRows.length > 10 || interactiveRows.some((row) => !row.title.trim()))) {
      toast.error("A lista precisa de título e entre 1 e 10 opções com título.");
      return;
    }
    if (interactiveKind === "carousel") {
      if (provider === "meta_cloud_api") {
        toast.error("A API oficial Meta não suporta carrossel neste envio.");
        return;
      }
      if (interactiveCards.length < 1 || interactiveCards.length > 10 || interactiveCards.some((card) => {
        try { return !card.title.trim() || !card.imageUrl.trim() || new URL(card.imageUrl).protocol !== "https:" || !card.url.trim() || new URL(card.url).protocol !== "https:"; }
        catch { return true; }
      })) {
        toast.error("Cada cartão precisa de título e URLs HTTPS válidos para imagem e botão.");
        return;
      }
    }
    const interactive = interactiveKind === "buttons"
      ? { kind: "buttons", body: interactiveBody.trim(), buttons: interactiveButtons.map((button, index) => ({ id: button.id || `opcao_${index + 1}`, text: button.text.trim(), type: "quick_reply" })) }
      : interactiveKind === "list"
        ? { kind: "list", title: interactiveTitle.trim(), body: interactiveBody.trim(), buttonText: interactiveButtonText.trim() || "Ver opções", rows: interactiveRows.map((row, index) => ({ id: row.id || `opcao_${index + 1}`, title: row.title.trim(), description: row.description.trim() })) }
        : { kind: "carousel", body: interactiveBody.trim(), cards: interactiveCards.map((card) => ({ imageUrl: card.imageUrl.trim(), title: card.title.trim(), body: card.body.trim(), buttons: [{ id: "abrir", text: card.buttonText.trim() || "Ver", type: "cta_url", value: card.url.trim() }] })) };
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-send", {
        body: { inbox_id: selectedInboxId, conversation_id: selectedConversation.id, content: interactiveBody.trim(), interactive },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Falha ao enviar mensagem interactiva.");
      setInteractiveDialogOpen(false);
      setInteractiveBody("");
      setInteractiveTitle("");
      setInteractiveButtons([{ id: "opcao_1", text: "" }]);
      setInteractiveRows([{ id: "opcao_1", title: "", description: "" }]);
      setInteractiveCards([{ imageUrl: "", title: "", body: "", buttonText: "Ver produto", url: "" }]);
      await loadMessages(selectedConversation.id);
      toast.success("Mensagem interactiva enviada.");
    } catch (e) {
      toast.error("Erro ao enviar mensagem interactiva: " + (e instanceof Error ? e.message : "erro desconhecido"));
    } finally {
      setSending(false);
    }
  };

  const suggestReply = async () => {
    if (!selectedConversation) return;
    setSuggesting(true); setSuggestions([]);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-suggest-reply", { body: { conversation_id: selectedConversation.id } });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      if (!data?.suggestions?.length) { toast.info(data?.note || "Sem sugestões para esta conversa."); return; }
      setSuggestions(data.suggestions);
    } catch (e: any) { toast.error("Não foi possível sugerir: " + e.message); }
    finally { setSuggesting(false); }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      setMediaRecorder(recorder);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const audioBlob = new Blob(chunks, { type: "audio/ogg; codecs=opus" });
        await sendAudioFile(new File([audioBlob], "audio.ogg", { type: "audio/ogg" }));
      };
      recorder.start();
      setRecording(true);
    } catch (e) {
      toast.error("Erro ao acessar microfone");
    }
  };

  const stopRecording = () => {
    if (!mediaRecorder) return;
    mediaRecorder.stop();
    setRecording(false);
  };

  const fileToDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  const sendMediaFile = async (file: File, mediaType: "audio" | "image" | "video" | "document", caption = "") => {
    if (!selectedConversation) return;
    if (file.size > 15 * 1024 * 1024) { toast.error("Arquivo acima de 15 MB."); return; }
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-send", {
        body: {
          inbox_id: selectedInboxId,
          conversation_id: selectedConversation.id,
          content: caption || (mediaType === "audio" ? "[áudio]" : file.name),
          media_url: await fileToDataUrl(file),
          media_type: mediaType,
          media_name: file.name,
        },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
    } catch (e: any) {
      toast.error("Erro ao enviar arquivo: " + e.message);
    } finally {
      setSending(false);
    }
  };

  const sendAudioFile = (file: File) => sendMediaFile(file, "audio");

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const type = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "document";
    sendMediaFile(file, type, newMessage.trim());
    setNewMessage("");
  };

  if (flagsLoading || loadingInboxes) {
    return <div className="flex-1 flex items-center justify-center p-12"><Loader2 className="animate-spin h-8 w-8 text-primary" /></div>;
  }

  const patchConversation = async (patch: Partial<Conversation>) => {
    if (!selectedConversation) return;
    const id = selectedConversation.id;
    const { error } = await (supabase as any).from("whatsapp_conversations").update(patch).eq("id", id);
    if (error) { toast.error("Não foi possível guardar. Aplique o SQL da fase 3 (estado, tipo e etiqueta)."); return; }
    setSelectedConversation((c) => (c && c.id === id ? { ...c, ...patch } : c));
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const unreadTotal = conversations.reduce((n, c) => n + (c.unread_count > 0 ? 1 : 0), 0);
  const activeTotal = conversations.filter((c) => c.conv_status !== "resolved" && (!!c.assigned_to || c.handoff_status === "pending")).length;
  const resolvedTotal = conversations.filter((c) => c.conv_status === "resolved").length;
  const matchesListFilter = (c: Conversation) => {
    if (listTab === "active" && (c.conv_status === "resolved" || !(c.assigned_to || c.handoff_status === "pending"))) return false;
    if (listTab === "resolved" && c.conv_status !== "resolved") return false;
    if (listTab === "recent" && c.conv_status === "resolved") return false;
    if (listFilter === "unread") return c.unread_count > 0;
    if (listFilter === "human") return !!c.assigned_to;
    if (listFilter === "pending") return c.handoff_status === "pending";
    if (listFilter === "bot") return !c.assigned_to && c.handoff_status !== "pending";
    return true;
  };

  if (!isEnabled("enable_whatsapp_integration")) {
    return (
      <AnimatedPage>
        <DashboardHeader title="WhatsApp Inbox" subtitle="Caixa de entrada desativada" />
        <AnimatedCard className="p-8 max-w-lg mx-auto text-center">
          <MessageSquare className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
          <h2 className="text-xl font-bold mb-2">Integração Desativada</h2>
          <p className="text-muted-foreground mb-6">
            Ative "WhatsApp Integration" em Configurações → Feature Flags.
          </p>
          <Button onClick={() => navigate("/admin?tab=configuracoes")}>
            Ativar Agora
          </Button>
        </AnimatedCard>
      </AnimatedPage>
    );
  }

  return (
    <AnimatedPage className="min-h-[32rem] h-[calc(100dvh-10rem)] md:h-[calc(100dvh-4rem)] flex flex-col">

      {/* Seletor de Caixa de Entrada no Topo */}
      <div className={`px-3 sm:px-6 py-2 bg-card border-b border-border flex flex-wrap items-center justify-between gap-2 ${mode === "calls" ? "" : "md:hidden"} ${mode === "chat" && selectedConversation ? "hidden" : ""}`}>
        <div className="inline-flex rounded-xl border border-border bg-secondary/40 p-0.5" role="tablist" aria-label="Conversas ou ligações">
          <button type="button" role="tab" aria-selected={mode === "chat"} onClick={() => setMode("chat")} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${mode === "chat" ? "bg-primary text-primary-foreground shadow-sm" : "text-foreground/80 hover:bg-secondary"}`}><MessageSquare className="h-4 w-4" />Conversas</button>
          <button type="button" role="tab" aria-selected={mode === "calls"} onClick={() => setMode("calls")} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${mode === "calls" ? "bg-primary text-primary-foreground shadow-sm" : "text-foreground/80 hover:bg-secondary"}`}><Phone className="h-4 w-4" />Ligações</button>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          <InboxIcon className="w-4 h-4 shrink-0 text-primary" />
          <span className="hidden lg:inline text-xs font-bold text-muted-foreground uppercase">Caixa:</span>
          {inboxes.length > 0 ? (
            <Select value={selectedInboxId} onValueChange={setSelectedInboxId}>
              <SelectTrigger className="h-9 w-full sm:w-60 text-sm font-semibold">
                <SelectValue placeholder="Selecione a Caixa..." />
              </SelectTrigger>
              <SelectContent>
                {inboxes.map((inbox) => (
                  <SelectItem key={inbox.id} value={inbox.id}>
                    {inbox.name} ({inbox.instance_name})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="text-xs text-amber-500 font-semibold">Nenhuma caixa de entrada atribuída ao seu usuário.</span>
          )}
        </div>
        {isAdmin && <div className="hidden lg:flex items-center gap-2"><Button size="sm" variant="outline" onClick={() => navigate("/admin?tab=whatsapp")}>Configurar caixas</Button><Button size="sm" variant="outline" onClick={() => navigate("/whatsapp-teams")}>Equipas e filas</Button></div>}
      </div>

      {mode === "calls" ? (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <Suspense fallback={<div className="flex justify-center p-12"><Loader2 className="animate-spin h-6 w-6 text-primary" /></div>}>
            <TelephonyPage workspaceOnly />
          </Suspense>
        </div>
      ) : (
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Trilho de caixas (desktop) */}
        <nav className="hidden md:flex w-14 shrink-0 flex-col items-center gap-2 border-r border-border bg-card py-3" aria-label="Caixas de entrada">
          {inboxes.map((inbox) => (
            <button key={inbox.id} type="button" title={`${inbox.name} (${inbox.instance_name})`} onClick={() => setSelectedInboxId(inbox.id)}
              className={`flex h-10 w-10 items-center justify-center rounded-xl text-xs font-bold text-white transition-all ${inboxColor(inbox.id)} ${selectedInboxId === inbox.id ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "opacity-60 hover:opacity-100"}`}>
              {inboxSigla(inbox.name)}
            </button>
          ))}
          <button type="button" title="Ligações" onClick={() => setMode("calls")} className="mt-1 flex h-10 w-10 items-center justify-center rounded-xl border border-border text-foreground/80 hover:bg-secondary"><Phone className="h-4 w-4" /></button>
          {isAdmin && <button type="button" title="Equipas e filas" onClick={() => navigate("/atendimento?tab=equipas")} className="mt-auto flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary"><Users className="h-4 w-4" /></button>}
        </nav>
        {/* Lista de Conversas */}
        <AnimatedCard className={`${selectedConversation ? "hidden md:flex" : "flex"} w-full md:w-96 shrink-0 min-h-0 flex-col border-r border-border bg-card`}>
          <div className="flex border-b border-border text-sm" role="tablist" aria-label="Lista de conversas">
            {([["recent", "Recentes", conversations.length - resolvedTotal], ["active", "Ativas", activeTotal], ["resolved", "Resolvidas", resolvedTotal]] as const).map(([v, label, n]) => (
              <button key={v} type="button" role="tab" aria-selected={listTab === v} onClick={() => setListTab(v)}
                className={`flex-1 px-3 py-2.5 font-medium transition-colors border-b-2 ${listTab === v ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
                {label} <span className="ml-1 rounded-full bg-secondary px-1.5 py-0.5 text-[10px]">{n}</span>
              </button>
            ))}
          </div>
          <div className="p-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar conversa..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 h-10 text-sm"
              />
            </div>
            <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Filtrar conversas">
              {LIST_FILTERS.map((f) => (
                <button key={f.value} type="button" onClick={() => setListFilter(f.value)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${listFilter === f.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-secondary/40 text-foreground/80 hover:bg-secondary"}`}>
                  {f.label}{f.value === "unread" && unreadTotal > 0 ? ` (${unreadTotal})` : ""}
                </button>
              ))}
            </div>
          </div>
          <ScrollArea className="flex-1 min-h-0">
            <div className="p-2 space-y-1">
              {loadingConversations ? (
                <div className="flex justify-center py-8"><Loader2 className="animate-spin h-6 w-6 text-muted-foreground" /></div>
              ) : conversations.length === 0 ? (
                <div className="text-center py-12 text-xs text-muted-foreground">Nenhuma conversa encontrada nesta caixa.</div>
              ) : conversations
                .filter((c) => matchesListFilter(c) && (
                  c.contact_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                  c.contact_phone.includes(searchTerm)
                ))
                .map((conv) => (
                  <button
                    key={conv.id}
                    onClick={() => handleSelectConversation(conv)}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl border-l-4 transition-colors text-left ${
                      selectedConversation?.id === conv.id
                        ? "bg-primary/10 border border-l-4 border-primary/40 border-l-primary"
                        : conv.unread_count > 0
                          ? "border-l-primary bg-secondary/40 hover:bg-secondary/60"
                          : "border-l-transparent hover:bg-secondary/50"
                    }`}
                  >
                    <Avatar className="h-11 w-11 shrink-0">
                      <AvatarImage src={conv.contact_avatar || undefined} alt={conv.contact_name || ""} />
                      <AvatarFallback>
                        {(conv.contact_name || conv.contact_phone).slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <p className={`text-sm truncate ${conv.unread_count > 0 ? "font-semibold" : "font-medium"}`}>{conv.contact_name || conv.contact_phone}</p>
                        <span className="text-xs text-muted-foreground shrink-0 ml-2">
                          {new Date(conv.last_message_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                      <p className="text-xs text-foreground/70 truncate">{conv.last_message_preview}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {conv.handoff_status === "pending" ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">Aguardando humano</span>
                          : conv.assigned_to ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">{conv.assigned_to === user?.id ? "Com você" : "Humano"}</span>
                          : <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-foreground/70">Bot</span>}
                        {conv.contact_kind === "personal" && <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300">Pessoal</span>}
                        {conv.conv_status === "resolved" && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">Resolvida</span>}
                        {conv.label && <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">{conv.label}</span>}
                        {conv.assigned_team_id && teamNames[conv.assigned_team_id] && <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-foreground/70">{teamNames[conv.assigned_team_id]}</span>}
                      </div>
                    </div>
                    {conv.unread_count > 0 && (
                      <Badge className="bg-primary text-primary-foreground ml-2 text-[10px] px-1.5 py-0.5">{conv.unread_count}</Badge>
                    )}
                  </button>
                ))}
            </div>
          </ScrollArea>
        </AnimatedCard>

        {/* Área do Chat */}
        <div className={`${selectedConversation ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col bg-background`}>
          {selectedConversation ? (
            <>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 p-2 sm:p-3 sm:px-6 border-b border-border bg-card">
                <Button variant="ghost" size="icon" className="md:hidden h-9 w-9 shrink-0" onClick={() => { setSelectedConversation(null); selectedConversationRef.current = null; }} aria-label="Voltar para a lista">
                  <ArrowLeft className="h-5 w-5" />
                </Button>
                <Avatar className="h-9 w-9 shrink-0">
                  <AvatarImage src={selectedConversation.contact_avatar || undefined} />
                  <AvatarFallback>
                    {(selectedConversation.contact_name || selectedConversation.contact_phone).slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm truncate">{selectedConversation.contact_name || selectedConversation.contact_phone}</p>
                  <p className="text-[10px] text-muted-foreground">{selectedConversation.contact_phone}</p>
                  {selectedConversation.assigned_team_id && <p className="text-[10px] mt-0.5 font-semibold text-primary">Fila: {teamNames[selectedConversation.assigned_team_id] || "Sector atribuído"}</p>}
                  <p className="text-[10px] mt-0.5 text-muted-foreground">
                    {selectedConversation.assigned_to
                      ? selectedConversation.assigned_to === user?.id ? "Atendimento assumido por si" : "Atendimento com outro responsável"
                      : selectedConversation.handoff_status === "pending" ? "A aguardar atendimento humano" : "Bot disponível"}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <select aria-label="Estado da conversa" value={selectedConversation.conv_status || "open"} onChange={(e) => patchConversation({ conv_status: e.target.value as Conversation["conv_status"] })} className="h-6 rounded-md border border-border bg-background px-1.5 text-[11px]">
                      <option value="open">Aberta</option><option value="pending">Pendente</option><option value="resolved">Resolvida</option>
                    </select>
                    <select aria-label="Tipo de contacto" value={selectedConversation.contact_kind || "lead"} onChange={(e) => patchConversation({ contact_kind: e.target.value as Conversation["contact_kind"] })} className="h-6 rounded-md border border-border bg-background px-1.5 text-[11px]">
                      <option value="lead">Lead</option><option value="personal">Pessoal</option>
                    </select>
                    <input aria-label="Etiqueta" placeholder="Etiqueta" defaultValue={selectedConversation.label || ""} key={selectedConversation.id} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (selectedConversation.label || "")) patchConversation({ label: v || null }); }} className="h-6 w-24 rounded-md border border-border bg-background px-1.5 text-[11px]" />
                  </div>
                </div>
                {(() => {
                  if (inboxes.find((i) => i.id === selectedConversation.inbox_id)?.provider !== "meta_cloud_api") return null;
                  const lastIn = [...messages].reverse().find((m) => m.direction === "in");
                  if (!lastIn) return null;
                  const left = 24 * 3600_000 - (Date.now() - new Date(lastIn.created_at).getTime());
                  if (left > 0) return <span className="shrink-0 rounded-md bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700" title="Prazo da API oficial para responder com texto livre">Janela oficial: {Math.floor(left / 3600_000)}h{String(Math.floor((left % 3600_000) / 60_000)).padStart(2, "0")} restantes</span>;
                  return <Button size="sm" variant="outline" className="shrink-0" title="O prazo da API oficial acabou. Abre a conversa no número direto da empresa e avisa o cliente" onClick={() => void continueOnDirectNumber()}>Janela encerrada: continuar no número direto</Button>;
                })()}
                <Button size="icon" variant="outline" className="h-9 w-9 shrink-0" onClick={() => setFicha360Open(true)} aria-label="Abrir ficha 360º do cliente" title="Ficha 360º do cliente"><UserSearch className="h-4 w-4" /></Button>
                {selectedConversation.assigned_to === user?.id || (selectedConversation.assigned_to && isAdmin)
                  ? <Button size="sm" variant="outline" onClick={handleResumeBot} disabled={handoffBusy}><Bot className="w-4 h-4 mr-1" /> Retomar bot</Button>
                  : !selectedConversation.assigned_to
                    ? <Button size="sm" variant="outline" onClick={handleTakeover} disabled={handoffBusy}><UserRound className="w-4 h-4 mr-1" /> Assumir</Button>
                    : <Button size="sm" variant="outline" disabled><UserRound className="w-4 h-4 mr-1" /> Em atendimento</Button>}
              </div>

              <Suspense fallback={null}><RepurchaseHint phone={selectedConversation.contact_phone} /></Suspense>
              <Suspense fallback={null}><ContactTimeHint conversationIds={[selectedConversation.id]} /></Suspense>
              <Suspense fallback={null}><ConversationNotesPanel conversationId={selectedConversation.id} /></Suspense>
              {selectedConversation.handoff_status === "pending" && (
                <div className="px-4 py-2 border-b border-amber-500/30 bg-amber-500/10 text-xs">
                  <p className="font-semibold text-amber-700 dark:text-amber-300">Transferência solicitada pelo assistente</p>
                  <p className="text-muted-foreground mt-0.5">{selectedConversation.handoff_reason || "É necessária intervenção humana."}</p>
                </div>
              )}
              {selectedConversation.assigned_to && (
                <div className="flex items-center justify-between gap-2 px-4 py-1.5 border-b border-border bg-secondary/50 text-xs">
                  <span className="flex items-center gap-1.5 text-muted-foreground"><Bot className="w-3.5 h-3.5" /> IA desativada nesta conversa</span>
                  {(selectedConversation.assigned_to === user?.id || isAdmin) && <button type="button" onClick={handleResumeBot} disabled={handoffBusy} className="font-semibold text-primary hover:underline">Reativar IA</button>}
                </div>
              )}
              {handoffEvents.length > 0 && (
                <details className="px-4 py-2 border-b border-border text-xs">
                  <summary className="cursor-pointer flex items-center gap-2 font-medium"><History className="w-3.5 h-3.5" /> Histórico de atendimento ({handoffEvents.length})</summary>
                  <div className="mt-2 space-y-2">
                    {handoffEvents.map((event) => (
                      <div key={event.id} className="border-l-2 border-border pl-2">
                        <p className="font-medium">{event.event_type === "requested" ? "Transferência solicitada" : event.event_type === "accepted" ? "Atendimento assumido" : "Bot retomado"}</p>
                        {event.reason && <p className="text-muted-foreground">{event.reason}</p>}
                        <p className="text-[10px] text-muted-foreground">{new Date(event.created_at).toLocaleString("pt-BR")}</p>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {selectedConversation && privateTelephonyReady && (
                <div className="px-4 py-2 border-b border-border flex justify-end">
                  <Button size="sm" variant="outline" onClick={openLinkCallDialog}>
                    <Link2 className="w-3.5 h-3.5 mr-2" /> Associar chamada recente
                  </Button>
                </div>
              )}

              <ScrollArea className="flex-1 min-h-0 p-2 sm:p-4">
                <div className="flex flex-col gap-3 max-w-2xl mx-auto w-full">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.direction === "out" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[88%] sm:max-w-[70%] break-words rounded-2xl px-3.5 py-2 text-sm shadow-sm ${
                          msg.direction === "out"
                            ? "bg-emerald-100 text-emerald-950 dark:bg-emerald-900 dark:text-emerald-50 rounded-br-none"
                            : "bg-secondary text-secondary-foreground rounded-bl-none border border-border"
                        }`}
                      >
                        {msg.media_type === "image" && msg.media_url ? (
                          <img src={msg.media_url} alt="" className="rounded-lg max-w-full sm:max-w-xs mb-1" />
                        ) : msg.media_type === "audio" && msg.media_url ? (
                          <audio controls src={msg.media_url} className="w-full max-w-[14rem] mb-1" />
                        ) : msg.media_type === "document" && msg.media_url ? (
                          <a href={msg.media_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 underline mb-1">
                            <ImageIcon className="w-4 h-4" />
                            {msg.media_name || "Documento"}
                          </a>
                        ) : (
                          <p className="whitespace-pre-wrap">{msg.content || "[mídia]"}</p>
                        )}
                        <div className="flex items-center justify-end gap-1 mt-1 text-[9px] opacity-70">
                          <span>{new Date(msg.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                          {msg.direction === "out" && msg.status && (
                            <span className={msg.status === "read" ? "text-blue-300" : msg.status === "delivered" ? "text-green-300" : ""}>
                              {msg.status === "read" || msg.status === "delivered" ? <CheckCheck className="w-3 h-3" /> : msg.status === "failed" ? <span title="Falha no envio">⚠</span> : <Clock className="w-3 h-3" />}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {privateCalls.length > 0 && (
                    <div className="pt-3 mt-2 border-t border-dashed border-border space-y-3">
                      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        <LockKeyhole className="w-3.5 h-3.5" /> Notas privadas de chamadas
                      </div>
                      {privateCalls.map((call) => {
                        const summary = privateCallSummaries.find((item) => item.call_session_id === call.id);
                        const recording = privateCallRecordings.find((item) => item.call_session_id === call.id && item.status === "available");
                        const consent = privateCallConsents.find((item) => item.call_session_id === call.id);
                        const isCallOwner = call.assigned_user_id === user?.id;
                        const activeCall = !["completed", "failed", "cancelled", "missed"].includes(call.status);
                        const consentClosed = Boolean(consent?.withdrawn_at) ||
                          ["refused", "withdrawn"].includes(consent?.caller_status ?? "") ||
                          ["refused", "withdrawn"].includes(consent?.callee_status ?? "");
                        const bothGranted = consent?.caller_status === "granted" && consent?.callee_status === "granted" && !consent.withdrawn_at;
                        const canSummarize = isCallOwner && call.status === "completed" && bothGranted;
                        return (
                          <div key={call.id} className="flex justify-start">
                            <div className="w-full max-w-[85%] rounded-2xl border border-primary/25 bg-primary/5 px-3.5 py-3 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="flex items-center gap-2 font-semibold"><Phone className="w-3.5 h-3.5" /> Nota privada da chamada</p>
                                <Badge variant="outline"><LockKeyhole className="w-3 h-3 mr-1" /> {isCallOwner ? "Só vendedor" : "Acesso temporário"}</Badge>
                              </div>
                              <p className="mt-1 text-[10px] text-muted-foreground">
                                {call.direction === "inbound" ? "Recebida" : call.direction === "outbound" ? "Efectuada" : "Interna"} · {new Date(call.started_at).toLocaleString("pt-PT")} · {call.remote_party || "Número não identificado"}
                              </p>
                              {consent && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  <Badge variant={consent.caller_status === "granted" ? "default" : "outline"}>Origem: {consent.caller_status}</Badge>
                                  <Badge variant={consent.callee_status === "granted" ? "default" : "outline"}>Destino: {consent.callee_status}</Badge>
                                  {consent.notice_presented_at && <span className="text-[10px] text-muted-foreground self-center">Aviso {consent.notice_version}</span>}
                                </div>
                              )}
                              {activeCall && recordingPolicy?.enabled && !consent?.notice_presented_at && (
                                <Button size="sm" variant="outline" className="mt-2" onClick={() => openNoticeDialog(call)}>Apresentar aviso de gravação</Button>
                              )}
                              {activeCall && recordingPolicy?.enabled && consent?.notice_presented_at && consentClosed && (
                                <Button size="sm" variant="outline" className="mt-2" onClick={() => openNoticeDialog(call)}>Apresentar novo aviso</Button>
                              )}
                              {activeCall && recordingPolicy?.enabled && consent?.notice_presented_at && !consentClosed && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {consent.caller_status === "pending" && <Button size="sm" variant="outline" onClick={() => openCallConsentDialog(call, "caller", "grant")}>Consentimento da origem</Button>}
                                  {consent.callee_status === "pending" && <Button size="sm" variant="outline" onClick={() => openCallConsentDialog(call, "callee", "grant")}>Consentimento do destino</Button>}
                                  {consent.caller_status === "pending" && <Button size="sm" variant="ghost" onClick={() => openCallConsentDialog(call, "caller", "refuse")}>Recusa da origem</Button>}
                                  {consent.callee_status === "pending" && <Button size="sm" variant="ghost" onClick={() => openCallConsentDialog(call, "callee", "refuse")}>Recusa do destino</Button>}
                                </div>
                              )}
                              {consent?.caller_status === "granted" && <Button size="sm" variant="ghost" className="mt-2" onClick={() => openCallConsentDialog(call, "caller", "withdraw")}>Retirar consentimento da origem</Button>}
                              {consent?.callee_status === "granted" && <Button size="sm" variant="ghost" className="mt-2" onClick={() => openCallConsentDialog(call, "callee", "withdraw")}>Retirar consentimento do destino</Button>}
                              {activeCall && !recordingPolicy?.enabled && (
                                <p className="mt-2 text-[10px] text-muted-foreground">Gravação desligada. O administrador ainda não activou a política de privacidade.</p>
                              )}
                              {summary ? (
                                <div className="mt-3 space-y-2">
                                  <p className="whitespace-pre-wrap">{summary.summary_text}</p>
                                  {summary.key_points?.length > 0 && (
                                    <div><p className="font-semibold text-muted-foreground mb-1">Pontos-chave</p><ul className="list-disc pl-4 space-y-1">{summary.key_points.map((point, index) => <li key={index}>{point}</li>)}</ul></div>
                                  )}
                                  {summary.follow_up_items?.length > 0 && (
                                    <div><p className="font-semibold text-muted-foreground mb-1">Próximos passos</p><ul className="list-disc pl-4 space-y-1">{summary.follow_up_items.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
                                  )}
                                  <p className="text-[10px] text-muted-foreground">Resumo gerado em {new Date(summary.generated_at).toLocaleString("pt-PT")}. Não foi enviado ao contacto.</p>
                                </div>
                              ) : (
                                <div className="mt-3">
                                  {canSummarize ? (
                                    <Button size="sm" variant="outline" onClick={() => setSummaryDialogCall(call)}>
                                      <FileText className="w-3.5 h-3.5 mr-2" /> Gerar resumo com IA
                                    </Button>
                                  ) : !isCallOwner ? (
                                    <p className="text-muted-foreground">Esta gravação foi partilhada temporariamente. O resumo continua privado do vendedor responsável.</p>
                                  ) : activeCall ? (
                                    <p className="text-muted-foreground">O resumo ficará disponível depois de a chamada terminar e de existir consentimento bilateral.</p>
                                  ) : (
                                    <p className="text-muted-foreground">Resumo bloqueado até existir consentimento válido dos dois participantes.</p>
                                  )}
                                </div>
                              )}
                              {recording && (
                                <div className="mt-3 pt-2 border-t border-border/70">
                                  {privateAudioUrls[recording.id] ? (
                                    <div className="space-y-2">
                                      <audio controls preload="none" className="w-full" src={privateAudioUrls[recording.id]} />
                                      <Button size="sm" variant="ghost" onClick={() => void openPrivateRecording(recording)}>Renovar acesso temporário</Button>
                                    </div>
                                  ) : (
                                    <Button size="sm" variant="ghost" onClick={() => void openPrivateRecording(recording)}>
                                      <FileAudio className="w-3.5 h-3.5 mr-2" /> Ouvir gravação privada
                                    </Button>
                                  )}
                                  {recording.retention_until && <p className="mt-1 text-[10px] text-muted-foreground">Retenção até {new Date(recording.retention_until).toLocaleDateString("pt-PT")}</p>}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>

              <div className="p-2 sm:p-3 border-t border-border bg-card pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                {suggestions.length > 0 && (
                  <div className="max-w-2xl mx-auto w-full mb-2 grid gap-1.5">
                    {suggestions.map((sg, i) => (
                      <button key={i} type="button" onClick={() => { setNewMessage(sg.text); setSuggestions([]); }}
                        className="text-left text-xs rounded-lg border border-primary/30 bg-primary/5 hover:bg-primary/10 p-2 transition-colors">
                        <span className="text-[9px] font-bold uppercase tracking-widest text-primary">{sg.tone}</span>
                        <span className="block whitespace-pre-wrap">{sg.text}</span>
                      </button>
                    ))}
                  </div>
                )}
                {quickOpen && (
                  <div className="max-w-2xl mx-auto w-full mb-2 rounded-lg border border-border bg-background p-2 text-xs space-y-1">
                    <p className="font-semibold">Serviços e planos (respostas rápidas)</p>
                    {quickReplies.length === 0 && <p className="text-muted-foreground">Nenhuma guardada. Escreva uma mensagem e clique em "Guardar atual".</p>}
                    {quickReplies.map((q, i) => (
                      <div key={i} className="flex items-start gap-1">
                        <button type="button" className="flex-1 text-left rounded border border-border p-1.5 hover:bg-secondary whitespace-pre-wrap" onClick={() => { setNewMessage(q); setQuickOpen(false); }}>{q}</button>
                        <button type="button" aria-label="Remover" className="p-1 text-muted-foreground hover:text-destructive" onClick={() => saveQuickReplies(quickReplies.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                    <Button size="sm" variant="outline" disabled={!newMessage.trim()} onClick={() => saveQuickReplies([...quickReplies, newMessage.trim()])}>Guardar atual</Button>
                  </div>
                )}
                <div className="flex items-center gap-2 max-w-2xl mx-auto w-full">
                  <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => setQuickOpen((v) => !v)} aria-label="Serviços e planos" title="Serviços e planos (respostas rápidas)"><FileText className="w-4 h-4" /></Button>
                  <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={suggestReply} disabled={suggesting || sending} aria-label="Sugerir resposta com IA" title="Sugerir resposta com IA">
                    {suggesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-primary" />}
                  </Button>
                  <div className="relative flex-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="absolute right-9 top-1/2 -translate-y-1/2 h-7 w-7 text-muted-foreground"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Anexar arquivo"
                    >
                      <Paperclip className="w-4 h-4" />
                    </Button>
                    <input type="file" ref={fileInputRef} onChange={handleFilePicked} className="hidden" accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx" />
                    <Button
                      variant={recording ? "secondary" : "ghost"}
                      size="icon"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 w-7 text-muted-foreground"
                      onClick={recording ? stopRecording : startRecording}
                      aria-label={recording ? "Parar gravação" : "Gravar áudio"}
                    >
                      {recording ? <MicOff className="w-4 h-4 text-destructive" /> : <Mic className="w-4 h-4" />}
                    </Button>
                    <Input
                      placeholder="Digite uma mensagem..."
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), handleSendMessage())}
                      className="pr-20 h-10 text-sm"
                      disabled={sending}
                    />
                  </div>
                  <Button onClick={handleSendMessage} disabled={sending || !newMessage.trim()} size="sm" className="h-9 px-3">
                    <Send className="w-4 h-4" />
                  </Button>
                  {(() => {
                    const provider = inboxes.find((inbox) => inbox.id === selectedInboxId)?.provider;
                    return provider && !["evolution_api", "go_evolution_api"].includes(provider) ? (
                      <Button type="button" variant="outline" size="sm" className="h-9 px-2" onClick={() => setInteractiveDialogOpen(true)} disabled={sending} title="Criar botões, lista ou carrossel">
                        <ListChecks className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Interactiva</span>
                      </Button>
                    ) : null;
                  })()}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground">
              <div className="text-center p-6">
                <MessageSquare className="w-12 h-12 mx-auto mb-3 opacity-25" />
                <p className="text-sm font-semibold">Nenhuma conversa selecionada</p>
                <p className="text-xs text-muted-foreground mt-1">Escolha uma conversa na lista lateral para visualizar e responder.</p>
              </div>
            </div>
          )}
        </div>
      </div>
      )}
      <Dialog open={ficha360Open} onOpenChange={setFicha360Open}>
        <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Ficha 360º do cliente</DialogTitle><DialogDescription>Pedidos, conversas, chamadas e oportunidades deste contato.</DialogDescription></DialogHeader>
          {ficha360Open && selectedConversation && (
            <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">A carregar…</div>}>
              <Customer360Panel key={selectedConversation.id} initialQuery={selectedConversation.contact_phone} />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={interactiveDialogOpen} onOpenChange={setInteractiveDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Compor mensagem interactiva</DialogTitle>
            <DialogDescription>Crie respostas rápidas, uma lista de opções ou um carrossel. A disponibilidade depende do fornecedor ligado a esta caixa.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Formato</label>
              <Select value={interactiveKind} onValueChange={(value: "buttons" | "list" | "carousel") => setInteractiveKind(value)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="buttons">Botões de resposta</SelectItem>
                  <SelectItem value="list">Lista de opções</SelectItem>
                  <SelectItem value="carousel" disabled={inboxes.find((inbox) => inbox.id === selectedInboxId)?.provider === "meta_cloud_api"}>Carrossel de cartões</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Texto principal</label>
              <Textarea value={interactiveBody} onChange={(event) => setInteractiveBody(event.target.value)} maxLength={1024} placeholder="Escreva a mensagem que acompanha as opções..." />
              <p className="text-xs text-muted-foreground text-right">{interactiveBody.length}/1024</p>
            </div>
            {interactiveKind === "buttons" && <div className="space-y-2">
              <div className="flex items-center justify-between"><label className="text-sm font-medium">Botões (máximo 3)</label><Button type="button" size="sm" variant="outline" disabled={interactiveButtons.length >= 3} onClick={() => setInteractiveButtons((items) => [...items, { id: `opcao_${items.length + 1}`, text: "" }])}><Plus className="h-3 w-3 mr-1" />Adicionar</Button></div>
              {interactiveButtons.map((button, index) => <div key={button.id} className="flex gap-2"><Input value={button.text} maxLength={20} placeholder={`Texto do botão ${index + 1}`} onChange={(event) => setInteractiveButtons((items) => items.map((item, i) => i === index ? { ...item, text: event.target.value } : item))} /><Button type="button" size="icon" variant="ghost" disabled={interactiveButtons.length === 1} onClick={() => setInteractiveButtons((items) => items.filter((_, i) => i !== index))} aria-label="Remover botão"><Trash2 className="h-4 w-4" /></Button></div>)}
            </div>}
            {interactiveKind === "list" && <div className="space-y-3">
              <div className="space-y-1"><label className="text-sm font-medium">Título da lista</label><Input value={interactiveTitle} maxLength={60} onChange={(event) => setInteractiveTitle(event.target.value)} placeholder="Escolha uma opção" /></div>
              <div className="space-y-1"><label className="text-sm font-medium">Texto do botão de abertura</label><Input value={interactiveButtonText} maxLength={20} onChange={(event) => setInteractiveButtonText(event.target.value)} /></div>
              <div className="flex items-center justify-between"><label className="text-sm font-medium">Opções (máximo 10)</label><Button type="button" size="sm" variant="outline" disabled={interactiveRows.length >= 10} onClick={() => setInteractiveRows((items) => [...items, { id: `opcao_${items.length + 1}`, title: "", description: "" }])}><Plus className="h-3 w-3 mr-1" />Adicionar</Button></div>
              {interactiveRows.map((row, index) => <div key={row.id} className="grid grid-cols-[1fr_1fr_auto] gap-2"><Input value={row.title} maxLength={24} placeholder={`Opção ${index + 1}`} onChange={(event) => setInteractiveRows((items) => items.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} /><Input value={row.description} maxLength={72} placeholder="Descrição opcional" onChange={(event) => setInteractiveRows((items) => items.map((item, i) => i === index ? { ...item, description: event.target.value } : item))} /><Button type="button" size="icon" variant="ghost" disabled={interactiveRows.length === 1} onClick={() => setInteractiveRows((items) => items.filter((_, i) => i !== index))} aria-label="Remover opção"><Trash2 className="h-4 w-4" /></Button></div>)}
            </div>}
            {interactiveKind === "carousel" && <div className="space-y-3">
              <div className="flex items-center justify-between"><label className="text-sm font-medium">Cartões (máximo 10)</label><Button type="button" size="sm" variant="outline" disabled={interactiveCards.length >= 10} onClick={() => setInteractiveCards((items) => [...items, { imageUrl: "", title: "", body: "", buttonText: "Ver produto", url: "" }])}><Plus className="h-3 w-3 mr-1" />Adicionar cartão</Button></div>
              {interactiveCards.map((card, index) => <div key={index} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between"><span className="text-sm font-medium">Cartão {index + 1}</span><Button type="button" size="icon" variant="ghost" disabled={interactiveCards.length === 1} onClick={() => setInteractiveCards((items) => items.filter((_, i) => i !== index))} aria-label="Remover cartão"><Trash2 className="h-4 w-4" /></Button></div>
                <Input value={card.imageUrl} onChange={(event) => setInteractiveCards((items) => items.map((item, i) => i === index ? { ...item, imageUrl: event.target.value } : item))} placeholder="URL HTTPS da imagem" />
                <Input value={card.title} maxLength={60} onChange={(event) => setInteractiveCards((items) => items.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} placeholder="Título do cartão" />
                <Input value={card.body} maxLength={160} onChange={(event) => setInteractiveCards((items) => items.map((item, i) => i === index ? { ...item, body: event.target.value } : item))} placeholder="Descrição opcional" />
                <div className="grid grid-cols-2 gap-2"><Input value={card.buttonText} maxLength={20} onChange={(event) => setInteractiveCards((items) => items.map((item, i) => i === index ? { ...item, buttonText: event.target.value } : item))} placeholder="Texto do botão" /><Input value={card.url} onChange={(event) => setInteractiveCards((items) => items.map((item, i) => i === index ? { ...item, url: event.target.value } : item))} placeholder="URL HTTPS de destino" /></div>
              </div>)}
            </div>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setInteractiveDialogOpen(false)} disabled={sending}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSendInteractive()} disabled={sending || !interactiveBody.trim()}>{sending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}Enviar mensagem</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Associar chamada a esta conversa</DialogTitle>
            <DialogDescription>São apresentadas chamadas em curso ou concluídas da tua conta cujo número coincide exactamente com o contacto seleccionado. A associação não envia qualquer mensagem ao cliente.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {linkCandidates.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">Não foram encontradas chamadas recentes com o mesmo número.</p>
            ) : linkCandidates.map((call) => (
              <div key={call.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{call.direction === "inbound" ? "Recebida" : "Efectuada"} · {call.remote_party}</p>
                  <p className="text-xs text-muted-foreground">{new Date(call.started_at).toLocaleString("pt-PT")}</p>
                </div>
                <Button size="sm" onClick={() => void linkCallToConversation(call)} disabled={privateCallsLoading}>Associar</Button>
              </div>
            ))}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setLinkDialogOpen(false)}>Fechar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(noticeDialogCall)} onOpenChange={(open) => { if (!open) { setNoticeDialogCall(null); setNoticeReadConfirmed(false); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Aviso de gravação e resumo por IA</DialogTitle>
            <DialogDescription>Este texto deve ser comunicado aos dois participantes antes de pedir qualquer consentimento.</DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border bg-muted/40 p-3 text-sm leading-relaxed space-y-2">
            <p>Esta chamada poderá ser gravada, transcrita e analisada por inteligência artificial para produzir um resumo privado de apoio ao vendedor. O resumo não será enviado ao contacto nem publicado na timeline partilhada do CRM.</p>
            <p>O áudio será guardado num espaço privado durante {recordingPolicy?.retention_days ?? "o prazo definido na política"} dias. A recusa não impede o atendimento. Cada participante pode retirar o consentimento; nesse caso, o acesso ao áudio é bloqueado e a eliminação é iniciada.</p>
            <p className="text-xs text-muted-foreground">Versão do aviso: {recordingPolicy?.notice_version ?? "não definida"}.</p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={noticeReadConfirmed} onCheckedChange={(checked) => setNoticeReadConfirmed(checked === true)} />
            <span>Confirmo que li este aviso e o comuniquei aos dois participantes antes de registar as respostas.</span>
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoticeDialogCall(null)}>Cancelar</Button>
            <Button onClick={() => void saveNoticePresented()} disabled={!noticeReadConfirmed}>Registar aviso apresentado</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(consentDialogCall)} onOpenChange={(open) => { if (!open) { setConsentDialogCall(null); setConsentConfirmed(false); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{consentAction === "grant" ? "Registar consentimento" : consentAction === "refuse" ? "Registar recusa" : "Retirar consentimento"}</DialogTitle>
            <DialogDescription>
              {consentAction === "grant"
                ? "Confirma apenas depois de o participante ter recebido o aviso e autorizado expressamente a gravação."
                : consentAction === "refuse"
                  ? "A recusa bloqueia a gravação desta chamada."
                  : "A retirada bloqueia o acesso e coloca a gravação existente para eliminação."}
            </DialogDescription>
          </DialogHeader>
          {consentAction === "grant" && (
            <div className="space-y-4">
              <Select value={consentMethod} onValueChange={setConsentMethod}>
                <SelectTrigger><SelectValue placeholder="Método de consentimento" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="verbal">Consentimento verbal</SelectItem>
                  <SelectItem value="written">Consentimento escrito</SelectItem>
                </SelectContent>
              </Select>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={consentConfirmed} onCheckedChange={(checked) => setConsentConfirmed(checked === true)} />
                <span>Confirmo que este participante foi informado e autorizou expressamente a gravação.</span>
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConsentDialogCall(null)}>Cancelar</Button>
            <Button variant={consentAction === "withdraw" ? "destructive" : "default"} onClick={() => void saveCallConsent()} disabled={consentAction === "grant" && !consentConfirmed}>
              {consentAction === "grant" ? "Confirmar consentimento" : consentAction === "refuse" ? "Registar recusa" : "Retirar consentimento"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(summaryDialogCall)} onOpenChange={(open) => { if (!open) { setSummaryDialogCall(null); setSummaryTranscript(""); } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Resumo privado da chamada</DialogTitle>
            <DialogDescription>Cola a transcrição para gerar o resumo. O texto é enviado à IA, não fica guardado e o resultado aparece apenas como nota privada nesta conversa.</DialogDescription>
          </DialogHeader>
          <Textarea value={summaryTranscript} onChange={(event) => setSummaryTranscript(event.target.value)} rows={9} placeholder="Cola aqui a transcrição da chamada..." />
          <DialogFooter>
            <Button variant="outline" onClick={() => setSummaryDialogCall(null)}>Cancelar</Button>
            <Button onClick={() => void generatePrivateCallSummary()} disabled={summaryTranscript.trim().length < 40 || privateCallsLoading}>Gerar resumo</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AnimatedPage>
  );
}
