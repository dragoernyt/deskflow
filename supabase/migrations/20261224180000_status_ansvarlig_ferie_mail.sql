-- Trin 5: status pr. annonce, ansvarlig for kunden, ferie med stedfortræder,
-- materialeflag, mailtekster (åbnes i eget mailprogram) og log over sendte mails.

-- ─────────────────────────────────────────────────────────────
-- Status og annoncetype pr. uge
-- ─────────────────────────────────────────────────────────────
alter table public.indrykninger
  add column annoncetype text not null default 'skal_laves' check (annoncetype in ('skal_laves', 'gentager')),
  add column status text not null default 'mangler_materiale'
    check (status in ('mangler_materiale', 'kunde_rykket', 'materiale_modtaget', 'egen_korrektur', 'korrektur_sendt', 'kunde_godkendt'));

-- ─────────────────────────────────────────────────────────────
-- Ansvarlig for kunden (tom = sælgeren)
-- ─────────────────────────────────────────────────────────────
alter table public.kunder add column ansvarlig_id uuid references public.profiler(id) on delete set null;

-- ─────────────────────────────────────────────────────────────
-- Fravær (ferie og fridage) med stedfortræder. Bruges af flag nu og af arbejdskalenderen senere.
-- ─────────────────────────────────────────────────────────────
create table public.fravaer (
  id                uuid primary key default gen_random_uuid(),
  bruger_id         uuid not null references public.profiler(id) on delete cascade,
  type              text not null default 'ferie' check (type in ('ferie', 'fri')),
  fra               date not null,
  til               date not null,
  stedfortraeder_id uuid references public.profiler(id) on delete set null,
  note              text not null default '',
  oprettet          timestamptz not null default now(),
  check (til >= fra),
  check (stedfortraeder_id is null or stedfortraeder_id <> bruger_id)
);
create index fravaer_bruger on public.fravaer (bruger_id, fra, til);
create trigger log_fravaer after insert or update or delete on public.fravaer for each row execute function public.log_aendring();
alter table public.fravaer enable row level security;
grant select, insert, update, delete on public.fravaer to authenticated;
create policy "fravaer: alle interne ser" on public.fravaer for select to authenticated using (public.er_intern());
create policy "fravaer: egen eller admin" on public.fravaer for all to authenticated
  using (bruger_id = auth.uid() or public.er_admin()) with check (bruger_id = auth.uid() or public.er_admin());

-- Hvem får kundens flag på en dato: den ansvarlige (ellers sælgeren), eller stedfortræderen, hvis de er væk
create function public.flag_modtager(p_kunde_id uuid, p_dato date default current_date) returns uuid
language sql stable security definer set search_path = '' as $$
  with a as (select coalesce(k.ansvarlig_id, k.saelger_id) as id from public.kunder k where k.id = p_kunde_id)
  select coalesce(
    (select f.stedfortraeder_id from public.fravaer f, a
      where f.bruger_id = a.id and p_dato between f.fra and f.til and f.stedfortraeder_id is not null
      order by f.oprettet desc limit 1),
    (select id from a))
$$;

-- ─────────────────────────────────────────────────────────────
-- Materialeflag: annoncer, der skal laves og mangler materiale.
-- Gul 24 timer før deadline, rød ved deadline. Beregnes, når de hentes (ingen baggrundsjob).
-- ─────────────────────────────────────────────────────────────
create function public.materialeflag()
returns table (indrykning_id uuid, aftale_id uuid, kunde_id uuid, kunde_navn text, ordrenummer int, loebenummer int,
               udgivelsesdato date, deadline timestamptz, niveau text, status text, modtager_id uuid)
language sql stable security definer set search_path = '' as $$
  select i.id, a.id, k.id, k.navn, a.ordrenummer, i.loebenummer, u.udgivelsesdato, d.dl,
         case when now() >= d.dl then 'roed' else 'gul' end, i.status, public.flag_modtager(k.id)
  from public.indrykninger i
  join public.aftaler a on a.id = i.aftale_id
  join public.kunder k on k.id = a.kunde_id
  join public.udgaver u on u.id = i.udgave_id
  cross join lateral (select public.deadline(u) as dl) d
  where public.kan_se_kunder()
    and not i.aflyst and not u.aflyst and a.status <> 'aflyst' and not a.egenannonce
    and i.annoncetype = 'skal_laves' and i.status in ('mangler_materiale', 'kunde_rykket')
    and u.udgivelsesdato >= current_date
    and d.dl is not null and now() >= d.dl - interval '24 hours'
  order by d.dl, k.navn
$$;

-- ─────────────────────────────────────────────────────────────
-- Kontaktpersonens tone i mails
-- ─────────────────────────────────────────────────────────────
alter table public.kontaktpersoner add column tone text not null default 'neutral' check (tone in ('venlig', 'neutral', 'formel'));

-- ─────────────────────────────────────────────────────────────
-- Mailtekster med flettefelter. Mailen åbnes i brugerens eget mailprogram; Deskflow sender ikke selv.
-- Flettefelter: {fornavn} {navn} {kunde} {uge} {udgivelsesdato} {deadline} {annoncer} {ordrenummer} {aftale} {afsender} {signatur}
-- ─────────────────────────────────────────────────────────────
create table public.mailskabeloner (
  noegle    text primary key check (noegle in ('rykker_venlig', 'rykker_neutral', 'rykker_formel', 'ordrebekraeftelse')),
  navn      text not null,
  emne      text not null,
  tekst     text not null,
  opdateret timestamptz not null default now()
);
create trigger log_mailskabeloner after insert or update or delete on public.mailskabeloner for each row execute function public.log_aendring();
alter table public.mailskabeloner enable row level security;
grant select, update on public.mailskabeloner to authenticated;
create policy "mailskabeloner: se" on public.mailskabeloner for select to authenticated using (public.kan_se_kunder());
create policy "mailskabeloner: admin retter" on public.mailskabeloner for update to authenticated using (public.er_admin()) with check (public.er_admin());

insert into public.mailskabeloner (noegle, navn, emne, tekst) values
('rykker_venlig', 'Rykker – venlig', 'Materiale til jeres annonce i Dragør Nyt uge {uge}',
 E'Hej {fornavn}\n\nVi glæder os til at bringe jeres annonce i Dragør Nyt {udgivelsesdato}, men vi mangler stadig materialet:\n\n{annoncer}\n\nKan du sende det senest {deadline}? Så sørger vi for resten.\n\nRigtig god dag\n{signatur}'),
('rykker_neutral', 'Rykker – neutral', 'Mangler materiale: annonce i Dragør Nyt uge {uge}',
 E'Hej {fornavn}\n\nVi mangler materiale til jeres annonce i Dragør Nyt {udgivelsesdato}:\n\n{annoncer}\n\nDeadline for materiale er {deadline}. Send det gerne som svar på denne mail.\n\nVenlig hilsen\n{signatur}'),
('rykker_formel', 'Rykker – formel', 'Materiale til annonce i Dragør Nyt uge {uge}',
 E'Kære {fornavn}\n\nVi har endnu ikke modtaget materiale til nedenstående annonce, som er bestilt til Dragør Nyt {udgivelsesdato}:\n\n{annoncer}\n\nVi beder venligst om at modtage materialet senest {deadline}. Kontakt os endelig, hvis der er spørgsmål.\n\nMed venlig hilsen\n{signatur}'),
('ordrebekraeftelse', 'Ordrebekræftelse', 'Ordrebekræftelse – ordre {ordrenummer}',
 E'Hej {fornavn}\n\nTak for jeres bestilling. Her er en bekræftelse af aftalen:\n\n{aftale}\n\nSkriv endelig, hvis noget skal rettes.\n\nVenlig hilsen\n{signatur}');

-- ─────────────────────────────────────────────────────────────
-- Log over mails, som brugeren har bekræftet at have sendt
-- ─────────────────────────────────────────────────────────────
create table public.sendte_mails (
  id         uuid primary key default gen_random_uuid(),
  kunde_id   uuid not null references public.kunder(id) on delete cascade,
  aftale_id  uuid references public.aftaler(id) on delete set null,
  type       text not null check (type in ('rykker', 'ordrebekraeftelse')),
  skabelon   text not null,
  modtager   text not null,
  emne       text not null,
  tekst      text not null,
  bruger_id  uuid default auth.uid() references public.profiler(id),
  tidspunkt  timestamptz not null default now()
);
create index sendte_mails_kunde on public.sendte_mails (kunde_id, tidspunkt desc);
alter table public.sendte_mails enable row level security;
grant select on public.sendte_mails to authenticated;
create policy "sendte_mails: se" on public.sendte_mails for select to authenticated using (public.kan_se_kunder());

create function public.registrer_mail(p_kunde_id uuid, p_aftale_id uuid, p_type text, p_skabelon text, p_modtager text,
                                      p_emne text, p_tekst text, p_indrykninger uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.kan_se_kunder() then raise exception 'Du har ikke adgang'; end if;
  insert into public.sendte_mails (kunde_id, aftale_id, type, skabelon, modtager, emne, tekst)
  values (p_kunde_id, p_aftale_id, p_type, p_skabelon, p_modtager, p_emne, p_tekst) returning id into v_id;
  insert into public.kunde_journal (kunde_id, type, tekst)
  values (p_kunde_id, 'journal', format('✉ %s sendt til %s: %s', case p_type when 'rykker' then 'Rykker' else 'Ordrebekræftelse' end, p_modtager, p_emne));
  if p_type = 'rykker' then
    update public.indrykninger set status = 'kunde_rykket'
     where id = any(p_indrykninger) and status = 'mangler_materiale';
  end if;
  return v_id;
end $$;
revoke execute on function public.registrer_mail(uuid, uuid, text, text, text, text, text, uuid[]) from public, anon;
grant execute on function public.registrer_mail(uuid, uuid, text, text, text, text, text, uuid[]) to authenticated;
revoke execute on function public.materialeflag(), public.flag_modtager(uuid, date) from public, anon;
grant execute on function public.materialeflag(), public.flag_modtager(uuid, date) to authenticated;
