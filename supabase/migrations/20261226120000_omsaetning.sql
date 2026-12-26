-- Trin 8: Omsætningsoversigt. Sælger gemmes på aftalen (R3b). Omsætning = faktureret (fakturalinjer) og booket
-- (det, der endnu ikke er faktureret, regnet med samme regler som faktureringen). Egne annoncer vises med deres værdi.
-- Administrator og Chef ser alt; en sælger ser kun sin egen omsætning (R4a). Alle beløb er uden moms.

alter table public.aftaler add column saelger_id uuid references public.profiler(id);
update public.aftaler a set saelger_id = k.saelger_id from public.kunder k where k.id = a.kunde_id and a.saelger_id is null;

create function public.aftale_saelger_standard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.saelger_id is null then select saelger_id into new.saelger_id from public.kunder where id = new.kunde_id; end if;
  return new;
end $$;
create trigger aftale_saelger_standard before insert on public.aftaler for each row execute function public.aftale_saelger_standard();

create function public.ser_al_omsaetning() returns boolean language sql stable security definer set search_path = '' as $$
  select public.er_admin() or public.har_rolle('chef')
$$;

create function public.omsaetning_linjer(p_fra date, p_til date, p_kunde_id uuid default null)
returns table (dato date, kilde text, kunde_id uuid, kunde text, saelger_id uuid, saelger text, medie text, produkt text, beloeb numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_alle boolean := public.ser_al_omsaetning();
begin
  if not (v_alle or public.har_rolle('saelger')) then raise exception 'Ingen adgang'; end if;
  return query
  with
  fakt as (   -- faktureret
    select f.fakturadato as dato, 'faktureret'::text as kilde,
           coalesce(f.modtager_kunde_id, a.kunde_id) as kunde_id,
           coalesce(a.saelger_id, mk.saelger_id) as saelger_id,
           case l.produkttype when 'annonce' then coalesce(pub.navn, 'Print') when 'gebyr' then 'Gebyr' else coalesce(m.navn, l.produkttype) end as medie,
           case l.produkttype when 'annonce' then 'print' else l.produkttype end as produkt,
           l.beloeb
      from public.faktura_linjer l
      join public.faktura_kladder f on f.id = l.kladde_id
      left join public.aftaler a on a.id = l.aftale_id
      left join public.publikationer pub on pub.id = a.publikation_id
      left join public.aftale_produkter p on p.id = l.produkt_id
      left join public.medier m on m.id = p.medie_id
      left join public.kunder mk on mk.id = f.modtager_kunde_id
     where f.fakturadato between p_fra and p_til
  ),
  print as (  -- booket print uden pakkepris, ikke faktureret
    select u.udgivelsesdato as dato, case when a.egenannonce then 'egen' else 'booket' end as kilde, a.kunde_id, a.saelger_id,
           pub.navn as medie, 'print'::text as produkt,
           case when a.egenannonce then bp.brutto else bp.netto end as beloeb
      from public.indrykninger i
      join public.udgaver u on u.id = i.udgave_id and not u.aflyst
      join public.publikationer pub on pub.id = u.publikation_id
      join public.aftaler a on a.id = i.aftale_id
      left join public.aftale_oekonomi o on o.aftale_id = a.id
      cross join lateral public.beregn_pris(i.placering_id, i.spalter, i.hoejde_mm, u.udgivelsesdato, u.id, a.kunde_id) bp
     where u.udgivelsesdato between p_fra and p_til and not i.aflyst and a.print
       and a.status in ('accepteret', 'aktiv', 'afsluttet') and (o.pakkepris is null or a.egenannonce)
       and (a.egenannonce or not exists (select 1 from public.faktura_linjer x where x.kilde_noegle = 'ind:' || i.id))
  ),
  pakke as (  -- booket pakkepris efter fakturaplanen, ikke faktureret
    select a.fra_dato as dato, 'booket'::text, a.kunde_id, a.saelger_id, pub.navn, 'print'::text, o.pakkepris
      from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id join public.publikationer pub on pub.id = a.publikation_id
     where o.fakturaplan = 'samlet_start' and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
       and a.fra_dato between p_fra and p_til
       and not exists (select 1 from public.faktura_linjer x where x.kilde_noegle = 'pakke:' || a.id || ':samlet')
    union all
    select x.dato, 'booket', a.kunde_id, a.saelger_id, pub.navn, 'print', round(o.pakkepris / x.n, 2)
      from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id join public.publikationer pub on pub.id = a.publikation_id
      join lateral (select ii.id, count(*) over () n, uu.udgivelsesdato dato from public.indrykninger ii join public.udgaver uu on uu.id = ii.udgave_id
                     where ii.aftale_id = a.id and not ii.aflyst and not uu.aflyst) x on true
     where o.fakturaplan in ('delt', 'efter_tryk') and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
       and x.dato between p_fra and p_til
       and not exists (select 1 from public.faktura_linjer y where y.kilde_noegle = 'pakke:' || x.id)
    union all
    select m.md, 'booket', a.kunde_id, a.saelger_id, pub.navn, 'print', round(o.pakkepris / m.n, 2)
      from public.aftaler a join public.aftale_oekonomi o on o.aftale_id = a.id join public.publikationer pub on pub.id = a.publikation_id
      join lateral (select g::date md, count(*) over () n
                      from generate_series(date_trunc('month', a.fra_dato),
                           date_trunc('month', coalesce(a.til_dato, (select max(uu.udgivelsesdato) from public.indrykninger ii join public.udgaver uu on uu.id = ii.udgave_id where ii.aftale_id = a.id), a.fra_dato)),
                           interval '1 month') g) m on true
     where o.fakturaplan = 'maanedlig' and not a.egenannonce and a.status in ('accepteret', 'aktiv', 'afsluttet')
       and m.md between p_fra and p_til
       and not exists (select 1 from public.faktura_linjer y where y.kilde_noegle = 'pakke:' || a.id || ':' || to_char(m.md, 'YYYY-MM'))
  ),
  online as ( -- booket online og SoMe (ved start), ikke faktureret
    select p.fra, case when a.egenannonce then 'egen' else 'booket' end, a.kunde_id, a.saelger_id, m.navn, m.type,
           case when a.egenannonce then coalesce(p.listevaerdi, p.pris) else public.produkt_pris(p) end
      from public.aftale_produkter p
      join public.medier m on m.id = p.medie_id
      join public.aftaler a on a.id = p.aftale_id
     where p.fra between p_fra and p_til and not p.aflyst and p.prismodel <> 'inkluderet'
       and a.status in ('accepteret', 'aktiv', 'afsluttet')
       and (a.egenannonce or not exists (select 1 from public.faktura_linjer x where x.kilde_noegle = 'prod:' || p.id))
  ),
  alle as (select * from fakt union all select * from print union all select * from pakke union all select * from online)
  select x.dato, x.kilde, x.kunde_id, k.navn, x.saelger_id, coalesce(nullif(pr.fulde_navn, ''), pr.email, 'Ingen sælger'), x.medie, x.produkt, x.beloeb
    from alle x
    left join public.kunder k on k.id = x.kunde_id
    left join public.profiler pr on pr.id = x.saelger_id
   where x.beloeb <> 0
     and (p_kunde_id is null or x.kunde_id = p_kunde_id)
     and (v_alle or x.saelger_id = auth.uid());
end $$;

revoke execute on function public.omsaetning_linjer(date, date, uuid), public.ser_al_omsaetning() from public, anon;
grant execute on function public.omsaetning_linjer(date, date, uuid), public.ser_al_omsaetning() to authenticated;
