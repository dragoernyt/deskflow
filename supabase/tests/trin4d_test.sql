-- Sidenummer i den enkelte avis. Køres efter trin4c_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
create function pg_temp.ind() returns uuid language sql as $$
  select i.id from public.indrykninger i join public.aftaler a on a.id = i.aftale_id join public.udgaver u on u.id = i.udgave_id
  where a.titel = 'Årsaftale' and not i.aflyst order by u.udgivelsesdato limit 1 $$;

do $$ begin
  assert public.antal_sider((select udgave_id from public.indrykninger where id = pg_temp.ind())) = 12, 'standard 12 sider';
end $$;

-- Layouter må sætte sidenummer
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
update public.indrykninger set sidenummer = 11 where id = pg_temp.ind();
reset role;
do $$ begin
  assert (select sidenummer from public.indrykninger where id = pg_temp.ind()) = 11, 'layouter satte side 11';
end $$;

-- Ugyldigt sidenummer afvises
do $$ begin
  begin update public.indrykninger set sidenummer = 0 where id = pg_temp.ind(); assert false, 'side 0 tilladt';
  exception when check_violation then null; end;
end $$;

-- Avisen får 8 sider → flag på aftalen (kun én gang)
update public.udgaver set antal_sider = 8 where id = (select udgave_id from public.indrykninger where id = pg_temp.ind());
update public.udgaver set antal_sider = 10 where id = (select udgave_id from public.indrykninger where id = pg_temp.ind());
do $$ begin
  assert (select count(*) from public.aftale_noter n join public.aftaler a on a.id = n.aftale_id
          where a.titel = 'Årsaftale' and n.type = 'flag' and n.overskrift like 'Side 11 findes ikke i uge %') = 1, 'ét flag for side 11';
  assert (select count(*) from public.kunde_journal where tekst like '⚑%Side 11 findes ikke%') = 1, 'flaget står i journalen';
end $$;

-- Standarden ændres → kommende udgaver uden eget antal tjekkes
update public.udgaver set antal_sider = null where id = (select udgave_id from public.indrykninger where id = pg_temp.ind());
update public.aftale_noter set loest = true where overskrift like 'Side 11 findes ikke%';
update public.publikationer set standard_antal_sider = 8 where kode = 'dragoer-nyt';
do $$ begin
  assert public.antal_sider((select udgave_id from public.indrykninger where id = pg_temp.ind())) = 8, 'følger ny standard';
  assert (select count(*) from public.aftale_noter where overskrift like 'Side 11 findes ikke%' and not loest) = 1, 'nyt flag efter ændret standard';
end $$;
update public.publikationer set standard_antal_sider = 12 where kode = 'dragoer-nyt';
-- Købt som bagside → står automatisk på bagsiden
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
update public.aftaler set side_id = null, placering_id = (select id from public.placeringer where navn='Bagside') where titel = 'Årsaftale';
do $$ begin
  assert (select p.navn from public.aftaler a join public.placeringer p on p.id = a.side_id where a.titel = 'Årsaftale') = 'Bagside', 'aftale følger købt bagside';
end $$;
insert into public.indrykninger (aftale_id, udgave_id, placering_id, spalter, hoejde_mm)
select a.id, (select id from public.udgaver where udgivelsesdato > current_date + 200 order by udgivelsesdato limit 1), (select id from public.placeringer where navn='Forside'), 2, 50
from public.aftaler a where a.titel = 'Årsaftale';
reset role;
do $$ begin
  assert (select p.navn from public.indrykninger i join public.placeringer p on p.id = i.side_id
          join public.aftaler a on a.id = i.aftale_id where a.titel = 'Årsaftale' and i.hoejde_mm = 50) = 'Forside', 'indrykning følger købt forside';
end $$;
select 'SIDENUMMER-TESTS BESTÅET' as resultat;
