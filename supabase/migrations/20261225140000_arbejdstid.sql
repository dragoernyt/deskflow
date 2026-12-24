-- Arbejdskalender: arbejdsperioder pr. dag, fravær (ferie, fridag, syg, barn syg, afspadsering),
-- egne arbejdsdage og kontrakttimetal, månedsgodkendelse af Chef og eksport til Løn.
-- Synlighed: kun personen selv, Chef og Løn.

-- Nye roller
insert into public.roller (kode, navn, beskrivelse, raekkefoelge) values
  ('chef', 'Chef', 'Ser alles arbejdstid og godkender måneder', 9),
  ('loen', 'Løn', 'Ser alles arbejdstid og eksporterer. Kan ikke rette', 10)
on conflict (kode) do nothing;

create function public.er_chef() returns boolean language sql stable security definer set search_path = '' as $$
  select public.har_rolle('chef')
$$;
create function public.ser_alles_arbejdstid() returns boolean language sql stable security definer set search_path = '' as $$
  select public.har_rolle('chef') or public.har_rolle('loen')
$$;
revoke execute on function public.er_chef(), public.ser_alles_arbejdstid() from public, anon;
grant execute on function public.er_chef(), public.ser_alles_arbejdstid() to authenticated;

-- Fælles indstillinger (nøgle → værdi)
create table public.indstillinger (
  noegle   text primary key,
  vaerdi   jsonb not null,
  opdateret timestamptz not null default now()
);
alter table public.indstillinger enable row level security;
grant select, insert, update on public.indstillinger to authenticated;
create policy "indstillinger: alle interne ser" on public.indstillinger for select to authenticated using (public.er_intern());
create policy "indstillinger: admin retter" on public.indstillinger for all to authenticated using (public.er_admin()) with check (public.er_admin());
-- "Fra avis til avis": tirsdag (ISO-ugedag 2) kl. 14
insert into public.indstillinger (noegle, vaerdi) values ('avis_skaering', '{"ugedag": 2, "klokken": "14:00"}') on conflict do nothing;

-- Den enkeltes aftale: arbejdsdage (ISO 1 = mandag … 7 = søndag) og kontrakttimer pr. uge
create table public.arbejdstid_aftale (
  bruger_id          uuid primary key references public.profiler(id) on delete cascade,
  kontrakt_timer_uge numeric(5,2) not null default 37 check (kontrakt_timer_uge >= 0 and kontrakt_timer_uge <= 80),
  arbejdsdage        int[] not null default '{1,2,3,4,5}' check (arbejdsdage <@ '{1,2,3,4,5,6,7}'),
  start_dato         date not null default current_date,  -- flag for manglende dage gælder fra denne dato
  opdateret          timestamptz not null default now()
);
create trigger log_arbejdstid_aftale after insert or update or delete on public.arbejdstid_aftale for each row execute function public.log_aendring();
alter table public.arbejdstid_aftale enable row level security;
grant select, insert, update on public.arbejdstid_aftale to authenticated;
create policy "arbejdstid_aftale: se" on public.arbejdstid_aftale for select to authenticated
  using (bruger_id = auth.uid() or public.ser_alles_arbejdstid());
create policy "arbejdstid_aftale: egen eller chef" on public.arbejdstid_aftale for insert to authenticated
  with check (bruger_id = auth.uid() or public.er_chef());
create policy "arbejdstid_aftale: ret egen eller chef" on public.arbejdstid_aftale for update to authenticated
  using (bruger_id = auth.uid() or public.er_chef()) with check (bruger_id = auth.uid() or public.er_chef());

-- Arbejdsperioder: flere pr. dag
create table public.arbejdsperioder (
  id        uuid primary key default gen_random_uuid(),
  bruger_id uuid not null default auth.uid() references public.profiler(id) on delete cascade,
  dato      date not null,
  fra       time not null,
  til       time not null,
  note      text not null default '',
  oprettet  timestamptz not null default now(),
  check (til > fra)
);
create index arbejdsperioder_bruger_dato on public.arbejdsperioder (bruger_id, dato);
create trigger log_arbejdsperioder after insert or update or delete on public.arbejdsperioder for each row execute function public.log_aendring();

-- Fravær får flere typer. Fridag hed "fri" før.
alter table public.fravaer drop constraint if exists fravaer_type_check;
alter table public.fravaer add constraint fravaer_type_check check (type in ('ferie', 'fri', 'syg', 'barn_syg', 'afspadsering'));

-- Godkendte måneder låses
create table public.arbejdstid_godkendt (
  bruger_id   uuid not null references public.profiler(id) on delete cascade,
  maaned      date not null check (extract(day from maaned) = 1),
  godkendt_af uuid not null default auth.uid() references public.profiler(id),
  godkendt    timestamptz not null default now(),
  primary key (bruger_id, maaned)
);
create trigger log_arbejdstid_godkendt after insert or update or delete on public.arbejdstid_godkendt for each row execute function public.log_aendring();
alter table public.arbejdstid_godkendt enable row level security;
grant select, insert, delete on public.arbejdstid_godkendt to authenticated;
create policy "godkendt: se" on public.arbejdstid_godkendt for select to authenticated using (bruger_id = auth.uid() or public.ser_alles_arbejdstid());
create policy "godkendt: chef godkender" on public.arbejdstid_godkendt for insert to authenticated with check (public.er_chef());
create policy "godkendt: chef låser op" on public.arbejdstid_godkendt for delete to authenticated using (public.er_chef());

create function public.maaned_er_laast(p_bruger uuid, p_fra date, p_til date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.arbejdstid_godkendt g
    where g.bruger_id = p_bruger and g.maaned <= p_til and (g.maaned + interval '1 month')::date > p_fra)
$$;

create function public.arbejdstid_laas() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'arbejdsperioder' then
    if (tg_op <> 'INSERT' and public.maaned_er_laast(old.bruger_id, old.dato, old.dato))
       or (tg_op <> 'DELETE' and public.maaned_er_laast(new.bruger_id, new.dato, new.dato)) then
      raise exception 'Måneden er godkendt og låst';
    end if;
  else
    if (tg_op <> 'INSERT' and public.maaned_er_laast(old.bruger_id, old.fra, old.til))
       or (tg_op <> 'DELETE' and public.maaned_er_laast(new.bruger_id, new.fra, new.til)) then
      raise exception 'Måneden er godkendt og låst';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger arbejdsperioder_laas before insert or update or delete on public.arbejdsperioder for each row execute function public.arbejdstid_laas();
create trigger fravaer_laas before insert or update or delete on public.fravaer for each row execute function public.arbejdstid_laas();

alter table public.arbejdsperioder enable row level security;
grant select, insert, update, delete on public.arbejdsperioder to authenticated;
create policy "arbejdsperioder: se" on public.arbejdsperioder for select to authenticated using (bruger_id = auth.uid() or public.ser_alles_arbejdstid());
create policy "arbejdsperioder: egen eller chef" on public.arbejdsperioder for all to authenticated
  using (bruger_id = auth.uid() or public.er_chef()) with check (bruger_id = auth.uid() or public.er_chef());

-- Fravær: alle interne ser stadig ferie og fri (stedfortræder), men syg, barn syg og afspadsering kun personen, Chef og Løn
drop policy "fravaer: alle interne ser" on public.fravaer;
create policy "fravaer: se" on public.fravaer for select to authenticated
  using (bruger_id = auth.uid() or public.ser_alles_arbejdstid() or (public.er_intern() and type in ('ferie', 'fri')));
drop policy "fravaer: egen eller admin" on public.fravaer;
create policy "fravaer: egen, chef eller admin" on public.fravaer for all to authenticated
  using (bruger_id = auth.uid() or public.er_chef() or public.er_admin())
  with check (bruger_id = auth.uid() or public.er_chef() or public.er_admin());

-- Arbejdsdage uden arbejdstid eller fravær (fra start_dato, højst 31 dage tilbage, til og med i går)
create function public.manglende_arbejdsdage(p_bruger uuid default auth.uid()) returns setof date
language sql stable security definer set search_path = '' as $$
  select d::date
    from public.arbejdstid_aftale a,
         generate_series(greatest(a.start_dato, current_date - 31), current_date - 1, interval '1 day') d
   where a.bruger_id = p_bruger
     and (p_bruger = auth.uid() or public.ser_alles_arbejdstid())
     and extract(isodow from d)::int = any (a.arbejdsdage)
     and not exists (select 1 from public.arbejdsperioder p where p.bruger_id = p_bruger and p.dato = d::date)
     and not exists (select 1 from public.fravaer f where f.bruger_id = p_bruger and d::date between f.fra and f.til)
   order by 1
$$;
revoke execute on function public.manglende_arbejdsdage(uuid) from public, anon;
grant execute on function public.manglende_arbejdsdage(uuid) to authenticated;

-- Navne til Chef og Løn (de ser alle profiler i forvejen via er_intern, men Løn er måske ikke intern)
create function public.arbejdstid_personer() returns table (id uuid, navn text)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(nullif(p.fulde_navn, ''), p.email)
    from public.profiler p
   where p.aktiv and (p.id = auth.uid() or public.ser_alles_arbejdstid())
   order by 2
$$;
revoke execute on function public.arbejdstid_personer() from public, anon;
grant execute on function public.arbejdstid_personer() to authenticated;
