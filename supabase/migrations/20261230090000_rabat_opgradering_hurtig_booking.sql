-- 1) Rabatforslag: også opgradering, når aftalerne giver et højere trin end kundens rabat, og også på aftaler fra annoncesystem.dk.
-- 2) opgrader_rabat: den gamle rabat slutter dagen før, den nye begynder.
-- 3) hurtig_booking: lav en aftale med uger direkte fra kundekortet.
-- 4) Fakturering: deles regningen mellem andre end kunden selv, går øre-differencen til den største betaler.

drop function public.foreslaa_rabattrin(uuid);
create function public.foreslaa_rabattrin(p_aftale_id uuid)
returns table (trin_id uuid, navn text, procent numeric, antal int, gyldig_fra date, nuvaerende_procent numeric, nuvaerende text)
language plpgsql stable set search_path = '' as $$
declare a public.aftaler; v_fra date; v_nu numeric; v_nu_navn text; t record;
begin
  select * into a from public.aftaler where id = p_aftale_id;
  if a.id is null or a.egenannonce or a.status in ('aflyst', 'afsluttet') then return; end if;
  -- Aftaler fra annoncesystemet: rabatten kan tidligst gælde fra i dag
  v_fra := case when a.importeret_fra is not null then greatest(a.fra_dato, current_date) else a.fra_dato end;
  v_nu := public.gaeldende_rabat(a.kunde_id, v_fra);
  select coalesce(nullif(r.betegnelse, ''), rt.navn, 'Manuel rabat') into v_nu_navn
    from public.kunde_rabatter r left join public.rabattrin rt on rt.id = r.trin_id
   where r.kunde_id = a.kunde_id and r.gyldig_fra <= v_fra and (r.gyldig_til is null or r.gyldig_til >= v_fra)
   order by (r.procent is not null) desc, r.gyldig_fra desc, r.oprettet desc limit 1;

  -- Det trin, aftalerne giver: Årskunde ved løbende hver uge, ellers efter antal annoncer i trinnets periode
  select x.* into t from (
    select rt.id, rt.navn, public.trin_procent(rt.id, v_fra) as procent,
           (select count(*)::int from public.indrykninger i join public.udgaver u on u.id = i.udgave_id
             where i.aftale_id = a.id and not i.aflyst and u.udgivelsesdato >= a.fra_dato
               and u.udgivelsesdato < (a.fra_dato + interval '12 months')::date) as antal
      from public.rabattrin rt
     where rt.aktiv and rt.antal_indrykninger is null and a.type = 'loebende' and a.til_dato is null and a.moenster = 'hver'
    union all
    select rt.id, rt.navn, public.trin_procent(rt.id, v_fra), c.antal
      from public.rabattrin rt
      cross join lateral (
        select count(*)::int as antal from public.indrykninger i
          join public.aftaler x on x.id = i.aftale_id join public.udgaver u on u.id = i.udgave_id
         where x.kunde_id = a.kunde_id and not i.aflyst and not x.egenannonce and x.status not in ('aflyst', 'tilbud')
           and u.udgivelsesdato >= a.fra_dato and u.udgivelsesdato < (a.fra_dato + make_interval(months => rt.periode_maaneder))::date) c
     where rt.aktiv and rt.antal_indrykninger is not null and c.antal >= rt.antal_indrykninger
  ) x order by x.procent desc nulls last limit 1;

  if t.id is null or coalesce(t.procent, 0) <= coalesce(v_nu, 0) then return; end if;
  trin_id := t.id; navn := t.navn; procent := t.procent; antal := t.antal; gyldig_fra := v_fra;
  nuvaerende_procent := case when v_nu_navn is null then null else v_nu end; nuvaerende := v_nu_navn;
  return next;
end $$;

-- Opgradér (eller giv) en rabat: rabatter, der gælder på datoen, slutter dagen før (eller fjernes, hvis de først begynder da)
create function public.opgrader_rabat(p_kunde_id uuid, p_trin_id uuid, p_fra date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.kan_se_salg() then raise exception 'Kun salg kan give rabat'; end if;
  delete from public.kunde_rabatter where kunde_id = p_kunde_id and gyldig_fra >= p_fra;
  update public.kunde_rabatter set gyldig_til = p_fra - 1
   where kunde_id = p_kunde_id and gyldig_fra < p_fra and (gyldig_til is null or gyldig_til >= p_fra);
  insert into public.kunde_rabatter (kunde_id, trin_id, gyldig_fra, betegnelse)
    select p_kunde_id, id, p_fra, navn from public.rabattrin where id = p_trin_id;
end $$;

-- Hurtig booking fra kundekortet. p_hvor_tit: 'engang', 'hver', 'hver2', 'hver4'. p_antal: antal annoncer (null = løbende).
create function public.hurtig_booking(p_kunde_id uuid, p_titel text, p_spalter int, p_hoejde numeric, p_placering_id uuid,
                                      p_fra date, p_hvor_tit text, p_antal int default null)
returns table (aftale_id uuid, ordrenummer bigint, uger int)
language plpgsql security definer set search_path = '' as $$
declare v_pub uuid := (select id from public.publikationer where kode = 'dragoer-nyt'); v_til date; v_id uuid; k public.kunder;
begin
  if not public.kan_se_salg() then raise exception 'Kun salg kan booke annoncer'; end if;
  if p_hvor_tit not in ('engang', 'hver', 'hver2', 'hver4') then raise exception 'Ukendt hyppighed'; end if;
  select * into k from public.kunder where id = p_kunde_id;
  if k.id is null then raise exception 'Kunden findes ikke'; end if;
  if p_hvor_tit = 'engang' then v_til := p_fra;
  elsif p_antal is not null then
    select max(d) into v_til from (
      select u.udgivelsesdato as d from public.udgaver u
       where u.publikation_id = v_pub and u.udgivelsesdato >= p_fra and not u.aflyst
         and public.passer_moenster(p_hvor_tit, p_fra, u.udgivelsesdato)
       order by u.udgivelsesdato limit p_antal) x;
  end if;
  insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, moenster, spalter, hoejde_mm, placering_id, saelger_id)
  values (p_kunde_id, v_pub, coalesce(nullif(trim(p_titel), ''), 'Annonce'),
          case when p_hvor_tit = 'engang' then 'engang' when v_til is null then 'loebende' else 'kampagne' end,
          p_fra, v_til, case when p_hvor_tit = 'engang' then 'hver' else p_hvor_tit end, p_spalter, p_hoejde, p_placering_id, k.saelger_id)
  returning id, public.aftaler.ordrenummer into v_id, ordrenummer;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id)
    select v_id, u.id, p_spalter, p_hoejde, p_placering_id from public.udgaver u
     where u.publikation_id = v_pub and u.udgivelsesdato >= p_fra and (v_til is null or u.udgivelsesdato <= v_til)
       and not u.aflyst and public.passer_moenster(case when p_hvor_tit = 'engang' then 'hver' else p_hvor_tit end, p_fra, u.udgivelsesdato)
     order by u.udgivelsesdato;
  aftale_id := v_id; uger := (select count(*) from public.indrykninger where public.indrykninger.aftale_id = v_id);
  return next;
end $$;

revoke execute on function public.foreslaa_rabattrin(uuid), public.opgrader_rabat(uuid, uuid, date),
  public.hurtig_booking(uuid, text, int, numeric, uuid, date, text, int) from public, anon;
grant execute on function public.foreslaa_rabattrin(uuid), public.opgrader_rabat(uuid, uuid, date),
  public.hurtig_booking(uuid, text, int, numeric, uuid, date, text, int) to authenticated;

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
              when f.betaler_kunde_id <> rest.kunde then round(c.beloeb * f.procent / 100, 2)
              -- resten (øre-difference) går til den bestillende kunde, eller til den største betaler,
              -- hvis kunden selv ikke betaler noget (fx to kirker, der deler en fælles kundes regning)
              else c.beloeb - coalesce((select sum(round(c.beloeb * g.procent / 100, 2)) from public.aftale_fordeling(c.aftale_id) g
                                         where g.betaler_kunde_id <> rest.kunde), 0) end,
         f.procent
    from _kand c
    cross join lateral public.aftale_fordeling(c.aftale_id) f
    cross join lateral (select coalesce(
        (select g.betaler_kunde_id from public.aftale_fordeling(c.aftale_id) g where g.betaler_kunde_id = c.bestiller),
        (select g.betaler_kunde_id from public.aftale_fordeling(c.aftale_id) g order by g.procent desc, g.betaler_kunde_id limit 1)) as kunde) rest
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
-- 5) Deling af regningen mellem flere kunder (mindst to). Kunden selv må gerne være med, men behøver ikke
--    (fx en fælles kunde for to kirker, hvor kirkerne betaler 50 % hver).
create or replace function public.gem_fordeling(p_kunde_id uuid, p_aftale_id uuid, p_linjer jsonb)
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
  if v_antal = 1 then raise exception 'Regningen skal deles mellem mindst to kunder'; end if;
  if v_antal > 0 then
    if v_sum <> 100 then raise exception 'Procenterne skal give 100 %% (nu %)', v_sum; end if;
    if exists (select 1 from jsonb_array_elements(p_linjer) l where (l->>'procent')::numeric <= 0) then
      raise exception 'Alle betalere skal have en andel over 0 %%';
    end if;
    if (select count(distinct l->>'betaler_kunde_id') from jsonb_array_elements(p_linjer) l) <> v_antal then
      raise exception 'Samme kunde står to gange';
    end if;
    if exists (select 1 from jsonb_array_elements(p_linjer) l
               left join public.kunder k on k.id = (l->>'betaler_kunde_id')::uuid
               where k.id is null or k.kundenummer is null or k.status = 'lukket') then
      raise exception 'Alle betalere skal være kunder med kundenummer';
    end if;
    if p_kunde_id is not null and (select anden_betaler_id from public.kunder where id = p_kunde_id) is not null then
      raise exception 'Kunden har en anden betaler. Vælg enten anden betaler eller del regningen';
    end if;
  end if;

  delete from public.betalingsfordeling
   where (p_kunde_id is not null and kunde_id = p_kunde_id) or (p_aftale_id is not null and aftale_id = p_aftale_id);
  -- Kunden selv står først, derefter i den viste rækkefølge
  insert into public.betalingsfordeling (kunde_id, aftale_id, betaler_kunde_id, procent, raekkefoelge)
  select p_kunde_id, p_aftale_id, (l->>'betaler_kunde_id')::uuid, (l->>'procent')::numeric,
         case when (l->>'betaler_kunde_id')::uuid = v_ejer then 0 else n::int end
  from jsonb_array_elements(coalesce(p_linjer, '[]'::jsonb)) with ordinality as t(l, n);
end $$;
