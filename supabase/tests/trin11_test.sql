-- Prisændring og varsling. Køres efter trin10_test.sql.
\set ON_ERROR_STOP 1
reset role;
create temp table t11 as select
  (select bruger_id from public.bruger_roller where rolle = 'administrator' limit 1) admin,
  (select id from public.placeringer where navn = 'Fri placering' limit 1) pl;
insert into public.kunder (navn, kategori) values ('Fast Kunde', 'erhverv'), ('Løs Kunde', 'erhverv');
insert into public.kunde_rabatter (kunde_id, procent, gyldig_fra, betegnelse) select id, 10, current_date - 100, 'Årskunde' from public.kunder where navn = 'Fast Kunde';
grant select on t11 to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', (select admin::text from t11), false);
do $$
declare t record; pa uuid; fast uuid; loes uuid; d date := current_date + 60; gammel numeric; ny numeric; v date;
begin
  select * into t from t11;
  select id into fast from public.kunder where navn = 'Fast Kunde'; select id into loes from public.kunder where navn = 'Løs Kunde';
  select mm_pris into gammel from public.mm_pris(t.pl, d);
  pa := public.opret_prisaendring('Prisstigning test', d, jsonb_build_array(jsonb_build_object('placering_id', t.pl, 'mm_pris', gammel + 1)), 30, 'Nye priser fra {dato}.');
  assert exists (select 1 from public.prisaendring_kunder where prisaendring_id = pa and kunde_id = fast), 'fast kunde på skemaet';
  assert not exists (select 1 from public.prisaendring_kunder where prisaendring_id = pa and kunde_id = loes), 'løs kunde ikke på skemaet';
  -- løs kunde og nye kunder får den nye pris fra datoen
  assert (select mm_pris from public.beregn_pris(t.pl, 1, 100, d, null, loes)) = gammel + 1, 'løs kunde: ny pris';
  assert (select mm_pris from public.beregn_pris(t.pl, 1, 100, d - 1, null, loes)) = gammel, 'før datoen: gammel pris';
  -- fast kunde holdes tilbage
  assert (select mm_pris from public.beregn_pris(t.pl, 1, 100, d + 10, null, fast)) = gammel, 'fast kunde beholder gammel pris';
  assert (select pris_kilde from public.beregn_pris(t.pl, 1, 100, d + 10, null, fast)) like '%gammel pris%', 'kilde fortæller det';
  -- varslet i dag: nye priser fra datoen (fristen 30 dage er overholdt)
  v := public.marker_varslet(pa, fast);
  assert v = d, 'implementeres fra prisændringens dato';
  assert (select mm_pris from public.beregn_pris(t.pl, 1, 100, d, null, fast)) = gammel + 1, 'fast kunde: ny pris efter varsling';
  -- varsles for sent: fristen skubber datoen
  update public.prisaendring_kunder set status = 'ikke_varslet', implementer_fra = null where kunde_id = fast;
  v := public.marker_varslet(pa, fast, d - 10);
  assert v = d + 20, 'for sen varsling: 30 dage efter';
  assert (select mm_pris from public.beregn_pris(t.pl, 1, 100, d + 5, null, fast)) = gammel, 'gammel pris til fristen';
  -- flag: fristen er om 30 dage (d - 30 = current_date + 30), så intet flag endnu
  update public.prisaendring_kunder set status = 'ikke_varslet', implementer_fra = null, varslet_dato = null where kunde_id = fast;
  assert not exists (select 1 from public.varslingsflag()), 'intet flag endnu';
  update public.prisaendringer set varslingsfrist = 55 where id = pa;   -- fristen er nu om 5 dage
  assert exists (select 1 from public.varslingsflag() where kunde_id = fast), 'flag 7 dage før fristen';
end $$;
-- Varsling med fakturaen
reset role;
do $$ declare fast uuid; u uuid; a uuid; pub uuid; pl uuid; d date; begin
  select id into fast from public.kunder where navn = 'Fast Kunde';
  select id into pub from public.publikationer where kode = 'dragoer-nyt'; select id into pl from public.placeringer where navn = 'Fri placering' limit 1;
  select id, udgivelsesdato into u, d from public.udgaver where publikation_id = pub and udgivelsesdato < current_date and not aflyst order by udgivelsesdato desc limit 1;
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id) values (fast, pub, 'Varsling', d, d, 1, 50, pl) returning id into a;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values (a, u, 1, 50, pl);
end $$;
set role authenticated;
do $$ declare k uuid; begin
  perform public.lav_fakturakladder(current_date - 30, current_date, '{uge,maaned,kvartal}');
  select id into k from public.faktura_kladder where modtager_kunde_id = (select id from public.kunder where navn = 'Fast Kunde');
  assert (select note from public.faktura_kladder where id = k) like 'Nye priser fra %', 'varslingstekst på fakturaen';
  assert (public.kladde_data(k) ->> 'note') like 'Nye priser fra %', 'noten sendes til e-conomic';
  perform public.kladde_status(k, 'sendt', 99);
  assert (select status = 'varslet' and varslet_via = 'faktura' from public.prisaendring_kunder where kunde_id = (select id from public.kunder where navn = 'Fast Kunde')), 'varslet via faktura';
end $$;
-- Sælger kan ikke oprette en prisændring
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'saelger' and bruger_id not in (select bruger_id from public.bruger_roller where rolle = 'administrator') limit 1), false);
do $$ begin begin perform public.opret_prisaendring('x', current_date + 10, '[]'); assert false, 'kun admin'; exception when raise_exception then null; end; end $$;
reset role;
select 'PRISÆNDRING-TEST BESTÅET' as resultat;
