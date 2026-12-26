-- Trin 9: Prisændring og varsling.
-- En prisændring lægger nye mm-priser fra en dato (gælder alle annoncer). Faste kunder (kunder med en rabataftale)
-- kommer på et varslingsskema og beholder de gamle priser, til de er varslet og prisændringen er sat i kraft for dem.
-- Varslingen sendes med kundens næste faktura i e-conomic (eller markeres manuelt). Faste priser for online og SoMe kan
-- lægges ind (tomme nu).

create table public.prisaendringer (
  id               uuid primary key default gen_random_uuid(),
  navn             text not null,
  gyldig_fra       date not null,
  varslingsfrist   int not null default 30 check (varslingsfrist between 0 and 365),   -- dage
  varslingstekst   text not null default '',
  oprettet         timestamptz not null default now(),
  oprettet_af      uuid default auth.uid() references public.profiler(id)
);
create trigger log_prisaendringer after insert or update or delete on public.prisaendringer for each row execute function public.log_aendring();
alter table public.priser add column prisaendring_id uuid references public.prisaendringer(id) on delete cascade;

create table public.prisaendring_kunder (
  prisaendring_id uuid not null references public.prisaendringer(id) on delete cascade,
  kunde_id        uuid not null references public.kunder(id) on delete cascade,
  status          text not null default 'ikke_varslet' check (status in ('ikke_varslet', 'varslet')),
  varslet_dato    date,
  varslet_via     text check (varslet_via in ('faktura', 'manuelt')),
  implementer_fra date,          -- fra denne dato får kunden de nye priser. Tom = beholder de gamle
  note            text not null default '',
  primary key (prisaendring_id, kunde_id)
);
create trigger log_prisaendring_kunder after insert or update or delete on public.prisaendring_kunder for each row execute function public.log_aendring();

alter table public.prisaendringer enable row level security;
alter table public.prisaendring_kunder enable row level security;
grant select, insert, update, delete on public.prisaendringer, public.prisaendring_kunder to authenticated;
create policy "prisaendringer: salg ser" on public.prisaendringer for select to authenticated using (public.kan_se_salg());
create policy "prisaendringer: admin retter" on public.prisaendringer for all to authenticated using (public.er_admin()) with check (public.er_admin());
create policy "prisaendring_kunder: salg ser" on public.prisaendring_kunder for select to authenticated using (public.kan_se_salg());
create policy "prisaendring_kunder: salg retter" on public.prisaendring_kunder for all to authenticated using (public.kan_se_salg()) with check (public.kan_se_salg());

-- Hvilken dato skal kundens mm-pris findes efter? Holdes kunden tilbage, bruges prisen dagen før prisændringen.
create function public.kundens_prisdato(p_kunde_id uuid, p_dato date) returns date
language sql stable security definer set search_path = '' as $$
  select coalesce((select min(pa.gyldig_fra) - 1 from public.prisaendring_kunder pk join public.prisaendringer pa on pa.id = pk.prisaendring_id
                    where pk.kunde_id = p_kunde_id and pa.gyldig_fra <= p_dato and (pk.implementer_fra is null or p_dato < pk.implementer_fra)), p_dato)
$$;

-- beregn_pris: som før, men en tilbageholdt kunde får den gamle pris
create or replace function public.beregn_pris(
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
  v_prisdato date := p_dato;
begin
  if p_spalter is null or p_spalter < 1 or p_hoejde_mm is null or p_hoejde_mm <= 0 then
    raise exception 'Spalter og højde skal være større end 0';
  end if;
  select pb.* into v_pub from public.placeringer pl join public.publikationer pb on pb.id = pl.publikation_id where pl.id = p_placering_id;
  if v_pub.id is null then raise exception 'Ukendt placering'; end if;
  if p_spalter > v_pub.spalter then raise exception 'Annoncen er bredere end siden (% spalter)', v_pub.spalter; end if;

  if p_kunde_id is not null then v_prisdato := public.kundens_prisdato(p_kunde_id, p_dato); end if;
  select m.mm_pris, m.kilde into v_mm, v_kilde from public.mm_pris(p_placering_id, v_prisdato, p_udgave_id) m;
  if v_mm is null then raise exception 'Der er ingen pris for placeringen på datoen'; end if;
  if v_prisdato <> p_dato then v_kilde := v_kilde || ' (gammel pris, ikke varslet)'; end if;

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

-- Opret en prisændring: nye mm-priser fra datoen og varslingsskemaet med alle faste kunder (kunder med en rabataftale på datoen)
create function public.opret_prisaendring(p_navn text, p_gyldig_fra date, p_priser jsonb, p_frist int default 30, p_tekst text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_n int;
begin
  if not public.er_admin() then raise exception 'Kun administrator kan lave prisændringer'; end if;
  if p_gyldig_fra <= current_date then raise exception 'Datoen skal ligge i fremtiden'; end if;
  insert into public.prisaendringer (navn, gyldig_fra, varslingsfrist, varslingstekst) values (p_navn, p_gyldig_fra, p_frist, p_tekst) returning id into v_id;
  insert into public.priser (placering_id, mm_pris, gyldig_fra, prisaendring_id)
  select (e ->> 'placering_id')::uuid, (e ->> 'mm_pris')::numeric, p_gyldig_fra, v_id from jsonb_array_elements(p_priser) e
   where (e ->> 'mm_pris') is not null
  on conflict (coalesce(placering_id, '00000000-0000-0000-0000-000000000000'), coalesce(udgave_id, '00000000-0000-0000-0000-000000000000'), gyldig_fra)
  do update set mm_pris = excluded.mm_pris, prisaendring_id = excluded.prisaendring_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'Der er ingen nye priser'; end if;
  insert into public.prisaendring_kunder (prisaendring_id, kunde_id)
  select distinct v_id, r.kunde_id from public.kunde_rabatter r join public.kunder k on k.id = r.kunde_id
   where k.status <> 'lukket' and r.gyldig_fra <= p_gyldig_fra and (r.gyldig_til is null or r.gyldig_til >= p_gyldig_fra);
  return v_id;
end $$;

-- Markér en kunde som varslet: de nye priser gælder fra prisændringens dato, men tidligst varslingsfristen efter varslingen
create function public.marker_varslet(p_prisaendring uuid, p_kunde uuid, p_dato date default current_date, p_via text default 'manuelt')
returns date language plpgsql security definer set search_path = '' as $$
declare pa public.prisaendringer; v date;
begin
  if not public.kan_se_salg() then raise exception 'Ingen adgang'; end if;
  select * into pa from public.prisaendringer where id = p_prisaendring;
  v := greatest(pa.gyldig_fra, p_dato + pa.varslingsfrist);
  update public.prisaendring_kunder set status = 'varslet', varslet_dato = p_dato, varslet_via = p_via, implementer_fra = coalesce(implementer_fra, v)
   where prisaendring_id = p_prisaendring and kunde_id = p_kunde;
  return v;
end $$;

-- Varsling med fakturaen: når der laves en kladde til en kunde, der mangler varsling, får fakturaen varslingsteksten,
-- og når kladden er sendt til e-conomic, er kunden varslet.
alter table public.faktura_kladder add column note text not null default '';
alter table public.faktura_kladder add column varsler uuid references public.prisaendringer(id) on delete set null;

create function public.kladde_varsling() returns trigger language plpgsql security definer set search_path = '' as $$
declare pa record;
begin
  if tg_op = 'INSERT' and new.modtager_kunde_id is not null then
    select p.id, p.varslingstekst, p.gyldig_fra into pa from public.prisaendring_kunder pk join public.prisaendringer p on p.id = pk.prisaendring_id
     where pk.kunde_id = new.modtager_kunde_id and pk.status = 'ikke_varslet' order by p.gyldig_fra limit 1;
    if pa.id is not null then
      new.varsler := pa.id;
      new.note := replace(coalesce(nullif(pa.varslingstekst, ''), 'Vi justerer vores annoncepriser pr. {dato}.'), '{dato}', to_char(pa.gyldig_fra, 'DD.MM.YYYY'));
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'sendt' and old.status <> 'sendt' and new.varsler is not null then
    perform public.marker_varslet(new.varsler, new.modtager_kunde_id, new.fakturadato, 'faktura');
  end if;
  return new;
end $$;
create trigger kladde_varsling before insert or update on public.faktura_kladder for each row execute function public.kladde_varsling();

-- kladde_data sender også noten med
create or replace function public.kladde_data(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare k public.faktura_kladder; v jsonb;
begin
  if not public.er_admin() then raise exception 'Ingen adgang'; end if;
  select * into k from public.faktura_kladder where id = p_id;
  if k.id is null then raise exception 'Kladden findes ikke'; end if;
  select jsonb_build_object(
    'id', k.id, 'noegle', k.noegle, 'status', k.status, 'economic_nr', k.economic_nr, 'fakturadato', k.fakturadato,
    'periode_fra', k.periode_fra, 'periode_til', k.periode_til, 'note', k.note,
    'indstillinger', (select vaerdi from public.indstillinger where noegle = 'economic'),
    'modtager', coalesce(
      (select jsonb_build_object('type', 'kunde', 'id', c.id, 'navn', c.navn, 'kundenummer', coalesce(c.economic_kundenummer, c.kundenummer),
              'kategori', c.kategori, 'adresse', c.adresse, 'postnr', c.postnr, 'by', c.by, 'email', coalesce(nullif(c.faktura_email, ''), c.email),
              'cvr', c.cvr, 'ean', c.ean, 'kundegruppe', c.economic_kundegruppe)
         from public.kunder c where c.id = k.modtager_kunde_id),
      (select jsonb_build_object('type', 'betaler', 'id', b.id, 'navn', b.navn, 'kundenummer', b.economic_kundenummer, 'kategori', 'erhverv',
              'adresse', b.adresse, 'postnr', b.postnr, 'by', b.by, 'email', b.faktura_email, 'cvr', b.cvr, 'ean', b.ean, 'kundegruppe', '')
         from public.betalere b where b.id = k.modtager_betaler_id)),
    'linjer', coalesce((select jsonb_agg(jsonb_build_object('linjenr', l.linjenr, 'produkttype', l.produkttype, 'tekst', l.tekst,
              'antal', l.antal, 'stykpris', l.stykpris, 'rabat_pct', l.rabat_pct, 'beloeb', l.beloeb) order by l.linjenr)
         from public.faktura_linjer l where l.kladde_id = k.id), '[]'::jsonb))
  into v;
  return v;
end $$;

-- Flag: kunder, der ikke er varslet, når der er højst 7 dage til fristen (prisændringens dato minus varslingsfristen).
-- Går til kundens ansvarlige (sælgeren) og til administrator.
create function public.varslingsflag()
returns table (prisaendring_id uuid, navn text, gyldig_fra date, frist date, kunde_id uuid, kunde text, ansvarlig_id uuid)
language sql stable security definer set search_path = '' as $$
  select pa.id, pa.navn, pa.gyldig_fra, pa.gyldig_fra - pa.varslingsfrist, k.id, k.navn, public.flag_modtager(k.id)
    from public.prisaendring_kunder pk
    join public.prisaendringer pa on pa.id = pk.prisaendring_id
    join public.kunder k on k.id = pk.kunde_id
   where pk.status = 'ikke_varslet' and current_date >= pa.gyldig_fra - pa.varslingsfrist - 7
     and (public.er_admin() or public.flag_modtager(k.id) = auth.uid())
   order by pa.gyldig_fra - pa.varslingsfrist, k.navn
$$;

-- ── Faste priser for online og SoMe (tomme nu). Prisrækkefølgen: aftalt pris, ellers prislisten.
create table public.online_priser (
  id           uuid primary key default gen_random_uuid(),
  placering_id uuid not null references public.online_placeringer(id) on delete cascade,
  periodetype  text not null check (periodetype in ('uge', 'maaned', 'kvartal', 'halvaar', 'aar')),
  pris         numeric(12,2) not null check (pris >= 0),
  gyldig_fra   date not null default current_date,
  unique (placering_id, periodetype, gyldig_fra)
);
create table public.some_priser (
  id           uuid primary key default gen_random_uuid(),
  medie_id     uuid not null references public.medier(id) on delete cascade,
  antal_opslag int check (antal_opslag > 0),      -- tom = pris pr. opslag; ellers en pakke med dette antal
  pris         numeric(12,2) not null check (pris >= 0),
  gyldig_fra   date not null default current_date
);
create unique index some_priser_entydig on public.some_priser (medie_id, coalesce(antal_opslag, 0), gyldig_fra);
alter table public.online_priser enable row level security;
alter table public.some_priser enable row level security;
grant select, insert, update, delete on public.online_priser, public.some_priser to authenticated;
create policy "online_priser: salg ser" on public.online_priser for select to authenticated using (public.kan_se_salg());
create policy "online_priser: admin retter" on public.online_priser for all to authenticated using (public.er_admin()) with check (public.er_admin());
create policy "some_priser: salg ser" on public.some_priser for select to authenticated using (public.kan_se_salg());
create policy "some_priser: admin retter" on public.some_priser for all to authenticated using (public.er_admin()) with check (public.er_admin());

revoke execute on function public.opret_prisaendring(text, date, jsonb, int, text), public.marker_varslet(uuid, uuid, date, text),
  public.varslingsflag(), public.kundens_prisdato(uuid, date) from public, anon;
grant execute on function public.opret_prisaendring(text, date, jsonb, int, text), public.marker_varslet(uuid, uuid, date, text),
  public.varslingsflag(), public.kundens_prisdato(uuid, date) to authenticated;
