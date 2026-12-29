-- Byline: kommentarer, flag og log pr. tekst.
-- En kommentar giver flag til alle, der har noget med teksten at gøre (3a):
--   tekstens journalist, alle redaktører og alle, der har kommenteret før,
--   korrekturlæsere når status er Korrektur, layoutere når status er XML eller Klar til tryk.
-- En direkte kommentar giver kun flag til de valgte personer og roller. Et rolleflag er løst,
-- når én fra rollen trykker Løst (4a).
-- Feltet tekster.kommentar viser fremover den nyeste kommentar (5a).

create table public.tekst_kommentarer (
  id           uuid primary key default gen_random_uuid(),
  tekst_id     uuid not null references public.tekster(id) on delete cascade,
  forfatter_id uuid default auth.uid() references public.profiler(id) on delete set null,
  tekst        text not null check (length(trim(tekst)) > 0),
  direkte      boolean not null default false,
  til_personer uuid[] not null default '{}',
  til_roller   text[] not null default '{}',
  oprettet     timestamptz not null default now()
);
create index tekst_kommentarer_tekst on public.tekst_kommentarer (tekst_id, oprettet);

create table public.tekst_flag (
  id             uuid primary key default gen_random_uuid(),
  tekst_id       uuid not null references public.tekster(id) on delete cascade,
  kommentar_id   uuid references public.tekst_kommentarer(id) on delete cascade,
  modtager_id    uuid references public.profiler(id) on delete cascade,
  modtager_rolle text references public.roller(kode),
  oprettet       timestamptz not null default now(),
  loest          timestamptz,
  loest_af       uuid references public.profiler(id) on delete set null,
  check ((modtager_id is null) <> (modtager_rolle is null))
);
create index tekst_flag_aabne on public.tekst_flag (tekst_id) where loest is null;
create index tekst_flag_modtager on public.tekst_flag (modtager_id) where loest is null;

alter table public.tekst_kommentarer enable row level security;
alter table public.tekst_flag enable row level security;
revoke all on public.tekst_kommentarer, public.tekst_flag from anon;
grant select, insert on public.tekst_kommentarer to authenticated;
grant select on public.tekst_flag to authenticated;
create policy "interne ser kommentarer" on public.tekst_kommentarer for select to authenticated using (public.er_intern());
create policy "interne skriver kommentarer" on public.tekst_kommentarer for insert to authenticated
  with check (public.er_intern() and forfatter_id = auth.uid());
create policy "interne ser flag" on public.tekst_flag for select to authenticated using (public.er_intern());

create trigger log_tekst_kommentarer after insert or update or delete on public.tekst_kommentarer for each row execute function public.log_aendring();
create trigger log_tekst_flag after insert or update or delete on public.tekst_flag for each row execute function public.log_aendring();

-- Hvem har noget med teksten at gøre (personer)
create function public.tekst_involverede(p_tekst_id uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with t as (select journalist_id, status from public.tekster where id = p_tekst_id),
  roller as (
    select 'redaktor'::text as r
    union all select 'korrekturlaeser' from t where t.status = 'korrektur'
    union all select 'layouter' from t where t.status in ('xml', 'klar')
  )
  select distinct id from (
    select journalist_id as id from t where journalist_id is not null
    union select br.bruger_id from public.bruger_roller br join public.profiler p on p.id = br.bruger_id and p.aktiv where br.rolle in (select r from roller)
    union select forfatter_id from public.tekst_kommentarer where tekst_id = p_tekst_id and forfatter_id is not null
  ) x
$$;
revoke execute on function public.tekst_involverede(uuid) from public, anon, authenticated;

create function public.tekst_kommentar_flag() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.direkte then
    insert into public.tekst_flag (tekst_id, kommentar_id, modtager_id)
      select new.tekst_id, new.id, p from unnest(new.til_personer) p where p is distinct from new.forfatter_id;
    insert into public.tekst_flag (tekst_id, kommentar_id, modtager_rolle)
      select new.tekst_id, new.id, r from unnest(new.til_roller) r;
  else
    insert into public.tekst_flag (tekst_id, kommentar_id, modtager_id)
      select new.tekst_id, new.id, p from public.tekst_involverede(new.tekst_id) p where p is distinct from new.forfatter_id;
  end if;
  update public.tekster set kommentar = new.tekst where id = new.tekst_id;
  return new;
end $$;
create trigger tekst_kommentar_flag after insert on public.tekst_kommentarer for each row execute function public.tekst_kommentar_flag();

-- Er flaget mit? (til mig, eller til en rolle jeg har)
create function public.er_mit_flag(f public.tekst_flag) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(f.modtager_id = auth.uid(), false) or (f.modtager_rolle is not null and public.har_rolle(f.modtager_rolle))
$$;
revoke execute on function public.er_mit_flag(public.tekst_flag) from public, anon;
grant execute on function public.er_mit_flag(public.tekst_flag) to authenticated;

-- Løs et flag: modtageren (eller én fra rollen), redaktør eller administrator
create function public.loes_tekst_flag(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.tekst_flag;
begin
  select * into f from public.tekst_flag where id = p_id;
  if not found then raise exception 'Flaget findes ikke'; end if;
  if not (public.er_mit_flag(f) or public.har_rolle('redaktor') or public.er_admin()) then raise exception 'Ingen adgang'; end if;
  update public.tekst_flag set loest = now(), loest_af = auth.uid() where id = p_id and loest is null;
end $$;
revoke execute on function public.loes_tekst_flag(uuid) from public, anon;
grant execute on function public.loes_tekst_flag(uuid) to authenticated;

-- Mine åbne flag (dashboardet og den røde bjælke)
create function public.mine_tekst_flag() returns table (
  id uuid, tekst_id uuid, titel text, udgave_id uuid, udgivelsesdato date, modtager_rolle text,
  kommentar text, fra text, oprettet timestamptz)
language sql stable security definer set search_path = '' as $$
  select f.id, f.tekst_id, t.titel, t.udgave_id, u.udgivelsesdato, f.modtager_rolle,
         k.tekst, coalesce(p.fulde_navn, p.initialer), f.oprettet
  from public.tekst_flag f
  join public.tekster t on t.id = f.tekst_id
  left join public.udgaver u on u.id = t.udgave_id
  left join public.tekst_kommentarer k on k.id = f.kommentar_id
  left join public.profiler p on p.id = k.forfatter_id
  where f.loest is null and public.er_intern() and public.er_mit_flag(f)
  order by f.oprettet desc
$$;
revoke execute on function public.mine_tekst_flag() from public, anon;
grant execute on function public.mine_tekst_flag() to authenticated;

-- Den store advarsel: dagen før udgivelsen fra kl. 7 (dansk tid) og resten af dagen.
-- Viser de åbne flag på tekster i den avis. Redaktører og administrator ser alle, andre kun deres egne.
create function public.ignorerede_tekst_flag() returns table (id uuid, tekst_id uuid, titel text, modtager text, oprettet timestamptz)
language sql stable security definer set search_path = '' as $$
  with nu as (select (now() at time zone 'Europe/Copenhagen') as t)
  select f.id, f.tekst_id, t.titel,
         coalesce(p.fulde_navn, p.initialer, r.navn), f.oprettet
  from public.tekst_flag f
  join public.tekster t on t.id = f.tekst_id
  join public.udgaver u on u.id = t.udgave_id and not u.aflyst
  left join public.profiler p on p.id = f.modtager_id
  left join public.roller r on r.kode = f.modtager_rolle,
  nu
  where f.loest is null and public.er_intern()
    and u.udgivelsesdato = (nu.t)::date + 1 and (nu.t)::time >= time '07:00'
    and (public.er_mit_flag(f) or public.har_rolle('redaktor') or public.er_admin())
  order by f.oprettet
$$;
revoke execute on function public.ignorerede_tekst_flag() from public, anon;
grant execute on function public.ignorerede_tekst_flag() to authenticated;

-- Loggen for én tekst: ændringer på teksten, kommentarer og løste flag. Alle interne kan se den.
create function public.tekst_log(p_tekst_id uuid) returns table (tidspunkt timestamptz, hvem text, slags text, foer jsonb, efter jsonb, tekst text)
language sql stable security definer set search_path = '' as $$
  select * from (
    select l.tidspunkt, coalesce(p.fulde_navn, p.initialer, 'System'), l.handling, l.foer, l.efter, null::text
    from public.aktivitetslog l left join public.profiler p on p.id = l.bruger_id
    where l.tabel = 'tekster' and l.raekke_id = p_tekst_id::text
    union all
    select k.oprettet, coalesce(p.fulde_navn, p.initialer, '–'), case when k.direkte then 'direkte' else 'kommentar' end,
           null, jsonb_build_object('til', (select array_agg(coalesce(pp.fulde_navn, pp.initialer)) from public.profiler pp where pp.id = any(k.til_personer)) , 'roller', (select array_agg(r.navn) from public.roller r where r.kode = any(k.til_roller))), k.tekst
    from public.tekst_kommentarer k left join public.profiler p on p.id = k.forfatter_id
    where k.tekst_id = p_tekst_id
    union all
    select f.loest, coalesce(p.fulde_navn, p.initialer, '–'), 'flag_loest', null,
           jsonb_build_object('modtager', coalesce(pm.fulde_navn, pm.initialer, r.navn)), null
    from public.tekst_flag f left join public.profiler p on p.id = f.loest_af
    left join public.profiler pm on pm.id = f.modtager_id left join public.roller r on r.kode = f.modtager_rolle
    where f.tekst_id = p_tekst_id and f.loest is not null
  ) x where public.er_intern()
  order by 1 desc
$$;
revoke execute on function public.tekst_log(uuid) from public, anon;
grant execute on function public.tekst_log(uuid) to authenticated;

-- Eksisterende kommentarer bliver første kommentar i tråden (uden flag)
insert into public.tekst_kommentarer (tekst_id, forfatter_id, tekst, direkte, oprettet)
  select id, null, kommentar, true, opdateret from public.tekster where coalesce(trim(kommentar), '') <> '';

-- Plan-linket i Byline er fjernet (indstillingen bliver liggende)
