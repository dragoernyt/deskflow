-- Deling af regningen: altid mellem præcis to kunder, og den ene er kunden selv.
-- På kunden kan man vælge enten "anden betaler" eller "del regningen" – ikke begge.
-- På en aftale kan regningen deles, også når kunden har en anden betaler
-- (så går kundens egen andel til den anden betaler).

create or replace function public.gem_fordeling(p_kunde_id uuid, p_aftale_id uuid, p_linjer jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sum numeric; v_antal int; v_ejer uuid;
begin
  if not public.kan_se_salg() then raise exception 'Du har ikke adgang til at ændre fordelingen'; end if;
  if (p_kunde_id is null) = (p_aftale_id is null) then raise exception 'Angiv enten kunde eller aftale'; end if;
  v_ejer := coalesce(p_kunde_id, (select kunde_id from public.aftaler where id = p_aftale_id));
  if v_ejer is null then raise exception 'Kunden eller aftalen findes ikke'; end if;

  select coalesce(sum((l->>'procent')::numeric), 0), count(*) into v_sum, v_antal
  from jsonb_array_elements(coalesce(p_linjer, '[]'::jsonb)) l;
  if v_antal not in (0, 2) then raise exception 'Regningen deles mellem præcis to kunder'; end if;
  if v_antal = 2 then
    if v_sum <> 100 then raise exception 'Procenterne skal give 100 %% (nu %)', v_sum; end if;
    if not exists (select 1 from jsonb_array_elements(p_linjer) l where (l->>'betaler_kunde_id')::uuid = v_ejer) then
      raise exception 'Kunden selv skal være den ene af de to';
    end if;
    if (select count(distinct l->>'betaler_kunde_id') from jsonb_array_elements(p_linjer) l) <> 2 then
      raise exception 'Vælg en anden kunde at dele med';
    end if;
    if exists (select 1 from jsonb_array_elements(p_linjer) l
               left join public.kunder k on k.id = (l->>'betaler_kunde_id')::uuid
               where k.id is null or k.kundenummer is null or k.status = 'lukket') then
      raise exception 'Begge skal være kunder med kundenummer';
    end if;
    if p_kunde_id is not null and (select anden_betaler_id from public.kunder where id = p_kunde_id) is not null then
      raise exception 'Kunden har en anden betaler. Vælg enten anden betaler eller del regningen';
    end if;
  end if;

  delete from public.betalingsfordeling
   where (p_kunde_id is not null and kunde_id = p_kunde_id) or (p_aftale_id is not null and aftale_id = p_aftale_id);
  -- Kunden selv står altid først
  insert into public.betalingsfordeling (kunde_id, aftale_id, betaler_kunde_id, procent, raekkefoelge)
  select p_kunde_id, p_aftale_id, (l->>'betaler_kunde_id')::uuid, (l->>'procent')::numeric,
         case when (l->>'betaler_kunde_id')::uuid = v_ejer then 1 else 2 end
  from jsonb_array_elements(coalesce(p_linjer, '[]'::jsonb)) l;
end $$;

-- Anden betaler kan ikke sættes på en kunde, der deler regningen
create function public.kunde_betaler_tjek() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.anden_betaler_id is not null and old.anden_betaler_id is distinct from new.anden_betaler_id
     and exists (select 1 from public.betalingsfordeling where kunde_id = new.id) then
    raise exception 'Kunden deler regningen. Vælg enten anden betaler eller del regningen';
  end if;
  return new;
end $$;
create trigger kunde_betaler_tjek before update of anden_betaler_id on public.kunder
  for each row execute function public.kunde_betaler_tjek();
revoke execute on function public.kunde_betaler_tjek() from public, anon, authenticated;
