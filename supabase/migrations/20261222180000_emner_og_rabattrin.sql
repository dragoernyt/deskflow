-- Emner (salg i gang, uden kundenummer), rabataftaler med trin og manuel rabat op til 100 %.

-- ─────────────────────────────────────────────────────────────
-- Emner
-- ─────────────────────────────────────────────────────────────
-- Status: emne (salg i gang) → aaben (kunde i hus) → lukket. Et emne har intet kundenummer og kommer ikke i e-conomic.
alter table public.kunder drop constraint kunder_status_check;
alter table public.kunder add constraint kunder_status_check check (status in ('emne', 'aaben', 'lukket'));
alter table public.kunder alter column kundenummer drop not null;
alter table public.kunder add constraint kunder_har_nummer check (status = 'emne' or kundenummer is not null);

-- Kundenummer tildeles, når kunden oprettes som kunde, eller når et emne bliver til kunde.
create or replace function public.kunde_foer_gem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kundenummer is null and new.status <> 'emne' then
    new.kundenummer := public.naeste_kundenummer(new.kategori);
  end if;
  if new.samtykke_markedsfoering and not coalesce(old.samtykke_markedsfoering, false) and new.samtykke_dato is null then
    new.samtykke_dato := current_date;
  end if;
  if not new.samtykke_markedsfoering then new.samtykke_dato := null; end if;
  new.opdateret := now();
  return new;
end $$;
revoke execute on function public.kunde_foer_gem() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- Kilde: nyt navn
-- ─────────────────────────────────────────────────────────────
update public.valgliste set navn = 'Kunden kontaktede os selv'
  where liste = 'kilde' and navn = 'Kunden henvendte sig';

-- ─────────────────────────────────────────────────────────────
-- Rabattrin (rettes i Indstillinger → Rabatter)
-- ─────────────────────────────────────────────────────────────
create table public.rabattrin (
  id                 uuid primary key default gen_random_uuid(),
  navn               text not null check (length(trim(navn)) > 0),
  -- Antal indrykninger, der skal til (tom for fx årskunde)
  antal_indrykninger int check (antal_indrykninger > 0),
  periode_maaneder   int not null default 12 check (periode_maaneder between 1 and 36),
  raekkefoelge       int not null default 0,
  aktiv              boolean not null default true,
  oprettet           timestamptz not null default now()
);

-- Procentsatser med gyldig-fra-dato. En ændring gælder fra datoen; tidligere fakturaer ændres aldrig.
create table public.rabattrin_satser (
  id         uuid primary key default gen_random_uuid(),
  trin_id    uuid not null references public.rabattrin(id) on delete cascade,
  procent    numeric(5,1) not null check (procent between 0 and 100),
  gyldig_fra date not null,
  oprettet   timestamptz not null default now(),
  unique (trin_id, gyldig_fra)
);

with t as (
  insert into public.rabattrin (navn, antal_indrykninger, periode_maaneder, raekkefoelge) values
    ('3 indrykninger', 3, 6, 1), ('6 indrykninger', 6, 6, 2), ('12 indrykninger', 12, 12, 3),
    ('26 indrykninger', 26, 12, 4), ('Årskunde', null, 12, 5)
  returning id, raekkefoelge
)
insert into public.rabattrin_satser (trin_id, procent, gyldig_fra)
select id, case raekkefoelge when 1 then 5 when 2 then 10 when 3 then 20 when 4 then 30 else 40 end, date '2000-01-01'
from t;

create function public.trin_procent(p_trin_id uuid, p_dato date default current_date) returns numeric
language sql stable set search_path = '' as $$
  select s.procent from public.rabattrin_satser s
  where s.trin_id = p_trin_id and s.gyldig_fra <= p_dato
  order by s.gyldig_fra desc limit 1
$$;

-- ─────────────────────────────────────────────────────────────
-- Kundens rabatter: enten et trin (rabataftale) eller en manuel procent (0–100), der går forud
-- ─────────────────────────────────────────────────────────────
alter table public.kunde_rabatter drop constraint kunde_rabatter_procent_check;
alter table public.kunde_rabatter alter column procent type numeric(5,1);
alter table public.kunde_rabatter alter column procent drop not null;
alter table public.kunde_rabatter add column trin_id uuid references public.rabattrin(id);
alter table public.kunde_rabatter add constraint kunde_rabatter_procent_check check (procent between 0 and 100);
alter table public.kunde_rabatter add constraint trin_eller_procent check ((trin_id is null) <> (procent is null));

-- Gældende rabat på en dato: en manuel rabat går forud for en rabataftale. Ellers 0.
create or replace function public.gaeldende_rabat(p_kunde_id uuid, p_dato date default current_date) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(
    (select r.procent from public.kunde_rabatter r
      where r.kunde_id = p_kunde_id and r.procent is not null
        and r.gyldig_fra <= p_dato and (r.gyldig_til is null or r.gyldig_til >= p_dato)
      order by r.gyldig_fra desc, r.oprettet desc limit 1),
    (select public.trin_procent(r.trin_id, p_dato) from public.kunde_rabatter r
      where r.kunde_id = p_kunde_id and r.trin_id is not null
        and r.gyldig_fra <= p_dato and (r.gyldig_til is null or r.gyldig_til >= p_dato)
      order by r.gyldig_fra desc, r.oprettet desc limit 1),
    0)
$$;

-- ─────────────────────────────────────────────────────────────
-- Log og adgang
-- ─────────────────────────────────────────────────────────────
create trigger log_rabattrin        after insert or update or delete on public.rabattrin        for each row execute function public.log_aendring();
create trigger log_rabattrin_satser after insert or update or delete on public.rabattrin_satser for each row execute function public.log_aendring();

alter table public.rabattrin        enable row level security;
alter table public.rabattrin_satser enable row level security;
revoke all on public.rabattrin, public.rabattrin_satser from anon;
grant select, insert, update, delete on public.rabattrin, public.rabattrin_satser to authenticated;

create policy "salg ser rabattrin" on public.rabattrin for select to authenticated using (public.kan_se_salg());
create policy "admin retter rabattrin" on public.rabattrin for all to authenticated
  using (public.er_admin()) with check (public.er_admin());
create policy "salg ser satser" on public.rabattrin_satser for select to authenticated using (public.kan_se_salg());
create policy "admin retter satser" on public.rabattrin_satser for all to authenticated
  using (public.er_admin()) with check (public.er_admin());

revoke execute on function public.trin_procent(uuid, date) from public, anon;
grant execute on function public.trin_procent(uuid, date) to authenticated;
