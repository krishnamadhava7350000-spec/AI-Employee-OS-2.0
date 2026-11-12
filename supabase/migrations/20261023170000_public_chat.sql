-- AI Employee OS — Phase 5/6: public chat abuse controls
--
-- Rate limits are database-backed because serverless instances cannot share
-- in-memory counters. Buckets contain hashed session/ip references, never raw
-- addresses. Only the service role may consume or prune them.

create table public.rate_limit_windows (
  bucket text primary key,
  window_started_at timestamptz not null default now(),
  hits integer not null default 0,
  updated_at timestamptz not null default now(),

  constraint rate_limit_windows_bucket_length
    check (char_length(bucket) between 3 and 200),
  constraint rate_limit_windows_hits_nonnegative check (hits >= 0)
);

create index rate_limit_windows_updated_idx
  on public.rate_limit_windows (updated_at);

alter table public.rate_limit_windows enable row level security;
revoke all on table public.rate_limit_windows from anon, authenticated;

-- Atomic read-modify-write. A rolling fixed window is intentional: it is
-- predictable under concurrency and cannot be bypassed by parallel requests
-- within one instance.
create or replace function public.consume_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 10000);
  v_window integer := least(greatest(coalesce(p_window_seconds, 60), 1), 86400);
begin
  if p_bucket is null or char_length(btrim(p_bucket)) < 3 then
    raise exception 'rate limit bucket is required' using errcode = '22023';
  end if;

  insert into public.rate_limit_windows (bucket, window_started_at, hits, updated_at)
  values (p_bucket, now(), 1, now())
  on conflict (bucket) do update
  set hits = case
        when public.rate_limit_windows.window_started_at
          < now() - make_interval(secs => v_window)
          then 1
        else public.rate_limit_windows.hits + 1
      end,
      window_started_at = case
        when public.rate_limit_windows.window_started_at
          < now() - make_interval(secs => v_window)
          then now()
        else public.rate_limit_windows.window_started_at
      end,
      updated_at = now()
  returning hits into v_hits;

  return v_hits <= v_limit;
end;
$$;

create or replace function public.prune_rate_limit_windows()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.rate_limit_windows
  where updated_at < now() - interval '2 days';

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public;
revoke all on function public.prune_rate_limit_windows() from public;

grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
grant execute on function public.prune_rate_limit_windows() to service_role;
