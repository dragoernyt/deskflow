-- Deling af regningen og redaktionelt. Køres efter trin4b_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
insert into public.kunder (navn, kundenummer) values ('Betaler Et ApS', 19001), ('Betaler To ApS', 19002);
insert into public.kunder (navn, status) values ('Emne Betaler', 'emne');
create function pg_temp.k(n text) returns uuid language sql as $$ select id from public.kunder where navn = n $$;
create function pg_temp.lj(a text, pa int, b text, pb int) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('betaler_kunde_id', pg_temp.k(a), 'procent', pa),
                           jsonb_build_object('betaler_kunde_id', pg_temp.k(b), 'procent', pb)) $$;
create function pg_temp.af() returns uuid language sql as $$ select id from public.aftaler where titel = 'Løbende uden rabat' $$;

-- Sælger deler kundens regning 60/40 med en anden kunde
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
select public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null, pg_temp.lj('Betaler Et ApS', 40, 'Uden Rabat ApS', 60));
do $$ begin
  assert (select string_agg(procent::int::text, '/' order by raekkefoelge) from public.betalingsfordeling where kunde_id = pg_temp.k('Uden Rabat ApS')) = '60/40', 'kunden selv står først';
  assert (select count(*) from public.aftale_fordeling(pg_temp.af())) = 2, 'kundens deling gælder aftalen';
  assert (select bool_and(kilde = 'kunde') from public.aftale_fordeling(pg_temp.af())), 'kilde kunde';
end $$;

-- Aftalens egen deling går forud
select public.gem_fordeling(null, pg_temp.af(), pg_temp.lj('Uden Rabat ApS', 50, 'Betaler To ApS', 50));
do $$ begin
  assert (select bool_and(kilde = 'aftale') from public.aftale_fordeling(pg_temp.af())), 'kilde aftale';
  assert (select count(*) from public.aftale_fordeling(pg_temp.af()) where betaler_kunde_id = pg_temp.k('Betaler To ApS')) = 1, 'aftalens anden kunde';
end $$;

-- Forkerte delinger afvises
do $$ begin
  begin perform public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null, pg_temp.lj('Uden Rabat ApS', 60, 'Betaler Et ApS', 30));
    assert false, 'sum 90 tilladt'; exception when raise_exception then null; end;
  begin perform public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null, pg_temp.lj('Uden Rabat ApS', 50, 'Emne Betaler', 50));
    assert false, 'emne som betaler tilladt'; exception when raise_exception then null; end;
  begin perform public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null, pg_temp.lj('Betaler Et ApS', 50, 'Betaler To ApS', 50));
    assert false, 'kunden selv mangler tilladt'; exception when raise_exception then null; end;
  begin perform public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null, pg_temp.lj('Uden Rabat ApS', 50, 'Uden Rabat ApS', 50));
    assert false, 'samme kunde to gange tilladt'; exception when raise_exception then null; end;
  begin perform public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null,
    pg_temp.lj('Uden Rabat ApS', 50, 'Betaler Et ApS', 25) || jsonb_build_array(jsonb_build_object('betaler_kunde_id', pg_temp.k('Betaler To ApS'), 'procent', 25)));
    assert false, 'tre betalere tilladt'; exception when raise_exception then null; end;
  begin perform public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null, jsonb_build_array(jsonb_build_object('betaler_kunde_id', pg_temp.k('Uden Rabat ApS'), 'procent', 100)));
    assert false, 'én betaler tilladt'; exception when raise_exception then null; end;
end $$;
do $$ begin
  assert (select count(*) from public.betalingsfordeling where kunde_id = pg_temp.k('Uden Rabat ApS')) = 2, 'uændret efter afvisninger';
end $$;
-- Tom liste fjerner aftalens deling → kundens gælder igen
select public.gem_fordeling(null, pg_temp.af(), '[]'::jsonb);
do $$ begin
  assert (select bool_and(kilde = 'kunde') from public.aftale_fordeling(pg_temp.af())), 'tilbage til kunde';
end $$;
-- Kan ikke skrive direkte i tabellen
do $$ begin
  begin insert into public.betalingsfordeling (kunde_id, betaler_kunde_id, procent) select id, id, 100 from public.kunder limit 1;
    assert false, 'direkte insert tilladt'; exception when insufficient_privilege then null; end;
end $$;

-- Anden betaler og deling på kunden udelukker hinanden
insert into public.betalere (navn) values ('Moderselskab A/S');
do $$ begin
  begin update public.kunder set anden_betaler_id = (select id from public.betalere where navn='Moderselskab A/S') where id = pg_temp.k('Uden Rabat ApS');
    assert false, 'anden betaler oven på deling'; exception when raise_exception then null; end;
end $$;
select public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null, '[]'::jsonb);
update public.kunder set anden_betaler_id = (select id from public.betalere where navn='Moderselskab A/S') where id = pg_temp.k('Uden Rabat ApS');
do $$ begin
  begin perform public.gem_fordeling(pg_temp.k('Uden Rabat ApS'), null, pg_temp.lj('Uden Rabat ApS', 50, 'Betaler Et ApS', 50));
    assert false, 'deling oven på anden betaler'; exception when raise_exception then null; end;
end $$;
-- …men en aftale kan godt deles, selvom kunden har en anden betaler
select public.gem_fordeling(null, pg_temp.af(), pg_temp.lj('Uden Rabat ApS', 70, 'Betaler Et ApS', 30));
do $$ begin
  assert (select count(*) from public.aftale_fordeling(pg_temp.af())) = 2, 'aftale delt trods anden betaler';
end $$;
reset role;

-- Layouter ser ikke delingen og kan ikke gemme
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
do $$ begin
  assert (select count(*) from public.betalingsfordeling) = 0, 'layouter ser fordeling';
  assert (select count(*) from public.aftale_fordeling(pg_temp.af())) = 0, 'layouter ser aftale_fordeling';
  begin perform public.gem_fordeling(pg_temp.k('Betaler Et ApS'), null, '[]'::jsonb);
    assert false, 'layouter gemmer'; exception when raise_exception then null; end;
end $$;
reset role;

-- Kunde uden deling betaler selv 100 %
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
do $$ declare r record; begin
  select * into r from public.aftale_fordeling((select id from public.aftaler where titel='Årsaftale'));
  assert r.procent = 100 and r.kilde = 'ingen', 'kunden selv 100';
end $$;
reset role;

-- Redaktionelt kun på egne annoncer
do $$ begin
  begin update public.aftaler set redaktionelt = true where titel = 'Årsaftale';
    assert false, 'redaktionelt uden egen'; exception when check_violation then null; end;
end $$;
update public.aftaler set egenannonce = true, redaktionelt = true where titel = 'Løbende uden rabat';
do $$ begin
  assert (select redaktionelt from public.aftaler where titel = 'Løbende uden rabat'), 'redaktionelt gemt';
end $$;
select 'DELINGS- OG REDAKTIONELT-TESTS BESTÅET' as resultat;
