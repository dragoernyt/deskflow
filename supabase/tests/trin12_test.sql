-- Sovende kunder. Køres efter trin11_test.sql.
\set ON_ERROR_STOP 1
reset role;
do $$ declare k uuid; k2 uuid; k3 uuid; pub uuid; pl uuid; u uuid; a uuid; begin
  select id into pub from public.publikationer where kode = 'dragoer-nyt'; select id into pl from public.placeringer where navn = 'Fri placering' limit 1;
  insert into public.kunder (navn) values ('Sover') returning id into k;
  insert into public.kunder (navn) values ('Vågen') returning id into k2;
  insert into public.kunder (navn) values ('Online sidst') returning id into k3;
  insert into public.udgaver (publikation_id, udgivelsesdato) values (pub, current_date - 300) on conflict do nothing;
  select id into u from public.udgaver where publikation_id = pub and udgivelsesdato = current_date - 300;
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id) values (k, pub, 'Gammel', current_date - 300, current_date - 300, 2, 100, pl) returning id into a;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values (a, u, 2, 100, pl);
  -- Vågen: gammel annonce, men booket fremover
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id) values (k2, pub, 'Gammel', current_date - 300, current_date - 300, 1, 50, pl) returning id into a;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values (a, u, 1, 50, pl);
  insert into public.aftale_produkter (aftale_id, medie_id, fra, til) select a, id, current_date + 20, current_date + 40 from public.medier where navn = 'dragoer-nyt.dk';
  -- Online sidst: gammel print, men en onlinelinje, der sluttede for 2 måneder siden → ikke sovende
  insert into public.aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id) values (k3, pub, 'Gammel', current_date - 300, current_date - 300, 1, 50, pl) returning id into a;
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values (a, u, 1, 50, pl);
  insert into public.aftale_produkter (aftale_id, medie_id, fra, til) select a, id, current_date - 100, current_date - 60 from public.medier where navn = 'Facebook · Dragør Nyt';
end $$;
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'administrator' limit 1), false);
set role authenticated;
do $$ begin
  perform public.opdater_sovende();
  assert exists (select 1 from public.sovende_kunder() where navn = 'Sover'), 'Sover er sovende';
  assert not exists (select 1 from public.sovende_kunder() where navn = 'Vågen'), 'booket fremover er ikke sovende';
  assert not exists (select 1 from public.sovende_kunder() where navn = 'Online sidst'), 'online tæller som aktivitet';
  assert (select salgsstatus from public.kunde_salg where kunde_id = (select id from public.kunder where navn = 'Sover')) = 'emne', 'på salgslisten som emne';
  assert (select sidste_annonce from public.sovende_kunder() where navn = 'Sover') like '2 × 100 mm · Fri placering%', 'sidste annonce';
  assert (select omsaetning_sidste_aar from public.sovende_kunder() where navn = 'Sover') >= 0, 'omsætning sidste år';
  -- flaget (ingen sælger → administrator)
  assert exists (select 1 from public.sovende_flag() where navn = 'Sover'), 'flag';
  perform public.sovende_set((select id from public.kunder where navn = 'Sover'));
  assert not exists (select 1 from public.sovende_flag() where navn = 'Sover'), 'flag set';
end $$;
-- Vågner, når der bookes igen
reset role;
insert into public.aftale_produkter (aftale_id, medie_id, fra, til)
  select a.id, m.id, current_date + 5, current_date + 30 from public.aftaler a, public.medier m where a.kunde_id = (select id from public.kunder where navn = 'Sover') and m.navn = 'dragoer-nyt.dk';
set role authenticated;
do $$ begin
  perform public.opdater_sovende();
  assert not exists (select 1 from public.sovende_kunder() where navn = 'Sover'), 'vågnet igen';
end $$;
reset role;
select 'SOVENDE KUNDER-TEST BESTÅET' as resultat;
