-- Trin 24: Årskunde også for årsaftaler med slutdato, dansk dato og listen over årskunder uden fuld rabat
\set ON_ERROR_STOP 1
reset role;
begin;
insert into public.kunder (navn) values ('T24 Årsaftale'), ('T24 Halvår'), ('T24 Hver anden');
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'saelger' and bruger_id not in (select bruger_id from public.bruger_roller where rolle = 'administrator') limit 1), true);
set local role authenticated;
do $$
declare r record; b record; plc uuid := (select id from public.placeringer where navn = 'Fri placering');
  aar uuid := (select id from public.kunder where navn = 'T24 Årsaftale');
  halv uuid := (select id from public.kunder where navn = 'T24 Halvår');
  hver2 uuid := (select id from public.kunder where navn = 'T24 Hver anden');
begin
  if public.i_dag() <> (now() at time zone 'Europe/Copenhagen')::date then raise exception 'i_dag er ikke dansk tid'; end if;
  -- 52 annoncer hver uge (med slutdato) → Årskunde
  select * into b from public.hurtig_booking(aar, 'Årsaftale med slutdato', 2, 100, plc, '2027-01-06', 'hver', 52);
  if (select til_dato from public.aftaler where id = b.aftale_id) is null then raise exception 'ingen slutdato'; end if;
  select * into r from public.foreslaa_rabattrin(b.aftale_id);
  if r.navn <> 'Årskunde' then raise exception 'årsaftale med slutdato gav %', r.navn; end if;
  -- Listen over årskunder uden fuld rabat
  if not exists (select 1 from public.aarskunder_uden_rabat() where kunde_id = aar and navn = 'Årskunde') then raise exception 'ikke på listen'; end if;
  perform public.opgrader_rabat(aar, r.trin_id, r.gyldig_fra);
  if exists (select 1 from public.aarskunder_uden_rabat() where kunde_id = aar) then raise exception 'stadig på listen'; end if;
  -- 26 annoncer hver uge (et halvt år) → ikke Årskunde
  select * into b from public.hurtig_booking(halv, 'Halvår', 2, 100, plc, '2027-01-06', 'hver', 26);
  select * into r from public.foreslaa_rabattrin(b.aftale_id);
  if r.navn <> '26 indrykninger' then raise exception 'halvår gav %', r.navn; end if;
  -- Hver anden uge hele året → 26 indrykninger
  select * into b from public.hurtig_booking(hver2, 'Hver anden', 2, 100, plc, '2027-01-06', 'hver2', 26);
  select * into r from public.foreslaa_rabattrin(b.aftale_id);
  if r.navn <> '26 indrykninger' then raise exception 'hver anden gav %', r.navn; end if;
  if exists (select 1 from public.aarskunder_uden_rabat() where kunde_id in (halv, hver2)) then raise exception 'halvår/hver anden på årskundelisten'; end if;
end $$;
reset role;
rollback;
\echo 'AARSKUNDE-TEST BESTÅET'
