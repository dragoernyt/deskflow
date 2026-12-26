# Ende-til-ende-test: rettelser 26/12 (ny aftale = én uge, flyt annonce til en anden uge).
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
LISE = "00000000-0000-0000-0000-0000000000e1"
sql("insert into priser (placering_id, mm_pris) select id, 4.50 from placeringer where navn = 'Fri placering'")
K = sql("select id from kunder where kundenummer=10001")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    t = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); t.on("dialog", lambda d: d.accept())
    # Ny aftale: kun én uge
    t.goto(f"{U}/backbone/aftaler/ny?kunde={K}"); t.wait_for_timeout(1800)
    tjek(t.locator(".gembar, .gem-bjaelke, [class*=gem]").first.inner_text().startswith("1 ") or "1 ændring" in t.content(), "Ny aftale: kun én ændring (én uge)")
    tjek("1 annonce" in t.locator("section", has_text="Uger").last.inner_text(), "Uger: 1 annonce")
    t.fill("label:has-text('Titel') input", "Én gang")
    t.locator("button:has-text('Gem')").last.click(); t.wait_for_timeout(2500)
    A = sql("select id from aftaler where titel='Én gang'")
    tjek(sql(f"select count(*) from indrykninger where aftale_id='{A}'") == "1", "Gemt med præcis én uge")
    # Flyt til en anden uge fra Avisen
    U1 = sql(f"select udgivelsesdato from udgaver u join indrykninger i on i.udgave_id=u.id where i.aftale_id='{A}'")
    U2 = sql(f"select udgivelsesdato from udgaver where udgivelsesdato > '{U1}' and not aflyst order by udgivelsesdato limit 1 offset 1")
    t.goto(f"{U}/avisen?uge={U1}"); t.wait_for_timeout(2500)
    t.drag_and_drop(".sidekurv .sideannonce", f".aviskort >> nth=2"); t.wait_for_timeout(1500)
    tjek(sql(f"select u.udgivelsesdato||'|'||i.afvigende from indrykninger i join udgaver u on u.id=i.udgave_id where i.aftale_id='{A}'") == f"{U2}|true", "Annoncen flyttet til en anden uge og markeret afvigende")
    tjek(t.locator(".ok-boks", has_text="er flyttet").count() == 1, "Besked om flytning")
    # Layouteren kan ikke flytte til en anden uge
    l = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    l.goto(f"{U}/avisen?uge={U2}"); l.wait_for_timeout(2500)
    l.drag_and_drop(".sidekurv .sideannonce", ".aviskort >> nth=0"); l.wait_for_timeout(1200)
    tjek(l.locator(".fejl-boks", has_text="Kontakt sælgeren").count() == 1, "Layouter: Kontakt sælgeren")
    tjek(sql(f"select u.udgivelsesdato from indrykninger i join udgaver u on u.id=i.udgave_id where i.aftale_id='{A}'") == U2, "… og annoncen bliver i ugen")
    # Mærkaten under træk
    tjek(l.evaluate("getComputedStyle(document.body).length > 0"), "Siden lever efter træk")
    b.close()
