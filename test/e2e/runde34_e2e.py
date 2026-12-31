# Ende-til-ende-test, trin B: Byline-dropdown med Idéer og Overblik, fire spalter med træk, åbn-knap, tilbage til idébanken, nye tekster i tekstbanken.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
PUB = sql("select id from publikationer where kode = 'dragoer-nyt'")
U1 = sql("select id from udgaver where udgivelsesdato = '2027-01-06'"); U2 = sql("select id from udgaver where udgivelsesdato = '2027-01-13'")
sql(f"insert into tekst_ideer (publikation_id, titel, kategori) values ('{PUB}', 'R34 Idé om havnen', 'nyhed')")
sql(f"insert into tekster (publikation_id, titel, udgave_id, broedtekst_cm, status) values ('{PUB}', 'R34 I banken', null, 30.4, 'journalist'), ('{PUB}', 'R34 I avisen', '{U1}', 50, 'redaktoer')")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1500, h=1000).new_page()
    t.on("dialog", lambda d: d.accept())
    t.goto(f"{U}/byline"); t.wait_for_timeout(2500)
    opts = t.locator("[data-testid=byline-vis] option").all_inner_texts()
    tjek(any("Idéer" in o for o in opts) and any("Overblik" in o for o in opts), "Dropdownen har Idéer og Overblik")
    tjek(t.locator("[data-testid=aabn-tekst]").count() >= 1, "Grafisk åbn-knap til venstre for teksten")
    t.select_option("[data-testid=byline-vis]", "overblik"); t.wait_for_timeout(2500)
    tjek(t.locator(".ob-spalte").count() == 4, "Overblik har fire spalter")
    hoved = t.locator(".ob-spalte .ob-hoved").all_inner_texts()
    tjek("Idéer" in hoved[0] and "Tekstbanken" in hoved[1] and "Uge 1" in hoved[2] and "Uge 2" in hoved[3], f"Idéer · Tekstbanken · uge 1 · uge 2 ({hoved})")
    tjek("30 cm" in t.locator("[data-testid=ob-tekst]", has_text="R34 I banken").inner_text(), "Størrelsen i hele cm")
    # Idé → uge 2 (OK) bliver en tekst
    t.drag_and_drop("[data-testid=ob-ide] >> text=R34 Idé om havnen", f".ob-spalte[data-maal='{U2}']"); t.wait_for_timeout(2500)
    tjek(sql(f"select count(*) from tekster where titel = 'R34 Idé om havnen' and udgave_id = '{U2}'") == "1", "Idé trukket til uge 2 bliver en tekst i uge 2")
    # Tekst → tekstbanken
    t.drag_and_drop("[data-testid=ob-tekst] >> text=R34 I avisen", "[data-testid=ob-bank]"); t.wait_for_timeout(2000)
    tjek(sql("select udgave_id is null from tekster where titel = 'R34 I avisen'") == "t", "Tekst trukket til tekstbanken mister avisen")
    # Tekst → Idéer (tilbage til idébanken)
    t.drag_and_drop("[data-testid=ob-tekst] >> text=R34 I banken", "[data-testid=ob-ideer]"); t.wait_for_timeout(2500)
    tjek(sql("select count(*) from tekster where titel = 'R34 I banken'") == "0" and sql("select status from tekst_ideer where titel = 'R34 I banken'") == "ledig", "Tekst trukket til Idéer bliver en idé igen")
    # Pil frem
    t.click("[data-testid=ob-frem]"); t.wait_for_timeout(1500)
    hoved = t.locator(".ob-spalte .ob-hoved").all_inner_texts()
    tjek("Uge 2" in hoved[2] and "Uge 3" in hoved[3], f"› viser de næste aviser ({hoved[2:]})")
    t.screenshot(path="/tmp/shots/r34-overblik.png")
    # Vælg og Læg her (uden træk)
    t.locator("[data-testid=ob-tekst]", has_text="R34 I avisen").click(); t.wait_for_timeout(300)
    t.locator(f".ob-spalte[data-maal='{U2}'] .ob-laeg").click(); t.wait_for_timeout(2000)
    tjek(sql(f"select udgave_id = '{U2}' from tekster where titel = 'R34 I avisen'") == "t", "Tryk på kort og Læg her flytter teksten")
    # Ny tekst → tekstbanken
    t.click("button:has-text('+ Ny tekst')"); t.wait_for_timeout(2000)
    tjek("avis=bank" in t.url and sql("select udgave_id is null from tekster order by oprettet desc limit 1") == "t", "+ Ny tekst lægger teksten i tekstbanken")
    # Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    m.goto(f"{U}/byline?vis=overblik"); m.wait_for_timeout(2500)
    tjek(m.evaluate("document.documentElement.scrollWidth") <= 392, "Mobil: overblikket uden vandret rulning")
    b.close()
print("FEJL:", fejl) if fejl else print("ALLE OK")
