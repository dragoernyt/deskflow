-- Trin 16: Byline. Tekster, nummer, "Klar som", næste avis, afslut uge og adgang.
\set ON_ERROR_STOP 1
reset role;
begin;
create temp table t16 as select (select id from public.publikationer where kode = 'dragoer-nyt') pub;
-- To aviser i fremtiden
insert into public.udgaver (publikation_id, udgivelsesdato) select pub, d from t16, (values (date '2031-09-10'), (date '2031-09-17')) v(d) on conflict do nothing;
create temp table u16 as select id, udgivelsesdato from public.udgaver where udgivelsesdato in ('2031-09-10', '2031-09-17');
do $$
declare pub uuid := (select pub from t16); u1 uuid := (select id from u16 where udgivelsesdato = '2031-09-10'); u2 uuid := (select id from u16 where udgivelsesdato = '2031-09-17');
  a uuid; b uuid; c uuid; r json; nu uuid;
begin
  insert into public.tekster (publikation_id, titel, udgave_id) values (pub, 'A', u1) returning id into a;
  insert into public.tekster (publikation_id, titel, udgave_id) values (pub, 'B', u1) returning id into b;
  insert into public.tekster (publikation_id, titel) values (pub, 'C') returning id into c;
  if (select nummer from public.tekster where id = a) <> 1 or (select nummer from public.tekster where id = b) <> 2 then raise exception 'nummer i avisen forkert'; end if;
  if (select nummer from public.tekster where id = c) is not null then raise exception 'tekst i banken må ikke have nummer'; end if;
  -- Klar til tryk: "Klar som" huskes (uge 37 i 2031 = 10. sep)
  update public.tekster set status = 'xml' where id = b;
  if (select saet_op_som from public.tekster where id = b) is not null then raise exception 'XML må ikke sætte Klar som'; end if;
  update public.tekster set status = 'klar' where id = b;
  if (select saet_op_som from public.tekster where id = b) <> '0237' then raise exception 'Klar som forkert: %', (select saet_op_som from public.tekster where id = b); end if;
  -- Flyttes til næste uge: nyt nummer, men "Klar som" bevares
  update public.tekster set udgave_id = u2, sidenummer = 5 where id = b;
  if (select nummer from public.tekster where id = b) <> 1 or (select saet_op_som from public.tekster where id = b) <> '0237' or (select sidenummer from public.tekster where id = b) <> 5 then raise exception 'flyt: nummer, side eller Klar som forkert'; end if;
  update public.tekster set udgave_id = u1 where id = b;
  if (select sidenummer from public.tekster where id = b) is not null then raise exception 'side skal nulstilles ved flyt uden ny side'; end if;
  update public.tekster set udgave_id = u2, sidenummer = 5 where id = b;
  -- Afslut uge: vent tilbage i banken
  update public.tekster set vent = true, sidenummer = 3 where id = a;
  r := public.afslut_uge(u1);
  if (r->>'tilbage_i_banken')::int <> 1 then raise exception 'afslut_uge: %', r; end if;
  if (select udgave_id from public.tekster where id = a) is not null or (select vent from public.tekster where id = a) or (select sidenummer from public.tekster where id = a) is not null then raise exception 'ventetekst ikke tilbage i banken'; end if;
  if (select byline_afsluttet from public.udgaver where id = u1) is null then raise exception 'avisen er ikke markeret afsluttet'; end if;
  -- Næste avis er en avis i fremtiden
  nu := public.naeste_udgave(pub);
  if nu is null or (select udgivelsesdato from public.udgaver where id = nu) < current_date then raise exception 'naeste_udgave forkert'; end if;
end $$;
-- Adgang
create function pg_temp.s16(u text) returns int language plpgsql as $$
declare n int; begin
  perform set_config('request.jwt.claim.sub', u, true);
  execute 'set local role authenticated';
  select count(*) into n from public.tekster;
  execute 'reset role';
  return n;
end $$;
do $$ begin
  if pg_temp.s16('00000000-0000-0000-0000-00000000ff01') < 3 then raise exception 'journalist ser ikke teksterne'; end if;
  if pg_temp.s16('00000000-0000-0000-0000-00000000ff07') < 3 then raise exception 'korrekturlæser ser ikke teksterne'; end if;
  if pg_temp.s16('00000000-0000-0000-0000-00000000ff03') <> 0 then raise exception 'moderator ser teksterne'; end if;
  if pg_temp.s16('00000000-0000-0000-0000-00000000ff04') <> 0 then raise exception 'ekstern grafiker ser teksterne'; end if;
  if pg_temp.s16('00000000-0000-0000-0000-00000000ff06') <> 0 then raise exception 'bruger uden rolle ser teksterne'; end if;
end $$;
-- Journalisten kan rette en tekst, og det logges
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000ff01', true);
set local role authenticated;
update public.tekster set kommentar = 'Rettet af journalist' where titel = 'C';
reset role;
do $$ begin
  if (select kommentar from public.tekster where titel = 'C') <> 'Rettet af journalist' then raise exception 'journalist kan ikke rette'; end if;
  if not exists (select 1 from public.aktivitetslog where tabel = 'tekster' and handling = 'aendret' and efter->>'kommentar' = 'Rettet af journalist') then raise exception 'rettelsen er ikke logget'; end if;
  if has_table_privilege('anon', 'public.tekster', 'select') then raise exception 'anon kan læse tekster'; end if;
end $$;
rollback;
\echo 'BYLINE-TEST BESTÅET'
