# Ende-til-ende-test: import fra annoncesystem.dk (kunder, gamle sælgere, 2026-annoncer).
# Importfilen laves af deploy/import/annoncesystem_import.py og ligger IKKE i arkivet (rigtige kundedata).
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
import subprocess, os
U = "http://localhost:4173"
FIL = "/tmp/annoncesystem_2026.sql"
if not os.path.exists(FIL):
    print("SPRUNGET OVER: importfilen findes ikke"); raise SystemExit
def koer():
    r = subprocess.run(["psql", "-h", "/tmp/pg", "-p", "5433", "-U", "postgres", "-d", "e2e", "-X", "-q", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-f", FIL], capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr
kode, ud = koer()
tjek(kode == 0, f"Importen kører uden fejl ({ud.strip().splitlines()[-3:] if ud else ''})")
k1 = sql("select count(*) from kunder where gammelt_kundenummer <> ''"); a1 = sql("select count(*) from aftaler where importeret_fra is not null")
kode, _ = koer()
tjek(kode == 0 and sql("select count(*) from kunder where gammelt_kundenummer <> ''") == k1 and sql("select count(*) from aftaler where importeret_fra is not null") == a1, f"Importen kan køres igen uden dubletter ({k1} kunder, {a1} aftaler)")
tjek(sql("select gammelt_kundenummer from kunder where navn = 'Søndre Tangvej 10-12 ApS'") == "505544686, 505544687", "Ens navn og e-mail lægges sammen, begge gamle numre gemmes")
tjek(sql("select string_agg(fulde_navn, ',' order by fulde_navn) from profiler where gammel_saelger and not aktiv") == "Henrik Stark,Jens Munch,Peter Fugl Jensen", "Gamle sælgere oprettet uden login")
tjek(sql("select p.fulde_navn from kunder k join profiler p on p.id = k.saelger_id where k.navn = 'Finlow VVS A/S'") == "Peter Fugl Jensen", "Kunden får sin sælger fra annoncesystemets kundekartotek")
tjek(sql("select count(*) from indrykninger i join aftaler a on a.id = i.aftale_id where a.importeret_fra = '69326'") == "52", "Årsaftale (Café Espersen) får alle uger 1–52")
tjek(sql("select moenster || ':' || (select count(*) from indrykninger where aftale_id = a.id) from aftaler a where importeret_fra = '69324'") == "ulige:26", "Hver anden uge (Knud Verdich) bliver ulige uger")
tjek(sql("select p.navn from aftaler a join placeringer p on p.id = a.placering_id where importeret_fra = '69329'") == "Side 2", "Særplacering 'side 2' bliver Side 2")
tjek(sql("select redaktionelt::text from aftaler where importeret_fra = '69362'") == "true", "Kolofonen er redaktionel egenannonce")
# Fakturering: importerede uger faktureres aldrig fra Deskflow
n = subprocess.run(["psql", "-h", "/tmp/pg", "-p", "5433", "-U", "postgres", "-d", "e2e", "-Atqc",
    f"begin; select set_config('request.jwt.claim.sub', '{THOMAS}', true) is not null; set local role authenticated; select public.lav_fakturakladder('2026-12-01', '2026-12-28'); "
    "select count(*) from public.faktura_linjer l join public.indrykninger i on i.id = l.indrykning_id where i.importeret_beloeb is not null; "
    "select coalesce(sum(beloeb), 0) from public.omsaetning_linjer('2026-12-01', '2026-12-28') where kilde = 'faktureret'; "
    "select count(*) from public.omsaetning_linjer('2026-12-01', '2026-12-28') where kilde = 'booket'; rollback;"], capture_output=True, text=True).stdout.split()
tjek(len(n) >= 5 and n[2] == "0", f"Ingen fakturalinjer for importerede uger ({n})")
tjek(len(n) >= 5 and float(n[3]) > 100000 and n[4] == "0", f"Omsætning: importerede uger tæller som faktureret, ikke booket ({n[3:5]})")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1400, h=1000).new_page()
    fid = sql("select id from kunder where navn = 'Finlow VVS A/S'")
    t.goto(f"{U}/backbone/kunder/{fid}"); t.wait_for_timeout(2500)
    g = t.locator("[data-testid=gammel-saelger]")
    tjek(g.count() == 1 and "Peter Fugl Jensen" in g.inner_text(), "Kundekortet advarer om sælger fra det gamle system")
    t.screenshot(path="/tmp/shots/r25-kundekort.png")
    t.goto(f"{U}/"); t.wait_for_timeout(2000)
    tjek(t.locator("[data-testid=gamle-saelgere-flag]").count() == 0, "Intet flag uden ny aktivitet")
    pub = sql("select id from publikationer where kode = 'dragoer-nyt'"); fri = sql("select id from placeringer where navn = 'Fri placering'")
    sql(f"insert into aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id) values ('{fid}', '{pub}', 'Ny Finlow 2027', '2027-01-06', '2027-01-06', 2, 100, '{fri}')")
    t.reload(); t.wait_for_timeout(2000)
    f = t.locator("[data-testid=gamle-saelgere-flag]")
    tjek(f.count() == 1 and "Finlow" in f.inner_text() and "Peter Fugl Jensen" in f.inner_text(), "Ny aftale → flag: skift sælger")
    t.screenshot(path="/tmp/shots/r25-flag.png")
    sql(f"update kunder set saelger_id = '{THOMAS}', ansvarlig_id = null where id = '{fid}'")
    t.reload(); t.wait_for_timeout(2000)
    tjek(t.locator("[data-testid=gamle-saelgere-flag]").count() == 0, "Ny sælger → flaget forsvinder")
    t.goto(f"{U}/backbone/aftaler?uge=2026-12-09"); t.wait_for_timeout(2500)
    t.screenshot(path="/tmp/shots/r25-uge50.png", full_page=True)
    tjek(t.locator("body", has_text="Cafe Espersen").count() == 1 and t.locator("body", has_text="Finlow VVS").count() == 1, "Aftaler → Uge 50 2026 viser de importerede annoncer")
    t.goto(f"{U}/backbone/kunder"); t.wait_for_timeout(2500)
    t.screenshot(path="/tmp/shots/r25-kunder.png")
    b.close()
print("FEJL:", fejl or "ingen")
