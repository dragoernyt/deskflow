-- Noter/flag, visninger, rabatforslag. Køres efter trin4_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
-- Visninger gemmes pr. bruger og logges ikke
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
update public.profiler set visninger = '{"aftaler.liste": {"kolonner": ["kunde","side"]}}' where id = auth.uid();
reset role;
do $$ begin
  assert (select visninger->'aftaler.liste'->'kolonner'->>1 from public.profiler where email='layout@test.dk') = 'side', 'visning gemt';
  assert (select count(*) from public.aktivitetslog where tabel='profiler' and raekke_id='00000000-0000-0000-0000-0000000000e1' and handling='aendret') = 0, 'visning ikke logget';
end $$;

-- Layouter (grafiker) kan sætte flag; det kommer i kundens journal; sælger løser det
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
insert into public.aftale_noter (aftale_id, type, overskrift, tekst)
  select id, 'flag', 'Mangler logo', 'Kunden har ikke sendt nyt logo' from public.aftaler where titel = 'Årsaftale';
do $$ begin
  assert (select count(*) from public.kunde_journal where tekst like '⚑ Aftale 70001: Mangler logo%') = 1, 'flag i journal';
end $$;
reset role;
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
update public.aftale_noter set loest = true where overskrift = 'Mangler logo';
do $$ begin
  assert (select loest_af from public.aftale_noter where overskrift='Mangler logo') = '00000000-0000-0000-0000-00000000000b', 'løst af sælger';
  assert (select loest_tid from public.aftale_noter where overskrift='Mangler logo') is not null, 'løst tidspunkt';
end $$;
reset role;
select pg_temp.som('00000000-0000-0000-0000-0000000000e4');
do $$ begin assert (select count(*) from public.aftale_noter) = 0, 'journalist ser noter'; end $$;
reset role;

-- Rabatforslag: ny kunde uden rabat, løbende uden slutdato → Årskunde
insert into public.kunder (navn) values ('Uden Rabat ApS');
insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id)
select k.id, p.id, 'Løbende uden rabat', 'loebende', '2027-01-01', 2, 100, pg_temp.pl('Højreside')
from public.kunder k, public.publikationer p where k.navn = 'Uden Rabat ApS' and p.kode = 'dragoer-nyt';
do $$ declare r record; begin
  select * into r from public.foreslaa_rabattrin((select id from public.aftaler where titel='Løbende uden rabat'));
  assert r.navn = 'Årskunde' and r.procent = 40, 'forslag årskunde: ' || coalesce(r.navn, 'intet');
end $$;
-- Kampagne med 7 annoncer inden for 6 mdr → 6 indrykninger (10 % eller 12 % fra 1/7)
insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id, moenster)
select k.id, p.id, 'Kampagne 7', 'kampagne', '2027-02-01', '2027-03-31', 2, 100, pg_temp.pl('Højreside'), 'hver'
from public.kunder k, public.publikationer p where k.navn = 'Uden Rabat ApS' and p.kode = 'dragoer-nyt';
update public.aftaler set til_dato = '2027-01-01', type = 'kampagne' where titel = 'Løbende uden rabat';
insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id)
select a.id, u.id, 2, 100, a.placering_id from public.aftaler a, public.udgaver u
where a.titel = 'Kampagne 7' and u.udgivelsesdato between '2027-02-01' and '2027-03-20' and not u.aflyst;
do $$ declare r record; begin
  select * into r from public.foreslaa_rabattrin((select id from public.aftaler where titel='Kampagne 7'));
  assert r.navn = '6 indrykninger' and r.antal >= 6, 'forslag 6-trin: ' || coalesce(r.navn, 'intet') || ' ' || coalesce(r.antal::text, '');
end $$;
-- Har kunden en lavere rabat, foreslås en opgradering; har den samme eller højere, foreslås intet
insert into public.kunde_rabatter (kunde_id, procent, gyldig_fra) select id, 5, '2027-01-01' from public.kunder where navn = 'Uden Rabat ApS';
do $$ declare r record; begin
  select * into r from public.foreslaa_rabattrin((select id from public.aftaler where titel='Kampagne 7'));
  assert r.navn = '6 indrykninger' and r.nuvaerende_procent = 5, 'opgradering fra 5 %: ' || coalesce(r.navn, 'intet');
end $$;
update public.kunde_rabatter set procent = 15 where kunde_id = (select id from public.kunder where navn = 'Uden Rabat ApS');
do $$ begin
  assert (select count(*) from public.foreslaa_rabattrin((select id from public.aftaler where titel='Kampagne 7'))) = 0, 'intet forslag når kunden har højere rabat';
end $$;
-- Næste annonce pr. kunde
do $$ begin
  assert (select naeste_annonce from public.kunder_annonceinfo() where kunde_id = (select id from public.kunder where navn='Uden Rabat ApS')) = '2027-02-03', 'næste annonce';
end $$;
-- Priser i perioden
do $$ begin
  assert (select count(*) from public.priser_i_periode('2027-02-01', '2027-02-07')) >= 1, 'priser i periode';
end $$;
select 'NOTE-, FLAG- OG FORSLAG-TESTS BESTÅET' as resultat;
