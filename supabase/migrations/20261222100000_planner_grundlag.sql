-- Trin 1: Planner-grundlag
-- Roller, brugerprofiler, publikationer, udgaver og aktivitetslog.
-- Alle adgangsregler ligger her i databasen (Row Level Security), ikke kun i websiden.

-- ─────────────────────────────────────────────────────────────
-- Roller
-- ─────────────────────────────────────────────────────────────
create table public.roller (
  kode         text primary key,
  navn         text not null,
  beskrivelse  text not null default '',
  raekkefoelge smallint not null default 0
);

insert into public.roller (kode, navn, beskrivelse, raekkefoelge) values
  ('administrator',  'Administrator',  'Alt, også Indstillinger, priser og brugere', 1),
  ('redaktor',       'Redaktør',       'Redaktionen og annonceoversigten', 2),
  ('saelger',        'Sælger',         'Kunder, aftaler og priser. Ikke Indstillinger', 3),
  ('journalist',     'Journalist',     'Tekster (Byline)', 4),
  ('korrekturlaeser','Korrekturlæser', 'Samme redigeringsret som journalist', 5),
  ('layouter',       'Layouter',       'Sider og grafikerliste. Ser ingen priser eller kundekontakter', 6),
  ('moderator',      'Moderator',      'Kun rettighedsskemaet og egne flag', 7);

-- ─────────────────────────────────────────────────────────────
-- Brugerprofiler (én pr. login i Supabase)
-- ─────────────────────────────────────────────────────────────
create table public.profiler (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  fulde_navn  text not null default '',
  initialer   text not null default '',
  signatur    text not null default '',
  aktiv       boolean not null default true,
  oprettet    timestamptz not null default now(),
  opdateret   timestamptz not null default now()
);

create table public.bruger_roller (
  bruger_id  uuid not null references public.profiler(id) on delete cascade,
  rolle      text not null references public.roller(kode),
  tildelt    timestamptz not null default now(),
  tildelt_af uuid default auth.uid(),
  primary key (bruger_id, rolle)
);

-- Hjælpefunktioner til adgangsreglerne. "security definer", så de kan læse rolletabellen
-- uden selv at være underlagt reglerne (ellers ville reglerne kalde sig selv).
create function public.har_rolle(p_rolle text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bruger_roller br
    join public.profiler p on p.id = br.bruger_id
    where br.bruger_id = auth.uid() and br.rolle = p_rolle and p.aktiv
  )
$$;

create function public.er_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.har_rolle('administrator')
$$;

-- Intern bruger = har mindst én aktiv rolle ud over Moderator.
create function public.er_intern() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bruger_roller br
    join public.profiler p on p.id = br.bruger_id
    where br.bruger_id = auth.uid() and br.rolle <> 'moderator' and p.aktiv
  )
$$;

-- Nye logins får automatisk en profil. Navn og initialer hentes fra Studio-felterne.
create function public.ny_bruger_profil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiler (id, email, fulde_navn, initialer)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'initials', '')
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger deskflow_ny_bruger_profil
  after insert on auth.users
  for each row execute function public.ny_bruger_profil();

-- Retter man navn, initialer eller e-mail i Studio, følger profilen med.
create function public.opdater_bruger_profil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiler p set
    email      = new.email,
    fulde_navn = coalesce(new.raw_user_meta_data->>'full_name', p.fulde_navn),
    initialer  = coalesce(new.raw_user_meta_data->>'initials', p.initialer)
  where p.id = new.id
    and (p.email is distinct from new.email
      or new.raw_user_meta_data->>'full_name' is distinct from old.raw_user_meta_data->>'full_name'
      or new.raw_user_meta_data->>'initials'  is distinct from old.raw_user_meta_data->>'initials');
  return new;
end $$;

create trigger deskflow_opdater_bruger_profil
  after update on auth.users
  for each row execute function public.opdater_bruger_profil();

-- Almindelige brugere må rette eget navn, initialer og signatur, men ikke slå sig selv til/fra.
create function public.beskyt_profil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.er_admin() then
    new.id := old.id;
    new.email := old.email;
    new.aktiv := old.aktiv;
  end if;
  if old.aktiv and not new.aktiv and exists (
       select 1 from public.bruger_roller where bruger_id = old.id and rolle = 'administrator')
     and not exists (
       select 1 from public.bruger_roller br join public.profiler p on p.id = br.bruger_id
       where br.rolle = 'administrator' and p.aktiv and p.id <> old.id) then
    raise exception 'Der skal altid være mindst én aktiv administrator.';
  end if;
  new.opdateret := now();
  return new;
end $$;

create trigger beskyt_profil before update on public.profiler
  for each row execute function public.beskyt_profil();

-- Den sidste administrator kan ikke fjernes.
create function public.behold_en_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.rolle = 'administrator' and not exists (
       select 1 from public.bruger_roller br join public.profiler p on p.id = br.bruger_id
       where br.rolle = 'administrator' and p.aktiv) then
    raise exception 'Der skal altid være mindst én aktiv administrator.';
  end if;
  return old;
end $$;

create trigger behold_en_admin after delete on public.bruger_roller
  for each row execute function public.behold_en_admin();

-- ─────────────────────────────────────────────────────────────
-- Publikationer og udgaver
-- ─────────────────────────────────────────────────────────────
create table public.publikationer (
  id                 uuid primary key default gen_random_uuid(),
  kode               text not null unique,
  navn               text not null,
  type               text not null check (type in ('avis', 'hjemmeside')),
  har_print          boolean not null default false,
  har_web            boolean not null default true,
  -- Ugedage efter ISO: 1 = mandag … 7 = søndag
  udgivelsesdag      smallint check (udgivelsesdag between 1 and 7),
  deadline_ugedag    smallint check (deadline_ugedag between 1 and 7),
  deadline_klokken   time,
  deadline_uger_foer smallint not null default 1 check (deadline_uger_foer between 0 and 4),
  aktiv              boolean not null default true,
  oprettet           timestamptz not null default now()
);

insert into public.publikationer
  (kode, navn, type, har_print, har_web, udgivelsesdag, deadline_ugedag, deadline_klokken, deadline_uger_foer)
values
  ('dragoer-nyt', 'Dragør Nyt', 'avis',       true,  true, 3,    4,    '12:00', 1),
  ('amager-nyt',  'Amager Nyt', 'hjemmeside', false, true, null, null, null,    1);

create table public.udgaver (
  id                 uuid primary key default gen_random_uuid(),
  publikation_id     uuid not null references public.publikationer(id) on delete cascade,
  udgivelsesdato     date not null,
  -- Udfyldes kun, når deadline afviger fra publikationens standard (helligdage, ferie)
  deadline_afvigende timestamptz,
  aflyst             boolean not null default false,
  note               text not null default '',
  oprettet           timestamptz not null default now(),
  unique (publikation_id, udgivelsesdato)
);

create index udgaver_dato on public.udgaver (udgivelsesdato);

-- Standard-deadline for en udgivelsesdato. Fx onsdag med "torsdag kl. 12 ugen før" giver torsdagen 6 dage før.
create function public.standard_deadline(p_publikation_id uuid, p_dato date) returns timestamptz
language sql stable set search_path = '' as $$
  select ((p_dato
           - (extract(isodow from p_dato)::int - p.deadline_ugedag)
           - 7 * p.deadline_uger_foer) + p.deadline_klokken)
         at time zone 'Europe/Copenhagen'
  from public.publikationer p
  where p.id = p_publikation_id and p.deadline_ugedag is not null and p.deadline_klokken is not null
$$;

-- Beregnede felter, som websiden kan hente direkte på en udgave: deadline og ugenummer.
create function public.deadline(u public.udgaver) returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(u.deadline_afvigende, public.standard_deadline(u.publikation_id, u.udgivelsesdato))
$$;

create function public.uge(u public.udgaver) returns int
language sql immutable set search_path = '' as $$
  select extract(week from u.udgivelsesdato)::int
$$;

-- Opretter én udgave pr. udgivelsesdag i et år. Findes udgaven allerede, røres den ikke.
create function public.opret_udgaver(p_publikation_id uuid, p_aar int) returns int
language plpgsql security invoker set search_path = '' as $$
declare
  v_dag smallint;
  v_antal int;
begin
  if auth.uid() is not null and not public.er_admin() then
    raise exception 'Kun administratorer kan oprette udgaver.';
  end if;
  select udgivelsesdag into v_dag from public.publikationer where id = p_publikation_id;
  if v_dag is null then
    raise exception 'Publikationen har ingen fast udgivelsesdag.';
  end if;
  insert into public.udgaver (publikation_id, udgivelsesdato)
  select p_publikation_id, d::date
  from generate_series(make_date(p_aar, 1, 1), make_date(p_aar, 12, 31), interval '1 day') d
  where extract(isodow from d) = v_dag
  on conflict (publikation_id, udgivelsesdato) do nothing;
  get diagnostics v_antal = row_count;
  return v_antal;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Aktivitetslog: hvem har ændret hvad og hvornår
-- ─────────────────────────────────────────────────────────────
create table public.aktivitetslog (
  id        bigint generated always as identity primary key,
  tidspunkt timestamptz not null default now(),
  bruger_id uuid default auth.uid(),
  tabel     text not null,
  raekke_id text,
  handling  text not null check (handling in ('oprettet', 'aendret', 'slettet')),
  foer      jsonb,
  efter     jsonb
);

create index aktivitetslog_tid on public.aktivitetslog (tidspunkt desc);

create function public.log_aendring() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_foer jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_efter jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_id text;
begin
  if tg_op = 'UPDATE' and v_foer = v_efter then
    return new;
  end if;
  v_id := coalesce(v_efter->>'id', v_foer->>'id', v_efter->>'bruger_id', v_foer->>'bruger_id');
  insert into public.aktivitetslog (bruger_id, tabel, raekke_id, handling, foer, efter)
  values (auth.uid(), tg_table_name, v_id,
          case tg_op when 'INSERT' then 'oprettet' when 'UPDATE' then 'aendret' else 'slettet' end,
          v_foer, v_efter);
  return coalesce(new, old);
end $$;

create trigger log_profiler      after insert or update or delete on public.profiler      for each row execute function public.log_aendring();
create trigger log_bruger_roller after insert or update or delete on public.bruger_roller for each row execute function public.log_aendring();
create trigger log_publikationer after insert or update or delete on public.publikationer for each row execute function public.log_aendring();
create trigger log_udgaver       after insert or update or delete on public.udgaver       for each row execute function public.log_aendring();

-- ─────────────────────────────────────────────────────────────
-- Adgangsregler
-- ─────────────────────────────────────────────────────────────
alter table public.roller        enable row level security;
alter table public.profiler      enable row level security;
alter table public.bruger_roller enable row level security;
alter table public.publikationer enable row level security;
alter table public.udgaver       enable row level security;
alter table public.aktivitetslog enable row level security;

-- Ikke-loggede besøgende (anon) får ingen adgang til noget.
revoke all on public.roller, public.profiler, public.bruger_roller,
              public.publikationer, public.udgaver, public.aktivitetslog from anon;
grant select on public.roller to authenticated;
grant select, update on public.profiler to authenticated;
grant select, insert, delete on public.bruger_roller to authenticated;
grant select, insert, update, delete on public.publikationer, public.udgaver to authenticated;
grant select on public.aktivitetslog to authenticated;
revoke insert, update, delete on public.aktivitetslog from authenticated;

create policy "alle ser roller" on public.roller
  for select to authenticated using (true);

-- Profiler: man ser sin egen. Interne brugere ser alle (navne bruges i lister). Moderatorer ser kun sig selv.
create policy "se profiler" on public.profiler
  for select to authenticated using (id = auth.uid() or public.er_intern());
create policy "ret egen profil eller admin" on public.profiler
  for update to authenticated
  using (id = auth.uid() or public.er_admin())
  with check (id = auth.uid() or public.er_admin());

-- Roller: man ser sine egne. Kun administratorer ser og ændrer andres.
create policy "se roller pr bruger" on public.bruger_roller
  for select to authenticated using (bruger_id = auth.uid() or public.er_admin());
create policy "admin tildeler roller" on public.bruger_roller
  for insert to authenticated with check (public.er_admin());
create policy "admin fjerner roller" on public.bruger_roller
  for delete to authenticated using (public.er_admin());

-- Publikationer og udgaver: interne brugere ser dem. Kun administratorer ændrer.
create policy "interne ser publikationer" on public.publikationer
  for select to authenticated using (public.er_intern());
create policy "admin ændrer publikationer" on public.publikationer
  for all to authenticated using (public.er_admin()) with check (public.er_admin());

create policy "interne ser udgaver" on public.udgaver
  for select to authenticated using (public.er_intern());
create policy "admin ændrer udgaver" on public.udgaver
  for all to authenticated using (public.er_admin()) with check (public.er_admin());

-- Aktivitetsloggen: kun administratorer.
create policy "admin ser log" on public.aktivitetslog
  for select to authenticated using (public.er_admin());

-- Funktioner, som kun databasen selv må kalde
revoke execute on function public.ny_bruger_profil(), public.opdater_bruger_profil(),
  public.beskyt_profil(), public.behold_en_admin(), public.log_aendring() from public, anon, authenticated;
revoke execute on function public.opret_udgaver(uuid, int) from public, anon;
grant execute on function public.opret_udgaver(uuid, int) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Første data
-- ─────────────────────────────────────────────────────────────

-- Profiler til brugere, der allerede findes (fx fra Studio)
insert into public.profiler (id, email, fulde_navn, initialer)
select id, email,
       coalesce(raw_user_meta_data->>'full_name', ''),
       coalesce(raw_user_meta_data->>'initials', '')
from auth.users
on conflict (id) do nothing;

-- Studios administratorer bliver også administratorer her
insert into public.bruger_roller (bruger_id, rolle, tildelt_af)
select id, 'administrator', null from auth.users
where coalesce((raw_app_meta_data->>'is_admin')::boolean, false)
on conflict do nothing;

-- Udgaver af Dragør Nyt for 2027
select public.opret_udgaver((select id from public.publikationer where kode = 'dragoer-nyt'), 2027);

-- Den første administrator, når ingen findes endnu. Kan kun køres fra Supabases SQL-editor
-- (ikke fra websiden), og kun så længe der ikke er nogen administrator.
create function public.foerste_administrator(p_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if exists (select 1 from public.bruger_roller where rolle = 'administrator') then
    raise exception 'Der findes allerede en administrator. Brug Administration i Deskflow.';
  end if;
  select id into v_id from public.profiler where lower(email) = lower(p_email);
  if v_id is null then
    raise exception 'Ingen bruger med e-mailen %', p_email;
  end if;
  insert into public.bruger_roller (bruger_id, rolle, tildelt_af) values (v_id, 'administrator', null);
  return 'OK: ' || p_email || ' er nu administrator.';
end $$;
revoke execute on function public.foerste_administrator(text) from public, anon, authenticated;
