-- Quiet hours: local times between which Devices sleep instead of polling. Both null polls all night.
alter table public.households
  add column quiet_start text default '22:00' check (quiet_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column quiet_end text default '06:00' check (quiet_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add constraint households_quiet_hours_both check ((quiet_start is null) = (quiet_end is null));
