# Ende-til-ende-test: Byline runde 2 — serier (A/B), kategorier, træk tekster i Avisen, sider i den enkelte udgave.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"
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
def adv(r): return r.locator(".advarsel-ikon").get_attribute("data-advarsel") if r.locator(".advarsel-ikon").count() else ""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1680, h=1000).new_page()
    uge1 = sql("select id from udgaver where udgivelsesdato = '2027-01-06'"); uge2 = sql("select id from udgaver where udgivelsesdato = '2027-01-13'")
    pub = sql("select id from publikationer where kode = 'dragoer-nyt'")
    t.goto(f"{U}/byline?avis={uge1}"); t.wait_for_timeout(2000)
    tjek(t.locator("th", has_text="Kategori").count() == 1 and t.locator("th", has_text="Prio").count() == 0, "Kolonnen Prio er erstattet af Kategori")
    ny_tekst(t, "Havnen")
    ra = raekke(t, "Havnen")
    ra.locator("select[aria-label=Kategori]").select_option(label="Nyhed"); t.wait_for_timeout(400)
    ra.locator("select[aria-label=Side]").select_option("2"); t.wait_for_timeout(600)
    ra.locator("button:has-text('+ B')").click(); t.wait_for_timeout(1200)
    t.keyboard.type("Havnen, fakta"); t.keyboard.press("Enter"); t.wait_for_timeout(800)
    ra = raekke(t, "Havnen"); rb = raekke(t, "Havnen, fakta")
    tjek(ra.locator("td[data-label='Nr.']").inner_text().startswith("0101A") and rb.locator("td[data-label='Nr.']").inner_text().startswith("0101B"), "Serien hedder 0101A og 0101B")
    tjek(rb.evaluate("e => e.previousElementSibling && e.previousElementSibling.dataset.tekst") == ra.get_attribute("data-tekst") and "serie-barn" in rb.get_attribute("class"), "B-teksten står lige under A-teksten")
    tjek(sql("select kategori from tekster where titel = 'Havnen, fakta'") == "nyhed", "B-teksten arver kategorien")
    rb.locator("select[aria-label=Side]").select_option("5"); t.wait_for_timeout(1000)
    tjek("samme opslag" in adv(raekke(t, "Havnen, fakta")), "Advarsel: serien står ikke på samme opslag (side 2 og 5)")
    raekke(t, "Havnen, fakta").locator("select[aria-label=Side]").select_option("3"); t.wait_for_timeout(1000)
    tjek(adv(raekke(t, "Havnen, fakta")) == "", "Side 2 og 3 er samme opslag: ingen advarsel")
    # Kategori og slags side (Det sker = side 6 ved 12 sider)
    raekke(t, "Havnen").locator("select[aria-label=Side]").select_option("7"); t.wait_for_timeout(1000)
    tjek("Nyhed på en blød side" in adv(raekke(t, "Havnen")), "Advarsel: nyhed på en blød side (side 7)")
    ny_tekst(t, "Fodbold")
    rf = raekke(t, "Fodbold"); rf.locator("select[aria-label=Kategori]").select_option(label="Sport"); t.wait_for_timeout(300)
    rf.locator("input[aria-label='Rigtig cm']").fill("60"); rf.locator("input[aria-label='Rigtig cm']").press("Tab"); t.wait_for_timeout(300)
    rf.locator("select[aria-label=Side]").select_option("4"); t.wait_for_timeout(1000)
    tjek("Sport på en nyhedsside" in adv(raekke(t, "Fodbold")), "Advarsel: sport på en nyhedsside (side 4)")
    raekke(t, "Havnen").locator("select[aria-label=Side]").select_option("2"); t.wait_for_timeout(800)
    t.screenshot(path="/tmp/shots/r20-byline.png", full_page=True)
    # Flyt hele serien
    raekke(t, "Havnen").locator("select[aria-label=Avis]").select_option(uge2); t.wait_for_timeout(600)
    tjek(t.locator(".dialog", has_text="Flyt også resten af serien?").count() == 1, "Spørger om resten af serien skal med")
    t.click(".dialog button:has-text('Ja, flyt hele serien')"); t.wait_for_timeout(1500)
    tjek(sql("select count(*) from tekster where titel like 'Havnen%' and udgave_id = '" + uge2 + "'") == "2" and sql("select count(distinct nummer) from tekster where titel like 'Havnen%'") == "1", "Hele serien er flyttet til uge 2 med samme nummer")
    t.goto(f"{U}/byline?avis={uge2}"); t.wait_for_timeout(2000)
    raekke(t, "Havnen").locator("select[aria-label=Avis]").select_option(uge1); t.wait_for_timeout(500)
    t.click(".dialog button:has-text('Kun A-teksten')"); t.wait_for_timeout(1500)
    tjek(sql("select udgave_id from tekster where titel = 'Havnen, fakta'") == uge2, "Kun A-teksten flyttes")
    tjek("Serien er delt" in adv(raekke(t, "Havnen, fakta")), "Advarsel: serien er delt over to uger")
    # Tekstkort: serien og fjern fra serien
    raekke(t, "Havnen, fakta").locator("[data-testid=aabn-tekst]").click(); t.wait_for_timeout(500)
    tjek(t.locator("[data-testid=serie] li").count() == 2 and t.locator(".tekstkort [data-testid=flag-kommentarer] li", has_text="Serien er delt").count() == 1, "Kortet viser serien og advarslen")
    t.click(".tekstkort button:has-text('Fjern fra serien')"); t.wait_for_timeout(1500)
    tjek(sql("select coalesce(hoved_id::text,'') || coalesce(bogstav,'') from tekster where titel = 'Havnen, fakta'") == "" and sql("select coalesce(bogstav,'') from tekster where titel = 'Havnen'") == "", "Fjern fra serien: ingen bogstaver tilbage")
    t.keyboard.press("Escape")
    # Avisen: sider i udgaven
    t.goto(f"{U}/avisen?uge=2027-01-06"); t.wait_for_timeout(2500)
    t.click("button[aria-label='Opsætning af udgaven']"); t.wait_for_timeout(300)
    tjek(t.locator("[data-testid=udgave-sider]").count() == 1, "Avisen: valg af antal sider og navngivne sider")
    t.select_option("select[aria-label='Antal sider i udgaven']", "16"); t.wait_for_timeout(1500)
    tjek(sql(f"select antal_sider from udgaver where id = '{uge1}'") == "16" and t.locator(".sideboks[data-side='16']").count() == 1, "Antal sider ændret til 16")
    det = sql("select id from placeringer where navn like 'Det sker%'")
    t.select_option("select[aria-label='Det sker-siden i udgaven']", "9"); t.wait_for_timeout(1500)
    tjek(sql(f"select sidenummer from udgave_sider where udgave_id = '{uge1}' and placering_id = '{det}'") == "9" and "Det sker" in t.locator(".sideboks-ramme", has=t.locator("[data-side='9']")).inner_text(), "Det sker flyttet til side 9")
    tjek(t.locator(".advarsel", has_text="ligger begge på side 9").count() == 1, "Advarsel, når to navngivne sider ligger på samme side")
    t.screenshot(path="/tmp/shots/r20-avisen.png", full_page=True)
    # Træk tekster mellem sider og tilbage til ugens pulje
    fid = sql("select id from tekster where titel = 'Fodbold'")
    sql("update tekster set sidenummer = 4 where titel = 'Havnen'"); t.reload(); t.wait_for_timeout(2500)
    tjek(t.locator("[data-side='4'] .sidetekst[data-tekst]").count() == 2, "Hver tekst er sin egen klods på siden (to på side 4)")
    tjek("advarsel" in t.locator(f".sidetekst[data-tekst='{fid}']").get_attribute("class"), "Sport på side 4 (nyhedsside) er orange i Avisen")
    t.drag_and_drop(f".sidetekst[data-tekst='{fid}']", "[data-side='10']"); t.wait_for_timeout(1200)
    tjek(sql(f"select sidenummer from tekster where id = '{fid}'") == "10", "Træk en tekst fra side 4 til side 10")
    tjek("advarsel" not in t.locator(f".sidetekst[data-tekst='{fid}']").get_attribute("class"), "Sport på side 10 (efter Det sker) giver ingen advarsel")
    t.drag_and_drop(f".sidetekst[data-tekst='{fid}']", "[data-testid=tekstkurv]"); t.wait_for_timeout(1200)
    tjek(sql(f"select coalesce(sidenummer::text, 'ingen') || '/' || (udgave_id = '{uge1}') from tekster where id = '{fid}'") == "ingen/true", "Træk tilbage: teksten mister siden, men bliver på avisen")
    # Byline følger den flyttede Det sker-side
    t.goto(f"{U}/byline?avis={uge1}"); t.wait_for_timeout(2000)
    raekke(t, "Havnen").locator("select[aria-label=Side]").select_option("7"); t.wait_for_timeout(1000)
    tjek(adv(raekke(t, "Havnen")) == "", "Byline bruger udgavens Det sker-side (side 9): nyhed på side 7 er i orden")
    # Mikael (sælger) kan ikke ændre siderne
    m = ctx(b, MIKAEL, "mikael@dragoernyt.dk").new_page()
    m.goto(f"{U}/avisen?uge=2027-01-06"); m.wait_for_timeout(2500)
    tjek(m.locator("button[aria-label='Opsætning af udgaven']").count() == 0 and m.locator("[data-testid=udgave-sider]").count() == 0, "Sælger ser ikke valgene for sider")
    # Layouter kan
    l = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    l.goto(f"{U}/avisen?uge=2027-01-06"); l.wait_for_timeout(2500)
    l.click("button[aria-label='Opsætning af udgaven']"); l.wait_for_timeout(300)
    l.select_option("select[aria-label='Antal sider i udgaven']", ""); l.wait_for_timeout(1500)
    tjek(sql(f"select coalesce(antal_sider::text, 'standard') from udgaver where id = '{uge1}'") == "standard", "Layouter kan sætte antal sider tilbage til standard")
    b.close()
print("FEJL:", fejl or "ingen")
