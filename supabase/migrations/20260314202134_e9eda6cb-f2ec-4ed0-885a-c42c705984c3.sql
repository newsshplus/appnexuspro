
-- Notifications table
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  target_type text NOT NULL DEFAULT 'all' CHECK (target_type IN ('all', 'specific')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Notification targets (for specific users)
CREATE TABLE public.notification_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid REFERENCES public.notifications(id) ON DELETE CASCADE NOT NULL,
  user_id uuid NOT NULL
);

-- Notification reads (tracks each open with timestamp)
CREATE TABLE public.notification_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid REFERENCES public.notifications(id) ON DELETE CASCADE NOT NULL,
  user_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now()
);

-- Activity logs
CREATE TABLE public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  action text NOT NULL,
  details text,
  page text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- RLS for notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can manage notifications" ON public.notifications FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Users can read their notifications" ON public.notifications FOR SELECT TO authenticated
  USING (
    target_type = 'all' 
    OR EXISTS (SELECT 1 FROM public.notification_targets nt WHERE nt.notification_id = id AND nt.user_id = auth.uid())
  );

-- RLS for notification_targets
ALTER TABLE public.notification_targets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can manage targets" ON public.notification_targets FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Users can read own targets" ON public.notification_targets FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- RLS for notification_reads
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can insert own reads" ON public.notification_reads FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users can read own reads" ON public.notification_reads FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "Admins can read all reads" ON public.notification_reads FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'));

-- RLS for activity_logs
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can insert own logs" ON public.activity_logs FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users can read own logs" ON public.activity_logs FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "Admins can read all logs" ON public.activity_logs FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'));
