import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

export interface Notification {
  id: string;
  title: string;
  message: string;
  target_type: string;
  created_at: string;
  sender_id: string;
  isRead: boolean;
}

export const useNotifications = () => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = useCallback(async () => {
    if (!user) return;
    setLoading(true);

    try {
      // Fetch notifications visible to this user
      const { data: notifs, error: notifsError } = await supabase
        .from("notifications" as any)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      
      if (notifsError) throw notifsError;

      // Fetch reads for this user
      const { data: reads, error: readsError } = await supabase
        .from("notification_reads" as any)
        .select("notification_id")
        .eq("user_id", user.id);
      
      if (readsError) throw readsError;

      const readIds = new Set((reads || []).map((r: any) => r.notification_id));

      const mapped: Notification[] = (notifs || []).map((n: any) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        target_type: n.target_type,
        created_at: n.created_at,
        sender_id: n.sender_id,
        isRead: readIds.has(n.id),
      }));

      setNotifications(mapped);
      setUnreadCount(mapped.filter(n => !n.isRead).length);
    } catch (err) {
      console.error("Error fetching notifications:", err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const markAsRead = useCallback(async (notificationId: string) => {
    if (!user) return;
    await supabase.from("notification_reads" as any).insert({
      notification_id: notificationId,
      user_id: user.id,
    } as any);
    setNotifications(prev => prev.map(n => n.id === notificationId ? { ...n, isRead: true } : n));
    setUnreadCount(prev => Math.max(0, prev - 1));
  }, [user]);

  // Always logs a view (even if already read) for admin tracking
  const logView = useCallback(async (notificationId: string) => {
    if (!user) return;
    await supabase.from("notification_reads" as any).insert({
      notification_id: notificationId,
      user_id: user.id,
    } as any);
  }, [user]);

  return { notifications, unreadCount, loading, markAsRead, logView, refetch: fetchNotifications };
};
