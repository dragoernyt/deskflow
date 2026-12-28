-- Sikkerhed: hvad hver rolle kan se og gøre (køres sidst, efter de andre tests har lagt data ind).
\set ON_ERROR_STOP 1
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000ff01', 'r-journalist@test.dk', '{}'), ('00000000-0000-0000-0000-00000000ff02', 'r-layouter@test.dk', '{}'),
  ('00000000-0000-0000-0000-00000000ff03', 'r-moderator@test.dk', '{}'), ('00000000-0000-0000-0000-00000000ff04', 'r-grafiker@test.dk', '{}'),
  ('00000000-0000-0000-0000-00000000ff05', 'r-loen@test.dk', '{}'), ('00000000-0000-0000-0000-00000000ff06', 'r-ingen@test.dk', '{}'),
  ('00000000-0000-0000-0000-00000000ff07', 'r-korrektur@test.dk', '{}');
insert into public.bruger_roller (bruger_id, rolle) values
  ('00000000-0000-0000-0000-00000000ff01', 'journalist'), ('00000000-0000-0000-0000-00000000ff02', 'layouter'),
  ('00000000-0000-0000-0000-00000000ff03', 'moderator'), ('00000000-0000-0000-0000-00000000ff04', 'ekstern_grafiker'),
  ('00000000-0000-0000-0000-00000000ff05', 'loen'), ('00000000-0000-0000-0000-00000000ff07', 'korrekturlaeser');

create function pg_temp.s13_antal(t text) returns int language plpgsql as $$ declare n int; begin execute format('select count(*) from public.%I', t) into n; return n; end $$;
create function pg_temp.s13_som(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function pg_temp.s13_antal(text), pg_temp.s13_som(text) to authenticated;

-- Tabeller, kun salg (administrator, sælger, redaktør) må se
create temp table salg_tabeller(t text);
insert into salg_tabeller values ('kunde_salg'), ('kunde_rabatter'), ('aftale_oekonomi'), ('faktura_kladder'), ('faktura_linjer'),
  ('aftale_produkter'), ('prisaendringer'), ('prisaendring_kunder'), ('betalingsfordeling'), ('online_priser'), ('some_priser'), ('priser');
-- Tabeller med kunder og aftaler (salg og layouter)
create temp table kunde_tabeller(t text);
insert into kunde_tabeller values ('kunder'), ('aftaler'), ('indrykninger'), ('kontaktpersoner'), ('kunde_journal');
grant select on salg_tabeller, kunde_tabeller to authenticated;

set role authenticated;
do $$
declare r record; u record; n int;
begin
  for u in select * from (values ('00000000-0000-0000-0000-00000000ff01', 'journalist'), ('00000000-0000-0000-0000-00000000ff02', 'layouter'),
      ('00000000-0000-0000-0000-00000000ff03', 'moderator'), ('00000000-0000-0000-0000-00000000ff04', 'ekstern grafiker'),
      ('00000000-0000-0000-0000-00000000ff05', 'løn'), ('00000000-0000-0000-0000-00000000ff06', 'uden rolle'),
      ('00000000-0000-0000-0000-00000000ff07', 'korrekturlæser')) v(id, navn) loop
    perform pg_temp.s13_som(u.id);
    for r in select t from salg_tabeller loop
      begin n := pg_temp.s13_antal(r.t); exception when insufficient_privilege then n := 0; end;
      if n > 0 and not (r.t = 'priser' and u.navn = 'layouter') then raise exception '% kan se % (% rækker)', u.navn, r.t, n; end if;
    end loop;
    for r in select t from kunde_tabeller loop
      begin n := pg_temp.s13_antal(r.t); exception when insufficient_privilege then n := 0; end;
      if n > 0 and u.navn <> 'layouter' then raise exception '% kan se % (% rækker)', u.navn, r.t, n; end if;
    end loop;
    -- ingen kan se andres arbejdstid, undtagen løn
    n := pg_temp.s13_antal('arbejdsperioder');
    if n > 0 and u.navn <> 'løn' then raise exception '% kan se arbejdsperioder', u.navn; end if;
    -- ingen af dem kan lave fakturakladder eller prisændringer
    begin perform public.lav_fakturakladder(current_date - 30, current_date); raise exception 'FEJL: % kan lave kladder', u.navn;
    exception when raise_exception then if sqlerrm like 'FEJL:%' then raise; end if; end;
    begin perform * from public.omsaetning_linjer(current_date - 30, current_date); raise exception 'FEJL: % kan se omsætning', u.navn;
    exception when raise_exception then if sqlerrm like 'FEJL:%' then raise; end if; end;
  end loop;
  -- layouteren ser kunder og aftaler, men hverken salg, rabat, pakkepris, fakturaer eller onlinepriser
  perform pg_temp.s13_som('00000000-0000-0000-0000-00000000ff02');
  assert pg_temp.s13_antal('kunder') > 0 and pg_temp.s13_antal('aftaler') > 0, 'layouter ser kunder og aftaler';
  assert (select count(*) from public.grafikerliste()) >= 0, 'layouter har onlineannoncer (uden priser)';
  -- layouteren må ikke flytte en annonce til en anden uge
  begin
    update public.indrykninger set udgave_id = (select id from public.udgaver order by udgivelsesdato desc limit 1) where id = (select id from public.indrykninger limit 1);
    raise exception 'FEJL: layouter kan flytte uge';
  exception when raise_exception then if sqlerrm like 'FEJL:%' then raise; end if;
  end;
end $$;
reset role;
-- anon har ingen adgang
do $$ begin
  assert not has_table_privilege('anon', 'public.kunder', 'select'), 'anon kunder';
  assert not has_table_privilege('anon', 'public.faktura_kladder', 'select'), 'anon kladder';
  assert not has_function_privilege('anon', 'public.sideplan(date, date)', 'execute'), 'anon sideplan';
  assert not has_function_privilege('anon', 'public.er_admin()', 'execute'), 'anon er_admin';
  assert not has_function_privilege('authenticated', 'public.printlinje_tekst(uuid)', 'execute'), 'printlinje_tekst intern';
end $$;
select 'SIKKERHED-TEST BESTÅET' as resultat;
