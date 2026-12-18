alter table public.whatsapp_conversations
  add column if not exists conv_status text not null default 'open' check (conv_status in ('open','pending','resolved')),
  add column if not exists contact_kind text not null default 'lead' check (contact_kind in ('lead','personal')),
  add column if not exists label text;
create index if not exists whatsapp_conversations_conv_status_idx on public.whatsapp_conversations(conv_status);
