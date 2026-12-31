# Ende-til-ende-test, trin A: stabling uden huller, forsidebillede og spalter for tekster, print, ældre aviser, tekster uden side.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
PUB = sql("select id from publikationer where navn='Dragør Nyt'")
FRI = sql("select id from placeringer where navn='Fri placering'")
UDG = sql("select id from udgaver where udgivelsesdato > current_date and not aflyst order by udgivelsesdato limit 1")
DATO = sql(f"select udgivelsesdato from udgaver where id='{UDG}'")
K1 = sql("select id from kunder where kundenummer=10001")
def aftale(titel, s, h, side):
    a = sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id)
      values ('{K1}', '{PUB}', '{titel}', 'engang', '{DATO}', '{DATO}', {s}, {h}, '{FRI}') returning id""").splitlines()[0]
    sql(f"insert into indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, sidenummer) values ('{a}', '{UDG}', 1, {s}, {h}, '{FRI}', {side})")
# Side 6: annoncer i forskellige højder, som før gav huller med luft
for i, (s, h) in enumerate([(2, 150), (2, 60), (2, 60), (2, 90), (4, 50)]): aftale(f"R33 {i}", s, h, 6)
def tekst(titel, side, cm, plads="null"):
    sql(f"insert into tekster (publikation_id, titel, udgave_id, sidenummer, broedtekst_cm, sideplads) values ('{PUB}', '{titel}', '{UDG}', {side if side else 'null'}, {cm}, {plads})")
sql(f"insert into udgaver (publikation_id, udgivelsesdato) values ('{PUB}', '2026-12-09'), ('{PUB}', '2026-12-16') on conflict do nothing")
tekst("R33 Forsidehistorie", 1, 40); tekst("R33 Leder", 2, 60, "'venstre'"); tekst("R33 Pletskud", 2, 20, "'hoejre'"); tekst("R33 Uden side", None, 37.4)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1500, h=1000).new_page()
    t.on("dialog", lambda d: d.accept())
    t.goto(f"{U}/avisen?uge={DATO}"); t.wait_for_timeout(3500)
    # Stabling: ingen annonce svæver (hver står på bunden eller oven på en anden)
    blokke = t.evaluate("""() => [...document.querySelectorAll(".sideboks[data-side='6'] .sideblok")].map(b => ({l: parseFloat(b.style.left), w: parseFloat(b.style.width), b: parseFloat(b.style.bottom), h: parseFloat(b.style.height)}))""")
    def staar(x):
        if x["b"] < 0.01: return True
        return any(abs(y["b"] + y["h"] - x["b"]) < 0.01 and y["l"] < x["l"] + x["w"] - 0.01 and x["l"] < y["l"] + y["w"] - 0.01 for y in blokke)
    tjek(len(blokke) == 5 and all(staar(x) for x in blokke), "Håndværker-side: alle annoncer står på bunden eller oven på en anden (ingen huller)")
    # Forsiden: billedfelt til venstre med samme størrelse som forsidehistorien til højre
    bil = t.locator(".sideboks[data-side='1'] [data-testid=forsidebillede]")
    hist = t.locator(".sideboks[data-side='1'] .sidetekst", has_text="R33 Forsidehistorie")
    tjek(bil.count() == 1, "Forsiden har et billedfelt")
    if bil.count():
        bs, hs = bil.get_attribute("style"), hist.get_attribute("style")
        tjek("left: 0" in bs and "left: 50%" in hs, f"Billedet står til venstre og historien til højre, lige brede ({bs} / {hs})")
    # Side 2: leder til venstre (bredere) og pletskud til højre
    led = t.locator(".sideboks[data-side='2'] .sidetekst", has_text="R33 Leder").get_attribute("style")
    ple = t.locator(".sideboks[data-side='2'] .sidetekst", has_text="R33 Pletskud").get_attribute("style")
    tjek("left: 0" in led and "width: 75%" in led and "left: 75%" in ple, f"Lederen til venstre (75 %), pletskuddet til højre ({led} / {ple})")
    # Tekster uden side: størrelsen står med fed, uden komma
    tjek(t.locator(".sidetekst-chip", has_text="R33 Uden side").locator(".chip-str").inner_text() == "37 cm", "Tekster uden side viser størrelsen med fed i hele cm")
    t.screenshot(path="/tmp/shots/r33-avisen.png")
    # Ældre aviser
    foer = t.locator(".aviskort").count()
    t.click("[data-testid=aeldre-aviser]"); t.wait_for_timeout(2500)
    tjek(t.locator(".aviskort.gammel").count() > 0, "« henter ældre aviser")
    tjek(t.locator("text=Tilbage til de kommende aviser").count() == 1, "Knap tilbage til de kommende aviser")
    # Print
    t.goto(f"{U}/avisen/print?uge={DATO}"); t.wait_for_timeout(3500)
    txt = t.inner_text("[data-testid=print-avis]")
    tjek("Annoncer (" in txt and "Fyldannoncer (" in txt and "Tekster (" in txt and "R33 Leder" in txt, "Printsiden har siderne og listerne over annoncer, fyld og tekster")
    tjek(t.locator(".print-avis .sideboks").count() >= 12, "Printsiden viser alle sider grafisk")
    t.emulate_media(media="print"); t.screenshot(path="/tmp/shots/r33-print.png", full_page=True)
    b.close()
print("FEJL:", fejl) if fejl else print("ALLE OK")
