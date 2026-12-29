-- Slet kunder (også flere på én gang) og flyt små kunder til private / dødsannoncer.
-- Kun administrator. Ændringerne kommer i aktivitetsloggen via kundetabellens log.

-- ── Slet kunder ──────────────────────────────────────────────
-- Med p_med_aftaler = false slettes kun kunder uden aftaler. Med true slettes kundens aftaler og uger med,
-- men aldrig hvis noget er faktureret eller importeret fra annoncesystem.dk, eller hvis kunden betaler for andre.
create function public.slet_kunder(p_ids uuid[], p_med_aftaler boolean default false)
returns table (kunde_id uuid, navn text, slettet boolean, aftaler int, grund text)
language plpgsql security definer set search_path = '' as $$
declare k record; n_aft int; g text;
begin
  if not public.er_admin() then raise exception 'Kun administrator kan slette kunder'; end if;
  for k in select x.id, x.navn from public.kunder x where x.id = any(p_ids) order by x.navn loop
    g := null;
    select count(*) into n_aft from public.aftaler a where a.kunde_id = k.id;
    if exists (select 1 from public.aftaler a where a.kunde_id = k.id and a.importeret_fra is not null)
       or exists (select 1 from public.indrykninger i join public.aftaler a on a.id = i.aftale_id
                  where a.kunde_id = k.id and i.importeret_beloeb is not null) then
      g := 'Har annoncer fra annoncesystem.dk';
    elsif exists (select 1 from public.faktura_kladder f where f.modtager_kunde_id = k.id)
       or exists (select 1 from public.faktura_linjer l join public.aftaler a on a.id = l.aftale_id where a.kunde_id = k.id)
       or exists (select 1 from public.faktura_linjer l where l.modtager = 'k:' || k.id) then
      g := 'Har fakturaer';
    elsif exists (select 1 from public.betalingsfordeling b
                  left join public.aftaler a on a.id = b.aftale_id
                  where b.betaler_kunde_id = k.id and coalesce(b.kunde_id, a.kunde_id) <> k.id) then
      g := 'Betaler for en anden kunde';
    elsif n_aft > 0 and not p_med_aftaler then
      g := 'Har aftaler';
    end if;
    if g is not null then
      kunde_id := k.id; navn := k.navn; slettet := false; aftaler := n_aft; grund := g; return next; continue;
    end if;
    delete from public.betalingsfordeling b where b.kunde_id = k.id
      or b.aftale_id in (select a.id from public.aftaler a where a.kunde_id = k.id);
    delete from public.aftaler a where a.kunde_id = k.id;
    delete from public.kunder x where x.id = k.id;
    kunde_id := k.id; navn := k.navn; slettet := true; aftaler := n_aft; grund := null; return next;
  end loop;
end $$;

-- ── Forslag: kunder, der hører til under private eller dødsannoncer ──
-- Erhvervskunder uden CVR med præcis én annonce. Ligner titlen en dødsannonce, foreslås Dødsannonce.
create function public.forslag_private()
returns table (kunde_id uuid, forslag text, annoncer int, titel text)
language sql stable security definer set search_path = '' as $$
  select k.id,
         case when coalesce(t.titel, '') ~* '(død|mindeord|bisættelse|begravelse|takke? for (deltagelse|venlig))' then 'doedsannonce' else 'privat' end,
         coalesce(t.antal, 0)::int, coalesce(t.titel, '')
  from public.kunder k
  left join lateral (
    -- Antal annoncer (uger). En aftale uden uger tæller som én annonce.
    select coalesce(nullif(count(i.id), 0), count(distinct a.id)) as antal, max(a.titel) as titel
    from public.aftaler a left join public.indrykninger i on i.aftale_id = a.id
    where a.kunde_id = k.id) t on true
  where public.er_admin() and k.kategori = 'erhverv' and k.status <> 'emne'
    and coalesce(k.cvr, '') = '' and t.antal = 1
    and k.economic_kundenummer is null and k.navn <> 'Dragør Nyt'
$$;

-- ── Skift kategori (med nyt kundenummer i den nye serie) ─────
-- p_aendringer: [{"id": "...", "kategori": "privat"}]. Kunder, der allerede er koblet til e-conomic, beholder nummeret.
create function public.skift_kategori(p_aendringer jsonb)
returns table (kunde_id uuid, navn text, kategori text, kundenummer bigint)
language plpgsql security definer set search_path = '' as $$
declare e jsonb; k record; nr bigint;
begin
  if not public.er_admin() then raise exception 'Kun administrator kan flytte kunder'; end if;
  for e in select * from jsonb_array_elements(p_aendringer) loop
    select x.id, x.navn, x.kategori, x.kundenummer, x.economic_kundenummer into k from public.kunder x where x.id = (e->>'id')::uuid;
    if k.id is null or k.kategori = e->>'kategori' then continue; end if;
    nr := case when k.economic_kundenummer is null and k.kundenummer is not null
               then public.naeste_kundenummer(e->>'kategori') else k.kundenummer end;
    update public.kunder x set kategori = e->>'kategori', kundenummer = nr where x.id = k.id;
    kunde_id := k.id; navn := k.navn; kategori := e->>'kategori'; kundenummer := nr; return next;
  end loop;
end $$;

revoke execute on function public.slet_kunder(uuid[], boolean), public.forslag_private(), public.skift_kategori(jsonb) from public, anon;
grant execute on function public.slet_kunder(uuid[], boolean), public.forslag_private(), public.skift_kategori(jsonb) to authenticated;
