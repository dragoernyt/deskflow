-- Test af trin 2 (kunder). Køres efter trin1_test.sql og trin1_tillaeg_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'layout@test.dk', '{"full_name":"Lise Layout"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'red@test.dk',    '{"full_name":"Rasmus Redaktør"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'grafiker@test.dk','{"full_name":"Gert Grafiker"}'),
  ('00000000-0000-0000-0000-0000000000e4', 'journ@test.dk',  '{"full_name":"Julie Journalist"}');
insert into public.bruger_roller (bruger_id, rolle) values
  ('00000000-0000-0000-0000-0000000000e1', 'layouter'),
  ('00000000-0000-0000-0000-0000000000e2', 'redaktor'),
  ('00000000-0000-0000-0000-0000000000e3', 'ekstern_grafiker'),
  ('00000000-0000-0000-0000-0000000000e4', 'journalist');

-- Sælger opretter kunder: numre efter kategori
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
insert into public.kunder (navn, cvr, email, saelger_id) values ('Dragør Blomster ApS', '12345678', 'info@blomst.dk', auth.uid());
insert into public.kunder (navn) values ('Bageriet på Hovedgaden');
insert into public.kunder (navn, kategori) values ('Hans Hansen', 'privat');
insert into public.kunder (navn, kategori) values ('Grethe Jensen (dødsannonce)', 'doedsannonce');
insert into public.kunder (navn, kundenummer) values ('Gammel kunde fra e-conomic', 4711);
do $$ begin
  assert (select kundenummer from public.kunder where navn = 'Dragør Blomster ApS') = 10001, 'første erhverv 10001';
  assert (select kundenummer from public.kunder where navn = 'Bageriet på Hovedgaden') = 10002, 'næste 10002';
  assert (select kundenummer from public.kunder where navn = 'Hans Hansen') = 900001, 'privat 900001';
  assert (select kundenummer from public.kunder where kategori = 'doedsannonce') = 910001, 'død 910001';
  assert (select kundenummer from public.kunder where navn like 'Gammel%') = 4711, 'manuelt nummer';
end $$;
-- Dublet-nummer afvises
do $$ begin
  begin insert into public.kunder (navn, kundenummer) values ('X', 10001); raise exception 'dublet-nummer accepteret';
  exception when unique_violation then null; end;
end $$;
-- Dublettjek
do $$ begin
  assert (select grund from public.mulige_dubletter('Noget helt andet', '12345678')) = 'Samme CVR', 'cvr-dublet';
  assert (select grund from public.mulige_dubletter('X', '', 'INFO@blomst.dk')) = 'Samme e-mail', 'mail-dublet';
  assert (select count(*) from public.mulige_dubletter('Dragør Blomster')) = 1, 'lignende navn';
  assert (select count(*) from public.mulige_dubletter('Dragør Blomster ApS', '', '',
          (select id from public.kunder where navn='Dragør Blomster ApS'))) = 0, 'ikke sig selv';
end $$;
-- Salg, rabat, kontakter, journal
insert into public.kunde_salg (kunde_id, salgsstatus) select id, 'tilbud_sendt' from public.kunder where kundenummer = 10001;
insert into public.kunde_rabatter (kunde_id, procent, gyldig_fra, betegnelse)
  select id, 25, '2027-01-01', 'Årsaftale' from public.kunder where kundenummer = 10001;
insert into public.kontaktpersoner (kunde_id, navn, hovedkontakt, faar_rykkere)
  select id, 'Bente Blomst', true, true from public.kunder where kundenummer = 10001;
insert into public.kunde_journal (kunde_id, type, tekst) select id, 'journal', 'Logo ligger hos grafiker' from public.kunder where kundenummer = 10001;
insert into public.kunde_journal (kunde_id, type, tekst, paamindelse) select id, 'salg', 'Ring igen om julekampagne', '2027-10-01' from public.kunder where kundenummer = 10001;
do $$ begin
  assert public.gaeldende_rabat((select id from public.kunder where kundenummer=10001), '2027-02-01') = 25, 'rabat gælder';
  assert public.gaeldende_rabat((select id from public.kunder where kundenummer=10001), '2026-12-01') = 0, 'rabat før fra-dato';
end $$;
-- Kun én hovedkontakt
do $$ begin
  begin insert into public.kontaktpersoner (kunde_id, navn, hovedkontakt) select id, 'Anden', true from public.kunder where kundenummer=10001;
    raise exception 'to hovedkontakter';
  exception when unique_violation then null; end;
end $$;
-- Rabat over 100 afvises
do $$ begin
  begin insert into public.kunde_rabatter (kunde_id, procent) select id, 120 from public.kunder where kundenummer=10001;
    raise exception 'rabat 120 accepteret';
  exception when check_violation then null; end;
end $$;
-- Samtykkedato sættes automatisk
update public.kunder set samtykke_markedsfoering = true where kundenummer = 10002;
do $$ begin assert (select samtykke_dato from public.kunder where kundenummer=10002) = current_date, 'samtykkedato'; end $$;
-- Sælger kan ikke slette kunder
delete from public.kunder where kundenummer = 10002;
reset role;
do $$ begin assert (select count(*) from public.kunder) = 5, 'sælger slettede kunde'; end $$;

-- Layouter: ser og retter kunder, kontakter og journal, men ikke salg og rabat
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
do $$ begin
  assert (select count(*) from public.kunder) = 5, 'layouter ser kunder';
  assert (select count(*) from public.kontaktpersoner) = 1, 'layouter ser kontakter';
  assert (select count(*) from public.kunde_journal) = 1, 'layouter ser kun almindelig journal';
  assert (select count(*) from public.kunde_salg) = 0, 'layouter ser ikke salgsstatus';
  assert (select count(*) from public.kunde_rabatter) = 0, 'layouter ser ikke rabat';
  assert public.gaeldende_rabat((select id from public.kunder where kundenummer=10001), '2027-02-01') = 0, 'layouter får ikke rabat via funktion';
end $$;
update public.kunder set materialenoter = 'Brug altid nyt logo' where kundenummer = 10001;
insert into public.kunde_journal (kunde_id, tekst) select id, 'Korrektur sendt til Bente' from public.kunder where kundenummer = 10001;
do $$ begin
  begin insert into public.kunde_journal (kunde_id, type, tekst) select id, 'salg', 'snydenote' from public.kunder where kundenummer = 10001;
    raise exception 'layouter skrev salgsnote';
  exception when insufficient_privilege then null; end;
  begin insert into public.kunde_rabatter (kunde_id, procent) select id, 40 from public.kunder where kundenummer = 10001;
    raise exception 'layouter gav rabat';
  exception when insufficient_privilege then null; end;
end $$;
-- Layouter kan ikke rette sælgerens note
update public.kunde_journal set tekst = 'HACK' where tekst = 'Logo ligger hos grafiker';
reset role;
do $$ begin
  assert (select materialenoter from public.kunder where kundenummer=10001) = 'Brug altid nyt logo', 'layouter rettede materialenoter';
  assert (select count(*) from public.kunde_journal where tekst = 'HACK') = 0, 'layouter rettede andres note';
end $$;

-- Redaktør: ser salg og rabat
select pg_temp.som('00000000-0000-0000-0000-0000000000e2');
do $$ begin
  assert (select count(*) from public.kunde_salg) = 1, 'redaktør ser salg';
  assert (select count(*) from public.kunde_journal) = 3, 'redaktør ser alle noter';
end $$;
reset role;

-- Journalist, ekstern grafiker og moderator: ingen kunder
select pg_temp.som('00000000-0000-0000-0000-0000000000e4');
do $$ begin assert (select count(*) from public.kunder) = 0, 'journalist ser kunder'; end $$;
reset role;
select pg_temp.som('00000000-0000-0000-0000-0000000000e3');
do $$ begin
  assert (select count(*) from public.kunder) = 0, 'ekstern grafiker ser kunder';
  assert (select count(*) from public.udgaver) = 0, 'ekstern grafiker er ikke intern';
  assert (select count(*) from public.valgliste) = 0, 'ekstern ser ikke valglister';
end $$;
reset role;
select pg_temp.som('00000000-0000-0000-0000-00000000000c');
do $$ begin assert (select count(*) from public.kunder) = 0, 'moderator ser kunder'; end $$;
reset role;

-- Admin kan slette kunde; alt under følger med; det logges
select pg_temp.som('00000000-0000-0000-0000-00000000000a');
do $$ begin assert (select count(*) from public.valgliste where liste='branche') > 5, 'admin ser valglister'; end $$;
delete from public.kunder where kundenummer = 10001;
do $$ begin
  assert (select count(*) from public.kontaktpersoner) = 0, 'kontakter slettes med';
  assert (select count(*) from public.aktivitetslog where tabel='kunder' and handling='slettet') = 1, 'sletning logget';
end $$;
reset role;
select 'KUNDE-TESTS BESTÅET' as resultat;
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
do $$ begin assert (select count(*) from public.saelgere()) = 1, 'layouter ser sælgerliste'; end $$;
reset role;
select pg_temp.som('00000000-0000-0000-0000-0000000000e4');
do $$ begin assert (select count(*) from public.saelgere()) = 0, 'journalist ser ikke sælgerliste'; end $$;
reset role;
select 'SÆLGERLISTE OK' as resultat;
