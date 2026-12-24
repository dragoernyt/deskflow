-- Ny annoncetype "Færdigt materiale" (kunden leverer en færdig annonce).
-- Gentager er låst til Kunde godkendt: skifter status væk fra godkendt, bliver typen "Skal laves".

do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.indrykninger'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%annoncetype%' loop
    execute format('alter table public.indrykninger drop constraint %I', c);
  end loop;
end $$;
alter table public.indrykninger add constraint indrykninger_annoncetype_check
  check (annoncetype in ('skal_laves', 'gentager', 'faerdigt_materiale'));

create or replace function public.gentager_er_godkendt() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.annoncetype = 'gentager' and (tg_op = 'INSERT' or old.annoncetype is distinct from 'gentager') then
    new.status := 'kunde_godkendt';
  elsif tg_op = 'UPDATE' and new.annoncetype = 'gentager' and old.annoncetype = 'gentager'
        and new.status <> 'kunde_godkendt' and old.status is distinct from new.status then
    new.annoncetype := 'skal_laves';
  end if;
  return new;
end $$;
drop trigger gentager_er_godkendt on public.indrykninger;
create trigger gentager_er_godkendt before insert or update of annoncetype, status on public.indrykninger
  for each row execute function public.gentager_er_godkendt();

-- Flag gælder både "Skal laves" og "Færdigt materiale" (materialet skal stadig komme inden deadline)
create or replace function public.materialeflag()
returns table (indrykning_id uuid, aftale_id uuid, kunde_id uuid, kunde_navn text, ordrenummer int, loebenummer int,
               udgivelsesdato date, deadline timestamptz, niveau text, status text, modtager_id uuid)
language sql stable security definer set search_path = '' as $$
  select i.id, a.id, k.id, k.navn, a.ordrenummer, i.loebenummer, u.udgivelsesdato, d.dl,
         case when now() >= d.dl then 'roed' else 'gul' end, i.status, public.flag_modtager(k.id)
  from public.indrykninger i
  join public.aftaler a on a.id = i.aftale_id
  join public.kunder k on k.id = a.kunde_id
  join public.udgaver u on u.id = i.udgave_id
  cross join lateral (select public.deadline(u) as dl) d
  where public.kan_se_kunder()
    and not i.aflyst and not u.aflyst and a.status <> 'aflyst' and not a.egenannonce
    and i.annoncetype in ('skal_laves', 'faerdigt_materiale') and i.status in ('mangler_materiale', 'kunde_rykket')
    and u.udgivelsesdato >= current_date
    and d.dl is not null and now() >= d.dl - interval '24 hours'
  order by d.dl, k.navn
$$;
