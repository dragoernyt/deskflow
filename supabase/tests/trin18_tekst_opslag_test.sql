-- Trin 18: tekst over et opslag
\set ON_ERROR_STOP 1
reset role;
begin;
insert into public.udgaver (publikation_id, udgivelsesdato) select id, date '2031-09-10' from public.publikationer where kode = 'dragoer-nyt' on conflict do nothing;
do $$
declare u uuid := (select id from public.udgaver where udgivelsesdato = '2031-09-10'); t uuid;
begin
  insert into public.tekster (publikation_id, titel, udgave_id, sidenummer, til_side, cm_til_side, rigtig_cm)
    select publikation_id, 'Opslag', u, 4, 5, 120, 300 from public.udgaver where id = u returning id into t;
  if (select til_side from public.tekster where id = t) <> 5 then raise exception 'opslag gemmes ikke'; end if;
  update public.tekster set sidenummer = 8 where id = t;
  if (select til_side from public.tekster where id = t) <> 9 then raise exception 'opslaget skal følge med til 8–9'; end if;
  update public.tekster set sidenummer = 7 where id = t;
  if (select til_side from public.tekster where id = t) is not null or (select cm_til_side from public.tekster where id = t) is not null then raise exception 'ulige side skal fjerne opslaget'; end if;
  update public.tekster set sidenummer = 2, til_side = 3 where id = t;
  update public.tekster set udgave_id = null where id = t;
  if (select til_side from public.tekster where id = t) is not null then raise exception 'tekstbanken skal fjerne opslaget'; end if;
end $$;
rollback;
\echo 'TEKST-OPSLAG-TEST BESTÅET'
