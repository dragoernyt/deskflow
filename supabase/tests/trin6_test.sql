-- Fyld side 2. Køres efter trin5_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'administrator' limit 1), false);
create temp table fu as select u.id from public.udgaver u join public.publikationer p on p.id = u.publikation_id
  where p.kode = 'dragoer-nyt' and not u.aflyst and u.udgivelsesdato > current_date + 10 order by u.udgivelsesdato limit 1;
do $$
declare a uuid; b uuid; n int;
begin
  a := public.saet_fyld_side2((select id from fu), 3, 128);
  assert a is not null, 'fyld oprettet';
  assert (select fyld and egenannonce and titel = 'Fyld side 2' from public.aftaler where id = a), 'fyld er egenannonce';
  assert (select k.navn from public.aftaler x join public.kunder k on k.id = x.kunde_id where x.id = a) = 'Dragør Nyt', 'kunde Dragør Nyt';
  assert (select spalter = 3 and hoejde_mm = 128 and sidenummer = 2 from public.indrykninger where aftale_id = a), 'indrykning på side 2';
  b := public.saet_fyld_side2((select id from fu), 5, 100);
  assert a = b, 'samme fyldannonce genbruges';
  assert (select spalter = 5 and hoejde_mm = 100 from public.indrykninger where aftale_id = a), 'fyld opdateret';
  assert (select count(*) from public.kunder where navn = 'Dragør Nyt') = 1, 'kun én kunde Dragør Nyt';
  perform public.saet_fyld_side2((select id from fu), 0, 0);
  assert not exists (select 1 from public.aftaler where id = a), 'fyld fjernet';
  -- uden adgang
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000ff', false);
  begin
    perform public.saet_fyld_side2((select id from fu), 2, 50);
    assert false, 'skulle afvises';
  exception when others then
    if sqlerrm not like '%Ingen adgang%' then raise; end if;
  end;
end $$;
select 'FYLD SIDE 2-TEST BESTÅET' as resultat;
