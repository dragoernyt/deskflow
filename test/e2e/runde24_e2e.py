# Ende-til-ende-test: flag til sig selv, flag øverst på dashboardet, genveje for journalister.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk", w=1400, h=1000).new_page()
    sql("update indstillinger set vaerdi = vaerdi || '{\"cms_url\": \"https://www.dragoernyt.dk/admin\"}' where noegle = 'byline'")
    uge1 = sql("select id from udgaver where udgivelsesdato = '2027-01-06'")
    pub = sql("select id from publikationer where kode = 'dragoer-nyt'")
    tid = sql(f"insert into tekster (publikation_id, titel, udgave_id, journalist_id) values ('{pub}', 'Min egen', '{uge1}', '{THOMAS}') returning id").splitlines()[0]
    t.goto(f"{U}/"); t.wait_for_timeout(2500)
    tjek(t.locator("[data-testid=mine-flag-boks]").count() == 0, "Ingen flagboks, når der ingen flag er")
    # Genveje
    g = t.locator("[data-testid=genveje]")
    for navn in ["+ Ny tekst", "Mine tekster", "Næste avis i Byline", "Studio (billeder)", "Til hjemmesiden", "Registrér arbejdstid"]:
        tjek(g.locator("a", has_text=navn).count() == 1, f"Genvej: {navn}")
    # Flag til mig selv
    t.goto(f"{U}/byline?avis={uge1}"); t.wait_for_timeout(2000)
    t.locator("tr[data-tekst]", has=t.locator("input[value='Min egen']")).locator("[data-testid=aabn-tekst]").click(); t.wait_for_timeout(600)
    k = t.locator(".tekstkort")
    k.locator("textarea[aria-label='Ny kommentar']").fill("Ring til kommunen")
    k.locator("label:has-text('Direkte kommentar') input").check()
    k.locator(".direkte-valg button:has-text('Thomas Mose')").click()
    k.locator("button:has-text('Send med flag')").click(); t.wait_for_timeout(1000)
    tjek(sql(f"select count(*) from tekst_flag where tekst_id = '{tid}' and modtager_id = '{THOMAS}' and loest is null") == "1", "Direkte kommentar til mig selv giver et flag")
    k.locator("button:has-text('Luk')").first.click()
    t.goto(f"{U}/"); t.wait_for_timeout(2500)
    fb = t.locator("[data-testid=mine-flag-boks]")
    tjek(fb.count() == 1 and "Ring til kommunen" in fb.inner_text() and "1 flag til dig" in fb.inner_text(), "Flaget står øverst på dashboardet")
    y_flag = fb.bounding_box()["y"]; y_boks = t.locator(".forside-spalte").first.bounding_box()["y"]
    tjek(y_flag < y_boks, "Flagboksen står over alle andre bokse")
    t.screenshot(path="/tmp/shots/r24-dashboard.png")
    fb.locator("button:has-text('Løst')").click(); t.wait_for_timeout(1000)
    tjek(t.locator("[data-testid=mine-flag-boks]").count() == 0, "Løst: boksen forsvinder")
    # Genvejene virker
    t.click("[data-testid=genveje] a:has-text('Mine tekster')"); t.wait_for_timeout(2000)
    tjek(t.locator(".byline-filtre select[aria-label=Journalist]").input_value() == THOMAS and t.locator("tr[data-tekst]", has=t.locator("input[value='Min egen']")).count() == 1, "Mine tekster: Byline filtreret på mig")
    foer = sql("select count(*) from tekster")
    t.goto(f"{U}/"); t.wait_for_timeout(2000)
    t.click("[data-testid=genveje] a:has-text('+ Ny tekst')"); t.wait_for_timeout(2500)
    tjek(int(sql("select count(*) from tekster")) == int(foer) + 1 and "ny=1" not in t.url and sql("select udgave_id is null from tekster order by oprettet desc limit 1") == "t", "+ Ny tekst opretter en tekst i tekstbanken")
    b.close()
print("FEJL:", fejl or "ingen")
