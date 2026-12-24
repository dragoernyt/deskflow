-- En gentagende annonce er godkendt: sættes annoncetypen til "gentager", bliver status "Kunde godkendt".
create function public.gentager_er_godkendt() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.annoncetype = 'gentager' and (tg_op = 'INSERT' or old.annoncetype is distinct from 'gentager') then
    new.status := 'kunde_godkendt';
  end if;
  return new;
end $$;
revoke execute on function public.gentager_er_godkendt() from public, anon, authenticated;
create trigger gentager_er_godkendt before insert or update of annoncetype on public.indrykninger
  for each row execute function public.gentager_er_godkendt();
