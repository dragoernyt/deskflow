-- Fakturering. Køres efter trin8_test.sql.
\set ON_ERROR_STOP 1
reset role;
create temp table t9 as select
  (select id from public.publikationer where kode = 'dragoer-nyt') pub,
  (select id from public.placeringer where navn = 'Fri placering' limit 1) pl,
  (select bruger_id from public.bruger_roller where rolle = 'administrator' limit 1) admin,
  (select id from public.udgaver u where u.udgivelsesdato < current_date and not aflyst
     and publikation_id = (select id from public.publikationer where kode = 'dragoer-nyt') order by udgivelsesdato desc limit 1) udg;
-- sikr en udkommet udgave
insert into public.udgaver (publikation_id, udgivelsesdato) select pub, current_date - 3 from t9 where udg is null;
update t9 set udg = (select id from public.udgaver where publikation_id = t9.pub and udgivelsesdato < current_date and not aflyst order by udgivelsesdato desc limit 1);
insert into public.priser (placering_id, mm_pris, gyldig_fra) select pl, 4.50, '2020-01-01' from t9 on conflict do nothing;
insert into public.kunder (navn, kategori, faktureringsinterval) values ('Fakt A', 'erhverv', 'maaned'), ('Fakt B', 'erhverv', 'maaned'), ('Fakt Uge', 'erhverv', 'uge');
grant select on t9 to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub', (select admin::text from t9), false);
do $$
declare t record; a uuid; a2 uuid; a3 uuid; i uuid; d date; n int; k uuid; kb uuid; ku uuid; w uuid; v_tekst text;
begin
  select * into t from t9;
  select udgivelsesdato into d from public.udgaver where id = t.udg;
  select id into k from public.kunder where navn = 'Fakt A'; select id into kb from public.kunder where navn = 'Fakt B'; select id into ku from public.kunder where navn = 'Fakt Uge';
  -- Almindelig annonce 2 × 200 mm = 1.800 kr.
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
    values (k, t.pub, 'Print', d, d, 2, 200, t.pl) returning id into a;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id, sidenummer) values (a, t.udg, 2, 200, t.pl, 5) returning id into i;
  -- Delt regning 60/40 med Fakt B
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
    values (k, t.pub, 'Delt', d, d, 2, 125, t.pl) returning id into a2;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values (a2, t.udg, 2, 125, t.pl);
  perform public.gem_fordeling(null, a2, jsonb_build_array(jsonb_build_object('betaler_kunde_id', k, 'procent', 60.01), jsonb_build_object('betaler_kunde_id', kb, 'procent', 39.99)));
  -- Egenannonce: ingen linje
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id, egenannonce)
    values (k, t.pub, 'Egen', d, d, 1, 50, t.pl, true) returning id into a3;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values (a3, t.udg, 1, 50, t.pl);
  -- Onlinelinje ved start i perioden og en inkluderet (ingen linje)
  insert into public.aftale_produkter (aftale_id, medie_id, fra, til, prismodel, periodetype, pris)
    select a, id, d, d + 27, 'periode', 'uge', 250 from public.medier where navn = 'dragoer-nyt.dk';
  insert into public.aftale_produkter (aftale_id, medie_id, fra, til, prismodel, listevaerdi)
    select a, id, d, d + 27, 'inkluderet', 500 from public.medier where navn = 'Facebook · Dragør Nyt';
  -- Ugekunde
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
    values (ku, t.pub, 'Uge', d, d, 1, 100, t.pl) returning id into w;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values (w, t.udg, 1, 100, t.pl);

  n := public.lav_fakturakladder(d - 1, d + 1, '{maaned}', d + 1);
  assert n = 2, 'to kladder (Fakt A og Fakt B), ugekunden er ikke med: ' || n;
  assert (select count(*) from public.faktura_linjer l join public.faktura_kladder f on f.id = l.kladde_id where f.modtager_kunde_id = k) = 3, 'A: print, delt andel og online';
  select l.tekst into v_tekst from public.faktura_linjer l where l.indrykning_id = i;
  assert v_tekst like 'Dragør Nyt uge % · 2 × 200 mm · side 5 (Fri placering) · %-01', 'linjetekst: ' || v_tekst;
  assert (select stykpris = 1800 and beloeb = 1800 and rabat_pct = 0 from public.faktura_linjer where indrykning_id = i), 'frosset pris 1.800';
  -- delingen: 1.125 kr. → B 39,99 % = 449,89 · A får resten 675,11
  assert (select beloeb from public.faktura_linjer l join public.faktura_kladder f on f.id = l.kladde_id where f.modtager_kunde_id = kb) = 449.89, 'B andel';
  assert (select beloeb from public.faktura_linjer l join public.faktura_kladder f on f.id = l.kladde_id
           where f.modtager_kunde_id = k and l.aftale_id = a2) = 675.11, 'A får resten (øre)';
  assert (select antal = 4 and stykpris = 250 and beloeb = 1000 from public.faktura_linjer where produkttype = 'online'), 'online 4 uger à 250';
  assert not exists (select 1 from public.faktura_linjer where aftale_id = a3), 'egenannonce faktureres ikke';
  assert not exists (select 1 from public.faktura_linjer where produkttype = 'some'), 'inkluderet faktureres ikke';
  assert (select fakturadato from public.faktura_kladder limit 1) = d + 1, 'fakturadato';
  -- igen: ingen dubletter
  assert public.lav_fakturakladder(d - 1, d + 1, '{maaned}') = 0, 'ingen dubletter ved ny kørsel';
  -- ugekunden for sig
  assert public.lav_fakturakladder(d - 1, d + 1, '{uge}') = 1, 'ugekunde';
  -- en slettet kladde frigiver linjerne
  delete from public.faktura_kladder where modtager_kunde_id = kb;
  assert public.lav_fakturakladder(d - 1, d + 1, '{maaned}') = 1, 'slettet kladde kan laves igen';
  -- kladde_data til serveren
  assert (select jsonb_array_length(public.kladde_data(f.id) -> 'linjer') from public.faktura_kladder f where modtager_kunde_id = k) = 3, 'kladde_data';
  perform public.kladde_status((select id from public.faktura_kladder where modtager_kunde_id = k), 'sendt', 1234);
  assert (select status = 'sendt' and economic_nr = 1234 from public.faktura_kladder where modtager_kunde_id = k), 'sendt';
  -- sendt kladde kan ikke slettes
  delete from public.faktura_kladder where modtager_kunde_id = k;
  assert exists (select 1 from public.faktura_kladder where modtager_kunde_id = k), 'sendt kladde slettes ikke';
end $$;
-- Gebyr (slået fra som standard) kan slås til
reset role;
update public.indstillinger set vaerdi = jsonb_set(vaerdi, '{gebyr}', '{"aktiv": true, "navn": "Faktureringsgebyr", "beloeb": 25}') where noegle = 'economic';
delete from public.faktura_kladder where status <> 'sendt';
set role authenticated;
do $$ begin
  perform public.lav_fakturakladder(current_date - 30, current_date, '{maaned,uge}');
  assert exists (select 1 from public.faktura_linjer where produkttype = 'gebyr' and beloeb = 25), 'gebyr på kladden';
end $$;
-- Ikke-administrator kan ikke lave kladder
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000008a1', false);
do $$ begin
  begin perform public.lav_fakturakladder(current_date - 30, current_date); assert false, 'kun admin'; exception when raise_exception then null; end;
  assert (select count(*) from public.faktura_kladder) = 0, 'moderator ser ingen kladder';
end $$;
reset role;
update public.indstillinger set vaerdi = jsonb_set(vaerdi, '{gebyr,aktiv}', 'false') where noegle = 'economic';
select 'FAKTURERING-TEST BESTÅET' as resultat;
