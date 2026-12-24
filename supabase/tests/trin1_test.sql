-- Lokal test af trin 1. Kør: stub → migrering → denne fil. Stopper ved første fejl.
\set ON_ERROR_STOP 1
-- Testbrugere (opdigtede)
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@test.dk',  '{"full_name":"Anna Admin","initials":"AA"}'),
  ('00000000-0000-0000-0000-00000000000b', 'saelger@test.dk','{"full_name":"Søren Sælger","initials":"SS"}'),
  ('00000000-0000-0000-0000-00000000000c', 'mod@test.dk',    '{"full_name":"Mona Moderator","initials":"MM"}'),
  ('00000000-0000-0000-0000-00000000000d', 'ny@test.dk',     '{}');

do $$ begin assert (select count(*) from public.profiler) = 4, 'profiler oprettes automatisk'; end $$;
select public.foerste_administrator('ADMIN@test.dk');
do $$ begin
  begin perform public.foerste_administrator('saelger@test.dk'); raise exception 'skulle fejle';
  exception when others then if sqlerrm = 'skulle fejle' then raise; end if; end;
end $$;

create or replace function pg_temp.som(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  execute 'set role authenticated';
end $$;

-- Admin tildeler roller
select pg_temp.som('00000000-0000-0000-0000-00000000000a');
insert into public.bruger_roller (bruger_id, rolle) values
  ('00000000-0000-0000-0000-00000000000b', 'saelger'),
  ('00000000-0000-0000-0000-00000000000c', 'moderator');
do $$ begin assert (select count(*) from public.profiler) = 4, 'admin ser alle profiler'; end $$;
do $$ begin assert (select count(*) from public.aktivitetslog) > 0, 'admin ser log'; end $$;
update public.publikationer set deadline_klokken = '12:00' where kode = 'dragoer-nyt';
reset role;

-- Udgaver og deadline
do $$ declare d timestamptz; n int; begin
  select count(*) into n from public.udgaver where extract(year from udgivelsesdato) = 2027; assert n = 52, 'udgaver 2027: ' || n;
  select public.deadline(u) into d from public.udgaver u where udgivelsesdato = '2027-01-06';
  assert d = '2026-12-31 12:00:00+01', 'deadline onsdag 6/1 = torsdag 31/12 kl 12, fik ' || d;
  select public.deadline(u) into d from public.udgaver u where udgivelsesdato = '2027-06-02';
  assert d = '2027-05-27 12:00:00+02', 'sommertid: ' || d;
  assert (select public.uge(u) from public.udgaver u where udgivelsesdato = '2027-01-06') = 1, 'uge 1';
end $$;

-- Sælger: ser publikationer og profiler, men ikke andres roller, log eller ændringer
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.publikationer) = 2, 'sælger ser publikationer';
  assert (select count(*) from public.udgaver where extract(year from udgivelsesdato) = 2027) = 52, 'sælger ser udgaver';
  assert (select count(*) from public.profiler) = 4, 'sælger ser navne';
  assert (select count(*) from public.bruger_roller) = 1, 'sælger ser kun egne roller';
  assert (select count(*) from public.aktivitetslog) = 0, 'sælger ser ikke log';
end $$;
update public.publikationer set navn = 'HACK';
do $$ begin
  begin
    insert into public.bruger_roller (bruger_id, rolle) values ('00000000-0000-0000-0000-00000000000b', 'administrator');
    raise exception 'sælger gjorde sig selv til admin';
  exception when insufficient_privilege then null; end;
  begin
    perform public.opret_udgaver((select id from public.publikationer where kode='dragoer-nyt'), 2028);
    raise exception 'sælger oprettede udgaver';
  exception when raise_exception then
    if sqlerrm like 'sælger%' then raise; end if;
  end;
end $$;
update public.profiler set signatur = 'Mvh Søren', aktiv = false where id = auth.uid();
do $$ begin
  assert (select aktiv from public.profiler where id = auth.uid()), 'kan ikke slå sig selv fra';
  assert (select signatur from public.profiler where id = auth.uid()) = 'Mvh Søren', 'egen signatur';
end $$;
update public.profiler set fulde_navn = 'HACK' where id = '00000000-0000-0000-0000-00000000000a';
reset role;
do $$ begin
  assert (select navn from public.publikationer where kode='dragoer-nyt') = 'Dragør Nyt', 'publikation uændret';
  assert (select fulde_navn from public.profiler where email='admin@test.dk') = 'Anna Admin', 'andens profil uændret';
end $$;

-- Moderator: kun sig selv
select pg_temp.som('00000000-0000-0000-0000-00000000000c');
do $$ begin
  assert (select count(*) from public.profiler) = 1, 'moderator ser kun sig selv';
  assert (select count(*) from public.publikationer) = 0, 'moderator ser ingen publikationer';
  assert (select count(*) from public.udgaver) = 0, 'moderator ser ingen udgaver';
  assert (select count(*) from public.aktivitetslog) = 0, 'moderator ser ikke log';
  assert (select count(*) from public.bruger_roller) = 1, 'moderator ser egen rolle';
end $$;
reset role;

-- Ny bruger uden roller: ser kun sig selv
select pg_temp.som('00000000-0000-0000-0000-00000000000d');
do $$ begin
  assert (select count(*) from public.profiler) = 1, 'ny ser kun sig selv';
  assert (select count(*) from public.publikationer) = 0, 'ny ser intet';
end $$;
reset role;

-- Ikke logget ind
set role anon;
do $$ begin
  begin perform count(*) from public.profiler; raise exception 'anon kunne læse';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Sidste admin kan ikke fjernes eller slås fra
select pg_temp.som('00000000-0000-0000-0000-00000000000a');
do $$ begin
  begin delete from public.bruger_roller where rolle = 'administrator'; raise exception 'sidste admin fjernet';
  exception when raise_exception then if sqlerrm like 'sidste%' then raise; end if; end;
  begin update public.profiler set aktiv = false where id = auth.uid(); raise exception 'sidste admin slået fra';
  exception when raise_exception then if sqlerrm like 'sidste%' then raise; end if; end;
end $$;
-- Admin slår sælger fra → sælger mister adgang
update public.profiler set aktiv = false where email = 'saelger@test.dk';
reset role;
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.publikationer) = 0, 'inaktiv ser intet'; end $$;
reset role;

-- Studio-navneændring følger med
update auth.users set raw_user_meta_data = '{"full_name":"Mona M. Hansen","initials":"MMH"}' where email = 'mod@test.dk';
do $$ begin assert (select initialer from public.profiler where email='mod@test.dk') = 'MMH', 'navn fra Studio'; end $$;

select 'ALLE TESTS BESTÅET' as resultat;
