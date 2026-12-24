-- Er annoncen købt som en bestemt side (forside, side 2, side 3, bagside eller en navngiven side),
-- står den altid dér: "hvor den skal stå" sættes automatisk til den købte placering.

create function public.fast_side_foelger_koebt() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.placeringer p where p.id = new.placering_id and p.position_type <> 'ingen') then
    new.side_id := new.placering_id;
  end if;
  return new;
end $$;
revoke execute on function public.fast_side_foelger_koebt() from public, anon, authenticated;

create trigger aftale_fast_side before insert or update of placering_id, side_id on public.aftaler
  for each row execute function public.fast_side_foelger_koebt();
create trigger indrykning_fast_side before insert or update of placering_id, side_id on public.indrykninger
  for each row execute function public.fast_side_foelger_koebt();

-- Ret de eksisterende
update public.aftaler a set side_id = a.placering_id
  from public.placeringer p where p.id = a.placering_id and p.position_type <> 'ingen' and a.side_id is distinct from a.placering_id;
update public.indrykninger i set side_id = i.placering_id
  from public.placeringer p where p.id = i.placering_id and p.position_type <> 'ingen' and i.side_id is distinct from i.placering_id;
