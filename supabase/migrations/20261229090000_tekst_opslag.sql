-- Byline: en tekst kan stå på et opslag (fx side 4–5). Man skriver selv, hvor meget der står på den højre side.
alter table public.tekster add column til_side smallint;
alter table public.tekster add column cm_til_side numeric(7,1) check (cm_til_side >= 0);
-- Et opslag er en venstreside (lige) og siden efter: 2–3, 4–5 …
alter table public.tekster add constraint tekst_opslag
  check (til_side is null or (sidenummer is not null and sidenummer % 2 = 0 and til_side = sidenummer + 1));

-- Flyttes teksten til en anden venstreside, følger opslaget med. Mister den sin side, eller står den på en højreside, er den ikke længere over et opslag.
create function public.tekst_opslag_ryd() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.sidenummer is null or new.sidenummer % 2 = 1 then new.til_side := null;
  elsif new.til_side is not null then new.til_side := new.sidenummer + 1; end if;
  if new.til_side is null then new.cm_til_side := null; end if;
  return new;
end $$;
-- Køres efter tekst_foer_gem (alfabetisk rækkefølge: "tekst_foer_gem" < "tekst_opslag_ryd")
create trigger tekst_opslag_ryd before insert or update on public.tekster for each row execute function public.tekst_opslag_ryd();
