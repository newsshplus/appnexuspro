import { useState } from "react";
import { Bell, Clock } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useNotifications, Notification } from "@/hooks/useNotifications";
import { cn } from "@/lib/utils";

const NotificationsPanel = () => {
  const { notifications, unreadCount, markAsRead, logView } = useNotifications();
  const [open, setOpen] = useState(false);
  const [selectedNotif, setSelectedNotif] = useState<Notification | null>(null);

  const formatDate = (d: string) => {
    const date = new Date(d);
    return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  };

  const handleClick = (n: Notification) => {
    if (!n.isRead) markAsRead(n.id);
    // Always log a view for admin tracking (even re-reads)
    logView(n.id);
    setSelectedNotif(n);
    setOpen(false);
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button className="p-2 rounded-lg hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground relative">
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <div className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 rounded-full bg-primary text-primary-foreground text-[9px] font-mono font-bold flex items-center justify-center px-1">
                {unreadCount}
              </div>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0" align="end">
          <div className="px-4 py-3 border-b border-border">
            <h3 className="text-sm font-mono font-bold text-foreground">Notificações</h3>
            <p className="text-[10px] text-muted-foreground">{unreadCount} não lida{unreadCount !== 1 ? "s" : ""}</p>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="py-8 text-center">
                <Bell className="w-6 h-6 text-muted-foreground/30 mx-auto mb-2" />
                <p className="text-xs text-muted-foreground">Nenhuma notificação</p>
              </div>
            ) : (
              notifications.map(n => (
                <button
                  key={n.id}
                  onClick={() => handleClick(n)}
                  className={cn(
                    "w-full text-left px-4 py-3 border-b border-border/50 hover:bg-secondary/50 transition-colors",
                    !n.isRead && "bg-primary/5"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        {!n.isRead && <div className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
                        <span className="text-xs font-bold text-foreground truncate">{n.title}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">{n.message}</p>
                    </div>
                    <span className="text-[9px] text-muted-foreground/60 font-mono whitespace-nowrap flex items-center gap-0.5">
                      <Clock className="w-2.5 h-2.5" />
                      {formatDate(n.created_at)}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </PopoverContent>
      </Popover>

      {/* Full message dialog */}
      <Dialog open={!!selectedNotif} onOpenChange={(v) => { if (!v) setSelectedNotif(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-mono font-bold">{selectedNotif?.title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{selectedNotif?.message}</p>
            <p className="text-[10px] font-mono text-muted-foreground flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {selectedNotif && formatDate(selectedNotif.created_at)}
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default NotificationsPanel;
