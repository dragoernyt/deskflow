-- Trin 25: fyldannoncer og rubrikannoncer
\set ON_ERROR_STOP 1
reset role;
begin;
insert into public.kunder (navn, kategori) values ('T25 Køber A', 'privat'), ('T25 Køber B', 'erhverv');
update public.indstillinger set vaerdi = jsonb_set(vaerdi, '{pris_pr_linje}', '12.5') where noegle = 'rubrik';
insert into public.udgaver (publikation_id, udgivelsesdato) select id, '2026-12-09' from public.publikationer where kode = 'dragoer-nyt' on conflict do nothing;

select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'saelger' and bruger_id not in (select bruger_id from public.bruger_roller where rolle = 'administrator') limit 1), true);
set local role authenticated;
do $$
declare b record; s jsonb; v_udg uuid; a1 uuid; a2 uuid; n int;
  hv uuid := (select id from public.placeringer where navn = 'Håndværkersiden' limit 1);
begin
  if public.rubrik_kunde() is null then raise exception 'ingen rubrikkunde'; end if;
  -- Fyldannonce hver uge på Håndværkersiden
  select * into b from public.ny_fyldannonce('Kategori: VVS', 2, 20, hv, '2027-01-06', 'hver', 10);
  if b.uger <> 10 then raise exception 'fyld gav % uger', b.uger; end if;
  if not exists (select 1 from public.aftaler a join public.kunder k on k.id = a.kunde_id where a.id = b.aftale_id and a.fyldannonce and a.egenannonce and k.navn = 'Dragør Nyt') then
    raise exception 'fyldannoncen er ikke en egenannonce under Dragør Nyt'; end if;
  if (select count(*) from public.sideplan('2027-01-06', '2027-01-06') where fyldannonce) <> 1 then raise exception 'sideplan uden fyld'; end if;

  -- Rubrikannoncer i avisen 2026-12-09
  select id into v_udg from public.udgaver where udgivelsesdato = '2026-12-09' and publikation_id = (select id from public.publikationer where kode = 'dragoer-nyt');
  a1 := public.rubrik_tilfoej(v_udg, (select id from public.kunder where navn = 'T25 Køber A'), 3, 'Sælges: cykel');
  a2 := public.rubrik_tilfoej(v_udg, (select id from public.kunder where navn = 'T25 Køber B'), 5, '');
  if (select pakkepris from public.aftale_oekonomi where aftale_id = a1) <> 37.5 then raise exception 'pris 3 linjer'; end if;
  perform public.rubrik_ret(a2, 4, 'Rettet');
  if (select pakkepris from public.aftale_oekonomi where aftale_id = a2) <> 50 then raise exception 'pris efter ret'; end if;
  s := public.rubrik_status(v_udg);
  if jsonb_array_length(s -> 'annoncer') <> 2 or s -> 'blok' <> 'null'::jsonb then raise exception 'status: %', s; end if;
  -- Ingen plads i avisen, før grafikeren har sat størrelsen
  if exists (select 1 from public.indrykninger where aftale_id in (a1, a2)) then raise exception 'køberne har fået uger'; end if;
  perform public.rubrik_stoerrelse(v_udg, 2, 60);
  if (select count(*) from public.sideplan('2026-12-09', '2026-12-09') where rubrik_blok and spalter = 2 and hoejde_mm = 60) <> 1 then raise exception 'rubrikken står ikke i avisen'; end if;
  perform public.rubrik_stoerrelse(v_udg, 3, 45);
  if (public.rubrik_status(v_udg) -> 'blok' ->> 'spalter')::int <> 3 then raise exception 'størrelse ikke rettet'; end if;
  begin perform public.rubrik_stoerrelse(v_udg, 9, 45); raise exception 'for bred tilladt';
  exception when others then if sqlerrm = 'for bred tilladt' then raise; end if; end;
end $$;
reset role;

-- Fakturering: én faktura pr. køber med linjer × pris
do $$
declare n int; s numeric;
begin
  perform set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'administrator' limit 1), true);
  set local role authenticated;
  perform public.lav_fakturakladder('2026-12-07', '2026-12-13', '{uge,maaned,kvartal}');
  select count(*), sum(l.beloeb) into n, s from public.faktura_linjer l join public.aftaler a on a.id = l.aftale_id where a.rubrik_linjer is not null;
  if n <> 2 or s <> 87.5 then raise exception 'faktura: % linjer, % kr.', n, s; end if;
  if (select count(distinct l.modtager) from public.faktura_linjer l join public.aftaler a on a.id = l.aftale_id where a.rubrik_linjer is not null) <> 2 then raise exception 'ikke én faktura pr. køber'; end if;
  begin perform public.rubrik_fjern((select id from public.aftaler where rubrik_linjer = 3)); raise exception 'fjernet efter faktura';
  exception when others then if sqlerrm = 'fjernet efter faktura' then raise; end if; end;
  reset role;
end $$;

-- Layouteren kan sætte størrelsen, men ikke tilføje købere
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'layouter' and bruger_id not in (select bruger_id from public.bruger_roller where rolle in ('administrator', 'saelger', 'redaktor')) limit 1), true);
set local role authenticated;
do $$
declare v_udg uuid := (select id from public.udgaver where udgivelsesdato = '2026-12-09' limit 1);
begin
  if current_setting('request.jwt.claim.sub', true) is null or current_setting('request.jwt.claim.sub', true) = '' then return; end if;
  perform public.rubrik_stoerrelse(v_udg, 2, 50);
  if (public.rubrik_status(v_udg) -> 'annoncer' -> 0 ->> 'pris') is not null then raise exception 'layouter ser pris'; end if;
  begin perform public.rubrik_tilfoej(v_udg, (select id from public.kunder where navn = 'T25 Køber A'), 1, ''); raise exception 'layouter tilføjede';
  exception when others then if sqlerrm = 'layouter tilføjede' then raise; end if; end;
end $$;
reset role;
rollback;
\echo 'FYLD-RUBRIK-TEST BESTÅET'
