# Ende-til-ende-test: slet kunder (flere ad gangen), forslag til private/dødsannoncer og link til CVR på Virk.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
pub = sql("select id from publikationer where kode = 'dragoer-nyt'"); plc = sql("select id from placeringer order by navn limit 1")
sql("insert into kunder (navn) values ('R26 Uden aftale'), ('R26 Med aftale'), ('R26 Familien Hansen')")
sql("insert into kunder (navn, cvr) values ('R26 Firma', '30179307')")
for navn, titel in (("R26 Med aftale", "Testannonce"), ("R26 Familien Hansen", "Dødsannonce for Karen Hansen")):
    sql(f"insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id) "
        f"select id, '{pub}', '{titel}', 'engang', current_date + 7, current_date + 7, 2, 100, '{plc}' from kunder where navn = '{navn}'")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1400, h=1000).new_page()
    dialoger = []
    t.on("dialog", lambda d: (dialoger.append(d.message), d.accept()))
    t.goto(f"{U}/backbone/kunder"); t.wait_for_timeout(2000)
    t.fill("input[type=search]", "R26"); t.wait_for_timeout(300)
    t.click("[data-testid=vaelg-kunder]")
    tjek(t.locator("[data-testid=vaelg-raekke]").count() == 4, "Vælg kunder viser flueben ved hver kunde")
    for navn in ("R26 Uden aftale", "R26 Med aftale"):
        t.locator("tr", has_text=navn).locator("[data-testid=vaelg-raekke]").check()
    t.screenshot(path="/tmp/shots/r26-vaelg.png")
    t.click("[data-testid=slet-valgte]"); t.wait_for_timeout(2500)
    tjek(len(dialoger) == 2 and "har aftaler" in dialoger[1], f"Der spørges først om sletning og så om aftalerne ({len(dialoger)} spørgsmål)")
    tjek("2 kunder slettet" in t.inner_text("[data-testid=resultat]"), "To kunder slettet, også den med en aftale")
    tjek(sql("select count(*) from kunder where navn in ('R26 Uden aftale', 'R26 Med aftale')") == "0"
         and sql("select count(*) from aftaler where titel = 'Testannonce'") == "0", "Kunderne og aftalen er væk fra databasen")
    # Importerede kunder kan ikke slettes
    imp = sql("insert into kunder (navn) values ('R26 Importeret') returning id").splitlines()[0]
    sql(f"insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id, importeret_fra) values ('{imp}', '{pub}', 'Gammel', 'loebende', current_date, 2, 100, '{plc}', 'R26-1')")
    t.reload(); t.wait_for_timeout(2000); t.fill("input[type=search]", "R26 Importeret"); t.wait_for_timeout(300)
    t.click("[data-testid=vaelg-kunder]"); t.locator("[data-testid=vaelg-raekke]").first.check()
    t.click("[data-testid=slet-valgte]"); t.wait_for_timeout(2000)
    tjek("annoncesystem.dk" in t.inner_text("[data-testid=resultat]") and sql(f"select count(*) from kunder where id = '{imp}'") == "1",
         "Kunde med annoncer fra annoncesystemet bliver ikke slettet (med forklaring)")
    t.click("[data-testid=markeringsbjaelke] >> text=Luk")
    # Forslag til private / dødsannoncer
    t.fill("input[type=search]", ""); t.click("[data-testid=forslag-private]"); t.wait_for_timeout(1500)
    r = t.locator("tr", has_text="R26 Familien Hansen")
    tjek(r.count() == 1 and "Dødsannonce" in r.locator("[data-testid=forslag]").inner_text(), "Familien Hansen foreslås som dødsannonce")
    tjek(t.locator("tr", has_text="R26 Firma").count() == 0, "Kunde med CVR foreslås ikke")
    t.screenshot(path="/tmp/shots/r26-forslag.png")
    # Flyt kun Familien Hansen
    t.locator("[data-testid=vaelg-raekke]").first.evaluate("e => e")  # sikrer at tabellen er der
    t.locator("th input[type=checkbox]").uncheck(); r.locator("[data-testid=vaelg-raekke]").check()
    t.click("[data-testid=flyt-forslag]"); t.wait_for_timeout(2000)
    kat, nr = sql("select kategori || '|' || kundenummer from kunder where navn = 'R26 Familien Hansen'").split("|")
    tjek(kat == "doedsannonce" and 910001 <= int(nr) <= 919999, f"Flyttet til dødsannoncer med nyt nummer ({kat}, {nr})")
    # Link til Virk
    fid = sql("select id from kunder where navn = 'R26 Firma'")
    t.goto(f"{U}/backbone/kunder/{fid}"); t.wait_for_timeout(2000)
    t.locator("[role=tab]", has_text="Stamdata").click(); t.wait_for_timeout(300)
    a = t.locator("[data-testid=virk-link]")
    tjek(a.get_attribute("href") == "https://datacvr.virk.dk/enhed/virksomhed/30179307" and a.get_attribute("target") == "_blank", "Link til CVR på Virk åbner virksomheden i et nyt vindue")
    hid = sql("select id from kunder where navn = 'R26 Importeret'")
    t.goto(f"{U}/backbone/kunder/{hid}"); t.wait_for_timeout(2000); t.locator("[role=tab]", has_text="Stamdata").click(); t.wait_for_timeout(300)
    tjek("soegeresultater?fritekst=R26%20Importeret" in (t.locator("[data-testid=virk-link]").get_attribute("href") or ""), "Uden CVR søger linket på navnet")
    t.screenshot(path="/tmp/shots/r26-virk.png")
    # Sælger ser ikke knapperne
    s = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    s.goto(f"{U}/backbone/kunder"); s.wait_for_timeout(2000)
    tjek(s.locator("[data-testid=vaelg-kunder]").count() == 0, "Kun administrator kan vælge og slette kunder")
    # Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    m.goto(f"{U}/backbone/kunder"); m.wait_for_timeout(2000); m.click("[data-testid=vaelg-kunder]"); m.wait_for_timeout(300)
    tjek(m.evaluate("document.documentElement.scrollWidth") <= 392, "Mobil: ingen vandret rulning med valg slået til")
    m.screenshot(path="/tmp/shots/r26-mobil.png")
    b.close()
print("FEJL:", fejl) if fejl else print("ALLE OK")
