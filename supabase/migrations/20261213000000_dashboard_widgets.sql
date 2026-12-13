-- A Dashboard becomes an ordered list of Widgets (ADR 0001), replacing its chosen Members and Weather Style.
-- Each Widget is { id, kind, settings, width }; the app checks kinds and settings when a Dashboard is saved.

-- The Widgets a Dashboard of the old shape converts to, so Devices show the same picture:
-- Date, Weather in its Weather Style (none when it was off), one Member's day per chosen Member in
-- their order, then Everyone's day. Members no longer in the Household are dropped.
-- Kept (server only) so the database tests can check the conversion.
create function public.dashboard_widgets_from_choices(hid uuid, member_ids uuid[], weather_style text) returns jsonb
language sql volatile set search_path = public as $$
  select
    jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'kind', 'date', 'settings', '{}'::jsonb, 'width', 'full'))
    || case
         when weather_style = 'off' then '[]'::jsonb
         else jsonb_build_array(jsonb_build_object(
           'id', gen_random_uuid(), 'kind', 'weather', 'settings', jsonb_build_object('weatherStyle', weather_style), 'width', 'full'))
       end
    || coalesce(
         (select jsonb_agg(
                   jsonb_build_object('id', gen_random_uuid(), 'kind', 'member-day', 'settings', jsonb_build_object('memberId', chosen.id), 'width', 'full')
                   order by chosen.position)
            from unnest(member_ids) with ordinality as chosen (id, position)
           where exists (select 1 from public.members m where m.id = chosen.id and m.household_id = hid)),
         '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'kind', 'everyone-day', 'settings', '{}'::jsonb, 'width', 'full'));
$$;
revoke execute on function public.dashboard_widgets_from_choices from public, anon, authenticated;
grant execute on function public.dashboard_widgets_from_choices to service_role;

alter table public.dashboards add column widgets jsonb not null default '[]'::jsonb check (jsonb_typeof(widgets) = 'array');
update public.dashboards set widgets = public.dashboard_widgets_from_choices(household_id, member_ids, weather_style);
alter table public.dashboards drop column member_ids, drop column weather_style;
