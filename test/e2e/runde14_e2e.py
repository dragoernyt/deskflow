# Ende-til-ende-test: sovende kunder, træk og slip på salgstavlen og årstavlen.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
import datetime as dt
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"; LISE = "00000000-0000-0000-0000-0000000000e1"
sql("insert into priser (placering_id, mm_pris, gyldig_fra) select id, 4.50, '2020-01-01' from placeringer where navn = 'Fri placering'")
PUB = sql("select id from publikationer where navn='Dragør Nyt'"); FRI = sql("select id from placeringer where navn='Fri placering'")
K2 = sql("select id from kunder where kundenummer=10002")   # Bageriet, sælger Mikael
gammel = (dt.date.today() - dt.timedelta(days=250)).isoformat()
sql(f"insert into udgaver (publikation_id, udgivelsesdato) values ('{PUB}', '{gammel}') on conflict do nothing")
UG = sql(f"select id from udgaver where publikation_id='{PUB}' and udgivelsesdato='{gammel}'")
A = sql(f"insert into aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id) values ('{K2}', '{PUB}', 'Brødtilbud', '{gammel}', '{gammel}', 3, 120, '{FRI}') returning id").splitlines()[0]
sql(f"insert into indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values ('{A}', '{UG}', 3, 120, '{FRI}')")
# Til årstavlen: en aftale i år med én uge
AAR = (dt.date.today() + dt.timedelta(days=30)).year
U1, U2 = sql(f"select string_agg(udgivelsesdato::text, ',' order by udgivelsesdato) from (select udgivelsesdato from udgaver where publikation_id='{PUB}' and extract(year from udgivelsesdato)={AAR} and not aflyst and udgivelsesdato > current_date order by udgivelsesdato limit 2) x").split(",")
UDG1 = sql(f"select id from udgaver where publikation_id='{PUB}' and udgivelsesdato='{U1}'")
K1 = sql("select id from kunder where kundenummer=10001")
A2 = sql(f"insert into aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id) values ('{K1}', '{PUB}', 'Flyttes', '{U1}', '{U1}', 1, 50, '{FRI}') returning id").splitlines()[0]
sql(f"insert into indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id) values ('{A2}', '{UDG1}', 1, 50, '{FRI}')")
def uge(d): return dt.date.fromisoformat(d).isocalendar()[1]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    m = ctx(b, MIKAEL, "mikael@dragoernyt.dk").new_page(); m.on("dialog", lambda d: d.accept())
    m.goto(f"{U}/"); m.wait_for_timeout(2000)
    tjek(m.locator(".sovendeflag", has_text="Bageriet").count() == 1, "Sælgeren får flag: kunden er blevet sovende")
    m.goto(f"{U}/backbone/sovende"); m.wait_for_timeout(2000)
    r = m.locator("tbody tr", has_text="Bageriet")
    tjek(r.count() == 1 and "3 × 120 mm · Fri placering" in r.inner_text() and "8 mdr." in r.inner_text(), f"Kartoteket: sidste annonce og hvor længe ({r.inner_text() if r.count() else ''!r})")
    m.goto(f"{U}/backbone/salg"); m.wait_for_timeout(2000)
    kort = m.locator(".salgskolonne[data-kolonne=emne] .salgskort", has_text="Bageriet")
    tjek(kort.count() == 1 and "Sovende" in kort.inner_text(), "Den sovende kunde står som emne på salgstavlen")
    m.screenshot(path="/tmp/shots/r14-salg.png", full_page=True)
    m.drag_and_drop(".salgskolonne[data-kolonne=emne] .salgskort:has-text('Bageriet')", ".salgskolonne[data-kolonne=kontaktet]"); m.wait_for_timeout(1200)
    tjek(sql(f"select salgsstatus from kunde_salg where kunde_id='{K2}'") == "kontaktet", "Træk på salgstavlen ændrer salgsstatus")
    tjek(m.locator(".salgskolonne[data-kolonne=kontaktet] .salgskort", has_text="Bageriet").count() == 1, "Kortet står nu under Kontaktet")
    # Genaktivér
    m.goto(f"{U}/backbone/sovende"); m.wait_for_timeout(2000)
    m.locator("tbody tr", has_text="Bageriet").locator("button:has-text('Genaktivér')").click(); m.wait_for_timeout(2000)
    tjek("/backbone/aftaler/ny" in m.url and m.locator("label:has-text('Titel') input").input_value() == "Brødtilbud", "Genaktivér åbner en ny aftale som kopi")
    m.locator("button:has-text('Gem')").last.click(); m.wait_for_timeout(2500)
    tjek(sql(f"select count(*) from aftaler where kunde_id='{K2}' and spalter=3 and hoejde_mm=120 and fra_dato > current_date") == "1", "Den nye aftale har samme størrelse")
    m.goto(f"{U}/backbone/sovende"); m.wait_for_timeout(2000)
    tjek(m.locator("tbody tr", has_text="Bageriet").count() == 0, "Kunden vågner, når der er booket igen")
    # Årstavlen
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); t.on("dialog", lambda d: d.accept())
    t.goto(f"{U}/backbone/aftaler"); t.wait_for_timeout(1500)
    t.click("button:has-text('År')"); t.wait_for_timeout(2000)
    while t.locator(".uge-titel").inner_text().strip() != str(AAR):
        t.click("button[aria-label='Næste år']" if int(t.locator(".uge-titel").inner_text()) < AAR else "button[aria-label='Forrige år']"); t.wait_for_timeout(1500)
    rk = t.locator(".aartavle tbody tr", has_text="Flyttes")
    t.drag_and_drop(f".aartavle tbody tr:has-text('Flyttes') td[data-uge='{uge(U1)}'] .prik", f".aartavle tbody tr:has-text('Flyttes') td[data-uge='{uge(U2)}']"); t.wait_for_timeout(1800)
    tjek(sql(f"select u.udgivelsesdato||'|'||i.afvigende from indrykninger i join udgaver u on u.id=i.udgave_id where i.aftale_id='{A2}'") == f"{U2}|true", "Træk på årstavlen flytter annoncen til en anden uge")
    tjek(t.locator(".ok-boks", has_text="flyttet til uge").count() == 1, "Besked om flytning")
    # Layouter kan ikke trække
    l = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    l.goto(f"{U}/backbone/aftaler"); l.wait_for_timeout(1500); l.click("button:has-text('År')"); l.wait_for_timeout(2000)
    tjek(l.locator(".prik[draggable=true]").count() == 0, "Layouteren kan ikke trække på årstavlen")
    b.close()
