-- Preferências de navegação individuais. Cada utilizador só pode ler e alterar a própria configuração.
create table if not exists public.user_menu_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_menu_preferences enable row level security;

drop policy if exists "Users can read their own menu preferences" on public.user_menu_preferences;
create policy "Users can read their own menu preferences"
  on public.user_menu_preferences for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own menu preferences" on public.user_menu_preferences;
create policy "Users can insert their own menu preferences"
  on public.user_menu_preferences for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own menu preferences" on public.user_menu_preferences;
create policy "Users can update their own menu preferences"
  on public.user_menu_preferences for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own menu preferences" on public.user_menu_preferences;
create policy "Users can delete their own menu preferences"
  on public.user_menu_preferences for delete
  to authenticated
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.user_menu_preferences to authenticated;
