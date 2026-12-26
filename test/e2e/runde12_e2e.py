# Ende-til-ende-test: trin 8, omsætning og eksport.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
import datetime as dt
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"
sql("insert into priser (placering_id, mm_pris, gyldig_fra) select id, 4.50, '2020-01-01' from placeringer where navn = 'Fri placering'")
PUB = sql("select id from publikationer where navn='Dragør Nyt'"); FRI = sql("select id from placeringer where navn='Fri placering'")
I_DAG = dt.date.today(); AAR = I_DAG.year
def udgave(d):
    sql(f"insert into udgaver (publikation_id, udgivelsesdato) values ('{PUB}', '{d}') on conflict do nothing")
    return sql(f"select id from udgaver where publikation_id='{PUB}' and udgivelsesdato='{d}'")
K1 = sql("select id from kunder where kundenummer=10001"); K2 = sql("select id from kunder where kundenummer=10002")
def aftale(k, titel, d, s, h, egen="false"):
    u = udgave(d)
    a = sql(f"insert into aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id, egenannonce) values ('{k}', '{PUB}', '{titel}', '{d}', '{d}', {s}, {h}, '{FRI}', {egen}) returning id").splitlines()[0]
    sql(f"insert into indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values ('{a}', '{u}', {s}, {h}, '{FRI}')")
    return a
# Sidste år: Blomster 2 × 100 = 900. I år: Blomster 2 × 200 = 1.800 (booket), Bageriet (Mikael) 2 × 125 = 1.125, egen annonce 1 × 100 = 450
d_i_aar = max(I_DAG + dt.timedelta(days=14), dt.date(AAR, 1, 15)) if I_DAG.month < 12 else dt.date(AAR, 12, 30)
d_i_aar = d_i_aar if d_i_aar.year == AAR else dt.date(AAR, 12, 30)
aftale(K1, "Sidste år", d_i_aar.replace(year=AAR - 1).isoformat(), 2, 100)
A1 = aftale(K1, "Blomster", d_i_aar.isoformat(), 2, 200)
A2 = aftale(K2, "Brød", d_i_aar.isoformat(), 2, 125)
aftale(K1, "Egen", d_i_aar.isoformat(), 1, 100, "true")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); t.on("dialog", lambda d: d.accept())
    t.goto(f"{U}/backbone/omsaetning"); t.wait_for_timeout(2500)
    kort = t.locator(".tidskort")
    def netto(k, sp, h): return float(sql(f"select netto from beregn_pris('{FRI}', {sp}, {h}, '{d_i_aar}', null, '{k}')"))
    n1, n2 = netto(K1, 2, 200), netto(K2, 2, 125)
    fmt = lambda x: f"{round(x):,}".replace(",", ".")
    tjek(f"{fmt(n1 + n2)} kr." in kort.nth(1).inner_text(), f"Booket i år = summen af nettopriserne efter rabat ({fmt(n1 + n2)}: {kort.nth(1).inner_text()!r})")
    tjek("900 kr." in kort.nth(2).inner_text(), "Sidste år: 900")
    tjek("450 kr." in kort.nth(3).inner_text() and "tæller ikke med" in kort.nth(3).inner_text(), "Egne annoncer vises med værdi, men tæller ikke med")
    tjek(t.locator(".graf-md").count() == 12, "Diagram med 12 måneder")
    raek = t.locator("tbody tr", has_text="Dragør Blomster")
    tjek(fmt(n1) in raek.inner_text() and "900" in raek.inner_text() and f"+{round((n1 - 900) / 900 * 100)} %" in raek.inner_text(), f"Kunde: i år, sidste år og ændring ({raek.inner_text()!r})")
    t.click("[aria-label=Opdeling] button:has-text('Sælger')"); t.wait_for_timeout(400)
    tjek(t.locator("tbody tr", has_text="Mikael").count() == 1, "Opdelt på sælger")
    t.click("[aria-label=Opdeling] button:has-text('Produkt')"); t.wait_for_timeout(400)
    tjek(t.locator("tbody tr", has_text="Print").count() == 1, "Opdelt på produkt")
    with t.expect_download() as dl:
        t.click("button:has-text('Eksportér til Excel')")
    tjek(dl.value.suggested_filename.startswith("omsaetning-produkt"), "Omsætning kan eksporteres")
    t.screenshot(path="/tmp/shots/r12-omsaetning.png", full_page=True)
    # Sælgeren ser kun sin egen
    m = ctx(b, MIKAEL, "mikael@dragoernyt.dk").new_page()
    m.goto(f"{U}/backbone/omsaetning"); m.wait_for_timeout(2500)
    tjek(m.locator(".maerke", has_text="Din egen omsætning").count() == 1 and m.locator("tbody tr", has_text="Dragør Blomster").count() == 0
         and m.locator("tbody tr", has_text="Bageriet").count() == 1, "Sælger ser kun sin egen omsætning")
    tjek(m.locator("[aria-label=Opdeling] button", has_text="Sælger").count() == 0, "Sælger kan ikke dele op på sælger")
    # Kundekortet
    t.goto(f"{U}/backbone/kunder/{K1}"); t.wait_for_timeout(2000)
    ko = t.locator(".kundeomsaetning").inner_text()
    tjek(f"{AAR - 1}" in ko and "900 kr." in ko and "Booket resten" in ko, f"Kundekortet viser omsætning pr. år ({ko!r})")
    # Sælger på aftalen
    t.goto(f"{U}/backbone/aftaler/{A1}"); t.wait_for_timeout(2000)
    t.select_option("label:has-text('Sælger (får omsætningen)') select", label="Mikael Sonne")
    t.locator("button:has-text('Gem')").last.click(); t.wait_for_timeout(1500)
    tjek(sql(f"select saelger_id from aftaler where id='{A1}'") == MIKAEL, "Sælger på aftalen kan ændres")
    m.reload(); m.wait_for_timeout(2500)
    tjek(m.locator("tbody tr", has_text="Dragør Blomster").count() == 1, "Omsætningen følger sælgeren på aftalen")
    # Eksport på listerne
    for sti, navn in [("/backbone/aftaler?uge=" + d_i_aar.isoformat(), "aftaler-uge"), ("/backbone/kunder", "kunder"), ("/backbone/onlineannoncer", "onlineannoncer"), ("/backbone/some-annoncer", "some-annoncer"), ("/backbone/fakturering", "fakturalinjer")]:
        t.goto(U + sti); t.wait_for_timeout(1800)
        tjek(t.locator("button:has-text('Eksportér til Excel')").count() >= 1, f"Eksport-knap: {navn}")
    t.goto(f"{U}/backbone/aftaler?uge={d_i_aar.isoformat()}"); t.wait_for_timeout(2000)
    with t.expect_download() as dl:
        t.click("button:has-text('Eksportér til Excel')")
    indhold = open(dl.value.path(), encoding="utf-8-sig").read()
    tjek("Kunde" in indhold and "Dragør Blomster" in indhold and "2 × 200 mm" in indhold, "Ugevisningen eksporteres med de viste kolonner")
    mob = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    mob.goto(f"{U}/backbone/omsaetning"); mob.wait_for_timeout(2000)
    tjek(mob.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Ingen vandret rulning på mobil")
    b.close()
