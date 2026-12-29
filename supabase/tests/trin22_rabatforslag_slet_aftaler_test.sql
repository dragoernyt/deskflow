-- Trin 22: rabatforslag efter mønster, ingen forslag på importerede aftaler, nye rabatter og slet aftaler
\set ON_ERROR_STOP 1
reset role;
begin;
create temp table t22 (navn text primary key, id uuid);
grant all on t22 to authenticated;
do $$
declare pub uuid := (select id from public.publikationer where kode = 'dragoer-nyt');
  plc uuid := (select id from public.placeringer order by navn limit 1); k uuid; a uuid;
begin
  insert into public.kunder (navn) values ('T22 Hver uge') returning id into k;
  insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id, moenster)
    values (k, pub, 'T22 hver', 'loebende', '2027-01-06', 2, 100, plc, 'hver') returning id into a; insert into t22 values ('hver', a);
  insert into public.kunder (navn) values ('T22 Hver anden') returning id into k; insert into t22 values ('k_ulige', k);
  insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id, moenster)
    values (k, pub, 'T22 ulige', 'loebende', '2027-01-06', 2, 100, plc, 'ulige') returning id into a; insert into t22 values ('ulige', a);
  insert into public.kunder (navn) values ('T22 Import') returning id into k;
  insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id, moenster, importeret_fra)
    values (k, pub, 'T22 import', 'loebende', '2027-01-06', 2, 100, plc, 'ulige', 'T22-1') returning id into a; insert into t22 values ('import', a);
  -- Ugerne (laves ellers af skærmen ved gem): alle udgaver i 2027, der passer med mønstret
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id)
    select x.id, u.id, x.spalter, x.hoejde_mm, x.placering_id from public.aftaler x join public.udgaver u on u.publikation_id = x.publikation_id
     where x.titel like 'T22 %' and u.udgivelsesdato between '2027-01-06' and '2027-12-31'
       and public.passer_moenster(x.moenster, x.fra_dato, u.udgivelsesdato);
end $$;

select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'saelger' and bruger_id not in (select bruger_id from public.bruger_roller where rolle = 'administrator') limit 1), true);
set local role authenticated;
do $$ declare r record; n int; begin
  select * into r from public.foreslaa_rabattrin((select id from t22 where navn = 'hver'));
  if r.navn <> 'Årskunde' or r.antal is null or r.antal < 50 then raise exception 'hver uge: % %', r.navn, r.antal; end if;
  select * into r from public.foreslaa_rabattrin((select id from t22 where navn = 'ulige'));
  if r.procent <> 30 or r.antal not between 26 and 27 then raise exception 'hver anden uge skal give 30 %%: % % %', r.navn, r.procent, r.antal; end if;
  -- Aftaler fra annoncesystemet får også forslag (ændret 30/12), tidligst fra i dag
  select * into r from public.foreslaa_rabattrin((select id from t22 where navn = 'import'));
  if r.procent <> 30 or r.gyldig_fra < current_date then raise exception 'importeret aftale: % %', r.procent, r.gyldig_fra; end if;

  -- Ny rabat vises på listen over nye rabatter
  insert into public.kunde_rabatter (kunde_id, trin_id, gyldig_fra, betegnelse)
    select (select id from t22 where navn = 'k_ulige'), id, '2027-01-06', navn from public.rabattrin where antal_indrykninger is null limit 1;
  select * into r from public.nye_rabatter(current_date) where kunde = 'T22 Hver anden';
  if r.procent <> 40 or r.moenstre <> 'ulige' or r.forslag_procent <> 30 then raise exception 'nye rabatter: %', r; end if;

  -- Sælger kan slette aftaler, også importerede
  select count(*) into n from public.slet_aftaler(array(select id from t22 where navn in ('ulige', 'import'))) where slettet;
  if n <> 2 then raise exception 'aftaler ikke slettet (%)', n; end if;
  if exists (select 1 from public.aftaler where titel in ('T22 ulige', 'T22 import')) then raise exception 'aftaler findes stadig'; end if;
end $$;
reset role;

-- Aftale med faktura kan ikke slettes
with f as (insert into public.faktura_kladder (noegle, periode_fra, periode_til, fakturadato, modtager_kunde_id)
  select 'T22', '2027-01-01', '2027-01-31', '2027-01-31', kunde_id from public.aftaler where titel = 'T22 hver' returning id)
insert into public.faktura_linjer (kladde_id, linjenr, kilde_noegle, modtager, produkttype, tekst, stykpris, beloeb, aftale_id)
select f.id, 1, 'T22', 'k:' || a.kunde_id, 'annonce', 'T22', 100, 100, a.id from f, public.aftaler a where a.titel = 'T22 hver';
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'administrator' limit 1), true);
set local role authenticated;
do $$ declare r record; begin
  select * into r from public.slet_aftaler(array[(select id from t22 where navn = 'hver')]);
  if r.slettet or r.grund <> 'Har fakturaer' then raise exception 'faktureret aftale blev slettet'; end if;
end $$;
reset role;

-- Layouter må ikke slette
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'layouter' and bruger_id not in (select bruger_id from public.bruger_roller where rolle in ('administrator', 'saelger', 'redaktor')) limit 1), true);
set local role authenticated;
do $$ begin
  begin perform public.slet_aftaler(array[(select id from t22 where navn = 'hver')]); raise exception 'layouter kunne slette';
  exception when others then if sqlerrm = 'layouter kunne slette' then raise; end if; end;
end $$;
reset role;
rollback;
select 'RABATFORSLAG-SLET-AFTALER-TEST BESTÅET';
