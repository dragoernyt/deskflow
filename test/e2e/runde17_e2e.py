# Ende-til-ende-test: Studio i Deskflow (B3) med den rigtige billedtjeneste (studio/api/main.py)
# mod en efterligning af Supabase-login og SharePoint (mock_studio_omverden.py).
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
import os, io, json, requests
from PIL import Image
U = "http://localhost:4173"; API = "http://127.0.0.1:8789"
MIKAEL = "00000000-0000-0000-0000-00000000000b"
LOG, FEJL, NEDE = "/tmp/studio_mock.jsonl", "/tmp/studio_mock_fejl", "/tmp/studio_mock_nede"
def mocklog():
    try: return [json.loads(l) for l in open(LOG)]
    except FileNotFoundError: return []
def billede(navn, farve):
    b = io.BytesIO(); Image.new("RGB", (1600, 1200), farve).save(b, "JPEG")
    return {"name": navn, "mimeType": "image/jpeg", "buffer": b.getvalue()}
def studio_route(page):
    page.route(f"{U}/api/studio/**", lambda route, req: route.fulfill(response=route.fetch(url=req.url.replace(f"{U}/api/studio", API))))
for f in (LOG, FEJL, NEDE):
    if os.path.exists(f): os.remove(f)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); studio_route(t)
    t.goto(f"{U}/"); t.wait_for_timeout(2000)
    tjek(t.locator(".hovedmenu a", has_text="Studio").count() == 1, "Studio står i topmenuen")
    t.click(".hovedmenu a:has-text('Studio')"); t.wait_for_timeout(1500)
    tjek("/studio" in t.url and t.locator("h1", has_text="Studio").count() == 1, "Studio åbner")
    tjek(t.locator("[data-felt=initialer]").input_value() == "TM" and t.locator("[data-felt=copyright]").input_value() == "Thomas Mose", "Initialer og copyright er udfyldt fra profilen")
    tjek("ok" in t.locator(".sp-status").get_attribute("class"), "SharePoint-status er grøn")
    # Mangler titel
    t.locator("[data-testid=studio-filer]").set_input_files([billede("havn.jpg", (30, 90, 160))]); t.wait_for_timeout(400)
    t.click("button:has-text('Send til SharePoint')"); t.wait_for_timeout(500)
    tjek(t.locator(".error", has_text="Udfyld både titel og initialer").count() == 1, "Titel skal udfyldes")
    # Send to billeder, det ene fejler
    open(FEJL, "w").write("-org-2.")
    t.locator("[data-testid=studio-filer]").set_input_files([billede("fejl.jpg", (160, 30, 30))]); t.wait_for_timeout(400)
    tjek(t.locator(".studio-kort").count() == 2 and t.locator(".studio-drop img").count() == 1, "To billeder i listen og forhåndsvisning")
    t.fill("[data-felt=titel]", "Julekoncert"); t.fill("[data-felt=noegleord]", "jul, musik"); t.fill("[data-felt=sted]", "Dragør Kirke")
    t.click("button:has-text('Send til SharePoint')"); t.wait_for_timeout(4000)
    st = t.locator(".studio-kort").evaluate_all("l => l.map(e => e.dataset.status)")
    tjek(st == ["faerdig", "fejl"], f"Ét billede er sendt, ét fejler ({st})")
    sp = [x["sti"] for x in mocklog() if x["type"] == "sharepoint"]
    tjek(len(sp) == 2 and all(s.startswith("Studio%20online/Test/") for s in sp) and any("/Original/" in s and s.endswith("-org-1.jpg") for s in sp) and any("/Web/" in s and s.endswith("-web-1.jpg") for s in sp),
         "Original og webversion lander i testmappen i SharePoint")
    tjek(t.locator(".dialog", has_text="Ny serie?").count() == 0, "Ingen 'Ny serie?' når et billede fejler")
    os.remove(FEJL)
    t.click(".studio-kort[data-status=fejl] button:has-text('Prøv igen')"); t.wait_for_timeout(3000)
    tjek(t.locator(".studio-kort[data-status=faerdig]").count() == 2, "Prøv igen sender det fejlede billede")
    tjek(any(x["type"] == "sharepoint" and x["sti"].endswith("-org-2.jpg") for x in mocklog()), "Det andet billede får nummer 2 i samme mappe")
    t.screenshot(path="/tmp/shots/r17-studio.png", full_page=True)
    # Log
    t.click("button[role=tab]:has-text('Log')"); t.wait_for_timeout(1500)
    tjek(t.locator(".studio-log tbody tr").count() == 1 and "Julekoncert" in t.locator(".studio-log tbody").inner_text() and "OK" in t.locator(".studio-log tbody").inner_text(), "Loggen viser partiet uden fejl")
    t.click("nav[aria-label=Loggen] button:has-text('Fejl')"); t.wait_for_timeout(1200)
    tjek(t.locator(".studio-log tbody tr").count() == 0 and t.locator("text=Ingen uløste fejl").count() == 1, "Fejl-fanen er tom efter Prøv igen")
    t.click("nav[aria-label=Loggen] button:has-text('Uploads')"); t.wait_for_timeout(1200)
    t.screenshot(path="/tmp/shots/r17-log.png")
    t.check(".studio-log tbody input[type=checkbox]"); t.click("button:has-text('Slet valgte')"); t.wait_for_timeout(200)
    t.click(".dialog button:has-text('Ja, slet')"); t.wait_for_timeout(1500)
    tjek(t.locator("text=Ingen uploads endnu").count() == 1 and sql("select count(*) from uploads") == "0", "Administrator kan slette i loggen")
    # Billederne bliver stående, når man skifter fane
    t.click("button[role=tab]:has-text('Studio')"); t.wait_for_timeout(300)
    tjek(t.locator(".studio-kort").count() == 2, "Billederne er der stadig efter Log-fanen")
    # SharePoint nede
    open(NEDE, "w").close()
    t.locator("[data-testid=studio-filer]").set_input_files([billede("mole.jpg", (20, 120, 60))]); t.wait_for_timeout(300)
    t.click("button:has-text('Send til SharePoint')"); t.wait_for_timeout(1200)
    tjek(t.locator(".dialog", has_text="Ingen forbindelse til SharePoint").count() == 1, "Advarsel, når SharePoint er nede")
    t.click(".dialog button:has-text('Annullér')"); t.wait_for_timeout(300)
    tjek(t.locator(".studio-kort[data-status=venter]").count() == 1 and "fejl" in t.locator(".sp-status").get_attribute("class"), "Annullér sender intet, og status er rød")
    os.remove(NEDE)
    t.click("button:has-text('Send til SharePoint')"); t.wait_for_timeout(2500)
    tjek(t.locator(".dialog", has_text="Ny serie?").count() == 1, "'Ny serie?' efter et parti uden fejl")
    t.click(".dialog button:has-text('Ny serie')"); t.wait_for_timeout(300)
    tjek(t.locator(".studio-kort").count() == 0 and t.locator("[data-felt=titel]").input_value() == "" and t.locator("[data-felt=initialer]").input_value() == "TM", "Ny serie rydder titel og billeder")

    # Layouter: kan bruge Studio, men ikke slette i loggen eller administrere
    l = ctx(b, LISE, "lise@dragoernyt.dk").new_page(); studio_route(l)
    l.goto(f"{U}/studio"); l.wait_for_timeout(1500)
    tjek(l.locator("h1", has_text="Studio").count() == 1, "Layouter kan åbne Studio")
    l.click("button[role=tab]:has-text('Log')"); l.wait_for_timeout(1200)
    tjek(l.locator(".studio-log tbody tr").count() == 1 and l.locator(".studio-log input[type=checkbox]").count() == 0, "Layouter ser loggen uden slet-mulighed")
    H = lambda uid: {"Authorization": "Bearer " + jwt(uid)}
    tjek(requests.post(f"{API}/api/log/delete", headers=H(LISE), data={"batch_time": "x", "user_id": LISE}).status_code == 403
         and requests.get(f"{API}/api/admin/users", headers=H(LISE)).status_code == 403, "Billedtjenesten afviser layouterens slet og administration")
    sql("insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f9', 'mod@test.dk'); insert into bruger_roller values ('00000000-0000-0000-0000-0000000000f9', 'moderator')")
    tjek(requests.get(f"{API}/api/log/batches", headers=H("00000000-0000-0000-0000-0000000000f9")).status_code == 403, "Moderator må ikke bruge Studio")
    m = ctx(b, "00000000-0000-0000-0000-0000000000f9", "mod@test.dk").new_page()
    m.goto(f"{U}/"); m.wait_for_timeout(1500)
    tjek(m.locator(".hovedmenu a", has_text="Studio").count() == 0, "Moderator ser ikke Studio i menuen")
    tjek(requests.get(f"{API}/api/log/batches").status_code == 401, "Uden login: ingen adgang")

    # Administration: invitér, gensend, ny adgangskode, slet
    t.goto(f"{U}/administration"); t.wait_for_timeout(2000)
    t.click("button:has-text('+ Invitér en kollega')")
    t.fill("[data-testid=invitation] input[type=email]", "tim@dragoer-nyt.dk")
    t.fill("[data-testid=invitation] label:has-text('Fulde navn') input", "Tim Panduro")
    t.fill("[data-testid=invitation] label:has-text('Initialer') input", "tp")
    t.check("[data-testid=invitation] label.chip:has-text('Journalist') input")
    t.click("button:has-text('Send invitation')"); t.wait_for_timeout(2500)
    tim = sql("select id from auth.users where email='tim@dragoer-nyt.dk'")
    tjek(bool(tim) and sql(f"select fulde_navn||'/'||initialer from profiler where id='{tim}'") == "Tim Panduro/TP", "Invitationen opretter brugeren med navn og initialer")
    tjek(sql(f"select string_agg(rolle, ',') from bruger_roller where bruger_id='{tim}'") == "journalist", "Rollen gives med det samme")
    inv = [x for x in mocklog() if x["type"] == "invitation"]
    tjek(len(inv) == 1 and "redirect_to=http" in inv[0]["redirect"], "Invitationen fører tilbage til Deskflow")
    raekke = t.locator("tr", has_text="Tim Panduro")
    tjek(raekke.locator(".maerke", has_text="Afventer").count() == 1, "Ny kollega står som Afventer")
    raekke.locator("button:has-text('Ret og login')").click(); t.wait_for_timeout(300)
    t.click("button:has-text('Gensend invitation')"); t.wait_for_timeout(1500)
    t.click("button:has-text('Send mail om ny adgangskode')"); t.wait_for_timeout(1500)
    tjek(len([x for x in mocklog() if x["type"] == "invitation"]) == 2 and any(x["type"] == "nulstil" and x["email"] == "tim@dragoer-nyt.dk" for x in mocklog()), "Gensend invitation og mail om ny adgangskode")
    t.screenshot(path="/tmp/shots/r17-admin.png", full_page=True)
    t.click("button:has-text('Slet bruger')"); t.wait_for_timeout(200)
    t.click(".dialog button:has-text('Ja, slet brugeren')"); t.wait_for_timeout(2500)
    tjek(sql("select count(*) from auth.users where email='tim@dragoer-nyt.dk'") == "0" and t.locator("tr", has_text="Tim Panduro").count() == 0, "En ny bruger kan slettes")
    t.locator("tr", has_text="Mikael Sonne").locator("button:has-text('Ret og login')").click(); t.wait_for_timeout(300)
    t.click("button:has-text('Slet bruger')"); t.click(".dialog button:has-text('Ja, slet brugeren')"); t.wait_for_timeout(2500)
    tjek(sql(f"select count(*) from auth.users where id='{MIKAEL}'") == "1" and t.locator(".gembar, .error, [role=alert]", has_text="slå brugeren fra").count() >= 1, "En bruger med data i Deskflow slettes ikke, og der står hvorfor")

    # Ny adgangskode efter et link i en mail
    n = ctx(b, THOMAS, "thomas@dragoernyt.dk")
    n.add_init_script("sessionStorage.setItem('deskflow-ny-adgangskode', 'invite')")
    opdateret = []
    n.route("https://mock.supabase.co/auth/v1/user**", lambda route, req: (opdateret.append(req.method), route.fulfill(status=200, json={"id": THOMAS, "email": "thomas@dragoernyt.dk", "aud": "authenticated"})))
    np_ = n.new_page(); np_.goto(f"{U}/"); np_.wait_for_timeout(1500)
    tjek(np_.locator("h1", has_text="Velkommen til Deskflow").count() == 1, "Invitationslinket viser 'Vælg adgangskode'")
    np_.fill("input[autocomplete=new-password] >> nth=0", "kort"); np_.fill("input[autocomplete=new-password] >> nth=1", "kort")
    np_.click("button:has-text('Gem og fortsæt')"); np_.wait_for_timeout(300)
    tjek(np_.locator(".error", has_text="mindst 8 tegn").count() == 1, "For kort adgangskode afvises")
    np_.fill("input[autocomplete=new-password] >> nth=0", "LangeAdgang2026"); np_.fill("input[autocomplete=new-password] >> nth=1", "LangeAdgang2027")
    np_.click("button:has-text('Gem og fortsæt')"); np_.wait_for_timeout(300)
    tjek(np_.locator(".error", has_text="ikke ens").count() == 1, "Forskellige adgangskoder afvises")
    np_.screenshot(path="/tmp/shots/r17-ny-kode.png")
    np_.fill("input[autocomplete=new-password] >> nth=1", "LangeAdgang2026")
    np_.click("button:has-text('Gem og fortsæt')"); np_.wait_for_timeout(3000)
    tjek("PUT" in opdateret and np_.locator(".hovedmenu").count() >= 1 and np_.locator("h1", has_text="Velkommen").count() == 0, "Adgangskoden gemmes, og man lander på forsiden")

    # Glemt adgangskode på loginsiden
    lp = b.new_page(); glemt = []
    lp.route("https://mock.supabase.co/**", lambda route, req: (glemt.append(req.url), route.fulfill(status=200, json={})))
    lp.goto(f"{U}/"); lp.wait_for_timeout(1500)
    lp.click("button:has-text('Glemt adgangskode?')"); lp.wait_for_timeout(200)
    tjek(lp.locator(".error", has_text="Skriv din e-mail").count() == 1, "Glemt adgangskode kræver e-mail")
    lp.fill("input[type=email]", "thomas@dragoernyt.dk"); lp.click("button:has-text('Glemt adgangskode?')"); lp.wait_for_timeout(800)
    tjek(any("/auth/v1/recover" in u for u in glemt) and lp.locator(".ok-boks", has_text="sendt en mail").count() == 1, "Glemt adgangskode sender en mail")
    lp2 = b.new_page(); lp2.route("https://mock.supabase.co/**", lambda route, req: route.fulfill(status=200, json={}))
    lp2.goto(f"{U}/#error=access_denied&error_code=otp_expired&error_description=x"); lp2.wait_for_timeout(1200)
    tjek(lp2.locator(".error", has_text="udløbet").count() == 1, "Et udløbet link forklares på loginsiden")

    # Mobil
    mob = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page(); studio_route(mob)
    mob.goto(f"{U}/studio"); mob.wait_for_timeout(1500)
    mob.locator("[data-testid=studio-filer]").set_input_files([billede("a.jpg", (90, 90, 160)), billede("b.jpg", (160, 90, 90))]); mob.wait_for_timeout(500)
    tjek(mob.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Mobil: Studio uden vandret rulning")
    mob.screenshot(path="/tmp/shots/r17-mobil.png", full_page=True)
    b.close()
print("FEJL:", fejl or "ingen")
