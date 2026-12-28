-- Efter en prøve-gendannelse: triggerne på auth.users (fra 20261222100000_planner_grundlag.sql),
-- som forsvinder, når skemaet public lægges ind på ny.
create or replace trigger deskflow_ny_bruger_profil
  after insert on auth.users
  for each row execute function public.ny_bruger_profil();
create or replace trigger deskflow_opdater_bruger_profil
  after update on auth.users
  for each row execute function public.opdater_bruger_profil();
