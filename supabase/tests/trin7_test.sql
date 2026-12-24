-- Arbejdskalender. Køres efter trin6_test.sql.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000007a1', 'ansat@test.dk', '{"full_name":"Ansat Test"}'),
  ('00000000-0000-0000-0000-0000000007c1', 'chef@test.dk', '{"full_name":"Chef Test"}'),
  ('00000000-0000-0000-0000-0000000007d1', 'loen@test.dk', '{"full_name":"Løn Test"}'),
  ('00000000-0000-0000-0000-0000000007e1', 'kollega@test.dk', '{"full_name":"Kollega Test"}');
insert into public.bruger_roller (bruger_id, rolle) values
  ('00000000-0000-0000-0000-0000000007a1', 'journalist'), ('00000000-0000-0000-0000-0000000007c1', 'chef'),
  ('00000000-0000-0000-0000-0000000007d1', 'loen'), ('00000000-0000-0000-0000-0000000007e1', 'journalist');
insert into public.arbejdstid_aftale (bruger_id, kontrakt_timer_uge, arbejdsdage, start_dato)
  values ('00000000-0000-0000-0000-0000000007a1', 30, '{1,2,3}', current_date - 14);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a1', false);
do $$
declare mangler int; m date := date_trunc('month', current_date - 40)::date;
begin
  mangler := (select count(*) from public.manglende_arbejdsdage());
  assert mangler between 4 and 8, 'mandag-onsdag de sidste to uger mangler: ' || mangler;
  insert into public.arbejdsperioder (dato, fra, til) select d, '08:00', '12:00' from public.manglende_arbejdsdage() d;
  insert into public.arbejdsperioder (dato, fra, til) values (current_date - 1, '15:00', '19:00');
  assert (select count(*) from public.manglende_arbejdsdage()) = 0, 'ingen mangler efter udfyldning';
  insert into public.fravaer (bruger_id, type, fra, til) values (auth.uid(), 'syg', m, m);
  insert into public.arbejdsperioder (dato, fra, til) values (m + 1, '09:00', '17:00');
  begin insert into public.arbejdsperioder (dato, fra, til) values (current_date, '12:00', '09:00'); assert false, 'til før fra';
  exception when check_violation then null; end;
end $$;

-- Kollega ser ikke ansattes tid eller sygdom
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007e1', false);
do $$ begin
  assert (select count(*) from public.arbejdsperioder) = 0, 'kollega ser ingen perioder';
  assert (select count(*) from public.fravaer where type = 'syg') = 0, 'kollega ser ikke sygdom';
  assert (select count(*) from public.arbejdstid_personer()) = 1, 'kollega ser kun sig selv';
end $$;

-- Løn ser alt, men kan ikke rette eller godkende
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007d1', false);
do $$ begin
  assert (select count(*) from public.arbejdsperioder) > 0, 'løn ser perioder';
  assert (select count(*) from public.fravaer where type = 'syg') = 1, 'løn ser sygdom';
  update public.arbejdsperioder set til = '23:00';
  assert not exists (select 1 from public.arbejdsperioder where til = '23:00'), 'løn kan ikke rette';
  begin insert into public.arbejdstid_godkendt (bruger_id, maaned) values ('00000000-0000-0000-0000-0000000007a1', date_trunc('month', current_date - 40)::date); assert false, 'løn kan ikke godkende';
  exception when insufficient_privilege then null; end;
end $$;

-- Chef godkender måneden, og så er den låst
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007c1', false);
insert into public.arbejdstid_godkendt (bruger_id, maaned) values ('00000000-0000-0000-0000-0000000007a1', date_trunc('month', current_date - 40)::date);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a1', false);
do $$ declare m date := date_trunc('month', current_date - 40)::date; begin
  begin insert into public.arbejdsperioder (dato, fra, til) values (m + 2, '08:00', '09:00'); assert false, 'låst måned';
  exception when raise_exception then null; end;
  begin delete from public.fravaer where type = 'syg'; assert false, 'låst fravær';
  exception when raise_exception then null; end;
  insert into public.arbejdsperioder (dato, fra, til) values (current_date, '08:00', '09:00');  -- denne måned er åben
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007c1', false);
delete from public.arbejdstid_godkendt where bruger_id = '00000000-0000-0000-0000-0000000007a1';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a1', false);
insert into public.arbejdsperioder (dato, fra, til) values (date_trunc('month', current_date - 40)::date + 2, '08:00', '09:00');
reset role;
select 'ARBEJDSKALENDER-TEST BESTÅET' as resultat;
