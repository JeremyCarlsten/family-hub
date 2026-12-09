-- Family Hub: Households and everything they own.
-- Every Household-owned table is isolated by row-level security: a signed-in Guardian reaches
-- only rows of Households they belong to. Device requests and Calendar refreshes run on the
-- server with the service role and are scoped in code by Device credential.

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 100),
  time_zone text not null,
  stale_after_minutes integer not null default 120 check (stale_after_minutes > 0),
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 60),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  -- Set for Guardians: the Member who signs in.
  user_id uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.members (household_id);

create table public.calendars (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  provider_ref text not null,
  for_everyone boolean not null default false,
  member_ids uuid[] not null default '{}',
  -- The Guardian whose provider connection imports this Calendar.
  connected_by uuid references auth.users (id) on delete cascade,
  last_synced_at timestamptz,
  last_error text,
  -- The Events of the last successful refresh, as the provider reported them.
  events jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (household_id, provider_ref)
);
create index on public.calendars (household_id);

create table public.dashboards (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  member_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.dashboards (household_id);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  dashboard_id uuid not null references public.dashboards (id) on delete restrict,
  width integer not null check (width between 100 and 4000),
  height integer not null check (height between 100 and 4000),
  orientation text not null check (orientation in ('portrait', 'landscape')),
  gray_levels integer not null default 16 check (gray_levels between 2 and 256),
  poll_interval_seconds integer not null default 300 check (poll_interval_seconds between 60 and 86400),
  -- Only a hash of the Device credential is stored; the credential is shown once.
  credential_hash text not null unique,
  revoked boolean not null default false,
  last_check_in_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.devices (household_id);

-- Published Dashboard renderings, addressed by an unguessable content hash. Server only.
create table public.renders (
  hash text primary key,
  content jsonb not null,
  created_at timestamptz not null default now()
);

-- A Guardian's Google Calendar connection. Guardians may see that it exists...
create table public.calendar_connections (
  user_id uuid not null references auth.users (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  provider text not null check (provider in ('google')),
  account_email text,
  connected_at timestamptz not null default now(),
  primary key (user_id, provider)
);
-- ...but its token is server only, encrypted by the application before it is stored.
create table public.calendar_tokens (
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  encrypted_refresh_token text not null,
  primary key (user_id, provider)
);

-- Pending invitations for a second Guardian. Accepted on the invitee's first sign-in.
create table public.guardian_invites (
  household_id uuid not null references public.households (id) on delete cascade,
  email text not null,
  display_name text not null,
  color text not null default '#444444',
  created_at timestamptz not null default now(),
  primary key (household_id, email)
);

-- Who may sign up while Family Hub is invite-only. Managed by the Operator; server only.
create table public.allowed_emails (
  email text primary key check (email = lower(email))
);

---------------------------------------------------------------------------------------------
-- Isolation
---------------------------------------------------------------------------------------------

create function public.is_guardian(hid uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.members m where m.household_id = hid and m.user_id = auth.uid());
$$;

alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.calendars enable row level security;
alter table public.dashboards enable row level security;
alter table public.devices enable row level security;
alter table public.renders enable row level security;
alter table public.calendar_connections enable row level security;
alter table public.calendar_tokens enable row level security;
alter table public.guardian_invites enable row level security;
alter table public.allowed_emails enable row level security;

create policy "Guardians read their Household" on public.households
  for select to authenticated using (public.is_guardian(id));
create policy "Guardians update their Household" on public.households
  for update to authenticated using (public.is_guardian(id)) with check (public.is_guardian(id));

create policy "Guardians manage Members" on public.members
  for all to authenticated using (public.is_guardian(household_id)) with check (public.is_guardian(household_id));
create policy "Guardians manage Calendars" on public.calendars
  for all to authenticated using (public.is_guardian(household_id)) with check (public.is_guardian(household_id));
create policy "Guardians manage Dashboards" on public.dashboards
  for all to authenticated using (public.is_guardian(household_id)) with check (public.is_guardian(household_id));
create policy "Guardians manage Devices" on public.devices
  for all to authenticated using (public.is_guardian(household_id)) with check (public.is_guardian(household_id));
create policy "Guardians manage invites" on public.guardian_invites
  for all to authenticated using (public.is_guardian(household_id)) with check (public.is_guardian(household_id));
create policy "Guardians see their Household's connections" on public.calendar_connections
  for select to authenticated using (public.is_guardian(household_id));
-- renders, calendar_tokens and allowed_emails have no policies: only the server can reach them.

-- A Guardian may only change which user a Member is linked to through the functions below.
create function public.members_keep_user_link() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and new.user_id is distinct from old.user_id then
    raise exception 'Guardian links can only change through Family Hub';
  end if;
  return new;
end;
$$;
create trigger members_keep_user_link before update on public.members
  for each row execute function public.members_keep_user_link();

create function public.members_no_user_link_on_insert() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and new.user_id is not null then
    raise exception 'Guardian links can only change through Family Hub';
  end if;
  return new;
end;
$$;
create trigger members_no_user_link_on_insert before insert on public.members
  for each row execute function public.members_no_user_link_on_insert();

---------------------------------------------------------------------------------------------
-- Guardian lifecycle
---------------------------------------------------------------------------------------------

-- Create a Household with the caller as its first Guardian.
create function public.create_household(household_name text, tz text, guardian_name text, guardian_color text default '#222222')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.members where user_id = auth.uid()) then
    raise exception 'already a Guardian of a Household';
  end if;
  insert into public.households (name, time_zone) values (household_name, tz) returning id into hid;
  insert into public.members (household_id, display_name, color, user_id)
    values (hid, guardian_name, guardian_color, auth.uid());
  return hid;
end;
$$;

-- Join the Household that invited the caller's email, as a Guardian.
create function public.accept_guardian_invite() returns uuid
language plpgsql security definer set search_path = ''
as $$
declare inv public.guardian_invites; caller_email text;
begin
  select lower(email) into caller_email from auth.users where id = auth.uid();
  select * into inv from public.guardian_invites where email = caller_email order by created_at limit 1;
  if inv is null then return null; end if;
  if exists (select 1 from public.members where user_id = auth.uid()) then return null; end if;
  insert into public.members (household_id, display_name, color, user_id)
    values (inv.household_id, inv.display_name, inv.color, auth.uid());
  delete from public.guardian_invites where email = caller_email;
  return inv.household_id;
end;
$$;

-- Withdraw another Guardian's sign-in; they stay a Member. A Household keeps at least one Guardian.
create function public.remove_guardian(member uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare hid uuid;
begin
  select household_id into hid from public.members where id = member and user_id is not null;
  if hid is null or not public.is_guardian(hid) then raise exception 'Guardian not found'; end if;
  if (select count(*) from public.members where household_id = hid and user_id is not null) <= 1 then
    raise exception 'a Household needs at least one Guardian';
  end if;
  update public.members set user_id = null where id = member;
end;
$$;

revoke execute on function public.create_household, public.accept_guardian_invite, public.remove_guardian from public, anon;
grant execute on function public.create_household, public.accept_guardian_invite, public.remove_guardian to authenticated;

-- Invite-only sign-up: refuse to create users whose email the Operator has not allowed.
create function public.enforce_allowed_emails() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.allowed_emails where email = lower(new.email)) then
    raise exception 'Family Hub is invite-only';
  end if;
  return new;
end;
$$;
create trigger enforce_allowed_emails before insert on auth.users
  for each row execute function public.enforce_allowed_emails();
