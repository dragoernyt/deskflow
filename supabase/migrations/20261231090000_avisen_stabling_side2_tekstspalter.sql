-- Avisen: side 2 kan have flere fyld-felter (fyld mellem stablede annoncer og resten af bredden),
-- og tekster kan stå i venstre eller højre spalte på siden (forsidebillede/forsidehistorie, leder/ugens pletskud).

drop index if exists public.aftaler_fyld_pr_dato;

-- Sæt alle fyld-felter på side 2 for en avis. p_felter: [{"spalter": 2, "hoejde_mm": 60}, …]
create function public.saet_fyld_side2_felter(p_udgave_id uuid, p_felter jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare u public.udgaver; v_kunde uuid; v_pl uuid; v_aftale uuid; f jsonb; v_nu text; v_oensket text; n int := 0;
begin
  if not public.kan_se_kunder() then raise exception 'Ingen adgang'; end if;
  select * into u from public.udgaver where id = p_udgave_id;
  if u.id is null then raise exception 'Udgaven findes ikke'; end if;
  select coalesce(string_agg(spalter || 'x' || round(hoejde_mm, 2), ',' order by spalter, hoejde_mm), '') into v_nu
    from public.aftaler where fyld and publikation_id = u.publikation_id and fra_dato = u.udgivelsesdato;
  select coalesce(string_agg((e ->> 'spalter') || 'x' || round((e ->> 'hoejde_mm')::numeric, 2), ',' order by (e ->> 'spalter')::int, (e ->> 'hoejde_mm')::numeric), '') into v_oensket
    from jsonb_array_elements(coalesce(p_felter, '[]'::jsonb)) e;
  if v_nu = v_oensket then
    update public.indrykninger i set sidenummer = 2, aflyst = false from public.aftaler a
     where a.id = i.aftale_id and a.fyld and a.publikation_id = u.publikation_id and a.fra_dato = u.udgivelsesdato and i.udgave_id = u.id
       and (i.sidenummer is distinct from 2 or i.aflyst);
    return 0;
  end if;
  delete from public.indrykninger where aftale_id in (select id from public.aftaler where fyld and publikation_id = u.publikation_id and fra_dato = u.udgivelsesdato);
  delete from public.aftaler where fyld and publikation_id = u.publikation_id and fra_dato = u.udgivelsesdato;
  if jsonb_array_length(coalesce(p_felter, '[]'::jsonb)) = 0 then return 0; end if;
  v_kunde := public.dragoer_nyt_kunde();
  select id into v_pl from public.placeringer where publikation_id = u.publikation_id and navn = 'Side 2' limit 1;
  for f in select * from jsonb_array_elements(p_felter) loop
    if coalesce((f ->> 'spalter')::int, 0) <= 0 or coalesce((f ->> 'hoejde_mm')::numeric, 0) <= 0 then continue; end if;
    insert into public.aftaler (kunde_id, publikation_id, titel, type, status, egenannonce, fyld, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
      values (v_kunde, u.publikation_id, 'Fyld side 2', 'engang', 'aktiv', true, true, u.udgivelsesdato, u.udgivelsesdato,
              (f ->> 'spalter')::int, round((f ->> 'hoejde_mm')::numeric, 2), v_pl)
      returning id into v_aftale;
    insert into public.indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, sidenummer, status)
      values (v_aftale, u.id, 1, (f ->> 'spalter')::int, round((f ->> 'hoejde_mm')::numeric, 2), v_pl, 2, 'kunde_godkendt');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.saet_fyld_side2_felter(uuid, jsonb) from public, anon;
grant execute on function public.saet_fyld_side2_felter(uuid, jsonb) to authenticated;

-- Tekstens plads på siden: hele bredden (tom), venstre eller højre spalte
alter table public.tekster add column sideplads text check (sideplads in ('venstre', 'hoejre'));
