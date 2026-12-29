-- Rettelse: vælger man sig selv i en direkte kommentar, får man flaget (1a).
-- Ved almindelige kommentarer får forfatteren stadig ikke flag for sin egen kommentar.
create or replace function public.tekst_kommentar_flag() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.direkte then
    insert into public.tekst_flag (tekst_id, kommentar_id, modtager_id)
      select new.tekst_id, new.id, p from (select distinct unnest(new.til_personer) p) x;
    insert into public.tekst_flag (tekst_id, kommentar_id, modtager_rolle)
      select new.tekst_id, new.id, r from (select distinct unnest(new.til_roller) r) x;
  else
    insert into public.tekst_flag (tekst_id, kommentar_id, modtager_id)
      select new.tekst_id, new.id, p from public.tekst_involverede(new.tekst_id) p where p is distinct from new.forfatter_id;
  end if;
  update public.tekster set kommentar = new.tekst where id = new.tekst_id;
  return new;
end $$;
