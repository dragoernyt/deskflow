-- Trin 20: slet kunder og flyt små kunder til private / dødsannoncer
\set ON_ERROR_STOP 1
reset role;
begin;
create temp table t20 (navn text primary key, id uuid);
grant all on t20 to authenticated;
do $$
declare pub uuid := (select id from public.publikationer where kode = 'dragoer-nyt');
  plc uuid := (select id from public.placeringer order by navn limit 1); a uuid; k uuid; b uuid;
begin
  -- Uden aftaler
  insert into public.kunder (navn) values ('T20 Tom') returning id into k; insert into t20 values ('tom', k);
  -- Med én aftale (dødsannonce, uden CVR)
  insert into public.kunder (navn) values ('T20 Død') returning id into k; insert into t20 values ('doed', k);
  insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
    values (k, pub, 'Dødsannonce for Karen', 'engang', current_date + 7, current_date + 7, 2, 100, plc);
  -- Importeret fra annoncesystemet
  insert into public.kunder (navn) values ('T20 Import') returning id into k; insert into t20 values ('import', k);
  insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id, importeret_fra)
    values (k, pub, 'Gammel', 'loebende', current_date, 2, 100, plc, 'T20-1');
  -- Erhverv med CVR (aldrig forslag)
  insert into public.kunder (navn, cvr) values ('T20 Firma', '12345678') returning id into k; insert into t20 values ('firma', k);
  -- Betaler for en anden kunde
  insert into public.kunder (navn) values ('T20 Betaler') returning id into b; insert into t20 values ('betaler', b);
  insert into public.kunder (navn) values ('T20 Deler') returning id into k; insert into t20 values ('deler', k);
  insert into public.betalingsfordeling (kunde_id, betaler_kunde_id, procent) values (k, k, 50), (k, b, 50);
end $$;

-- Sælger må ikke slette eller flytte
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'saelger' and bruger_id not in (select bruger_id from public.bruger_roller where rolle = 'administrator') limit 1), true);
set local role authenticated;
do $$ begin
  begin perform public.slet_kunder(array[(select id from t20 where navn = 'tom')]); raise exception 'sælger kunne slette';
  exception when others then if sqlerrm = 'sælger kunne slette' then raise; end if; end;
  if exists (select 1 from public.forslag_private()) then raise exception 'sælger ser forslag'; end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'administrator' limit 1), true);
set local role authenticated;
do $$
declare r record;
begin
  -- Forslag: Død (dødsannonce, én annonce); ikke Tom (ingen annoncer) eller Firma (CVR)
  if (select forslag from public.forslag_private() where kunde_id = (select id from t20 where navn = 'doed')) <> 'doedsannonce' then raise exception 'dødsannonce ikke foreslået'; end if;
  if exists (select 1 from public.forslag_private() where kunde_id = (select id from t20 where navn = 'tom')) then raise exception 'kunde uden annoncer foreslået'; end if;
  if exists (select 1 from public.forslag_private() where kunde_id = (select id from t20 where navn = 'firma')) then raise exception 'kunde med CVR foreslået'; end if;

  -- Uden "med aftaler": Tom slettes, Død står tilbage med grunden Har aftaler
  for r in select * from public.slet_kunder(array(select id from t20 where navn in ('tom', 'doed', 'import', 'betaler'))) loop
    if r.navn = 'T20 Tom' and not r.slettet then raise exception 'kunde uden aftaler blev ikke slettet'; end if;
    if r.navn = 'T20 Død' and (r.slettet or r.grund <> 'Har aftaler' or r.aftaler <> 1) then raise exception 'kunde med aftale: %', r; end if;
    if r.navn = 'T20 Import' and (r.slettet or r.grund <> 'Har annoncer fra annoncesystem.dk') then raise exception 'importeret kunde: %', r; end if;
    if r.navn = 'T20 Betaler' and (r.slettet or r.grund <> 'Betaler for en anden kunde') then raise exception 'betaler: %', r; end if;
  end loop;
  -- Flyt Død til dødsannoncer: nyt nummer i 910001-serien
  perform public.skift_kategori(jsonb_build_array(jsonb_build_object('id', (select id from t20 where navn = 'doed'), 'kategori', 'doedsannonce')));
  if (select kategori from public.kunder where id = (select id from t20 where navn = 'doed')) <> 'doedsannonce'
     or (select kundenummer from public.kunder where id = (select id from t20 where navn = 'doed')) not between 910001 and 919999 then raise exception 'kategori/nummer ikke skiftet'; end if;
  -- Med aftaler: Død slettes nu sammen med aftalen; Import kan stadig ikke slettes
  for r in select * from public.slet_kunder(array(select id from t20 where navn in ('doed', 'import')), true) loop
    if r.navn = 'T20 Død' and not r.slettet then raise exception 'kunde med aftale blev ikke slettet'; end if;
    if r.navn = 'T20 Import' and r.slettet then raise exception 'importeret kunde blev slettet'; end if;
  end loop;
  if exists (select 1 from public.aftaler where titel = 'Dødsannonce for Karen') then raise exception 'aftalen blev ikke slettet'; end if;
  -- Den, der deler regningen, kan slettes (egen fordeling ryger med)
  if not (select slettet from public.slet_kunder(array[(select id from t20 where navn = 'deler')])) then raise exception 'kunde med egen deling blev ikke slettet'; end if;
end $$;
reset role;
rollback;
select 'SLET-OG-PRIVATE-TEST BESTÅET';
