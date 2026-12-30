# Ende-til-ende-test: årsaftale med slutdato (som fra annoncesystemet) giver Årskunde, og listen "Årskunder uden fuld rabat".
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
pub = sql("select id from publikationer where kode = 'dragoer-nyt'"); plc = sql("select id from placeringer where navn = 'Fri placering'")
def aarsaftale(kunde, titel, imp):
    sql(f"insert into kunder (navn) values ('{kunde}')")
    sql(f"insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id, moenster, importeret_fra) "
        f"select id, '{pub}', '{titel}', 'loebende', d, d + 364, 2, 115, '{plc}', 'hver', '{imp}' "
        f"from kunder, (select min(udgivelsesdato) d from udgaver where udgivelsesdato > current_date) x where navn = '{kunde}'")
    sql(f"insert into indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id, importeret_beloeb) select a.id, u.id, 2, 115, a.placering_id, 621 "
        f"from aftaler a join udgaver u on u.publikation_id = a.publikation_id where a.titel = '{titel}' and u.udgivelsesdato between a.fra_dato and a.til_dato")
    return sql(f"select id from aftaler where titel = '{titel}'")
A = aarsaftale("R30 Finlow", "R30 Finlow - årsaftale", "R30-1")
B = aarsaftale("R30 KS-El", "R30 KS-El - årsaftale", "R30-2")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1400, h=1000).new_page()
    dialoger = []
    t.on("dialog", lambda d: (dialoger.append(d.message), d.dismiss() if "rabat" in d.message and "Vil du" in d.message else d.accept()))
    # Årsaftale med slutdato → Årskunde (40 %), ikke 26 indrykninger
    t.goto(f"{U}/backbone/aftaler/{A}"); t.wait_for_timeout(2000)
    t.locator("section textarea").first.fill("Tjek rabat"); dialoger.clear()
    t.click("button:has-text('Gem')"); t.wait_for_timeout(2500)
    d = next((x for x in dialoger if "rabat" in x), "")
    tjek("Årskunde" in d and "40 %" in d and "26 indrykninger" not in d, f"Årsaftale med slutdato foreslår Årskunde 40 % ({d[:120]!r})")
    # Listen i Indstillinger → Rabatter
    t.goto(f"{U}/indstillinger/rabatter"); t.wait_for_timeout(2500)
    liste = t.inner_text("[data-testid=aarskunder]")
    tjek("R30 Finlow" in liste and "R30 KS-El" in liste and "Ingen rabat" in liste, "Listen viser årskunder uden rabat")
    t.screenshot(path="/tmp/shots/r30-aarskunder.png")
    t.locator("[data-testid=aarskunde-raekke]", has_text="R30 Finlow").locator("[data-testid=aarskunde-giv]").click(); t.wait_for_timeout(2500)
    tjek("R30 Finlow har fået Årskunde" in t.inner_text("[data-testid=aarskunde-besked]"), "Giv-knappen giver rabatten")
    tjek(sql(f"select count(*) from kunde_rabatter r join rabattrin x on x.id = r.trin_id join kunder k on k.id = r.kunde_id where k.navn = 'R30 Finlow' and x.navn = 'Årskunde'") == "1", "Finlow har Årskunde i databasen")
    tjek(t.locator("[data-testid=aarskunde-raekke]", has_text="R30 Finlow").count() == 0, "Finlow er væk fra listen")
    tjek(sql("select count(*) from indrykninger i join aftaler a on a.id = i.aftale_id where a.titel = 'R30 Finlow - årsaftale' and i.importeret_beloeb = 621") != "0", "Importerede priser er uændrede")
    # Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    m.goto(f"{U}/indstillinger/rabatter"); m.wait_for_timeout(2500)
    tjek(m.evaluate("document.documentElement.scrollWidth") <= 392, "Mobil: listen uden vandret rulning")
    b.close()
print("FEJL:", fejl) if fejl else print("ALLE OK")
