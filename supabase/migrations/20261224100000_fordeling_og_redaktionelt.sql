-- Deling af regningen (på kunden og på den enkelte aftale) og "regnes som redaktionelt" på egne annoncer.

-- ─────────────────────────────────────────────────────────────
-- Fordeling af regningen
-- En række pr. betaler. Hører enten til en kunde (gælder alle kundens aftaler)
-- eller til en aftale (går forud for kundens). Summen er altid 100 %.
-- Betalerne er kunder med kundenummer (e-conomic kan kun fakturere kunder).
-- ─────────────────────────────────────────────────────────────
create table public.betalingsfordeling (
  id                uuid primary key default gen_random_uuid(),
  kunde_id          uuid references public.kunder(id) on delete cascade,
  aftale_id         uuid references public.aftaler(id) on delete cascade,
  betaler_kunde_id  uuid not null references public.kunder(id) on delete restrict,
  procent           numeric(5,2) not null check (procent > 0 and procent <= 100),
  raekkefoelge      int not null default 0,
  check ((kunde_id is null) <> (aftale_id is null))
);
create unique index betalingsfordeling_unik on public.betalingsfordeling
  (coalesce(kunde_id, aftale_id), betaler_kunde_id);
create index on public.betalingsfordeling (betaler_kunde_id);

create trigger log_betalingsfordeling after insert or update or delete on public.betalingsfordeling
  for each row execute function public.log_aendring();

alter table public.betalingsfordeling enable row level security;
revoke all on public.betalingsfordeling from anon, authenticated;
grant select on public.betalingsfordeling to authenticated;
create policy "fordeling_laes" on public.betalingsfordeling for select to authenticated using (public.kan_se_salg());

-- Gem en hel fordeling på én gang (så summen aldrig står forkert undervejs).
-- p_linjer = [{"betaler_kunde_id": "...", "procent": 60}, ...]. Tom liste = ingen fordeling.
create function public.gem_fordeling(p_kunde_id uuid, p_aftale_id uuid, p_linjer jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sum numeric; v_antal int; v_ejer uuid;
begin
  if not public.kan_se_salg() then raise exception 'Du har ikke adgang til at ændre fordelingen'; end if;
  if (p_kunde_id is null) = (p_aftale_id is null) then raise exception 'Angiv enten kunde eller aftale'; end if;
  v_ejer := coalesce(p_kunde_id, (select kunde_id from public.aftaler where id = p_aftale_id));
  if v_ejer is null then raise exception 'Kunden eller aftalen findes ikke'; end if;

  select coalesce(sum((l->>'procent')::numeric), 0), count(*) into v_sum, v_antal
  from jsonb_array_elements(coalesce(p_linjer, '[]'::jsonb)) l;
  if v_antal = 1 then raise exception 'En fordeling skal have mindst to betalere'; end if;
  if v_antal > 0 and v_sum <> 100 then raise exception 'Procenterne skal give 100 %% (nu %)', v_sum; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_linjer, '[]'::jsonb)) l
             left join public.kunder k on k.id = (l->>'betaler_kunde_id')::uuid
             where k.id is null or k.kundenummer is null or k.status = 'lukket') then
    raise exception 'En betaler skal være en kunde med kundenummer';
  end if;
  if (select count(distinct l->>'betaler_kunde_id') from jsonb_array_elements(coalesce(p_linjer, '[]'::jsonb)) l) <> v_antal then
    raise exception 'Samme betaler står to gange';
  end if;

  delete from public.betalingsfordeling
   where (p_kunde_id is not null and kunde_id = p_kunde_id) or (p_aftale_id is not null and aftale_id = p_aftale_id);
  insert into public.betalingsfordeling (kunde_id, aftale_id, betaler_kunde_id, procent, raekkefoelge)
  select p_kunde_id, p_aftale_id, (l->>'betaler_kunde_id')::uuid, (l->>'procent')::numeric, n
  from jsonb_array_elements(coalesce(p_linjer, '[]'::jsonb)) with ordinality as t(l, n);
end $$;

-- Hvem betaler hvor meget for en aftale: aftalens fordeling, ellers kundens, ellers kunden selv 100 %.
create function public.aftale_fordeling(p_aftale_id uuid)
returns table (betaler_kunde_id uuid, procent numeric, kilde text)
language sql stable security definer set search_path = '' as $$
  with a as (select id, kunde_id from public.aftaler where id = p_aftale_id and public.kan_se_salg())
  select f.betaler_kunde_id, f.procent, 'aftale' from public.betalingsfordeling f join a on f.aftale_id = a.id
  union all
  select f.betaler_kunde_id, f.procent, 'kunde' from public.betalingsfordeling f join a on f.kunde_id = a.kunde_id
   where not exists (select 1 from public.betalingsfordeling g where g.aftale_id = a.id)
  union all
  select a.kunde_id, 100, 'ingen' from a
   where not exists (select 1 from public.betalingsfordeling g where g.aftale_id = a.id or g.kunde_id = a.kunde_id)
$$;

revoke execute on function public.gem_fordeling(uuid, uuid, jsonb), public.aftale_fordeling(uuid) from public, anon;
grant execute on function public.gem_fordeling(uuid, uuid, jsonb), public.aftale_fordeling(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Regnes som redaktionelt (fx kolofonen). Kun på egne annoncer.
-- ─────────────────────────────────────────────────────────────
alter table public.aftaler add column redaktionelt boolean not null default false;
alter table public.aftaler add constraint redaktionelt_kun_egen check (not redaktionelt or egenannonce);
