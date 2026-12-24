# Ende-til-ende-test: lys/mørk og sideoversigten.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"

sql("insert into priser (placering_id, mm_pris) select id, 4.50 from placeringer where navn = 'Fri placering'")
PUB = sql("select id from publikationer where navn='Dragør Nyt'")
FRI = sql("select id from placeringer where navn='Fri placering'")
BAG = sql("select id from placeringer where navn='Bagside'")
UDG = sql("select id from udgaver where udgivelsesdato > current_date and not aflyst order by udgivelsesdato limit 1")
DATO = sql(f"select udgivelsesdato from udgaver where id='{UDG}'")
ANTAL = int(sql(f"select antal_sider(('{UDG}')::uuid)"))
K1 = sql("select id from kunder where kundenummer=10001"); K2 = sql("select id from kunder where kundenummer=10002")
def aftale(kunde, titel, s, h, pl):
    a = sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
      values ('{kunde}', '{PUB}', '{titel}', 'engang', '{DATO}', '{DATO}', {s}, {h}, '{pl}') returning id""").splitlines()[0]
    sql(f"insert into indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id) values ('{a}', '{UDG}', 1, {s}, {h}, '{pl}')")
    return a
A1 = aftale(K1, "Blomster", 4, 100, FRI)
A2 = aftale(K2, "Brød", 8, 516, BAG)
def side(a): return sql(f"select coalesce(sidenummer::text,'') from indrykninger where aftale_id='{a}'")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    c = ctx(b, THOMAS, "thomas@dragoernyt.dk"); pg = c.new_page(); pg.on("dialog", lambda d: d.accept())
    # ── Lys/mørk
    pg.emulate_media(color_scheme="light"); pg.goto(f"{U}/"); pg.wait_for_timeout(1200)
    tjek(pg.evaluate("document.documentElement.dataset.tema") == "lys", "Følger computeren: lyst")
    pg.emulate_media(color_scheme="dark"); pg.wait_for_timeout(300)
    tjek(pg.evaluate("document.documentElement.dataset.tema") == "moerk", "Følger computeren: mørkt")
    pg.click(".tema-knap"); pg.wait_for_timeout(300)
    tjek(pg.evaluate("document.documentElement.dataset.tema") == "lys", "☀-knappen skifter til lyst")
    tjek(pg.evaluate("getComputedStyle(document.documentElement).backgroundColor") == "rgb(242, 242, 243)", "Lys baggrund")
    pg.reload(); pg.wait_for_timeout(1000)
    tjek(pg.evaluate("document.documentElement.dataset.tema") == "lys", "Valget huskes")
    pg.screenshot(path="/tmp/shots/r6-lys-forside.png")
    pg.goto(f"{U}/profil"); pg.wait_for_timeout(1000)
    tjek(pg.locator("button[role=radio][aria-checked=true]").inner_text() == "Lyst", "Min profil viser valget")
    pg.click("button[role=radio]:has-text('Følg computeren')"); pg.wait_for_timeout(300)
    tjek(pg.evaluate("document.documentElement.dataset.tema") == "moerk" and pg.evaluate("localStorage.getItem('deskflow-tema')") is None, "Følg computeren igen")
    pg.click("button[role=radio]:has-text('Lyst')")

    # ── Sideoversigt
    pg.goto(f"{U}/backbone/aftaler?uge={DATO}"); pg.wait_for_timeout(1800)
    pg.click("button[role=radio]:has-text('Sider')"); pg.wait_for_timeout(1500)
    tjek(pg.locator(".sideboks").count() == ANTAL, f"{ANTAL} sider vises")
    bag = pg.locator(f".sideboks[data-side='{ANTAL}']")
    tjek(bag.locator(".sideannonce").count() == 1 and "overfyldt" not in (bag.get_attribute("class") or ""), "Bagside-annonce står på bagsiden, 100 % er ikke overfyldt")
    tjek(pg.locator(".sidekurv .sideannonce").count() == 1, "Fri placering ligger i kurven")
    pg.screenshot(path="/tmp/shots/r6-sider-lys.png", full_page=True)
    # Træk fra kurven til side 5
    pg.drag_and_drop(".sidekurv .sideannonce", ".sideboks[data-side='5']"); pg.wait_for_timeout(1000)
    tjek(side(A1) == "5", "Træk til side 5 gemmes")
    tjek(pg.locator(".sideboks[data-side='5'] .sideannonce").count() == 1, "Annoncen står på side 5")
    # Tryk-flyt (telefon): tryk annonce, tryk side 7
    pg.locator(".sideboks[data-side='5'] .sideannonce").click(); pg.wait_for_timeout(200)
    tjek(pg.locator(".valgt-bjaelke").count() == 1, "Valgt-bjælke vises")
    pg.locator(".sideboks[data-side='7']").click(position={"x": 10, "y": 10}); pg.wait_for_timeout(1000)
    tjek(side(A1) == "7", "Tryk-flyt til side 7 gemmes")
    # Overfyldt side: flyt helsiden også til side 7 → rødt glow
    pg.drag_and_drop(f".sideboks[data-side='{ANTAL}'] .sideannonce", ".sideboks[data-side='7']"); pg.wait_for_timeout(1000)
    tjek(side(A2) == "7", "Layouter/admin kan flytte bagside-annoncen")
    tjek("overfyldt" in pg.locator(".sideboks[data-side='7']").get_attribute("class"), "Over 100 %: rødt glow")
    tjek(pg.locator(".fejl-boks", has_text="mere end 100 %").count() == 1, "Besked om side over 100 %")
    # Tilbage i kurven = intet sidenummer; bagsiden følger købt placering
    pg.drag_and_drop(".sideboks[data-side='7'] .sideannonce >> nth=0", ".sidekurv"); pg.wait_for_timeout(1000)
    pg.drag_and_drop(".sideboks[data-side='7'] .sideannonce >> nth=0", ".sidekurv"); pg.wait_for_timeout(1000)
    tjek(side(A1) == "" and side(A2) == "", "Træk til kurven fjerner sidenummeret")
    tjek(pg.locator(f".sideboks[data-side='{ANTAL}'] .sideannonce").count() == 1, "Bagside-annoncen falder tilbage på bagsiden")
    # Over 50 % advarsel: fyld avisen
    for i in range(ANTAL // 2):
        aftale(K2, f"Fyld{i}", 8, 516, FRI)
    pg.reload(); pg.wait_for_timeout(1800)
    tjek(pg.locator(".advarsel", has_text="over 50 %").count() == 1, "Advarsel når annoncer fylder over 50 %")
    pg.click(".tema-knap"); pg.wait_for_timeout(300)
    pg.screenshot(path="/tmp/shots/r6-sider-moerk.png", full_page=True)

    # ── Sælger må kun flytte til tilladte sider
    m = ctx(b, MIKAEL, "mikael@dragoernyt.dk").new_page()
    m.goto(f"{U}/backbone/aftaler?uge={DATO}"); m.wait_for_timeout(1800)
    m.click("button[role=radio]:has-text('Sider')"); m.wait_for_timeout(1500)
    m.locator(f".sideboks[data-side='{ANTAL}'] .sideannonce").first.click(); m.wait_for_timeout(200)
    tjek(m.locator(".sideboks.spaerret").count() == ANTAL - 1, "Sælger: bagside-annonce kan kun stå på bagsiden")
    # Mobil
    mob = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    mob.goto(f"{U}/backbone/aftaler?uge={DATO}"); mob.wait_for_timeout(1800)
    tjek(mob.locator(".sideboks").count() == ANTAL, "Sider huskes og vises på mobil")
    tjek(mob.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Ingen vandret rulning på mobil")
    mob.screenshot(path="/tmp/shots/r6-mobil.png", full_page=True)
    b.close()
