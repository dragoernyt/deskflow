-- Trin 5: status, ansvarlig, ferie, flag og mails. Køres efter trin4d_test.sql i samme forbindelse.
\set ON_ERROR_STOP 1
create function pg_temp.ki(n text) returns uuid language sql as $$ select id from public.kunder where navn = n $$;

-- Testkunde med en annonce i en udgave, hvis deadline er om 12 timer (gul) og en, hvis deadline er passeret (rød)
insert into public.udgaver (publikation_id, udgivelsesdato, deadline_afvigende)
select id, current_date + 1, now() + interval '12 hours' from public.publikationer where kode = 'dragoer-nyt'
on conflict do nothing;
update public.udgaver set deadline_afvigende = now() + interval '12 hours'
 where udgivelsesdato = current_date + 1 and publikation_id = (select id from public.publikationer where kode = 'dragoer-nyt');
insert into public.udgaver (publikation_id, udgivelsesdato, deadline_afvigende)
select id, current_date + 2, now() - interval '1 hour' from public.publikationer where kode = 'dragoer-nyt'
on conflict do nothing;
update public.udgaver set deadline_afvigende = now() - interval '1 hour'
 where udgivelsesdato = current_date + 2 and publikation_id = (select id from public.publikationer where kode = 'dragoer-nyt');

insert into public.kunder (navn, kundenummer, saelger_id) values ('Flag Kunde ApS', 19501, '00000000-0000-0000-0000-00000000000b');
insert into public.kontaktpersoner (kunde_id, navn, email, faar_rykkere, tone) values (pg_temp.ki('Flag Kunde ApS'), 'Maria Hansen', 'maria@example.dk', true, 'venlig');
insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id)
select pg_temp.ki('Flag Kunde ApS'), p.id, 'Flagtest', 'kampagne', current_date + 1, 2, 100, (select id from public.placeringer where navn = 'Fri placering')
from public.publikationer p where p.kode = 'dragoer-nyt';
insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id)
select a.id, u.id, 2, 100, a.placering_id from public.aftaler a, public.udgaver u
where a.titel = 'Flagtest' and u.udgivelsesdato in (current_date + 1, current_date + 2) and u.publikation_id = a.publikation_id;

do $$ begin
  assert (select count(*) from public.indrykninger i join public.aftaler a on a.id = i.aftale_id
          where a.titel = 'Flagtest' and i.status = 'mangler_materiale' and i.annoncetype = 'skal_laves') = 2, 'standardstatus';
end $$;

-- Flag set fra sælgerens side
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.materialeflag() where kunde_navn = 'Flag Kunde ApS') = 2, 'to flag';
  assert (select niveau from public.materialeflag() where kunde_navn = 'Flag Kunde ApS' and udgivelsesdato = current_date + 1) = 'gul', 'gul 12 timer før';
  assert (select niveau from public.materialeflag() where kunde_navn = 'Flag Kunde ApS' and udgivelsesdato = current_date + 2) = 'roed', 'rød efter deadline';
  assert (select bool_and(modtager_id = '00000000-0000-0000-0000-00000000000b') from public.materialeflag() where kunde_navn = 'Flag Kunde ApS'), 'sælgeren får flaget';
end $$;
reset role;

-- Gentagende annonce og modtaget materiale giver intet flag
update public.indrykninger set annoncetype = 'gentager' where udgave_id = (select id from public.udgaver where udgivelsesdato = current_date + 1 and publikation_id = (select id from public.publikationer where kode='dragoer-nyt'))
  and aftale_id = (select id from public.aftaler where titel = 'Flagtest');
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.materialeflag() where kunde_navn = 'Flag Kunde ApS') = 1, 'gentager uden flag';
end $$;
reset role;

-- Ansvarlig overtager, og ferie med stedfortræder
update public.kunder set ansvarlig_id = '00000000-0000-0000-0000-00000000000a' where navn = 'Flag Kunde ApS';
do $$ begin
  assert public.flag_modtager(pg_temp.ki('Flag Kunde ApS')) = '00000000-0000-0000-0000-00000000000a', 'ansvarlig overtager';
end $$;
select pg_temp.som('00000000-0000-0000-0000-00000000000a');
insert into public.fravaer (bruger_id, fra, til, stedfortraeder_id) values ('00000000-0000-0000-0000-00000000000a', current_date - 1, current_date + 7, '00000000-0000-0000-0000-00000000000b');
reset role;
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
do $$ begin
  begin insert into public.fravaer (bruger_id, fra, til) values ('00000000-0000-0000-0000-00000000000a', current_date, current_date);
    assert false, 'sælger satte ferie for en anden'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert public.flag_modtager(pg_temp.ki('Flag Kunde ApS')) = '00000000-0000-0000-0000-00000000000b', 'stedfortræder i ferien';
  assert public.flag_modtager(pg_temp.ki('Flag Kunde ApS'), current_date + 8) = '00000000-0000-0000-0000-00000000000a', 'tilbage efter ferien';
end $$;
-- Ferie, der slutter før den starter, afvises
do $$ begin
  begin insert into public.fravaer (bruger_id, fra, til) values ('00000000-0000-0000-0000-00000000000a', current_date, current_date - 1);
    assert false, 'til før fra'; exception when check_violation then null; end;
end $$;

-- Rykker registreres: journal, log og status
select pg_temp.som('00000000-0000-0000-0000-00000000000b');
select public.registrer_mail(pg_temp.ki('Flag Kunde ApS'), (select id from public.aftaler where titel = 'Flagtest'), 'rykker', 'rykker_venlig',
  'maria@example.dk', 'Materiale', 'Hej Maria',
  array(select i.id from public.indrykninger i join public.aftaler a on a.id = i.aftale_id where a.titel = 'Flagtest'));
do $$ begin
  assert (select count(*) from public.sendte_mails where kunde_id = pg_temp.ki('Flag Kunde ApS')) = 1, 'mail logget';
  assert (select count(*) from public.kunde_journal where kunde_id = pg_temp.ki('Flag Kunde ApS') and tekst like '✉ Rykker sendt til maria@example.dk%') = 1, 'journal';
  assert (select string_agg(i.status, ',' order by u.udgivelsesdato) from public.indrykninger i join public.udgaver u on u.id = i.udgave_id
          join public.aftaler a on a.id = i.aftale_id where a.titel = 'Flagtest') = 'kunde_rykket,kunde_rykket', 'status kunde rykket';
  assert (select count(*) from public.mailskabeloner) = 4, 'fire mailtekster';
  begin update public.mailskabeloner set emne = 'x' where noegle = 'rykker_venlig';
    assert (select emne from public.mailskabeloner where noegle = 'rykker_venlig') <> 'x', 'sælger retter mailtekst'; end;
end $$;
reset role;

-- Layouter kan rette status, men ikke se andres fravær-rettigheder
select pg_temp.som('00000000-0000-0000-0000-0000000000e1');
update public.indrykninger set status = 'materiale_modtaget' where aftale_id = (select id from public.aftaler where titel = 'Flagtest');
do $$ begin
  assert (select count(*) from public.indrykninger where status = 'materiale_modtaget' and aftale_id = (select id from public.aftaler where titel = 'Flagtest')) = 2, 'layouter satte status';
  assert (select count(*) from public.fravaer) >= 1, 'layouter ser ferie';
end $$;
reset role;
select 'STATUS-, FLAG- OG MAIL-TESTS BESTÅET' as resultat;
