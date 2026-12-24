-- Trin 6: Online og SoMe.
-- Medier (hjemmesider og SoMe-kanaler), onlineplaceringer, linjer pr. medie på aftalen,
-- grafikerliste, rettighedsskema med "Opslag lavet" og flag til moderatorerne.

-- ── Aftalen kan være "kun online/SoMe" (ingen uger i avisen)
alter table public.aftaler add column print boolean not null default true;

create or replace function public.ny_udgave_til_aftaler() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id, side_id)
  select a.id, new.id, a.spalter, a.hoejde_mm, a.placering_id, a.side_id
  from public.aftaler a
  where a.publikation_id = new.publikation_id and a.print and a.status in ('aktiv', 'accepteret')
    and a.moenster <> 'valgte' and not new.aflyst
    and new.udgivelsesdato >= a.fra_dato and (a.til_dato is null or new.udgivelsesdato <= a.til_dato)
    and public.passer_moenster(a.moenster, a.fra_dato, new.udgivelsesdato)
  on conflict do nothing;
  return new;
end $$;

-- ── Medier
create table public.medier (
  id             uuid primary key default gen_random_uuid(),
  publikation_id uuid not null references public.publikationer(id),
  type           text not null check (type in ('online', 'some')),
  navn           text not null,
  platform       text not null default '',   -- fx Facebook (SoMe)
  aktiv          boolean not null default true,
  raekkefoelge   int not null default 0,
  unique (publikation_id, navn)
);
insert into public.medier (publikation_id, type, navn, platform, raekkefoelge)
select p.id, m.type, m.navn, m.platform, m.r
  from public.publikationer p
  join (values ('dragoer-nyt', 'online', 'dragoer-nyt.dk', '', 1), ('amager-nyt', 'online', 'amagernyt.dk', '', 2),
               ('dragoer-nyt', 'some', 'Facebook · Dragør Nyt', 'Facebook', 3), ('amager-nyt', 'some', 'Facebook · Amager Nyt', 'Facebook', 4))
       as m(kode, type, navn, platform, r) on m.kode = p.kode;

create table public.online_placeringer (
  id           uuid primary key default gen_random_uuid(),
  medie_id     uuid not null references public.medier(id) on delete cascade,
  navn         text not null,
  bredde_px    int check (bredde_px > 0),
  hoejde_px    int check (hoejde_px > 0),
  aktiv        boolean not null default true,
  raekkefoelge int not null default 0
);

-- ── Linjer pr. medie på aftalen
create table public.aftale_produkter (
  id            uuid primary key default gen_random_uuid(),
  aftale_id     uuid not null references public.aftaler(id) on delete cascade,
  medie_id      uuid not null references public.medier(id),
  fra           date not null,
  til           date not null,
  placering_id  uuid references public.online_placeringer(id) on delete set null,   -- kun online
  antal_opslag  int check (antal_opslag > 0),                                        -- kun SoMe; tom = ubegrænset
  prismodel     text not null default 'aftalt' check (prismodel in ('aftalt', 'periode', 'opslag', 'pakke', 'inkluderet')),
  periodetype   text check (periodetype in ('uge', 'maaned', 'kvartal', 'halvaar', 'aar')),
  pris          numeric(12,2) not null default 0 check (pris >= 0),   -- aftalt/pakke: i alt · periode: pr. periode · opslag: pr. opslag
  listevaerdi   numeric(12,2) check (listevaerdi >= 0),               -- inkluderet: hvad det er værd
  status        text not null default 'mangler_materiale'
                check (status in ('mangler_materiale', 'kunde_rykket', 'materiale_modtaget', 'egen_korrektur', 'korrektur_sendt', 'kunde_godkendt')),
  aflyst        boolean not null default false,
  note          text not null default '',
  oprettet      timestamptz not null default now(),
  check (til >= fra),
  check (prismodel <> 'periode' or periodetype is not null)
);
create index aftale_produkter_aftale on public.aftale_produkter (aftale_id);
create index aftale_produkter_til on public.aftale_produkter (til);
create trigger log_aftale_produkter after insert or update or delete on public.aftale_produkter for each row execute function public.log_aendring();

-- Antal perioder (påbegyndte) mellem fra og til
create function public.antal_perioder(p_type text, p_fra date, p_til date) returns int
language sql immutable set search_path = '' as $$
  select greatest(1, case p_type
    when 'uge' then ceil(((p_til - p_fra) + 1) / 7.0)::int
    when 'maaned' then (extract(year from age(p_til + 1, p_fra)) * 12 + extract(month from age(p_til + 1, p_fra))
                        + case when extract(day from age(p_til + 1, p_fra)) > 0 then 1 else 0 end)::int
    when 'kvartal' then ceil(((extract(year from age(p_til + 1, p_fra)) * 12 + extract(month from age(p_til + 1, p_fra))
                        + case when extract(day from age(p_til + 1, p_fra)) > 0 then 1 else 0 end)) / 3.0)::int
    when 'halvaar' then ceil(((extract(year from age(p_til + 1, p_fra)) * 12 + extract(month from age(p_til + 1, p_fra))
                        + case when extract(day from age(p_til + 1, p_fra)) > 0 then 1 else 0 end)) / 6.0)::int
    when 'aar' then ceil(((extract(year from age(p_til + 1, p_fra)) * 12 + extract(month from age(p_til + 1, p_fra))
                        + case when extract(day from age(p_til + 1, p_fra)) > 0 then 1 else 0 end)) / 12.0)::int
    else 1 end)
$$;

-- Linjens pris i alt (bruges af skærmen nu og af faktureringen i trin 7). Ingen rabat på online og SoMe.
create function public.produkt_pris(p public.aftale_produkter) returns numeric
language sql stable set search_path = '' as $$
  select case
    when p.aflyst or exists (select 1 from public.aftaler a where a.id = p.aftale_id and a.egenannonce) then 0
    when p.prismodel = 'inkluderet' then 0
    when p.prismodel = 'periode' then p.pris * public.antal_perioder(p.periodetype, p.fra, p.til)
    when p.prismodel = 'opslag' then p.pris * coalesce(p.antal_opslag, 0)
    else p.pris end
$$;

-- ── Opslag og flag
create table public.some_opslag (
  id           uuid primary key default gen_random_uuid(),
  produkt_id   uuid not null references public.aftale_produkter(id) on delete cascade,
  dato         date not null default current_date,
  moderator_id uuid default auth.uid() references public.profiler(id),
  oprettet     timestamptz not null default now()
);
create index some_opslag_produkt on public.some_opslag (produkt_id);
create trigger log_some_opslag after insert or update or delete on public.some_opslag for each row execute function public.log_aendring();

-- Kvittering pr. linje, flagtype og til-dato (forlænges aftalen, kommer der et nyt flag)
create table public.some_flag_kvittering (
  produkt_id  uuid not null references public.aftale_produkter(id) on delete cascade,
  type        text not null check (type in ('gul', 'roed', 'opbrugt')),
  til         date not null,
  kvitteret_af uuid default auth.uid() references public.profiler(id),
  kvitteret   timestamptz not null default now(),
  primary key (produkt_id, type, til)
);

create function public.er_moderator() returns boolean language sql stable security definer set search_path = '' as $$
  select public.har_rolle('moderator') or public.har_rolle('administrator')
$$;
create function public.ser_grafikerliste() returns boolean language sql stable security definer set search_path = '' as $$
  select public.kan_se_kunder() or public.har_rolle('ekstern_grafiker')
$$;

-- ── Adgang
alter table public.medier enable row level security;
alter table public.online_placeringer enable row level security;
alter table public.aftale_produkter enable row level security;
alter table public.some_opslag enable row level security;
alter table public.some_flag_kvittering enable row level security;
grant select, insert, update, delete on public.medier, public.online_placeringer, public.aftale_produkter to authenticated;
grant select on public.some_opslag, public.some_flag_kvittering to authenticated;

create policy "medier: alle ser" on public.medier for select to authenticated using (true);
create policy "medier: admin retter" on public.medier for all to authenticated using (public.er_admin()) with check (public.er_admin());
create policy "online_placeringer: alle ser" on public.online_placeringer for select to authenticated using (true);
create policy "online_placeringer: admin retter" on public.online_placeringer for all to authenticated using (public.er_admin()) with check (public.er_admin());
create policy "aftale_produkter: se" on public.aftale_produkter for select to authenticated using (public.kan_se_kunder());
create policy "aftale_produkter: salg skriver" on public.aftale_produkter for insert to authenticated with check (public.kan_se_salg());
create policy "aftale_produkter: salg retter" on public.aftale_produkter for update to authenticated using (public.kan_se_salg()) with check (public.kan_se_salg());
create policy "aftale_produkter: salg sletter" on public.aftale_produkter for delete to authenticated using (public.kan_se_salg());
create policy "some_opslag: se" on public.some_opslag for select to authenticated using (public.er_moderator() or public.kan_se_kunder());
create policy "kvittering: se" on public.some_flag_kvittering for select to authenticated using (public.er_moderator() or public.kan_se_kunder());

-- ── Grafikerlisten: onlinelinjer uden priser (layouter, ekstern grafiker og salg)
create function public.grafikerliste(p_alle boolean default false)
returns table (id uuid, aftale_id uuid, ordrenummer bigint, kunde text, hjemmeside text, placering text, bredde_px int, hoejde_px int,
               fra date, til date, deadline date, status text, note text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ser_grafikerliste() then raise exception 'Ingen adgang'; end if;
  return query
    select p.id, a.id, a.ordrenummer, k.navn, m.navn, op.navn, op.bredde_px, op.hoejde_px, p.fra, p.til,
           -- materiale-deadline: 3 arbejdsdage før fra-datoen
           (select d::date from generate_series(p.fra - 10, p.fra - 1, interval '1 day') d
             where extract(isodow from d) < 6 order by d desc offset 2 limit 1),
           p.status, p.note
      from public.aftale_produkter p
      join public.medier m on m.id = p.medie_id and m.type = 'online'
      join public.aftaler a on a.id = p.aftale_id and a.status <> 'aflyst'
      join public.kunder k on k.id = a.kunde_id
      left join public.online_placeringer op on op.id = p.placering_id
     where not p.aflyst and (p_alle or p.til >= current_date);
end $$;

create function public.saet_online_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.ser_grafikerliste() then raise exception 'Ingen adgang'; end if;
  update public.aftale_produkter set status = p_status
   where id = p_id and exists (select 1 from public.medier m where m.id = medie_id and m.type = 'online');
end $$;

-- ── Rettighedsskemaet: SoMe-linjer fra fra-datoen til og med til-datoen (moderatorer ser ingen priser)
create function public.rettighedsskema()
returns table (id uuid, kunde text, kanal text, fra date, til date, antal_opslag int, lavet int, note text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.er_moderator() or public.kan_se_kunder()) then raise exception 'Ingen adgang'; end if;
  return query
    select p.id, k.navn, m.navn, p.fra, p.til, p.antal_opslag,
           (select count(*)::int from public.some_opslag o where o.produkt_id = p.id), p.note
      from public.aftale_produkter p
      join public.medier m on m.id = p.medie_id and m.type = 'some'
      join public.aftaler a on a.id = p.aftale_id and a.status <> 'aflyst'
      join public.kunder k on k.id = a.kunde_id
     where not p.aflyst and current_date between p.fra and p.til
     order by p.til, k.navn;
end $$;

create function public.opslag_lavet(p_id uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int;
begin
  if not public.er_moderator() then raise exception 'Ingen adgang'; end if;
  select p.*, m.type as mtype into r from public.aftale_produkter p join public.medier m on m.id = p.medie_id where p.id = p_id;
  if r.id is null or r.mtype <> 'some' or r.aflyst or current_date not between r.fra and r.til then raise exception 'Linjen er ikke aktiv'; end if;
  select count(*) into n from public.some_opslag where produkt_id = p_id;
  if r.antal_opslag is not null and n >= r.antal_opslag then raise exception 'Alle opslag er brugt'; end if;
  insert into public.some_opslag (produkt_id) values (p_id);
  return n + 1;
end $$;

-- Flag: gul 7 dage før til-datoen, rød fra til-datoen. Ligger, til en moderator kvitterer.
-- Desuden "opbrugt", når alle opslag i en SoMe-pakke er brugt.
create function public.some_flag()
returns table (produkt_id uuid, type text, til date, kunde text, kanal text, tekst text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.er_moderator() then return; end if;
  return query
    with l as (
      select p.id, p.til, p.antal_opslag, k.navn as kunde, m.navn as kanal,
             (select count(*) from public.some_opslag o where o.produkt_id = p.id) as lavet
        from public.aftale_produkter p
        join public.medier m on m.id = p.medie_id and m.type = 'some'
        join public.aftaler a on a.id = p.aftale_id and a.status <> 'aflyst'
        join public.kunder k on k.id = a.kunde_id
       where not p.aflyst and p.til >= current_date - 60
    ), f as (
      select l.id, 'roed'::text t, l.til, l.kunde, l.kanal, 'Rettighederne udløber ' || to_char(l.til, 'DD.MM.YYYY') as tekst
        from l where current_date >= l.til
      union all
      select l.id, 'gul', l.til, l.kunde, l.kanal, 'Rettighederne udløber om ' || (l.til - current_date) || ' dage'
        from l where current_date >= l.til - 7 and current_date < l.til
      union all
      select l.id, 'opbrugt', l.til, l.kunde, l.kanal, 'Alle ' || l.antal_opslag || ' opslag er brugt'
        from l where l.antal_opslag is not null and l.lavet >= l.antal_opslag and current_date < l.til
    )
    select f.id, f.t, f.til, f.kunde, f.kanal, f.tekst from f
     where not exists (select 1 from public.some_flag_kvittering q where q.produkt_id = f.id and q.type = f.t and q.til = f.til)
     order by f.til;
end $$;

create function public.kvitter_some_flag(p_id uuid, p_type text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.er_moderator() then raise exception 'Ingen adgang'; end if;
  insert into public.some_flag_kvittering (produkt_id, type, til)
  select p.id, p_type, p.til from public.aftale_produkter p where p.id = p_id
  on conflict do nothing;
end $$;

revoke execute on function public.er_moderator(), public.ser_grafikerliste(), public.grafikerliste(boolean), public.saet_online_status(uuid, text),
  public.rettighedsskema(), public.opslag_lavet(uuid), public.some_flag(), public.kvitter_some_flag(uuid, text) from public, anon;
grant execute on function public.er_moderator(), public.ser_grafikerliste(), public.grafikerliste(boolean), public.saet_online_status(uuid, text),
  public.rettighedsskema(), public.opslag_lavet(uuid), public.some_flag(), public.kvitter_some_flag(uuid, text) to authenticated;
