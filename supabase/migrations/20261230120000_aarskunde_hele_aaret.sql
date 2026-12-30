-- Årskunde: annoncen kommer hver uge, og aftalen varer mindst et år (52 uger, eller ingen slutdato).
-- Rettet 30/12: årsaftaler fra annoncesystem.dk har en slutdato og fik derfor kun "26 indrykninger" (30 %).
-- Datoen for en ny rabat regnes i dansk tid. Ny liste: årskunder, der har fået mindre end Årskunde-rabatten.

create function public.i_dag() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Europe/Copenhagen')::date $$;

create function public.er_aarsaftale(a public.aftaler) returns boolean
language sql immutable set search_path = '' as $$
  select a.moenster = 'hver' and a.type <> 'engang'
     and (a.til_dato is null or a.til_dato >= (a.fra_dato + interval '12 months' - interval '14 days')::date)
$$;

create or replace function public.foreslaa_rabattrin(p_aftale_id uuid)
returns table (trin_id uuid, navn text, procent numeric, antal int, gyldig_fra date, nuvaerende_procent numeric, nuvaerende text)
language plpgsql stable set search_path = '' as $$
declare a public.aftaler; v_fra date; v_nu numeric; v_nu_navn text; t record;
begin
  select * into a from public.aftaler where id = p_aftale_id;
  if a.id is null or a.egenannonce or a.status in ('aflyst', 'afsluttet') then return; end if;
  -- Aftaler fra annoncesystemet: rabatten kan tidligst gælde fra i dag
  v_fra := case when a.importeret_fra is not null then greatest(a.fra_dato, public.i_dag()) else a.fra_dato end;
  v_nu := public.gaeldende_rabat(a.kunde_id, v_fra);
  select coalesce(nullif(r.betegnelse, ''), rt.navn, 'Manuel rabat') into v_nu_navn
    from public.kunde_rabatter r left join public.rabattrin rt on rt.id = r.trin_id
   where r.kunde_id = a.kunde_id and r.gyldig_fra <= v_fra and (r.gyldig_til is null or r.gyldig_til >= v_fra)
   order by (r.procent is not null) desc, r.gyldig_fra desc, r.oprettet desc limit 1;

  -- Det trin, aftalerne giver: Årskunde ved hver uge i mindst et år, ellers efter antal annoncer i trinnets periode
  select x.* into t from (
    select rt.id, rt.navn, public.trin_procent(rt.id, v_fra) as procent,
           (select count(*)::int from public.indrykninger i join public.udgaver u on u.id = i.udgave_id
             where i.aftale_id = a.id and not i.aflyst and u.udgivelsesdato >= a.fra_dato
               and u.udgivelsesdato < (a.fra_dato + interval '12 months')::date) as antal
      from public.rabattrin rt
     where rt.aktiv and rt.antal_indrykninger is null and public.er_aarsaftale(a)
    union all
    select rt.id, rt.navn, public.trin_procent(rt.id, v_fra), c.antal
      from public.rabattrin rt
      cross join lateral (
        select count(*)::int as antal from public.indrykninger i
          join public.aftaler x on x.id = i.aftale_id join public.udgaver u on u.id = i.udgave_id
         where x.kunde_id = a.kunde_id and not i.aflyst and not x.egenannonce and x.status not in ('aflyst', 'tilbud')
           and u.udgivelsesdato >= a.fra_dato and u.udgivelsesdato < (a.fra_dato + make_interval(months => rt.periode_maaneder))::date) c
     where rt.aktiv and rt.antal_indrykninger is not null and c.antal >= rt.antal_indrykninger
  ) x order by x.procent desc nulls last limit 1;

  if t.id is null or coalesce(t.procent, 0) <= coalesce(v_nu, 0) then return; end if;
  trin_id := t.id; navn := t.navn; procent := t.procent; antal := t.antal; gyldig_fra := v_fra;
  nuvaerende_procent := case when v_nu_navn is null then null else v_nu end; nuvaerende := v_nu_navn;
  return next;
end $$;

create or replace function public.nye_rabatter(p_siden date)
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
              (t2.antal_indrykninger is null and public.er_aarsaftale(a))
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
              (t2.antal_indrykninger is null and public.er_aarsaftale(a))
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

-- Årskunder (aktive årsaftaler), som aftalerne giver en højere rabat end den, de har
create function public.aarskunder_uden_rabat()
returns table (kunde_id uuid, kunde text, kundenummer bigint, aftale_id uuid, titel text,
               nuvaerende text, nuvaerende_procent numeric, trin_id uuid, navn text, procent numeric, gyldig_fra date)
language sql stable security definer set search_path = '' as $$
  select * from (
    select distinct on (a.kunde_id) a.kunde_id, k.navn, k.kundenummer, a.id, a.titel,
           f.nuvaerende, f.nuvaerende_procent, f.trin_id, f.navn, f.procent, f.gyldig_fra
      from public.aftaler a
      join public.kunder k on k.id = a.kunde_id
      cross join lateral public.foreslaa_rabattrin(a.id) f
      join public.rabattrin rt on rt.id = f.trin_id and rt.antal_indrykninger is null
     where public.kan_se_salg() and public.er_aarsaftale(a) and not a.egenannonce
       and a.status not in ('aflyst', 'afsluttet', 'tilbud')
       and (a.til_dato is null or a.til_dato >= public.i_dag())
     order by a.kunde_id, f.gyldig_fra) x
  order by 2
$$;

revoke execute on function public.i_dag(), public.er_aarsaftale(public.aftaler), public.aarskunder_uden_rabat() from public, anon;
grant execute on function public.i_dag(), public.er_aarsaftale(public.aftaler), public.aarskunder_uden_rabat() to authenticated;
