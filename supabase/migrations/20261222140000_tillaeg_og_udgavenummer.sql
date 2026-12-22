-- Tillæg (fx havetillæg) og udgavenummer (45, eller 45-1 og 45-2 når der er flere udgaver i samme uge)

-- ─────────────────────────────────────────────────────────────
-- Udgavenummer
-- ─────────────────────────────────────────────────────────────
-- Ugenummer, og et løbenummer når publikationen har flere (ikke-aflyste) udgaver i samme uge.
-- Aflyste udgaver tælles ikke med og vises kun med ugenummer.
create function public.nummer(u public.udgaver) returns text
language sql stable set search_path = '' as $$
  with samme_uge as (
    select x.id, row_number() over (order by x.udgivelsesdato, x.oprettet) as nr, count(*) over () as antal
    from public.udgaver x
    where x.publikation_id = u.publikation_id
      and not x.aflyst
      and extract(isoyear from x.udgivelsesdato) = extract(isoyear from u.udgivelsesdato)
      and extract(week from x.udgivelsesdato) = extract(week from u.udgivelsesdato)
  )
  select case
    when u.aflyst then extract(week from u.udgivelsesdato)::int::text
    else (select case when s.antal > 1 then extract(week from u.udgivelsesdato)::int || '-' || s.nr
                      else extract(week from u.udgivelsesdato)::int::text end
          from samme_uge s where s.id = u.id)
  end
$$;

-- ─────────────────────────────────────────────────────────────
-- Tillæg
-- ─────────────────────────────────────────────────────────────
-- Et tillæg følger med en bestemt udgave (samme dag), har eget navn og kan have egen deadline.
create table public.tillaeg (
  id                 uuid primary key default gen_random_uuid(),
  udgave_id          uuid not null references public.udgaver(id) on delete cascade,
  navn               text not null check (length(trim(navn)) > 0),
  -- Tom = samme deadline som udgaven
  deadline_afvigende timestamptz,
  aflyst             boolean not null default false,
  note               text not null default '',
  oprettet           timestamptz not null default now()
);

create index tillaeg_udgave on public.tillaeg (udgave_id);

create function public.deadline(t public.tillaeg) returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(t.deadline_afvigende, (select public.deadline(u) from public.udgaver u where u.id = t.udgave_id))
$$;

create trigger log_tillaeg after insert or update or delete on public.tillaeg
  for each row execute function public.log_aendring();

alter table public.tillaeg enable row level security;
revoke all on public.tillaeg from anon;
grant select, insert, update, delete on public.tillaeg to authenticated;

create policy "interne ser tillæg" on public.tillaeg
  for select to authenticated using (public.er_intern());
create policy "admin ændrer tillæg" on public.tillaeg
  for all to authenticated using (public.er_admin()) with check (public.er_admin());
