-- Trin 4: Aftaler og indrykninger (kalendertræet).
-- Aftalen er ordren. Ugerne (indrykningerne) er rækker under aftalen og arver fra den, til de markeres afvigende.
-- Prisen følger den KØBTE placering. Den FAKTISKE side kan flyttes frit uden at ændre prisen.

-- ─────────────────────────────────────────────────────────────
-- Faste placeringer
-- ─────────────────────────────────────────────────────────────
-- En kunde kan have en fast side (fx Kommunen → Kommunesiden), som nye aftaler får som standard.
alter table public.kunder add column fast_side_id uuid references public.placeringer(id) on delete set null;
-- Dødsannoncer placeres som standard her (rettes under Indstillinger → Sider)
alter table public.prisindstillinger add column doedsannonce_side_id uuid references public.placeringer(id) on delete set null;
update public.prisindstillinger set doedsannonce_side_id = (select id from public.placeringer where navn = 'Kommunesiden' limit 1);

-- ─────────────────────────────────────────────────────────────
-- Aftaler
-- ─────────────────────────────────────────────────────────────
create sequence public.ordrenummer_seq start with 70001;

create table public.aftaler (
  id              uuid primary key default gen_random_uuid(),
  ordrenummer     bigint not null unique default nextval('public.ordrenummer_seq'),
  kunde_id        uuid not null references public.kunder(id) on delete restrict,
  publikation_id  uuid not null references public.publikationer(id),
  titel           text not null default '',
  type            text not null default 'loebende' check (type in ('loebende', 'kampagne', 'engang')),
  status          text not null default 'aktiv' check (status in ('tilbud', 'accepteret', 'aktiv', 'afsluttet', 'aflyst')),
  egenannonce     boolean not null default false,
  fra_dato        date not null,
  til_dato        date,
  -- hver · lige · ulige · hver2/3/4 (talt fra aftalens første uge) · valgte (flueben i bestemte uger)
  moenster        text not null default 'hver' check (moenster in ('hver', 'lige', 'ulige', 'hver2', 'hver3', 'hver4', 'valgte')),
  -- Standard for ugerne
  spalter         int not null check (spalter between 1 and 20),
  hoejde_mm       numeric(6,1) not null check (hoejde_mm > 0),
  placering_id    uuid not null references public.placeringer(id),
  side_id         uuid references public.placeringer(id),
  note            text not null default '',
  oprettet        timestamptz not null default now(),
  oprettet_af     uuid default auth.uid() references public.profiler(id),
  opdateret       timestamptz not null default now(),
  check (til_dato is null or til_dato >= fra_dato)
);
alter sequence public.ordrenummer_seq owned by public.aftaler.ordrenummer;
create index aftaler_kunde on public.aftaler (kunde_id);

-- Økonomi ligger for sig, så Layouter ikke kan se den
create table public.aftale_oekonomi (
  aftale_id   uuid primary key references public.aftaler(id) on delete cascade,
  pakkepris   numeric(12,2) check (pakkepris >= 0),
  -- samlet_start · delt (ligeligt over indrykningerne) · maanedlig · efter_tryk
  fakturaplan text check (fakturaplan in ('samlet_start', 'delt', 'maanedlig', 'efter_tryk')),
  check ((pakkepris is null) = (fakturaplan is null))
);

-- ─────────────────────────────────────────────────────────────
-- Indrykninger (én pr. uge/udgave)
-- ─────────────────────────────────────────────────────────────
create table public.indrykninger (
  id           uuid primary key default gen_random_uuid(),
  aftale_id    uuid not null references public.aftaler(id) on delete cascade,
  -- restrict: en udgave med annoncer kan ikke slettes
  udgave_id    uuid not null references public.udgaver(id) on delete restrict,
  tillaeg_id   uuid references public.tillaeg(id) on delete restrict,
  loebenummer  int not null,
  afvigende    boolean not null default false,
  spalter      int not null check (spalter between 1 and 20),
  hoejde_mm    numeric(6,1) not null check (hoejde_mm > 0),
  -- Købt placering (bestemmer prisen)
  placering_id uuid not null references public.placeringer(id),
  -- Faktisk side (hvor den står). Kan flyttes uden at prisen ændres.
  side_id      uuid references public.placeringer(id),
  aflyst       boolean not null default false,
  note         text not null default '',
  oprettet     timestamptz not null default now(),
  unique (aftale_id, loebenummer)
);
create unique index indrykning_en_pr_udgave on public.indrykninger
  (aftale_id, udgave_id, coalesce(tillaeg_id, '00000000-0000-0000-0000-000000000000'));
create index indrykninger_udgave on public.indrykninger (udgave_id);

-- Løbenummer tildeles automatisk (højeste + 1 i aftalen) og ændres aldrig
create function public.indrykning_foer_gem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.loebenummer is null then
    perform pg_advisory_xact_lock(hashtext('indrykning-' || new.aftale_id::text));
    select coalesce(max(loebenummer), 0) + 1 into new.loebenummer from public.indrykninger where aftale_id = new.aftale_id;
  end if;
  -- Layouter må kun flytte den faktiske side og skrive noter
  if tg_op = 'UPDATE' and auth.uid() is not null and not public.kan_se_salg() then
    if (new.spalter, new.hoejde_mm, new.placering_id, new.udgave_id, new.tillaeg_id, new.aflyst, new.afvigende)
       is distinct from (old.spalter, old.hoejde_mm, old.placering_id, old.udgave_id, old.tillaeg_id, old.aflyst, old.afvigende) then
      raise exception 'Du kan kun ændre siden og noten på en annonce.';
    end if;
  end if;
  return new;
end $$;
create trigger indrykning_foer_gem before insert or update on public.indrykninger
  for each row execute function public.indrykning_foer_gem();

-- Annoncenummer: ordrenummer-løbenummer, fx 70001-03
create function public.annoncenummer(i public.indrykninger) returns text
language sql stable set search_path = '' as $$
  select a.ordrenummer || '-' || lpad(i.loebenummer::text, 2, '0') from public.aftaler a where a.id = i.aftale_id
$$;

-- Ændres aftalens størrelse, placering eller side, følger kommende uger med, medmindre de er afvigende.
-- Uger, der allerede er udkommet, ændres aldrig.
create function public.aftale_efter_gem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.spalter, new.hoejde_mm, new.placering_id, new.side_id) is distinct from (old.spalter, old.hoejde_mm, old.placering_id, old.side_id) then
    update public.indrykninger i set spalter = new.spalter, hoejde_mm = new.hoejde_mm, placering_id = new.placering_id,
      side_id = case when i.side_id is not distinct from old.side_id then new.side_id else i.side_id end
    from public.udgaver u
    where i.aftale_id = new.id and not i.afvigende and u.id = i.udgave_id and u.udgivelsesdato >= current_date;
  end if;
  return new;
end $$;
create trigger aftale_efter_gem after update on public.aftaler for each row execute function public.aftale_efter_gem();
create function public.saet_opdateret() returns trigger
language plpgsql set search_path = '' as $$ begin new.opdateret := now(); return new; end $$;
create trigger aftale_opdateret before update on public.aftaler for each row execute function public.saet_opdateret();

-- Passer en udgivelsesdato med aftalens mønster?
create function public.passer_moenster(p_moenster text, p_fra date, p_dato date) returns boolean
language sql immutable set search_path = '' as $$
  select case p_moenster
    when 'hver' then true
    when 'lige' then extract(week from p_dato)::int % 2 = 0
    when 'ulige' then extract(week from p_dato)::int % 2 = 1
    when 'hver2' then ((date_trunc('week', p_dato)::date - date_trunc('week', p_fra)::date) / 7) % 2 = 0
    when 'hver3' then ((date_trunc('week', p_dato)::date - date_trunc('week', p_fra)::date) / 7) % 3 = 0
    when 'hver4' then ((date_trunc('week', p_dato)::date - date_trunc('week', p_fra)::date) / 7) % 4 = 0
    else false end
$$;

-- Når der oprettes nye udgaver (fx for næste år), får løbende aftaler deres uger med det samme
create function public.ny_udgave_til_aftaler() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id, side_id)
  select a.id, new.id, a.spalter, a.hoejde_mm, a.placering_id, a.side_id
  from public.aftaler a
  where a.publikation_id = new.publikation_id and a.type = 'loebende' and a.status in ('aktiv', 'accepteret')
    and a.moenster <> 'valgte' and not new.aflyst
    and new.udgivelsesdato >= a.fra_dato and (a.til_dato is null or new.udgivelsesdato <= a.til_dato)
    and public.passer_moenster(a.moenster, a.fra_dato, new.udgivelsesdato)
  on conflict do nothing;
  return new;
end $$;
create trigger ny_udgave_til_aftaler after insert on public.udgaver for each row execute function public.ny_udgave_til_aftaler();

-- ─────────────────────────────────────────────────────────────
-- Pris pr. indrykning (samme prisfunktion som overalt)
-- ─────────────────────────────────────────────────────────────
-- Egenannonce: 0. Pakkepris: pakkeprisen delt ligeligt på ikke-aflyste indrykninger. Ellers beregn_pris med kundens rabat.
create function public.aftale_priser(p_aftale_id uuid)
returns table (indrykning_id uuid, brutto numeric, samlet_rabat numeric, netto numeric, pris_info text)
language plpgsql stable set search_path = '' as $$
declare
  a public.aftaler; v_pakke numeric; v_antal int; r record; b record;
begin
  select * into a from public.aftaler where id = p_aftale_id;
  if a.id is null then return; end if;
  select o.pakkepris into v_pakke from public.aftale_oekonomi o where o.aftale_id = a.id;
  select count(*) into v_antal from public.indrykninger where aftale_id = a.id and not aflyst;
  for r in select i.*, u.udgivelsesdato from public.indrykninger i join public.udgaver u on u.id = i.udgave_id
           where i.aftale_id = a.id order by u.udgivelsesdato loop
    indrykning_id := r.id;
    if r.aflyst then
      brutto := 0; samlet_rabat := 0; netto := 0; pris_info := 'Aflyst';
    elsif a.egenannonce then
      brutto := 0; samlet_rabat := 0; netto := 0; pris_info := 'Egenannonce';
    elsif v_pakke is not null then
      brutto := round(v_pakke / greatest(v_antal, 1), 2); samlet_rabat := 0; netto := brutto; pris_info := 'Pakkepris';
    else
      begin
        select * into b from public.beregn_pris(r.placering_id, r.spalter, r.hoejde_mm, r.udgivelsesdato, r.udgave_id, a.kunde_id, null);
        brutto := b.brutto; samlet_rabat := b.samlet_rabat; netto := b.netto; pris_info := b.pris_kilde;
      exception when others then
        brutto := null; samlet_rabat := null; netto := null; pris_info := sqlerrm;
      end;
    end if;
    return next;
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Rabataftale: når kunden det aftalte antal indrykninger inden for perioden?
-- ─────────────────────────────────────────────────────────────
create function public.rabataftale_status(p_kunde_id uuid)
returns table (trin_navn text, krav int, booket int, periode_fra date, periode_til date, mangler int)
language sql stable set search_path = '' as $$
  select t.navn, t.antal_indrykninger,
    (select count(*)::int from public.indrykninger i
       join public.aftaler a on a.id = i.aftale_id join public.udgaver u on u.id = i.udgave_id
      where a.kunde_id = p_kunde_id and not i.aflyst and a.status not in ('tilbud', 'aflyst') and not a.egenannonce
        and u.udgivelsesdato >= r.gyldig_fra
        and u.udgivelsesdato < (r.gyldig_fra + make_interval(months => t.periode_maaneder))::date),
    r.gyldig_fra, ((r.gyldig_fra + make_interval(months => t.periode_maaneder))::date - 1),
    greatest(0, t.antal_indrykninger - (select count(*)::int from public.indrykninger i
       join public.aftaler a on a.id = i.aftale_id join public.udgaver u on u.id = i.udgave_id
      where a.kunde_id = p_kunde_id and not i.aflyst and a.status not in ('tilbud', 'aflyst') and not a.egenannonce
        and u.udgivelsesdato >= r.gyldig_fra
        and u.udgivelsesdato < (r.gyldig_fra + make_interval(months => t.periode_maaneder))::date))
  from public.kunde_rabatter r join public.rabattrin t on t.id = r.trin_id
  where r.kunde_id = p_kunde_id and t.antal_indrykninger is not null
    and r.gyldig_fra <= current_date and (r.gyldig_til is null or r.gyldig_til >= current_date)
  order by r.gyldig_fra desc limit 1
$$;

-- ─────────────────────────────────────────────────────────────
-- Log og adgang
-- ─────────────────────────────────────────────────────────────
create trigger log_aftaler         after insert or update or delete on public.aftaler         for each row execute function public.log_aendring();
create trigger log_aftale_oekonomi after insert or update or delete on public.aftale_oekonomi for each row execute function public.log_aendring();
create trigger log_indrykninger    after insert or update or delete on public.indrykninger    for each row execute function public.log_aendring();

alter table public.aftaler         enable row level security;
alter table public.aftale_oekonomi enable row level security;
alter table public.indrykninger    enable row level security;
revoke all on public.aftaler, public.aftale_oekonomi, public.indrykninger from anon;
grant select, insert, update, delete on public.aftaler, public.aftale_oekonomi, public.indrykninger to authenticated;
grant usage on sequence public.ordrenummer_seq to authenticated;

-- Alle med kundeadgang ser aftaler og annoncer (layouterne laver annoncerne). Kun salg opretter og ændrer aftaler.
create policy "aftaler: se" on public.aftaler for select to authenticated using (public.kan_se_kunder());
create policy "aftaler: salg skriver" on public.aftaler for insert to authenticated with check (public.kan_se_salg());
create policy "aftaler: salg retter" on public.aftaler for update to authenticated using (public.kan_se_salg()) with check (public.kan_se_salg());
create policy "aftaler: admin sletter" on public.aftaler for delete to authenticated using (public.er_admin());
create policy "økonomi: kun salg" on public.aftale_oekonomi for all to authenticated using (public.kan_se_salg()) with check (public.kan_se_salg());
create policy "indrykninger: se" on public.indrykninger for select to authenticated using (public.kan_se_kunder());
create policy "indrykninger: salg opretter" on public.indrykninger for insert to authenticated with check (public.kan_se_salg());
-- Layouter må rette (kun side og note – håndhæves af triggeren)
create policy "indrykninger: ret" on public.indrykninger for update to authenticated using (public.kan_se_kunder()) with check (public.kan_se_kunder());
create policy "indrykninger: salg sletter" on public.indrykninger for delete to authenticated using (public.kan_se_salg());

revoke execute on function public.indrykning_foer_gem(), public.aftale_efter_gem(), public.ny_udgave_til_aftaler() from public, anon, authenticated;
revoke execute on function public.aftale_priser(uuid), public.rabataftale_status(uuid) from public, anon;
grant execute on function public.aftale_priser(uuid), public.rabataftale_status(uuid) to authenticated;
