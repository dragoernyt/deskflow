-- Trin 27: flere fyld-felter på side 2 og tekstens plads på siden
\set ON_ERROR_STOP 1
reset role;
begin;
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'layouter' limit 1), true);
set local role authenticated;
do $$ declare u uuid := (select id from public.udgaver where udgivelsesdato = '2027-01-06' limit 1); n int; begin
  n := public.saet_fyld_side2_felter(u, '[{"spalter": 2, "hoejde_mm": 6}, {"spalter": 4, "hoejde_mm": 130}]');
  if n <> 2 or (select count(*) from public.sideplan('2027-01-06', '2027-01-06') where fyld and sidenummer = 2) <> 2 then raise exception 'to felter: %', n; end if;
  -- Samme felter igen: intet ændres
  if public.saet_fyld_side2_felter(u, '[{"spalter": 4, "hoejde_mm": 130}, {"spalter": 2, "hoejde_mm": 6}]') <> 0 then raise exception 'ændrede uden grund'; end if;
  perform public.saet_fyld_side2_felter(u, '[{"spalter": 6, "hoejde_mm": 130}]');
  if (select count(*) from public.sideplan('2027-01-06', '2027-01-06') where fyld and spalter = 6 and hoejde_mm = 130) <> 1 or (select count(*) from public.aftaler where fyld) <> 1 then raise exception 'ét felt'; end if;
  perform public.saet_fyld_side2_felter(u, '[]');
  if exists (select 1 from public.aftaler where fyld) then raise exception 'ikke fjernet'; end if;
end $$;
reset role;
insert into public.tekster (publikation_id, titel, sideplads) values ((select id from public.publikationer where kode = 'dragoer-nyt'), 'T27', 'venstre');
do $$ begin
  begin insert into public.tekster (publikation_id, sideplads) values ((select id from public.publikationer where kode = 'dragoer-nyt'), 'midt'); raise exception 'midt tilladt';
  exception when check_violation then null; end;
end $$;
rollback;
\echo 'SIDE2-FELTER-TEST BESTÅET'
