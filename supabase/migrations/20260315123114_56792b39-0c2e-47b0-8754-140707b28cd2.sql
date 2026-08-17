-- AI token management table
CREATE TABLE public.ai_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  analyses_per_day integer NOT NULL DEFAULT 2,
  tokens_remaining integer NOT NULL DEFAULT 60,
  month integer NOT NULL DEFAULT EXTRACT(MONTH FROM CURRENT_DATE)::integer,
  year integer NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id)
);

ALTER TABLE public.ai_tokens ENABLE ROW LEVEL SECURITY;

-- Users can read their own tokens
CREATE POLICY "Users can read own tokens" ON public.ai_tokens
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));

-- Users can update their own tokens (for deduction)
CREATE POLICY "Users can update own tokens" ON public.ai_tokens
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));

-- Admins can manage all tokens
CREATE POLICY "Admins can manage tokens" ON public.ai_tokens
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- Function to get days in current month
CREATE OR REPLACE FUNCTION public.days_in_month(p_year integer, p_month integer)
RETURNS integer
LANGUAGE sql IMMUTABLE
AS $$
  SELECT EXTRACT(DAY FROM (make_date(p_year, p_month, 1) + interval '1 month - 1 day'))::integer;
$$;

-- Function to reset tokens for a new month (called by edge function or on read)
CREATE OR REPLACE FUNCTION public.refresh_ai_tokens(p_user_id uuid)
RETURNS public.ai_tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec public.ai_tokens;
  cur_month integer := EXTRACT(MONTH FROM CURRENT_DATE)::integer;
  cur_year integer := EXTRACT(YEAR FROM CURRENT_DATE)::integer;
  days integer;
BEGIN
  SELECT * INTO rec FROM public.ai_tokens WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  -- If month/year changed, reset tokens
  IF rec.month != cur_month OR rec.year != cur_year THEN
    days := public.days_in_month(cur_year, cur_month);
    UPDATE public.ai_tokens
      SET tokens_remaining = rec.analyses_per_day * days,
          month = cur_month,
          year = cur_year,
          updated_at = now()
      WHERE user_id = p_user_id
      RETURNING * INTO rec;
  END IF;
  RETURN rec;
END;
$$;