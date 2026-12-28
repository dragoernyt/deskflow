-- Byline (fase C), første version: tekster til avisen.
-- Alle tekster ligger i tekstbanken. En tekst kan være sat på en avis (udgave) og en side.
-- Teksten skrives i CMS'et. Byline planlægger: titel, journalist, status, størrelse, side.

create table public.tekster (
  id              uuid primary key default gen_random_uuid(),
  publikation_id  uuid not null references public.publikationer(id),
  titel           text not null default '',
  journalist_id   uuid references public.profiler(id) on delete set null,
  prioritet       text check (prioritet in ('A', 'B', 'C')),
  status          text not null default 'ide'
                  check (status in ('ide', 'journalist', 'redaktoer', 'korrektur', 'retur', 'xml', 'klar')),
  udgave_id       uuid references public.udgaver(id) on delete set null,   -- tom = kun i tekstbanken
  sidenummer      smallint check (sidenummer between 1 and 99),
  nummer          smallint,             -- tekst nr. i avisen (sættes automatisk)
  broedtekst_cm   numeric(7,1) check (broedtekst_cm >= 0),
  andet_cm        numeric(7,1) check (andet_cm >= 0),                       -- billeder, rubrik o.l.
  rigtig_cm       numeric(7,1) check (rigtig_cm >= 0),                      -- målt i InDesign; går forud for estimatet
  vent            boolean not null default false,
  kommentar       text not null default '',
  -- "Klar som 1037": tekst nr. 10 i uge 37. Huskes, når teksten bliver Klar til tryk (InDesign-filen findes)
  saet_op_som       text,
  saet_op_udgave_id uuid references public.udgaver(id) on delete set null,
  -- Til CMS'ets API (fase 3). Udfyldes automatisk, når der er API-adgang
  cms_id          text,
  cms_url         text,
  cms_status      text,
  cms_planlagt    timestamptz,
  cms_udgivet     timestamptz,
  cms_visninger   integer,
  oprettet        timestamptz not null default now(),
  oprettet_af     uuid default auth.uid(),
  opdateret       timestamptz not null default now()
);
create index tekster_udgave on public.tekster (udgave_id, nummer);
create index tekster_status on public.tekster (status);

-- Hvornår en avis er afsluttet i Byline (knappen "Afslut uge")
alter table public.udgaver add column byline_afsluttet timestamptz;

-- Nummer i avisen og "Klar som …"
create function public.tekst_foer_gem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.opdateret := now();
  if new.udgave_id is distinct from (case when tg_op = 'UPDATE' then old.udgave_id end) then
    if new.udgave_id is null then
      new.nummer := null; new.sidenummer := null;
    else
      perform pg_advisory_xact_lock(hashtext(new.udgave_id::text));
      select coalesce(max(nummer), 0) + 1 into new.nummer from public.tekster where udgave_id = new.udgave_id and id <> new.id;
      if tg_op = 'UPDATE' and new.sidenummer is not distinct from old.sidenummer then new.sidenummer := null; end if;
    end if;
  end if;
  if new.status = 'klar' and new.saet_op_som is null and new.udgave_id is not null and new.nummer is not null then
    select lpad(new.nummer::text, 2, '0') || lpad(extract(week from u.udgivelsesdato)::int::text, 2, '0'), u.id
      into new.saet_op_som, new.saet_op_udgave_id
      from public.udgaver u where u.id = new.udgave_id;
  end if;
  return new;
end $$;
create trigger tekst_foer_gem before insert or update on public.tekster for each row execute function public.tekst_foer_gem();
create trigger log_tekster after insert or update or delete on public.tekster for each row execute function public.log_aendring();

-- Adgang: alle interne må se og rette alle tekster (begrænsninger kommer senere). Alt logges.
alter table public.tekster enable row level security;
revoke all on public.tekster from anon;
grant select, insert, update, delete on public.tekster to authenticated;
create policy "tekster: interne ser"    on public.tekster for select to authenticated using (public.er_intern());
create policy "tekster: interne opretter" on public.tekster for insert to authenticated with check (public.er_intern());
create policy "tekster: interne retter" on public.tekster for update to authenticated using (public.er_intern()) with check (public.er_intern());
create policy "tekster: interne sletter" on public.tekster for delete to authenticated using (public.er_intern());

-- Næste avis: den første avis, hvis avisskæring (standard tirsdag kl. 14 før udgivelsen) ikke er passeret
create function public.naeste_udgave(p_publikation_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  with s as (
    select coalesce((vaerdi->>'ugedag')::int, 2) as ugedag, coalesce((vaerdi->>'klokken')::time, '14:00') as klokken
    from (select (select vaerdi from public.indstillinger where noegle = 'avis_skaering') as vaerdi) x
  )
  select u.id from public.udgaver u, s
  where u.publikation_id = p_publikation_id and not u.aflyst
    and ((u.udgivelsesdato - ((extract(isodow from u.udgivelsesdato)::int - s.ugedag + 7) % 7)) + s.klokken)
        at time zone 'Europe/Copenhagen' > now()
  order by u.udgivelsesdato limit 1
$$;
revoke execute on function public.naeste_udgave(uuid) from public, anon;
grant execute on function public.naeste_udgave(uuid) to authenticated;

-- Afslut uge: ventetekster sendes tilbage til tekstbanken. Avisen markeres som afsluttet.
create function public.afslut_uge(p_udgave_id uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare n_vent int; n_ikke_klar int;
begin
  if not public.er_intern() then raise exception 'Ingen adgang'; end if;
  update public.tekster set udgave_id = null, vent = false where udgave_id = p_udgave_id and vent;
  get diagnostics n_vent = row_count;
  select count(*) into n_ikke_klar from public.tekster where udgave_id = p_udgave_id and status <> 'klar';
  update public.udgaver set byline_afsluttet = now() where id = p_udgave_id;
  return json_build_object('tilbage_i_banken', n_vent, 'ikke_klar', n_ikke_klar);
end $$;
revoke execute on function public.afslut_uge(uuid) from public, anon;
grant execute on function public.afslut_uge(uuid) to authenticated;

-- Indstillinger for Byline
insert into public.indstillinger (noegle, vaerdi) values ('byline', '{
  "avishoved_cm": 38.4,
  "plan_url": "https://starcografisk.sharepoint.com/Lists/Journalistik/Ikke-udgivet.aspx",
  "cms_url": "https://www.dragoernyt.dk/admin"
}') on conflict do nothing;
