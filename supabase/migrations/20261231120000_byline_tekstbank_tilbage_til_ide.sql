-- Byline: "Gør til tekst" lægger teksten i den ønskede avis, ellers i tekstbanken (før: næste avis).
-- Valgfri avis ved træk i Overblik. Ny: "Tilbage til idébanken".

drop function public.ide_til_tekst(uuid);
create function public.ide_til_tekst(p_ide_id uuid, p_udgave_id uuid default null, p_brug_oensket boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.tekst_ideer; v_udgave uuid; v_tekst uuid; v_note text;
begin
  if not public.er_intern() then raise exception 'Ingen adgang'; end if;
  select * into i from public.tekst_ideer where id = p_ide_id for update;
  if i.id is null then raise exception 'Idéen findes ikke'; end if;
  if i.status = 'brugt' then raise exception 'Idéen er allerede brugt'; end if;
  v_udgave := coalesce(p_udgave_id, case when p_brug_oensket then i.oensket_udgave_id end);
  if v_udgave is not null and not exists (select 1 from public.udgaver u where u.id = v_udgave and not u.aflyst and u.byline_afsluttet is null) then
    v_udgave := null;
  end if;
  insert into public.tekster (publikation_id, titel, journalist_id, kategori, status, udgave_id, kommentar)
  values (i.publikation_id, i.titel, i.journalist_id, i.kategori, 'journalist', v_udgave, '')
  returning id into v_tekst;
  v_note := trim(concat_ws(E'\n', nullif(i.beskrivelse, ''),
    case when trim(concat_ws(' ', i.kilde, i.kilde_telefon)) <> '' then 'Kilde: ' || trim(concat_ws(' ', i.kilde, i.kilde_telefon)) end,
    nullif(i.link, '')));
  if v_note <> '' then
    -- Direkte kommentar uden modtagere: står i tråden, men giver ingen flag
    insert into public.tekst_kommentarer (tekst_id, tekst, forfatter_id, direkte) values (v_tekst, 'Fra idébanken: ' || v_note, auth.uid(), true);
  end if;
  update public.tekst_ideer set status = 'brugt', tekst_id = v_tekst where id = i.id;
  return v_tekst;
end $$;

create or replace function public.ide_foer_gem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.opdateret := now();
  -- Systemhandlinger (fx Tilbage til idébanken) sætter felterne selv
  if current_setting('deskflow.system', true) = 'ja' then return new; end if;
  if tg_op = 'INSERT' then
    new.foreslaaet_af := coalesce(new.foreslaaet_af, auth.uid());
  end if;
  if new.journalist_id is distinct from (case when tg_op = 'UPDATE' then old.journalist_id end) then
    if new.journalist_id is not null and new.journalist_id is distinct from auth.uid() and not public.er_redaktoer() and auth.uid() is not null then
      raise exception 'Kun en redaktør kan tildele en idé til en anden';
    end if;
    if tg_op = 'UPDATE' and old.journalist_id is not null and old.journalist_id is distinct from auth.uid() and not public.er_redaktoer() and auth.uid() is not null then
      raise exception 'Idéen er tildelt en anden';
    end if;
    new.tildelt := case when new.journalist_id is null then null else now() end;
    new.tildelt_af := case when new.journalist_id is null then null else auth.uid() end;
    -- Tager man selv idéen, er der intet flag
    new.tildelt_set := case when new.journalist_id is not null and new.journalist_id is distinct from auth.uid() then null else now() end;
    if new.status in ('ledig', 'tildelt') then new.status := case when new.journalist_id is null then 'ledig' else 'tildelt' end; end if;
  end if;
  if new.status = 'afvist' and (tg_op = 'INSERT' or old.status <> 'afvist') and not public.er_redaktoer() and auth.uid() is not null then
    raise exception 'Kun en redaktør kan afvise en idé';
  end if;
  return new;
end $$;

-- Tilbage til idébanken: teksten bliver en idé igen (titel, kategori, journalist, kommentarer som beskrivelse) og slettes.
-- Ikke når teksten er sat op (XML eller Klar til tryk), og ikke en A-tekst med B-, C- … tekster.
create function public.tekst_til_ide(p_tekst_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t public.tekster; v_ide uuid; v_besk text;
begin
  if not public.er_intern() then raise exception 'Ingen adgang'; end if;
  select * into t from public.tekster where id = p_tekst_id for update;
  if t.id is null then raise exception 'Teksten findes ikke'; end if;
  if t.status in ('xml', 'klar') then raise exception 'Teksten er sat op og kan ikke blive en idé igen'; end if;
  if exists (select 1 from public.tekster where hoved_id = t.id) then raise exception 'Fjern først B-, C- … teksterne fra serien'; end if;
  select string_agg(regexp_replace(k.tekst, '^Fra idébanken: ', ''), E'\n\n' order by k.oprettet) into v_besk
    from public.tekst_kommentarer k where k.tekst_id = t.id;
  perform set_config('deskflow.system', 'ja', true);
  insert into public.tekst_ideer (publikation_id, titel, beskrivelse, kategori, oensket_udgave_id, journalist_id, status, tildelt, tildelt_set, foreslaaet_af)
  values (t.publikation_id, t.titel, coalesce(v_besk, nullif(t.kommentar, ''), ''), t.kategori, t.udgave_id, t.journalist_id,
          case when t.journalist_id is null then 'ledig' else 'tildelt' end, case when t.journalist_id is not null then now() end, now(), coalesce(t.oprettet_af, auth.uid()))
  returning id into v_ide;
  perform set_config('deskflow.system', '', true);
  update public.tekst_ideer set tekst_id = null where tekst_id = t.id;
  delete from public.tekster where id = t.id;
  return v_ide;
end $$;

revoke execute on function public.ide_til_tekst(uuid, uuid, boolean), public.tekst_til_ide(uuid) from public, anon;
grant execute on function public.ide_til_tekst(uuid, uuid, boolean), public.tekst_til_ide(uuid) to authenticated;
