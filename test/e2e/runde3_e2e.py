# Ende-til-ende-test: deling af regningen, egne annoncer / redaktionelt, størrelse over købt placering.
# Kør efter test/e2e/nulstil.sh.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"

sql("insert into priser (placering_id, mm_pris) select id, v from (values ('Fri placering', 4.50), ('Højreside', 5.50), ('Forside', 9.00)) t(n, v) join placeringer p on p.navn = t.n")
PUB = sql("select id from publikationer where navn='Dragør Nyt'")
FRI = sql("select id from placeringer where navn='Fri placering'")
UDG = sql("select string_agg(id::text, ',' order by udgivelsesdato) from (select id, udgivelsesdato from udgaver where udgivelsesdato > current_date and not aflyst order by udgivelsesdato limit 4) x").split(",")
FOERSTE = sql(f"select udgivelsesdato from udgaver where id='{UDG[0]}'")
def aftale(kundenr, titel, spalter, h):
    aid = sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id)
      select id, '{PUB}', '{titel}', 'loebende', '{FOERSTE}', {spalter}, {h}, '{FRI}' from kunder where kundenummer={kundenr} returning id""").splitlines()[0]
    for i, u in enumerate(UDG):
        sql(f"insert into indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id) values ('{aid}', '{u}', {i+1}, {spalter}, {h}, '{FRI}')")
    return aid
A = aftale(10002, "Brød hver uge", 2, 100)
B = aftale(10001, "Kolofon", 1, 120)
K2 = sql("select id from kunder where kundenummer=10002")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page()
    pg.on("dialog", lambda d: d.accept())

    # ── Kundekortet: tre lige valg under Hvem betaler
    pg.goto(f"{U}/backbone/kunder/{K2}?fane=fakturering"); pg.wait_for_timeout(1800)
    valg = pg.locator("fieldset[aria-label='Hvem betaler']")
    tjek(valg.locator("input[type=radio]").count() == 3, "Tre valg: selv, anden betaler, del")
    tjek(valg.locator("input[type=radio]").nth(0).is_checked(), "Standard: kunden selv")
    valg.locator("text=Del regningen mellem to kunder").click()
    pg.fill("input[placeholder='Søg på navn eller kundenummer']", "Blomster"); pg.wait_for_timeout(800)
    pg.locator(".valgliste-fund button", has_text="Dragør Blomster").click(); pg.wait_for_timeout(200)
    tjek(pg.locator(".delskyder input[type=range]").count() == 1, "Deling giver en skyder")
    pg.locator(".delskyder button.chip", has_text="60/40").click()
    tjek("60 %" in pg.inner_text(".delskyder") and "40 %" in pg.inner_text(".delskyder"), "Skyderen viser 60/40")
    sl = pg.locator(".delskyder input[type=range]"); sl.focus(); pg.keyboard.press("ArrowRight"); pg.keyboard.press("ArrowLeft")
    pg.screenshot(path="/tmp/shots/f1-skyder.png")
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(1500)
    tjek(sql(f"select string_agg(procent::int::text, '/' order by raekkefoelge) from betalingsfordeling where kunde_id='{K2}'") == "60/40", "Kundens deling gemt 60/40 (kunden selv først)")
    # Skift til anden betaler → delingen fjernes
    valg.locator("text=En anden betaler").click()
    pg.get_by_label("Betalerens navn").fill("Moderselskab A/S")
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(1500)
    tjek(sql(f"select count(*) from betalingsfordeling where kunde_id='{K2}'") == "0" and sql(f"select b.navn from kunder k join betalere b on b.id=k.anden_betaler_id where k.id='{K2}'") == "Moderselskab A/S", "Anden betaler erstatter delingen")

    # ── Aftalen: faktura til anden betaler, og deling for denne aftale med en ny kunde
    pg.goto(f"{U}/backbone/aftaler/{A}"); pg.wait_for_timeout(1800)
    box = pg.locator("section[aria-label='Hvem betaler']")
    tjek("Faktura til: Moderselskab A/S" in box.inner_text(), "Aftalen viser fakturamodtager (anden betaler)")
    box.locator("text=Del regningen for denne aftale").click()
    box.locator("input[type=search]").fill("Nyt Firma ApS"); pg.wait_for_timeout(800)
    box.locator("text=som ny kunde").click()
    box.get_by_label("By").fill("Dragør")
    box.locator("button:has-text('Opret kunde')").click(); pg.wait_for_timeout(1000)
    tjek(sql("select kundenummer is not null from kunder where navn='Nyt Firma ApS'") == "t", "Ny kunde oprettet med kundenummer")
    tjek(box.locator("input[type=range]").count() == 1 and "Nyt Firma ApS" in box.inner_text(), "Den nye kunde er sat ind i delingen")
    tjek("faktureres til Moderselskab A/S" in box.inner_text(), "Kundens andel går til den anden betaler")
    pg.screenshot(path="/tmp/shots/f2-aftale.png")
    box.locator("button:has-text('Gem deling')").click(); pg.wait_for_timeout(1000)
    tjek(sql(f"select string_agg(procent::int::text, '/' order by raekkefoelge) from betalingsfordeling where aftale_id='{A}'") == "50/50", "Aftalens deling gemt 50/50")
    tjek("Regningen for denne aftale deles" in box.inner_text() and "anden betaler" in box.inner_text(), "Aftalen viser delingen og den anden betaler")
    box.locator("text=Fjern deling").click(); pg.wait_for_timeout(1000)
    tjek(sql(f"select count(*) from betalingsfordeling where aftale_id='{A}'") == "0" and "Faktura til: Moderselskab" in box.inner_text(), "Fjern deling")

    # ── Størrelse står over købt placering
    st = pg.locator("label", has_text="Størrelse").first.bounding_box()
    kp = pg.locator("label", has_text="Købt placering (pris)").first.bounding_box()
    tjek(kp["y"] > st["y"] + st["height"] - 2, "Købt placering står under størrelsen")
    tjek(pg.locator("input[aria-label='Højde i mm']").bounding_box()["width"] >= 100, "Højdefeltet er bredt nok")
    pg.screenshot(path="/tmp/shots/f3-annoncen.png", full_page=True)

    # ── Kolofon: egen annonce, regnes som redaktionelt
    pg.goto(f"{U}/backbone/aftaler/{B}"); pg.wait_for_timeout(1800)
    tjek(pg.locator("text=Regnes som redaktionelt").count() == 0, "Redaktionelt vises kun ved egenannonce")
    pg.check("text=Egenannonce (faktureres ikke)")
    pg.check("text=Regnes som redaktionelt")
    tjek(pg.locator("section[aria-label='Hvem betaler']").count() == 0, "Egen annonce har ingen betalere")
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(2000)
    tjek(sql(f"select egenannonce and redaktionelt from aftaler where id='{B}'") == "t", "Kolofon gemt som redaktionelt")
    tjek(pg.locator(".maerke", has_text="Redaktionelt").count() >= 1, "Mærket Redaktionelt")
    pg.uncheck("text=Egenannonce (faktureres ikke)")
    tjek(pg.locator("text=Regnes som redaktionelt").count() == 0, "Fjernes egenannonce, fjernes redaktionelt også")
    pg.reload(); pg.wait_for_timeout(1500)

    # ── Uge-visningen: Egen/Redaktionelt og spalte-cm
    pg.goto(f"{U}/backbone/aftaler"); pg.wait_for_timeout(1800)
    pg.click("button[role=tab]:has-text('Uge')"); pg.wait_for_timeout(1500)
    info = pg.locator("p.muted.small", has_text="spalte-cm").inner_text()
    tjek("spalte-cm annoncer" in info and "12 spalte-cm redaktionelt" in info, f"Uge: spalte-cm hver for sig ({info})")
    tjek("1 annonce · 20 spalte-cm annoncer" in info, "Annoncer i spalte-cm (2 × 100 mm = 20), kolofonen tæller ikke med")
    tjek(pg.locator("tbody tr", has_text="Dragør Blomster").locator(".maerke", has_text="Redaktionelt").count() == 1, "Kolofonen står som Redaktionelt i stedet for pris")
    pg.screenshot(path="/tmp/shots/f4-uge.png")

    # ── Layouter ser ingen fordeling
    lp = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    lp.goto(f"{U}/backbone/aftaler/{A}"); lp.wait_for_timeout(1800)
    tjek(lp.locator("section[aria-label='Hvem betaler']").count() == 0, "Layouter ser ikke Hvem betaler på aftalen")
    lp.goto(f"{U}/backbone/kunder/{K2}?fane=fakturering"); lp.wait_for_timeout(1800)
    tjek(lp.locator("fieldset[aria-label='Hvem betaler'] input[type=radio]").count() == 2, "Layouter kan ikke dele regningen")

    # ── Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", 393, 852, True).new_page()
    for sti, navn in [(f"/backbone/kunder/{K2}?fane=fakturering", "fakturering"), (f"/backbone/aftaler/{A}", "aftale")]:
        m.goto(U + sti); m.wait_for_timeout(1800)
        tjek(m.evaluate("document.documentElement.scrollWidth") <= 393, f"Mobil: ingen vandret scroll ({navn})")
        m.screenshot(path=f"/tmp/shots/f5-mobil-{navn}.png", full_page=True)
    b.close()

print("\nFEJL:", fejl or "ingen")
