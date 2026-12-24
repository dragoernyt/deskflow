# Ende-til-ende-test: arbejdskalenderen.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
import datetime as dt
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"
LISE = "00000000-0000-0000-0000-0000000000e1"
sql(f"insert into bruger_roller (bruger_id, rolle) values ('{THOMAS}', 'chef')")
idag = dt.date.today(); mandag = idag - dt.timedelta(days=idag.weekday())
forrige = mandag - dt.timedelta(days=7)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    m = ctx(b, MIKAEL, "mikael@dragoernyt.dk").new_page(); m.on("dialog", lambda d: d.accept())
    m.goto(f"{U}/arbejdstid"); m.wait_for_timeout(1500)
    tjek(m.locator(".advarsel", has_text="Min profil").count() == 1, "Uden kontrakttimer: henvisning til Min profil")
    # Min profil: arbejdsdage man–ons og 30 timer
    m.goto(f"{U}/profil"); m.wait_for_timeout(1200)
    for d in ["Tor", "Fre"]: m.click(f"[aria-label=Arbejdsdage] button:has-text('{d}')")
    m.fill("label:has-text('Kontrakttimer') input", "30")
    m.click("button:has-text('Gem og start kalenderen')"); m.wait_for_timeout(800)
    tjek(sql(f"select kontrakt_timer_uge::int||'|'||array_to_string(arbejdsdage, ',') from arbejdstid_aftale where bruger_id='{MIKAEL}'") == "30|1,2,3", "Arbejdsdage og timer gemt")
    sql(f"update arbejdstid_aftale set start_dato = '{forrige}' where bruger_id='{MIKAEL}'")
    # Forsiden: flag for manglende dage (forrige uges man–ons er gået)
    m.goto(f"{U}/"); m.wait_for_timeout(1500)
    tjek(m.locator(".arbejdstid-mangler li").count() >= 3, "Forsiden: Arbejdstid mangler")
    # Forrige uge: mandag 8–12 og + 13–17:30
    m.goto(f"{U}/arbejdstid?uge={forrige}"); m.wait_for_timeout(1500)
    tjek(m.locator(".tidsdag.mangler").count() == 3, "Tre arbejdsdage er markeret som ikke udfyldt")
    dag = m.locator(f".tidsdag[data-dato='{forrige}']")
    dag.locator("button:has-text('+ periode')").click()
    dag.locator(".tidsperiode.ny input[aria-label=Fra]").fill("08:00"); dag.locator(".tidsperiode.ny input[aria-label=Til]").fill("12:00")
    dag.locator(".tidsdag-hoved b").click(); m.wait_for_timeout(1000)
    dag.locator("button:has-text('+ periode')").click()
    dag.locator(".tidsperiode.ny input[aria-label=Fra]").fill("13:00"); dag.locator(".tidsperiode.ny input[aria-label=Til]").fill("17:30")
    dag.locator(".tidsdag-hoved b").click(); m.wait_for_timeout(1000)
    tjek(sql(f"select count(*) from arbejdsperioder where bruger_id='{MIKAEL}' and dato='{forrige}'") == "2", "To perioder på samme dag")
    # Tirsdag syg, onsdag 9–20 (over avis-skæringen er det ikke, men tæller i ugen)
    m.locator(f".tidsdag[data-dato='{forrige + dt.timedelta(days=1)}'] select").select_option("syg"); m.wait_for_timeout(1000)
    ons = m.locator(f".tidsdag[data-dato='{forrige + dt.timedelta(days=2)}']")
    ons.locator("button:has-text('+ periode')").click()
    ons.locator(".tidsperiode.ny input[aria-label=Fra]").fill("09:00"); ons.locator(".tidsperiode.ny input[aria-label=Til]").fill("20:00")
    ons.locator(".tidsdag-hoved b").click(); m.wait_for_timeout(1200)
    tjek(m.locator(".tidsdag.mangler").count() == 0, "Ingen mangler efter udfyldning")
    kort = m.locator(".tidskort").first.inner_text()
    tjek("19:30" in kort and "−0:30" in kort, f"Ugen: 19:30 arbejdet + syg 10 − normtid 30 = −0:30 ({kort!r})")
    avis = m.locator(".tidskort", has_text="Avisen").inner_text()
    tjek("Avisen uge" in avis, "Avis-perioden vises")
    m.screenshot(path="/tmp/shots/r8-arbejdstid.png", full_page=True)
    # Kollega (Lise) kan ikke se Mikaels tid
    l = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    l.goto(f"{U}/arbejdstid?bruger={MIKAEL}&uge={forrige}"); l.wait_for_timeout(1500)
    tjek(l.locator(".tidsperiode").count() == 0, "Kollega ser ikke andres arbejdstid")
    l.goto(f"{U}/arbejdstid/oversigt"); l.wait_for_timeout(1000)
    tjek(l.locator("h1", has_text="Arbejdstid for alle").count() == 0, "Kollega har ikke oversigten")
    # Chef (Thomas): oversigt, godkend måneden → låst for Mikael
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); t.on("dialog", lambda d: d.accept())
    t.goto(f"{U}/arbejdstid/oversigt"); t.wait_for_timeout(1500)
    if forrige.month != idag.month:
        t.click("button[aria-label='Forrige måned']"); t.wait_for_timeout(1200)
    raekke = t.locator("tr", has_text="Mikael")
    tjek(raekke.count() == 1 and "19:30" in raekke.inner_text(), "Chef ser Mikael med 19:30")
    t.screenshot(path="/tmp/shots/r8-oversigt.png", full_page=True)
    raekke.locator("button:has-text('Godkend og lås')").click(); t.wait_for_timeout(1000)
    tjek(sql(f"select count(*) from arbejdstid_godkendt where bruger_id='{MIKAEL}'") == "1", "Måneden godkendt")
    m.goto(f"{U}/arbejdstid?uge={forrige}"); m.wait_for_timeout(1500)
    tjek(m.locator(f".tidsdag[data-dato='{forrige}'] input").first.is_disabled(), "Godkendt måned er låst for Mikael")
    with t.expect_download() as dl:
        t.click("button:has-text('Eksportér til Excel')")
    tjek(dl.value.suggested_filename.startswith("arbejdstid-"), "Eksport til Excel")
    # Indstillinger: avis-skæring
    t.goto(f"{U}/indstillinger/arbejdstid"); t.wait_for_timeout(1000)
    t.select_option("select", "3"); t.fill("input[type=time]", "12:00"); t.click("button:has-text('Gem')"); t.wait_for_timeout(800)
    tjek(sql("select vaerdi->>'ugedag'||'|'||(vaerdi->>'klokken') from indstillinger where noegle='avis_skaering'") == "3|12:00", "Avis-skæring kan ændres")
    # Mobil
    mob = ctx(b, MIKAEL, "mikael@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    mob.goto(f"{U}/arbejdstid?uge={forrige}"); mob.wait_for_timeout(1500)
    tjek(mob.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Ingen vandret rulning på mobil")
    mob.screenshot(path="/tmp/shots/r8-mobil.png", full_page=True)
    b.close()
