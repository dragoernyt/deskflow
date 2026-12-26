-- Sovende kunder: en kunde med historik, som ikke har haft annoncer (print, online eller SoMe) i et halvt år og
-- intet har booket fremover. Kunden kommer på salgslisten (Emne) og sælgeren får et flag, til det er set.

alter table public.kunder add column sovende_siden date;          -- dagen efter sidste aktivitet + et halvt år
alter table public.kunder add column sovende_set boolean not null default false;   -- sælgeren har set flaget

-- Kundens seneste aktivitet til og med i dag, og om der er noget booket fremover
create function public.kunde_aktivitet(p_kunde uuid) returns table (sidste date, fremover boolean)
language sql stable security definer set search_path = '' as $$
  with a as (
    select u.udgivelsesdato d from public.indrykninger i join public.udgaver u on u.id = i.udgave_id join public.aftaler f on f.id = i.aftale_id
     where f.kunde_id = p_kunde and not i.aflyst and not u.aflyst and f.status <> 'aflyst'
    union all
    select least(p.til, greatest(p.fra, current_date)) from public.aftale_produkter p join public.aftaler f on f.id = p.aftale_id
     where f.kunde_id = p_kunde and not p.aflyst and f.status <> 'aflyst'
  )
  select max(d) filter (where d <= current_date), bool_or(d > current_date) from a
$$;

-- Opdatér, hvem der er sovende (kaldes, når forsiden, kartoteket eller salgstavlen åbnes; den er hurtig og kan kaldes ofte)
create function public.opdater_sovende() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  if not public.kan_se_kunder() then return 0; end if;
  for r in
    select k.id, k.sovende_siden, x.sidste, coalesce(x.fremover, false) fremover
      from public.kunder k cross join lateral public.kunde_aktivitet(k.id) x
     where k.status <> 'lukket'
  loop
    if r.sidste is not null and not r.fremover and r.sidste < current_date - interval '6 months' then
      if r.sovende_siden is null then
        update public.kunder set sovende_siden = (r.sidste + interval '6 months')::date, sovende_set = false where id = r.id;
        -- på salgslisten som emne, hvis der ikke allerede er et salg i gang
        insert into public.kunde_salg (kunde_id, salgsstatus) values (r.id, 'emne')
          on conflict (kunde_id) do update set salgsstatus = 'emne', opdateret = now()
          where public.kunde_salg.salgsstatus in ('vundet', 'tabt', 'ikke_nu');
        v_n := v_n + 1;
      end if;
    elsif r.sovende_siden is not null then
      update public.kunder set sovende_siden = null, sovende_set = false where id = r.id;   -- vågnet igen
    end if;
  end loop;
  return v_n;
end $$;

-- Kartoteket
create function public.sovende_kunder()
returns table (id uuid, navn text, kundenummer bigint, saelger_id uuid, sovende_siden date, sidste date, sovende_set boolean,
               sidste_aftale_id uuid, sidste_annonce text, omsaetning_sidste_aar numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.kan_se_kunder() then raise exception 'Ingen adgang'; end if;
  return query
    select k.id, k.navn, k.kundenummer, k.saelger_id, k.sovende_siden, x.sidste, k.sovende_set,
           la.id, la.tekst,
           case when public.kan_se_salg() then (
             select coalesce(sum(l.beloeb), 0) from public.faktura_linjer l join public.faktura_kladder f on f.id = l.kladde_id
              where f.modtager_kunde_id = k.id and extract(year from f.fakturadato) = extract(year from current_date) - 1
           ) + (
             select coalesce(sum(bp.netto), 0) from public.indrykninger i join public.udgaver u on u.id = i.udgave_id join public.aftaler a on a.id = i.aftale_id
               cross join lateral public.beregn_pris(i.placering_id, i.spalter, i.hoejde_mm, u.udgivelsesdato, u.id, a.kunde_id) bp
              where a.kunde_id = k.id and not i.aflyst and not a.egenannonce and extract(year from u.udgivelsesdato) = extract(year from current_date) - 1
                and not exists (select 1 from public.faktura_linjer z where z.kilde_noegle = 'ind:' || i.id)
           ) end
      from public.kunder k
      cross join lateral public.kunde_aktivitet(k.id) x
      left join lateral (
        select a.id, a.spalter || ' × ' || public.tal_dk(a.hoejde_mm) || ' mm · ' || coalesce(p.navn, '') || coalesce(' · ' || nullif(a.titel, ''), '') tekst
          from public.aftaler a left join public.placeringer p on p.id = a.placering_id
         where a.kunde_id = k.id and a.status <> 'aflyst' order by a.fra_dato desc limit 1) la on true
     where k.sovende_siden is not null
     order by k.sovende_siden desc, k.navn;
end $$;

-- Flag til sælgeren: kunder, der er blevet sovende og ikke er set
create function public.sovende_flag() returns table (id uuid, navn text, sovende_siden date)
language sql stable security definer set search_path = '' as $$
  select k.id, k.navn, k.sovende_siden from public.kunder k
   where k.sovende_siden is not null and not k.sovende_set and public.kan_se_kunder()
     and (public.flag_modtager(k.id) = auth.uid() or (public.flag_modtager(k.id) is null and public.er_admin()))
   order by k.sovende_siden desc
$$;
create function public.sovende_set(p_kunde uuid) returns void
language sql security definer set search_path = '' as $$
  update public.kunder set sovende_set = true where id = p_kunde and public.kan_se_kunder()
$$;

revoke execute on function public.kunde_aktivitet(uuid), public.opdater_sovende(), public.sovende_kunder(), public.sovende_flag(), public.sovende_set(uuid) from public, anon;
grant execute on function public.kunde_aktivitet(uuid), public.opdater_sovende(), public.sovende_kunder(), public.sovende_flag(), public.sovende_set(uuid) to authenticated;
