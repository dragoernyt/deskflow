-- Trin 2: Kunder (CRM)
-- Kunder, kontaktpersoner, anden betaler, journal og salgsnoter, salgsstatus, rabat, valglister,
-- kundenumre efter kategori, dublettjek og ny rolle "Ekstern grafiker".

create extension if not exists pg_trgm with schema extensions;

-- ─────────────────────────────────────────────────────────────
-- Roller
-- ─────────────────────────────────────────────────────────────
insert into public.roller (kode, navn, beskrivelse, raekkefoelge) values
  ('ekstern_grafiker', 'Ekstern grafiker', 'Kun grafikerlisten og statusser. Ingen kunder eller priser', 8);
update public.roller set beskrivelse = 'Sider og annoncer. Ser og retter kunder, men ikke rabat og salg'
  where kode = 'layouter';

-- Intern bruger = har en rolle ud over Moderator og Ekstern grafiker.
create or replace function public.er_intern() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bruger_roller br
    join public.profiler p on p.id = br.bruger_id
    where br.bruger_id = auth.uid() and br.rolle not in ('moderator', 'ekstern_grafiker') and p.aktiv
  )
$$;

-- Kan se og rette kunder: Administrator, Sælger, Redaktør og Layouter
create function public.kan_se_kunder() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.har_rolle('administrator') or public.har_rolle('saelger')
      or public.har_rolle('redaktor') or public.har_rolle('layouter')
$$;

-- Kan se salg og rabat: som ovenfor, men ikke Layouter
create function public.kan_se_salg() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.har_rolle('administrator') or public.har_rolle('saelger') or public.har_rolle('redaktor')
$$;

-- ─────────────────────────────────────────────────────────────
-- Valglister: brancher, anledninger og kilder (rettes i Indstillinger)
-- ─────────────────────────────────────────────────────────────
create table public.valgliste (
  id           uuid primary key default gen_random_uuid(),
  liste        text not null check (liste in ('branche', 'anledning', 'kilde')),
  navn         text not null check (length(trim(navn)) > 0),
  raekkefoelge int not null default 0,
  aktiv        boolean not null default true,
  unique (liste, navn)
);

insert into public.valgliste (liste, navn, raekkefoelge) values
  ('branche', 'Detailhandel', 1), ('branche', 'Restaurant og café', 2), ('branche', 'Håndværk og byggeri', 3),
  ('branche', 'Sundhed og velvære', 4), ('branche', 'Bolig og ejendom', 5), ('branche', 'Bil og transport', 6),
  ('branche', 'Liberale erhverv', 7), ('branche', 'Forening og kultur', 8), ('branche', 'Kirke', 9),
  ('branche', 'Offentlig og politisk', 10), ('branche', 'Privat', 11), ('branche', 'Andet', 99),
  ('anledning', 'Jul', 1), ('anledning', 'Påske', 2), ('anledning', 'Sommer', 3),
  ('anledning', 'Kulturnat', 4), ('anledning', 'Festuge', 5), ('anledning', 'Jubilæum', 6),
  ('anledning', 'Åbning eller udsalg', 7), ('anledning', 'Valg', 8),
  ('kilde', 'Kunden henvendte sig', 1), ('kilde', 'Sælgerkontakt', 2), ('kilde', 'Anbefaling', 3),
  ('kilde', 'Arrangement', 4), ('kilde', 'Hjemmesiden', 5), ('kilde', 'Fra annoncesystem.dk', 6), ('kilde', 'Andet', 99);

-- ─────────────────────────────────────────────────────────────
-- Anden betaler
-- ─────────────────────────────────────────────────────────────
create table public.betalere (
  id                   uuid primary key default gen_random_uuid(),
  navn                 text not null check (length(trim(navn)) > 0),
  adresse              text not null default '',
  postnr               text not null default '',
  by                   text not null default '',
  faktura_email        text not null default '',
  cvr                  text not null default '',
  ean                  text not null default '',
  economic_kundenummer bigint,
  oprettet             timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- Kunder
-- ─────────────────────────────────────────────────────────────
create table public.kunder (
  id                    uuid primary key default gen_random_uuid(),
  -- Kun tal (krav fra e-conomic). Tildeles automatisk efter kategori, hvis det ikke er udfyldt.
  kundenummer           bigint not null unique check (kundenummer between 1 and 999999999),
  kategori              text not null default 'erhverv' check (kategori in ('erhverv', 'privat', 'doedsannonce')),
  gammelt_kundenummer   text not null default '',
  navn                  text not null check (length(trim(navn)) > 0),
  adresse               text not null default '',
  adresse2              text not null default '',
  postnr                text not null default '',
  by                    text not null default '',
  telefon               text not null default '',
  mobil                 text not null default '',
  email                 text not null default '',
  hjemmeside            text not null default '',
  cvr                   text not null default '',
  ean                   text not null default '',
  pnummer               text not null default '',
  reklamebeskyttet      boolean,
  omraade               text check (omraade in ('Dragør', 'Amager', 'Andet')),
  medie                 text not null default 'dragoer-nyt' check (medie in ('dragoer-nyt', 'amager-nyt', 'begge')),
  kilde_id              uuid references public.valgliste(id),
  saelger_id            uuid references public.profiler(id),
  -- åben, eller lukket (kunden har lukket forretningen, men kan stadig findes)
  status                text not null default 'aaben' check (status in ('aaben', 'lukket')),
  -- Faste noter til annoncerne, fx "logo ligger hos grafiker"
  materialenoter        text not null default '',
  kommentar             text not null default '',
  -- Fakturering
  faktura_email         text not null default '',
  faktureringsinterval  text not null default 'maaned' check (faktureringsinterval in ('uge', 'maaned', 'kvartal')),
  betalingsbetingelser  text not null default '',
  economic_kundenummer  bigint,
  economic_kundegruppe  text not null default '',
  anden_betaler_id      uuid references public.betalere(id),
  -- Markedsføring
  samtykke_markedsfoering boolean not null default false,
  samtykke_dato         date,
  oprettet              timestamptz not null default now(),
  oprettet_af           uuid default auth.uid() references public.profiler(id),
  opdateret             timestamptz not null default now()
);

create index kunder_navn_trgm on public.kunder using gin (navn extensions.gin_trgm_ops);
create index kunder_saelger on public.kunder (saelger_id);
create index kunder_cvr on public.kunder (cvr) where cvr <> '';

-- Kundenummer efter kategori: erhverv 10001–899999, private småannoncer 900001–909999, dødsannoncer 910001–919999.
-- Numre, der allerede bruges i e-conomic, kan gives manuelt og springes så over.
create function public.naeste_kundenummer(p_kategori text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_fra bigint; v_til bigint; v_nr bigint;
begin
  select fra, til into v_fra, v_til from (values
    ('erhverv', 10001, 899999), ('privat', 900001, 909999), ('doedsannonce', 910001, 919999)
  ) as t(kat, fra, til) where kat = p_kategori;
  if v_fra is null then raise exception 'Ukendt kategori: %', p_kategori; end if;
  perform pg_advisory_xact_lock(hashtext('kundenummer-' || p_kategori));
  select coalesce(max(kundenummer) + 1, v_fra) into v_nr
    from public.kunder where kundenummer between v_fra and v_til;
  if v_nr > v_til then raise exception 'Der er ikke flere kundenumre i kategorien %', p_kategori; end if;
  return v_nr;
end $$;

-- Udfylder kundenummer (kan udelades ved oprettelse), samtykkedato og "opdateret".
create function public.kunde_foer_gem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.kundenummer is null then
    new.kundenummer := public.naeste_kundenummer(new.kategori);
  end if;
  if new.samtykke_markedsfoering and not coalesce(old.samtykke_markedsfoering, false) and new.samtykke_dato is null then
    new.samtykke_dato := current_date;
  end if;
  if not new.samtykke_markedsfoering then new.samtykke_dato := null; end if;
  new.opdateret := now();
  return new;
end $$;

create trigger kunde_foer_gem before insert or update on public.kunder
  for each row execute function public.kunde_foer_gem();

create table public.kunde_brancher (
  kunde_id      uuid not null references public.kunder(id) on delete cascade,
  valgliste_id  uuid not null references public.valgliste(id),
  primary key (kunde_id, valgliste_id)
);

create table public.kunde_anledninger (
  kunde_id      uuid not null references public.kunder(id) on delete cascade,
  valgliste_id  uuid not null references public.valgliste(id),
  primary key (kunde_id, valgliste_id)
);

create table public.kontaktpersoner (
  id                  uuid primary key default gen_random_uuid(),
  kunde_id            uuid not null references public.kunder(id) on delete cascade,
  navn                text not null check (length(trim(navn)) > 0),
  rolle               text not null default '',
  email               text not null default '',
  telefon             text not null default '',
  hovedkontakt        boolean not null default false,
  faar_rykkere        boolean not null default false,
  godkender_korrektur boolean not null default false,
  faar_fakturaer      boolean not null default false,
  foretrukken_kontakt text check (foretrukken_kontakt in ('mail', 'telefon')),
  note                text not null default '',
  oprettet            timestamptz not null default now()
);
create index kontaktpersoner_kunde on public.kontaktpersoner (kunde_id);
create unique index en_hovedkontakt on public.kontaktpersoner (kunde_id) where hovedkontakt;

-- Journal: almindelige noter (alle med adgang til kunder) og salgsnoter (ikke Layouter)
create table public.kunde_journal (
  id                 uuid primary key default gen_random_uuid(),
  kunde_id           uuid not null references public.kunder(id) on delete cascade,
  type               text not null default 'journal' check (type in ('journal', 'salg')),
  tekst              text not null check (length(trim(tekst)) > 0),
  kontaktperson_id   uuid references public.kontaktpersoner(id) on delete set null,
  bruger_id          uuid default auth.uid() references public.profiler(id),
  tidspunkt          timestamptz not null default now(),
  paamindelse        date,
  paamindelse_klaret boolean not null default false
);
create index kunde_journal_kunde on public.kunde_journal (kunde_id, tidspunkt desc);
create index kunde_journal_paamindelse on public.kunde_journal (paamindelse) where paamindelse is not null and not paamindelse_klaret;

-- Salgsstatus ligger i sin egen tabel, så Layouter ikke kan se den
create table public.kunde_salg (
  kunde_id    uuid primary key references public.kunder(id) on delete cascade,
  salgsstatus text not null check (salgsstatus in ('emne', 'kontaktet', 'tilbud_sendt', 'vundet', 'tabt', 'ikke_nu')),
  opdateret   timestamptz not null default now()
);

-- Rabat hænger på kunden (0–40 %). Gælder også sidepriser, ikke online og SoMe.
create table public.kunde_rabatter (
  id          uuid primary key default gen_random_uuid(),
  kunde_id    uuid not null references public.kunder(id) on delete cascade,
  procent     numeric(4,1) not null check (procent between 0 and 40),
  gyldig_fra  date not null default current_date,
  gyldig_til  date,
  betegnelse  text not null default '',
  oprettet    timestamptz not null default now(),
  check (gyldig_til is null or gyldig_til >= gyldig_fra)
);
create index kunde_rabatter_kunde on public.kunde_rabatter (kunde_id, gyldig_fra);

-- Den rabat, der gælder for en kunde på en bestemt dato (seneste gyldig-fra vinder)
create function public.gaeldende_rabat(p_kunde_id uuid, p_dato date default current_date) returns numeric
language sql stable set search_path = '' as $$
  select coalesce((
    select r.procent from public.kunde_rabatter r
    where r.kunde_id = p_kunde_id and r.gyldig_fra <= p_dato and (r.gyldig_til is null or r.gyldig_til >= p_dato)
    order by r.gyldig_fra desc, r.oprettet desc limit 1), 0)
$$;

-- ─────────────────────────────────────────────────────────────
-- Dublettjek: samme CVR, samme e-mail eller lignende navn
-- ─────────────────────────────────────────────────────────────
create function public.mulige_dubletter(p_navn text, p_cvr text default '', p_email text default '', p_undtagen uuid default null)
returns table (id uuid, kundenummer bigint, navn text, grund text)
language sql stable set search_path = '' as $$
  select k.id, k.kundenummer, k.navn,
    case
      when p_cvr <> '' and k.cvr = p_cvr then 'Samme CVR'
      when p_email <> '' and lower(k.email) = lower(p_email) then 'Samme e-mail'
      else 'Lignende navn'
    end
  from public.kunder k
  where (p_undtagen is null or k.id <> p_undtagen)
    and ((p_cvr <> '' and k.cvr = p_cvr)
      or (p_email <> '' and lower(k.email) = lower(p_email))
      or (length(p_navn) >= 3 and extensions.similarity(lower(k.navn), lower(p_navn)) > 0.45))
  order by 4, k.navn
  limit 10
$$;

-- ─────────────────────────────────────────────────────────────
-- Aktivitetslog
-- ─────────────────────────────────────────────────────────────
create trigger log_kunder            after insert or update or delete on public.kunder            for each row execute function public.log_aendring();
create trigger log_kontaktpersoner   after insert or update or delete on public.kontaktpersoner   for each row execute function public.log_aendring();
create trigger log_betalere          after insert or update or delete on public.betalere          for each row execute function public.log_aendring();
create trigger log_kunde_salg        after insert or update or delete on public.kunde_salg        for each row execute function public.log_aendring();
create trigger log_kunde_rabatter    after insert or update or delete on public.kunde_rabatter    for each row execute function public.log_aendring();
create trigger log_kunde_brancher    after insert or delete on public.kunde_brancher             for each row execute function public.log_aendring();
create trigger log_kunde_anledninger after insert or delete on public.kunde_anledninger          for each row execute function public.log_aendring();
create trigger log_valgliste         after insert or update or delete on public.valgliste         for each row execute function public.log_aendring();

-- Loggen skal kunne pege på kunden for rækker uden eget id
create or replace function public.log_aendring() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_foer jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_efter jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_id text;
begin
  if tg_op = 'UPDATE' and v_foer = v_efter then
    return new;
  end if;
  v_id := coalesce(v_efter->>'id', v_foer->>'id', v_efter->>'kunde_id', v_foer->>'kunde_id',
                   v_efter->>'bruger_id', v_foer->>'bruger_id');
  insert into public.aktivitetslog (bruger_id, tabel, raekke_id, handling, foer, efter)
  values (auth.uid(), tg_table_name, v_id,
          case tg_op when 'INSERT' then 'oprettet' when 'UPDATE' then 'aendret' else 'slettet' end,
          v_foer, v_efter);
  return coalesce(new, old);
end $$;
revoke execute on function public.log_aendring() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- Adgangsregler
-- ─────────────────────────────────────────────────────────────
alter table public.valgliste         enable row level security;
alter table public.betalere          enable row level security;
alter table public.kunder            enable row level security;
alter table public.kunde_brancher    enable row level security;
alter table public.kunde_anledninger enable row level security;
alter table public.kontaktpersoner   enable row level security;
alter table public.kunde_journal     enable row level security;
alter table public.kunde_salg        enable row level security;
alter table public.kunde_rabatter    enable row level security;

revoke all on public.valgliste, public.betalere, public.kunder, public.kunde_brancher, public.kunde_anledninger,
  public.kontaktpersoner, public.kunde_journal, public.kunde_salg, public.kunde_rabatter from anon;
grant select, insert, update, delete on public.valgliste, public.betalere, public.kunder, public.kunde_brancher,
  public.kunde_anledninger, public.kontaktpersoner, public.kunde_journal, public.kunde_salg, public.kunde_rabatter
  to authenticated;

create policy "interne ser valglister" on public.valgliste
  for select to authenticated using (public.er_intern());
create policy "admin retter valglister" on public.valgliste
  for all to authenticated using (public.er_admin()) with check (public.er_admin());

create policy "kunder: se" on public.kunder for select to authenticated using (public.kan_se_kunder());
create policy "kunder: opret" on public.kunder for insert to authenticated with check (public.kan_se_kunder());
create policy "kunder: ret" on public.kunder for update to authenticated
  using (public.kan_se_kunder()) with check (public.kan_se_kunder());
create policy "kunder: kun admin sletter" on public.kunder for delete to authenticated using (public.er_admin());

create policy "betalere" on public.betalere for all to authenticated
  using (public.kan_se_kunder()) with check (public.kan_se_kunder());
create policy "brancher" on public.kunde_brancher for all to authenticated
  using (public.kan_se_kunder()) with check (public.kan_se_kunder());
create policy "anledninger" on public.kunde_anledninger for all to authenticated
  using (public.kan_se_kunder()) with check (public.kan_se_kunder());
create policy "kontaktpersoner" on public.kontaktpersoner for all to authenticated
  using (public.kan_se_kunder()) with check (public.kan_se_kunder());

-- Journal: almindelige noter for alle med kundeadgang, salgsnoter kun for salg
create policy "journal: se" on public.kunde_journal for select to authenticated
  using (case when type = 'salg' then public.kan_se_salg() else public.kan_se_kunder() end);
create policy "journal: skriv" on public.kunde_journal for insert to authenticated
  with check (bruger_id = auth.uid() and case when type = 'salg' then public.kan_se_salg() else public.kan_se_kunder() end);
-- Man kan rette og slette sine egne noter (fx markere en påmindelse som klaret). Administrator kan alle.
create policy "journal: ret egne" on public.kunde_journal for update to authenticated
  using ((bruger_id = auth.uid() or public.er_admin())
         and case when type = 'salg' then public.kan_se_salg() else public.kan_se_kunder() end)
  with check (case when type = 'salg' then public.kan_se_salg() else public.kan_se_kunder() end);
create policy "journal: slet egne" on public.kunde_journal for delete to authenticated
  using ((bruger_id = auth.uid() or public.er_admin())
         and case when type = 'salg' then public.kan_se_salg() else public.kan_se_kunder() end);

create policy "salgsstatus" on public.kunde_salg for all to authenticated
  using (public.kan_se_salg()) with check (public.kan_se_salg());
create policy "rabatter" on public.kunde_rabatter for all to authenticated
  using (public.kan_se_salg()) with check (public.kan_se_salg());

revoke execute on function public.naeste_kundenummer(text), public.kunde_foer_gem() from public, anon, authenticated;
revoke execute on function public.mulige_dubletter(text, text, text, uuid), public.gaeldende_rabat(uuid, date) from public, anon;
grant execute on function public.mulige_dubletter(text, text, text, uuid), public.gaeldende_rabat(uuid, date) to authenticated;

-- Liste over aktive sælgere (navn og initialer) til kundekortet. Viser ikke andre roller.
create function public.saelgere() returns table (id uuid, fulde_navn text, initialer text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.fulde_navn, p.initialer
  from public.profiler p join public.bruger_roller br on br.bruger_id = p.id
  where br.rolle = 'saelger' and p.aktiv and public.kan_se_kunder()
  order by p.fulde_navn
$$;
revoke execute on function public.saelgere() from public, anon;
grant execute on function public.saelgere() to authenticated;
