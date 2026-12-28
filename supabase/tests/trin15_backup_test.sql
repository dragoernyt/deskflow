-- Trin 15: backup-loggen. Kun administrator kan se den, ingen kan skrive i den fra websiden.
\set ON_ERROR_STOP 1
reset role;
begin;
insert into public.backup_log (type, ok, besked, stoerrelse, fil) values ('backup', true, 'test', 1234, 'deskflow-backup-test.dump.gpg');
create function pg_temp.s15(u text) returns int language plpgsql as $$
declare n int; begin
  perform set_config('request.jwt.claim.sub', u, true);
  execute 'set local role authenticated';
  select count(*) into n from public.backup_log;
  execute 'reset role';
  return n;
end $$;
do $$ declare admin uuid; begin
  select bruger_id into admin from public.bruger_roller where rolle = 'administrator' limit 1;
  if pg_temp.s15(admin::text) < 1 then raise exception 'administrator kan ikke se backup-loggen'; end if;
  if pg_temp.s15('00000000-0000-0000-0000-00000000ff01') <> 0 then raise exception 'journalist kan se backup-loggen'; end if;
  if pg_temp.s15('00000000-0000-0000-0000-00000000ff02') <> 0 then raise exception 'layouter kan se backup-loggen'; end if;
end $$;
do $$ begin
  if has_table_privilege('authenticated', 'public.backup_log', 'insert') or has_table_privilege('anon', 'public.backup_log', 'select') then
    raise exception 'backup-loggen kan skrives fra websiden eller ses uden login';
  end if;
end $$;
rollback;
\echo 'BACKUP-TEST BESTÅET'
