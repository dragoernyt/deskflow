-- Trin 3: Priser, placeringer og sidenavne, kvantumrabat og den samlede prisberegning.
--
-- Prisen følger den KØBTE placering, ikke hvor annoncen faktisk ender i avisen.
-- Pris = spalter × højde (mm) × mm-pris. Derefter rabat (kvantumrabat og kundens rabat).

-- ─────────────────────────────────────────────────────────────
-- Sideformat og antal sider
-- ─────────────────────────────────────────────────────────────
alter table public.publikationer
  add column spalter int check (spalter between 1 and 20),
  add column sidehoejde_mm int check (sidehoejde_mm between 50 and 1000),
  add column standard_antal_sider int not null default 12 check (standard_antal_sider between 4 and 96);
update public.publikationer set spalter = 8, sidehoejde_mm = 516 where kode = 'dragoer-nyt';

alter table public.udgaver add column antal_sider int check (antal_sider between 4 and 96);

-- ─────────────────────────────────────────────────────────────
-- Placeringer: prisklasser (Forside, Side 2 …) og navngivne sider (Kommunesiden …)
-- ─────────────────────────────────────────────────────────────
-- Placeringens side i avisen:
--   fast        = sidenummer (forside = 1)
--   fra_bagside = tælles bagfra (bagside = 1, næstsidste = 2, Kommunesiden = 3 …)
--   midt        = midten af avisen + forskydning (Det sker = 0, Kirkesiden = +1)
--   ingen       = ingen bestemt side (Højreside, Fri placering)
-- En navngiven side koster som den placering, den "følger", medmindre den får sin egen særpris.
create table public.placeringer (
  id             uuid primary key default gen_random_uuid(),
  publikation_id uuid not null references public.publikationer(id) on delete cascade,
  navn           text not null check (length(trim(navn)) > 0),
  type           text not null check (type in ('prisklasse', 'sidenavn')),
  position_type  text not null default 'ingen' check (position_type in ('fast', 'fra_bagside', 'midt', 'ingen')),
  position       int not null default 0,
  foelger_id     uuid references public.placeringer(id),
  raekkefoelge   int not null default 0,
  aktiv          boolean not null default true,
  oprettet       timestamptz not null default now(),
  unique (publikation_id, navn),
  check (foelger_id is null or foelger_id <> id)
);

do $$
declare
  v_pub uuid := (select id from public.publikationer where kode = 'dragoer-nyt');
  v_hoejre uuid; v_fri uuid;
begin
  insert into public.placeringer (publikation_id, navn, type, position_type, position, raekkefoelge) values
    (v_pub, 'Forside',  'prisklasse', 'fast', 1, 1),
    (v_pub, 'Side 2',   'prisklasse', 'fast', 2, 2),
    (v_pub, 'Side 3',   'prisklasse', 'fast', 3, 3),
    (v_pub, 'Bagside',  'prisklasse', 'fra_bagside', 1, 4);
  insert into public.placeringer (publikation_id, navn, type, raekkefoelge) values (v_pub, 'Højreside', 'prisklasse', 5) returning id into v_hoejre;
  insert into public.placeringer (publikation_id, navn, type, raekkefoelge) values (v_pub, 'Fri placering', 'prisklasse', 6) returning id into v_fri;
  insert into public.placeringer (publikation_id, navn, type, position_type, position, foelger_id, raekkefoelge) values
    (v_pub, 'Næstsidste side',   'sidenavn', 'fra_bagside', 2, v_hoejre, 11),
    (v_pub, 'Kommunesiden',      'sidenavn', 'fra_bagside', 3, v_fri,    12),
    (v_pub, 'Håndværkersiden',   'sidenavn', 'fra_bagside', 5, v_fri,    13),
    (v_pub, 'Det sker-siden',    'sidenavn', 'midt',        0, v_fri,    14),
    (v_pub, 'Kirkesiden',        'sidenavn', 'midt',        1, v_hoejre, 15);
end $$;

-- Sidenummer for en placering i en avis med et bestemt antal sider (null = ingen bestemt side)
create function public.sidenummer(p_position_type text, p_position int, p_antal_sider int) returns int
language sql immutable set search_path = '' as $$
  select case p_position_type
    when 'fast' then p_position
    when 'fra_bagside' then p_antal_sider + 1 - p_position
    when 'midt' then p_antal_sider / 2 + p_position
    else null end
$$;

-- ─────────────────────────────────────────────────────────────
-- Priser (mm-pris pr. spaltemillimeter) med gyldig-fra-dato
-- ─────────────────────────────────────────────────────────────
-- En pris kan gælde en placering generelt, en placering i én bestemt udgave,
-- eller alle placeringer i én bestemt udgave (placering_id tom).
create table public.priser (
  id           uuid primary key default gen_random_uuid(),
  placering_id uuid references public.placeringer(id) on delete cascade,
  udgave_id    uuid references public.udgaver(id) on delete cascade,
  mm_pris      numeric(10,2) not null check (mm_pris >= 0),
  gyldig_fra   date not null default date '2000-01-01',
  oprettet     timestamptz not null default now(),
  check (placering_id is not null or udgave_id is not null)
);
create unique index priser_entydig on public.priser
  (coalesce(placering_id, '00000000-0000-0000-0000-000000000000'), coalesce(udgave_id, '00000000-0000-0000-0000-000000000000'), gyldig_fra);

-- ─────────────────────────────────────────────────────────────
-- Kvantumrabat og hvordan rabatter kombineres
-- ─────────────────────────────────────────────────────────────
create table public.kvantumtrin (
  id               uuid primary key default gen_random_uuid(),
  navn             text not null check (length(trim(navn)) > 0),
  -- Fra hvor stor en andel af en hel side (i procent) trinnet gælder
  fra_andel        numeric(5,1) not null check (fra_andel > 0 and fra_andel <= 1000),
  rabat            numeric(5,1) not null check (rabat between 0 and 100),
  aktiv            boolean not null default true,
  oprettet         timestamptz not null default now()
);
insert into public.kvantumtrin (navn, fra_andel, rabat) values
  ('Kvart side', 25, 10), ('Halv side', 50, 15), ('Hel side', 100, 25);

-- Én række med fælles prisindstillinger
create table public.prisindstillinger (
  id                integer primary key default 1 check (id = 1),
  -- sum: rabatterne lægges sammen · efter_hinanden: rabat på rabat · stoerste: kun den største gælder
  rabat_kombination text not null default 'sum' check (rabat_kombination in ('sum', 'efter_hinanden', 'stoerste')),
  opdateret         timestamptz not null default now()
);
insert into public.prisindstillinger default values;

-- ─────────────────────────────────────────────────────────────
-- Prisopslag og den samlede prisberegning
-- ─────────────────────────────────────────────────────────────
-- mm-pris for en placering på en dato (og evt. i en bestemt udgave). Rækkefølge:
-- 1. pris for placeringen i udgaven  2. pris for hele udgaven  3. placeringens pris
-- 4. det samme for den placering, den følger (fx Kommunesiden → Fri placering)
create function public.mm_pris(p_placering_id uuid, p_dato date, p_udgave_id uuid default null)
returns table (mm_pris numeric, kilde text)
language plpgsql stable set search_path = '' as $$
declare v_id uuid := p_placering_id; v_navn text; v_trin int := 0;
begin
  while v_id is not null and v_trin < 5 loop
    select navn into v_navn from public.placeringer where id = v_id;
    if p_udgave_id is not null then
      return query select p.mm_pris, (v_navn || ', særpris for udgaven')::text from public.priser p
        where p.placering_id = v_id and p.udgave_id = p_udgave_id and p.gyldig_fra <= p_dato
        order by p.gyldig_fra desc limit 1;
      if found then return; end if;
      if v_trin = 0 then
        return query select p.mm_pris, 'Udgavens pris'::text from public.priser p
          where p.placering_id is null and p.udgave_id = p_udgave_id and p.gyldig_fra <= p_dato
          order by p.gyldig_fra desc limit 1;
        if found then return; end if;
      end if;
    end if;
    return query select p.mm_pris, v_navn from public.priser p
      where p.placering_id = v_id and p.udgave_id is null and p.gyldig_fra <= p_dato
      order by p.gyldig_fra desc limit 1;
    if found then return; end if;
    select foelger_id into v_id from public.placeringer where id = v_id;
    v_trin := v_trin + 1;
  end loop;
end $$;

-- Den samlede prisberegning. Bruges af både skærmen og (senere) fakturaen, så de altid er enige.
-- Kundens rabat: giv enten p_kunde_id (så bruges kundens gældende rabat på datoen) eller p_kunderabat direkte.
create function public.beregn_pris(
  p_placering_id uuid,
  p_spalter int,
  p_hoejde_mm numeric,
  p_dato date,
  p_udgave_id uuid default null,
  p_kunde_id uuid default null,
  p_kunderabat numeric default null
) returns table (
  mm_pris numeric, pris_kilde text, spaltemm numeric, andel_af_side numeric, brutto numeric,
  kvantum_navn text, kvantum_rabat numeric, kunde_rabat numeric, samlet_rabat numeric, rabat_kr numeric, netto numeric
)
language plpgsql stable set search_path = '' as $$
declare
  v_pub public.publikationer;
  v_mm numeric; v_kilde text; v_kvnavn text; v_kv numeric := 0; v_ku numeric := 0; v_samlet numeric; v_regel text;
begin
  if p_spalter is null or p_spalter < 1 or p_hoejde_mm is null or p_hoejde_mm <= 0 then
    raise exception 'Spalter og højde skal være større end 0';
  end if;
  select pb.* into v_pub from public.placeringer pl join public.publikationer pb on pb.id = pl.publikation_id where pl.id = p_placering_id;
  if v_pub.id is null then raise exception 'Ukendt placering'; end if;
  if p_spalter > v_pub.spalter then raise exception 'Annoncen er bredere end siden (% spalter)', v_pub.spalter; end if;

  select m.mm_pris, m.kilde into v_mm, v_kilde from public.mm_pris(p_placering_id, p_dato, p_udgave_id) m;
  if v_mm is null then raise exception 'Der er ingen pris for placeringen på datoen'; end if;

  spaltemm := p_spalter * p_hoejde_mm;
  andel_af_side := round(100.0 * spaltemm / (v_pub.spalter * v_pub.sidehoejde_mm), 1);
  brutto := round(spaltemm * v_mm, 2);

  select k.navn, k.rabat into v_kvnavn, v_kv from public.kvantumtrin k
    where k.aktiv and k.fra_andel <= andel_af_side order by k.fra_andel desc limit 1;
  v_kv := coalesce(v_kv, 0);
  v_ku := coalesce(p_kunderabat, case when p_kunde_id is not null then public.gaeldende_rabat(p_kunde_id, p_dato) end, 0);

  select rabat_kombination into v_regel from public.prisindstillinger where id = 1;
  v_samlet := case coalesce(v_regel, 'sum')
    when 'sum' then v_kv + v_ku
    when 'efter_hinanden' then 100 - (100 - v_kv) * (100 - v_ku) / 100
    else greatest(v_kv, v_ku) end;
  v_samlet := least(100, greatest(0, v_samlet));

  mm_pris := v_mm; pris_kilde := v_kilde;
  kvantum_navn := v_kvnavn; kvantum_rabat := v_kv; kunde_rabat := v_ku; samlet_rabat := round(v_samlet, 2);
  netto := round(brutto * (100 - v_samlet) / 100, 2);
  rabat_kr := brutto - netto;
  return next;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Log og adgang
-- ─────────────────────────────────────────────────────────────
create trigger log_placeringer       after insert or update or delete on public.placeringer       for each row execute function public.log_aendring();
create trigger log_priser            after insert or update or delete on public.priser            for each row execute function public.log_aendring();
create trigger log_kvantumtrin       after insert or update or delete on public.kvantumtrin       for each row execute function public.log_aendring();
create trigger log_prisindstillinger after update on public.prisindstillinger                     for each row execute function public.log_aendring();

alter table public.placeringer       enable row level security;
alter table public.priser            enable row level security;
alter table public.kvantumtrin       enable row level security;
alter table public.prisindstillinger enable row level security;
revoke all on public.placeringer, public.priser, public.kvantumtrin, public.prisindstillinger from anon;
grant select, insert, update, delete on public.placeringer, public.priser, public.kvantumtrin to authenticated;
grant select, update on public.prisindstillinger to authenticated;

-- Placeringer og sidenavne: alle interne (layoutere skal kunne vælge sider). Priser: kun dem, der ser salg.
create policy "interne ser placeringer" on public.placeringer for select to authenticated using (public.er_intern());
create policy "admin retter placeringer" on public.placeringer for all to authenticated using (public.er_admin()) with check (public.er_admin());
create policy "salg ser priser" on public.priser for select to authenticated using (public.kan_se_salg());
create policy "admin retter priser" on public.priser for all to authenticated using (public.er_admin()) with check (public.er_admin());
create policy "salg ser kvantumtrin" on public.kvantumtrin for select to authenticated using (public.kan_se_salg());
create policy "admin retter kvantumtrin" on public.kvantumtrin for all to authenticated using (public.er_admin()) with check (public.er_admin());
create policy "salg ser prisindstillinger" on public.prisindstillinger for select to authenticated using (public.kan_se_salg());
create policy "admin retter prisindstillinger" on public.prisindstillinger for update to authenticated using (public.er_admin()) with check (public.er_admin());

revoke execute on function public.mm_pris(uuid, date, uuid), public.beregn_pris(uuid, int, numeric, date, uuid, uuid, numeric) from public, anon;
grant execute on function public.mm_pris(uuid, date, uuid), public.beregn_pris(uuid, int, numeric, date, uuid, uuid, numeric) to authenticated;
