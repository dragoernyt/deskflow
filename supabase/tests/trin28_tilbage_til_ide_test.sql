-- Trin 28: Gør til tekst i valgt avis/tekstbank og Tilbage til idébanken
\set ON_ERROR_STOP 1
reset role;
begin;
create temp table t28 as select bruger_id from public.bruger_roller where rolle = 'redaktor' limit 1;
grant select on t28 to authenticated;
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'journalist' and bruger_id not in (select bruger_id from public.bruger_roller where rolle in ('redaktor', 'administrator')) limit 1), true);
set local role authenticated;
do $$
declare pub uuid := (select id from public.publikationer where kode = 'dragoer-nyt'); u uuid := (select id from public.udgaver where udgivelsesdato = '2027-01-13' limit 1);
  i1 uuid; i2 uuid; t1 uuid; t2 uuid; ny uuid; andre uuid;
begin
  insert into public.tekst_ideer (publikation_id, titel, oensket_udgave_id) values (pub, 'T28 Ønsket', u) returning id into i1;
  insert into public.tekst_ideer (publikation_id, titel, beskrivelse, kategori) values (pub, 'T28 Fri', 'Noget om havnen', 'kultur') returning id into i2;
  t1 := public.ide_til_tekst(i1);
  if (select udgave_id from public.tekster where id = t1) <> u then raise exception 'ønsket avis ikke brugt'; end if;
  t2 := public.ide_til_tekst(i2, u, false);
  if (select udgave_id from public.tekster where id = t2) <> u then raise exception 'valgt avis ikke brugt'; end if;
  -- Tilbage til idébanken
  ny := public.tekst_til_ide(t2);
  if exists (select 1 from public.tekster where id = t2) then raise exception 'teksten blev ikke slettet'; end if;
  if not exists (select 1 from public.tekst_ideer where id = ny and titel = 'T28 Fri' and kategori = 'kultur' and status = 'ledig' and beskrivelse like 'Noget om havnen%') then raise exception 'idé forkert'; end if;
  -- En andens tekst kan også sendes tilbage (uden fejl fra tildelingsreglen)
  andre := (select bruger_id from t28);
  update public.tekster set journalist_id = andre where id = t1;
  ny := public.tekst_til_ide(t1);
  if (select journalist_id from public.tekst_ideer where id = ny) <> andre or (select status from public.tekst_ideer where id = ny) <> 'tildelt' then raise exception 'journalist ikke bevaret'; end if;
  -- Sat op: ikke tilladt
  insert into public.tekster (publikation_id, titel, status) values (pub, 'T28 Klar', 'klar') returning id into t1;
  begin perform public.tekst_til_ide(t1); raise exception 'klar tilladt';
  exception when others then if sqlerrm = 'klar tilladt' then raise; end if; end;
end $$;
reset role;
rollback;
\echo 'TILBAGE-TIL-IDE-TEST BESTÅET'
