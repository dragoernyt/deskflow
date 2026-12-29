# Ende-til-ende-test: hurtig booking og opgradering af rabat, deling mellem to andre kunder, links til kunder og menu.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
sql("insert into kunder (navn) values ('R29 Osbæck'), ('R29 Kirkerne'), ('R29 Dragør Kirke'), ('R29 Store Magleby Kirke')")
KO = sql("select id from kunder where navn = 'R29 Osbæck'"); KK = sql("select id from kunder where navn = 'R29 Kirkerne'")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1400, h=1000).new_page()
    dialoger = []
    t.on("dialog", lambda d: (dialoger.append(d.message), d.accept()))
    # ── Hurtig booking: 6 annoncer hver 2. uge → 6 indrykninger
    t.goto(f"{U}/backbone/kunder/{KO}"); t.wait_for_timeout(2000)
    t.click("[data-testid=hurtig-booking]"); t.wait_for_timeout(1500)
    t.fill("[data-testid=hb-titel]", "Forår"); t.select_option("[data-testid=hb-hyppighed]", "hver2"); t.fill("[data-testid=hb-antal]", "6")
    t.screenshot(path="/tmp/shots/r29-hurtig.png")
    dialoger.clear(); t.click("[data-testid=hb-book]"); t.wait_for_timeout(3000)
    tjek("6 annoncer" in t.inner_text("[data-testid=booking-resultat]"), "Hurtig booking opretter aftalen med 6 annoncer")
    d = next((x for x in dialoger if "rabat" in x), "")
    tjek("6 indrykninger" in d, f"Rabatforslag efter hurtig booking ({d[:80]!r})")
    tjek(sql(f"select count(*) from aftaler where kunde_id = '{KO}' and type = 'kampagne' and moenster = 'hver2'") == "1", "Aftalen er en kampagne hver 2. uge")
    # ── Senere: løbende hver uge → opgradering til Årskunde
    t.click("text=Book en mere"); t.wait_for_timeout(300)
    t.select_option("[data-testid=hb-hyppighed]", "hver"); t.fill("[data-testid=hb-antal]", "")
    t.select_option("[data-testid=hb-fra]", index=10)
    dialoger.clear(); t.click("[data-testid=hb-book]"); t.wait_for_timeout(3000)
    d = next((x for x in dialoger if "rabat" in x), "")
    tjek("opgradere" in d and "Årskunde" in d and "6 indrykninger" in d, f"Spørger om opgradering til Årskunde ({d[:100]!r})")
    tjek(sql(f"select count(*) from kunde_rabatter r join rabattrin t on t.id = r.trin_id where r.kunde_id = '{KO}' and t.navn = 'Årskunde' and r.gyldig_til is null") == "1"
         and sql(f"select count(*) from kunde_rabatter where kunde_id = '{KO}' and gyldig_til is not null") == "1", "Årskunde gælder nu, og den gamle rabat er afsluttet")
    # ── Deling: to kirker betaler 50 % hver af den fælles kunde
    t.goto(f"{U}/backbone/kunder/{KK}?fane=fakturering"); t.wait_for_timeout(2000)
    t.select_option("select[aria-label='Hvem betaler']", "del"); t.wait_for_timeout(300)
    for navn in ("R29 Dragør Kirke", "R29 Store Magleby"):
        t.fill("[data-testid=del-soeg]", navn); t.wait_for_timeout(800)
        t.locator(".valgliste-fund button", has_text=navn).first.click(); t.wait_for_timeout(200)
    tjek(t.locator("[data-testid=del-procent]").count() == 3, "Tre betalere: kunden selv og to kirker")
    t.locator("[data-testid=deleditor] tr", has_text="kunden selv").locator("button[aria-label=Fjern]").click()
    t.click("text=Fordel ligeligt")
    t.screenshot(path="/tmp/shots/r29-deling.png")
    t.click("button:has-text('Gem')"); t.wait_for_timeout(1500)
    r = sql(f"select string_agg(k.navn || ':' || f.procent::int, ',' order by k.navn) from betalingsfordeling f join kunder k on k.id = f.betaler_kunde_id where f.kunde_id = '{KK}'")
    tjek(r == "R29 Dragør Kirke:50,R29 Store Magleby Kirke:50", f"To kirker deler 100 % ({r})")
    t.reload(); t.wait_for_timeout(2000)
    tjek(t.locator("[data-testid=del-procent]").count() == 2 and t.locator("[data-testid=deleditor] tbody tr", has_text="kunden selv").count() == 0, "Delingen vises igen uden kunden selv")
    # ── Links til kunden fra Aftaler
    t.goto(f"{U}/backbone/aftaler"); t.wait_for_timeout(1500)
    t.click("button:has-text('Liste')"); t.wait_for_timeout(1500)
    t.fill("input[type=search]", "R29 Osbæck"); t.wait_for_timeout(400)
    t.locator("tbody tr").first.locator("[data-testid=kundelink]").last.click(); t.wait_for_timeout(1500)
    tjek(f"/backbone/kunder/{KO}" in t.url, "Kundens navn i Aftaler → Liste åbner kundekortet")
    aid = sql(f"select id from aftaler where kunde_id = '{KO}' order by ordrenummer limit 1")
    t.goto(f"{U}/backbone/kunde-for-aftale/{aid}"); t.wait_for_timeout(1500)
    tjek(f"/backbone/kunder/{KO}" in t.url, "Link fra Avisen (kunde-for-aftale) åbner kundekortet")
    # ── Menuen
    t.click(".menugruppe[data-menu=annoncer] > button"); t.wait_for_timeout(200)
    tjek(t.locator(".menugruppe[data-menu=annoncer] a", has_text="Kunder").count() == 1, "Kunder står under Annoncer")
    t.keyboard.press("Escape")
    t.click(".menugruppe[data-menu=salg] > button"); t.wait_for_timeout(200)
    tjek(t.locator(".menugruppe[data-menu=salg] a", has_text="Aftaler").count() == 1, "Aftaler står under Salg")
    # Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    m.goto(f"{U}/backbone/kunder/{KO}"); m.wait_for_timeout(2000); m.click("[data-testid=hurtig-booking]"); m.wait_for_timeout(1200)
    tjek(m.evaluate("document.documentElement.scrollWidth") <= 392, "Mobil: hurtig booking uden vandret rulning")
    m.screenshot(path="/tmp/shots/r29-mobil.png")
    b.close()
print("FEJL:", fejl) if fejl else print("ALLE OK")
