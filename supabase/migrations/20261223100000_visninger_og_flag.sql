-- Huskede visninger pr. bruger, noter og flag på aftaler, forslag til rabataftale og kundens næste annonce.

-- ─────────────────────────────────────────────────────────────
-- Huskede valg (kolonner, sortering, filtre) pr. bruger
-- ─────────────────────────────────────────────────────────────
alter table public.profiler add column visninger jsonb not null default '{}'::jsonb;

-- Visninger logges ikke i aktivitetsloggen (det er kun opsætning af skærmen)
create or replace function public.log_aendring() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_foer jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_efter jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_id text;
begin
  if tg_table_name = 'profiler' then
    v_foer := v_foer - 'visninger' - 'opdateret'; v_efter := v_efter - 'visninger' - 'opdateret';
  end if;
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
-- Noter og flag på aftaler
-- ─────────────────────────────────────────────────────────────
create table public.aftale_noter (
  id          uuid primary key default gen_random_uuid(),
  aftale_id   uuid not null references public.aftaler(id) on delete cascade,
  type        text not null default 'note' check (type in ('note', 'flag')),
  overskrift  text not null check (length(trim(overskrift)) > 0),
  tekst       text not null default '',
  bruger_id   uuid default auth.uid() references public.profiler(id),
  tidspunkt   timestamptz not null default now(),
  -- Et flag står, indtil nogen markerer det som løst
  loest       boolean not null default false,
  loest_af    uuid references public.profiler(id),
  loest_tid   timestamptz
);
create index aftale_noter_aftale on public.aftale_noter (aftale_id, tidspunkt desc);

-- Noter og flag kommer også i kundens journal
create function public.aftale_note_til_journal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_kunde uuid; v_ordre bigint;
begin
  select kunde_id, ordrenummer into v_kunde, v_ordre from public.aftaler where id = new.aftale_id;
  insert into public.kunde_journal (kunde_id, type, tekst, bruger_id, tidspunkt)
  values (v_kunde, 'journal',
          case when new.type = 'flag' then '⚑ ' else '' end || 'Aftale ' || v_ordre || ': ' || new.overskrift
            || case when new.tekst <> '' then E'\n' || new.tekst else '' end,
          new.bruger_id, new.tidspunkt);
  return new;
end $$;
create trigger aftale_note_til_journal after insert on public.aftale_noter
  for each row execute function public.aftale_note_til_journal();

create function public.aftale_note_loest() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.loest and not old.loest then new.loest_af := auth.uid(); new.loest_tid := now(); end if;
  if not new.loest then new.loest_af := null; new.loest_tid := null; end if;
  return new;
end $$;
create trigger aftale_note_loest before update on public.aftale_noter
  for each row execute function public.aftale_note_loest();
create trigger log_aftale_noter after insert or update or delete on public.aftale_noter
  for each row execute function public.log_aendring();

alter table public.aftale_noter enable row level security;
revoke all on public.aftale_noter from anon;
grant select, insert, update, delete on public.aftale_noter to authenticated;
-- Alle med kundeadgang (også grafikere) kan skrive noter og flag og markere flag som løst
create policy "noter: se" on public.aftale_noter for select to authenticated using (public.kan_se_kunder());
create policy "noter: skriv" on public.aftale_noter for insert to authenticated
  with check (public.kan_se_kunder() and bruger_id = auth.uid());
create policy "noter: løs" on public.aftale_noter for update to authenticated
  using (public.kan_se_kunder()) with check (public.kan_se_kunder());
create policy "noter: slet egne" on public.aftale_noter for delete to authenticated
  using (bruger_id = auth.uid() or public.er_admin());

-- ─────────────────────────────────────────────────────────────
-- Forslag til rabataftale, når en aftale gemmes
-- ─────────────────────────────────────────────────────────────
-- Har kunden ingen rabat, foreslås: Årskunde for en løbende aftale uden slutdato,
-- ellers det højeste trin, kundens annoncer når inden for trinnets periode fra aftalens start.
create function public.foreslaa_rabattrin(p_aftale_id uuid)
returns table (trin_id uuid, navn text, procent numeric, antal int, gyldig_fra date)
language plpgsql stable set search_path = '' as $$
declare a public.aftaler;
begin
  select * into a from public.aftaler where id = p_aftale_id;
  if a.id is null or a.egenannonce or a.status in ('aflyst', 'afsluttet') then return; end if;
  if exists (select 1 from public.kunde_rabatter r where r.kunde_id = a.kunde_id
             and (r.gyldig_til is null or r.gyldig_til >= a.fra_dato)) then return; end if;
  if a.type = 'loebende' and a.til_dato is null then
    return query select t.id, t.navn, public.trin_procent(t.id, a.fra_dato), null::int, a.fra_dato
      from public.rabattrin t where t.aktiv and t.antal_indrykninger is null order by t.raekkefoelge limit 1;
    if found then return; end if;
  end if;
  return query
    select t.id, t.navn, public.trin_procent(t.id, a.fra_dato), c.antal, a.fra_dato
    from public.rabattrin t
    cross join lateral (
      select count(*)::int as antal from public.indrykninger i
        join public.aftaler x on x.id = i.aftale_id join public.udgaver u on u.id = i.udgave_id
       where x.kunde_id = a.kunde_id and not i.aflyst and not x.egenannonce and x.status not in ('aflyst', 'tilbud')
         and u.udgivelsesdato >= a.fra_dato and u.udgivelsesdato < (a.fra_dato + make_interval(months => t.periode_maaneder))::date
    ) c
    where t.aktiv and t.antal_indrykninger is not null and c.antal >= t.antal_indrykninger
    order by public.trin_procent(t.id, a.fra_dato) desc limit 1;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Kundens næste annonce og antal aktive aftaler (til kundelisten)
-- ─────────────────────────────────────────────────────────────
create function public.kunder_annonceinfo()
returns table (kunde_id uuid, naeste_annonce date, aktive_aftaler int)
language sql stable set search_path = '' as $$
  select a.kunde_id,
         min(u.udgivelsesdato) filter (where u.udgivelsesdato >= current_date and not i.aflyst),
         count(distinct a.id) filter (where a.status in ('tilbud', 'accepteret', 'aktiv'))::int
  from public.aftaler a
  left join public.indrykninger i on i.aftale_id = a.id
  left join public.udgaver u on u.id = i.udgave_id
  group by a.kunde_id
$$;

-- Priser for alle annoncer i en periode (Uge-visningen). Samme beregning som på aftalen.
create function public.priser_i_periode(p_fra date, p_til date)
returns table (indrykning_id uuid, netto numeric, pris_info text)
language sql stable set search_path = '' as $$
  select p.indrykning_id, p.netto, p.pris_info
  from (select distinct i.aftale_id from public.indrykninger i join public.udgaver u on u.id = i.udgave_id
         where u.udgivelsesdato between p_fra and p_til) x
  cross join lateral public.aftale_priser(x.aftale_id) p
  join public.indrykninger i on i.id = p.indrykning_id
  join public.udgaver u on u.id = i.udgave_id
  where u.udgivelsesdato between p_fra and p_til
$$;

revoke execute on function public.aftale_note_til_journal(), public.aftale_note_loest() from public, anon, authenticated;
revoke execute on function public.foreslaa_rabattrin(uuid), public.kunder_annonceinfo(), public.priser_i_periode(date, date) from public, anon;
grant execute on function public.foreslaa_rabattrin(uuid), public.kunder_annonceinfo(), public.priser_i_periode(date, date) to authenticated;
