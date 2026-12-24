-- Online og SoMe. Køres efter trin7_test.sql.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000008a1', 'mod@test.dk', '{"full_name":"Moderator"}'),
  ('00000000-0000-0000-0000-0000000008b1', 'graf@test.dk', '{"full_name":"Grafiker"}');
insert into public.bruger_roller (bruger_id, rolle) values
  ('00000000-0000-0000-0000-0000000008a1', 'moderator'), ('00000000-0000-0000-0000-0000000008b1', 'ekstern_grafiker');
create temp table t8 as select
  (select id from public.kunder order by kundenummer limit 1) k,
  (select id from public.publikationer where kode = 'dragoer-nyt') pub,
  (select id from public.placeringer where navn = 'Fri placering' limit 1) pl,
  (select id from public.medier where navn = 'dragoer-nyt.dk') web,
  (select id from public.medier where navn = 'Facebook · Dragør Nyt') fb,
  (select bruger_id from public.bruger_roller where rolle = 'administrator' limit 1) admin;
grant select on t8 to authenticated;
insert into public.online_placeringer (medie_id, navn, bredde_px, hoejde_px) select web, 'Topbanner', 930, 180 from t8;

set role authenticated;
select set_config('request.jwt.claim.sub', (select admin::text from t8), false);
do $$
declare a uuid; w uuid; f uuid; f2 uuid; n int; t record;
begin
  select * into t from t8;
  insert into public.aftaler (kunde_id, publikation_id, titel, print, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
    values (t.k, t.pub, 'Kun online', false, current_date, current_date + 60, 1, 10, t.pl) returning id into a;
  -- ny udgave giver ikke uger på en kun-online-aftale
  assert (select count(*) from public.indrykninger where aftale_id = a) = 0, 'ingen uger';
  insert into public.aftale_produkter (aftale_id, medie_id, fra, til, placering_id, prismodel, periodetype, pris)
    values (a, t.web, current_date + 5, current_date + 5 + 69, (select id from public.online_placeringer limit 1), 'periode', 'uge', 500) returning id into w;
  assert (select public.produkt_pris(p) from public.aftale_produkter p where id = w) = 5000, '10 uger à 500';
  assert public.antal_perioder('maaned', '2027-01-01', '2027-03-31') = 3, '3 måneder';
  assert public.antal_perioder('maaned', '2027-01-15', '2027-02-15') = 2, 'påbegyndt måned';
  assert public.antal_perioder('kvartal', '2027-01-01', '2027-12-31') = 4, '4 kvartaler';
  insert into public.aftale_produkter (aftale_id, medie_id, fra, til, antal_opslag, prismodel, pris)
    values (a, t.fb, current_date - 1, current_date + 5, 2, 'pakke', 1000) returning id into f;
  insert into public.aftale_produkter (aftale_id, medie_id, fra, til, prismodel, listevaerdi)
    values (a, t.fb, current_date - 10, current_date, 'inkluderet', 800) returning id into f2;
  assert (select public.produkt_pris(p) from public.aftale_produkter p where id = f2) = 0, 'inkluderet = 0';
end $$;

-- Grafiker: ser onlinelinjen, deadline 3 arbejdsdage før, kan sætte status, ser ikke aftaler eller priser
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000008b1', false);
do $$ declare g record; begin
  select * into g from public.grafikerliste() limit 1;
  assert g.hjemmeside = 'dragoer-nyt.dk' and g.placering = 'Topbanner' and g.bredde_px = 930, 'grafikerliste';
  assert g.deadline < g.fra and extract(isodow from g.deadline) < 6, 'deadline på en hverdag før fra';
  assert (select count(*) from public.aftale_produkter) = 0, 'grafiker ser ikke linjer/priser direkte';
  assert (select count(*) from public.aftaler) = 0, 'grafiker ser ikke aftaler';
  perform public.saet_online_status(g.id, 'kunde_godkendt');
  assert (select status from public.grafikerliste() limit 1) = 'kunde_godkendt', 'status sat';
  begin perform public.rettighedsskema(); assert false, 'grafiker har ikke skemaet'; exception when raise_exception then null; end;
end $$;

-- Moderator: skemaet, opslag lavet, flag og kvittering
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000008a1', false);
do $$ declare r record; begin
  assert (select count(*) from public.rettighedsskema()) = 2, 'to aktive SoMe-linjer (pakke og inkluderet, der udløber i dag)';
  assert (select count(*) from public.aftaler) = 0, 'moderator ser ikke aftaler';
  select * into r from public.rettighedsskema() where antal_opslag = 2;
  assert public.opslag_lavet(r.id) = 1 and public.opslag_lavet(r.id) = 2, 'tæller op';
  begin perform public.opslag_lavet(r.id); assert false, 'opbrugt'; exception when raise_exception then null; end;
  assert exists (select 1 from public.some_flag() where type = 'opbrugt'), 'flag: pakke opbrugt';
  assert exists (select 1 from public.some_flag() where type = 'gul' and produkt_id = r.id), 'gult flag 5 dage før';
  assert exists (select 1 from public.some_flag() where type = 'roed'), 'rødt flag på til-datoen';
  perform public.kvitter_some_flag((select produkt_id from public.some_flag() where type = 'roed' limit 1), 'roed');
  assert not exists (select 1 from public.some_flag() where type = 'roed'), 'kvitteret';
end $$;
-- Dagen efter til-datoen er rækken væk, men et ukvitteret flag ligger stadig
reset role;
update public.aftale_produkter set fra = current_date - 10, til = current_date - 1 where antal_opslag = 2;
delete from public.some_flag_kvittering;
set role authenticated;
do $$ begin
  assert (select count(*) from public.rettighedsskema()) = 1, 'udløbet række væk';
  assert (select count(*) from public.some_flag() where type = 'roed') = 2, 'røde flag ligger til kvittering';
end $$;
-- Forlængelse giver nyt flag og rækken tilbage
reset role;
insert into public.some_flag_kvittering (produkt_id, type, til, kvitteret_af) select id, 'roed', til, null from public.aftale_produkter where antal_opslag = 2;
update public.aftale_produkter set til = current_date + 3, antal_opslag = 5 where antal_opslag = 2;
set role authenticated;
do $$ begin
  assert (select count(*) from public.rettighedsskema()) = 2, 'forlænget række er tilbage';
  assert exists (select 1 from public.some_flag() where type = 'gul'), 'nyt gult flag efter forlængelse';
end $$;
reset role;
select 'ONLINE OG SOME-TEST BESTÅET' as resultat;
