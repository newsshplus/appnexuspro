import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AnimatedCard } from "./AnimatedComponents";
import { Activity, Calendar, User, ChevronDown, ChevronUp, Trash2, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface LogEntry {
  id: string;
  user_id: string;
  action: string;
  details: string | null;
  page: string | null;
  created_at: string;
  user_email?: string;
  user_name?: string;
}

const ACTION_LABELS: Record<string, string> = {
  pdf_export: "🖨️ Exportou PDF",
  print_report: "🖨️ Imprimiu Relatório",
  ai_report: "🤖 Gerou relatório IA",
  report_export: "📊 Exportou relatório",
  page_access: "📂 Acessou página",
};

// Only show these actions
const TRACKED_ACTIONS = ["pdf_export", "print_report", "ai_report", "report_export", "page_access"];

const ActivityLogPanel = ({ adminView = false }: { adminView?: boolean }) => {
  const { user, isAdmin } = useAuth();
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [profiles, setProfiles] = useState<Record<string, { email: string; name: string }>>({});
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [groupByUser, setGroupByUser] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    let query = supabase.from("activity_logs" as any)
      .select("*")
      .in("action", TRACKED_ACTIONS)
      .order("created_at", { ascending: false })
      .limit(1000);

    if (!adminView || !isAdmin) {
      query = query.eq("user_id", user?.id);
    }

    const { data } = await query;

    if (adminView && isAdmin) {
      const { data: profs } = await supabase.from("profiles").select("id, email, full_name");
      const profMap: Record<string, { email: string; name: string }> = {};
      (profs || []).forEach(p => { profMap[p.id] = { email: p.email || "", name: p.full_name || "" }; });
      setProfiles(profMap);
    }

    setLogs((data || []) as unknown as LogEntry[]);
    setLoading(false);
  }, [user, isAdmin, adminView]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  // Realtime refresh for new logs (PDF, print, IA, access)
  useEffect(() => {
    const channel = supabase
      .channel(`activity-logs-${adminView ? "admin" : "user"}-${user?.id || "anon"}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "activity_logs" },
        (payload: any) => {
          const action = payload?.new?.action as string | undefined;
          const logUserId = payload?.new?.user_id as string | undefined;
          if (!action || !TRACKED_ACTIONS.includes(action)) return;
          if ((!adminView || !isAdmin) && logUserId !== user?.id) return;
          loadLogs();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [adminView, isAdmin, user?.id, loadLogs]);

  const handleClearLogs = async () => {
    setClearing(true);
    const { error } = await supabase.from("activity_logs" as any).delete().in("action", TRACKED_ACTIONS);
    setClearing(false);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success("Logs apagados com sucesso.");
      setLogs([]);
    }
  };

  const formatDate = (d: string) => new Date(d).toLocaleString("pt-BR", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
  });

  const groupedByUser = logs.reduce((acc, log) => {
    const key = log.user_id;
    if (!acc[key]) acc[key] = [];
    acc[key].push(log);
    return acc;
  }, {} as Record<string, LogEntry[]>);

  const groupedByDate = logs.reduce((acc, log) => {
    const key = new Date(log.created_at).toLocaleDateString("pt-BR");
    if (!acc[key]) acc[key] = [];
    acc[key].push(log);
    return acc;
  }, {} as Record<string, LogEntry[]>);

  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);

  if (loading) {
    return (
      <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-center justify-center py-8">
          <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </AnimatedCard>
    );
  }

  return (
    <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-mono font-bold text-foreground flex items-center gap-2">
          <Activity className="w-4 h-4 text-primary" /> Log de Atividades
        </h3>
        <div className="flex items-center gap-2">
          {adminView && (
            <>
              <div className="flex gap-1">
                <button onClick={() => setGroupByUser(true)}
                  className={`px-2.5 py-1 rounded text-[10px] font-mono ${groupByUser ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>
                  <User className="w-3 h-3 inline mr-0.5" /> Por Usuário
                </button>
                <button onClick={() => setGroupByUser(false)}
                  className={`px-2.5 py-1 rounded text-[10px] font-mono ${!groupByUser ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>
                  <Calendar className="w-3 h-3 inline mr-0.5" /> Por Data
                </button>
              </div>
              {logs.length > 0 && (
                <Button size="sm" variant="destructive" onClick={handleClearLogs} disabled={clearing} className="gap-1.5 text-[10px] font-mono h-7">
                  {clearing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                  Apagar Logs
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {logs.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-6">Nenhum registro encontrado.</p>
      ) : adminView && groupByUser ? (
        <div className="space-y-2">
          {Object.entries(groupedByUser).map(([userId, userLogs]) => {
            const prof = profiles[userId];
            const isOpen = expandedGroup === userId;
            return (
              <div key={userId} className="border border-border rounded-lg overflow-hidden">
                <button onClick={() => setExpandedGroup(isOpen ? null : userId)}
                  className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-secondary/30 transition-colors">
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center">
                      <span className="text-[8px] font-mono font-bold text-primary">
                        {(prof?.name || prof?.email || "U")[0].toUpperCase()}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-foreground">{prof?.name || prof?.email || userId.slice(0, 8)}</span>
                    <span className="text-[9px] font-mono text-muted-foreground">({userLogs.length} ações)</span>
                  </div>
                  {isOpen ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
                </button>
                {isOpen && (
                  <div className="border-t border-border max-h-60 overflow-y-auto">
                    {userLogs.map(log => (
                      <div key={log.id} className="flex items-center justify-between px-4 py-2 text-[11px] border-b border-border/30 last:border-0">
                        <span className="text-foreground">{ACTION_LABELS[log.action] || log.action} — {log.details || log.page}</span>
                        <span className="font-mono text-muted-foreground/60">{formatDate(log.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {Object.entries(groupedByDate).map(([date, dateLogs]) => (
            <div key={date} className="border border-border rounded-lg overflow-hidden">
              <button onClick={() => setExpandedGroup(expandedGroup === date ? null : date)}
                className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-secondary/30 transition-colors">
                <span className="text-xs font-bold text-foreground">{date}</span>
                <div className="flex items-center gap-2">
                  <span className="text-[9px] font-mono text-muted-foreground">({dateLogs.length})</span>
                  {expandedGroup === date ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </div>
              </button>
              {expandedGroup === date && (
                <div className="border-t border-border max-h-60 overflow-y-auto">
                  {dateLogs.map(log => (
                    <div key={log.id} className="flex items-center justify-between px-4 py-2 text-[11px] border-b border-border/30 last:border-0">
                      <div className="flex items-center gap-2">
                        {adminView && profiles[log.user_id] && (
                          <span className="font-mono text-primary text-[9px]">{profiles[log.user_id]?.name || profiles[log.user_id]?.email}</span>
                        )}
                        <span className="text-foreground">{ACTION_LABELS[log.action] || log.action} — {log.details || log.page}</span>
                      </div>
                      <span className="font-mono text-muted-foreground/60">{formatDate(log.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </AnimatedCard>
  );
};

export default ActivityLogPanel;
