# Ende-til-ende-test af trin 3 (priser, sider, kvantumrabat). Kør efter test/e2e/nulstil.sh.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page()
    pg.on("dialog", lambda d: d.accept())
    pg.goto(U + "/indstillinger"); pg.wait_for_timeout(800)
    tjek(pg.locator(".tiles .tile").count() == 10, "Indstillinger er en menu med 10 punkter (nu med online-priser)")
    pg.click("text=Publikationer og udgaver"); pg.wait_for_timeout(1000)
    tjek(pg.locator("input[aria-label='Spalter']").input_value() == "8" and pg.locator("input[aria-label='Sidehøjde i mm']").input_value() == "516", "Sideformat 8 × 516 mm")
    pg.click("text=← Indstillinger"); pg.wait_for_timeout(400)
    tjek(pg.url.endswith("/indstillinger"), "Tilbage til menuen")

    # Priser
    pg.goto(U + "/indstillinger/priser"); pg.wait_for_timeout(1000)
    tjek("Ingen pris" in pg.content(), "Uden priser vises 'Ingen pris'")
    for navn, v in [("Fri placering", "4,50"), ("Højreside", "5,50"), ("Forside", "9")]:
        pg.fill(f"input[aria-label='Ny mm-pris for {navn}']", v)
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1300)
    tjek(sql("select string_agg(pl.navn || '=' || p.mm_pris, ',' order by pl.navn) from priser p join placeringer pl on pl.id=p.placering_id") == "Forside=9.00,Fri placering=4.50,Højreside=5.50", "Tre priser gemt (komma virker)")
    raekke = lambda navn: pg.locator("tr", has=pg.locator("strong", has_text=navn)).first
    tjek("18.576,00" in raekke("Fri placering").inner_text(), "Helsidepris vises (4,50 × 4.128)")
    tjek("som Fri placering" in raekke("Kommunesiden").inner_text(), "Kommunesiden følger Fri placering")
    # Prøv en pris – kontroleksempel
    pg.locator("section:has-text('Prøv en pris') select[aria-label='Placering']").select_option(label="Fri placering")
    pg.fill("input[aria-label='Spalter']", "2"); pg.fill("input[aria-label='Højde i mm']", "200"); pg.click("text=Beregn"); pg.wait_for_timeout(800)
    tjek("1.800,00 kr." in pg.inner_text(".beregning"), "Prøv en pris: 2 × 200 mm = 1.800,00 kr.")
    # Særpris på Kirkesiden og fjern igen
    raekke("Kirkesiden").locator("text=Giv særpris").click()
    pg.fill("input[aria-label='Ny mm-pris for Kirkesiden']", "3")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1200)
    tjek(sql("select p.mm_pris from priser p join placeringer pl on pl.id=p.placering_id where pl.navn='Kirkesiden'") == "3.00", "Særpris på Kirkesiden gemt")
    raekke("Kirkesiden").locator("text=Fjern særpris").click(); pg.click("text=Gem ændringer"); pg.wait_for_timeout(1200)
    tjek(sql("select count(*) from priser p join placeringer pl on pl.id=p.placering_id where pl.navn='Kirkesiden'") == "0", "Særpris fjernet igen")
    # Ny pris fra en dato
    pg.fill("input[aria-label='Ny mm-pris for Fri placering']", "5")
    pg.fill("input[aria-label='Ny pris for Fri placering gælder fra']", "2027-02-01")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1200)
    tjek(sql("select count(*) from priser p join placeringer pl on pl.id=p.placering_id where pl.navn='Fri placering'") == "2", "Ny pris fra 1/2 tilføjet, gammel beholdt")
    tjek("5,00 kr. fra" in raekke("Fri placering").inner_text() and "4,50" in raekke("Fri placering").inner_text(), "Både nu-pris og kommende pris vises")
    pg.screenshot(path="/tmp/shots/p1-priser.png", full_page=True)

    # Sider
    pg.goto(U + "/indstillinger/sider"); pg.wait_for_timeout(1000)
    r = lambda navn: pg.locator("tr", has=pg.locator(f"input[aria-label='Sidens navn'][value='{navn}']")).first
    tjek("Side 10" in r("Kommunesiden").inner_text() and "venstreside" in r("Kommunesiden").inner_text(), "Kommunesiden = side 10 (venstre) ved 12 sider")
    tjek("Side 7" in r("Kirkesiden").inner_text() and "højreside" in r("Kirkesiden").inner_text(), "Kirkesiden = side 7 (højre)")
    pg.locator("input[aria-label='Antal sider']").fill("20"); pg.wait_for_timeout(200)
    tjek("Side 18" in r("Kommunesiden").inner_text() and "Side 10" in r("Det sker-siden").inner_text(), "Ved 20 sider: Kommunesiden 18, Det sker 10")
    pg.click("text=+ Tilføj sidenavn"); pg.locator("tr.ny input[aria-label='Sidens navn']").fill("Sportssiden")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1200)
    tjek(sql("select position_type || position from placeringer where navn='Sportssiden'") == "fra_bagside4", "Nyt sidenavn gemt")
    pg.screenshot(path="/tmp/shots/p2-sider.png", full_page=True)

    # Rabatter: kvantum og kombination
    pg.goto(U + "/indstillinger/rabatter"); pg.wait_for_timeout(1000)
    kvr = pg.locator("tr", has=pg.locator("input[aria-label='Navn på kvantumtrin'][value='Hel side']")).first
    kvr.locator("input[aria-label='Kvantumrabat i procent']").fill("30")
    pg.locator("label.radio-valg", has_text="Efter hinanden").locator("input").check()
    tjek("2 ændringer ikke gemt" in pg.inner_text(".gembar"), "To ændringer på Rabatter-siden")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1200)
    tjek(sql("select rabat from kvantumtrin where navn='Hel side'") == "30.0" and sql("select rabat_kombination from prisindstillinger") == "efter_hinanden", "Kvantum 30 % og 'efter hinanden' gemt")
    pg.screenshot(path="/tmp/shots/p3-rabatter.png", full_page=True)

    # Prøv pris: helside højreside, 20 % kunderabat, efter hinanden: 100-(70*80/100)=44 % → 22.704 × 0,56 = 12.714,24
    pg.goto(U + "/indstillinger/priser"); pg.wait_for_timeout(1000)
    pg.locator("section:has-text('Prøv en pris') select[aria-label='Placering']").select_option(label="Højreside")
    pg.fill("input[aria-label='Spalter']", "8"); pg.fill("input[aria-label='Højde i mm']", "516"); pg.fill("input[aria-label='Kunderabat']", "20")
    pg.click("text=Beregn"); pg.wait_for_timeout(800)
    t = pg.inner_text(".beregning")
    tjek("Hel side" in t and "44 %" in t and "12.714,24 kr." in t, "Helside: kvantum 30 % + kunde 20 % efter hinanden = 44 % → 12.714,24 kr.")
    pg.screenshot(path="/tmp/shots/p4-proev.png")

    # Layouter må ikke komme ind i Indstillinger
    lp = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    lp.goto(U + "/indstillinger/priser"); lp.wait_for_timeout(1000)
    tjek(not lp.url.endswith("/priser"), "Layouter sendes væk fra Priser")
    # Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", 393, 852, True).new_page()
    m.goto(U + "/indstillinger/priser"); m.wait_for_timeout(1200)
    tjek(m.evaluate("innerWidth") == 393, "Priser: ingen vandret scroll på mobil")
    m.screenshot(path="/tmp/shots/p5-mobil-priser.png")
    m.goto(U + "/indstillinger/sider"); m.wait_for_timeout(1000)
    tjek(m.evaluate("innerWidth") == 393, "Sider: ingen vandret scroll på mobil")
    b.close()
print("\nFEJL:", fejl if fejl else "ingen")
