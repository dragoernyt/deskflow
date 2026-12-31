# Ende-til-ende-test af trin 5: status, flag, rykker, ordrebekræftelse, ansvarlig, ferie og mailtekster.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"

sql("insert into priser (placering_id, mm_pris) select id, 4.50 from placeringer where navn = 'Fri placering'")
PUB = sql("select id from publikationer where navn='Dragør Nyt'")
FRI = sql("select id from placeringer where navn='Fri placering'")
UDG = sql("select string_agg(id::text, ',' order by udgivelsesdato) from (select id, udgivelsesdato from udgaver where udgivelsesdato > current_date and not aflyst order by udgivelsesdato limit 3) x").split(",")
sql(f"update udgaver set deadline_afvigende = now() + interval '12 hours' where id = '{UDG[0]}'")
FOERSTE = sql(f"select udgivelsesdato from udgaver where id='{UDG[0]}'")
K2 = sql("select id from kunder where kundenummer=10002")
sql(f"insert into kontaktpersoner (kunde_id, navn, email, faar_rykkere, tone) values ('{K2}', 'Maria Bager', 'maria@example.dk', true, 'venlig')")
A = sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id)
  values ('{K2}', '{PUB}', 'Brød', 'loebende', '{FOERSTE}', 2, 100, '{FRI}') returning id""").splitlines()[0]
for i, u in enumerate(UDG):
    sql(f"insert into indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id) values ('{A}', '{u}', {i+1}, 2, 100, '{FRI}')")
ORDRE = sql(f"select ordrenummer from aftaler where id='{A}'")
def status1(): return sql(f"select status from indrykninger where aftale_id='{A}' and loebenummer=1")
def r_ikoner(side): return side.locator("tbody tr", has_text="Bageriet").first.locator(".sikon").count()
def vaelg(side, omraade, navn):
    omraade.locator("button[aria-label^='Status:']").first.click(); side.wait_for_timeout(250)
    side.locator(".statusmenu button", has_text=navn).click(); side.wait_for_timeout(900)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); pg.on("dialog", lambda d: d.accept())

    # ── Uge-visningen som annonceoversigt
    pg.goto(f"{U}/backbone/aftaler"); pg.wait_for_timeout(1500)
    pg.click("button[role=tab]:has-text('Uge')"); pg.wait_for_timeout(1500)
    tjek("Status" in pg.text_content("thead") and "Aftalestatus" not in pg.text_content("thead") and r_ikoner(pg) == 2, "Uge har kolonnen Status med to ikoner")
    r = pg.locator("tbody tr", has_text="Bageriet").first
    tjek(r.locator("button[aria-label^='Status:']").get_attribute("aria-label").startswith("Status: Mangler materiale"), "Ny annonce: Mangler materiale")
    tjek(r.locator("button[aria-label^='Status:']").get_attribute("data-tip") == "Mangler materiale", "Hover viser statusnavnet")
    tjek(r.locator(".sikon-tekst").inner_text() == "Mangler", "Kort tekst ved ikonet")
    tjek(r.locator(".materialeflag.gul").count() == 1, "Gult flag 12 timer før deadline")
    tjek(pg.locator(".deadline-maerke").count() >= 1 and "Deadline" in pg.locator(".deadline-maerke").first.inner_text(), "Deadline vises i ugebjælken")
    pg.screenshot(path="/tmp/shots/t5-uge.png")
    r.locator("button[aria-label^='Status:']").click(); pg.wait_for_timeout(250)
    tjek(pg.locator(".statusmenu button").count() == 6 and pg.locator(".statusmenu button.valgt").inner_text().endswith("Mangler materiale"), "Menuen viser de seks statusser, den nuværende fremhævet")
    pg.mouse.click(640, 800); pg.wait_for_timeout(250)
    tjek(pg.locator(".statusmenu").count() == 0 and status1() == "mangler_materiale", "Tryk ved siden af lukker uden ændring")
    vaelg(pg, r, "Materiale modtaget")
    tjek(status1() == "materiale_modtaget" and r.locator(".materialeflag").count() == 0, "Status gemt med det samme, flaget forsvinder")
    vaelg(pg, r, "Mangler materiale")

    # ── Rykker
    r.locator("button:has-text('Send rykker')").click(); pg.wait_for_timeout(1200)
    dlg = pg.locator(".mailvindue")
    tjek(dlg.locator(".chip.valgt", has_text="Maria Bager").count() == 1, "Rykkeren går til den, der får rykkere")
    tjek(dlg.locator("textarea").input_value().startswith("Hej Maria"), "Venlig tone: Hej Maria")
    tjek("70" in dlg.locator("textarea").input_value() and "2 × 100 mm" in dlg.locator("textarea").input_value(), "Annoncen står i teksten")
    dlg.locator("label.chip", has_text="Formel").click(); pg.wait_for_timeout(300)
    tjek(dlg.locator("textarea").input_value().startswith("Kære Maria"), "Formel tone: Kære Maria")
    href = dlg.locator("a:has-text('Åbn i mailprogram')").get_attribute("href")
    tjek(href.startswith("mailto:maria%40example.dk?subject=") and "body=K%C3%A6re%20Maria" in href, "Mail-linket har modtager, emne og tekst")
    pg.screenshot(path="/tmp/shots/t5-rykker.png")
    dlg.locator("a:has-text('Åbn i mailprogram')").evaluate("a => { a.removeAttribute('href'); a.click(); }"); pg.wait_for_timeout(600)
    tjek(dlg.locator("text=Har du sendt mailen?").count() == 1, "Spørger om mailen blev sendt")
    dlg.locator("button:has-text('Ja, den er sendt')").click(); pg.wait_for_timeout(1200)
    tjek(status1() == "kunde_rykket", "Status skiftede til Kunde rykket")
    tjek(sql(f"select count(*) from sendte_mails where kunde_id='{K2}' and type='rykker' and skabelon='rykker_formel'") == "1", "Rykkeren er logget")
    tjek(sql(f"select count(*) from kunde_journal where kunde_id='{K2}' and tekst like '✉ Rykker sendt til maria@example.dk%'") == "1", "Rykkeren står i journalen")
    # Anden rykker samme dag → advarsel
    pg.locator("tbody tr", has_text="Bageriet").first.locator("button:has-text('Send rykker')").click(); pg.wait_for_timeout(1200)
    tjek("allerede rykket" in pg.locator(".mailvindue").inner_text(), "Advarsel: allerede rykket i dag")
    pg.locator(".mailvindue button:has-text('Annuller')").click()

    # ── Forsiden: flag til den ansvarlige
    pg.goto(f"{U}/"); pg.wait_for_timeout(1500)
    fb = pg.locator("section[aria-label=Materialeflag]")
    tjek("0 til dig" in fb.inner_text(), "Thomas: ingen flag til ham (Mikael er sælger)")
    fb.locator("text=Vis alle").click(); pg.wait_for_timeout(200)
    tjek(fb.locator("li", has_text="Bageriet").count() == 1, "Vis alle: Bageriets flag")
    mp = ctx(b, MIKAEL, "mikael@dragoernyt.dk").new_page()
    mp.goto(f"{U}/"); mp.wait_for_timeout(1500)
    tjek(mp.locator("section[aria-label=Materialeflag] li", has_text="Bageriet").count() == 1, "Mikael ser flaget som sælger")
    # Ansvaret overføres til Thomas
    pg.goto(f"{U}/backbone/kunder/{K2}?fane=stamdata"); pg.wait_for_timeout(1500)
    pg.select_option("select[aria-label=Ansvarlig]", label="Thomas Mose"); pg.click("button:has-text('Gem')"); pg.wait_for_timeout(1500)
    tjek(sql(f"select ansvarlig_id from kunder where id='{K2}'") == THOMAS, "Ansvarlig gemt")
    pg.goto(f"{U}/"); pg.wait_for_timeout(1500)
    tjek("1 til dig" in pg.locator("section[aria-label=Materialeflag]").inner_text(), "Thomas får flaget som ansvarlig")
    pg.screenshot(path="/tmp/shots/t5-forside.png")

    # ── Ferie med stedfortræder
    pg.goto(f"{U}/profil"); pg.wait_for_timeout(1200)
    pg.click("text=+ Ny periode")
    pg.select_option("select[aria-label=Stedfortræder]", label="Mikael Sonne")
    pg.fill("input[aria-label='Til og med']", sql("select (current_date + 7)::text"))
    pg.click("button:has-text('Gem periode')"); pg.wait_for_timeout(1000)
    tjek(sql(f"select flag_modtager('{K2}')") == MIKAEL, "I ferien går flaget til Mikael")
    tjek("Dine flag går til Mikael Sonne" in pg.locator("section[aria-label='Ferie og fridage']").inner_text(), "Profilen viser ferien og stedfortræderen")
    pg.screenshot(path="/tmp/shots/t5-ferie.png", full_page=True)

    # ── Ordrebekræftelse
    pg.goto(f"{U}/backbone/aftaler/{A}"); pg.wait_for_timeout(1800)
    tjek(pg.locator("table.uger thead").text_content().count("Status") == 1, "Aftalens ugetabel har status")
    pg.click("button:has-text('Send ordrebekræftelse')"); pg.wait_for_timeout(1200)
    dlg = pg.locator(".mailvindue")
    t = dlg.locator("textarea").input_value()
    tjek(f"Ordre {ORDRE}" in t and "kr." in t and t.startswith("Hej Maria"), "Ordrebekræftelse med uger og priser")
    tjek("· Hver uge fra uge 1 (" in t and "– løbende: 2 × 100 mm" in t and "pr. annonce" in t and "· Uge 2" not in t, "Løbende aftale står som én linje")
    dlg.locator("text=Uden pris").click(); pg.wait_for_timeout(300)
    tjek("kr." not in dlg.locator("textarea").input_value(), "Uden pris fjerner priserne")
    tjek(dlg.locator("text=Tone").count() == 0, "Ordrebekræftelse har kun én tone")
    pg.screenshot(path="/tmp/shots/t5-ordre.png")
    dlg.locator("a:has-text('Åbn i mailprogram')").evaluate("a => { a.removeAttribute('href'); a.click(); }"); pg.wait_for_timeout(600)
    dlg.locator("button:has-text('Ja, den er sendt')").click(); pg.wait_for_timeout(1200)
    tjek(sql(f"select count(*) from kunde_journal where kunde_id='{K2}' and tekst like '✉ Ordrebekræftelse sendt%'") == "1", "Ordrebekræftelsen står i journalen")

    # ── Link fra aftalens uge til Uge-visningen
    uge3 = sql(f"select u.udgivelsesdato from indrykninger i join udgaver u on u.id=i.udgave_id where i.aftale_id='{A}' and i.loebenummer=3")
    pg.locator(f"a.ugelink[href='/backbone/aftaler?uge={uge3}']").click(); pg.wait_for_timeout(1800)
    tjek(pg.locator(".uge-titel .uge").inner_text().strip() == sql(f"select to_char(date '{uge3}', 'IW') || right(to_char(date '{uge3}', 'IYYY'), 2)") and "uge=" not in pg.url, "Uge-linket åbner Uge-visningen i den rigtige uge")
    tjek(pg.locator("tbody tr", has_text="Bageriet").count() == 1, "Annoncerne i ugen vises")
    pg.goto(f"{U}/backbone/aftaler/{A}"); pg.wait_for_timeout(1800)

    # ── Status i aftalens ugetabel gemmes med Gem
    vaelg(pg, pg.locator("table.uger tbody tr").filter(has=pg.locator("button[aria-label^='Status:']")).nth(1), "Korrektur sendt")
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(1800)
    tjek(sql(f"select status from indrykninger where aftale_id='{A}' and loebenummer=2") == "korrektur_sendt", "Status rettet på aftalen")

    # ── Nye mønstre og Gem-bjælken over tabellen
    pg.goto(f"{U}/backbone/aftaler/ny?kunde={K2}"); pg.wait_for_timeout(1800)
    pg.locator("select[aria-label='Til: uge']").select_option("")
    pg.locator("label:has-text('Hvilke uger') select").select_option(label="Første uge i måneden"); pg.wait_for_timeout(400)
    datoer = sql("select count(*) from udgaver u join publikationer p on p.id=u.publikation_id where p.kode='dragoer-nyt' and not u.aflyst and extract(day from u.udgivelsesdato) <= 7 and u.udgivelsesdato >= (select min(udgivelsesdato) from udgaver where udgivelsesdato > current_date)")
    tjek(str(pg.locator("table.uger tbody tr.ny").count()) == datoer, f"Første uge i måneden ({datoer} uger)")
    pg.locator("label:has-text('Hvilke uger') select").select_option(label="Første og sidste uge i måneden"); pg.wait_for_timeout(400)
    tjek(pg.locator("table.uger tbody tr.ny").count() > int(datoer), "Første og sidste uge giver flere uger")
    pg.mouse.wheel(0, 2500); pg.wait_for_timeout(400)
    gb = pg.locator(".gembar").bounding_box()
    tjek(pg.evaluate(f"document.elementFromPoint({gb['x'] + gb['width'] - 40}, {gb['y'] + gb['height'] / 2}).closest('.gembar') !== null"), "Gem-bjælken ligger øverst, ikke under tabellens overskrift")
    pg.screenshot(path="/tmp/shots/t5-gembar.png")
    pg.click("text=Fortryd"); pg.wait_for_timeout(300)

    # ── Mailtekster
    pg.goto(f"{U}/indstillinger/mailtekster"); pg.wait_for_timeout(1200)
    pg.locator("section[aria-label='Rykker – venlig'] input").fill("Hej fra Dragør Nyt – uge {uge}")
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(1200)
    tjek(sql("select emne from mailskabeloner where noegle='rykker_venlig'") == "Hej fra Dragør Nyt – uge {uge}", "Mailtekst rettet")

    # ── Layouter retter status
    lp = ctx(b, LISE, "lise@dragoernyt.dk").new_page()
    lp.goto(f"{U}/backbone/aftaler"); lp.wait_for_timeout(1500); lp.click("button[role=tab]:has-text('Uge')"); lp.wait_for_timeout(1500)
    vaelg(lp, lp.locator("tbody tr", has_text="Bageriet").first, "Egen korrektur")
    tjek(status1() == "egen_korrektur", "Layouteren kan rette status")
    lp.locator("tbody tr", has_text="Bageriet").first.locator("button[aria-label^='Annoncetype:']").click(); lp.wait_for_timeout(250)
    tjek(lp.locator(".statusmenu button").count() == 3 and "Færdigt materiale" in lp.locator(".statusmenu").inner_text(), "Typemenu med tre typer")
    lp.locator(".statusmenu button", has_text="Gentager").click(); lp.wait_for_timeout(900)
    tjek(sql(f"select annoncetype || ' ' || status from indrykninger where aftale_id='{A}' and loebenummer=1") == "gentager kunde_godkendt", "Gentager giver automatisk Kunde godkendt")
    tjek(lp.locator("tbody tr", has_text="Bageriet").first.locator(".materialeflag").count() == 0, "Gentagende annonce har intet flag")
    vaelg(lp, lp.locator("tbody tr", has_text="Bageriet").first, "Mangler materiale")
    tjek(sql(f"select annoncetype || ' ' || status from indrykninger where aftale_id='{A}' and loebenummer=1") == "skal_laves mangler_materiale", "Gentager væk fra godkendt bliver Skal laves")
    lp.locator("tbody tr", has_text="Bageriet").first.locator("button[aria-label^='Annoncetype:']").click(); lp.wait_for_timeout(250)
    lp.locator(".statusmenu button", has_text="Færdigt materiale").click(); lp.wait_for_timeout(900)
    tjek(sql(f"select annoncetype from indrykninger where aftale_id='{A}' and loebenummer=1") == "faerdigt_materiale", "Færdigt materiale gemt")
    tjek(lp.locator("tbody tr", has_text="Bageriet").first.locator(".materialeflag.gul").count() == 1, "Færdigt materiale har stadig flag, når materialet mangler")

    # ── Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", 393, 852, True).new_page()
    m.goto(U + "/backbone/aftaler"); m.wait_for_timeout(1500); m.click("button[role=tab]:has-text('Uge')"); m.wait_for_timeout(1200)
    m.locator("button[aria-label^='Status:']").first.tap(); m.wait_for_timeout(300)
    tjek(m.locator(".statusmenu button").count() == 6 and "Kunde godkendt" in m.locator(".statusmenu").inner_text(), "Mobil: tryk åbner menuen med navne")
    menu = m.locator(".statusmenu").bounding_box()
    tjek(menu["x"] >= 0 and menu["x"] + menu["width"] <= 393, "Mobil: menuen er inden for skærmen")
    m.screenshot(path="/tmp/shots/t5-mobil-menu.png")
    m.mouse.click(200, 840); m.wait_for_timeout(200)
    for sti, navn in [("/backbone/aftaler", "uge"), ("/", "forside"), ("/profil", "profil")]:
        m.goto(U + sti); m.wait_for_timeout(1500)
        if navn == "uge": m.click("button[role=tab]:has-text('Uge')"); m.wait_for_timeout(1200)
        tjek(m.evaluate("document.documentElement.scrollWidth") <= 393, f"Mobil: ingen vandret scroll ({navn})")
        m.screenshot(path=f"/tmp/shots/t5-mobil-{navn}.png", full_page=True)
    b.close()

print("\nFEJL:", fejl or "ingen")
