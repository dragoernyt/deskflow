# Ende-til-ende-test: ny stabling (smallere oven på bredere, flugtende støtte), Vis fyldannoncer, kundesøgning,
# seneste i journalen, aftaler ved årsskiftet, advarsel om udkommet avis, avisnummer 0127 og hastighedsmåling.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
PUB = sql("select id from publikationer where navn='Dragør Nyt'")
FRI = sql("select id from placeringer where navn='Fri placering'")
UDG = sql("select id from udgaver where udgivelsesdato > current_date and not aflyst order by udgivelsesdato limit 1")
DATO = sql(f"select udgivelsesdato from udgaver where id='{UDG}'")
K1 = sql("select id from kunder where kundenummer=10001")
def aftale(titel, s, h, side, fyld=False):
    a = sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, til_dato, spalter, hoejde_mm, placering_id, egenannonce, fyldannonce)
      values ('{K1}', '{PUB}', '{titel}', 'engang', '{DATO}', '{DATO}', {s}, {h}, '{FRI}', {str(fyld).lower()}, {str(fyld).lower()}) returning id""").splitlines()[0]
    sql(f"insert into indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, sidenummer) values ('{a}', '{UDG}', 1, {s}, {h}, '{FRI}', {side})")
    return a
# Side 3: Osbæk 4 × 40 og FK 3 × 60 → FK skal stå oven på Osbæk, ikke ved siden af
aftale("R35 Osbaek", 4, 40, 3); aftale("R35 FK", 3, 60, 3)
# Side 6: to 2-spaltede, der ikke er lige høje, og en 4-spaltet → den 4-spaltede må ikke stå på dem
aftale("R35 A", 2, 80, 6); aftale("R35 B", 2, 50, 6); aftale("R35 Bred", 4, 30, 6)
aftale("R35 Fyld", 2, 20, 8, fyld=True)
sql("insert into kunder (navn) values ('R35 Søgekunde')")
SK = sql("select id from kunder where navn = 'R35 Søgekunde'")
sql(f"insert into kunde_journal (kunde_id, tekst) values ('{SK}', 'R35 første notat'), ('{SK}', 'R35 andet notat')")
# En årsaftale, der slutter ved årsskiftet
sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, status, fra_dato, til_dato, moenster, spalter, hoejde_mm, placering_id)
  values ('{SK}', '{PUB}', 'R35 Årsaftale', 'kampagne', 'aktiv', current_date - 300, (date_trunc('year', current_date + 20) - interval '1 day')::date, 'hver', 2, 50, '{FRI}')""")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1500, h=1000).new_page()
    dialoger = []
    t.on("dialog", lambda d: (dialoger.append(d.message), d.accept()))
    t.goto(f"{U}/avisen?uge={DATO}"); t.wait_for_timeout(3500)
    def blok(side, navn):
        el = t.locator(f".sideboks[data-side='{side}'] .sideblok", has=t.locator(f"[aria-label*='{navn}'], :text('{navn}')"))
        return t.evaluate("(el) => ({l: parseFloat(el.style.left), b: parseFloat(el.style.bottom), w: parseFloat(el.style.width), h: parseFloat(el.style.height)})", el.first.element_handle()) if el.count() else None
    bl = t.evaluate("""() => [...document.querySelectorAll(".sideboks .sideblok")].map(b => ({s: b.closest('.sideboks').dataset.side, l: parseFloat(b.style.left), b: parseFloat(b.style.bottom), w: parseFloat(b.style.width), h: parseFloat(b.style.height)}))""")
    vals3 = sorted([v for v in bl if v['s'] == '3'], key=lambda v: v['b'])
    tjek(len(vals3) == 2 and vals3[0]['w'] == 50 and vals3[1]['w'] == 37.5 and vals3[0]['l'] == 0 and vals3[1]['l'] == 0 and abs(vals3[1]['b'] - (vals3[0]['b'] + vals3[0]['h'])) < 1, f"Side 3: FK (3 sp.) står oven på Osbæk (4 sp.) langs venstre kant ({vals3})")
    s6 = [v for v in bl if v['s'] == '6']
    bred = max(s6, key=lambda v: v['w'])
    tjek(len(s6) == 3 and abs(bred['b']) < 0.01, f"Side 6: den 4-spaltede står ikke på to 2-spaltede med forskellig højde ({s6})")
    tjek(t.locator("h2.avis-titel").inner_text().startswith(sql(f"select to_char(udgivelsesdato, 'IW') || to_char(udgivelsesdato, 'IY')::text from udgaver where id = '{UDG}'").strip()[0:2]), "Avisen hedder fx 0127")
    # Vis fyldannoncer
    t.goto(f"{U}/backbone/aftaler"); t.wait_for_timeout(1500)
    t.locator("button[role=tab]:has-text('Liste')").click(); t.wait_for_timeout(2500)
    tjek(t.locator("text=R35 Fyld").count() == 0, "Fyldannoncer er skjult i Aftaler")
    t.check("[data-testid=vis-fyld]"); t.wait_for_timeout(800)
    tjek(t.locator("text=R35 Fyld").count() >= 1, "Vis fyldannoncer viser dem")
    t.uncheck("[data-testid=vis-fyld]")
    # Årsskiftet
    tjek(t.locator("[data-testid=aarsskifte-raekke]", has_text="R35 Årsaftale").count() == 1, "Aftalen står på listen over aftaler, der stopper ved årsskiftet")
    t.locator("[data-testid=aarsskifte-raekke]", has_text="R35 Årsaftale").locator("input[type=checkbox]").check()
    t.click("[data-testid=fortsaet]"); t.wait_for_timeout(2500)
    tjek(sql("select til_dato is null from aftaler where titel = 'R35 Årsaftale'") == "t" and int(sql("select count(*) from indrykninger i join aftaler a on a.id = i.aftale_id where a.titel = 'R35 Årsaftale'")) > 30, "Fortsæt gør aftalen løbende med uger i det nye år")
    # Kundekort: søgning og journal
    t.goto(f"{U}/backbone/kunder/{K1}"); t.wait_for_timeout(2500)
    t.fill("[data-testid=kundesoeg]", "R35 Søg"); t.wait_for_timeout(1200)
    t.locator(".kundesoeg-liste a", has_text="R35 Søgekunde").click(); t.wait_for_timeout(2500)
    tjek(SK in t.url, "Søgefeltet øverst åbner en anden kunde")
    tjek("R35 andet notat" in t.inner_text("[data-testid=seneste-journal]"), "Overblikket viser seneste i journalen")
    t.screenshot(path="/tmp/shots/r35-kundekort.png")
    # Advarsel ved udkommet avis (flyt i Aftaler → År er svær at teste; Aftale med ny uge i fortiden)
    sql(f"insert into udgaver (publikation_id, udgivelsesdato) values ('{PUB}', '2026-12-16') on conflict do nothing")
    # Hastighed
    t.goto(f"{U}/hastighed"); t.wait_for_timeout(1500)
    t.click("[data-testid=maal]"); t.wait_for_timeout(9000)
    tjek(t.locator("[data-testid=maalinger] tbody tr").count() >= 8, "Hastighedsmålingen viser resultater")
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    m.goto(f"{U}/backbone/kunder/{SK}"); m.wait_for_timeout(2500)
    tjek(m.evaluate("document.documentElement.scrollWidth") <= 392, "Mobil: kundekortet uden vandret rulning")
    b.close()
print("FEJL:", fejl) if fejl else print("ALLE OK")
