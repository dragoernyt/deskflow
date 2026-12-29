# Ende-til-ende-test: logo i topmenu og på login, app- og fane-ikoner (A4).
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
import json, urllib.request
U = "http://localhost:4173"
def hent(sti):
    with urllib.request.urlopen(U + sti) as r: return r.status, r.read()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    # Login-siden (ikke logget ind)
    lp = b.new_page(); lp.goto(f"{U}/"); lp.wait_for_timeout(2000)
    tjek(lp.locator(".login-logo img").count() == 1 and lp.evaluate("document.querySelector('.login-logo img').naturalWidth > 0"), "Loginsiden viser Dragør Nyt-logoet")
    lp.screenshot(path="/tmp/shots/r16-login.png")
    # Topmenu i mørk og lys tilstand
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page()
    t.goto(f"{U}/"); t.wait_for_timeout(2500)
    tjek(t.evaluate("document.querySelector('.topbar .logo-plade img').naturalWidth > 0"), "Logoet vises i topmenuen")
    tjek(t.locator(".topbar .brand-navn").inner_text() == "Deskflow", "Ved siden af står Deskflow")
    for tema in ("moerk", "lys"):
        t.evaluate(f"document.documentElement.dataset.tema = '{'mørk' if tema=='moerk' else 'lys'}'"); t.wait_for_timeout(200)
        bg = t.evaluate("getComputedStyle(document.querySelector('.logo-plade')).backgroundColor")
        tjek(bg == "rgb(255, 255, 255)", f"Hvid plade bag logoet ({tema}: {bg})")
        t.screenshot(path=f"/tmp/shots/r16-topmenu-{tema}.png", clip={"x": 0, "y": 0, "width": 1280, "height": 70})
    t.click(".topbar .brand"); t.wait_for_timeout(800)
    tjek(t.url.rstrip("/") == U, "Logoet fører til forsiden")
    # Ikoner
    html = hent("/")[1].decode()
    tjek('href="/ikon-test-180.png"' in html and 'href="/ikon-test-32.png"' in html, "Test-versionen bruger TEST-ikonerne")
    m = json.loads(hent("/manifest.webmanifest")[1])
    tjek([i["src"] for i in m["icons"]] == ["/ikon-test-192.png", "/ikon-test-512.png"] and m["name"] == "Deskflow TEST", "Manifestet peger på TEST-ikonerne")
    tjek(all(hent(f"/{n}-{s}.png")[0] == 200 for n in ("ikon", "ikon-test") for s in (32, 180, 192, 512)), "Alle ikoner findes (test og rigtig)")
    # Mobil
    mob = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=390, h=844, mobile=True).new_page()
    mob.goto(f"{U}/"); mob.wait_for_timeout(2000)
    tjek(mob.locator(".topbar .brand .logo-plade img").is_visible() and mob.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Mobil: logoet vises uden vandret rulning")
    mob.screenshot(path="/tmp/shots/r16-mobil.png", clip={"x": 0, "y": 0, "width": 390, "height": 70})
    b.close()
