create table if not exists public.ai_model_registry (
    id uuid primary key default gen_random_uuid(),
    provider text not null,
    model_id text not null unique,
    display_name text,
    is_free boolean default false,
    is_active boolean default true,
    category text check (category in ('vision_ocr', 'fast_analysis', 'deep_reasoning', 'fallback_default')),
    context_window integer,
    last_verified_at timestamp with time zone default now()
);

grant select, insert, update, delete on public.ai_model_registry to authenticated;
grant all on public.ai_model_registry to service_role;

alter table public.ai_model_registry enable row level security;

create policy "Admins can manage ai_model_registry"
on public.ai_model_registry
for all
to authenticated
using (public.has_role(auth.uid(), 'admin'));

create policy "Authenticated users can read ai_model_registry"
on public.ai_model_registry
for select
to authenticated
using (true);

-- Seed with some initial known stable models
insert into public.ai_model_registry (provider, model_id, display_name, is_free, category, context_window)
values 
('groq', 'llama-3.3-70b-versatile', 'Llama 3.3 70B Versatile', false, 'deep_reasoning', 128000),
('groq', 'llama-3.1-8b-instant', 'Llama 3.1 8B Instant', true, 'fast_analysis', 128000),
('groq', 'meta-llama/llama-4-maverick-17b-128e-instruct', 'Llama 4 Maverick (Vision)', false, 'vision_ocr', 128000),
('groq', 'gemma2-9b-it', 'Gemma 2 9B IT', true, 'fast_analysis', 8192)
on conflict (model_id) do nothing;
