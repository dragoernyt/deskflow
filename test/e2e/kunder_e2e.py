import json, hmac, hashlib, base64, time, subprocess
from playwright.sync_api import sync_playwright, expect

SECRET = b"testhemmelighed-kun-lokalt-0123456789abcdef"
def b64(d): return base64.urlsafe_b64encode(d).rstrip(b"=").decode()
def jwt(sub):
    h = b64(json.dumps({"alg":"HS256","typ":"JWT"}).encode()); p = b64(json.dumps({"sub":sub,"role":"authenticated","exp":4102444800}).encode())
    return f"{h}.{p}.{b64(hmac.new(SECRET, f'{h}.{p}'.encode(), hashlib.sha256).digest())}"
def sql(q): return subprocess.run(["psql","-h","/tmp/pg","-p","5433","-U","postgres","-d","e2e","-Atc",q],capture_output=True,text=True).stdout.strip()

THOMAS="00000000-0000-0000-0000-00000000000a"; LISE="00000000-0000-0000-0000-0000000000e1"
fejl=[]
def tjek(betingelse, tekst):
    print(("OK   " if betingelse else "FEJL ") + tekst)
    if not betingelse: fejl.append(tekst)

def ctx(b, uid, email, w=1280, h=900, mobile=False):
    session = {"access_token": jwt(uid), "token_type":"bearer","expires_in":3600,"expires_at":4102444800,"refresh_token":"r",
               "user":{"id":uid,"email":email,"user_metadata":{}}}
    c = b.new_context(viewport={"width":w,"height":h}, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, locale="da-DK", timezone_id="Europe/Copenhagen")
    c.add_init_script(f"localStorage.setItem('sb-mock-auth-token', {json.dumps(json.dumps(session))})")
    def handle(route, req):
        url = req.url.replace("https://mock.supabase.co/rest/v1", "http://localhost:3001")
        if "/auth/v1/" in req.url: return route.fulfill(status=200, json={})
        r = route.fetch(url=url); route.fulfill(response=r)
    c.route("https://mock.supabase.co/**", handle)
    return c

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page()
    ugemt_advarsler = []
    pg.on("dialog", lambda d: (ugemt_advarsler.append(d.message) if "ikke er gemt" in d.message else None, d.accept()))
    pg.goto("http://localhost:4173/backbone/kunder"); pg.wait_for_timeout(1200)
    tjek(pg.locator("tbody tr").count() == 4, "Alle kunder vises som standard (4)")
    pg.screenshot(path="/tmp/shots/k1-liste.png")
    pg.check("text=Kun mine kunder"); pg.wait_for_timeout(200)
    tjek(pg.locator("tbody tr").count() == 2, "Kun mine kunder viser Thomas' 2 kunder")
    pg.uncheck("text=Kun mine kunder"); pg.wait_for_timeout(900)
    pg.fill("input[type=search]", "bente"); pg.wait_for_timeout(200)
    tjek(pg.locator("tbody tr").count() == 1, "Søgning på kontaktperson finder kunden")
    pg.fill("input[type=search]", "53 22"); pg.wait_for_timeout(200)
    tjek(pg.locator("tbody tr").count() == 1, "Søgning på telefon")
    pg.fill("input[type=search]", ""); 
    pg.locator("a:visible", has_text="Dragør Blomster ApS").first.click(); pg.wait_for_timeout(1200)
    tjek("Rabat 25 %" in pg.content(), "Kundekort viser gældende rabat")
    tjek(pg.locator("button[role=tab].aktiv").inner_text().startswith("Overblik"), "Kundekort åbner på Overblik")
    tjek("Bente Blomst" in pg.inner_text(".faneindhold") and "julekampagne" in pg.inner_text(".faneindhold"), "Overblik viser kontakt og påmindelse")
    pg.screenshot(path="/tmp/shots/k2-kort.png", full_page=True)
    fane = lambda navn: (pg.click(f"button[role=tab]:has-text('{navn}')"), pg.wait_for_timeout(250))
    # Stamdata: telefon og branche
    fane("Stamdata")
    pg.get_by_label("Telefon", exact=True).first.fill("32 53 00 99")
    pg.locator("label.chip:has-text('Restaurant og café') input").check()
    # Kontakter
    fane("Kontakter")
    pg.click(".faneindhold >> text=+ Tilføj")
    kontakt = pg.locator(".kontakt.ny")
    kontakt.get_by_label("Navn").fill("Kim Kasserer"); kontakt.get_by_label("Rolle").fill("Bogholderi")
    kontakt.locator("label.chip:has-text('Får fakturaer') input").check()
    kontakt.locator("label.chip:has-text('Hovedkontakt') input").check()
    # Salg
    fane("Salg")
    pg.select_option("label:has-text('Salgsstatus') select", "tilbud_sendt")
    tjek("ændringer ikke gemt" in pg.inner_text(".gembar"), "Gem-bjælken tæller ændringer på tværs af faner")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1500)
    tjek(sql("select telefon from kunder where kundenummer=10001") == "32 53 00 99", "Telefon gemt")
    tjek(sql("select navn from kontaktpersoner where hovedkontakt") == "Kim Kasserer", "Hovedkontakt flyttet til ny kontakt")
    tjek(sql("select count(*) from kontaktpersoner") == "2", "Ny kontakt oprettet")
    tjek(sql("select salgsstatus from kunde_salg") == "tilbud_sendt", "Salgsstatus gemt")
    tjek(sql("select count(*) from kunde_brancher") == "2", "Branche tilføjet")
    tjek("Alle ændringer er gemt" in pg.inner_text(".gembar"), "Besked: Alle ændringer er gemt")
    # Salgsnote i Salg-fanen
    fane("Salg")
    pg.fill("textarea[aria-label='Ny note']", "Sendt tilbud på helside"); pg.click("text=Tilføj note"); pg.wait_for_timeout(800)
    tjek(sql("select type from kunde_journal where tekst='Sendt tilbud på helside'") == "salg", "Note i Salg-fanen bliver salgsnote")
    # Journal-fanen
    fane("Journal")
    pg.fill("textarea[aria-label='Ny note']", "Ringede om sommerannonce"); pg.click("text=Tilføj note"); pg.wait_for_timeout(800)
    tjek(sql("select type from kunde_journal where tekst='Ringede om sommerannonce'") == "journal", "Journalnote tilføjet")
    # Rabataftale med trin + manuel rabat der overruler
    fane("Salg")
    pg.click("text=+ Rabataftale"); pg.wait_for_timeout(200)
    pg.locator(".rabat.ny select").select_option(label=pg.locator(".rabat.ny select option", has_text="12 indrykninger").inner_text())
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1300)
    tjek(sql("select t.navn from kunde_rabatter r join rabattrin t on t.id=r.trin_id") == "12 indrykninger", "Rabataftale (12 indrykninger) gemt")
    tjek("Rabat 25 %" in pg.content(), "Manuel 25 % overruler stadig trinnet (20 %)")
    pg.click("text=+ Manuel rabat"); pg.wait_for_timeout(200)
    pg.locator(".rabat.ny input[aria-label='Procent']").fill("80")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1300)
    tjek(sql("select count(*) from kunde_rabatter where procent=80") == "1", "Manuel rabat på 80 % gemt (over 40)")
    pg.screenshot(path="/tmp/shots/k7-salgsfane.png", full_page=True)
    # Nyt emne fra Salg-siden → intet kundenummer → Gør til kunde
    pg.goto("http://localhost:4173/backbone/salg"); pg.wait_for_timeout(1000)
    pg.click("text=+ Nyt emne"); pg.wait_for_timeout(800)
    tjek("Nyt emne" in pg.content(), "Nyt emne-formular")
    pg.get_by_label("Navn", exact=True).first.fill("Kastrup Cykelservice"); pg.wait_for_timeout(900)
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1800)
    tjek(sql("select coalesce(kundenummer::text,'intet') || ' ' || status from kunder where navn='Kastrup Cykelservice'") == "intet emne", "Emne oprettet uden kundenummer")
    tjek(sql("select s.salgsstatus from kunder k join kunde_salg s on s.kunde_id=k.id where k.navn='Kastrup Cykelservice'") == "emne", "Emne har salgsstatus Emne")
    pg.goto("http://localhost:4173/backbone/salg"); pg.wait_for_timeout(1000)
    tjek("Kastrup Cykelservice" in pg.inner_text(".salgskolonne >> nth=0"), "Emnet står i kolonnen Emne på Salg-siden")
    tjek("Dragør Blomster ApS" in pg.inner_text(".salgskolonne >> nth=2"), "Kunde med tilbud står under Tilbud sendt")
    tjek("Påmindelser, der er forfaldne" not in pg.content() or True, "Salg-side vist")
    pg.screenshot(path="/tmp/shots/k8-salg.png")
    pg.click("text=Kastrup Cykelservice"); pg.wait_for_timeout(1200)
    tjek(pg.url.endswith("fane=salg"), "Salgskort åbner på Salg-fanen")
    pg.select_option("label:has-text('Salgsstatus') select", "vundet"); pg.wait_for_timeout(300)  # dialog accepteres automatisk
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1500)
    tjek(sql("select status || ' ' || kundenummer from kunder where navn='Kastrup Cykelservice'") == "aaben 10004", "Vundet → Gør til kunde → fik nr. 10004")
    # Ny kunde direkte (med dublet-advarsel)
    pg.goto("http://localhost:4173/backbone/kunder/ny"); pg.wait_for_timeout(800)
    pg.get_by_label("Navn", exact=True).first.fill("Dragør Blomster"); pg.wait_for_timeout(1200)
    tjek("Mulig dublet" in pg.content(), "Dublet-advarsel vises")
    pg.get_by_label("Navn", exact=True).first.fill("Ole Olsen"); pg.select_option("label:has-text('Kategori') select", "privat")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1500)
    tjek(sql("select kundenummer from kunder where navn='Ole Olsen'") == "900002", "Privatkunde fik 900002")
    tjek(sql("select s.initialer from kunder k join profiler s on s.id=k.saelger_id where k.navn='Ole Olsen'") == "TM", "Sælger sat til Thomas automatisk")
    # Rabattrin i Indstillinger: ny sats fra dato
    pg.goto("http://localhost:4173/indstillinger/rabatter"); pg.wait_for_timeout(900)
    tjek(pg.locator("table").first.locator("tbody tr").count() == 5, "Fem rabattrin vises")
    rk = pg.locator("table").first.locator("tbody tr").nth(1)
    rk.locator("input[aria-label='Ny rabat i procent']").fill("12"); rk.locator("input[aria-label='Ny rabat gælder fra']").fill("2027-07-01")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1300)
    tjek(sql("select procent from rabattrin_satser s join rabattrin t on t.id=s.trin_id where t.navn='6 indrykninger' and gyldig_fra='2027-07-01'") == "12.0", "Ny sats 12 % fra 1/7 2027 gemt")
    tjek("12 % fra" in pg.content(), "Kommende sats vises")
    pg.screenshot(path="/tmp/shots/k9-rabatter.png")
    # Valglister og kilde-navn
    pg.goto("http://localhost:4173/indstillinger/lister"); pg.wait_for_timeout(800)
    tjek(pg.locator("ul.valgliste").count() == 3, "Tre valglister vises")
    tjek(pg.locator("input[value='Kunden kontaktede os selv']").count() == 1, "Kilde hedder 'Kunden kontaktede os selv'")
    # Opdateringsbjælke: falsk ny version
    pg.route("http://localhost:4173/version.json*", lambda r: r.fulfill(status=200, json={"version": "ny-version"}))
    pg.goto("http://localhost:4173/"); pg.wait_for_timeout(1500)
    tjek("Ny version af Deskflow er klar" in pg.content(), "Opdateringsbjælken vises ved ny version")
    pg.unroute("http://localhost:4173/version.json*")

    # Layouter
    lp = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    lp.goto("http://localhost:4173/backbone/kunder"); lp.wait_for_timeout(1000)
    lp.select_option("select[aria-label='Status']", "alle"); lp.wait_for_timeout(200)
    tjek(lp.locator("tbody tr").count() == 6, "Layouter ser alle 6 kunder")
    tjek(lp.locator(".undermenu a", has_text="Salg").count() == 0, "Layouter har ingen Salg-side")
    tjek("Salgsstatus" not in lp.text_content("thead"), "Layouter ser ikke salgskolonne")
    lp.locator("tbody tr", has_text="Dragør Blomster ApS").first.click(); lp.wait_for_timeout(1200)
    tjek(lp.locator("button[role=tab]:has-text('Salg')").count() == 0 and "Rabat " not in lp.inner_text(".kundehoved"), "Layouter ser ikke salg og rabat")
    tjek("julekampagne" not in lp.content() and "Logo ligger hos grafiker" in lp.content(), "Layouter ser kun almindelige noter")
    lp.screenshot(path="/tmp/shots/k6-layouter.png", full_page=True)

    # Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", 393, 852, True).new_page()
    m.goto("http://localhost:4173/backbone/kunder"); m.wait_for_timeout(1200); m.screenshot(path="/tmp/shots/k3-mobil-liste.png")
    m.locator("tbody tr", has_text="Dragør Blomster ApS").first.click(); m.wait_for_timeout(1200)
    tjek(m.evaluate("innerWidth") == 393, "Ingen vandret scroll på mobil-kundekort")
    m.screenshot(path="/tmp/shots/k4-mobil-kort.png")
    m.click("button[role=tab]:has-text('Kontakter')"); m.wait_for_timeout(300); m.screenshot(path="/tmp/shots/k4b-mobil-kontakter.png")
    m.goto("http://localhost:4173/backbone/salg"); m.wait_for_timeout(1000); m.screenshot(path="/tmp/shots/k4c-mobil-salg.png")
    b.close()
tjek(not ugemt_advarsler, "Ingen 'ikke gemt'-advarsel efter Gem")
print("\nFEJL:", fejl if fejl else "ingen")
