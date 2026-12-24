-- "Fyld side 2": når der er plads tilbage i hullet på side 2 (8 spalter × 130 mm over kolofonen),
-- laves en egenannonce under kunden Dragør Nyt, der fylder resten. Den tæller som annonce.
-- Sideoversigten regner ud, hvor meget der mangler, og kalder sæt_fyld_side2 (0 spalter = fjern).

alter table public.aftaler add column fyld boolean not null default false;
alter table public.aftaler add constraint fyld_er_egen check (not fyld or egenannonce);
create unique index aftaler_fyld_pr_dato on public.aftaler (publikation_id, fra_dato) where fyld;

create function public.saet_fyld_side2(p_udgave_id uuid, p_spalter int, p_hoejde_mm numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  u public.udgaver;
  v_kunde uuid;
  v_pl uuid;
  v_aftale uuid;
begin
  if not public.kan_se_kunder() then raise exception 'Ingen adgang'; end if;
  select * into u from public.udgaver where id = p_udgave_id;
  if u.id is null then raise exception 'Udgaven findes ikke'; end if;
  select id into v_aftale from public.aftaler where fyld and publikation_id = u.publikation_id and fra_dato = u.udgivelsesdato;

  if coalesce(p_spalter, 0) <= 0 or coalesce(p_hoejde_mm, 0) <= 0 then
    if v_aftale is not null then
      delete from public.indrykninger where aftale_id = v_aftale;
      delete from public.aftaler where id = v_aftale;
    end if;
    return null;
  end if;

  if v_aftale is null then
    select id into v_kunde from public.kunder where navn = 'Dragør Nyt' and kategori = 'erhverv' order by kundenummer limit 1;
    if v_kunde is null then
      insert into public.kunder (navn, kategori) values ('Dragør Nyt', 'erhverv') returning id into v_kunde;
    end if;
    select id into v_pl from public.placeringer where publikation_id = u.publikation_id and navn = 'Side 2' limit 1;
    insert into public.aftaler (kunde_id, publikation_id, titel, type, status, egenannonce, fyld, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
      values (v_kunde, u.publikation_id, 'Fyld side 2', 'engang', 'aktiv', true, true, u.udgivelsesdato, u.udgivelsesdato, p_spalter, p_hoejde_mm, v_pl)
      returning id into v_aftale;
    insert into public.indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, sidenummer, status)
      values (v_aftale, u.id, 1, p_spalter, p_hoejde_mm, v_pl, 2, 'kunde_godkendt');
  else
    update public.aftaler set spalter = p_spalter, hoejde_mm = p_hoejde_mm where id = v_aftale
      and (spalter, hoejde_mm) is distinct from (p_spalter, p_hoejde_mm);
    update public.indrykninger set spalter = p_spalter, hoejde_mm = p_hoejde_mm, sidenummer = 2, aflyst = false
      where aftale_id = v_aftale and udgave_id = u.id;
  end if;
  return v_aftale;
end $$;
revoke execute on function public.saet_fyld_side2(uuid, int, numeric) from public, anon;
grant execute on function public.saet_fyld_side2(uuid, int, numeric) to authenticated;
