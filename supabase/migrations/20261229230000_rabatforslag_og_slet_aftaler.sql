-- 1) Rabatforslag ved gem: "Årskunde" kun ved løbende annonce hver uge. Andre mønstre tælles, så kunden får det trin,
--    aftalen fortjener (fx hver anden uge = 26 indr. = 30 %). Aftaler fra annoncesystem.dk får intet forslag.
-- 2) Nye rabatter de seneste dage (til at rette rabatter givet med den gamle regel).
-- 3) Slet aftaler (salg: administrator, sælger, redaktør). Aldrig aftaler med fakturaer fra Deskflow.

create or replace function public.foreslaa_rabattrin(p_aftale_id uuid)
returns table (trin_id uuid, navn text, procent numeric, antal int, gyldig_fra date)
language plpgsql stable set search_path = '' as $$
declare a public.aftaler;
begin
  select * into a from public.aftaler where id = p_aftale_id;
  if a.id is null or a.egenannonce or a.status in ('aflyst', 'afsluttet') or a.importeret_fra is not null then return; end if;
  if exists (select 1 from public.kunde_rabatter r where r.kunde_id = a.kunde_id
             and (r.gyldig_til is null or r.gyldig_til >= a.fra_dato)) then return; end if;
  -- Årskunde (trin uden antal) kun når annoncen kommer hver uge uden slutdato
  if a.type = 'loebende' and a.til_dato is null and a.moenster = 'hver' then
    return query select t.id, t.navn, public.trin_procent(t.id, a.fra_dato),
        (select count(*)::int from public.indrykninger i join public.udgaver u on u.id = i.udgave_id
          where i.aftale_id = a.id and not i.aflyst and u.udgivelsesdato >= a.fra_dato
            and u.udgivelsesdato < (a.fra_dato + interval '12 months')::date), a.fra_dato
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

-- Rabatter oprettet siden en dato, med kundens annoncer og hvad Deskflow ville foreslå nu
create function public.nye_rabatter(p_siden date)
returns table (rabat_id uuid, kunde_id uuid, kunde text, kundenummer bigint, betegnelse text, procent numeric,
               gyldig_fra date, oprettet timestamptz, moenstre text, forslag text, forslag_procent numeric)
language sql stable security definer set search_path = '' as $$
  select r.id, k.id, k.navn, k.kundenummer, coalesce(nullif(r.betegnelse, ''), t.navn, ''),
         coalesce(r.procent, public.trin_procent(r.trin_id, r.gyldig_fra)), r.gyldig_fra, r.oprettet,
         (select string_agg(distinct a.moenster, ', ') from public.aftaler a where a.kunde_id = k.id and a.status not in ('aflyst', 'afsluttet')),
         (select f.navn from public.aftaler a cross join lateral (
            -- Forslag som om kunden ikke havde rabatten
            select t2.navn, public.trin_procent(t2.id, a.fra_dato) as procent from public.rabattrin t2
            where t2.aktiv and (
              (t2.antal_indrykninger is null and a.type = 'loebende' and a.til_dato is null and a.moenster = 'hver')
              or t2.antal_indrykninger <= (select count(*) from public.indrykninger i join public.aftaler x on x.id = i.aftale_id
                    join public.udgaver u on u.id = i.udgave_id
                   where x.kunde_id = k.id and not i.aflyst and not x.egenannonce and x.status not in ('aflyst', 'tilbud')
                     and u.udgivelsesdato >= a.fra_dato and u.udgivelsesdato < (a.fra_dato + make_interval(months => t2.periode_maaneder))::date))
            order by 2 desc limit 1) f
          where a.kunde_id = k.id and a.status not in ('aflyst', 'afsluttet') and not a.egenannonce
          order by a.fra_dato limit 1),
         (select f.procent from public.aftaler a cross join lateral (
            -- Forslag som om kunden ikke havde rabatten
            select t2.navn, public.trin_procent(t2.id, a.fra_dato) as procent from public.rabattrin t2
            where t2.aktiv and (
              (t2.antal_indrykninger is null and a.type = 'loebende' and a.til_dato is null and a.moenster = 'hver')
              or t2.antal_indrykninger <= (select count(*) from public.indrykninger i join public.aftaler x on x.id = i.aftale_id
                    join public.udgaver u on u.id = i.udgave_id
                   where x.kunde_id = k.id and not i.aflyst and not x.egenannonce and x.status not in ('aflyst', 'tilbud')
                     and u.udgivelsesdato >= a.fra_dato and u.udgivelsesdato < (a.fra_dato + make_interval(months => t2.periode_maaneder))::date))
            order by 2 desc limit 1) f
          where a.kunde_id = k.id and a.status not in ('aflyst', 'afsluttet') and not a.egenannonce
          order by a.fra_dato limit 1)
  from public.kunde_rabatter r join public.kunder k on k.id = r.kunde_id left join public.rabattrin t on t.id = r.trin_id
  where public.kan_se_salg() and r.oprettet >= p_siden
  order by r.oprettet desc
$$;

-- Slet aftaler. Fra annoncesystem.dk må også slettes (dubletter). Fakturerede (fra Deskflow) aldrig.
create function public.slet_aftaler(p_ids uuid[])
returns table (aftale_id uuid, ordrenummer bigint, titel text, slettet boolean, uger int, grund text)
language plpgsql security definer set search_path = '' as $$
declare a record; n int;
begin
  if not public.kan_se_salg() then raise exception 'Kun salg kan slette aftaler'; end if;
  for a in select x.id, x.ordrenummer, x.titel from public.aftaler x where x.id = any(p_ids) order by x.ordrenummer loop
    select count(*) into n from public.indrykninger i where i.aftale_id = a.id;
    aftale_id := a.id; ordrenummer := a.ordrenummer; titel := a.titel; uger := n;
    if exists (select 1 from public.faktura_linjer l where l.aftale_id = a.id
                  or l.indrykning_id in (select i.id from public.indrykninger i where i.aftale_id = a.id)) then
      slettet := false; grund := 'Har fakturaer'; return next; continue;
    end if;
    delete from public.betalingsfordeling b where b.aftale_id = a.id;
    delete from public.aftaler x where x.id = a.id;
    slettet := true; grund := null; return next;
  end loop;
end $$;

revoke execute on function public.nye_rabatter(date), public.slet_aftaler(uuid[]) from public, anon;
grant execute on function public.nye_rabatter(date), public.slet_aftaler(uuid[]) to authenticated;
