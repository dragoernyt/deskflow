#!/usr/bin/env python3
"""Laver en SQL-fil, der lægger kunder og 2026-annoncer fra annoncesystem.dk ind i Deskflow.

  python3 annoncesystem_import.py kunder.csv uger.txt > import.sql

kunder.csv  "Gem til csv" fra Kundekartotek → Alle kunder (Windows-1252, semikolon):
            nummer; navn; kontaktperson; e-mail; telefon; sælger
uger.txt    annonceoverblikket pr. uge, skrevet af Claude:
            O|ordrenr|kunde|titel|sektion|spalter|mm|egen(0/1)|beløb|sælger|bemærkning
            W|uge|ordrenr ordrenr …   (de ordrer, der stod i ugen)

Regler (aftalt med Thomas 29/12):
 * Kunder med samme navn og e-mail lægges sammen. Det gamle nummer gemmes (begge, hvis de er lagt sammen).
 * Kundenummeret i Deskflow tildeles automatisk. Det rigtige sættes, når vi kobler med e-conomic.
 * Sælgere, der ikke findes i Deskflow, oprettes som brugere uden login (gammel sælger).
 * Én aftale pr. ordrenummer. Uger: de uger, ordren er set i. En ordre, der står i alle læste uger fra første til
   sidste (fx årsaftaler), får alle uger imellem. Står den kun i lige eller ulige uger, får den dem.
 * Kan køres igen: aftaler opdateres, og importerede uger lægges til eller fjernes, så de passer med uger.txt.
 * Ugerne er faktureret i annoncesystemet: prisen gemmes, og ugen faktureres aldrig fra Deskflow.
Filen kan køres flere gange: kunder og ordrer, der allerede er importeret, springes over.
"""
import csv, datetime as dt, sys
from collections import defaultdict, OrderedDict

AAR = 2026
SEKTION = {  # annoncesystemets sektion → Deskflows købte placering
    "Forsiden": "Forside", "Bagsiden": "Bagside", "Højreside": "Højreside", "Side 3": "Side 3",
    "Håndværkersiden": "Håndværkersiden", "Kommunesiden": "Kommunesiden", "Almindelig tekstside": "Fri placering",
}
REDAKTIONELT = ("kolofon", "kryds & tværs", "sudoku", "det sker", "god debat")

def q(s):
    return "'" + str(s).replace("'", "''") + "'"

def onsdag(uge):
    mandag_uge1 = dt.date.fromisocalendar(AAR, 1, 1)
    return mandag_uge1 + dt.timedelta(days=7 * (uge - 1) + 2)

def tal(s):
    s = (s or "").strip().replace(".", "").replace(",", ".")
    return float(s) if s else 0.0

def laes_kunder(sti):
    raw = open(sti, "rb").read().decode("cp1252")
    kunder = OrderedDict()   # nøgle (navn, email) → kunde
    for raekke in csv.reader(raw.splitlines(), delimiter=";"):
        if len(raekke) < 6 or not raekke[0].strip():
            continue
        nr, navn, kontakt, email, tlf, saelger = [x.strip() for x in raekke[:6]]
        if not navn:
            continue
        noegle = (navn.lower(), email.lower())
        if noegle in kunder:
            kunder[noegle]["numre"].append(nr)
            continue
        kunder[noegle] = dict(numre=[nr], navn=navn, kontakt=kontakt, email=email, tlf=tlf, saelger=" ".join(saelger.split()))
    return list(kunder.values())

def laes_uger(sti):
    ordrer, uger = {}, defaultdict(set)
    for linje in open(sti, encoding="utf-8"):
        dele = linje.rstrip("\n").split("|")
        if dele[0] == "O":
            _, nr, kunde, titel, sektion, sp, mm, egen, beloeb, saelger, bem = dele[:11]
            ordrer.setdefault(nr, dict(kunde=kunde, titel=titel, sektion=sektion, spalter=int(sp), mm=float(mm),
                                       egen=egen == "1", beloeb=tal(beloeb), saelger=saelger, bem=bem))
            normaliser(ordrer[nr])
        elif dele[0] == "W":
            for nr in dele[2].split():
                uger[nr].add(int(dele[1]))
    laeste = sorted({u for s in uger.values() for u in s})
    return ordrer, uger, laeste

def normaliser(o):
    """Deskflow kræver 1-20 spalter og en højde over 0. Opslag og omslag (over 8 spalter) lægges om til 8 spalter
    med samme areal. Annoncer uden størrelse (0 x 0) får 1 x 10 mm og en note."""
    o["stoerrelse_note"] = ""
    if o["spalter"] < 1 or o["mm"] <= 0:
        o["stoerrelse_note"] = " Størrelse: ingen i annoncesystemet (sat til 1 x 10 mm)."
        o["spalter"], o["mm"] = 1, 10.0
    elif o["spalter"] > 8:
        o["stoerrelse_note"] = f" Størrelse i annoncesystemet: {o['spalter']} spalter x {o['mm']:g} mm (lagt om til 8 spalter)."
        o["mm"] = round(o["mm"] * o["spalter"] / 8, 1)
        o["spalter"] = 8

def udvid(set_, laeste):
    """Udfyld ugerne mellem første og sidste, når ordren står i alle læste uger i perioden (hver/lige/ulige)."""
    lo, hi = min(set_), max(set_)
    i_perioden = [u for u in laeste if lo <= u <= hi]
    if set_ == set(i_perioden):
        return list(range(lo, hi + 1)), "hver"
    for rest, navn in ((0, "lige"), (1, "ulige")):
        if all(u % 2 == rest for u in set_) and set_ == {u for u in i_perioden if u % 2 == rest}:
            return [u for u in range(lo, hi + 1) if u % 2 == rest], navn
    return sorted(set_), "valgte"

def main(kunde_sti, uge_sti):
    kunder = laes_kunder(kunde_sti)
    ordrer, uger, laeste = laes_uger(uge_sti)
    saelgere = sorted({k["saelger"] for k in kunder if k["saelger"]} | {o["saelger"] for o in ordrer.values() if o["saelger"]})
    ud = []
    p = ud.append
    p("-- Import fra annoncesystem.dk. Lavet af deploy/import/annoncesystem_import.py")
    p(f"-- {len(kunder)} kunder, {len(ordrer)} ordrer, læste uger {AAR}: {', '.join(map(str, laeste))}")
    p("set client_min_messages = warning;")
    p("create temp table imp_saelger (navn text primary key, id uuid);")
    p("create temp table imp_kunde (navn text, email text, numre text, id uuid);")
    # Udgaver for 2026 (onsdage), hvis de mangler
    p("insert into public.udgaver (publikation_id, udgivelsesdato) select p.id, d from public.publikationer p, "
      f"(values {', '.join('(date ' + q(onsdag(u).isoformat()) + ')' for u in range(1, 54))}) v(d) "
      "where p.kode = 'dragoer-nyt' on conflict do nothing;")
    # Sælgere
    for navn in saelgere:
        p(f"insert into imp_saelger values ({q(navn)}, (select id from public.profiler where lower(fulde_navn) = lower({q(navn)}) order by gammel_saelger limit 1));")
    p("""do $$
declare s record; nyt uuid; adr text; ini text;
begin
  for s in select * from imp_saelger where id is null loop
    nyt := gen_random_uuid();
    adr := lower(regexp_replace(translate(s.navn, 'æøåÆØÅ ', 'aoaAOA.'), '[^a-zA-Z.]', '', 'g')) || '@gammel-saelger.invalid';
    ini := upper(array_to_string(array(select left(x, 1) from unnest(string_to_array(s.navn, ' ')) x where x <> ''), ''));
    insert into auth.users (id, email, raw_user_meta_data) values (nyt, adr, jsonb_build_object('full_name', s.navn));
    -- Felter, som Supabase-login forventer er tekst (ikke tomme): sættes kun, hvis de findes
    begin execute 'update auth.users set aud = ''authenticated'', role = ''authenticated'', confirmation_token = '''', recovery_token = '''', email_change_token_new = '''', email_change = '''', created_at = now(), updated_at = now() where id = $1' using nyt;
    exception when undefined_column then null; end;
    insert into public.profiler (id, email, fulde_navn, initialer, aktiv, gammel_saelger) values (nyt, adr, s.navn, ini, false, true)
      on conflict (id) do update set fulde_navn = excluded.fulde_navn, initialer = excluded.initialer, aktiv = false, gammel_saelger = true;
    update imp_saelger set id = nyt where navn = s.navn;
  end loop;
end $$;""")
    # Kunder
    for k in kunder:
        numre = ", ".join(k["numre"])
        p(f"insert into imp_kunde values ({q(k['navn'])}, {q(k['email'])}, {q(numre)}, null);")
    p("""do $$
declare k record; fundet uuid;
begin
  for k in select * from imp_kunde loop
    select id into fundet from public.kunder
     where gammelt_kundenummer <> '' and string_to_array(replace(gammelt_kundenummer, ' ', ''), ',') && string_to_array(replace(k.numre, ' ', ''), ',') limit 1;
    if fundet is null and k.navn = 'Dragør Nyt' then select id into fundet from public.kunder where navn = 'Dragør Nyt' order by oprettet limit 1; end if;
    update imp_kunde set id = fundet where numre = k.numre;
  end loop;
end $$;""")
    for k in kunder:
        numre = ", ".join(k["numre"])
        noter = "Importeret fra annoncesystem.dk 29/12 2026." + (f" Kontakt i annoncesystemet: {k['kontakt']}" if len(k["kontakt"]) > 60 else "")
        p(f"""with ny as (
  insert into public.kunder (navn, gammelt_kundenummer, email, telefon, saelger_id, ansvarlig_id, kommentar)
  select {q(k['navn'])}, {q(numre)}, {q(k['email'])}, {q(k['tlf'])}, s.id, s.id, {q(noter)}
  from (select (select id from imp_saelger where navn = {q(k['saelger'])}) id) s
  where not exists (select 1 from imp_kunde where numre = {q(numre)} and id is not null)
  returning id)
update imp_kunde set id = (select id from ny) where numre = {q(numre)} and id is null and exists (select 1 from ny);""")
        if k["kontakt"]:
            kn = k["kontakt"] if len(k["kontakt"]) <= 60 else k["kontakt"][:57].rstrip(" ,") + " …"
            p(f"insert into public.kontaktpersoner (kunde_id, navn, email, telefon, hovedkontakt) select id, {q(kn)}, {q(k['email'])}, {q(k['tlf'])}, true "
              f"from imp_kunde where numre = {q(numre)} and not exists (select 1 from public.kontaktpersoner kp where kp.kunde_id = imp_kunde.id);")
    # Ordrer → aftaler og uger
    navn_til_kunde = {}
    for k in kunder:
        navn_til_kunde.setdefault(k["navn"].lower(), ", ".join(k["numre"]))
    manglende = []
    for nr, o in sorted(ordrer.items()):
        set_ = uger.get(nr, set())
        if not set_:
            continue
        ugeliste, moenster = udvid(set_, laeste)
        numre = navn_til_kunde.get(o["kunde"].lower())
        if not numre:
            manglende.append(o["kunde"])
            numre = "ny:" + o["kunde"]
            p(f"insert into imp_kunde select {q(o['kunde'])}, '', {q(numre)}, null where not exists (select 1 from imp_kunde where numre = {q(numre)});")
            p(f"""update imp_kunde set id = coalesce((select id from public.kunder where navn = {q(o['kunde'])} limit 1), id) where numre = {q(numre)};""")
            p(f"""with ny as (insert into public.kunder (navn, saelger_id, ansvarlig_id, kommentar)
  select {q(o['kunde'])}, s.id, s.id, 'Importeret fra annoncesystem.dk 29/12 2026 (fandtes kun i annonceoverblikket).'
  from (select (select id from imp_saelger where navn = {q(o['saelger'])}) id) s
  where not exists (select 1 from imp_kunde where numre = {q(numre)} and id is not null) returning id)
update imp_kunde set id = (select id from ny) where numre = {q(numre)} and id is null and exists (select 1 from ny);""")
        sektion = o["sektion"]
        bem = o["bem"]
        placering = SEKTION.get(sektion)
        if sektion == "Særplacering":
            placering = "Side 2" if "side 2" in (bem + " " + o["titel"]).lower() else "Fri placering"
        if not placering:
            placering = "Fri placering"
        red = o["egen"] and any(o["titel"].lower().startswith(x) for x in REDAKTIONELT)
        note = f"Importeret fra annoncesystem.dk, ordrenr. {nr} ({sektion})."
        if bem:
            note += f" Bemærkning: {bem}."
        if o["beloeb"]:
            note += f" Pris i annoncesystemet: {o['beloeb']:.2f}".replace(".", ",") + " kr. pr. uge."
        note += o["stoerrelse_note"]
        if moenster == "valgte" and len(ugeliste) < len(laeste):
            note += " Uger: kun de uger, der er læst fra annoncesystemet."
        fra, til = onsdag(ugeliste[0]), onsdag(ugeliste[-1])
        status = "afsluttet" if til < dt.date.today() else "aktiv"
        p(f"""with a as (
  insert into public.aftaler (kunde_id, publikation_id, titel, status, egenannonce, redaktionelt, fra_dato, til_dato, moenster, spalter, hoejde_mm, placering_id, note, saelger_id, importeret_fra)
  select k.id, (select id from public.publikationer where kode = 'dragoer-nyt'), {q(o['titel'] or 'Annonce')}, {q(status)}, {str(o['egen']).lower()}, {str(red).lower()},
         date {q(fra.isoformat())}, date {q(til.isoformat())}, {q('hver' if moenster == 'hver' else moenster if moenster in ('lige', 'ulige') else 'valgte')},
         {o['spalter']}, {o['mm']}, (select id from public.placeringer where navn = {q(placering)} limit 1), {q(note)},
         (select id from imp_saelger where navn = {q(o['saelger'])}), {q(nr)}
  from (select id from imp_kunde where numre = {q(numre)} and id is not null limit 1) k
  on conflict (importeret_fra) do update set titel = excluded.titel, status = excluded.status, fra_dato = excluded.fra_dato,
     til_dato = excluded.til_dato, moenster = excluded.moenster, spalter = excluded.spalter, hoejde_mm = excluded.hoejde_mm,
     placering_id = excluded.placering_id, note = excluded.note
  returning id, spalter, hoejde_mm, placering_id),
uger(d) as (values {', '.join('(date ' + q(onsdag(x).isoformat()) + ')' for x in ugeliste)}),
vaek as (
  -- Ved en ny kørsel: importerede uger, der ikke længere står i annoncesystemet, fjernes
  delete from public.indrykninger i using a, public.udgaver u
   where i.aftale_id = a.id and i.udgave_id = u.id and i.importeret_beloeb is not null
     and u.udgivelsesdato not in (select d from uger)
  returning i.id),
ret as (
  update public.indrykninger i set importeret_beloeb = {o['beloeb']}
    from a where i.aftale_id = a.id and i.importeret_beloeb is not null
  returning i.id)
insert into public.indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id, annoncetype, status, importeret_beloeb)
select a.id, u.id, a.spalter, a.hoejde_mm, a.placering_id, {q('gentager' if moenster != 'valgte' else 'skal_laves')}, 'kunde_godkendt', {o['beloeb']}
from a join public.udgaver u on u.publikation_id = (select id from public.publikationer where kode = 'dragoer-nyt')
 and u.udgivelsesdato in (select d from uger)
where not exists (select 1 from public.indrykninger x where x.aftale_id = a.id and x.udgave_id = u.id)
order by u.udgivelsesdato;""")
    p("select (select count(*) from imp_kunde where id is not null) as kunder, "
      "(select count(*) from public.aftaler where importeret_fra is not null) as aftaler, "
      "(select count(*) from public.indrykninger where importeret_beloeb is not null) as uger;")
    if manglende:
        p("-- Kunder, der kun fandtes i annonceoverblikket: " + ", ".join(sorted(set(manglende))))
    print("\n".join(ud))

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
