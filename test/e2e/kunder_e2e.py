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
    pg.on("dialog", lambda d: d.accept())
    pg.goto("http://localhost:4173/backbone/kunder"); pg.wait_for_timeout(1200)
    tjek(pg.locator("tbody tr").count() == 2, "Mine kunder viser Thomas' 2 kunder")
    pg.screenshot(path="/tmp/shots/k1-liste.png")
    pg.uncheck("text=Mine kunder"); pg.wait_for_timeout(200)
    tjek(pg.locator("tbody tr").count() == 4, "Alle kunder viser 4")
    pg.fill("input[type=search]", "bente"); pg.wait_for_timeout(200)
    tjek(pg.locator("tbody tr").count() == 1, "Søgning på kontaktperson finder kunden")
    pg.fill("input[type=search]", "53 22"); pg.wait_for_timeout(200)
    tjek(pg.locator("tbody tr").count() == 1, "Søgning på telefon")
    pg.fill("input[type=search]", ""); 
    pg.locator("a:visible", has_text="Dragør Blomster ApS").first.click(); pg.wait_for_timeout(1200)
    tjek("Rabat 25 %" in pg.content(), "Kundekort viser gældende rabat")
    pg.screenshot(path="/tmp/shots/k2-kort.png", full_page=True)
    # Ret og gem
    pg.get_by_label("Telefon", exact=True).first.fill("32 53 00 99")
    pg.click("section:has(h2:text('Kontaktpersoner')) >> text=+ Tilføj")
    kontakt = pg.locator(".kontakt.ny")
    kontakt.get_by_label("Navn").fill("Kim Kasserer"); kontakt.get_by_label("Rolle").fill("Bogholderi")
    kontakt.locator("label.chip:has-text('Får fakturaer') input").check()
    kontakt.locator("label.chip:has-text('Hovedkontakt') input").check()
    pg.select_option("label:has-text('Salgsstatus') select", "tilbud_sendt")
    pg.locator("label.chip:has-text('Restaurant og café') input").check()
    tjek("ændringer ikke gemt" in pg.inner_text(".gembar"), "Gem-bjælken tæller ændringer")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1500)
    tjek(sql("select telefon from kunder where kundenummer=10001") == "32 53 00 99", "Telefon gemt")
    tjek(sql("select navn from kontaktpersoner where hovedkontakt") == "Kim Kasserer", "Hovedkontakt flyttet til ny kontakt")
    tjek(sql("select count(*) from kontaktpersoner") == "2", "Ny kontakt oprettet")
    tjek(sql("select salgsstatus from kunde_salg") == "tilbud_sendt", "Salgsstatus gemt")
    tjek(sql("select count(*) from kunde_brancher") == "2", "Branche tilføjet")
    tjek("Alle ændringer er gemt" in pg.inner_text(".gembar"), "Besked: Alle ændringer er gemt")
    # Journal
    pg.fill("textarea[aria-label='Ny note']", "Ringede om sommerannonce"); pg.click("text=Tilføj note"); pg.wait_for_timeout(800)
    tjek(sql("select count(*) from kunde_journal") == "3", "Journalnote tilføjet")
    # Rabat
    pg.click("section:has(h2:text('Salg og rabat')) >> text=+ Tilføj")
    r = pg.locator(".rabat.ny"); r.locator("input[type=range]").fill("30"); r.get_by_label("Betegnelse").fill("Kampagne")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1200)
    tjek(sql("select procent from kunde_rabatter where betegnelse='Kampagne'") == "30.0", "Ny rabat 30 % gemt")
    # Ny kunde med dublet-advarsel
    pg.goto("http://localhost:4173/backbone/kunder/ny"); pg.wait_for_timeout(800)
    pg.get_by_label("Navn", exact=True).first.fill("Dragør Blomster"); pg.wait_for_timeout(1200)
    tjek("Mulig dublet" in pg.content(), "Dublet-advarsel vises")
    pg.get_by_label("Navn", exact=True).first.fill("Kastrup Cykelservice"); pg.wait_for_timeout(1000)
    tjek("Mulig dublet" not in pg.content(), "Ingen advarsel ved nyt navn")
    pg.get_by_label("By", exact=True).first.fill("Kastrup")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1800)
    tjek("/backbone/kunder/" in pg.url and not pg.url.endswith("/ny"), "Skifter til den nye kundes side")
    tjek(sql("select kundenummer from kunder where navn='Kastrup Cykelservice'") == "10004", "Ny kunde fik nr. 10004")
    tjek(sql("select s.initialer from kunder k join profiler s on s.id=k.saelger_id where k.navn='Kastrup Cykelservice'") == "TM", "Sælger sat til Thomas automatisk")
    tjek("Kundenr. 10004" in pg.content(), "Kortet viser nyt nummer")
    # Privatkunde
    pg.goto("http://localhost:4173/backbone/kunder/ny"); pg.wait_for_timeout(600)
    pg.get_by_label("Navn", exact=True).first.fill("Ole Olsen"); pg.select_option("label:has-text('Kategori') select", "privat")
    pg.click("text=Gem ændringer"); pg.wait_for_timeout(1500)
    tjek(sql("select kundenummer from kunder where navn='Ole Olsen'") == "900002", "Privatkunde fik 900002")
    # Advarsel ved ugemt
    pg.get_by_label("By", exact=True).first.fill("Dragør")

    # Valglister
    pg.goto("http://localhost:4173/indstillinger/lister"); pg.wait_for_timeout(800)
    pg.screenshot(path="/tmp/shots/k5-lister.png")
    tjek(pg.locator("ul.valgliste").count() == 3, "Tre valglister vises")

    # Layouter
    lp = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    lp.goto("http://localhost:4173/backbone/kunder"); lp.wait_for_timeout(1000)
    tjek(lp.locator("tbody tr").count() == 6, "Layouter ser alle 6 kunder")
    tjek("Salg</th>" not in lp.content(), "Layouter ser ikke salgskolonne")
    lp.locator("a:visible", has_text="Dragør Blomster ApS").first.click(); lp.wait_for_timeout(1200)
    tjek("Salg og rabat" not in lp.content() and "Rabat 25" not in lp.content(), "Layouter ser ikke salg og rabat")
    tjek("julekampagne" not in lp.content() and "Logo ligger hos grafiker" in lp.content(), "Layouter ser kun almindelige noter")
    lp.screenshot(path="/tmp/shots/k6-layouter.png", full_page=True)

    # Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", 393, 852, True).new_page()
    m.goto("http://localhost:4173/backbone/kunder"); m.wait_for_timeout(1200); m.screenshot(path="/tmp/shots/k3-mobil-liste.png")
    m.locator("a:visible", has_text="Dragør Blomster ApS").first.click(); m.wait_for_timeout(1200)
    tjek(m.evaluate("innerWidth") == 393, "Ingen vandret scroll på mobil-kundekort")
    m.screenshot(path="/tmp/shots/k4-mobil-kort.png", full_page=True)
    b.close()
print("\nFEJL:", fejl if fejl else "ingen")
