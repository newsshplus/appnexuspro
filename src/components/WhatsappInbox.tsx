"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { AnimatedCard, AnimatedPage } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sparkles, MessageSquare, Send, Paperclip, Mic, MicOff, Search, CheckCheck, Clock, Loader2, ImageIcon, Inbox as InboxIcon, UserRound, Bot, History
} from "lucide-react";
import { toast } from "sonner";
import { edgeErrorMessage } from "@/lib/edgeError";

interface Inbox {
  id: string;
  name: string;
  instance_name: string;
  status: string;
}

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
  bot_paused_until?: string | null;
  handoff_status?: "none" | "pending" | "accepted" | "resolved";
  handoff_reason?: string | null;
  handoff_requested_at?: string | null;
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

export default function WhatsappInbox() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const { isEnabled, loading: flagsLoading } = useFeatureFlags();

  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const [selectedInboxId, setSelectedInboxId] = useState<string>("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [handoffEvents, setHandoffEvents] = useState<HandoffEvent[]>([]);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);

  const [loadingInboxes, setLoadingInboxes] = useState(true);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [sending, setSending] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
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
          const { data } = await (supabase as any).from("whatsapp_inboxes").select("id, name, instance_name, status").order("name");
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
              .select("id, name, instance_name, status")
              .in("id", inboxIds)
              .order("name");
            accessibleInboxes = data || [];
          }
        }

        setInboxes(accessibleInboxes);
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
          setSelectedConversation(null);
          setMessages([]);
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

  const handleTakeover = async () => {
    if (!selectedConversation || !user || handoffBusy) return;
    setHandoffBusy(true);
    try {
      const { data, error } = await (supabase as any).from("whatsapp_conversations")
        .update({ assigned_to: user.id, bot_paused_until: null, handoff_status: "accepted" })
        .eq("id", selectedConversation.id).is("assigned_to", null).select("*").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Esta conversa já foi assumida por outra pessoa. Actualize a lista.");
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
    <AnimatedPage className="h-[calc(100vh-4rem)] flex flex-col">
      <DashboardHeader
        title="WhatsApp Inbox"
        subtitle={selectedConversation
          ? `Conversando com ${selectedConversation.contact_name || selectedConversation.contact_phone}`
          : "Selecione uma conversa para começar"}
      />

      {/* Seletor de Caixa de Entrada no Topo */}
      <div className="px-6 py-2 bg-card border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2">
          <InboxIcon className="w-4 h-4 text-primary" />
          <span className="text-xs font-bold text-muted-foreground uppercase">Caixa de Entrada:</span>
          {inboxes.length > 0 ? (
            <Select value={selectedInboxId} onValueChange={setSelectedInboxId}>
              <SelectTrigger className="h-8 w-60 text-xs font-semibold">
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
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Lista de Conversas */}
        <AnimatedCard className="w-full md:w-96 flex flex-col border-r border-border bg-card">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h3 className="font-semibold text-sm">Conversas</h3>
            <Badge variant="secondary">{conversations.length}</Badge>
          </div>
          <div className="p-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar conversa..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 h-8 text-xs"
              />
            </div>
          </div>
          <ScrollArea className="flex-1">
            <div className="p-2 space-y-1">
              {loadingConversations ? (
                <div className="flex justify-center py-8"><Loader2 className="animate-spin h-6 w-6 text-muted-foreground" /></div>
              ) : conversations.length === 0 ? (
                <div className="text-center py-12 text-xs text-muted-foreground">Nenhuma conversa encontrada nesta caixa.</div>
              ) : conversations
                .filter((c) =>
                  c.contact_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                  c.contact_phone.includes(searchTerm)
                )
                .map((conv) => (
                  <button
                    key={conv.id}
                    onClick={() => handleSelectConversation(conv)}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-lg transition-colors text-left ${
                      selectedConversation?.id === conv.id
                        ? "bg-primary/10 border border-primary/30"
                        : "hover:bg-secondary/50"
                    }`}
                  >
                    <Avatar className="h-10 w-10">
                      <AvatarImage src={conv.contact_avatar || undefined} alt={conv.contact_name || ""} />
                      <AvatarFallback>
                        {(conv.contact_name || conv.contact_phone).slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <p className="font-medium text-xs truncate">{conv.contact_name || conv.contact_phone}</p>
                        <span className="text-[10px] text-muted-foreground">
                          {new Date(conv.last_message_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">{conv.last_message_preview}</p>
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
        <div className="flex-1 flex flex-col bg-background">
          {selectedConversation ? (
            <>
              <div className="flex items-center gap-3 p-3 px-6 border-b border-border bg-card">
                <Avatar className="h-9 w-9">
                  <AvatarImage src={selectedConversation.contact_avatar || undefined} />
                  <AvatarFallback>
                    {(selectedConversation.contact_name || selectedConversation.contact_phone).slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm">{selectedConversation.contact_name || selectedConversation.contact_phone}</p>
                  <p className="text-[10px] text-muted-foreground">{selectedConversation.contact_phone}</p>
                  <p className="text-[10px] mt-0.5 text-muted-foreground">
                    {selectedConversation.assigned_to
                      ? selectedConversation.assigned_to === user?.id ? "Atendimento assumido por si" : "Atendimento com outro responsável"
                      : selectedConversation.handoff_status === "pending" ? "A aguardar atendimento humano" : "Bot disponível"}
                  </p>
                </div>
                {selectedConversation.assigned_to === user?.id || (selectedConversation.assigned_to && isAdmin)
                  ? <Button size="sm" variant="outline" onClick={handleResumeBot} disabled={handoffBusy}><Bot className="w-4 h-4 mr-1" /> Retomar bot</Button>
                  : !selectedConversation.assigned_to
                    ? <Button size="sm" variant="outline" onClick={handleTakeover} disabled={handoffBusy}><UserRound className="w-4 h-4 mr-1" /> Assumir</Button>
                    : <Button size="sm" variant="outline" disabled><UserRound className="w-4 h-4 mr-1" /> Em atendimento</Button>}
              </div>

              {selectedConversation.handoff_status === "pending" && (
                <div className="px-4 py-2 border-b border-amber-500/30 bg-amber-500/10 text-xs">
                  <p className="font-semibold text-amber-700 dark:text-amber-300">Transferência solicitada pelo assistente</p>
                  <p className="text-muted-foreground mt-0.5">{selectedConversation.handoff_reason || "É necessária intervenção humana."}</p>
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

              <ScrollArea className="flex-1 p-4">
                <div className="flex flex-col gap-3 max-w-2xl mx-auto w-full">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.direction === "out" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[70%] rounded-2xl px-3.5 py-2 text-xs shadow-sm ${
                          msg.direction === "out"
                            ? "bg-primary text-primary-foreground rounded-br-none"
                            : "bg-secondary text-secondary-foreground rounded-bl-none border border-border"
                        }`}
                      >
                        {msg.media_type === "image" && msg.media_url ? (
                          <img src={msg.media_url} alt="" className="rounded-lg max-w-xs mb-1" />
                        ) : msg.media_type === "audio" && msg.media_url ? (
                          <audio controls src={msg.media_url} className="w-48 mb-1" />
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
                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>

              <div className="p-3 border-t border-border bg-card">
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
                <div className="flex items-center gap-2 max-w-2xl mx-auto w-full">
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
                      className="pr-16 h-9 text-xs"
                      disabled={sending}
                    />
                  </div>
                  <Button onClick={handleSendMessage} disabled={sending || !newMessage.trim()} size="sm" className="h-9 px-3">
                    <Send className="w-4 h-4" />
                  </Button>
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
    </AnimatedPage>
  );
}
