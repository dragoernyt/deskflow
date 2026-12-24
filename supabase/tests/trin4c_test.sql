-- Fordeling af regningen og redaktionelt. Køres efter trin4b_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
insert into public.kunder (navn, kundenummer) values ('Betaler Et ApS', 19001), ('Betaler To ApS', 19002);
insert into public.kunder (navn, status) values ('Emne Betaler', 'emne');

-- Sælger gemmer en kundefordeling 60/40
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
select public.gem_fordeling((select id from public.kunder where navn='Uden Rabat ApS'), null,
  jsonb_build_array(jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Betaler Et ApS'), 'procent', 60),
                    jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Betaler To ApS'), 'procent', 40)));
do $$ begin
  assert (select count(*) from public.aftale_fordeling((select id from public.aftaler where titel='Løbende uden rabat'))) = 2, 'kundefordeling gælder aftalen';
  assert (select sum(procent) from public.aftale_fordeling((select id from public.aftaler where titel='Løbende uden rabat'))) = 100, 'sum 100';
  assert (select kilde from public.aftale_fordeling((select id from public.aftaler where titel='Løbende uden rabat')) limit 1) = 'kunde', 'kilde kunde';
end $$;

-- Aftalens egen fordeling går forud (3 betalere)
select public.gem_fordeling(null, (select id from public.aftaler where titel='Løbende uden rabat'),
  jsonb_build_array(jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Uden Rabat ApS'), 'procent', 50),
                    jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Betaler Et ApS'), 'procent', 25),
                    jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Betaler To ApS'), 'procent', 25)));
do $$ begin
  assert (select count(*) from public.aftale_fordeling((select id from public.aftaler where titel='Løbende uden rabat'))) = 3, 'aftalefordeling 3';
  assert (select bool_and(kilde = 'aftale') from public.aftale_fordeling((select id from public.aftaler where titel='Løbende uden rabat'))), 'kilde aftale';
end $$;

-- Forkerte fordelinger afvises
do $$ begin
  begin perform public.gem_fordeling((select id from public.kunder where navn='Uden Rabat ApS'), null,
    jsonb_build_array(jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Betaler Et ApS'), 'procent', 60),
                      jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Betaler To ApS'), 'procent', 30)));
    assert false, 'sum 90 tilladt'; exception when raise_exception then null; end;
  begin perform public.gem_fordeling((select id from public.kunder where navn='Uden Rabat ApS'), null,
    jsonb_build_array(jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Betaler Et ApS'), 'procent', 50),
                      jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Emne Betaler'), 'procent', 50)));
    assert false, 'emne som betaler tilladt'; exception when raise_exception then null; end;
  begin perform public.gem_fordeling((select id from public.kunder where navn='Uden Rabat ApS'), null,
    jsonb_build_array(jsonb_build_object('betaler_kunde_id', (select id from public.kunder where navn='Betaler Et ApS'), 'procent', 100)));
    assert false, 'én betaler tilladt'; exception when raise_exception then null; end;
end $$;
-- Kundens fordeling er uændret efter afvisninger
do $$ begin
  assert (select count(*) from public.betalingsfordeling where kunde_id = (select id from public.kunder where navn='Uden Rabat ApS')) = 2, 'uændret';
end $$;
-- Tom liste fjerner aftalens fordeling → kundens gælder igen
select public.gem_fordeling(null, (select id from public.aftaler where titel='Løbende uden rabat'), '[]'::jsonb);
do $$ begin
  assert (select bool_and(kilde = 'kunde') from public.aftale_fordeling((select id from public.aftaler where titel='Løbende uden rabat'))), 'tilbage til kunde';
end $$;
-- Kan ikke skrive direkte i tabellen
do $$ begin
  begin insert into public.betalingsfordeling (kunde_id, betaler_kunde_id, procent) select id, id, 100 from public.kunder limit 1;
    assert false, 'direkte insert tilladt'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Layouter ser ikke fordelingen og kan ikke gemme
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
do $$ begin
  assert (select count(*) from public.betalingsfordeling) = 0, 'layouter ser fordeling';
  assert (select count(*) from public.aftale_fordeling((select id from public.aftaler where titel='Løbende uden rabat'))) = 0, 'layouter ser aftale_fordeling';
  begin perform public.gem_fordeling((select id from public.kunder where navn='Uden Rabat ApS'), null, '[]'::jsonb);
    assert false, 'layouter gemmer'; exception when raise_exception then null; end;
end $$;
reset role;

-- Kunde uden fordeling betaler selv 100 %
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
select 'FORDELINGS- OG REDAKTIONELT-TESTS BESTÅET' as resultat;
