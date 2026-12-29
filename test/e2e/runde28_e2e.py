# Ende-til-ende-test: rabatforslag efter mønster, intet forslag på importerede aftaler, nye rabatter og slet aftaler.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
pub = sql("select id from publikationer where kode = 'dragoer-nyt'"); plc = sql("select id from placeringer where navn = 'Fri placering'")
def ny_aftale(kunde, titel, moenster, importeret=None):
    sql(f"insert into kunder (navn) values ('{kunde}')")
    sql(f"insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id, moenster, importeret_fra) "
        f"select id, '{pub}', '{titel}', 'loebende', (select min(udgivelsesdato) from udgaver where udgivelsesdato > current_date), 2, 100, '{plc}', '{moenster}', "
        f"{'null' if not importeret else repr(importeret)} from kunder where navn = '{kunde}'")
    sql(f"insert into indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) select a.id, u.id, 2, 100, a.placering_id "
        f"from aftaler a join udgaver u on u.publikation_id = a.publikation_id where a.titel = '{titel}' and u.udgivelsesdato >= a.fra_dato "
        f"and u.udgivelsesdato < a.fra_dato + interval '12 months' and passer_moenster(a.moenster, a.fra_dato, u.udgivelsesdato)")
    return sql(f"select id from aftaler where titel = '{titel}'")
A = ny_aftale("R28 Kiropraktor", "R28 hver anden uge", "ulige")
B = ny_aftale("R28 Importeret", "R28 importeret", "ulige", "R28-1")
C = ny_aftale("R28 Dublet", "R28 dublet 1", "hver")
D = sql(f"insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id) select kunde_id, publikation_id, 'R28 dublet 2', 'engang', fra_dato, 2, 100, placering_id from aftaler where id = '{C}' returning id").splitlines()[0]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1400, h=1000).new_page()
    dialoger = []; svar = {"accept": True}
    t.on("dialog", lambda d: (dialoger.append(d.message), d.accept() if svar["accept"] else d.dismiss()))
    # Hver anden uge → 26 indrykninger, 30 %
    t.goto(f"{U}/backbone/aftaler/{A}"); t.wait_for_timeout(2000)
    t.locator("section textarea").first.fill("Tjek rabat"); dialoger.clear()
    t.click("button:has-text('Gem')"); t.wait_for_timeout(2500)
    d = next((x for x in dialoger if "ingen rabataftale" in x), "")
    tjek("30 %" in d and "Årskunde" not in d and "giver null" not in d, f"Hver anden uge foreslår 30 % og et rigtigt antal ({d[:120]!r})")
    tjek(sql("select max(coalesce(r.procent, trin_procent(r.trin_id, r.gyldig_fra))) from kunde_rabatter r join kunder k on k.id = r.kunde_id where k.navn = 'R28 Kiropraktor'") in ("30", "30.0"), "Kunden fik 30 %")
    # Importeret aftale → intet spørgsmål
    t.goto(f"{U}/backbone/aftaler/{B}"); t.wait_for_timeout(2000)
    t.locator("section textarea").first.fill("Rettet note"); dialoger.clear()
    t.click("button:has-text('Gem')"); t.wait_for_timeout(2500)
    tjek(any("ingen rabataftale" in x and "30 %" in x for x in dialoger), "Aftale fra annoncesystemet giver også rabatspørgsmål (ændret 30/12)")
    # Listen over nye rabatter
    t.goto(f"{U}/indstillinger/rabatter"); t.wait_for_timeout(2000)
    tekst = t.inner_text("[data-testid=nye-rabatter]")
    tjek("R28 Kiropraktor" in tekst and "ulige uger" in tekst, "Indstillinger → Rabatter viser nye rabatter med kundens annoncer")
    t.screenshot(path="/tmp/shots/r28-nye-rabatter.png", full_page=True)
    # Slet én aftale fra aftalen
    t.goto(f"{U}/backbone/aftaler/{B}"); t.wait_for_timeout(2000); dialoger.clear()
    t.click("[data-testid=slet-aftale]"); t.wait_for_timeout(2500)
    tjek(any("annoncesystem.dk" in x for x in dialoger) and sql(f"select count(*) from aftaler where id = '{B}'") == "0", "Slet aftale (også fra annoncesystemet)")
    tjek(t.url.rstrip("/").endswith("/backbone/aftaler"), "Efter sletning går man til Aftaler")
    # Slet flere fra listen
    t.click("button:has-text('Liste')"); t.wait_for_timeout(1500)
    t.fill("input[type=search]", "R28 dublet"); t.wait_for_timeout(400)
    t.click("[data-testid=vaelg-aftaler]")
    for r in t.locator("tbody tr").all(): r.locator("[data-testid=vaelg-raekke]").check()
    t.screenshot(path="/tmp/shots/r28-liste.png")
    dialoger.clear(); t.click("[data-testid=slet-valgte-aftaler]"); t.wait_for_timeout(2500)
    tjek("2 aftaler slettet" in t.inner_text("[data-testid=resultat]") and sql(f"select count(*) from aftaler where id in ('{C}', '{D}')") == "0", "To aftaler slettet fra listen")
    # Layouter ser ikke knapperne
    l = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    l.goto(f"{U}/backbone/aftaler/{A}"); l.wait_for_timeout(2000)
    tjek(l.locator("[data-testid=slet-aftale]").count() == 0, "Layouteren kan ikke slette aftaler")
    b.close()
print("FEJL:", fejl) if fejl else print("ALLE OK")
