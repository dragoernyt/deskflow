-- Trin 7: Fakturering. Fakturakladder pr. modtager og kørsel, linjer med frosset pris,
-- afsendelse til e-conomic (kun kladder) gennem serverens API, indstillinger og gebyr (slået fra).

-- ── Indstillinger for e-conomic (produktnumre, layout, betaling, nye kunder, fakturadato, gebyr)
insert into public.indstillinger (noegle, vaerdi) values ('economic', '{
  "produkter": {"annonce": "1", "online": "2", "some": "3", "gebyr": "4"},
  "layout": 19, "betalingsbetingelse": 1, "momszone": 1,
  "kundegruppe_erhverv": 1, "kundegruppe_privat": 2,
  "opret_kunder": true, "fakturadato": "sidste_dag",
  "gebyr": {"aktiv": false, "navn": "Faktureringsgebyr", "beloeb": 0}
}') on conflict (noegle) do nothing;

-- ── Kladder og linjer
create table public.faktura_kladder (
  id                  uuid primary key default gen_random_uuid(),
  noegle              text not null unique,            -- fast nøgle, så en genafsendelse aldrig laver en dublet i e-conomic
  modtager_kunde_id   uuid references public.kunder(id),
  modtager_betaler_id uuid references public.betalere(id),
  periode_fra         date not null,
  periode_til         date not null,
  fakturadato         date not null,
  status              text not null default 'kladde' check (status in ('kladde', 'sender', 'sendt', 'fejl')),
  economic_nr         int,
  fejl                text not null default '',
  sendt               timestamptz,
  oprettet            timestamptz not null default now(),
  oprettet_af         uuid default auth.uid() references public.profiler(id),
  check ((modtager_kunde_id is null) <> (modtager_betaler_id is null))
);
create index faktura_kladder_kunde on public.faktura_kladder (modtager_kunde_id);
create trigger log_faktura_kladder after insert or update or delete on public.faktura_kladder for each row execute function public.log_aendring();

create table public.faktura_linjer (
  id            uuid primary key default gen_random_uuid(),
  kladde_id     uuid not null references public.faktura_kladder(id) on delete cascade,
  linjenr       int not null,
  kilde_noegle  text not null,          -- ind:<id>, prod:<id>, pakke:<aftale>:<del>, gebyr
  modtager      text not null,          -- k:<kunde-id> eller b:<betaler-id>
  aftale_id     uuid references public.aftaler(id) on delete set null,
  indrykning_id uuid references public.indrykninger(id) on delete set null,
  produkt_id    uuid references public.aftale_produkter(id) on delete set null,
  produkttype   text not null check (produkttype in ('annonce', 'online', 'some', 'gebyr')),
  tekst         text not null,
  antal         numeric(10,2) not null default 1,
  stykpris      numeric(12,2) not null,      -- før rabat
  rabat_pct     numeric(5,2) not null default 0,
  beloeb        numeric(12,2) not null,      -- efter rabat
  andel_pct     numeric(5,2) not null default 100
);
create index faktura_linjer_kladde on public.faktura_linjer (kladde_id);
-- En indrykning, en onlinelinje eller en pakkedel kan kun faktureres én gang pr. modtager
create unique index faktura_linjer_en_gang on public.faktura_linjer (kilde_noegle, modtager) where kilde_noegle <> 'gebyr';

alter table public.faktura_kladder enable row level security;
alter table public.faktura_linjer enable row level security;
grant select, delete on public.faktura_kladder, public.faktura_linjer to authenticated;
create policy "kladder: salg ser" on public.faktura_kladder for select to authenticated using (public.kan_se_salg());
create policy "kladder: admin sletter usendte" on public.faktura_kladder for delete to authenticated using (public.er_admin() and status in ('kladde', 'fejl'));
create policy "linjer: salg ser" on public.faktura_linjer for select to authenticated using (public.kan_se_salg());
create policy "linjer: admin sletter" on public.faktura_linjer for delete to authenticated
  using (public.er_admin() and exists (select 1 from public.faktura_kladder k where k.id = kladde_id and k.status in ('kladde', 'fejl')));

-- Tal på dansk uden overflødige nuller (100.00 → 100, 92.5 → 92,5)
create function public.tal_dk(n numeric) returns text language sql immutable set search_path = '' as $$
  select replace(trim(trailing '.' from trim(trailing '0' from round(n, 2)::text)), '.', ',')
$$;

-- Teksten på en printlinje: "Dragør Nyt uge 12 · 2 × 100 mm · side 5 (Fri placering) · 70001-03"
create function public.printlinje_tekst(p_ind uuid) returns text language sql stable security definer set search_path = '' as $$
  select pub.navn || ' uge ' || extract(week from u.udgivelsesdato)::int || ' · ' || i.spalter || ' × ' || public.tal_dk(i.hoejde_mm) || ' mm · '
      || case when i.sidenummer is not null then 'side ' || i.sidenummer || ' (' || kp.navn || ')'
              when sp.id is not null and sp.id <> kp.id then sp.navn || ' (' || kp.navn || ')'
              else kp.navn end
      || ' · ' || a.ordrenummer || '-' || lpad(i.loebenummer::text, 2, '0')
    from public.indrykninger i
    join public.udgaver u on u.id = i.udgave_id
    join public.publikationer pub on pub.id = u.publikation_id
    join public.aftaler a on a.id = i.aftale_id
    join public.placeringer kp on kp.id = i.placering_id
    left join public.placeringer sp on sp.id = i.side_id
   where i.id = p_ind
$$;

-- ── Lav kladder for en periode
-- Print: udkomne uger i perioden. Pakkepris: efter aftalens fakturaplan. Online og SoMe: ved start (fra-datoen i perioden).
-- Hver linje fordeles efter "hvem betaler"; øre-difference lægges hos den bestillende kunde. Egenannoncer og inkluderede linjer faktureres ikke.
create function public.lav_fakturakladder(p_fra date, p_til date, p_intervaller text[] default '{uge,maaned,kvartal}', p_fakturadato date default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_ind jsonb; v_gebyr jsonb; v_antal int := 0; r record; v_kladde uuid; v_nr int;
begin
  if not public.er_admin() then raise exception 'Kun administrator kan lave fakturakladder'; end if;
  if p_til < p_fra then raise exception 'Perioden er forkert'; end if;
  select vaerdi into v_ind from public.indstillinger where noegle = 'economic';
  v_gebyr := coalesce(v_ind -> 'gebyr', '{}'::jsonb);

  create temp table if not exists _kand (kilde_noegle text, aftale_id uuid, indrykning_id uuid, produkt_id uuid, bestiller uuid,
    produkttype text, tekst text, antal numeric, stykpris numeric, rabat_pct numeric, beloeb numeric) on commit drop;
  truncate _kand;

  -- Print uden pakkepris
  insert into _kand
  select 'ind:' || i.id, a.id, i.id, null, a.kunde_id, 'annonce', public.printlinje_tekst(i.id), 1, bp.brutto, bp.samlet_rabat, bp.netto
    from public.indrykninger i
    join public.udgaver u on u.id = i.udgave_id and not u.aflyst
    join public.aftaler a on a.id = i.aftale_id
    left join public.aftale_oekonomi o on o.aftale_id = a.id
    cross join lateral public.beregn_pris(i.placering_id, i.spalter, i.hoejde_mm, u.udgivelsesdato, u.id, a.kunde_id) bp
   where u.udgivelsesdato between p_fra and least(p_til, current_date)
     and not i.aflyst and a.print and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
     and o.pakkepris is null;

  -- Pakkepris: samlet ved start
  insert into _kand
  select 'pakke:' || a.id || ':samlet', a.id, null, null, a.kunde_id, 'annonce',
         'Pakkepris · ' || a.titel || ' · ' || a.ordrenummer, 1, o.pakkepris, 0, o.pakkepris
    from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id
   where o.fakturaplan = 'samlet_start' and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
     and a.fra_dato between p_fra and p_til;

  -- Pakkepris delt ligeligt / efter hver trykt annonce: pakkeprisen delt med antal uger, faktureret når ugen er udkommet
  insert into _kand
  select 'pakke:' || i.id, a.id, i.id, null, a.kunde_id, 'annonce',
         public.printlinje_tekst(i.id) || ' · del ' || x.nr || ' af ' || x.n || ' af pakkepris',
         1, round(o.pakkepris / x.n, 2), 0, round(o.pakkepris / x.n, 2)
    from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id
    join lateral (select ii.id, row_number() over (order by uu.udgivelsesdato) nr, count(*) over () n, uu.udgivelsesdato dato
                    from public.indrykninger ii join public.udgaver uu on uu.id = ii.udgave_id
                   where ii.aftale_id = a.id and not ii.aflyst and not uu.aflyst) x on true
    join public.indrykninger i on i.id = x.id
   where o.fakturaplan in ('delt', 'efter_tryk') and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
     and x.dato between p_fra and least(p_til, current_date);

  -- Pakkepris månedlig: lige store rater pr. måned i aftalens periode
  insert into _kand
  select 'pakke:' || a.id || ':' || to_char(m.md, 'YYYY-MM'), a.id, null, null, a.kunde_id, 'annonce',
         'Pakkepris · ' || a.titel || ' · ' || to_char(m.md, 'MM.YYYY') || ' · rate ' || m.nr || ' af ' || m.n || ' · ' || a.ordrenummer,
         1, round(o.pakkepris / m.n, 2), 0, round(o.pakkepris / m.n, 2)
    from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id
    join lateral (select g::date md, row_number() over (order by g) nr, count(*) over () n
                    from generate_series(date_trunc('month', a.fra_dato),
                                         date_trunc('month', coalesce(a.til_dato,
                                           (select max(uu.udgivelsesdato) from public.indrykninger ii join public.udgaver uu on uu.id = ii.udgave_id where ii.aftale_id = a.id),
                                           a.fra_dato)), interval '1 month') g) m on true
   where o.fakturaplan = 'maanedlig' and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
     and m.md between date_trunc('month', p_fra) and p_til;

  -- Online og SoMe: ved start
  insert into _kand
  select 'prod:' || p.id, a.id, null, p.id, a.kunde_id, m.type,
         m.navn || coalesce(' · ' || op.navn || coalesce(' ' || op.bredde_px || ' × ' || op.hoejde_px || ' px', ''), '')
           || case when m.type = 'some' then coalesce(' · ' || p.antal_opslag || ' opslag', ' · ubegrænset antal opslag') else '' end
           || ' · ' || to_char(p.fra, 'DD.MM.YYYY') || '–' || to_char(p.til, 'DD.MM.YYYY') || ' · ' || a.ordrenummer,
         case p.prismodel when 'periode' then public.antal_perioder(p.periodetype, p.fra, p.til) when 'opslag' then coalesce(p.antal_opslag, 0) else 1 end,
         case when p.prismodel in ('periode', 'opslag') then p.pris else public.produkt_pris(p) end,
         0, public.produkt_pris(p)
    from public.aftale_produkter p
    join public.medier m on m.id = p.medie_id
    join public.aftaler a on a.id = p.aftale_id
    left join public.online_placeringer op on op.id = p.placering_id
   where p.fra between p_fra and p_til and not p.aflyst and p.prismodel <> 'inkluderet'
     and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet');

  -- Fordel på betalere (hvem betaler) og find modtageren (kunden selv, en anden kunde eller en anden betaler)
  create temp table if not exists _lin (modtager text, mk uuid, mb uuid, kilde_noegle text, aftale_id uuid, indrykning_id uuid, produkt_id uuid,
    produkttype text, tekst text, antal numeric, stykpris numeric, rabat_pct numeric, beloeb numeric, andel numeric) on commit drop;
  truncate _lin;
  insert into _lin
  select case when bk.anden_betaler_id is not null then 'b:' || bk.anden_betaler_id else 'k:' || bk.id end,
         case when bk.anden_betaler_id is null then bk.id end, bk.anden_betaler_id,
         c.kilde_noegle, c.aftale_id, c.indrykning_id, c.produkt_id, c.produkttype,
         c.tekst || case when f.procent < 100 then ' · ' || public.tal_dk(f.procent) || ' % af regningen' else '' end,
         c.antal,
         case when f.procent < 100 then round(c.stykpris * f.procent / 100, 2) else c.stykpris end,
         c.rabat_pct,
         case when f.procent >= 100 then c.beloeb
              when f.betaler_kunde_id <> c.bestiller then round(c.beloeb * f.procent / 100, 2)
              -- den bestillende kunde får resten (øre-difference)
              else c.beloeb - coalesce((select sum(round(c.beloeb * g.procent / 100, 2)) from public.aftale_fordeling(c.aftale_id) g
                                         where g.betaler_kunde_id <> c.bestiller), 0) end,
         f.procent
    from _kand c
    cross join lateral public.aftale_fordeling(c.aftale_id) f
    join public.kunder bk on bk.id = f.betaler_kunde_id
   where bk.faktureringsinterval = any (p_intervaller) and c.beloeb <> 0;
  delete from _lin l where exists (select 1 from public.faktura_linjer x where x.kilde_noegle = l.kilde_noegle and x.modtager = l.modtager);

  for r in select modtager, min(mk::text)::uuid mk, min(mb::text)::uuid mb from _lin group by modtager loop
    insert into public.faktura_kladder (noegle, modtager_kunde_id, modtager_betaler_id, periode_fra, periode_til, fakturadato)
      values ('DF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)), r.mk, r.mb, p_fra, p_til, coalesce(p_fakturadato, p_til))
      returning id into v_kladde;
    insert into public.faktura_linjer (kladde_id, linjenr, kilde_noegle, modtager, aftale_id, indrykning_id, produkt_id, produkttype, tekst, antal, stykpris, rabat_pct, beloeb, andel_pct)
    select v_kladde, row_number() over (order by l.produkttype = 'annonce' desc, l.tekst), l.kilde_noegle, l.modtager, l.aftale_id, l.indrykning_id, l.produkt_id,
           l.produkttype, l.tekst, l.antal, l.stykpris, l.rabat_pct, l.beloeb, l.andel
      from _lin l where l.modtager = r.modtager;
    if coalesce((v_gebyr ->> 'aktiv')::boolean, false) and coalesce((v_gebyr ->> 'beloeb')::numeric, 0) > 0 then
      select count(*) + 1 into v_nr from public.faktura_linjer where kladde_id = v_kladde;
      insert into public.faktura_linjer (kladde_id, linjenr, kilde_noegle, modtager, produkttype, tekst, antal, stykpris, beloeb)
        values (v_kladde, v_nr, 'gebyr', r.modtager, 'gebyr', coalesce(v_gebyr ->> 'navn', 'Gebyr'), 1, (v_gebyr ->> 'beloeb')::numeric, (v_gebyr ->> 'beloeb')::numeric);
    end if;
    v_antal := v_antal + 1;
  end loop;
  return v_antal;
end $$;

-- ── Det, serverens API skal bruge for at sende en kladde (modtager, linjer og indstillinger)
create function public.kladde_data(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare k public.faktura_kladder; v jsonb;
begin
  if not public.er_admin() then raise exception 'Ingen adgang'; end if;
  select * into k from public.faktura_kladder where id = p_id;
  if k.id is null then raise exception 'Kladden findes ikke'; end if;
  select jsonb_build_object(
    'id', k.id, 'noegle', k.noegle, 'status', k.status, 'economic_nr', k.economic_nr, 'fakturadato', k.fakturadato,
    'periode_fra', k.periode_fra, 'periode_til', k.periode_til,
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

-- Serveren melder tilbage: sender (før afsendelse), sendt med nummer, eller fejl
create function public.kladde_status(p_id uuid, p_status text, p_economic_nr int default null, p_fejl text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.er_admin() then raise exception 'Ingen adgang'; end if;
  update public.faktura_kladder set status = p_status, economic_nr = coalesce(p_economic_nr, economic_nr), fejl = coalesce(p_fejl, ''),
         sendt = case when p_status = 'sendt' then now() else sendt end
   where id = p_id and (status <> 'sendt' or p_status = 'sendt');
end $$;

-- Nyt e-conomic-kundenummer til en betaler eller en kunde uden kundenummer
create function public.gem_economic_kundenummer(p_type text, p_id uuid, p_nr bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.er_admin() then raise exception 'Ingen adgang'; end if;
  if p_type = 'betaler' then update public.betalere set economic_kundenummer = p_nr where id = p_id;
  else update public.kunder set economic_kundenummer = p_nr where id = p_id and economic_kundenummer is null; end if;
end $$;

revoke execute on function public.lav_fakturakladder(date, date, text[], date), public.kladde_data(uuid), public.kladde_status(uuid, text, int, text),
  public.gem_economic_kundenummer(text, uuid, bigint), public.printlinje_tekst(uuid) from public, anon;
grant execute on function public.lav_fakturakladder(date, date, text[], date), public.kladde_data(uuid), public.kladde_status(uuid, text, int, text),
  public.gem_economic_kundenummer(text, uuid, bigint), public.printlinje_tekst(uuid) to authenticated;
