-- Sidenummer i den enkelte avis.
-- Aftalen siger "hvor den skal stå" (navngiven side eller hvor der er plads).
-- Hver uge (indrykning) kan få et konkret sidenummer i netop den avis.
-- Tomt sidenummer = følg aftalens side (navngiven side regnes ud fra avisens antal sider).

alter table public.indrykninger add column sidenummer int check (sidenummer between 1 and 96);

-- Avisens antal sider: udgavens eget tal, ellers publikationens standard
create function public.antal_sider(p_udgave_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(u.antal_sider, p.standard_antal_sider)
  from public.udgaver u join public.publikationer p on p.id = u.publikation_id
  where u.id = p_udgave_id
$$;
revoke execute on function public.antal_sider(uuid) from public, anon;
grant execute on function public.antal_sider(uuid) to authenticated;

-- Flag på aftaler, hvis annonce står på en side, der ikke findes i avisen længere
create function public.flag_tabte_sider(p_udgave_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_antal int := public.antal_sider(p_udgave_id);
  r record;
begin
  for r in
    select i.aftale_id, i.sidenummer, u.udgivelsesdato
    from public.indrykninger i join public.udgaver u on u.id = i.udgave_id
    where i.udgave_id = p_udgave_id and not i.aflyst and i.sidenummer > v_antal
  loop
    if not exists (select 1 from public.aftale_noter n where n.aftale_id = r.aftale_id and n.type = 'flag' and not n.loest
                   and n.overskrift = format('Side %s findes ikke i uge %s', r.sidenummer, extract(week from r.udgivelsesdato)::int)) then
      insert into public.aftale_noter (aftale_id, type, overskrift, tekst)
      values (r.aftale_id, 'flag', format('Side %s findes ikke i uge %s', r.sidenummer, extract(week from r.udgivelsesdato)::int),
              format('Avisen den %s har nu %s sider. Vælg en ny side til annoncen.', to_char(r.udgivelsesdato, 'DD.MM.YYYY'), v_antal));
    end if;
  end loop;
end $$;
revoke execute on function public.flag_tabte_sider(uuid) from public, anon, authenticated;

create function public.udgave_sider_aendret() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.flag_tabte_sider(new.id);
  return null;
end $$;
create trigger udgave_sider_aendret after update of antal_sider on public.udgaver
  for each row when (old.antal_sider is distinct from new.antal_sider)
  execute function public.udgave_sider_aendret();

-- Ændres standarden, tjekkes kommende udgaver, der følger standarden
create function public.standard_sider_aendret() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u record;
begin
  for u in select id from public.udgaver where publikation_id = new.id and antal_sider is null and udgivelsesdato >= current_date loop
    perform public.flag_tabte_sider(u.id);
  end loop;
  return null;
end $$;
create trigger standard_sider_aendret after update of standard_antal_sider on public.publikationer
  for each row when (old.standard_antal_sider is distinct from new.standard_antal_sider)
  execute function public.standard_sider_aendret();

revoke execute on function public.udgave_sider_aendret(), public.standard_sider_aendret() from public, anon, authenticated;
