do $$ begin create role authenticator login noinherit; exception when duplicate_object then null; end $$;
grant anon, authenticated, service_role to authenticator;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'thomas@dragoernyt.dk', '{"full_name":"Thomas Mose","initials":"TM"}'),
  ('00000000-0000-0000-0000-00000000000b', 'mikael@dragoernyt.dk', '{"full_name":"Mikael Sonne","initials":"MS"}'),
  ('00000000-0000-0000-0000-0000000000e1', 'lise@dragoernyt.dk', '{"full_name":"Lise Layout","initials":"LL"}');
select public.foerste_administrator('thomas@dragoernyt.dk');
insert into public.bruger_roller (bruger_id, rolle) values
  ('00000000-0000-0000-0000-00000000000a','saelger'), ('00000000-0000-0000-0000-00000000000b','saelger'),
  ('00000000-0000-0000-0000-0000000000e1','layouter');
insert into public.kunder (navn, adresse, postnr, by, telefon, email, cvr, saelger_id) values
  ('Dragør Blomster ApS','Kongevejen 12','2791','Dragør','32 53 00 11','info@dragoerblomster.dk','12345678','00000000-0000-0000-0000-00000000000a'),
  ('Bageriet på Hovedgaden','Hovedgaden 3','2791','Dragør','32 53 22 33','bager@example.dk','','00000000-0000-0000-0000-00000000000b'),
  ('Store Magleby Auto','Englandsvej 400','2770','Kastrup','32 50 50 50','auto@example.dk','87654321','00000000-0000-0000-0000-00000000000a');
insert into public.kunder (navn, kategori, telefon) values ('Hans Hansen','privat','20 30 40 50');
insert into public.kontaktpersoner (kunde_id, navn, rolle, email, telefon, hovedkontakt, faar_rykkere, godkender_korrektur)
  select id, 'Bente Blomst', 'Ejer', 'bente@dragoerblomster.dk', '20 11 22 33', true, true, true from public.kunder where kundenummer=10001;
insert into public.kunde_salg (kunde_id, salgsstatus) select id, 'vundet' from public.kunder where kundenummer=10001;
insert into public.kunde_rabatter (kunde_id, procent, gyldig_fra, betegnelse) select id, 25, '2026-01-01', 'Årsaftale' from public.kunder where kundenummer=10001;
insert into public.kunde_journal (kunde_id, type, tekst, bruger_id) select id, 'journal', 'Logo ligger hos grafiker. Brug altid den grønne udgave.', '00000000-0000-0000-0000-00000000000a' from public.kunder where kundenummer=10001;
insert into public.kunde_journal (kunde_id, type, tekst, bruger_id, paamindelse) select id, 'salg', 'Interesseret i julekampagne. Ring i oktober.', '00000000-0000-0000-0000-00000000000a', '2027-10-01' from public.kunder where kundenummer=10001;
insert into public.kunde_brancher select k.id, v.id from public.kunder k, public.valgliste v where k.kundenummer=10001 and v.navn in ('Detailhandel');
insert into public.kunde_anledninger select k.id, v.id from public.kunder k, public.valgliste v where k.kundenummer=10001 and v.navn in ('Jul','Påske');
