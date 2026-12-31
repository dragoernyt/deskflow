# Ende-til-ende-test: Byline (tekster), første version.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
def raekke(page, titel): return page.locator("tr[data-tekst]", has=page.locator(f"input[value='{titel}']"))
def ny_tekst(t, navn, avis_id=None):
    # Nye tekster lægges i tekstbanken. Testen flytter dem til den avis, der blev vist, og går tilbage
    import re as _re
    url = t.url
    m = _re.search(r"avis=([0-9a-f-]{36})", url)
    bank = "avis=bank" in url
    if avis_id is None and not bank:
        avis_id = m.group(1) if m else sql("select naeste_udgave((select id from publikationer where kode = 'dragoer-nyt'))")
    t.click("button:has-text('+ Ny tekst')"); t.wait_for_timeout(1500)
    t.keyboard.type(navn); t.keyboard.press("Enter"); t.wait_for_timeout(700)
    if avis_id:
        raekke(t, navn).locator("select[aria-label=Avis]").select_option(avis_id); t.wait_for_timeout(900)
        t.goto(url); t.wait_for_timeout(2000)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); t.on("dialog", lambda d: d.accept())
    t.goto(f"{U}/"); t.wait_for_timeout(2000)
    tjek(t.locator(".hovedmenu a", has_text="Byline").count() == 1, "Byline står i topmenuen")
    t.click(".hovedmenu a:has-text('Byline')"); t.wait_for_timeout(2000)
    tjek("Næste avis (0127)" in t.locator("select[aria-label=Avis]").first.locator("option:checked").inner_text(), "Standard er næste avis (uge 1)")
    uge1 = sql("select id from udgaver where udgivelsesdato = '2027-01-06'"); uge2 = sql("select id from udgaver where udgivelsesdato = '2027-01-13'")
    # Tekst A
    ny_tekst(t, "Havnefest", sql("select id from udgaver where udgivelsesdato = '2027-01-06'"))
    r = raekke(t, "Havnefest")
    tjek(r.count() == 1 and "0101" in r.locator("td[data-label='Nr.']").inner_text(), "Ny tekst får næste avis og nr. 0101")
    r.locator("select[aria-label=Journalist]").select_option(label="TM"); t.wait_for_timeout(400)
    r.locator("input[aria-label='Brødtekst cm']").fill("120"); r.locator("input[aria-label='Brødtekst cm']").press("Tab")
    r.locator("input[aria-label='Andet cm']").fill("30"); r.locator("input[aria-label='Andet cm']").press("Tab"); t.wait_for_timeout(600)
    r.locator("select[aria-label=Side]").select_option("3"); t.wait_for_timeout(1200)
    tjek("150" in r.locator("td[data-label=Estimeret]").inner_text(), "Estimeret = brødtekst + andet")
    tjek(sql("select broedtekst_cm||'/'||andet_cm||'/'||sidenummer||'/'||(journalist_id='" + THOMAS + "') from tekster where titel='Havnefest'") == "120.0/30.0/3/true", "Felterne gemmes")
    tjek("I alt 150" in t.locator("[data-testid=byline-tal]").inner_text().replace("\u00a0", " "), "Tallet I alt")
    s3 = t.locator("[data-testid=byline-sider] tr[data-side='3'] td").all_inner_texts()
    tjek(s3[1:4] == ["413", "150", "263"], f"Side 3: plads 413, tekst 150, rest 263 i hele cm ({s3})")
    s1 = t.locator("[data-testid=byline-sider] tr[data-side='1'] td").all_inner_texts()
    tjek(s1[1] == "374", f"Side 1: avishovedet er trukket fra (374) ({s1})")
    # Tekst B (vent) og C (ingen side)
    for navn in ("Leder", "Ugens pletskud"):
        ny_tekst(t, navn)
    rb = raekke(t, "Leder")
    rb.locator("input[aria-label='Rigtig cm']").fill("40"); rb.locator("input[aria-label='Rigtig cm']").press("Tab"); t.wait_for_timeout(500)
    rb.locator("input[aria-label=Vent]").check(); t.wait_for_timeout(800)
    txt = t.locator("[data-testid=byline-tal]").inner_text().replace("\u00a0", " ")
    tjek("I alt 190" in txt and "Uden vente 150" in txt, f"Ventetekster tæller ikke i 'Uden vente' ({txt})")
    rc = raekke(t, "Ugens pletskud"); rc.locator("input[aria-label='Rigtig cm']").fill("25"); rc.locator("input[aria-label='Rigtig cm']").press("Tab"); t.wait_for_timeout(500)
    t.screenshot(path="/tmp/shots/r19-byline.png", full_page=True)
    # Tekstkort med beregnere
    r.locator("[data-testid=aabn-tekst]").click(); t.wait_for_timeout(400)
    tjek(t.locator("[data-testid=billede-cm]").count() == 0 and t.locator("[data-testid=ingen-billeder]").count() == 1, "Billedberegneren starter med 0 billeder")
    t.locator(".tekstkort button:has-text('+ Billede')").click(); t.wait_for_timeout(200)
    tjek(t.locator("[data-testid=billede-cm]").first.inner_text() == "53 cm", "Billedberegner: Standard 4:3 i 4 spalter = 53 cm")
    k = t.locator(".tekstkort")
    k.locator("select[aria-label='Rubrikkens spalter']").select_option("8")
    k.locator("input[aria-label='Anslag i rubrikken']").fill("47")
    k.locator("label:has-text('Størrelse') select").select_option("50"); t.wait_for_timeout(200)
    tjek("2 linje(r) · 26 mm · 20,8 cm" in k.locator("[data-testid=rubrik-resultat]").inner_text(), "Rubrikberegner: 47 anslag, 8 sp., Kæmpe = 2 linjer, 26 mm")
    k.locator("button:has-text('Sæt i Andet')").click(); t.wait_for_timeout(800)
    tjek(sql("select andet_cm from tekster where titel='Havnefest'") == "73.8", "Sæt i Andet gemmer billede + rubrik (73,8)")
    t.screenshot(path="/tmp/shots/r19-kort.png")
    k.locator("button:has-text('Luk')").first.click(); t.wait_for_timeout(300)
    # Klar til tryk og flyt til uge 2
    r.locator("select[aria-label=Status]").select_option(label="Klar til tryk"); t.wait_for_timeout(800)
    tjek(sql("select saet_op_som from tekster where titel='Havnefest'") == "0101", "Klar til tryk husker 'sat op som 0101'")
    r.locator("select[aria-label=Avis]").select_option(uge2); t.wait_for_timeout(1200)
    tjek(raekke(t, "Havnefest").count() == 0 and t.locator(".ok-boks", has_text="flyttet til avis 0227").count() == 1, "Flyt til uge 2 fjerner teksten fra uge 1 med en besked")
    t.goto(f"{U}/byline?avis={uge2}"); t.wait_for_timeout(2000)
    tjek(raekke(t, "Havnefest").locator(".maerke", has_text="Sat op som 0101").count() == 1, "I uge 2 står 'Sat op som 0101'")
    # Afslut uge 1
    t.goto(f"{U}/byline?avis={uge1}"); t.wait_for_timeout(2000)
    t.click(".byline-filtre button:has-text('Afslut uge')"); t.wait_for_timeout(300)
    t.click(".dialog button:has-text('Afslut uge')"); t.wait_for_timeout(1500)
    tjek(sql("select udgave_id is null from tekster where titel='Leder'") == "t" and raekke(t, "Leder").count() == 0, "Afslut uge sender ventetekster tilbage til tekstbanken")
    t.goto(f"{U}/byline?avis=bank"); t.wait_for_timeout(1500)
    tjek(raekke(t, "Leder").count() == 1, "Ventetekst står i tekstbanken")
    ny_tekst(t, "Idé til senere")
    tjek(sql("select udgave_id is null from tekster where titel='Idé til senere'") == "t", "Ny tekst i tekstbanken får ingen avis")
    # Forsiden: flag og Mine tekster
    sql(f"update tekster set journalist_id='{THOMAS}' where titel='Ugens pletskud'")
    t.goto(f"{U}/"); t.wait_for_timeout(2500)
    tjek(t.locator("[data-testid=ikke-klar-flag]", has_text="Ugens pletskud").count() == 1, "Flag: tekst, der ikke blev klar til tryk")
    tjek(t.locator("[data-boks=mine_tekster]", has_text="Ugens pletskud").count() == 1, "Mine tekster på forsiden")
    # Avisen: tekst på siderne, træk en tekst uden side ud
    t.goto(f"{U}/avisen?uge=2027-01-06"); t.wait_for_timeout(2500)
    tjek(t.locator(".tekstkurv", has_text="Ugens pletskud").count() == 1, "Avisen: tekster uden side vises over siderne")
    t.drag_and_drop(".sidetekst-chip:has-text('Ugens pletskud')", "[data-side='5']"); t.wait_for_timeout(1200)
    tjek(sql("select sidenummer from tekster where titel='Ugens pletskud'") == "5" and "tekst 25" in (t.locator("[data-testid=tekst-side-5]").get_attribute("aria-label") or ""), "Træk en tekst ud på side 5")
    tjek(t.locator("[data-side='5'] .sidetekst").count() == 1 and t.locator("[data-side='1'] .sidehoved").count() == 1, "Tekst vises grøn på siden, avishovedet på side 1")
    t.screenshot(path="/tmp/shots/r19-avisen.png", full_page=True)
    # Indstillinger → Byline
    t.goto(f"{U}/indstillinger/byline"); t.wait_for_timeout(1200)
    t.fill("label:has-text('Avishovedet') input", "40"); t.click("button:has-text('Gem')"); t.wait_for_timeout(800)
    tjek(sql("select vaerdi->>'avishoved_cm' from indstillinger where noegle='byline'") == "40", "Indstillinger → Byline gemmer avishovedet")
    # Moderator ser ikke Byline
    sql("insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f8', 'mod2@test.dk'); insert into bruger_roller values ('00000000-0000-0000-0000-0000000000f8', 'moderator')")
    m = ctx(b, "00000000-0000-0000-0000-0000000000f8", "mod2@test.dk").new_page()
    m.goto(f"{U}/"); m.wait_for_timeout(1500)
    tjek(m.locator(".hovedmenu a", has_text="Byline").count() == 0, "Moderator ser ikke Byline")
    # Layouter kan se og rette
    l = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    l.goto(f"{U}/byline?avis=bank"); l.wait_for_timeout(2000)
    rl = raekke(l, "Leder"); rl.locator("input[aria-label=Kommentar]").fill("Lise kigger"); rl.locator("input[aria-label=Kommentar]").press("Enter"); l.wait_for_timeout(800)
    tjek(sql("select kommentar from tekster where titel='Leder'") == "Lise kigger", "Layouter kan rette en tekst")
    # Mobil
    mob = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    mob.goto(f"{U}/byline?avis={uge1}"); mob.wait_for_timeout(2000)
    tjek(mob.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Mobil: Byline uden vandret rulning")
    mob.screenshot(path="/tmp/shots/r19-mobil.png", full_page=True)
    b.close()
print("FEJL:", fejl or "ingen")
