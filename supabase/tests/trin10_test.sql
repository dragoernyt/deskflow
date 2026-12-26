-- Omsætning. Køres efter trin9_test.sql (bruger dens data: Fakt A, Fakt B, Fakt Uge).
\set ON_ERROR_STOP 1
reset role;
-- sælger på aftalen følger kunden som standard
create temp table t10 as select
  (select id from public.kunder where navn = 'Fakt A') ka,
  (select bruger_id from public.bruger_roller where rolle = 'administrator' limit 1) admin,
  (select bruger_id from public.bruger_roller where rolle = 'saelger' and bruger_id not in (select bruger_id from public.bruger_roller where rolle in ('administrator', 'chef')) limit 1) saelger;
grant select on t10 to authenticated;
update public.kunder set saelger_id = (select saelger from t10) where navn = 'Fakt A';
do $$ declare a uuid; begin
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
    select ka, (select id from public.publikationer where kode = 'dragoer-nyt'), 'Sælgertest', current_date + 30, current_date + 30, 1, 50,
           (select id from public.placeringer where navn = 'Fri placering' limit 1) from t10 returning id into a;
  assert (select saelger_id from public.aftaler where id = a) = (select saelger from t10), 'sælger fra kunden';
  insert into public.aftale_produkter (aftale_id, medie_id, fra, til, pris) select a, id, current_date + 30, current_date + 60, 2000 from public.medier where navn = 'dragoer-nyt.dk';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', (select admin::text from t10), false);
do $$ declare f numeric; b numeric; e numeric; begin
  select coalesce(sum(beloeb) filter (where kilde = 'faktureret'), 0), coalesce(sum(beloeb) filter (where kilde = 'booket'), 0), coalesce(sum(beloeb) filter (where kilde = 'egen'), 0)
    into f, b, e from public.omsaetning_linjer(current_date - 60, current_date + 400);
  assert f > 0, 'faktureret findes (fra trin 9): ' || f;
  assert (select sum(l.beloeb) from public.faktura_linjer l join public.faktura_kladder k on k.id = l.kladde_id
           where k.fakturadato between current_date - 60 and current_date + 400) = f, 'faktureret = fakturalinjerne';
  assert e > 0, 'egne annoncer har en værdi';
  assert exists (select 1 from public.omsaetning_linjer(current_date - 60, current_date + 400) where kilde = 'booket' and kunde = 'Fakt A'), 'booket for Fakt A';
  -- det fakturerede tælles ikke også som booket
  assert not exists (select 1 from public.omsaetning_linjer(current_date - 60, current_date) x where x.kilde = 'booket' and x.kunde = 'Fakt Uge'), 'ingen dobbelttælling';
end $$;
-- sælgeren ser kun sin egen omsætning
select set_config('request.jwt.claim.sub', (select saelger::text from t10), false);
do $$ begin
  assert (select count(*) from public.omsaetning_linjer(current_date - 60, current_date + 400) where saelger_id <> auth.uid() or saelger_id is null) = 0, 'kun egen';
  assert (select count(*) from public.omsaetning_linjer(current_date - 60, current_date + 400)) > 0, 'sælger ser sin egen';
end $$;
-- moderator har ingen adgang
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000008a1', false);
do $$ begin begin perform * from public.omsaetning_linjer(current_date, current_date); assert false, 'ingen adgang'; exception when raise_exception then null; end; end $$;
reset role;
select 'OMSÆTNING-TEST BESTÅET' as resultat;
