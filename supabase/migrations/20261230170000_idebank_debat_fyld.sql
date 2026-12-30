-- Idébank i Byline, kategorien Dragørdebatten og "+ Fyld" på en side i Avisen.

-- ── Kategorien Dragørdebatten (kode 'debat'). Må stå på alle sider ──
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.tekster'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kategori%' loop
    execute format('alter table public.tekster drop constraint %I', c);
  end loop;
end $$;
alter table public.tekster add constraint tekster_kategori_check
  check (kategori in ('nyhed', 'erhverv', 'kultur', 'sport', 'portraet', 'bloed', 'nyhed_bloed', 'debat'));

-- ── Idébanken ──
create table public.tekst_ideer (
  id                uuid primary key default gen_random_uuid(),
  publikation_id    uuid not null references public.publikationer(id),
  titel             text not null default '',
  beskrivelse       text not null default '',
  kategori          text check (kategori in ('nyhed', 'erhverv', 'kultur', 'sport', 'portraet', 'bloed', 'nyhed_bloed', 'debat')),
  kilde             text not null default '',
  kilde_telefon     text not null default '',
  link              text not null default '',
  bedst_foer        date,
  oensket_udgave_id uuid references public.udgaver(id) on delete set null,
  status            text not null default 'ledig' check (status in ('ledig', 'tildelt', 'brugt', 'afvist')),
  journalist_id     uuid references public.profiler(id) on delete set null,
  tildelt_af        uuid references public.profiler(id) on delete set null,
  tildelt           timestamptz,
  tildelt_set       timestamptz,                 -- journalisten har set tildelingen (flaget er væk)
  tekst_id          uuid references public.tekster(id) on delete set null,
  afvist_grund      text not null default '',
  foreslaaet_af     uuid default auth.uid() references public.profiler(id) on delete set null,
  oprettet          timestamptz not null default now(),
  opdateret         timestamptz not null default now()
);
create index tekst_ideer_status on public.tekst_ideer (status);
create index tekst_ideer_journalist on public.tekst_ideer (journalist_id) where status = 'tildelt';

create function public.er_redaktoer() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.har_rolle('redaktor') or public.har_rolle('administrator')
$$;

-- Regler: alle interne foreslår og ser. Kun redaktør/administrator afviser, sletter og tildeler andre.
-- En journalist kan selv tage en ledig idé ("Jeg tager den") og give den fra sig igen.
create function public.ide_foer_gem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.opdateret := now();
  if tg_op = 'INSERT' then
    new.foreslaaet_af := coalesce(new.foreslaaet_af, auth.uid());
  end if;
  if new.journalist_id is distinct from (case when tg_op = 'UPDATE' then old.journalist_id end) then
    if new.journalist_id is not null and new.journalist_id is distinct from auth.uid() and not public.er_redaktoer() and auth.uid() is not null then
      raise exception 'Kun en redaktør kan tildele en idé til en anden';
    end if;
    if tg_op = 'UPDATE' and old.journalist_id is not null and old.journalist_id is distinct from auth.uid() and not public.er_redaktoer() and auth.uid() is not null then
      raise exception 'Idéen er tildelt en anden';
    end if;
    new.tildelt := case when new.journalist_id is null then null else now() end;
    new.tildelt_af := case when new.journalist_id is null then null else auth.uid() end;
    -- Tager man selv idéen, er der intet flag
    new.tildelt_set := case when new.journalist_id is not null and new.journalist_id is distinct from auth.uid() then null else now() end;
    if new.status in ('ledig', 'tildelt') then new.status := case when new.journalist_id is null then 'ledig' else 'tildelt' end; end if;
  end if;
  if new.status = 'afvist' and (tg_op = 'INSERT' or old.status <> 'afvist') and not public.er_redaktoer() and auth.uid() is not null then
    raise exception 'Kun en redaktør kan afvise en idé';
  end if;
  return new;
end $$;
create trigger ide_foer_gem before insert or update on public.tekst_ideer for each row execute function public.ide_foer_gem();

alter table public.tekst_ideer enable row level security;
create policy "ideer: interne ser" on public.tekst_ideer for select to authenticated using (public.er_intern());
create policy "ideer: interne foreslår" on public.tekst_ideer for insert to authenticated with check (public.er_intern());
create policy "ideer: interne retter" on public.tekst_ideer for update to authenticated using (public.er_intern()) with check (public.er_intern());
create policy "ideer: redaktører sletter" on public.tekst_ideer for delete to authenticated using (public.er_redaktoer());
grant select, insert, update, delete on public.tekst_ideer to authenticated;

-- Gør til tekst: samme titel, kategori og journalist, status Journalist. Ønsket avis, ellers næste avis
create function public.ide_til_tekst(p_ide_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.tekst_ideer; v_udgave uuid; v_tekst uuid;
begin
  if not public.er_intern() then raise exception 'Ingen adgang'; end if;
  select * into i from public.tekst_ideer where id = p_ide_id for update;
  if i.id is null then raise exception 'Idéen findes ikke'; end if;
  if i.status = 'brugt' then raise exception 'Idéen er allerede brugt'; end if;
  select u.id into v_udgave from public.udgaver u
   where u.id = i.oensket_udgave_id and not u.aflyst and u.byline_afsluttet is null;
  if v_udgave is null then v_udgave := public.naeste_udgave(i.publikation_id); end if;
  insert into public.tekster (publikation_id, titel, journalist_id, kategori, status, udgave_id, kommentar)
  values (i.publikation_id, i.titel, i.journalist_id, i.kategori, 'journalist', v_udgave, '')
  returning id into v_tekst;
  if nullif(trim(concat_ws(E'\n', nullif(i.beskrivelse, ''), nullif('Kilde: ' || nullif(trim(concat_ws(' ', i.kilde, i.kilde_telefon)), ''), 'Kilde: '), nullif(i.link, ''))), '') is not null then
    -- Direkte kommentar uden modtagere: står i tråden, men giver ingen flag
    insert into public.tekst_kommentarer (tekst_id, tekst, forfatter_id, direkte)
    values (v_tekst, 'Fra idébanken: ' || trim(concat_ws(E'\n', nullif(i.beskrivelse, ''), case when trim(concat_ws(' ', i.kilde, i.kilde_telefon)) <> '' then 'Kilde: ' || trim(concat_ws(' ', i.kilde, i.kilde_telefon)) end, nullif(i.link, ''))), auth.uid(), true);
  end if;
  update public.tekst_ideer set status = 'brugt', tekst_id = v_tekst where id = i.id;
  return v_tekst;
end $$;

-- Idéer tildelt mig af en anden, som jeg ikke har set (flag på forsiden)
create function public.mine_ide_flag() returns table (id uuid, titel text, tildelt timestamptz, fra text, bedst_foer date)
language sql stable security definer set search_path = '' as $$
  select i.id, i.titel, i.tildelt, coalesce(nullif(p.fulde_navn, ''), p.email)::text, i.bedst_foer
    from public.tekst_ideer i left join public.profiler p on p.id = i.tildelt_af
   where i.journalist_id = auth.uid() and i.status = 'tildelt' and i.tildelt_set is null
   order by i.tildelt
$$;
create function public.ide_set(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.tekst_ideer set tildelt_set = now() where id = p_id and journalist_id = auth.uid()
$$;

-- Tekster med status Idé flyttes til idébanken, og status Idé udgår
insert into public.tekst_ideer (publikation_id, titel, beskrivelse, kategori, oensket_udgave_id, status, journalist_id, tildelt, tildelt_set, foreslaaet_af, oprettet)
select t.publikation_id, t.titel, t.kommentar, t.kategori, t.udgave_id,
       case when t.journalist_id is null then 'ledig' else 'tildelt' end, t.journalist_id,
       case when t.journalist_id is not null then now() end, now(), t.oprettet_af, t.oprettet
  from public.tekster t
 where t.status = 'ide' and not exists (select 1 from public.tekster b where b.hoved_id = t.id and b.status <> 'ide');
delete from public.tekster t
 where t.status = 'ide' and not exists (select 1 from public.tekster b where b.hoved_id = t.id and b.status <> 'ide');
update public.tekster set status = 'journalist' where status = 'ide';
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.tekster'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%''klar''%' loop
    execute format('alter table public.tekster drop constraint %I', c);
  end loop;
end $$;
alter table public.tekster alter column status set default 'journalist';
alter table public.tekster add constraint tekster_status_check
  check (status in ('journalist', 'redaktoer', 'korrektur', 'retur', 'xml', 'klar'));

-- Serier: en ny B-, C- … tekst starter som Journalist (før: Idé)
create or replace function public.ny_serietekst(p_hoved_id uuid) returns uuid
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
  values (h.publikation_id, '', h.journalist_id, h.kategori, 'journalist', h.udgave_id, h.id, nyt)
  returning id into ny_id;
  return ny_id;
end $$;

-- ── "+ Fyld" på en bestemt side i én avis (administrator, redaktør, layouter) ──
create function public.fyld_paa_side(p_udgave_id uuid, p_sidenummer int, p_titel text, p_spalter int, p_hoejde_mm numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.udgaver; v_pl uuid; v_aftale uuid; v_max int;
begin
  if not (public.er_redaktoer() or public.har_rolle('layouter')) then raise exception 'Kun administrator, redaktør og layouter kan lave fyld'; end if;
  select * into u from public.udgaver where id = p_udgave_id;
  if u.id is null then raise exception 'Avisen findes ikke'; end if;
  select spalter into v_max from public.publikationer where id = u.publikation_id;
  if coalesce(p_spalter, 0) < 1 or p_spalter > coalesce(v_max, 8) or coalesce(p_hoejde_mm, 0) <= 0 then raise exception 'Ugyldig størrelse'; end if;
  select id into v_pl from public.placeringer where publikation_id = u.publikation_id and navn = 'Fri placering' limit 1;
  insert into public.aftaler (kunde_id, publikation_id, titel, type, status, egenannonce, fyldannonce, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
    values (public.dragoer_nyt_kunde(), u.publikation_id, coalesce(nullif(trim(p_titel), ''), 'Fyld'), 'engang', 'aktiv', true, true,
            u.udgivelsesdato, u.udgivelsesdato, p_spalter, p_hoejde_mm, v_pl)
    returning id into v_aftale;
  insert into public.indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, sidenummer, annoncetype, status)
    values (v_aftale, u.id, 1, p_spalter, p_hoejde_mm, v_pl, p_sidenummer, 'gentager', 'kunde_godkendt');
  return v_aftale;
end $$;

-- Fjern en fyld, der kun står i én avis
create function public.fjern_fyld(p_aftale_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.er_redaktoer() or public.har_rolle('layouter') or public.kan_se_salg()) then raise exception 'Ingen adgang'; end if;
  if not exists (select 1 from public.aftaler where id = p_aftale_id and fyldannonce and type = 'engang') then
    raise exception 'Kun fyld i én avis kan fjernes her. Faste fyldannoncer aflyses på aftalen';
  end if;
  delete from public.indrykninger where aftale_id = p_aftale_id;
  delete from public.aftaler where id = p_aftale_id;
end $$;

revoke execute on function public.er_redaktoer(), public.ide_til_tekst(uuid), public.mine_ide_flag(), public.ide_set(uuid),
  public.fyld_paa_side(uuid, int, text, int, numeric), public.fjern_fyld(uuid) from public, anon;
grant execute on function public.er_redaktoer(), public.ide_til_tekst(uuid), public.mine_ide_flag(), public.ide_set(uuid),
  public.fyld_paa_side(uuid, int, text, int, numeric), public.fjern_fyld(uuid) to authenticated;
revoke execute on function public.ide_foer_gem() from public, anon, authenticated;
