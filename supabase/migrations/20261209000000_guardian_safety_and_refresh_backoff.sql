-- A failing Calendar is retried on the refresh schedule, not on every Device poll.
alter table public.calendars add column last_attempted_at timestamptz;

-- A Guardian's Member row can't be deleted directly: their sign-in must first be withdrawn
-- through remove_guardian, which keeps at least one Guardian per Household.
create function public.members_keep_guardians() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and old.user_id is not null then
    raise exception 'remove the Guardian''s sign-in before removing them';
  end if;
  return old;
end;
$$;
create trigger members_keep_guardians before delete on public.members
  for each row execute function public.members_keep_guardians();
