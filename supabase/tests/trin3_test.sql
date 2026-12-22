-- Prisberegning. Køres efter trin2b_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
create or replace function pg_temp.pl(n text) returns uuid language sql as $$ select id from public.placeringer where navn = n $$;

-- Testpriser (opdigtede, Thomas lægger de rigtige ind)
insert into public.priser (placering_id, mm_pris) values
  (pg_temp.pl('Fri placering'), 4.50), (pg_temp.pl('Højreside'), 5.50), (pg_temp.pl('Forside'), 9.00),
  (pg_temp.pl('Side 2'), 7.00), (pg_temp.pl('Side 3'), 6.50), (pg_temp.pl('Bagside'), 8.00);

-- Kontroleksempler fra annoncesystem.dk (uden rabat): 2 × 200 mm = 1.800 kr., 2 × 125 mm = 1.125 kr.
do $$ declare r record; begin
  select * into r from public.beregn_pris(pg_temp.pl('Fri placering'), 2, 200, '2027-01-06', null, null, 0);
  assert r.brutto = 1800.00 and r.netto = 1800.00, 'kontrol 2x200: ' || r.netto;
  select * into r from public.beregn_pris(pg_temp.pl('Fri placering'), 2, 125, '2027-01-06', null, null, 0);
  assert r.netto = 1125.00, 'kontrol 2x125: ' || r.netto;
  assert r.kvantum_rabat = 0, 'lille annonce: ingen kvantumrabat';
end $$;

-- Navngivne sider følger deres prisklasse; særpris overtager
do $$ declare r record; begin
  select * into r from public.beregn_pris(pg_temp.pl('Kommunesiden'), 2, 100, '2027-01-06', null, null, 0);
  assert r.mm_pris = 4.50 and r.pris_kilde = 'Fri placering', 'Kommunesiden følger fri: ' || r.pris_kilde;
  select * into r from public.beregn_pris(pg_temp.pl('Kirkesiden'), 2, 100, '2027-01-06', null, null, 0);
  assert r.mm_pris = 5.50, 'Kirkesiden følger højreside';
end $$;
insert into public.priser (placering_id, mm_pris) values (pg_temp.pl('Kirkesiden'), 3.00);
do $$ declare r record; begin
  select * into r from public.beregn_pris(pg_temp.pl('Kirkesiden'), 2, 100, '2027-01-06', null, null, 0);
  assert r.mm_pris = 3.00 and r.pris_kilde = 'Kirkesiden', 'særpris Kirkesiden';
end $$;

-- Kvantumrabat efter andel af siden (8 × 516 = 4128 spaltemm)
do $$ declare r record; begin
  select * into r from public.beregn_pris(pg_temp.pl('Højreside'), 8, 516, '2027-01-06', null, null, 0);
  assert r.andel_af_side = 100 and r.kvantum_rabat = 25 and r.kvantum_navn = 'Hel side', 'helside 25 %';
  assert r.brutto = 22704.00 and r.netto = 17028.00, 'helside netto: ' || r.netto;
  select * into r from public.beregn_pris(pg_temp.pl('Højreside'), 4, 516, '2027-01-06', null, null, 0);
  assert r.kvantum_rabat = 15, 'halv side 15 %';
  select * into r from public.beregn_pris(pg_temp.pl('Højreside'), 5, 516, '2027-01-06', null, null, 0);
  assert r.andel_af_side = 62.5 and r.kvantum_rabat = 15, '62,5 % = halvside-rabat';
  select * into r from public.beregn_pris(pg_temp.pl('Højreside'), 4, 258, '2027-01-06', null, null, 0);
  assert r.kvantum_rabat = 10, 'kvart side 10 %';
  select * into r from public.beregn_pris(pg_temp.pl('Højreside'), 4, 257, '2027-01-06', null, null, 0);
  assert r.kvantum_rabat = 0, 'lige under kvart: 0 %';
end $$;

-- Kombination med kundens rabat: helside 10.000 kr. (mm-pris så brutto = 10.000), 20 % kunderabat
insert into public.priser (placering_id, mm_pris, gyldig_fra) values (pg_temp.pl('Bagside'), round(10000.0/4128, 2), '2027-02-01');
do $$ declare r record; b numeric; begin
  select * into r from public.beregn_pris(pg_temp.pl('Bagside'), 8, 516, '2027-02-03', null, null, 20);
  b := r.brutto;
  assert r.samlet_rabat = 45 and r.netto = round(b * 0.55, 2), 'sum: 45 % (' || r.samlet_rabat || ')';
end $$;
update public.prisindstillinger set rabat_kombination = 'efter_hinanden';
do $$ declare r record; begin
  select * into r from public.beregn_pris(pg_temp.pl('Bagside'), 8, 516, '2027-02-03', null, null, 20);
  assert r.samlet_rabat = 40, 'efter hinanden: 40 % (' || r.samlet_rabat || ')';
end $$;
update public.prisindstillinger set rabat_kombination = 'stoerste';
do $$ declare r record; begin
  select * into r from public.beregn_pris(pg_temp.pl('Bagside'), 8, 516, '2027-02-03', null, null, 20);
  assert r.samlet_rabat = 25, 'største: 25 %';
end $$;
update public.prisindstillinger set rabat_kombination = 'sum';
-- Aldrig over 100 %
do $$ declare r record; begin
  select * into r from public.beregn_pris(pg_temp.pl('Bagside'), 8, 516, '2027-02-03', null, null, 90);
  assert r.samlet_rabat = 100 and r.netto = 0, 'maks 100 %';
end $$;

-- Ny pris fra en dato slår ikke igennem før datoen
do $$ declare r record; begin
  select * into r from public.beregn_pris(pg_temp.pl('Bagside'), 1, 100, '2027-01-31', null, null, 0);
  assert r.mm_pris = 8.00, 'gammel pris før 1/2';
  select * into r from public.beregn_pris(pg_temp.pl('Bagside'), 1, 100, '2027-02-01', null, null, 0);
  assert r.mm_pris = round(10000.0/4128, 2), 'ny pris fra 1/2';
end $$;

-- Udgavepris: gælder alle placeringer i udgaven; placeringens særpris i udgaven går forud
insert into public.priser (udgave_id, mm_pris) select id, 6.00 from public.udgaver where udgivelsesdato = '2027-12-15';
do $$ declare r record; u uuid := (select id from public.udgaver where udgivelsesdato = '2027-12-15'); begin
  select * into r from public.beregn_pris(pg_temp.pl('Fri placering'), 1, 100, '2027-12-15', u, null, 0);
  assert r.mm_pris = 6.00 and r.pris_kilde = 'Udgavens pris', 'udgavepris';
end $$;
insert into public.priser (placering_id, udgave_id, mm_pris) select pg_temp.pl('Forside'), id, 12.00 from public.udgaver where udgivelsesdato = '2027-12-15';
do $$ declare r record; u uuid := (select id from public.udgaver where udgivelsesdato = '2027-12-15'); begin
  select * into r from public.beregn_pris(pg_temp.pl('Forside'), 1, 100, '2027-12-15', u, null, 0);
  assert r.mm_pris = 12.00, 'forside-særpris i udgaven';
  select * into r from public.beregn_pris(pg_temp.pl('Kommunesiden'), 1, 100, '2027-12-15', u, null, 0);
  assert r.mm_pris = 6.00, 'sidenavn i udgave med udgavepris';
end $$;

-- Kundens gældende rabat hentes automatisk
do $$ declare r record; k uuid := (select id from public.kunder where navn = 'Rabat Test'); begin
  select * into r from public.beregn_pris(pg_temp.pl('Fri placering'), 2, 100, '2027-02-15', null, k, null);
  assert r.kunde_rabat = 10, 'kunde med 6-trin: 10 % (' || r.kunde_rabat || ')';
end $$;

-- Fejl: for bred annonce, ingen pris
do $$ begin
  begin perform public.beregn_pris(pg_temp.pl('Fri placering'), 9, 100, '2027-01-06'); raise exception 'for bred accepteret';
  exception when raise_exception then if sqlerrm like 'for bred%' then raise; end if; end;
  begin perform public.beregn_pris(pg_temp.pl('Fri placering'), 1, 100, '1999-01-01'); raise exception 'pris uden pris';
  exception when raise_exception then if sqlerrm like 'pris uden%' then raise; end if; end;
end $$;

-- Sidenumre: 12 og 20 sider
do $$ begin
  assert public.sidenummer('fra_bagside', 3, 12) = 10 and public.sidenummer('fra_bagside', 3, 20) = 18, 'Kommunesiden';
  assert public.sidenummer('fra_bagside', 2, 12) = 11, 'Næstsidste';
  assert public.sidenummer('fra_bagside', 5, 12) = 8, 'Håndværkersiden';
  assert public.sidenummer('midt', 0, 12) = 6 and public.sidenummer('midt', 1, 12) = 7, 'Det sker / Kirkesiden';
  assert public.sidenummer('midt', 0, 20) = 10, 'Det sker ved 20 sider';
end $$;

-- Adgang: layouter ser placeringer, men ikke priser
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
do $$ begin
  assert (select count(*) from public.placeringer) = 11, 'layouter ser sidenavne';
  assert (select count(*) from public.priser) = 0, 'layouter ser ikke priser';
  assert (select count(*) from public.kvantumtrin) = 0, 'layouter ser ikke kvantumtrin';
end $$;
reset role;
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
do $$ declare r record; begin
  assert (select count(*) from public.priser) > 0, 'sælger ser priser';
  select * into r from public.beregn_pris(pg_temp.pl('Fri placering'), 2, 200, '2027-01-06', null, null, 0);
  assert r.netto = 1800, 'sælger kan beregne';
end $$;
update public.priser set mm_pris = 0;
update public.prisindstillinger set rabat_kombination = 'stoerste';
reset role;
do $$ begin
  assert (select min(mm_pris) from public.priser) > 0, 'sælger ændrede priser';
  assert (select rabat_kombination from public.prisindstillinger) = 'sum', 'sælger ændrede kombination';
end $$;
select 'PRIS-TESTS BESTÅET' as resultat;
