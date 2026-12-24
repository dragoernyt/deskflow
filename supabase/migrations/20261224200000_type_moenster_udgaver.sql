-- Rettelser 24/12: typen sættes automatisk, nye mønstre (første/sidste uge i måneden),
-- udgaver oprettes automatisk 2 år frem, og nye udgaver kommer på alle aftaler, hvis periode dækker dem.

-- ─────────────────────────────────────────────────────────────
-- Nye mønstre
-- ─────────────────────────────────────────────────────────────
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.aftaler'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%moenster%' loop
    execute format('alter table public.aftaler drop constraint %I', c);
  end loop;
end $$;
alter table public.aftaler add constraint aftaler_moenster_check
  check (moenster in ('hver', 'lige', 'ulige', 'hver2', 'hver3', 'hver4', 'foerste_md', 'sidste_md', 'foerste_sidste_md', 'valgte'));

create or replace function public.passer_moenster(p_moenster text, p_fra date, p_dato date) returns boolean
language sql immutable set search_path = '' as $$
  select case p_moenster
    when 'hver' then true
    when 'lige' then extract(week from p_dato)::int % 2 = 0
    when 'ulige' then extract(week from p_dato)::int % 2 = 1
    when 'hver2' then ((date_trunc('week', p_dato)::date - date_trunc('week', p_fra)::date) / 7) % 2 = 0
    when 'hver3' then ((date_trunc('week', p_dato)::date - date_trunc('week', p_fra)::date) / 7) % 3 = 0
    when 'hver4' then ((date_trunc('week', p_dato)::date - date_trunc('week', p_fra)::date) / 7) % 4 = 0
    -- Første udgivelse i måneden ligger i dag 1–7; den sidste er den, hvor en uge senere er en ny måned
    when 'foerste_md' then extract(day from p_dato) <= 7
    when 'sidste_md' then extract(month from p_dato + 7) <> extract(month from p_dato)
    when 'foerste_sidste_md' then extract(day from p_dato) <= 7 or extract(month from p_dato + 7) <> extract(month from p_dato)
    else false end
$$;

-- ─────────────────────────────────────────────────────────────
-- Typen følger perioden: ingen slutdato = løbende, samme uge = engangsannonce, ellers kampagne
-- ─────────────────────────────────────────────────────────────
create function public.aftale_type_fra_periode() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.type := case
    when new.til_dato is null then 'loebende'
    when date_trunc('week', new.til_dato) = date_trunc('week', new.fra_dato) then 'engang'
    else 'kampagne' end;
  return new;
end $$;
revoke execute on function public.aftale_type_fra_periode() from public, anon, authenticated;
create trigger aftale_type_fra_periode before insert or update of fra_dato, til_dato, type on public.aftaler
  for each row execute function public.aftale_type_fra_periode();
update public.aftaler set type = type;

-- ─────────────────────────────────────────────────────────────
-- Nye udgaver kommer på alle aftaler, hvis periode og mønster dækker dem (ikke kun løbende)
-- ─────────────────────────────────────────────────────────────
create or replace function public.ny_udgave_til_aftaler() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id, side_id)
  select a.id, new.id, a.spalter, a.hoejde_mm, a.placering_id, a.side_id
  from public.aftaler a
  where a.publikation_id = new.publikation_id and a.status in ('aktiv', 'accepteret')
    and a.moenster <> 'valgte' and not new.aflyst
    and new.udgivelsesdato >= a.fra_dato and (a.til_dato is null or new.udgivelsesdato <= a.til_dato)
    and public.passer_moenster(a.moenster, a.fra_dato, new.udgivelsesdato)
  on conflict do nothing;
  return new;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Udgaver findes altid 2 år frem (kaldes af websiden; gør intet, hvis de findes)
-- ─────────────────────────────────────────────────────────────
create function public.sikr_udgaver() returns int
language plpgsql security definer set search_path = '' as $$
declare
  p record; aar int; v_antal int := 0; n int;
begin
  if auth.uid() is not null and not public.kan_se_kunder() then return 0; end if;
  for p in select id, udgivelsesdag from public.publikationer where udgivelsesdag is not null loop
    -- Fra året efter det seneste år med udgaver (eller i år, hvis der ingen er) og til og med om 2 år
    for aar in coalesce((select extract(year from max(u.udgivelsesdato))::int + 1 from public.udgaver u where u.publikation_id = p.id),
                        extract(year from current_date)::int)
               .. extract(year from current_date + interval '2 years')::int loop
      insert into public.udgaver (publikation_id, udgivelsesdato)
      select p.id, d::date from generate_series(make_date(aar, 1, 1), make_date(aar, 12, 31), interval '1 day') d
      where extract(isodow from d) = p.udgivelsesdag and d::date >= current_date
      on conflict (publikation_id, udgivelsesdato) do nothing;
      get diagnostics n = row_count; v_antal := v_antal + n;
    end loop;
  end loop;
  return v_antal;
end $$;
revoke execute on function public.sikr_udgaver() from public, anon;
grant execute on function public.sikr_udgaver() to authenticated;
select public.sikr_udgaver();
