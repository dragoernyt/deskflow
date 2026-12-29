-- Trin 21: læg to kunder sammen
\set ON_ERROR_STOP 1
reset role;
begin;
create temp table t21 (navn text primary key, id uuid);
grant all on t21 to authenticated;
do $$
declare pub uuid := (select id from public.publikationer where kode = 'dragoer-nyt');
  plc uuid := (select id from public.placeringer order by navn limit 1); b uuid; x uuid; br uuid;
begin
  insert into public.kunder (navn, email, gammelt_kundenummer) values ('T21 Bager', 'bager@x.dk', '111') returning id into b;
  insert into public.kunder (navn, telefon, cvr, gammelt_kundenummer) values ('T21 Bageren', '32323232', '12345678', '222') returning id into x;
  insert into t21 values ('b', b), ('x', x);
  insert into public.aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id, importeret_fra)
    values (x, pub, 'T21 aftale', 'loebende', current_date, 2, 100, plc, 'T21-1');
  insert into public.kontaktpersoner (kunde_id, navn) values (x, 'Ole');
  insert into public.kunde_journal (kunde_id, tekst) values (x, 'Gammel note');
  -- Samme branche på begge: må ikke give fejl
  insert into public.valgliste (liste, navn) values ('branche', 'T21 Bager') returning id into br;
  insert into public.kunde_brancher values (b, br), (x, br);
end $$;

select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'saelger' and bruger_id not in (select bruger_id from public.bruger_roller where rolle = 'administrator') limit 1), true);
set local role authenticated;
do $$ begin
  begin perform public.laeg_kunder_sammen((select id from t21 where navn = 'b'), (select id from t21 where navn = 'x')); raise exception 'sælger kunne lægge sammen';
  exception when others then if sqlerrm = 'sælger kunne lægge sammen' then raise; end if; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'administrator' limit 1), true);
set local role authenticated;
do $$
declare b uuid := (select id from t21 where navn = 'b'); x uuid := (select id from t21 where navn = 'x'); xnr bigint; f record; k public.kunder;
begin
  xnr := (select kundenummer from public.kunder where id = x);
  select * into f from public.laeg_sammen_forhaand(b, x);
  if f.aftaler <> 1 or f.kontaktpersoner <> 1 or not ('cvr' = any(f.felter)) or 'email' = any(f.felter) then raise exception 'forhåndsvisning: %', f; end if;
  if public.laeg_kunder_sammen(b, x) <> xnr then raise exception 'forkert nummer returneret'; end if;
  select * into k from public.kunder where id = b;
  if exists (select 1 from public.kunder where id = x) then raise exception 'den anden kunde findes stadig'; end if;
  if (select count(*) from public.aftaler where kunde_id = b and titel = 'T21 aftale') <> 1 then raise exception 'aftalen er ikke flyttet'; end if;
  if (select count(*) from public.kontaktpersoner where kunde_id = b and navn = 'Ole') <> 1 then raise exception 'kontaktperson ikke flyttet'; end if;
  if (select count(*) from public.kunde_brancher where kunde_id = b) <> 1 then raise exception 'branchen er ikke slået sammen'; end if;
  if k.cvr <> '12345678' or k.telefon <> '32323232' or k.email <> 'bager@x.dk' then raise exception 'felter ikke udfyldt: %', k; end if;
  if k.dublet_kundenumre <> xnr::text or k.gammelt_kundenummer <> '111, 222' then raise exception 'numre: % / %', k.dublet_kundenumre, k.gammelt_kundenummer; end if;
  if not exists (select 1 from public.kunde_journal where kunde_id = b and tekst like 'Lagt sammen med T21 Bageren (kundenr. ' || xnr || ')%bruges ikke længere.') then raise exception 'note mangler'; end if;
  if not exists (select 1 from public.kunde_journal where kunde_id = b and tekst = 'Gammel note') then raise exception 'gammel note ikke flyttet'; end if;
end $$;
reset role;
rollback;
select 'LÆG-SAMMEN-TEST BESTÅET';
