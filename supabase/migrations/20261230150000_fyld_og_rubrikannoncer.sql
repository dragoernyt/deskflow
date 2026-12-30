-- Fyldannoncer og rubrikannoncer.
-- 1) Fyldannoncer: egenannoncer under kunden Dragør Nyt med mærket "Fyld" (fx kategorioverskrifter og fyld på Håndværkersiden).
--    De bookes som faste aftaler og kan rettes eller aflyses uge for uge. Avisen viser fyldannoncerne i den valgte avis.
-- 2) Rubrikannoncer: kunden "Rubrikannoncer" er rubrikken. Pr. avis tilføjes købere (rigtige kunder) med antal linjer.
--    Hver køber får en aftale uden plads i avisen med pakkepris = linjer × pris pr. linje (faktureres samlet ved avisen).
--    Grafikeren sætter rubrikkens størrelse for ugen. Så kommer rubrikken i Avisen som én annonce (egenannonce under Rubrikannoncer).

alter table public.aftaler add column fyldannonce boolean not null default false;
alter table public.aftaler add constraint fyldannonce_er_egen check (not fyldannonce or egenannonce);
alter table public.aftaler add column rubrik_linjer int check (rubrik_linjer is null or rubrik_linjer > 0);
alter table public.aftaler add column rubrik_linjepris numeric(10,2) check (rubrik_linjepris is null or rubrik_linjepris >= 0);
alter table public.aftaler add column rubrik_blok boolean not null default false;
alter table public.aftaler add constraint rubrik_blok_er_egen check (not rubrik_blok or egenannonce);
create unique index aftaler_rubrik_blok_pr_dato on public.aftaler (publikation_id, fra_dato) where rubrik_blok;

-- Prisen pr. linje (Indstillinger → Priser). Kunden Rubrikannoncer oprettes første gang, den bruges.
insert into public.indstillinger (noegle, vaerdi) values ('rubrik', '{"pris_pr_linje": 0}'::jsonb) on conflict (noegle) do nothing;

create function public.rubrik_kunde() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select k.id into v from public.indstillinger i join public.kunder k on k.id = (i.vaerdi ->> 'kunde_id')::uuid where i.noegle = 'rubrik';
  if v is null then
    select id into v from public.kunder where lower(navn) = 'rubrikannoncer' order by kundenummer limit 1;
    if v is null then insert into public.kunder (navn, kategori) values ('Rubrikannoncer', 'erhverv') returning id into v; end if;
    insert into public.indstillinger (noegle, vaerdi) values ('rubrik', jsonb_build_object('kunde_id', v, 'pris_pr_linje', 0))
      on conflict (noegle) do update set vaerdi = public.indstillinger.vaerdi || jsonb_build_object('kunde_id', v);
  end if;
  return v;
end $$;

create function public.dragoer_nyt_kunde() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from public.kunder where navn = 'Dragør Nyt' and kategori = 'erhverv' order by kundenummer limit 1;
  if v is null then insert into public.kunder (navn, kategori) values ('Dragør Nyt', 'erhverv') returning id into v; end if;
  return v;
end $$;

-- ── Fyldannoncer
create function public.ny_fyldannonce(p_titel text, p_spalter int, p_hoejde numeric, p_placering_id uuid,
                                      p_fra date, p_hvor_tit text, p_antal int default null)
returns table (aftale_id uuid, ordrenummer bigint, uger int)
language plpgsql security definer set search_path = '' as $$
declare b record;
begin
  if not public.kan_se_salg() then raise exception 'Kun salg kan oprette fyldannoncer'; end if;
  select * into b from public.hurtig_booking(public.dragoer_nyt_kunde(), p_titel, p_spalter, p_hoejde, p_placering_id, p_fra, p_hvor_tit, p_antal);
  update public.aftaler set egenannonce = true, fyldannonce = true where id = b.aftale_id;
  update public.indrykninger set annoncetype = 'gentager', status = 'kunde_godkendt' where indrykninger.aftale_id = b.aftale_id;
  aftale_id := b.aftale_id; ordrenummer := b.ordrenummer; uger := b.uger;
  return next;
end $$;

-- Sideplanen får fyldannonce med (Avisen mærker dem "Fyld" og viser listen over fyldannoncer i avisen)
drop function public.sideplan(date, date);
create function public.sideplan(p_fra date, p_til date)
returns table (
  id uuid, udgave_id uuid, loebenummer int, spalter int, hoejde_mm numeric, placering_id uuid, side_id uuid, sidenummer int,
  aftale_id uuid, ordrenummer bigint, titel text, aftalestatus text, redaktionelt boolean, fyld boolean, kunde_navn text, saelger_navn text,
  fyldannonce boolean, rubrik_blok boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.kan_se_avisen() then raise exception 'Ingen adgang'; end if;
  return query
    select i.id, i.udgave_id, i.loebenummer::int, i.spalter::int, i.hoejde_mm::numeric, i.placering_id, i.side_id, i.sidenummer::int,
           a.id, a.ordrenummer::bigint, a.titel, a.status, a.redaktionelt, a.fyld, k.navn,
           coalesce(nullif(p.fulde_navn, ''), p.email)::text, a.fyldannonce, a.rubrik_blok
      from public.indrykninger i
      join public.udgaver u on u.id = i.udgave_id
      join public.publikationer pub on pub.id = u.publikation_id and pub.har_print
      join public.aftaler a on a.id = i.aftale_id
      left join public.kunder k on k.id = a.kunde_id
      left join public.profiler p on p.id = coalesce(k.ansvarlig_id, k.saelger_id)
     where u.udgivelsesdato between p_fra and p_til and not u.aflyst
       and not i.aflyst and i.tillaeg_id is null and a.status <> 'aflyst';
end $$;

-- ── Rubrikannoncer
-- Status for én avis: rubrikkens størrelse, køberne og prisen pr. linje (priser kun for salg)
create function public.rubrik_status(p_udgave_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u public.udgaver; v_salg boolean := public.kan_se_salg(); v jsonb;
begin
  if not public.kan_se_kunder() then raise exception 'Ingen adgang'; end if;
  select * into u from public.udgaver where id = p_udgave_id;
  select jsonb_build_object(
    'kunde_id', public.rubrik_kunde(),
    'pris_pr_linje', case when v_salg then (select (vaerdi ->> 'pris_pr_linje')::numeric from public.indstillinger where noegle = 'rubrik') end,
    'blok', (select jsonb_build_object('aftale_id', a.id, 'spalter', i.spalter, 'hoejde_mm', i.hoejde_mm, 'sidenummer', i.sidenummer)
               from public.aftaler a join public.indrykninger i on i.aftale_id = a.id and i.udgave_id = u.id
              where a.rubrik_blok and a.publikation_id = u.publikation_id and a.fra_dato = u.udgivelsesdato limit 1),
    'annoncer', coalesce((select jsonb_agg(jsonb_build_object(
        'aftale_id', a.id, 'kunde_id', k.id, 'kunde', k.navn, 'kundenummer', k.kundenummer, 'linjer', a.rubrik_linjer,
        'tekst', a.note, 'linjepris', case when v_salg then a.rubrik_linjepris end,
        'pris', case when v_salg then o.pakkepris end,
        'faktureret', exists (select 1 from public.faktura_linjer f where f.aftale_id = a.id)) order by a.oprettet)
       from public.aftaler a join public.kunder k on k.id = a.kunde_id left join public.aftale_oekonomi o on o.aftale_id = a.id
      where a.rubrik_linjer is not null and a.publikation_id = u.publikation_id and a.fra_dato = u.udgivelsesdato
        and a.status <> 'aflyst'), '[]'::jsonb)) into v;
  return v;
end $$;

create function public.rubrik_tilfoej(p_udgave_id uuid, p_kunde_id uuid, p_linjer int, p_tekst text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.udgaver; k public.kunder; v_pris numeric; v_id uuid;
begin
  if not public.kan_se_salg() then raise exception 'Kun salg kan tilføje rubrikannoncer'; end if;
  if coalesce(p_linjer, 0) < 1 then raise exception 'Antal linjer skal være mindst 1'; end if;
  select * into u from public.udgaver where id = p_udgave_id;
  if u.id is null then raise exception 'Avisen findes ikke'; end if;
  select * into k from public.kunder where id = p_kunde_id;
  if k.id is null then raise exception 'Kunden findes ikke'; end if;
  select coalesce((vaerdi ->> 'pris_pr_linje')::numeric, 0) into v_pris from public.indstillinger where noegle = 'rubrik';
  insert into public.aftaler (kunde_id, publikation_id, titel, type, status, print, fra_dato, til_dato, moenster, spalter, hoejde_mm,
                              placering_id, note, saelger_id, rubrik_linjer, rubrik_linjepris)
  values (k.id, u.publikation_id, 'Rubrikannonce uge ' || extract(week from u.udgivelsesdato)::int || ' · ' || p_linjer || case when p_linjer = 1 then ' linje' else ' linjer' end,
          'engang', 'aktiv', false, u.udgivelsesdato, u.udgivelsesdato, 'hver', 1, 1,
          (select id from public.placeringer where publikation_id = u.publikation_id and navn = 'Fri placering' limit 1),
          coalesce(p_tekst, ''), k.saelger_id, p_linjer, coalesce(v_pris, 0))
  returning id into v_id;
  insert into public.aftale_oekonomi (aftale_id, pakkepris, fakturaplan) values (v_id, p_linjer * coalesce(v_pris, 0), 'samlet_start');
  return v_id;
end $$;

create function public.rubrik_ret(p_aftale_id uuid, p_linjer int, p_tekst text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.aftaler;
begin
  if not public.kan_se_salg() then raise exception 'Kun salg kan rette rubrikannoncer'; end if;
  select * into a from public.aftaler where id = p_aftale_id and rubrik_linjer is not null;
  if a.id is null then raise exception 'Rubrikannoncen findes ikke'; end if;
  if exists (select 1 from public.faktura_linjer where aftale_id = a.id) then raise exception 'Rubrikannoncen er faktureret og kan ikke rettes'; end if;
  if coalesce(p_linjer, 0) < 1 then raise exception 'Antal linjer skal være mindst 1'; end if;
  update public.aftaler set rubrik_linjer = p_linjer, note = coalesce(p_tekst, ''),
         titel = regexp_replace(titel, ' · \d+ linjer?$', '') || ' · ' || p_linjer || case when p_linjer = 1 then ' linje' else ' linjer' end
   where id = a.id;
  update public.aftale_oekonomi set pakkepris = p_linjer * coalesce(a.rubrik_linjepris, 0) where aftale_id = a.id;
end $$;

create function public.rubrik_fjern(p_aftale_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.kan_se_salg() then raise exception 'Kun salg kan fjerne rubrikannoncer'; end if;
  if exists (select 1 from public.faktura_linjer where aftale_id = p_aftale_id) then raise exception 'Rubrikannoncen er faktureret og kan ikke fjernes'; end if;
  delete from public.aftaler where id = p_aftale_id and rubrik_linjer is not null;
end $$;

-- Grafikeren sætter rubrikkens størrelse for ugen (0 = fjern rubrikken fra avisen)
create function public.rubrik_stoerrelse(p_udgave_id uuid, p_spalter int, p_hoejde_mm numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.udgaver; v_aftale uuid; v_pl uuid; v_max int; v_side int;
begin
  if not public.kan_se_kunder() then raise exception 'Ingen adgang'; end if;
  select * into u from public.udgaver where id = p_udgave_id;
  if u.id is null then raise exception 'Avisen findes ikke'; end if;
  select id into v_aftale from public.aftaler where rubrik_blok and publikation_id = u.publikation_id and fra_dato = u.udgivelsesdato;
  if coalesce(p_spalter, 0) <= 0 or coalesce(p_hoejde_mm, 0) <= 0 then
    if v_aftale is not null then
      delete from public.indrykninger where aftale_id = v_aftale;
      delete from public.aftaler where id = v_aftale;
    end if;
    return null;
  end if;
  select spalter into v_max from public.publikationer where id = u.publikation_id;
  if p_spalter > coalesce(v_max, 8) then raise exception 'Rubrikken kan højst være % spalter bred', coalesce(v_max, 8); end if;
  if v_aftale is null then
    select id into v_pl from public.placeringer where publikation_id = u.publikation_id and navn = 'Fri placering' limit 1;
    insert into public.aftaler (kunde_id, publikation_id, titel, type, status, egenannonce, rubrik_blok, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
      values (public.rubrik_kunde(), u.publikation_id, 'Rubrikannoncer', 'engang', 'aktiv', true, true, u.udgivelsesdato, u.udgivelsesdato, p_spalter, p_hoejde_mm, v_pl)
      returning id into v_aftale;
    insert into public.indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, annoncetype, status)
      values (v_aftale, u.id, 1, p_spalter, p_hoejde_mm, v_pl, 'gentager', 'kunde_godkendt');
  else
    -- Layouteren må ikke rette størrelsen på en annonce, så ugen lægges ind på ny (siden bevares)
    select sidenummer, placering_id into v_side, v_pl from public.indrykninger where aftale_id = v_aftale and udgave_id = u.id;
    delete from public.indrykninger where aftale_id = v_aftale;
    update public.aftaler set spalter = p_spalter, hoejde_mm = p_hoejde_mm where id = v_aftale;
    insert into public.indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, sidenummer, annoncetype, status)
      values (v_aftale, u.id, 1, p_spalter, p_hoejde_mm, coalesce(v_pl, (select placering_id from public.aftaler where id = v_aftale)), v_side, 'gentager', 'kunde_godkendt');
  end if;
  return v_aftale;
end $$;

-- I en database med kunder (den rigtige) oprettes kunden Rubrikannoncer med det samme
do $$ begin if exists (select 1 from public.kunder) then perform public.rubrik_kunde(); end if; end $$;

revoke execute on function public.rubrik_kunde(), public.dragoer_nyt_kunde(),
  public.ny_fyldannonce(text, int, numeric, uuid, date, text, int), public.sideplan(date, date),
  public.rubrik_status(uuid), public.rubrik_tilfoej(uuid, uuid, int, text), public.rubrik_ret(uuid, int, text),
  public.rubrik_fjern(uuid), public.rubrik_stoerrelse(uuid, int, numeric) from public, anon;
grant execute on function public.rubrik_kunde(), public.dragoer_nyt_kunde(),
  public.ny_fyldannonce(text, int, numeric, uuid, date, text, int), public.sideplan(date, date),
  public.rubrik_status(uuid), public.rubrik_tilfoej(uuid, uuid, int, text), public.rubrik_ret(uuid, int, text),
  public.rubrik_fjern(uuid), public.rubrik_stoerrelse(uuid, int, numeric) to authenticated;
