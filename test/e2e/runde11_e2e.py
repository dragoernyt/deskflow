# Ende-til-ende-test: trin 7, fakturering til e-conomic (mod en efterligning af e-conomic).
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
import os, json as _json, datetime as dt
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"
subprocess.run("pkill -f '[m]ock_economic.mjs'; pkill -f '[s]erver/api.mjs'", shell=True)
subprocess.Popen(["node", "test/e2e/mock_economic.mjs"], start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
env = dict(os.environ, PORT="8787", SUPABASE_REST="http://localhost:3001", ECONOMIC_URL="http://127.0.0.1:8799", ECONOMIC_APP_SECRET="test", ECONOMIC_GRANT="test")
subprocess.Popen(["node", "server/api.mjs"], env=env, start_new_session=True, stdout=open("/tmp/api.log", "w"), stderr=subprocess.STDOUT)
import time; time.sleep(1.5)

sql("insert into priser (placering_id, mm_pris, gyldig_fra) select id, 4.50, '2020-01-01' from placeringer where navn = 'Fri placering'")
PUB = sql("select id from publikationer where navn='Dragør Nyt'"); FRI = sql("select id from placeringer where navn='Fri placering'")
D = (dt.date.today() - dt.timedelta(days=3)).isoformat()
sql(f"insert into udgaver (publikation_id, udgivelsesdato) values ('{PUB}', '{D}') on conflict do nothing")
UDG = sql(f"select id from udgaver where publikation_id='{PUB}' and udgivelsesdato='{D}'")
K1 = sql("select id from kunder where kundenummer=10001"); K2 = sql("select id from kunder where kundenummer=10002")
def aftale(k, titel, s, h):
    a = sql(f"insert into aftaler (kunde_id, publikation_id, titel, fra_dato, til_dato, spalter, hoejde_mm, placering_id) values ('{k}', '{PUB}', '{titel}', '{D}', '{D}', {s}, {h}, '{FRI}') returning id").splitlines()[0]
    sql(f"insert into indrykninger (aftale_id, udgave_id, spalter, hoejde_mm, placering_id, sidenummer) values ('{a}', '{UDG}', {s}, {h}, '{FRI}', 5)")
    return a
A1 = aftale(K1, "Blomster", 2, 200); A2 = aftale(K2, "Brød", 2, 125)
sql(f"insert into kunde_rabatter (kunde_id, procent, gyldig_fra, betegnelse) values ('{K2}', 10, '2020-01-01', 'Test')")
def log(): return [_json.loads(l) for l in open("/tmp/mock_economic.log") if l.strip()]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    def side(uid, email):
        pg = ctx(b, uid, email).new_page(); pg.on("dialog", lambda d: d.accept())
        pg.route(f"{U}/api/**", lambda route, req: route.fulfill(response=route.fetch(url=req.url.replace(U, "http://127.0.0.1:8787"))))
        return pg
    t = side(THOMAS, "thomas@dragoernyt.dk")
    # Omdøbte menupunkter
    t.goto(f"{U}/backbone/kunder"); t.wait_for_timeout(1200)
    tjek(t.locator(".undermenu a", has_text="Onlineannoncer").count() == 1 and t.locator(".undermenu a", has_text="SoMe-annoncer").count() == 1, "Menuen: Onlineannoncer og SoMe-annoncer")
    tjek(t.locator(".undermenu a", has_text="Grafikerliste").count() == 0 and t.locator(".undermenu a", has_text="Rettighedsskema").count() == 0, "De gamle navne er væk")
    # Indstillinger → e-conomic: test forbindelsen
    t.goto(f"{U}/indstillinger/economic"); t.wait_for_timeout(1200)
    t.click("button:has-text('Test forbindelsen')"); t.wait_for_timeout(1200)
    tjek(t.locator(".ok-boks", has_text="Testfirma (mock)").count() == 1, "Test forbindelsen viser aftalen og layouts")
    # Lav kladder
    t.goto(f"{U}/backbone/fakturering"); t.wait_for_timeout(1500)
    t.fill("label:has-text('Fra') input", (dt.date.today() - dt.timedelta(days=10)).isoformat())
    t.fill("label:has-text('Til') input", dt.date.today().isoformat())
    t.click("button:has-text('Lav fakturakladder')"); t.wait_for_timeout(1500)
    tjek(t.locator(".ok-boks", has_text="2 kladder er lavet").count() == 1, "To kladder lavet")
    t.locator("tbody tr", has_text="Bageriet").locator("button.btn-link").first.click(); t.wait_for_timeout(500)
    linje = t.locator(".fakturalinjer").inner_text()
    tjek("Dragør Nyt uge" in linje and "2 × 125 mm · side 5 (Fri placering)" in linje and "10 %" in linje and "1.012,50" in linje, f"Linjen: medie, uge, størrelse, side, pris og rabat ({linje!r})")
    t.screenshot(path="/tmp/shots/r11-fakturering.png", full_page=True)
    # Send alle
    t.click("button:has-text('Send alle klar')"); t.wait_for_timeout(2500)
    tjek(t.locator(".ok-boks", has_text="2 sendt til e-conomic").count() == 1, "Begge sendt")
    kald = log()
    nye_kunder = [k for k in kald if k["m"] == "POST" and k["u"] == "/customers"]
    tjek(len(nye_kunder) == 1 and nye_kunder[0]["body"]["customerNumber"] == 10002, "Bageriet (10002) oprettet i e-conomic med samme kundenummer")
    kl = [k["body"] for k in kald if k["m"] == "POST" and k["u"] == "/invoices/drafts"]
    brod = next(k for k in kl if k["customer"]["customerNumber"] == 10002)
    tjek(brod["lines"][0]["unitNetPrice"] == 1125 and brod["lines"][0]["discountPercentage"] == 10 and brod["references"]["other"].startswith("DF-"), "Kladden: stykpris 1.125, rabat 10 %, fast nøgle")
    tjek(brod["date"] == dt.date.today().isoformat() and brod["layout"]["layoutNumber"] == 19, "Fakturadato = sidste dag i perioden, layout fra indstillinger")
    tjek(sql("select count(*) from faktura_kladder where status='sendt' and economic_nr is not null") == "2", "Kladderne er markeret sendt med nummer")
    # Genafsendelse giver ingen dublet
    sql("update faktura_kladder set status='fejl' where modtager_kunde_id = (select id from kunder where kundenummer=10001)")
    t.reload(); t.wait_for_timeout(1200)
    t.fill("label:has-text('Fra') input", (dt.date.today() - dt.timedelta(days=10)).isoformat())
    t.fill("label:has-text('Til') input", dt.date.today().isoformat())
    t.click("button:has-text('Send alle klar')"); t.wait_for_timeout(2000)
    tjek(len([k for k in log() if k["m"] == "POST" and k["u"] == "/invoices/drafts"]) == 2, "Genafsendelse finder kladden i e-conomic og laver ingen dublet")
    # Ny kørsel: intet nyt
    t.click("button:has-text('Lav fakturakladder')"); t.wait_for_timeout(1200)
    tjek(t.locator(".ok-boks", has_text="intet nyt").count() == 1, "Det, der er faktureret, kommer ikke med igen")
    # Automatisk oprettelse slået fra → fejl med forklaring
    sql("update indstillinger set vaerdi = jsonb_set(vaerdi, '{opret_kunder}', 'false') where noegle='economic'")
    A3 = aftale(K1, "Ny kunde?", 1, 50)
    sql(f"update aftaler set kunde_id = (select id from kunder where kundenummer=10003) where id='{A3}'")
    t.click("button:has-text('Lav fakturakladder')"); t.wait_for_timeout(1500)
    t.click("button:has-text('Send alle klar')"); t.wait_for_timeout(2000)
    tjek(t.locator("tbody tr.raekke-roed", has_text="findes ikke i e-conomic").count() == 1, "Slået fra: kladden får fejl, og kunden skal oprettes i e-conomic")
    # Kundekortet: ubetalte fakturaer
    t.goto(f"{U}/backbone/kunder/{K1}?fane=fakturering"); t.wait_for_timeout(1800)
    if t.locator(".ubetalte").count() == 0:
        t.click("text=Fakturering"); t.wait_for_timeout(1200)
    tjek(t.locator(".ubetalte", has_text="2.250,00").count() == 1, "Kundekortet viser ubetalte fakturaer fra e-conomic")
    # Sælger (ikke admin) har ikke Fakturering
    m = side(MIKAEL, "mikael@dragoernyt.dk")
    m.goto(f"{U}/backbone/kunder"); m.wait_for_timeout(1200)
    tjek(m.locator(".undermenu a", has_text="Fakturering").count() == 0, "Sælger har ikke Fakturering")
    b.close()
subprocess.run("pkill -f '[m]ock_economic.mjs'; pkill -f '[s]erver/api.mjs'", shell=True)
