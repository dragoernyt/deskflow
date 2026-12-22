-- Test af tillæg og udgavenummer. Køres efter trin1_test.sql.
\set ON_ERROR_STOP 1
-- Ekstra udgave lørdag i uge 45 (2027-11-13) ved siden af onsdag 2027-11-10
insert into public.udgaver (publikation_id, udgivelsesdato)
  values ((select id from public.publikationer where kode='dragoer-nyt'), '2027-11-13');
do $$ begin
  assert (select public.nummer(u) from public.udgaver u where udgivelsesdato='2027-11-10') = '45-1', 'onsdag = 45-1';
  assert (select public.nummer(u) from public.udgaver u where udgivelsesdato='2027-11-13') = '45-2', 'lørdag = 45-2';
  assert (select public.nummer(u) from public.udgaver u where udgivelsesdato='2027-11-17') = '46', 'enkelt = 46';
end $$;
update public.udgaver set aflyst = true where udgivelsesdato='2027-11-13';
do $$ begin
  assert (select public.nummer(u) from public.udgaver u where udgivelsesdato='2027-11-10') = '45', 'aflyst tælles ikke';
  assert (select public.nummer(u) from public.udgaver u where udgivelsesdato='2027-11-13') = '45', 'aflyst = uge';
end $$;
-- Uge 53 / årsskifte: 2026-12-30 er uge 53 i 2026, 2027-01-06 er uge 1
insert into public.udgaver (publikation_id, udgivelsesdato)
  values ((select id from public.publikationer where kode='dragoer-nyt'), '2026-12-30');
do $$ begin
  assert (select public.nummer(u) from public.udgaver u where udgivelsesdato='2026-12-30') = '53', 'uge 53';
end $$;

-- Tillæg: admin opretter, deadline arves, kan afvige
select pg_temp.som('00000000-0000-0000-0000-00000000000a');
insert into public.tillaeg (udgave_id, navn)
  values ((select id from public.udgaver where udgivelsesdato='2027-03-24'), 'Havetillæg');
do $$ begin
  assert (select public.deadline(t) from public.tillaeg t) = '2027-03-18 12:00:00+01', 'tillæg arver deadline';
end $$;
update public.tillaeg set deadline_afvigende = '2027-03-11 12:00:00+01';
do $$ begin
  assert (select public.deadline(t) from public.tillaeg t) = '2027-03-11 12:00:00+01', 'tillæg egen deadline';
  assert (select count(*) from public.aktivitetslog where tabel='tillaeg') = 2, 'tillæg logges';
end $$;
do $$ begin
  begin insert into public.tillaeg (udgave_id, navn) values ((select id from public.udgaver limit 1), '  ');
    raise exception 'tomt navn accepteret';
  exception when check_violation then null; end;
end $$;
reset role;

-- Sælgeren er slået fra i trin1_test, så vi slår ham til igen
update public.profiler set aktiv = true where email='saelger@test.dk';
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.tillaeg) = 1, 'sælger ser tillæg';
end $$;
update public.tillaeg set navn = 'HACK';
do $$ begin
  begin insert into public.tillaeg (udgave_id, navn) values ((select id from public.udgaver limit 1), 'Hack');
    raise exception 'sælger oprettede tillæg';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin assert (select navn from public.tillaeg) = 'Havetillæg', 'sælger kunne ikke ændre'; end $$;

select pg_temp.som('00000000-0000-0000-0000-00000000000c');
do $$ begin assert (select count(*) from public.tillaeg) = 0, 'moderator ser ikke tillæg'; end $$;
reset role;

select 'TILLÆG-TESTS BESTÅET' as resultat;

-- Sletning: sælger kan ikke, admin kan, tillæg følger med, og det logges
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
delete from public.udgaver where udgivelsesdato = '2027-03-24';
reset role;
do $$ begin assert (select count(*) from public.udgaver where udgivelsesdato='2027-03-24') = 1, 'sælger kunne slette'; end $$;
select pg_temp.som('00000000-0000-0000-0000-00000000000a');
delete from public.udgaver where udgivelsesdato = '2027-03-24';
do $$ begin
  assert (select count(*) from public.udgaver where udgivelsesdato='2027-03-24') = 0, 'admin sletter';
  assert (select count(*) from public.tillaeg) = 0, 'tillæg slettes med';
  assert (select count(*) from public.aktivitetslog where handling='slettet' and tabel in ('udgaver','tillaeg')) = 2, 'sletning logges';
end $$;
reset role;
select 'SLET-TESTS BESTÅET' as resultat;
