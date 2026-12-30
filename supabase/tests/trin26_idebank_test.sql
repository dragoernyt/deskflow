-- Trin 26: idébanken, Dragørdebatten og fyld på en side
\set ON_ERROR_STOP 1
reset role;
begin;
create temp table t26 (navn text primary key, id uuid);
grant all on t26 to authenticated;
insert into t26 values
  ('red', (select bruger_id from public.bruger_roller where rolle = 'redaktor' limit 1)),
  ('jour', (select bruger_id from public.bruger_roller where rolle = 'journalist' and bruger_id not in (select bruger_id from public.bruger_roller where rolle in ('redaktor', 'administrator')) limit 1)),
  ('lay', (select bruger_id from public.bruger_roller where rolle = 'layouter' and bruger_id not in (select bruger_id from public.bruger_roller where rolle in ('redaktor', 'administrator')) limit 1));
do $$ begin if exists (select 1 from t26 where id is null) then raise exception 'testbrugere mangler: %', (select string_agg(navn, ',') from t26 where id is null); end if; end $$;

-- Journalisten foreslår og tager selv en idé
select set_config('request.jwt.claim.sub', (select id::text from t26 where navn = 'jour'), true);
set local role authenticated;
do $$
declare v uuid; pub uuid := (select id from public.publikationer where kode = 'dragoer-nyt'); j uuid := (select id from t26 where navn = 'jour'); t uuid;
begin
  insert into public.tekst_ideer (publikation_id, titel, beskrivelse, kategori, kilde, kilde_telefon, link, bedst_foer)
    values (pub, 'T26 Havnen', 'Ny bådebro', 'debat', 'Havnefogeden', '12345678', 'https://eksempel.dk', '2027-02-01') returning id into v;
  if (select foreslaaet_af from public.tekst_ideer where id = v) <> j then raise exception 'foreslået af'; end if;
  update public.tekst_ideer set journalist_id = j where id = v;
  if (select status from public.tekst_ideer where id = v) <> 'tildelt' then raise exception 'ikke tildelt'; end if;
  if exists (select 1 from public.mine_ide_flag()) then raise exception 'flag for egen idé'; end if;
  begin update public.tekst_ideer set status = 'afvist' where id = v; raise exception 'journalist afviste';
  exception when others then if sqlerrm = 'journalist afviste' then raise; end if; end;
  begin delete from public.tekst_ideer where id = v; if not found then null; end if; end;
  if not exists (select 1 from public.tekst_ideer where id = v) then raise exception 'journalist slettede'; end if;
  -- Gør til tekst
  t := public.ide_til_tekst(v);
  if not exists (select 1 from public.tekster where id = t and titel = 'T26 Havnen' and journalist_id = j and status = 'journalist' and kategori = 'debat' and udgave_id is not null) then raise exception 'tekst forkert'; end if;
  if (select status from public.tekst_ideer where id = v) <> 'brugt' or (select tekst_id from public.tekst_ideer where id = v) <> t then raise exception 'idé ikke brugt'; end if;
  if not exists (select 1 from public.tekst_kommentarer where tekst_id = t and tekst like 'Fra idébanken: Ny bådebro%Havnefogeden 12345678%') then raise exception 'kommentar mangler'; end if;
  if exists (select 1 from public.tekst_flag f join public.tekst_kommentarer k on k.id = f.kommentar_id where k.tekst_id = t) then raise exception 'kommentaren gav flag'; end if;
  -- En anden ledig idé
  insert into public.tekst_ideer (publikation_id, titel) values (pub, 'T26 Ledig');
  -- Journalisten kan ikke tildele en anden
  begin update public.tekst_ideer set journalist_id = (select id from t26 where navn = 'lay') where titel = 'T26 Ledig'; raise exception 'tildelte anden';
  exception when others then if sqlerrm = 'tildelte anden' then raise; end if; end;
end $$;
reset role;

-- Redaktøren tildeler til journalisten (flag), afviser og sletter
select set_config('request.jwt.claim.sub', (select id::text from t26 where navn = 'red'), true);
set local role authenticated;
do $$ begin
  update public.tekst_ideer set journalist_id = (select id from t26 where navn = 'jour') where titel = 'T26 Ledig';
  insert into public.tekst_ideer (publikation_id, titel, status, afvist_grund) values ((select id from public.publikationer where kode = 'dragoer-nyt'), 'T26 Nej', 'afvist', 'Gammel nyhed');
  delete from public.tekst_ideer where titel = 'T26 Nej';
  if exists (select 1 from public.tekst_ideer where titel = 'T26 Nej') then raise exception 'redaktør kunne ikke slette'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub', (select id::text from t26 where navn = 'jour'), true);
set local role authenticated;
do $$ declare f record; begin
  select * into f from public.mine_ide_flag() where titel = 'T26 Ledig';
  if f.id is null then raise exception 'journalisten fik intet flag'; end if;
  perform public.ide_set(f.id);
  if exists (select 1 from public.mine_ide_flag()) then raise exception 'flaget forsvandt ikke'; end if;
  -- Status Idé findes ikke længere
  begin insert into public.tekster (publikation_id, status) values ((select id from public.publikationer where kode = 'dragoer-nyt'), 'ide'); raise exception 'ide tilladt';
  exception when others then if sqlerrm = 'ide tilladt' then raise; end if; end;
  if (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'tekster' and column_name = 'status') not like '%journalist%' then raise exception 'standardstatus'; end if;
  -- Journalisten kan ikke lave fyld
  begin perform public.fyld_paa_side((select id from public.udgaver where udgivelsesdato = '2027-01-06' limit 1), 5, 'X', 1, 10); raise exception 'journalist lavede fyld';
  exception when others then if sqlerrm = 'journalist lavede fyld' then raise; end if; end;
end $$;
reset role;

-- Layouteren laver fyld på side 5 og fjerner den igen
select set_config('request.jwt.claim.sub', (select id::text from t26 where navn = 'lay'), true);
set local role authenticated;
do $$ declare a uuid; u uuid := (select id from public.udgaver where udgivelsesdato = '2027-01-06' limit 1); begin
  a := public.fyld_paa_side(u, 5, 'Fyld: Følg os', 2, 40);
  if (select count(*) from public.sideplan('2027-01-06', '2027-01-06') where aftale_id = a and fyldannonce and sidenummer = 5 and spalter = 2) <> 1 then raise exception 'fyld ikke på side 5'; end if;
  perform public.fjern_fyld(a);
  if exists (select 1 from public.aftaler where id = a) then raise exception 'fyld ikke fjernet'; end if;
end $$;
reset role;
rollback;
\echo 'IDEBANK-TEST BESTÅET'
