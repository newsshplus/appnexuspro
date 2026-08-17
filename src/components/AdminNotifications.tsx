import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AnimatedCard } from "./AnimatedComponents";
import { Bell, Send, Loader2, Users, User, Eye, Clock, ChevronDown, ChevronUp, Trash2, Pencil, X, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

interface Profile {
  id: string;
  email: string;
  full_name: string;
}

interface NotifRow {
  id: string;
  title: string;
  message: string;
  target_type: string;
  created_at: string;
}

interface ReadDetail {
  user_id: string;
  read_at: string;
  user_email?: string;
  user_name?: string;
  view_count?: number;
  all_reads?: string[]; // all read_at timestamps
}

const AdminNotifications = () => {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [targetType, setTargetType] = useState<"all" | "specific">("all");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<NotifRow[]>([]);
  const [expandedNotif, setExpandedNotif] = useState<string | null>(null);
  const [readDetails, setReadDetails] = useState<Record<string, ReadDetail[]>>({});
  const [expandedUser, setExpandedUser] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editMessage, setEditMessage] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = useCallback(async () => {
    const [{ data: profs }, { data: notifs }] = await Promise.all([
      supabase.from("profiles").select("id, email, full_name"),
      supabase.from("notifications" as any).select("*").order("created_at", { ascending: false }).limit(30),
    ]);
    setProfiles(profs || []);
    setHistory((notifs || []) as unknown as NotifRow[]);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const handleSend = async () => {
    if (!title.trim() || !message.trim()) return;
    setSending(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const { data: notif, error } = await supabase.from("notifications" as any).insert({
        sender_id: user.id,
        title: title.trim(),
        message: message.trim(),
        target_type: targetType,
      } as any).select().single();

      if (error) throw error;

      if (targetType === "specific" && selectedUsers.length > 0 && notif) {
        await supabase.from("notification_targets" as any).insert(
          selectedUsers.map(uid => ({ notification_id: (notif as any).id, user_id: uid })) as any
        );
      }

      toast.success("Notificação enviada!");
      setTitle(""); setMessage(""); setSelectedUsers([]);
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from("notifications" as any).delete().eq("id", id);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success("Notificação excluída.");
      setHistory(prev => prev.filter(n => n.id !== id));
      if (expandedNotif === id) setExpandedNotif(null);
    }
  };

  const startEdit = (n: NotifRow) => {
    setEditingId(n.id);
    setEditTitle(n.title);
    setEditMessage(n.message);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle("");
    setEditMessage("");
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editTitle.trim() || !editMessage.trim()) return;
    setSavingEdit(true);
    const { error } = await supabase.from("notifications" as any)
      .update({ title: editTitle.trim(), message: editMessage.trim() } as any)
      .eq("id", editingId);
    setSavingEdit(false);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success("Notificação atualizada.");
      setHistory(prev => prev.map(n => n.id === editingId ? { ...n, title: editTitle.trim(), message: editMessage.trim() } : n));
      cancelEdit();
    }
  };

  const loadReads = async (notifId: string) => {
    if (expandedNotif === notifId) {
      setExpandedNotif(null);
      return;
    }
    const { data } = await supabase.from("notification_reads" as any)
      .select("user_id, read_at")
      .eq("notification_id", notifId)
      .order("read_at", { ascending: true });

    // Group by user_id, count views, and store all timestamps
    const userMap = new Map<string, { count: number; last_read_at: string; all_reads: string[] }>();
    (data || []).forEach((r: any) => {
      const existing = userMap.get(r.user_id);
      if (existing) {
        existing.count++;
        existing.all_reads.push(r.read_at);
        if (r.read_at > existing.last_read_at) existing.last_read_at = r.read_at;
      } else {
        userMap.set(r.user_id, { count: 1, last_read_at: r.read_at, all_reads: [r.read_at] });
      }
    });

    const details: ReadDetail[] = Array.from(userMap.entries()).map(([userId, info]) => {
      const prof = profiles.find(p => p.id === userId);
      return {
        user_id: userId,
        read_at: info.last_read_at,
        user_email: prof?.email || "—",
        user_name: prof?.full_name || "",
        view_count: info.count,
        all_reads: info.all_reads.sort((a, b) => new Date(b).getTime() - new Date(a).getTime()),
      };
    });

    setReadDetails(prev => ({ ...prev, [notifId]: details }));
    setExpandedNotif(notifId);
  };

  const formatDate = (d: string) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-6">
      {/* Send Notification */}
      <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
        <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
          <Bell className="w-4 h-4 text-primary" /> Enviar Notificação
        </h3>
        <div className="space-y-4">
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Título da notificação" className="bg-secondary/50" />
          <Textarea value={message} onChange={e => setMessage(e.target.value)} placeholder="Mensagem..." rows={3} className="bg-secondary/50 resize-none" />

          <div className="flex items-center gap-4">
            <label className="text-xs font-mono text-muted-foreground">Destinatários:</label>
            <div className="flex gap-2">
              <button onClick={() => setTargetType("all")}
                className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors ${targetType === "all" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>
                <Users className="w-3 h-3 inline mr-1" /> Todos
              </button>
              <button onClick={() => setTargetType("specific")}
                className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors ${targetType === "specific" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>
                <User className="w-3 h-3 inline mr-1" /> Específicos
              </button>
            </div>
          </div>

          {targetType === "specific" && (
            <div className="flex flex-wrap gap-2 p-3 bg-secondary/30 border border-border rounded-lg max-h-40 overflow-y-auto">
              {profiles.map(p => {
                const sel = selectedUsers.includes(p.id);
                return (
                  <button key={p.id} onClick={() => setSelectedUsers(prev => sel ? prev.filter(id => id !== p.id) : [...prev, p.id])}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${sel ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground border border-border hover:bg-secondary"}`}>
                    {p.full_name || p.email}
                  </button>
                );
              })}
            </div>
          )}

          <Button onClick={handleSend} disabled={sending || !title.trim() || !message.trim()} className="gap-2 font-mono">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Enviar
          </Button>
        </div>
      </AnimatedCard>

      {/* History */}
      <AnimatedCard delay={0.05} className="rounded-xl border border-border bg-card p-6">
        <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2 mb-4">
          <Clock className="w-4 h-4 text-primary" /> Histórico de Notificações
        </h3>
        {history.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-6">Nenhuma notificação enviada.</p>
        ) : (
          <div className="space-y-3">
            {history.map(n => (
              <div key={n.id} className="border border-border rounded-lg overflow-hidden">
                {editingId === n.id ? (
                  <div className="px-4 py-3 space-y-3">
                    <Input value={editTitle} onChange={e => setEditTitle(e.target.value)} placeholder="Título" className="bg-secondary/50 h-9 text-sm" />
                    <Textarea value={editMessage} onChange={e => setEditMessage(e.target.value)} rows={2} className="bg-secondary/50 resize-none text-sm" />
                    <div className="flex gap-2">
                      <Button size="sm" onClick={handleSaveEdit} disabled={savingEdit || !editTitle.trim() || !editMessage.trim()} className="gap-1.5 font-mono text-xs">
                        {savingEdit ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Salvar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={cancelEdit} className="gap-1.5 font-mono text-xs">
                        <X className="w-3 h-3" /> Cancelar
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between px-4 py-3 hover:bg-secondary/30 transition-colors">
                      <button onClick={() => loadReads(n.id)} className="flex-1 text-left min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-foreground">{n.title}</span>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                            {n.target_type === "all" ? "Todos" : "Específicos"}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{n.message}</p>
                      </button>
                      <div className="flex items-center gap-1.5 ml-2 flex-shrink-0">
                        <span className="text-[9px] font-mono text-muted-foreground/60">{formatDate(n.created_at)}</span>
                        <button onClick={() => startEdit(n)} className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors" title="Editar">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleDelete(n.id)} className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors" title="Excluir">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => loadReads(n.id)} className="p-1">
                          {expandedNotif === n.id ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
                        </button>
                      </div>
                    </div>
                    {expandedNotif === n.id && (
                      <div className="px-4 py-3 border-t border-border bg-secondary/20">
                        <div className="flex items-center gap-1.5 mb-2">
                          <Eye className="w-3.5 h-3.5 text-primary" />
                          <span className="text-xs font-mono font-bold text-foreground">
                            Leituras ({readDetails[n.id]?.length || 0})
                          </span>
                        </div>
                        {(!readDetails[n.id] || readDetails[n.id].length === 0) ? (
                          <p className="text-[10px] text-muted-foreground">Nenhuma leitura registrada.</p>
                        ) : (
                          <div className="space-y-1 max-h-60 overflow-y-auto">
                            {readDetails[n.id].map((r, i) => {
                              const userKey = `${n.id}-${r.user_id}`;
                              const isExpanded = expandedUser === userKey;
                              return (
                                <div key={i}>
                                  <button
                                    onClick={() => setExpandedUser(isExpanded ? null : userKey)}
                                    className="w-full flex items-center justify-between text-[11px] px-2 py-1.5 rounded bg-background/50 hover:bg-background/80 transition-colors cursor-pointer"
                                  >
                                    <span className="text-foreground font-medium">{r.user_name || r.user_email}</span>
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-primary text-[10px]">{r.view_count || 1}x</span>
                                      <span className="font-mono text-muted-foreground/60">{formatDate(r.read_at)}</span>
                                      {(r.view_count || 1) > 1 && (
                                        isExpanded ? <ChevronUp className="w-3 h-3 text-muted-foreground" /> : <ChevronDown className="w-3 h-3 text-muted-foreground" />
                                      )}
                                    </div>
                                  </button>
                                  {isExpanded && r.all_reads && (
                                    <div className="ml-4 mt-1 mb-1 space-y-0.5 border-l-2 border-primary/20 pl-2">
                                      {r.all_reads.map((readAt, j) => (
                                        <div key={j} className="text-[10px] font-mono text-muted-foreground py-0.5">
                                          📖 {new Date(readAt).toLocaleString("pt-BR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </AnimatedCard>
    </div>
  );
};

export default AdminNotifications;
