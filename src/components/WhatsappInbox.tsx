"use client";

import { useState, useEffect, useRef, useCallback } from "react";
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
import {
  MessageSquare, Send, Paperclip, Mic, MicOff, X, Search, ChevronLeft, Bell,
  MoreVertical, CheckCheck, Clock, Loader2, Smile, ImageIcon
} from "lucide-react";
import { toast } from "sonner";

interface Conversation {
  id: string;
  contact_phone: string;
  contact_name: string | null;
  contact_avatar: string | null;
  last_message_at: string;
  last_message_preview: string;
  unread_count: number;
  status: string;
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
  const { user } = useAuth();
  const { isEnabled, loading: flagsLoading } = useFeatureFlags();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);
  const [audioChunks, setAudioChunks] = useState<Blob[]>([]);

  useEffect(() => {
    const loadConversations = async () => {
      if (!isEnabled("enable_whatsapp_integration")) return;
      setLoading(true);
      try {
        const { data } = await (supabase as any)
          .from("whatsapp_conversations")
          .select("*")
          .order("last_message_at", { ascending: false })
          .limit(50);
        setConversations(data || []);
      } catch (e: any) {
        toast.error("Erro ao carregar conversas: " + e.message);
      } finally {
        setLoading(false);
      }
    };
    loadConversations();

    // Real-time subscription para novas mensagens
    const channel = supabase
      .channel("whatsapp-messages")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "whatsapp_messages" },
        (payload) => {
          const newMsg = payload.new as Message;
          setMessages((prev) => [...prev, newMsg]);
          // Atualiza preview na lista de conversas
          setConversations((prev) =>
            prev.map((c) =>
              c.id === newMsg.conversation_id
                ? { ...c, last_message_preview: newMsg.content || "[mídia]", last_message_at: newMsg.created_at, unread_count: newMsg.direction === "in" ? c.unread_count + 1 : c.unread_count }
                : c
            )
          );
          scrollToBottom();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isEnabled]);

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

  const handleSelectConversation = (conversation: Conversation) => {
    setSelectedConversation(conversation);
    loadMessages(conversation.id);
    // Marcar como lida
    if (conversation.unread_count > 0) {
      (supabase as any).from("whatsapp_conversations").update({ unread_count: 0 }).eq("id", conversation.id);
      setConversations((prev) => prev.map((c) => (c.id === conversation.id ? { ...c, unread_count: 0 } : c)));
    }
  };

  const handleSendMessage = async () => {
    if (!selectedConversation || (!newMessage.trim() && !audioChunks.length)) return;
    setSending(true);

    try {
      const content = newMessage.trim();
      await supabase.functions.invoke("whatsapp-send", {
        body: {
          inbox_id: (await getInboxId()),
          conversation_id: selectedConversation.id,
          content,
        },
      });
      setNewMessage("");
      setAudioChunks([]);
    } catch (e: any) {
      toast.error("Erro ao enviar: " + e.message);
    } finally {
      setSending(false);
    }
  };

  const getInboxId = async () => {
    const { data } = await (supabase as any).from("whatsapp_inboxes").select("id").limit(1).single();
    return data?.id;
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      setMediaRecorder(recorder);
      setAudioChunks([]);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) setAudioChunks((prev) => [...prev, e.data]);
      };
      recorder.start();
      setRecording(true);
    } catch (e) {
      toast.error("Erro ao acessar microfone");
    }
  };

  const stopRecording = async () => {
    if (!mediaRecorder) return;
    mediaRecorder.stop();
    mediaRecorder.onstop = async () => {
      const audioBlob = new Blob(audioChunks, { type: "audio/ogg; codecs=opus" });
      const audioFile = new File([audioBlob], "audio.ogg", { type: "audio/ogg" });
      await sendAudioFile(audioFile);
    };
    setRecording(false);
  };

  const sendAudioFile = async (file: File) => {
    if (!selectedConversation) return;
    setSending(true);
    try {
      // Converte para base64
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.readAsDataURL(file);
      });

      await supabase.functions.invoke("whatsapp-send", {
        body: {
          inbox_id: await getInboxId(),
          conversation_id: selectedConversation.id,
          content: "[áudio]",
          media_url: base64,
          media_type: "audio",
        },
      });
      setAudioChunks([]);
    } catch (e: any) {
      toast.error("Erro ao enviar áudio: " + e.message);
    } finally {
      setSending(false);
    }
  };

  if (flagsLoading) return <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin h-8 w-8" /></div>;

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
          <Button onClick={() => window.location.href = "/configuracoes?tab=feature-flags"}>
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

      <div className="flex-1 flex overflow-hidden">
        {/* Lista de Conversas */}
        <AnimatedCard className="w-full md:w-96 flex flex-col border-r border-border bg-card">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h3 className="font-semibold">Conversas</h3>
            <Badge variant="secondary">{conversations.length}</Badge>
          </div>
          <div className="mx-4 mb-4 relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar conversa..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
          </div>
          <ScrollArea className="flex-1">
            <div className="p-4 space-y-2">
              {loading ? (
                <div className="flex justify-center py-8"><Loader2 className="animate-spin h-6 w-6" /></div>
              ) : conversations
                .filter((c) =>
                  c.contact_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                  c.contact_phone.includes(searchTerm)
                )
                .map((conv) => (
                  <button
                    key={conv.id}
                    onClick={() => handleSelectConversation(conv)}
                    className={`w-full flex items-center gap-3 p-3 rounded-lg transition-colors ${
                      selectedConversation?.id === conv.id
                        ? "bg-primary/10 border border-primary/30"
                        : "hover:bg-secondary/50"
                    }`}
                  >
                    <Avatar className="h-12 w-12">
                      <AvatarImage src={conv.contact_avatar || undefined} alt={conv.contact_name || ""} />
                      <AvatarFallback>
                        {(conv.contact_name || conv.contact_phone).slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <p className="font-medium truncate">{conv.contact_name || conv.contact_phone}</p>
                        <span className="text-[10px] text-muted-foreground">
                          {new Date(conv.last_message_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground truncate">{conv.last_message_preview}</p>
                    </div>
                    {conv.unread_count > 0 && (
                      <Badge className="bg-primary text-primary-foreground ml-2">{conv.unread_count}</Badge>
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
              <div className="flex items-center gap-4 p-4 border-b border-border">
                <Avatar className="h-10 w-10">
                  <AvatarImage src={selectedConversation.contact_avatar || undefined} />
                  <AvatarFallback>
                    {(selectedConversation.contact_name || selectedConversation.contact_phone).slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="font-semibold">{selectedConversation.contact_name || selectedConversation.contact_phone}</p>
                  <p className="text-xs text-muted-foreground">{selectedConversation.contact_phone}</p>
                </div>
              </div>
              <ScrollArea className="flex-1 p-4">
                <div className="flex flex-col gap-3 max-w-2xl mx-auto w-full">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.direction === "out" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[70%] rounded-2xl px-4 py-2 ${
                          msg.direction === "out"
                            ? "bg-primary text-primary-foreground rounded-br-none"
                            : "bg-secondary text-secondary-foreground rounded-bl-none"
                        }`}
                      >
                        {msg.media_type === "image" && msg.media_url ? (
                          <img src={msg.media_url} alt="" className="rounded-lg max-w-xs" />
                        ) : msg.media_type === "audio" && msg.media_url ? (
                          <audio controls src={msg.media_url} className="w-48" />
                        ) : msg.media_type === "document" && msg.media_url ? (
                          <a href={msg.media_url} target="_blank" className="flex items-center gap-2 text-sm underline">
                            <ImageIcon className="w-4 h-4" />
                            {msg.media_name || "Documento"}
                          </a>
                        ) : (
                          <p className="whitespace-pre-wrap">{msg.content || "[mídia]"}</p>
                        )}
                        <div className="flex items-center gap-1 mt-1 text-[10px] opacity-70">
                          <span>{new Date(msg.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                          {msg.direction === "out" && msg.status && (
                            <span className={msg.status === "read" ? "text-blue-400" : msg.status === "delivered" ? "text-green-400" : ""}>
                              {msg.status === "read" ? <CheckCheck className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>
              <div className="p-4 border-t border-border bg-card">
                <div className="flex items-end gap-2 max-w-2xl mx-auto w-full">
                  <div className="relative flex-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="absolute right-10 bottom-2"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Anexar arquivo"
                    >
                      <Paperclip className="w-5 h-5" />
                    </Button>
                    <input type="file" ref={fileInputRef} className="hidden" accept="image/*,video/*,audio/*,.pdf,.doc,.xls" />
                    <Button
                      variant={recording ? "secondary" : "ghost"}
                      size="icon"
                      className="absolute right-2 bottom-2"
                      onClick={recording ? stopRecording : startRecording}
                      aria-label={recording ? "Parar gravação" : "Gravar áudio"}
                    >
                      {recording ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </Button>
                    <Input
                      placeholder="Digite uma mensagem..."
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), handleSendMessage())}
                      className="pr-16 h-10"
                      disabled={sending}
                    />
                  </div>
                  <Button onClick={handleSendMessage} disabled={sending || (!newMessage.trim() && !audioChunks.length)} size="icon">
                    <Send className="w-5 h-5" />
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground">
              <div className="text-center">
                <MessageSquare className="w-16 h-16 mx-auto mb-4 opacity-30" />
                <p className="text-lg">Selecione uma conversa ao lado</p>
                <p className="text-sm mt-1">Ou clique em "Nova conversa" para iniciar</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </AnimatedPage>
  );
}