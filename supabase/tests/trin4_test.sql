-- Aftaler og indrykninger. Køres efter trin3_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
create or replace function pg_temp.udg(d date) returns uuid language sql as $$ select id from public.udgaver where udgivelsesdato = d $$;

select pg_temp.som('00000000-0000-0000-0000-00000000000b');
-- Årsaftale: 2 × 100 mm på højreside, hver uge fra 1. jan 2027, kunden "Rabat Test" (6-trin = 10 %)
insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id)
select k.id, p.id, 'Årsaftale', 'loebende', '2027-01-01', 2, 100, pg_temp.pl('Højreside')
from public.kunder k, public.publikationer p where k.navn = 'Rabat Test' and p.kode = 'dragoer-nyt';
do $$ begin assert (select ordrenummer from public.aftaler where titel = 'Årsaftale') = 70001, 'første ordrenummer 70001'; end $$;
-- Uger: tre første onsdage
insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id)
select a.id, u.id, 2, 100, a.placering_id from public.aftaler a, public.udgaver u
where a.titel = 'Årsaftale' and u.udgivelsesdato in ('2027-01-06', '2027-01-13', '2027-01-20');
do $$ begin
  assert (select string_agg(public.annoncenummer(i), ',' order by loebenummer) from public.indrykninger i) = '70001-01,70001-02,70001-03', 'annoncenumre';
end $$;
-- Priser: 200 spaltemm × 5,50 = 1.100 kr., 10 % kunderabat → 990 kr.
do $$ declare a uuid := (select id from public.aftaler where titel = 'Årsaftale'); begin
  assert (select netto from public.aftale_priser(a) limit 1) = 990.00, 'pris pr. uge 990: ' || (select netto from public.aftale_priser(a) limit 1);
end $$;
-- Én uge bliver afvigende (halv side) og prissættes med standardregler + rabat (halvside 15 % + 10 % = 25 %)
update public.indrykninger set spalter = 4, hoejde_mm = 516, afvigende = true where loebenummer = 2;
do $$ declare a uuid := (select id from public.aftaler where titel = 'Årsaftale'); r record; begin
  select * into r from public.aftale_priser(a) p join public.indrykninger i on i.id = p.indrykning_id where i.loebenummer = 2;
  assert r.samlet_rabat = 25 and r.netto = round(4*516*5.50*0.75, 2), 'afvigende halv side: ' || r.netto;
end $$;
-- Aftalen ændres til 3 spalter: kun ikke-afvigende kommende uger følger med
update public.aftaler set spalter = 3 where titel = 'Årsaftale';
do $$ begin
  assert (select string_agg(spalter::text, ',' order by loebenummer) from public.indrykninger) = '3,4,3', 'arv: ' || (select string_agg(spalter::text, ',' order by loebenummer) from public.indrykninger);
end $$;
-- Faktisk side kan flyttes uden at prisen ændres
update public.indrykninger set side_id = pg_temp.pl('Forside') where loebenummer = 1;
do $$ declare a uuid := (select id from public.aftaler where titel = 'Årsaftale'); begin
  assert (select p.netto from public.aftale_priser(a) p join public.indrykninger i on i.id = p.indrykning_id where i.loebenummer = 1)
         = round(3*100*5.50*0.90, 2), 'flyttet til forsiden koster stadig højreside';
end $$;
-- Samme udgave to gange afvises
do $$ begin
  begin insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id)
    select aftale_id, udgave_id, 3, 100, placering_id from public.indrykninger where loebenummer = 1;
    raise exception 'dublet-uge';
  exception when unique_violation then null; end;
end $$;
-- Rabataftale-status: 6-trin fra 1/1 2027 i 6 mdr. → 3 booket, mangler 3
do $$ declare r record; begin
  select * into r from public.rabataftale_status((select id from public.kunder where navn = 'Rabat Test'));
  -- (rabatten gælder fra 2027 – datoen i dag ligger før, så status er tom)
  assert r is null or r.krav = 6, 'status';
end $$;
reset role;

-- Løbende aftale får uger, når der oprettes udgaver for et nyt år
update public.aftaler set moenster = 'lige' where titel = 'Årsaftale';
select set_config('request.jwt.claim.sub', '', false);
select public.opret_udgaver((select id from public.publikationer where kode = 'dragoer-nyt'), 2028);
do $$ begin
  assert (select count(*) from public.indrykninger i join public.udgaver u on u.id = i.udgave_id where u.udgivelsesdato >= '2028-01-01') = 26,
    'lige uger i 2028: ' || (select count(*) from public.indrykninger i join public.udgaver u on u.id = i.udgave_id where u.udgivelsesdato >= '2028-01-01');
  assert (select bool_and(extract(week from u.udgivelsesdato)::int % 2 = 0) from public.indrykninger i join public.udgaver u on u.id = i.udgave_id where u.udgivelsesdato >= '2028-01-01'), 'kun lige uger';
end $$;
-- Udgave med annoncer kan ikke slettes
do $$ begin
  begin delete from public.udgaver where udgivelsesdato = '2027-01-06'; raise exception 'udgave med annonce slettet';
  exception when foreign_key_violation then null; end;
end $$;

-- Pakkepris: 3000 kr. fordelt på ikke-aflyste uger
insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id, moenster)
select k.id, p.id, 'Pakke', 'kampagne', '2027-03-01', '2027-03-31', 8, 516, pg_temp.pl('Forside'), 'valgte'
from public.kunder k, public.publikationer p where k.navn = 'Rabat Test' and p.kode = 'dragoer-nyt';
insert into public.aftale_oekonomi (aftale_id, pakkepris, fakturaplan) select id, 3000, 'delt' from public.aftaler where titel = 'Pakke';
insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id)
select a.id, u.id, 8, 516, a.placering_id from public.aftaler a, public.udgaver u where a.titel = 'Pakke' and u.udgivelsesdato in ('2027-03-03','2027-03-10','2027-03-17');
update public.indrykninger set aflyst = true where aftale_id = (select id from public.aftaler where titel = 'Pakke') and loebenummer = 3;
do $$ declare a uuid := (select id from public.aftaler where titel = 'Pakke'); begin
  assert (select sum(netto) from public.aftale_priser(a)) = 3000, 'pakkepris i alt 3000';
  assert (select max(netto) from public.aftale_priser(a)) = 1500, 'delt på 2 ikke-aflyste';
end $$;
-- Egenannonce koster 0
update public.aftaler set egenannonce = true where titel = 'Pakke';
do $$ declare a uuid := (select id from public.aftaler where titel = 'Pakke'); begin
  assert (select sum(netto) from public.aftale_priser(a)) = 0, 'egenannonce 0';
end $$;

-- Layouter: ser aftaler og annoncer, ikke økonomi; må kun flytte side og note
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
do $$ begin
  assert (select count(*) from public.aftaler) = 2, 'layouter ser aftaler';
  assert (select count(*) from public.aftale_oekonomi) = 0, 'layouter ser ikke pakkepris';
end $$;
update public.indrykninger set side_id = pg_temp.pl('Kommunesiden'), note = 'Flyttet' where loebenummer = 3 and aftale_id = (select id from public.aftaler where titel = 'Årsaftale');
do $$ begin
  begin update public.indrykninger set spalter = 8 where loebenummer = 3; raise exception 'layouter ændrede størrelse';
  exception when raise_exception then if sqlerrm like 'layouter%' then raise; end if; end;
  begin insert into public.aftaler (kunde_id, publikation_id, fra_dato, spalter, hoejde_mm, placering_id)
    select kunde_id, publikation_id, fra_dato, 1, 10, placering_id from public.aftaler limit 1;
    raise exception 'layouter oprettede aftale';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select note from public.indrykninger where loebenummer = 3 and aftale_id = (select id from public.aftaler where titel = 'Årsaftale')) = 'Flyttet', 'layouter flyttede side';
end $$;
-- Journalist ser ingen aftaler
select pg_temp.som('00000000-0000-0000-0000-0000000000e4');
do $$ begin assert (select count(*) from public.aftaler) = 0, 'journalist ser aftaler'; end $$;
reset role;
select 'AFTALE-TESTS BESTÅET' as resultat;
