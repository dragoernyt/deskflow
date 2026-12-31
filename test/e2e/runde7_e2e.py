# Ende-til-ende-test: sidereglerne (V-form, moduler på side 1, hullet og Fyld side 2, luft).
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"
sql("insert into priser (placering_id, mm_pris) select id, 4.50 from placeringer where navn = 'Fri placering'")
PUB = sql("select id from publikationer where navn='Dragør Nyt'")
FRI = sql("select id from placeringer where navn='Fri placering'")
UDG = sql("select id from udgaver where udgivelsesdato > current_date and not aflyst order by udgivelsesdato limit 1")
DATO = sql(f"select udgivelsesdato from udgaver where id='{UDG}'")
K1 = sql("select id from kunder where kundenummer=10001")
def aftale(titel, s, h, side=None, egen=False, red=False):
    a = sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id, egenannonce, redaktionelt)
      values ('{K1}', '{PUB}', '{titel}', 'engang', '{DATO}', '{DATO}', {s}, {h}, '{FRI}', {egen}, {red}) returning id""").splitlines()[0]
    sql(f"insert into indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, sidenummer) values ('{a}', '{UDG}', 1, {s}, {h}, '{FRI}', {side if side else 'null'})")
    return a
def side(a): return sql(f"select coalesce(sidenummer::text,'') from indrykninger where aftale_id='{a}'")
def fyld(): return sql(f"select i.spalter||'x'||i.hoejde_mm::int||'|'||k.navn||'|'||a.egenannonce from aftaler a join indrykninger i on i.aftale_id=a.id join kunder k on k.id=a.kunde_id where a.fyld and i.udgave_id='{UDG}' order by i.spalter, i.hoejde_mm")
aftale("Høj", 2, 300, 4); aftale("Lav", 2, 100, 4)
aftale("Høj5", 2, 300, 5); aftale("Lav5", 2, 100, 5)
aftale("Kolofon", 8, 60, 2, True, True)
MODUL = aftale("Modul", 2, 110); SKAEV = aftale("Skæv", 4, 100)
H1 = aftale("Hul1", 2, 130); H2 = aftale("Hul2", 2, 50); H3 = aftale("Hul3", 2, 48); FOR_HOEJ = aftale("For høj", 2, 200)

def venstre(pg, nr, titel):
    return float(pg.locator(f".sideboks[data-side='{nr}'] .sideblok", has=pg.locator(f"[aria-label='Annonce Dragør Blomster ApS']")).nth(0).get_attribute("style").split("left:")[1].split("%")[0]) if False else \
      pg.evaluate(f"""() => [...document.querySelectorAll(".sideboks[data-side='{nr}'] .sideblok")].map(b => [b.style.left, b.style.height])""")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); pg.on("dialog", lambda d: d.accept())
    pg.goto(f"{U}/backbone/aftaler?uge={DATO}"); pg.wait_for_timeout(1800)
    pg.click("button[role=radio]:has-text('Sider')"); pg.wait_for_timeout(1800)
    # V-form: venstreside høj til venstre, højreside høj til højre
    v4 = venstre(pg, 4, ""); v5 = venstre(pg, 5, "")
    hoej4 = max(v4, key=lambda x: float(x[1].rstrip('%'))); hoej5 = max(v5, key=lambda x: float(x[1].rstrip('%')))
    tjek(hoej4[0] == "0%", "Venstreside: højeste annonce længst til venstre")
    tjek(hoej5[0] == "0%", "Højreside: højeste annonce også længst til venstre (ændret 31/12)")
    tjek(pg.locator(".sideboks[data-side='4'] .sideluft").count() == 2, "2 mm luft over hver annonce")
    tjek("luft" in pg.locator(".sideoversigt-top").inner_text(), "Luft står i opgørelsen")
    # Side 1: moduler
    pg.locator(".sidekurv .sideannonce[aria-label='Annonce Dragør Blomster ApS']").first  # (alle har samme kunde)
    kurv = pg.locator(".sidekurv .sideannonce")
    def klik_kurv(n):  # vælg kurv-annonce efter størrelse i hjælpeteksten
        for i in range(kurv.count()):
            if n in kurv.nth(i).get_attribute("data-tip"): kurv.nth(i).click(); pg.wait_for_timeout(200); return
    klik_kurv("4 × 100 mm")
    tjek("spaerret" in pg.locator(".sideboks[data-side='1']").get_attribute("class"), "4 × 100 mm kan ikke stå på forsiden")
    pg.locator(".sideboks[data-side='1']").click(position={"x": 10, "y": 10}); pg.wait_for_timeout(800)
    tjek(side(SKAEV) == "", "… og bliver ikke flyttet dertil")
    pg.keyboard.press("Escape")
    klik_kurv("2 × 110 mm"); pg.locator(".sideboks[data-side='1']").click(position={"x": 10, "y": 10}); pg.wait_for_timeout(1000)
    tjek(side(MODUL) == "1", "2 × 110 mm (to moduler) står på forsiden")
    # Side 2: hullet over kolofonen og Fyld side 2
    klik_kurv("2 × 200 mm")
    tjek("spaerret" in pg.locator(".sideboks[data-side='2']").get_attribute("class"), "Højere end 130 mm kan ikke stå på side 2")
    pg.keyboard.press("Escape")
    klik_kurv("2 × 130 mm"); pg.locator(".sideboks[data-side='2']").click(position={"x": 10, "y": 10}); pg.wait_for_timeout(2500)
    tjek(side(H1) == "2", "Annonce lagt i hullet på side 2")
    tjek(fyld() == "6x130|Dragør Nyt|true", "Fyld side 2 oprettet: 6 × 130 mm under Dragør Nyt som egenannonce")
    klik_kurv("2 × 50 mm"); pg.locator(".sideboks[data-side='2']").click(position={"x": 10, "y": 10}); pg.wait_for_timeout(2500)
    klik_kurv("2 × 48 mm"); pg.locator(".sideboks[data-side='2']").click(position={"x": 10, "y": 10}); pg.wait_for_timeout(3000)
    tjek(fyld() == "2x28|Dragør Nyt|true\n4x130|Dragør Nyt|true", f"De to små stables med fyld imellem (2 × 28 mm) og resten af bredden fyldes (4 × 130 mm): {fyld()!r}")
    tjek(pg.locator(".sideboks[data-side='2'] .sideannonce.fyld").count() == 2, "Begge fyld vises på side 2")
    blokke2 = venstre(pg, 2, "")
    tjek(len(blokke2) == 6, "Side 2: kolofon, tre annoncer og to fyld")
    tjek(sum(1 for x in blokke2 if x[0] == "25%") == 3, "De to små og fylden imellem står i samme spalte")
    pg.screenshot(path="/tmp/shots/r7-regler.png", full_page=True)
    # Tilbage i kurven → fyld fjernes, når hullet er tomt
    for _ in range(3):
        pg.drag_and_drop(".sideboks[data-side='2'] .sideannonce[aria-label='Annonce Dragør Blomster ApS'] >> nth=1", ".sidekurv"); pg.wait_for_timeout(2500)
    tjek(fyld() == "", "Fyld side 2 fjernes, når der ikke er annoncer i hullet")
    # Uge-tabellen: fyld tæller som annonce
    b.close()
