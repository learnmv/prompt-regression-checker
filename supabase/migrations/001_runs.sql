create table public.runs (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), suite_name text not null check (char_length(suite_name) <= 120), models text[] not null, total_calls int not null check (total_calls >= 0), failed_calls int not null check (failed_calls >= 0), regressions int not null check (regressions >= 0), judged boolean not null default false, duration_ms int not null check (duration_ms >= 0), report jsonb not null);
create index runs_created_at_idx on public.runs (created_at desc);
alter table public.runs enable row level security;
-- No policies on purpose: only the server (service role) can read or write.
