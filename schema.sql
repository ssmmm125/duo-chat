create extension if not exists pgcrypto with schema extensions;

create table public.invites (
  code_hash text primary key,
  handle text not null unique,
  display_name text not null,
  used_by uuid
);
alter table public.invites enable row level security;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text not null unique,
  display_name text not null,
  created_at timestamptz default now()
);
alter table public.profiles enable row level security;
create policy "read profiles" on public.profiles for select to authenticated using (true);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text,
  media_path text,
  media_type text,
  duration int,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
alter table public.messages enable row level security;
create policy "read msgs" on public.messages for select to authenticated using (true);
create policy "send msgs" on public.messages for insert to authenticated with check (sender = auth.uid());
create policy "delete own msgs" on public.messages for delete to authenticated using (sender = auth.uid());
create policy "mark read" on public.messages for update to authenticated using (sender <> auth.uid()) with check (sender <> auth.uid());

create table public.memories (
  id uuid primary key default gen_random_uuid(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  title text not null,
  note text,
  media_path text,
  happened_on date,
  created_at timestamptz not null default now()
);
alter table public.memories enable row level security;
create policy "read mem" on public.memories for select to authenticated using (true);
create policy "add mem" on public.memories for insert to authenticated with check (true);
create policy "edit mem" on public.memories for update to authenticated using (true);
create policy "del mem" on public.memories for delete to authenticated using (true);

-- invite handle lookup (anon): returns handle + name only when code is valid and unused
create or replace function public.invite_info(p_code text)
returns table(handle text, display_name text)
language sql security definer set search_path = public, extensions as $$
  select handle, display_name from public.invites
  where code_hash = encode(digest(upper(trim(p_code)), 'sha256'), 'hex') and used_by is null;
$$;
grant execute on function public.invite_info(text) to anon, authenticated;

-- gate: signup only with a valid unused invite, max 2 users
create or replace function public.gate_signup() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  if (select count(*) from auth.users) >= 2 then raise exception 'closed'; end if;
  h := encode(digest(upper(trim(coalesce(new.raw_user_meta_data->>'invite_code',''))), 'sha256'), 'hex');
  if not exists (select 1 from public.invites where code_hash = h and used_by is null) then
    raise exception 'invalid invite';
  end if;
  return new;
end $$;
create trigger gate_signup before insert on auth.users for each row execute function public.gate_signup();

create or replace function public.after_signup() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare h text; i public.invites;
begin
  h := encode(digest(upper(trim(new.raw_user_meta_data->>'invite_code')), 'sha256'), 'hex');
  update public.invites set used_by = new.id where code_hash = h and used_by is null returning * into i;
  insert into public.profiles(id, handle, display_name) values (new.id, i.handle, i.display_name);
  -- strip the code from stored metadata
  update auth.users set raw_user_meta_data = raw_user_meta_data - 'invite_code' where id = new.id;
  return new;
end $$;
create trigger after_signup after insert on auth.users for each row execute function public.after_signup();

-- storage
insert into storage.buckets (id, name, public) values ('media','media', false) on conflict do nothing;
create policy "media read" on storage.objects for select to authenticated using (bucket_id = 'media');
create policy "media write" on storage.objects for insert to authenticated with check (bucket_id = 'media');
create policy "media delete" on storage.objects for delete to authenticated using (bucket_id = 'media');

alter publication supabase_realtime add table public.messages, public.memories;
alter table public.messages replica identity full;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.messages, public.memories to authenticated;
grant select on public.profiles to authenticated;
