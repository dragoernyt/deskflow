-- Avisen: sideplanen for de kommende aviser. Kan ses af alle, der ser aftaler, og af journalister
-- (journalister ser ikke kunder, så sideplanen kommer gennem denne funktion med kun det nødvendige).

create function public.kan_se_avisen() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.kan_se_kunder() or public.har_rolle('journalist')
$$;
revoke execute on function public.kan_se_avisen() from public, anon;
grant execute on function public.kan_se_avisen() to authenticated;

create function public.sideplan(p_fra date, p_til date)
returns table (
  id uuid, udgave_id uuid, loebenummer int, spalter int, hoejde_mm numeric, placering_id uuid, side_id uuid, sidenummer int,
  aftale_id uuid, ordrenummer bigint, titel text, aftalestatus text, redaktionelt boolean, fyld boolean, kunde_navn text, saelger_navn text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.kan_se_avisen() then raise exception 'Ingen adgang'; end if;
  return query
    select i.id, i.udgave_id, i.loebenummer::int, i.spalter::int, i.hoejde_mm::numeric, i.placering_id, i.side_id, i.sidenummer::int,
           a.id, a.ordrenummer::bigint, a.titel, a.status, a.redaktionelt, a.fyld, k.navn,
           coalesce(nullif(p.fulde_navn, ''), p.email)::text
      from public.indrykninger i
      join public.udgaver u on u.id = i.udgave_id
      join public.publikationer pub on pub.id = u.publikation_id and pub.har_print
      join public.aftaler a on a.id = i.aftale_id
      left join public.kunder k on k.id = a.kunde_id
      left join public.profiler p on p.id = coalesce(k.ansvarlig_id, k.saelger_id)
     where u.udgivelsesdato between p_fra and p_til and not u.aflyst
       and not i.aflyst and i.tillaeg_id is null and a.status <> 'aflyst';
end $$;
revoke execute on function public.sideplan(date, date) from public, anon;
grant execute on function public.sideplan(date, date) to authenticated;
