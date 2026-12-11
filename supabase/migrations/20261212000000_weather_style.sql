-- Each Dashboard chooses its Weather Style: off, Forecast or Right now. Replaces the on/off switch.
alter table public.dashboards
  add column weather_style text not null default 'forecast' check (weather_style in ('off', 'forecast', 'right-now'));
update public.dashboards set weather_style = 'off' where not show_weather;
alter table public.dashboards drop column show_weather;
