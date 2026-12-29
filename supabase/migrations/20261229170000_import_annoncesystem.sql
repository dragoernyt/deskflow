-- Import fra annoncesystem.dk (kunder og 2026-annoncer) og sælgere fra det gamle system.
--  * profiler.gammel_saelger: sælgere fra annoncesystemet uden login (Peter Fugl Jensen, Jens Munch, Henrik Stark).
--    Deres kunder skal skifte sælger, når der kommer ny aktivitet (flag på forsiden og advarsel på kundekortet).
--  * aftaler.importeret_fra: ordrenummeret i annoncesystemet (importen springer allerede importerede ordrer over).
--  * indrykninger.importeret_beloeb: prisen i annoncesystemet. Ugen er faktureret dér, så den faktureres aldrig
--    fra Deskflow, og den tæller som faktureret i omsætningen.
alter table public.profiler add column gammel_saelger boolean not null default false;
alter table public.aftaler add column importeret_fra text unique;
alter table public.indrykninger add column importeret_beloeb numeric(12,2);

-- Kunder med en gammel sælger, som har fået ny aktivitet (en aftale oprettet i Deskflow efter importen)
create function public.gamle_saelger_aktivitet() returns table (kunde_id uuid, kunde text, saelger text, aftale text, oprettet timestamptz)
language sql stable security definer set search_path = '' as $$
  select k.id, k.navn, coalesce(p.fulde_navn, p.initialer), a.titel, a.oprettet
  from public.kunder k
  join public.profiler p on p.id = coalesce(k.ansvarlig_id, k.saelger_id) and p.gammel_saelger
  join lateral (select a.titel, a.oprettet from public.aftaler a
                 where a.kunde_id = k.id and a.importeret_fra is null and a.oprettet > p.oprettet
                 order by a.oprettet desc limit 1) a on true
  where public.kan_se_salg()
  order by a.oprettet desc
$$;
revoke execute on function public.gamle_saelger_aktivitet() from public, anon;
grant execute on function public.gamle_saelger_aktivitet() to authenticated;

create or replace function public.lav_fakturakladder(p_fra date, p_til date, p_intervaller text[] default '{uge,maaned,kvartal}', p_fakturadato date default null)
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
     and o.pakkepris is null
     and i.importeret_beloeb is null;   -- importeret fra annoncesystemet: allerede faktureret dér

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

create or replace function public.omsaetning_linjer(p_fra date, p_til date, p_kunde_id uuid default null)
returns table (dato date, kilde text, kunde_id uuid, kunde text, saelger_id uuid, saelger text, medie text, produkt text, beloeb numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_alle boolean := public.ser_al_omsaetning();
begin
  if not (v_alle or public.har_rolle('saelger')) then raise exception 'Ingen adgang'; end if;
  return query
  with
  fakt as (   -- faktureret
    select f.fakturadato as dato, 'faktureret'::text as kilde,
           coalesce(f.modtager_kunde_id, a.kunde_id) as kunde_id,
           coalesce(a.saelger_id, mk.saelger_id) as saelger_id,
           case l.produkttype when 'annonce' then coalesce(pub.navn, 'Print') when 'gebyr' then 'Gebyr' else coalesce(m.navn, l.produkttype) end as medie,
           case l.produkttype when 'annonce' then 'print' else l.produkttype end as produkt,
           l.beloeb
      from public.faktura_linjer l
      join public.faktura_kladder f on f.id = l.kladde_id
      left join public.aftaler a on a.id = l.aftale_id
      left join public.publikationer pub on pub.id = a.publikation_id
      left join public.aftale_produkter p on p.id = l.produkt_id
      left join public.medier m on m.id = p.medie_id
      left join public.kunder mk on mk.id = f.modtager_kunde_id
     where f.fakturadato between p_fra and p_til
  ),
  print as (  -- booket print uden pakkepris, ikke faktureret
    select u.udgivelsesdato as dato, case when a.egenannonce then 'egen' else 'booket' end as kilde, a.kunde_id, a.saelger_id,
           pub.navn as medie, 'print'::text as produkt,
           case when a.egenannonce then bp.brutto else bp.netto end as beloeb
      from public.indrykninger i
      join public.udgaver u on u.id = i.udgave_id and not u.aflyst
      join public.publikationer pub on pub.id = u.publikation_id
      join public.aftaler a on a.id = i.aftale_id
      left join public.aftale_oekonomi o on o.aftale_id = a.id
      cross join lateral public.beregn_pris(i.placering_id, i.spalter, i.hoejde_mm, u.udgivelsesdato, u.id, a.kunde_id) bp
     where u.udgivelsesdato between p_fra and p_til and not i.aflyst and a.print
       and a.status in ('accepteret', 'aktiv', 'afsluttet') and (o.pakkepris is null or a.egenannonce)
       and (a.egenannonce or not exists (select 1 from public.faktura_linjer x where x.kilde_noegle = 'ind:' || i.id))
       and i.importeret_beloeb is null   -- importerede uger: se imp nedenfor
  ),
  imp as (    -- importeret fra annoncesystemet: faktureret dér, med annoncesystemets pris
    select u.udgivelsesdato as dato, 'faktureret'::text as kilde, a.kunde_id, a.saelger_id, pub.navn as medie, 'print'::text as produkt, i.importeret_beloeb as beloeb
      from public.indrykninger i
      join public.udgaver u on u.id = i.udgave_id and not u.aflyst
      join public.publikationer pub on pub.id = u.publikation_id
      join public.aftaler a on a.id = i.aftale_id
     where u.udgivelsesdato between p_fra and p_til and not i.aflyst and not a.egenannonce and i.importeret_beloeb is not null
  ),
  pakke as (  -- booket pakkepris efter fakturaplanen, ikke faktureret
    select a.fra_dato as dato, 'booket'::text, a.kunde_id, a.saelger_id, pub.navn, 'print'::text, o.pakkepris
      from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id join public.publikationer pub on pub.id = a.publikation_id
     where o.fakturaplan = 'samlet_start' and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
       and a.fra_dato between p_fra and p_til
       and not exists (select 1 from public.faktura_linjer x where x.kilde_noegle = 'pakke:' || a.id || ':samlet')
    union all
    select x.dato, 'booket', a.kunde_id, a.saelger_id, pub.navn, 'print', round(o.pakkepris / x.n, 2)
      from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id join public.publikationer pub on pub.id = a.publikation_id
      join lateral (select ii.id, count(*) over () n, uu.udgivelsesdato dato from public.indrykninger ii join public.udgaver uu on uu.id = ii.udgave_id
                     where ii.aftale_id = a.id and not ii.aflyst and not uu.aflyst) x on true
     where o.fakturaplan in ('delt', 'efter_tryk') and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
       and x.dato between p_fra and p_til
       and not exists (select 1 from public.faktura_linjer y where y.kilde_noegle = 'pakke:' || x.id)
    union all
    select m.md, 'booket', a.kunde_id, a.saelger_id, pub.navn, 'print', round(o.pakkepris / m.n, 2)
      from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id join public.publikationer pub on pub.id = a.publikation_id
      join lateral (select g::date md, count(*) over () n
                      from generate_series(date_trunc('month', a.fra_dato),
                           date_trunc('month', coalesce(a.til_dato, (select max(uu.udgivelsesdato) from public.indrykninger ii join public.udgaver uu on uu.id = ii.udgave_id where ii.aftale_id = a.id), a.fra_dato)),
                           interval '1 month') g) m on true
     where o.fakturaplan = 'maanedlig' and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
       and m.md between p_fra and p_til
       and not exists (select 1 from public.faktura_linjer y where y.kilde_noegle = 'pakke:' || a.id || ':' || to_char(m.md, 'YYYY-MM'))
  ),
  online as ( -- booket online og SoMe (ved start), ikke faktureret
    select p.fra, case when a.egenannonce then 'egen' else 'booket' end, a.kunde_id, a.saelger_id, m.navn, m.type,
           case when a.egenannonce then coalesce(p.listevaerdi, p.pris) else public.produkt_pris(p) end
      from public.aftale_produkter p
      join public.medier m on m.id = p.medie_id
      join public.aftaler a on a.id = p.aftale_id
     where p.fra between p_fra and p_til and not p.aflyst and p.prismodel <> 'inkluderet'
       and a.status in ('accepteret', 'aktiv', 'afsluttet')
       and (a.egenannonce or not exists (select 1 from public.faktura_linjer x where x.kilde_noegle = 'prod:' || p.id))
  ),
  alle as (select * from fakt union all select * from imp union all select * from print union all select * from pakke union all select * from online)
  select x.dato, x.kilde, x.kunde_id, k.navn, x.saelger_id, coalesce(nullif(pr.fulde_navn, ''), pr.email, 'Ingen sælger'), x.medie, x.produkt, x.beloeb
    from alle x
    left join public.kunder k on k.id = x.kunde_id
    left join public.profiler pr on pr.id = x.saelger_id
   where x.beloeb <> 0
     and (p_kunde_id is null or x.kunde_id = p_kunde_id)
     and (v_alle or x.saelger_id = auth.uid());
end $$;


-- Aftalens ugetabel viser annoncesystemets pris for importerede uger
create or replace function public.aftale_priser(p_aftale_id uuid)
returns table (indrykning_id uuid, brutto numeric, samlet_rabat numeric, netto numeric, pris_info text)
language plpgsql stable set search_path = '' as $$
declare
  a public.aftaler; v_pakke numeric; v_antal int; r record; b record;
begin
  select * into a from public.aftaler where id = p_aftale_id;
  if a.id is null then return; end if;
  select o.pakkepris into v_pakke from public.aftale_oekonomi o where o.aftale_id = a.id;
  select count(*) into v_antal from public.indrykninger where aftale_id = a.id and not aflyst;
  for r in select i.*, u.udgivelsesdato from public.indrykninger i join public.udgaver u on u.id = i.udgave_id
           where i.aftale_id = a.id order by u.udgivelsesdato loop
    indrykning_id := r.id;
    if r.aflyst then
      brutto := 0; samlet_rabat := 0; netto := 0; pris_info := 'Aflyst';
    elsif r.importeret_beloeb is not null and not a.egenannonce then
      brutto := r.importeret_beloeb; samlet_rabat := 0; netto := r.importeret_beloeb; pris_info := 'Pris fra annoncesystemet (faktureret dér)';
    elsif a.egenannonce then
      brutto := 0; samlet_rabat := 0; netto := 0; pris_info := 'Egenannonce';
    elsif v_pakke is not null then
      brutto := round(v_pakke / greatest(v_antal, 1), 2); samlet_rabat := 0; netto := brutto; pris_info := 'Pakkepris';
    else
      begin
        select * into b from public.beregn_pris(r.placering_id, r.spalter, r.hoejde_mm, r.udgivelsesdato, r.udgave_id, a.kunde_id, null);
        brutto := b.brutto; samlet_rabat := b.samlet_rabat; netto := b.netto; pris_info := b.pris_kilde;
      exception when others then
        brutto := null; samlet_rabat := null; netto := null; pris_info := sqlerrm;
      end;
    end if;
    return next;
  end loop;
end $$;

-- Sovende kunder: omsætning sidste år tæller importerede uger med annoncesystemets pris
create or replace function public.sovende_kunder()
returns table (id uuid, navn text, kundenummer bigint, saelger_id uuid, sovende_siden date, sidste date, sovende_set boolean,
               sidste_aftale_id uuid, sidste_annonce text, omsaetning_sidste_aar numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.kan_se_kunder() then raise exception 'Ingen adgang'; end if;
  return query
    select k.id, k.navn, k.kundenummer, k.saelger_id, k.sovende_siden, x.sidste, k.sovende_set,
           la.id, la.tekst,
           case when public.kan_se_salg() then (
             select coalesce(sum(l.beloeb), 0) from public.faktura_linjer l join public.faktura_kladder f on f.id = l.kladde_id
              where f.modtager_kunde_id = k.id and extract(year from f.fakturadato) = extract(year from current_date) - 1
           ) + (
             select coalesce(sum(bp.netto), 0) from public.indrykninger i join public.udgaver u on u.id = i.udgave_id join public.aftaler a on a.id = i.aftale_id
               cross join lateral public.beregn_pris(i.placering_id, i.spalter, i.hoejde_mm, u.udgivelsesdato, u.id, a.kunde_id) bp
              where a.kunde_id = k.id and not i.aflyst and not a.egenannonce and extract(year from u.udgivelsesdato) = extract(year from current_date) - 1
                and not exists (select 1 from public.faktura_linjer z where z.kilde_noegle = 'ind:' || i.id)
                and i.importeret_beloeb is null
           ) + (
             select coalesce(sum(i.importeret_beloeb), 0) from public.indrykninger i join public.udgaver u on u.id = i.udgave_id join public.aftaler a on a.id = i.aftale_id
              where a.kunde_id = k.id and not i.aflyst and not a.egenannonce and extract(year from u.udgivelsesdato) = extract(year from current_date) - 1
           ) end
      from public.kunder k
      cross join lateral public.kunde_aktivitet(k.id) x
      left join lateral (
        select a.id, a.spalter || ' × ' || public.tal_dk(a.hoejde_mm) || ' mm · ' || coalesce(p.navn, '') || coalesce(' · ' || nullif(a.titel, ''), '') tekst
          from public.aftaler a left join public.placeringer p on p.id = a.placering_id
         where a.kunde_id = k.id and a.status <> 'aflyst' order by a.fra_dato desc limit 1) la on true
     where k.sovende_siden is not null
     order by k.sovende_siden desc, k.navn;
end $$;
