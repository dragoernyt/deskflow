-- Sikkerhedsgennemgang 28/12 (B2).
-- 1) Ingen adgang for anon (ikke logget ind) til tabeller og funktioner i public. RLS beskyttede allerede, men nu er
--    rettighederne også fjernet, så intet kan nås uden login.
-- 2) Onlinelinjer (med priser) ses kun af salg. Layouter og ekstern grafiker bruger Onlineannoncer-listen uden priser.
-- 3) Interne hjælpefunktioner kan ikke kaldes direkte fra browseren.

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

-- Funktioner (ikke fra udvidelser som pgcrypto): ingen for anon; logget ind som før
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
-- service_role (serverens egne værktøjer) beholder adgang, hvis den findes
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end $$;

-- Interne hjælpefunktioner bruges kun inde i andre funktioner
revoke execute on function public.flag_modtager(uuid, date) from authenticated;
revoke execute on function public.printlinje_tekst(uuid) from authenticated;
revoke execute on function public.kunde_aktivitet(uuid) from authenticated;

-- Onlinelinjer med priser: kun salg
drop policy "aftale_produkter: se" on public.aftale_produkter;
create policy "aftale_produkter: salg ser" on public.aftale_produkter for select to authenticated using (public.kan_se_salg());
