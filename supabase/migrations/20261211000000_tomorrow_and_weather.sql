-- Evening switch to tomorrow, and weather for Dashboards.
alter table public.households
  add column show_tomorrow_from text default '19:00' check (show_tomorrow_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column weather_name text check (length(weather_name) between 1 and 200),
  add column weather_latitude double precision check (weather_latitude between -90 and 90),
  add column weather_longitude double precision check (weather_longitude between -180 and 180),
  add column temperature_unit text not null default 'fahrenheit' check (temperature_unit in ('fahrenheit', 'celsius')),
  add constraint households_weather_location_whole check (
    (weather_name is null) = (weather_latitude is null) and (weather_latitude is null) = (weather_longitude is null)
  );

-- Each Dashboard can leave the weather off.
alter table public.dashboards add column show_weather boolean not null default true;

-- The last forecast fetched for a Household's location: refreshed on Device polls (server) and previews (Guardians).
create table public.household_weather (
  household_id uuid primary key references public.households (id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  days jsonb,
  fetched_at timestamptz,
  attempted_at timestamptz not null,
  last_error text
);
alter table public.household_weather enable row level security;
create policy "Guardians manage their Household's forecast" on public.household_weather
  for all to authenticated using (public.is_guardian(household_id)) with check (public.is_guardian(household_id));
