-- Emner og rabattrin. Køres efter trin2_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
insert into public.kunder (navn, status) values ('Emne Cykler', 'emne');
do $$ begin
  assert (select kundenummer from public.kunder where navn='Emne Cykler') is null, 'emne har intet nummer';
end $$;
update public.kunder set status = 'aaben' where navn = 'Emne Cykler';
do $$ declare n bigint; begin
  select kundenummer into n from public.kunder where navn='Emne Cykler';
  assert n between 10001 and 899999, 'emne fik nummer ved Gør til kunde: ' || coalesce(n::text,'null');
end $$;
update public.kunder set kundenummer = null where navn = 'Emne Cykler';
do $$ begin assert (select kundenummer from public.kunder where navn='Emne Cykler') is not null, 'kunde kan ikke stå uden nummer'; end $$;
-- Rabattrin
insert into public.kunder (navn) values ('Rabat Test');
insert into public.kunde_rabatter (kunde_id, trin_id, gyldig_fra)
  select k.id, t.id, '2027-01-01' from public.kunder k, public.rabattrin t where k.navn='Rabat Test' and t.navn='6 indrykninger';
do $$ declare k uuid := (select id from public.kunder where navn='Rabat Test'); begin
  assert public.gaeldende_rabat(k, '2027-02-01') = 10, '6 indrykninger = 10 %';
  assert public.gaeldende_rabat(k, '2026-12-01') = 0, 'før aftalen';
end $$;
-- Manuel rabat går forud
insert into public.kunde_rabatter (kunde_id, procent, gyldig_fra)
  select id, 75, '2027-03-01' from public.kunder where navn='Rabat Test';
do $$ declare k uuid := (select id from public.kunder where navn='Rabat Test'); begin
  assert public.gaeldende_rabat(k, '2027-03-15') = 75, 'manuel 75 % overruler';
  assert public.gaeldende_rabat(k, '2027-02-15') = 10, 'før manuel: trin';
end $$;
do $$ begin
  begin insert into public.kunde_rabatter (kunde_id, procent, trin_id)
    select k.id, 5, t.id from public.kunder k, public.rabattrin t where k.navn='Rabat Test' limit 1;
    raise exception 'både trin og procent';
  exception when check_violation then null; end;
end $$;
-- Sælger kan ikke ændre satser
do $$ begin
  begin insert into public.rabattrin_satser (trin_id, procent, gyldig_fra) select id, 50, '2027-06-01' from public.rabattrin where navn='6 indrykninger';
    raise exception 'sælger ændrede sats';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Admin ændrer sats fra en dato: gælder fra datoen, ikke før
select pg_temp.som('00000000-0000-0000-0000-00000000000a');
insert into public.rabattrin_satser (trin_id, procent, gyldig_fra) select id, 12, '2027-07-01' from public.rabattrin where navn='6 indrykninger';
update public.kunde_rabatter set gyldig_til = '2027-03-31' where procent = 75;
do $$ declare k uuid := (select id from public.kunder where navn='Rabat Test'); begin
  assert public.gaeldende_rabat(k, '2027-06-30') = 10, 'gammel sats før dato';
  assert public.gaeldende_rabat(k, '2027-07-01') = 12, 'ny sats fra dato';
end $$;
reset role;
-- Layouter ser ikke rabattrin
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
do $$ begin assert (select count(*) from public.rabattrin) = 0, 'layouter ser rabattrin'; end $$;
reset role;
do $$ begin assert (select count(*) from public.valgliste where navn='Kunden kontaktede os selv') = 1, 'kilde omdøbt'; end $$;
select 'EMNE- OG RABAT-TESTS BESTÅET' as resultat;
