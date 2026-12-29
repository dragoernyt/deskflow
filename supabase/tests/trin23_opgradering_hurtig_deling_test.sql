-- Trin 23: opgradering af rabat, hurtig booking og deling mellem andre end kunden selv
\set ON_ERROR_STOP 1
reset role;
begin;
create temp table t23 (navn text primary key, id uuid);
grant all on t23 to authenticated;
insert into public.kunder (navn) values ('T23 Kirkerne'), ('T23 Dragør Kirke'), ('T23 Store Magleby Kirke'), ('T23 Butik');
insert into t23 select replace(navn, 'T23 ', ''), id from public.kunder where navn like 'T23 %';

select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'saelger' and bruger_id not in (select bruger_id from public.bruger_roller where rolle = 'administrator') limit 1), true);
set local role authenticated;
do $$
declare r record; b record; plc uuid := (select id from public.placeringer where navn = 'Fri placering');
  butik uuid := (select id from t23 where navn = 'Butik');
begin
  -- Hurtig booking: 6 annoncer hver anden uge fra 2027-01-06
  select * into b from public.hurtig_booking(butik, 'Forårsannoncer', 2, 100, plc, '2027-01-06', 'hver2', 6);
  if b.uger <> 6 then raise exception 'hurtig booking gav % uger', b.uger; end if;
  if (select type || '|' || til_dato from public.aftaler where id = b.aftale_id) <> 'kampagne|2027-03-17' then
    raise exception 'type/slut: %', (select type || '|' || til_dato from public.aftaler where id = b.aftale_id); end if;
  -- 6 annoncer på et halvt år → 6 indrykninger
  select * into r from public.foreslaa_rabattrin(b.aftale_id);
  if r.navn <> '6 indrykninger' or r.nuvaerende_procent is not null then raise exception 'forslag 6: %', r; end if;
  perform public.opgrader_rabat(butik, r.trin_id, r.gyldig_fra);
  if public.gaeldende_rabat(butik, '2027-02-01') <> public.trin_procent(r.trin_id, '2027-02-01') then raise exception 'rabat ikke givet'; end if;
  -- Senere en løbende årsaftale hver uge fra 2027-04-07 → opgradering til Årskunde
  select * into b from public.hurtig_booking(butik, 'Årsaftale', 2, 100, plc, '2027-04-07', 'hver', null);
  if (select type from public.aftaler where id = b.aftale_id) <> 'loebende' or b.uger < 20 then raise exception 'løbende: % uger', b.uger; end if;
  select * into r from public.foreslaa_rabattrin(b.aftale_id);
  if r.navn <> 'Årskunde' or r.nuvaerende <> '6 indrykninger' then raise exception 'opgradering: %', r; end if;
  perform public.opgrader_rabat(butik, r.trin_id, r.gyldig_fra);
  if (select count(*) from public.kunde_rabatter where kunde_id = butik and gyldig_til = '2027-04-06') <> 1 then raise exception 'den gamle rabat er ikke afsluttet'; end if;
  if public.gaeldende_rabat(butik, '2027-05-01') <> 40 then raise exception 'årskunde gælder ikke'; end if;
  if public.gaeldende_rabat(butik, '2027-02-01') = 40 then raise exception 'den gamle periode blev ændret'; end if;
  if exists (select 1 from public.foreslaa_rabattrin(b.aftale_id)) then raise exception 'forslag igen efter opgradering'; end if;

  -- Deling: Kirkerne betaler ikke selv; to kirker deler 100 %
  perform public.gem_fordeling((select id from t23 where navn = 'Kirkerne'), null, jsonb_build_array(
    jsonb_build_object('betaler_kunde_id', (select id from t23 where navn = 'Dragør Kirke'), 'procent', 50),
    jsonb_build_object('betaler_kunde_id', (select id from t23 where navn = 'Store Magleby Kirke'), 'procent', 50)));
  -- Tre betalere på en aftale
  perform public.gem_fordeling(null, (select id from public.aftaler where titel = 'Forårsannoncer'), jsonb_build_array(
    jsonb_build_object('betaler_kunde_id', butik, 'procent', 50),
    jsonb_build_object('betaler_kunde_id', (select id from t23 where navn = 'Dragør Kirke'), 'procent', 25),
    jsonb_build_object('betaler_kunde_id', (select id from t23 where navn = 'Store Magleby Kirke'), 'procent', 25)));
  if (select count(*) from public.aftale_fordeling((select id from public.aftaler where titel = 'Forårsannoncer'))) <> 3 then raise exception 'tre betalere'; end if;
  begin perform public.gem_fordeling(null, (select id from public.aftaler where titel = 'Forårsannoncer'), jsonb_build_array(
      jsonb_build_object('betaler_kunde_id', butik, 'procent', 60), jsonb_build_object('betaler_kunde_id', (select id from t23 where navn = 'Dragør Kirke'), 'procent', 30)));
    raise exception 'sum 90 tilladt';
  exception when others then if sqlerrm = 'sum 90 tilladt' then raise; end if; end;
end $$;
reset role;

-- Fakturering: to fakturaer, der tilsammen giver hele beløbet
do $$
declare plc uuid := (select id from public.placeringer where navn = 'Fri placering'); a uuid; n int; s numeric;
begin
  insert into public.udgaver (publikation_id, udgivelsesdato) select id, '2026-12-02' from public.publikationer where kode = 'dragoer-nyt'
    on conflict do nothing;
  insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
    select (select id from t23 where navn = 'Kirkerne'), id, 'T23 kirkeannonce', 'engang', '2026-12-02', '2026-12-02', 3, 77, plc
    from public.publikationer where kode = 'dragoer-nyt' returning id into a;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id)
    select a, u.id, 3, 77, plc from public.udgaver u where u.udgivelsesdato = '2026-12-02';
  perform set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'administrator' limit 1), true);
  perform public.lav_fakturakladder('2026-12-01', '2026-12-31');
  select count(distinct l.modtager), sum(l.beloeb) into n, s from public.faktura_linjer l where l.aftale_id = a;
  if n <> 2 then raise exception 'forventede to modtagere, fik %', n; end if;
  if s <> (select netto from public.aftale_priser(a) limit 1) then raise exception 'summen % passer ikke med prisen %', s, (select netto from public.aftale_priser(a) limit 1); end if;
  if exists (select 1 from public.faktura_linjer l where l.aftale_id = a and l.modtager = 'k:' || (select id from t23 where navn = 'Kirkerne')) then
    raise exception 'den fælles kunde fik en faktura'; end if;
end $$;
rollback;
select 'OPGRADERING-HURTIG-DELING-TEST BESTÅET';
