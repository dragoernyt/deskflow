-- Læg to kunder sammen (dubletter). Den ene kunde beholdes; alt fra den anden flyttes over, og den anden slettes.
-- Den slettede kundes nummer gemmes i dublet_kundenumre (søgbart) og i en note i journalen. Kun administrator.

alter table public.kunder add column dublet_kundenumre text not null default '';

-- Forhåndsvisning: hvad flyttes
create function public.laeg_sammen_forhaand(p_behold uuid, p_fjern uuid)
returns table (aftaler int, kontaktpersoner int, journal int, felter text[])
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.aftaler where kunde_id = p_fjern)::int,
         (select count(*) from public.kontaktpersoner where kunde_id = p_fjern)::int,
         (select count(*) from public.kunde_journal where kunde_id = p_fjern)::int,
         array(select f.n from (values ('adresse'), ('postnr'), ('by'), ('telefon'), ('mobil'), ('email'), ('hjemmeside'),
                                       ('cvr'), ('ean'), ('pnummer'), ('faktura_email'), ('materialenoter')) f(n)
               where (select to_jsonb(b) ->> f.n from public.kunder b where b.id = p_behold) = ''
                 and (select to_jsonb(x) ->> f.n from public.kunder x where x.id = p_fjern) <> '')
  where public.er_admin()
$$;

create function public.laeg_kunder_sammen(p_behold uuid, p_fjern uuid)
returns bigint   -- det nummer, der ikke bruges mere
language plpgsql security definer set search_path = '' as $$
declare b public.kunder; x public.kunder; fk record; r record; felt text; v text;
begin
  if not public.er_admin() then raise exception 'Kun administrator kan lægge kunder sammen'; end if;
  if p_behold = p_fjern then raise exception 'Vælg to forskellige kunder'; end if;
  select * into b from public.kunder where id = p_behold for update;
  select * into x from public.kunder where id = p_fjern for update;
  if b.id is null or x.id is null then raise exception 'Kunden findes ikke'; end if;
  if x.economic_kundenummer is not null and b.economic_kundenummer is not null then
    raise exception 'Begge kunder er koblet til e-conomic. Læg dem sammen i e-conomic først';
  end if;

  -- Flyt alle rækker, der peger på kunden. Giver det en dublet (fx samme branche to gange), slettes den flyttede række.
  for fk in
    select c.conrelid::regclass as tabel, a.attname as kolonne
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.kunder'::regclass and array_length(c.conkey, 1) = 1
  loop
    for r in execute format('select ctid from %s where %I = $1', fk.tabel, fk.kolonne) using p_fjern loop
      begin
        execute format('update %s set %I = $1 where ctid = $2', fk.tabel, fk.kolonne) using p_behold, r.ctid;
      exception when unique_violation then
        execute format('delete from %s where ctid = $1', fk.tabel) using r.ctid;
      end;
    end loop;
  end loop;
  update public.faktura_linjer set modtager = 'k:' || p_behold where modtager = 'k:' || p_fjern;
  -- Hvis kunden nu deler regningen med sig selv, fjernes den linje
  delete from public.betalingsfordeling f where f.kunde_id = p_behold and f.betaler_kunde_id = p_behold
    and exists (select 1 from public.betalingsfordeling g where g.kunde_id = p_behold and g.betaler_kunde_id = p_behold and g.id < f.id);

  -- Tomme felter udfyldes fra den anden kunde
  foreach felt in array array['adresse', 'adresse2', 'postnr', 'by', 'telefon', 'mobil', 'email', 'hjemmeside', 'cvr', 'ean',
                              'pnummer', 'faktura_email', 'betalingsbetingelser', 'materialenoter', 'kommentar'] loop
    v := to_jsonb(x) ->> felt;
    if coalesce(to_jsonb(b) ->> felt, '') = '' and coalesce(v, '') <> '' then
      execute format('update public.kunder set %I = $1 where id = $2', felt) using v, p_behold;
    end if;
  end loop;
  update public.kunder k set
    gammelt_kundenummer = concat_ws(', ', nullif(k.gammelt_kundenummer, ''), nullif(x.gammelt_kundenummer, '')),
    dublet_kundenumre = concat_ws(', ', nullif(k.dublet_kundenumre, ''), x.kundenummer::text, nullif(x.dublet_kundenumre, '')),
    economic_kundenummer = coalesce(k.economic_kundenummer, x.economic_kundenummer),
    saelger_id = coalesce(k.saelger_id, x.saelger_id),
    ansvarlig_id = coalesce(k.ansvarlig_id, x.ansvarlig_id),
    kilde_id = coalesce(k.kilde_id, x.kilde_id),
    anden_betaler_id = coalesce(k.anden_betaler_id, x.anden_betaler_id),
    fast_side_id = coalesce(k.fast_side_id, x.fast_side_id),
    status = case when 'aaben' in (k.status, x.status) then 'aaben' else k.status end
  where k.id = p_behold;

  insert into public.kunde_journal (kunde_id, tekst)
    values (p_behold, format('Lagt sammen med %s (kundenr. %s). Kundenummer %s bruges ikke længere.', x.navn, x.kundenummer, x.kundenummer));
  delete from public.kunder where id = p_fjern;
  return x.kundenummer;
end $$;

revoke execute on function public.laeg_sammen_forhaand(uuid, uuid), public.laeg_kunder_sammen(uuid, uuid) from public, anon;
grant execute on function public.laeg_sammen_forhaand(uuid, uuid), public.laeg_kunder_sammen(uuid, uuid) to authenticated;
