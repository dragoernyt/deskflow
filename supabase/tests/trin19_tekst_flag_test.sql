-- Trin 19: kommentarer, flag og log pr. tekst
\set ON_ERROR_STOP 1
reset role;
begin;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000ff08', 'r-redaktor@test.dk', '{}');
insert into public.bruger_roller (bruger_id, rolle) values ('00000000-0000-0000-0000-00000000ff08', 'redaktor');
insert into public.udgaver (publikation_id, udgivelsesdato) select id, (now() at time zone 'Europe/Copenhagen')::date + 1 from public.publikationer where kode = 'dragoer-nyt' on conflict do nothing;
create function pg_temp.som19(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000' || u, true); select set_config('role', 'authenticated', true); $$;
create temp table t19 (t uuid, k uuid);
grant all on t19 to authenticated;
do $$
declare jour uuid := '00000000-0000-0000-0000-00000000ff01'; red uuid := '00000000-0000-0000-0000-00000000ff08';
  lay uuid := '00000000-0000-0000-0000-00000000ff02'; kor uuid := '00000000-0000-0000-0000-00000000ff07';
  t uuid; n int;
begin
  insert into public.tekster (publikation_id, titel, journalist_id, udgave_id, status)
    select p.id, 'Flagtest', jour, u.id, 'redaktoer' from public.publikationer p join public.udgaver u on u.publikation_id = p.id
    where p.kode = 'dragoer-nyt' and u.udgivelsesdato = (now() at time zone 'Europe/Copenhagen')::date + 1 returning id into t;
  insert into t19 (t) values (t);
end $$;
-- Redaktøren kommenterer: journalisten får flag, ikke redaktøren selv, ikke layouteren
select pg_temp.som19('ff08');
insert into public.tekst_kommentarer (tekst_id, tekst) select t, 'Husk kilden' from t19;
reset role;
do $$ declare t uuid := (select t from t19); begin
  if (select count(*) from public.tekst_flag where tekst_id = t and modtager_id = '00000000-0000-0000-0000-00000000ff01') <> 1 then raise exception 'journalisten fik ikke flag'; end if;
  if exists (select 1 from public.tekst_flag where tekst_id = t and modtager_id = '00000000-0000-0000-0000-00000000ff08') then raise exception 'forfatteren fik selv flag'; end if;
  if exists (select 1 from public.tekst_flag where tekst_id = t and modtager_id = '00000000-0000-0000-0000-00000000ff02') then raise exception 'layouteren fik flag ved status Redaktør'; end if;
  if (select kommentar from public.tekster where id = t) <> 'Husk kilden' then raise exception 'nyeste kommentar står ikke på teksten'; end if;
  update public.tekster set status = 'korrektur' where id = t;
end $$;
-- Journalisten svarer ved status Korrektur: redaktøren og korrekturlæseren får flag
select pg_temp.som19('ff01');
insert into public.tekst_kommentarer (tekst_id, tekst) select t, 'Rettet' from t19;
do $$ begin if (select count(*) from public.mine_tekst_flag()) <> 1 then raise exception 'journalisten skal have ét flag'; end if; end $$;
reset role;
do $$ declare t uuid := (select t from t19); begin
  if (select count(*) from public.tekst_flag where tekst_id = t and modtager_id in ('00000000-0000-0000-0000-00000000ff08', '00000000-0000-0000-0000-00000000ff07') and loest is null) <> 2 then raise exception 'redaktør og korrekturlæser fik ikke flag'; end if;
end $$;
-- Direkte kommentar til rollen Layoutere: ét rolleflag, løses af layouteren
select pg_temp.som19('ff08');
insert into public.tekst_kommentarer (tekst_id, tekst, direkte, til_roller) select t, 'Sæt billedet stort', true, '{layouter}' from t19;
reset role;
do $$ declare t uuid := (select t from t19); begin
  if (select count(*) from public.tekst_flag where tekst_id = t and modtager_rolle = 'layouter') <> 1 then raise exception 'rolleflag mangler'; end if;
  if (select count(*) from public.tekst_flag f join public.tekst_kommentarer k on k.id = f.kommentar_id where k.tekst = 'Sæt billedet stort') <> 1 then raise exception 'direkte kommentar gav flere flag'; end if;
end $$;
-- Direkte kommentar til sig selv giver et flag til en selv
select pg_temp.som19('ff08');
insert into public.tekst_kommentarer (tekst_id, tekst, direkte, til_personer) select t, 'Husk mig selv', true, '{00000000-0000-0000-0000-00000000ff08}' from t19;
do $$ begin if (select count(*) from public.mine_tekst_flag() where kommentar = 'Husk mig selv') <> 1 then raise exception 'flag til sig selv mangler'; end if; end $$;
reset role;
-- Den store advarsel: dagen før udgivelsen, efter kl. 7, ser redaktøren alle åbne flag
select pg_temp.som19('ff08');
do $$ begin
  if (now() at time zone 'Europe/Copenhagen')::time >= time '07:00' and (select count(*) from public.ignorerede_tekst_flag() where titel = 'Flagtest') < 3 then raise exception 'redaktøren ser ikke de ignorerede flag'; end if;
end $$;
-- Journalisten kan ikke løse layouternes flag
select pg_temp.som19('ff01');
do $$ begin
  perform public.loes_tekst_flag((select id from public.tekst_flag where modtager_rolle = 'layouter' and tekst_id = (select t from t19)));
  raise exception 'skulle fejle';
exception when others then if sqlerrm = 'skulle fejle' then raise; end if; end $$;
select pg_temp.som19('ff02');
do $$ begin
  if (select count(*) from public.mine_tekst_flag() where titel = 'Flagtest') <> 1 then raise exception 'layouteren ser ikke rolleflaget'; end if;
  perform public.loes_tekst_flag((select id from public.tekst_flag where modtager_rolle = 'layouter' and tekst_id = (select t from t19)));
  if (select count(*) from public.mine_tekst_flag() where titel = 'Flagtest') <> 0 then raise exception 'flaget er ikke løst'; end if;
  -- Loggen: ændring, kommentarer og løst flag
  if (select count(*) from public.tekst_log((select t from t19)) where slags in ('kommentar', 'direkte')) <> 4 then raise exception 'loggen mangler kommentarer'; end if;
  if (select count(*) from public.tekst_log((select t from t19)) where slags = 'flag_loest') <> 1 then raise exception 'loggen mangler det løste flag'; end if;
  if (select count(*) from public.tekst_log((select t from t19)) where slags = 'aendret') < 1 then raise exception 'loggen mangler ændringer'; end if;
end $$;
-- Man kan ikke skrive i andres navn, og moderatoren ser intet
select pg_temp.som19('ff01');
do $$ begin
  insert into public.tekst_kommentarer (tekst_id, tekst, forfatter_id) select t, 'Falsk', '00000000-0000-0000-0000-00000000ff08' from t19;
  raise exception 'skulle fejle';
exception when others then if sqlerrm = 'skulle fejle' then raise; end if; end $$;
select pg_temp.som19('ff03');
do $$ begin
  if (select count(*) from public.tekst_kommentarer) <> 0 or (select count(*) from public.tekst_log((select t from t19))) <> 0 then raise exception 'moderatoren ser kommentarer'; end if;
end $$;
rollback;
\echo 'TEKST-FLAG-TEST BESTÅET'
