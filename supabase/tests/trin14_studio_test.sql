-- Trin 14: Studio i Deskflow. Loggen over uploads kan kun nås af serveren (service role).
\set ON_ERROR_STOP 1
begin;
reset role;

do $$ begin
  if not exists (select 1 from pg_indexes where tablename = 'uploads' and indexdef like '%UNIQUE%batch_time, file_index, user_id%') then
    raise exception 'uploads mangler den unikke nøgle til "Prøv igen"';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.uploads'::regclass) then
    raise exception 'uploads har ikke adgangsregler slået til';
  end if;
  if has_table_privilege('authenticated', 'public.uploads', 'select')
     or has_table_privilege('anon', 'public.uploads', 'select') then
    raise exception 'logget ind-brugere eller anonyme kan læse uploads direkte';
  end if;
end $$;

-- Samme plads to gange = én række (som billedtjenesten bruger ved "Prøv igen")
insert into public.uploads (user_id, batch_time, file_index, title, status)
values ('00000000-0000-0000-0000-00000000000a', '2026-12-28 10:00+01', 1, 'Test', 'fejl');
insert into public.uploads (user_id, batch_time, file_index, title, status)
values ('00000000-0000-0000-0000-00000000000a', '2026-12-28 10:00+01', 1, 'Test', 'ok')
on conflict (batch_time, file_index, user_id) do update set status = excluded.status;
do $$ begin
  if (select count(*) from public.uploads where title = 'Test') <> 1
     or (select status from public.uploads where title = 'Test') <> 'ok' then
    raise exception '"Prøv igen" overskriver ikke den fejlede række';
  end if;
end $$;

-- Rollerne, billedtjenesten spørger om (brugerne fra sikkerhedstesten)
create function pg_temp.s14(u text, fn text) returns boolean language plpgsql as $$
declare r boolean; begin
  perform set_config('request.jwt.claim.sub', u, true);
  execute format('set local role authenticated; select public.%I()', fn) into r;
  execute 'reset role';
  return r;
end $$;
do $$ begin
  if not pg_temp.s14('00000000-0000-0000-0000-00000000ff01', 'er_intern') then raise exception 'journalist skal kunne bruge Studio'; end if;
  if pg_temp.s14('00000000-0000-0000-0000-00000000ff01', 'er_admin') then raise exception 'journalist er ikke administrator'; end if;
  if pg_temp.s14('00000000-0000-0000-0000-00000000ff03', 'er_intern') then raise exception 'moderator må ikke bruge Studio'; end if;
  if pg_temp.s14('00000000-0000-0000-0000-00000000ff04', 'er_intern') then raise exception 'ekstern grafiker må ikke bruge Studio'; end if;
  if pg_temp.s14('00000000-0000-0000-0000-00000000ff06', 'er_intern') then raise exception 'en bruger uden roller må ikke bruge Studio'; end if;
end $$;
select set_config('request.jwt.claim.sub', '', true);
update public.profiler set aktiv = false where id = '00000000-0000-0000-0000-00000000ff01';
do $$ begin
  if pg_temp.s14('00000000-0000-0000-0000-00000000ff01', 'er_intern') then raise exception 'en bruger, der er slået fra, må ikke bruge Studio'; end if;
end $$;
rollback;
\echo 'STUDIO-TEST BESTÅET'
