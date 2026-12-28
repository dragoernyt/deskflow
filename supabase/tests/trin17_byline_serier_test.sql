-- Trin 17: serier (A/B/C), kategorier og sider i den enkelte udgave.
\set ON_ERROR_STOP 1
reset role;
begin;
create temp table t17 as select (select id from public.publikationer where kode = 'dragoer-nyt') pub;
insert into public.udgaver (publikation_id, udgivelsesdato) select pub, d from t17, (values (date '2031-09-10'), (date '2031-09-17')) v(d) on conflict do nothing;
select set_config('request.jwt.claim.sub', (select bruger_id::text from public.bruger_roller where rolle = 'administrator' limit 1), true);
do $$
declare pub uuid := (select pub from t17);
  u1 uuid := (select id from public.udgaver where udgivelsesdato = '2031-09-10');
  u2 uuid := (select id from public.udgaver where udgivelsesdato = '2031-09-17');
  x uuid; a uuid; b uuid; c uuid; kom uuid;
begin
  insert into public.tekster (publikation_id, titel, udgave_id, kategori) values (pub, 'Første', u1, 'nyhed') returning id into x;
  insert into public.tekster (publikation_id, titel, udgave_id, kategori) values (pub, 'Serie', u1, 'kultur') returning id into a;
  b := public.ny_serietekst(a);
  c := public.ny_serietekst(a);
  if (select bogstav from public.tekster where id = a) <> 'A' or (select bogstav from public.tekster where id = b) <> 'B' or (select bogstav from public.tekster where id = c) <> 'C' then raise exception 'bogstaver forkert'; end if;
  if (select count(distinct nummer) from public.tekster where id in (a, b, c)) <> 1 or (select nummer from public.tekster where id = b) <> 2 then raise exception 'serien deler ikke nummer'; end if;
  if (select kategori from public.tekster where id = c) <> 'kultur' or (select udgave_id from public.tekster where id = c) <> u1 then raise exception 'B-tekst arver ikke'; end if;
  begin perform public.ny_serietekst(b); raise exception 'skulle fejle'; exception when others then if sqlerrm = 'skulle fejle' then raise; end if; end;
  -- Klar som med bogstav
  update public.tekster set status = 'klar' where id = b;
  if (select saet_op_som from public.tekster where id = b) <> '0237B' then raise exception 'Klar som: %', (select saet_op_som from public.tekster where id = b); end if;
  -- Flyt hele serien
  perform public.flyt_tekst(a, u2, true);
  if (select count(*) from public.tekster where id in (a, b, c) and udgave_id = u2) <> 3 or (select count(distinct nummer) from public.tekster where id in (a, b, c)) <> 1 then raise exception 'serien flyttede ikke samlet'; end if;
  -- Flyt kun A: B og C bliver
  perform public.flyt_tekst(a, u1, false);
  if (select udgave_id from public.tekster where id = b) <> u2 then raise exception 'B fulgte med, selv om den ikke skulle'; end if;
  -- Fjern C fra serien
  perform public.fjern_fra_serie(c);
  if (select hoved_id from public.tekster where id = c) is not null or (select bogstav from public.tekster where id = c) is not null then raise exception 'C er stadig i serien'; end if;
  if (select nummer from public.tekster where id = c) = (select nummer from public.tekster where id = b) then raise exception 'C har stadig seriens nummer'; end if;
  perform public.fjern_fra_serie(b);
  if (select bogstav from public.tekster where id = a) is not null then raise exception 'A har stadig A, selv om serien er tom'; end if;
  -- Sider i udgaven
  select id into kom from public.placeringer where navn = 'Kommunesiden';
  perform public.saet_antal_sider(u1, 16);
  perform public.saet_udgave_side(u1, kom, 12);
  if (select antal_sider from public.udgaver where id = u1) <> 16 or (select sidenummer from public.udgave_sider where udgave_id = u1 and placering_id = kom) <> 12 then raise exception 'sider i udgaven gemmes ikke'; end if;
  perform public.saet_antal_sider(u1, 10);
  if exists (select 1 from public.udgave_sider where udgave_id = u1 and placering_id = kom) then raise exception 'en side ud over antal sider bliver liggende'; end if;
  begin perform public.saet_antal_sider(u1, 13); raise exception 'skulle fejle'; exception when others then if sqlerrm = 'skulle fejle' then raise; end if; end;
  perform public.saet_udgave_side(u1, kom, null);
end $$;
-- Journalist må ikke ændre siderne, layouter må
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000ff01', true);
set local role authenticated;
do $$ begin
  begin perform public.saet_antal_sider((select id from public.udgaver where udgivelsesdato = '2031-09-10'), 14); raise exception 'journalist kunne ændre siderne';
  exception when others then if sqlerrm = 'journalist kunne ændre siderne' then raise; end if; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000ff02', true);
set local role authenticated;
select public.saet_antal_sider((select id from public.udgaver where udgivelsesdato = '2031-09-10'), 14);
reset role;
do $$ begin if (select antal_sider from public.udgaver where udgivelsesdato = '2031-09-10') <> 14 then raise exception 'layouter kunne ikke ændre siderne'; end if; end $$;
rollback;
\echo 'BYLINE-SERIER-TEST BESTÅET'
