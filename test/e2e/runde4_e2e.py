# Ende-til-ende-test: sidenummer i den enkelte avis. Kør efter test/e2e/nulstil.sh.
exec(open('/home/claude/deskflow/test/e2e/kunder_e2e.py').read().split("with sync_playwright() as p:")[0])
from playwright.sync_api import sync_playwright
U = "http://localhost:4173"
MIKAEL = "00000000-0000-0000-0000-00000000000b"

sql("insert into priser (placering_id, mm_pris) select id, v from (values ('Fri placering', 4.50), ('Højreside', 5.50), ('Forside', 9.00)) t(n, v) join placeringer p on p.navn = t.n")
PUB = sql("select id from publikationer where navn='Dragør Nyt'")
def pl(n): return sql(f"select id from placeringer where navn='{n}'")
UDG = sql("select string_agg(id::text, ',' order by udgivelsesdato) from (select id, udgivelsesdato from udgaver where udgivelsesdato > current_date and not aflyst order by udgivelsesdato limit 3) x").split(",")
FOERSTE = sql(f"select udgivelsesdato from udgaver where id='{UDG[0]}'")
def aftale(kundenr, titel, koebt, side):
    s = f"'{side}'" if side else "null"
    aid = sql(f"""insert into aftaler (kunde_id, publikation_id, titel, type, fra_dato, spalter, hoejde_mm, placering_id, side_id)
      select id, '{PUB}', '{titel}', 'loebende', '{FOERSTE}', 2, 100, '{koebt}', {s} from kunder where kundenummer={kundenr} returning id""").splitlines()[0]
    for i, u in enumerate(UDG):
        sql(f"insert into indrykninger (aftale_id, udgave_id, loebenummer, spalter, hoejde_mm, placering_id, side_id) values ('{aid}', '{u}', {i+1}, 2, 100, '{koebt}', {s})")
    return aid
A = aftale(10002, "Højreside", pl("Højreside"), None)
B = aftale(10001, "Kommune", pl("Fri placering"), pl("Kommunesiden"))
C = aftale(10003, "Forside", pl("Forside"), pl("Forside"))
D = aftale(900001, "Bagside uden side", pl("Bagside"), None)
def side_valg(pg, nr=0): return pg.locator("select[aria-label='Side i avisen']").nth(nr)
def tekster(sel): return [o.strip() for o in sel.locator("option").all_inner_texts()]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    # ── Sælger: begrænset af den købte placering
    mp = ctx(b, MIKAEL, "mikael@dragoernyt.dk").new_page(); mp.on("dialog", lambda d: d.dismiss())
    mp.goto(f"{U}/backbone/aftaler/{A}"); mp.wait_for_timeout(1800)
    t = tekster(side_valg(mp))
    tjek(t[0] == "Hvor der er plads", "Højreside uden ønske: Hvor der er plads")
    tjek(t[1:] == ["Side 3", "Side 5", "Side 7 · Kirkesiden", "Side 9", "Side 11 · Næstsidste side"], f"Sælger: kun højresider ({t[1:]})")
    mp.goto(f"{U}/backbone/aftaler/{C}"); mp.wait_for_timeout(1800)
    t = tekster(side_valg(mp))
    tjek(t == ["Som aftalen (Side 1 · Forside)", "Side 1 · Forside"], f"Sælger: forside låst ({t})")
    mp.goto(f"{U}/backbone/aftaler/{B}"); mp.wait_for_timeout(1800)
    t = tekster(side_valg(mp))
    tjek(t[0] == "Som aftalen (Side 10 · Kommunesiden)" and len(t) == 13, f"Fri placering: alle 12 sider, standard Kommunesiden ({t[0]})")

    # ── Købt som bagside uden ønsket side → står automatisk på bagsiden
    mp.goto(f"{U}/backbone/aftaler/{D}"); mp.wait_for_timeout(1800)
    t = tekster(side_valg(mp))
    tjek(t[0] == "Som aftalen (Side 12 · Bagside)" and t[1:] == ["Side 12 · Bagside"], f"Købt bagside: står på bagsiden ({t})")
    hv = mp.get_by_label("Hvor den skal stå")
    tjek(hv.is_disabled() and hv.locator("option:checked").inner_text() == "Bagside", "Hvor den skal stå = Bagside, låst")
    # Skift købt placering på aftalen → siden følger med
    mp.goto(f"{U}/backbone/aftaler/{B}"); mp.wait_for_timeout(1800)
    mp.get_by_label("Købt placering (pris)").select_option(label="Bagside"); mp.wait_for_timeout(300)
    tjek(mp.get_by_label("Hvor den skal stå").locator("option:checked").inner_text() == "Bagside", "Skift til købt bagside: siden følger med")
    tjek(tekster(side_valg(mp))[0] == "Som aftalen (Side 12 · Bagside)", "Ugerne følger med til bagsiden")
    mp.get_by_label("Købt placering (pris)").select_option(label="Fri placering"); mp.wait_for_timeout(300)
    tjek(not mp.get_by_label("Hvor den skal stå").is_disabled(), "Tilbage til fri placering: siden kan vælges igen")

    # ── Fra og Til med uge og dato
    fra_uge = mp.locator("select[aria-label='Fra: uge']"); til_uge = mp.locator("select[aria-label='Til: uge']")
    fra_box = fra_uge.bounding_box(); til_box = til_uge.bounding_box()
    tjek(til_box["y"] > fra_box["y"] + fra_box["height"], "Til står i rækken under Fra")
    tjek(fra_uge.locator("option:checked").inner_text().startswith(f"Uge {int(sql(f'select extract(week from date {chr(39)}{FOERSTE}{chr(39)})'))} "), "Fra-ugen svarer til datoen")
    tjek(til_uge.locator("option:checked").inner_text() == "Løbende", "Til tom = Løbende")
    til_uge.select_option(index=5); mp.wait_for_timeout(300)
    valgt = til_uge.input_value()
    tjek(mp.locator("input[aria-label='Til: dato']").input_value() == valgt and valgt > FOERSTE, f"Valgt uge sætter datoen ({valgt})")
    mp.locator("input[aria-label='Fra: dato']").fill(sql(f"select udgivelsesdato from udgaver where id='{UDG[1]}'")); mp.wait_for_timeout(300)
    tjek(fra_uge.input_value() == sql(f"select udgivelsesdato from udgaver where id='{UDG[1]}'"), "Valgt dato retter ugen")
    mp.screenshot(path="/tmp/shots/d1-datoer.png")
    mp.click("text=Fortryd"); mp.wait_for_timeout(500)

    # ── Redaktør/administrator: alle sider, prisen følger det købte
    pg = ctx(b, THOMAS, "thomas@dragoernyt.dk").new_page(); pg.on("dialog", lambda d: d.dismiss())
    pg.goto(f"{U}/backbone/aftaler/{A}"); pg.wait_for_timeout(1800)
    tjek(len(tekster(side_valg(pg))) == 13, "Administrator ser alle 12 sider")
    side_valg(pg).select_option("5"); pg.wait_for_timeout(200)
    tjek(pg.locator("text=Pris som Højreside").count() == 0, "Side 5 er en højreside: ingen prisnote")
    side_valg(pg, 1).select_option("4"); pg.wait_for_timeout(200)
    tjek(pg.locator("text=Pris som Højreside").count() == 1, "Side 4 er venstreside: 'Pris som Højreside'")
    pg.screenshot(path="/tmp/shots/s1-sider.png", full_page=True)
    pg.click("button:has-text('Gem')"); pg.wait_for_timeout(2000)
    tjek(sql(f"select string_agg(coalesce(sidenummer::text,'-'), ',' order by loebenummer) from indrykninger where aftale_id='{A}'") == "5,4,-", "Sidenumre gemt pr. uge")

    # ── Layouter kan også vælge alle sider
    lp = ctx(b, LISE, "lise@dragoernyt.dk").new_page(); lp.on("dialog", lambda d: d.dismiss())
    lp.goto(f"{U}/backbone/aftaler/{C}"); lp.wait_for_timeout(1800)
    tjek(len(tekster(side_valg(lp))) == 13, "Layouter ser alle sider, også på en forsideaftale")
    side_valg(lp).select_option("2"); lp.click("button:has-text('Gem')"); lp.wait_for_timeout(2000)
    tjek(sql(f"select sidenummer from indrykninger where aftale_id='{C}' and loebenummer=1") == "2", "Layouter flyttede forsideannoncen til side 2")

    # ── Avisen får færre sider → flag og advarsel
    sql(f"update indrykninger set sidenummer = 11 where aftale_id='{B}' and loebenummer=1")
    sql(f"update udgaver set antal_sider = 8 where id='{UDG[0]}'")
    tjek(sql(f"select count(*) from aftale_noter where aftale_id='{B}' and type='flag' and overskrift like 'Side 11 findes ikke%'") == "1", "Flag: side 11 findes ikke")
    pg.goto(f"{U}/backbone/aftaler/{B}"); pg.wait_for_timeout(1800)
    tjek(pg.locator("text=Avisen har kun 8 sider").count() == 1, "Ugetabellen advarer: kun 8 sider")
    t0 = tekster(side_valg(pg))
    tjek("Side 11 (findes ikke)" in t0 and "Side 6 · Kommunesiden" in t0 and len([x for x in t0 if x.startswith("Side ")]) == 9, "8 sider + den forsvundne, Kommunesiden flyttet til side 6")
    pg.screenshot(path="/tmp/shots/s2-faerre.png", full_page=True)

    # ── Uge-visningen viser sidetal
    pg.goto(f"{U}/backbone/aftaler"); pg.wait_for_timeout(1200)
    pg.click("button[role=tab]:has-text('Uge')"); pg.wait_for_timeout(1500)
    body = pg.inner_text("tbody")
    tjek("Side 5" in body and "Side 11 (findes ikke)" in body and "Side 2" in body, "Uge: sidetal for hver annonce")
    pg.screenshot(path="/tmp/shots/s3-uge.png")

    # ── Mobil
    m = ctx(b, THOMAS, "thomas@dragoernyt.dk", 393, 852, True).new_page()
    m.goto(f"{U}/backbone/aftaler/{A}"); m.wait_for_timeout(1800)
    tjek(m.evaluate("document.documentElement.scrollWidth") <= 393, "Mobil: ingen vandret scroll")
    b.close()

print("\nFEJL:", fejl or "ingen")
