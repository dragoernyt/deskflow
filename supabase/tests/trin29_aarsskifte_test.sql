-- Trin 29: aftaler ved årsskiftet og Fortsæt
\set ON_ERROR_STOP 1
reset role;
begin;
insert into public.kunder (navn) values ('T29 Årsaftale'), ('T29 Valgte');
insert into public.aftaler (kunde_id, publikation_id, titel, type, status, fra_dato, til_dato, moenster, spalter, hoejde_mm, placering_id, importeret_fra)
select k.id, p.id, k.navn, 'kampagne', 'aktiv', public.i_dag() - 330, (date_trunc('year', public.i_dag() + 20) - interval '1 day')::date,
       case when k.navn = 'T29 Valgte' then 'valgte' else 'hver' end, 2, 50, (select id from public.placeringer where navn = 'Fri placering' limit 1), 'T29-' || k.navn
  from public.kunder k, public.publikationer p where k.navn like 'T29 %' and p.kode = 'dragoer-nyt';
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'saelger' limit 1), true);
set local role authenticated;
do $$ declare ids uuid[]; r record; begin
  if public.i_dag() not between (date_trunc('year', public.i_dag() + 20) - interval '45 days')::date and (date_trunc('year', public.i_dag() + 20) + interval '40 days')::date then
    raise notice 'uden for årsskiftet, springer over'; return; end if;
  select array_agg(aftale_id) into ids from public.aftaler_ved_aarsskifte() where kunde like 'T29 %';
  if coalesce(array_length(ids, 1), 0) <> 2 then raise exception 'listen: %', ids; end if;
  for r in select * from public.fortsaet_aftaler(ids) loop
    if (select moenster from public.aftaler where id = r.aftale_id) = 'hver' and r.nye_uger < 40 then raise exception 'for få nye uger: %', r.nye_uger; end if;
    if (select moenster from public.aftaler where id = r.aftale_id) = 'valgte' and r.nye_uger <> 0 then raise exception 'valgte fik uger'; end if;
  end loop;
  if exists (select 1 from public.aftaler where titel like 'T29 %' and til_dato is not null) then raise exception 'ikke løbende'; end if;
  if exists (select 1 from public.aftaler_ved_aarsskifte() where kunde like 'T29 %') then raise exception 'stadig på listen'; end if;
end $$;
reset role;
rollback;
\echo 'AARSSKIFTE-TEST BESTÅET'
