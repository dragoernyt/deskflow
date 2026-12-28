-- Byline, runde 2: kategorier, A-, B- og C-tekster (serier) og sider i den enkelte udgave.

-- ── Kategori (erstatter prioritet) ──
alter table public.tekster drop column prioritet;
alter table public.tekster add column kategori text
  check (kategori in ('nyhed', 'erhverv', 'kultur', 'sport', 'portraet', 'bloed', 'nyhed_bloed'));

-- ── Serier: en A-tekst kan have B-, C-, … tekster. De deler nummer i samme avis (0101A, 0101B) ──
alter table public.tekster add column hoved_id uuid references public.tekster(id) on delete set null;
alter table public.tekster add column bogstav text check (bogstav ~ '^[A-Z]$');
alter table public.tekster add constraint tekst_ikke_sin_egen_hoved check (hoved_id is distinct from id);
create index tekster_hoved on public.tekster (hoved_id);

create or replace function public.tekst_foer_gem() returns trigger
language plpgsql security definer set search_path = '' as $$
declare h_hoved uuid; h_udgave uuid; h_nummer smallint;
begin
  new.opdateret := now();
  if new.hoved_id is not null then
    select hoved_id, udgave_id, nummer into h_hoved, h_udgave, h_nummer from public.tekster where id = new.hoved_id;
    if h_hoved is not null then raise exception 'En B- eller C-tekst kan ikke selv have B-tekster'; end if;
  end if;
  if new.udgave_id is distinct from (case when tg_op = 'UPDATE' then old.udgave_id end)
     or new.hoved_id is distinct from (case when tg_op = 'UPDATE' then old.hoved_id end) then
    if new.udgave_id is null then
      new.nummer := null; new.sidenummer := null;
    elsif new.hoved_id is not null and h_udgave = new.udgave_id and h_nummer is not null then
      new.nummer := h_nummer;                          -- samme nummer som A-teksten
    elsif new.udgave_id is distinct from (case when tg_op = 'UPDATE' then old.udgave_id end) then
      perform pg_advisory_xact_lock(hashtext(new.udgave_id::text));
      select coalesce(max(nummer), 0) + 1 into new.nummer from public.tekster where udgave_id = new.udgave_id and id <> new.id;
    end if;
    if tg_op = 'UPDATE' and new.udgave_id is distinct from old.udgave_id and new.sidenummer is not distinct from old.sidenummer then
      new.sidenummer := null;
    end if;
  end if;
  if new.status = 'klar' and new.saet_op_som is null and new.udgave_id is not null and new.nummer is not null then
    select lpad(new.nummer::text, 2, '0') || lpad(extract(week from u.udgivelsesdato)::int::text, 2, '0') || coalesce(new.bogstav, ''), u.id
      into new.saet_op_som, new.saet_op_udgave_id
      from public.udgaver u where u.id = new.udgave_id;
  end if;
  return new;
end $$;

-- Ny B-, C-, … tekst til en A-tekst (samme avis, kategori og journalist)
create function public.ny_serietekst(p_hoved_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h public.tekster; nyt text; ny_id uuid;
begin
  if not public.er_intern() then raise exception 'Ingen adgang'; end if;
  select * into h from public.tekster where id = p_hoved_id for update;
  if h.id is null then raise exception 'Teksten findes ikke'; end if;
  if h.hoved_id is not null then raise exception 'Vælg A-teksten'; end if;
  select chr(greatest(ascii('A'), coalesce(max(ascii(bogstav)), ascii('A'))) + 1) into nyt from public.tekster where hoved_id = h.id;
  if nyt > 'Z' then raise exception 'Serien er fuld'; end if;
  update public.tekster set bogstav = 'A' where id = h.id and bogstav is null;
  insert into public.tekster (publikation_id, titel, journalist_id, kategori, status, udgave_id, hoved_id, bogstav)
  values (h.publikation_id, '', h.journalist_id, h.kategori, 'ide', h.udgave_id, h.id, nyt)
  returning id into ny_id;
  return ny_id;
end $$;

-- Fjern en tekst fra sin serie. Har A-teksten ikke flere, mister den sit A.
create function public.fjern_fra_serie(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  if not public.er_intern() then raise exception 'Ingen adgang'; end if;
  select hoved_id into h from public.tekster where id = p_id;
  if h is null then return; end if;
  update public.tekster set hoved_id = null, bogstav = null where id = p_id;
  -- Får et nyt nummer i avisen
  update public.tekster t set nummer = (select coalesce(max(nummer), 0) + 1 from public.tekster x where x.udgave_id = t.udgave_id and x.id <> t.id)
    where id = p_id and udgave_id is not null;
  if not exists (select 1 from public.tekster where hoved_id = h) then update public.tekster set bogstav = null where id = h; end if;
end $$;

-- Flyt en tekst til en anden avis (eller tekstbanken). Med p_med_serie følger B-, C-, … teksterne med.
create function public.flyt_tekst(p_id uuid, p_udgave_id uuid, p_med_serie boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.er_intern() then raise exception 'Ingen adgang'; end if;
  update public.tekster set udgave_id = p_udgave_id where id = p_id;
  if p_med_serie then
    update public.tekster set udgave_id = p_udgave_id where hoved_id = p_id;
  end if;
end $$;

revoke execute on function public.ny_serietekst(uuid), public.fjern_fra_serie(uuid), public.flyt_tekst(uuid, uuid, boolean) from public, anon;
grant execute on function public.ny_serietekst(uuid), public.fjern_fra_serie(uuid), public.flyt_tekst(uuid, uuid, boolean) to authenticated;

-- ── Sider i den enkelte udgave ──
-- Antal sider og hvor de navngivne sider (Håndværkersiden, Kommunesiden, Det sker, Kirkesiden …) ligger i netop den avis.
create table public.udgave_sider (
  udgave_id    uuid not null references public.udgaver(id) on delete cascade,
  placering_id uuid not null references public.placeringer(id) on delete cascade,
  sidenummer   smallint not null check (sidenummer between 1 and 99),
  primary key (udgave_id, placering_id)
);
create trigger log_udgave_sider after insert or update or delete on public.udgave_sider for each row execute function public.log_aendring();
alter table public.udgave_sider enable row level security;
revoke all on public.udgave_sider from anon;
grant select on public.udgave_sider to authenticated;
create policy "udgave_sider: interne ser" on public.udgave_sider for select to authenticated using (public.er_intern());

create function public.kan_rette_sider() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.har_rolle('administrator') or public.har_rolle('redaktor') or public.har_rolle('layouter')
$$;

create function public.saet_antal_sider(p_udgave_id uuid, p_antal int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.kan_rette_sider() then raise exception 'Kun administrator, redaktør og layouter kan ændre siderne'; end if;
  if p_antal is not null and (p_antal < 2 or p_antal > 99 or p_antal % 2 = 1) then raise exception 'Antal sider skal være et lige tal mellem 2 og 98'; end if;
  update public.udgaver set antal_sider = p_antal where id = p_udgave_id;
  delete from public.udgave_sider where udgave_id = p_udgave_id and sidenummer > coalesce(p_antal, 99);
end $$;

create function public.saet_udgave_side(p_udgave_id uuid, p_placering_id uuid, p_sidenummer int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.kan_rette_sider() then raise exception 'Kun administrator, redaktør og layouter kan ændre siderne'; end if;
  if p_sidenummer is null then
    delete from public.udgave_sider where udgave_id = p_udgave_id and placering_id = p_placering_id;
  else
    insert into public.udgave_sider (udgave_id, placering_id, sidenummer) values (p_udgave_id, p_placering_id, p_sidenummer)
    on conflict (udgave_id, placering_id) do update set sidenummer = excluded.sidenummer;
  end if;
end $$;
revoke execute on function public.kan_rette_sider(), public.saet_antal_sider(uuid, int), public.saet_udgave_side(uuid, uuid, int) from public, anon;
grant execute on function public.kan_rette_sider(), public.saet_antal_sider(uuid, int), public.saet_udgave_side(uuid, uuid, int) to authenticated;
