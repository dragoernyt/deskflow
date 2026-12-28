#!/usr/bin/env python3
"""Skifter deskflow.dk i Caddy fra det gamle Studio til Deskflow, og tilbage igen.

  python3 caddy_skift.py            Skifter. Gemmer først en kopi: /etc/caddy/Caddyfile.foer-deskflow
  python3 caddy_skift.py --tilbage  Lægger kopien tilbage (deskflow.dk kører som før)
  python3 caddy_skift.py --vis      Viser kun, hvad der ville blive skrevet. Ændrer intet

Den gamle blok for deskflow.dk findes automatisk. Dens adresser (fx også www.deskflow.dk) og
adressen på den gamle billedtjeneste (reverse_proxy) genbruges. test.deskflow.dk røres ikke.
Caddy tjekkes, før den genindlæses. Fejler tjekket, lægges den gamle fil tilbage."""
import os, re, shutil, subprocess, sys

CADDYFILE = "/etc/caddy/Caddyfile"
KOPI = "/etc/caddy/Caddyfile.foer-deskflow"
SKABELON = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Caddyfile.prod.skabelon")

def die(t): print("FEJL:", t); sys.exit(1)

def blokke(tekst):
    """Top-niveau blokke: (start, slut, adresselinje, indhold)."""
    res, dybde, start, linje_start = [], 0, None, 0
    i = 0
    while i < len(tekst):
        c = tekst[i]
        if c == "#" and (i == 0 or tekst[i - 1] in " \t\n"):
            i = tekst.find("\n", i); i = len(tekst) if i < 0 else i; continue
        if c == "{":
            if dybde == 0:
                start = tekst.rfind("\n", 0, i) + 1
            dybde += 1
        elif c == "}":
            dybde -= 1
            if dybde == 0 and start is not None:
                slut = i + 1
                adr = tekst[start:tekst.find("{", start)].strip()
                res.append((start, slut, adr, tekst[start:slut]))
                start = None
        i += 1
    return res

def er_deskflow(adr):
    navne = [a.strip().split("://")[-1].rstrip(":") for a in re.split(r"[,\s]+", adr) if a.strip()]
    return any(re.fullmatch(r"(www\.)?deskflow\.dk(:\d+)?", n) for n in navne)

def caddy_ok():
    r = subprocess.run(["caddy", "validate", "--config", CADDYFILE, "--adapter", "caddyfile"], capture_output=True, text=True)
    return r.returncode == 0, (r.stdout + r.stderr)[-1500:]

def genindlaes():
    subprocess.run(["systemctl", "reload", "caddy"], check=True)

if "--tilbage" in sys.argv:
    if not os.path.exists(KOPI): die(f"Kopien {KOPI} findes ikke.")
    shutil.copy2(KOPI, CADDYFILE)
    ok, ud = caddy_ok()
    if not ok: die("Caddy kan ikke læse den gamle fil?\n" + ud)
    genindlaes(); print("OK: deskflow.dk kører igen som før skiftet.")
    sys.exit(0)

tekst = open(CADDYFILE).read()
if "/srv/deskflow/prod" in tekst: die("deskflow.dk er allerede skiftet til Deskflow.")
fund = [b for b in blokke(tekst) if er_deskflow(b[2])]
if len(fund) != 1: die(f"Fandt {len(fund)} blokke for deskflow.dk (forventede 1). Send indholdet af {CADDYFILE} til Claude.")
start, slut, adr, gammel = fund[0]
m = re.search(r"reverse_proxy\s+([^\s{]+)", gammel)
if not m: die("Fandt ingen reverse_proxy (den gamle billedtjeneste) i blokken for deskflow.dk.")
ny = open(SKABELON).read()
ny = "\n".join(l for l in ny.splitlines() if not l.startswith("#") or "{{" not in l and not l.startswith("# Deskflow på") and not l.startswith("# {{"))
ny = ny.replace("{{ADRESSER}}", adr).replace("{{GAMMEL_API}}", m.group(1)).strip("\n")
resultat = tekst[:start] + ny + tekst[slut:]
print(f"Blok for: {adr}\nGammel billedtjeneste: {m.group(1)}")
if "--vis" in sys.argv:
    print("\n" + resultat); sys.exit(0)

shutil.copy2(CADDYFILE, KOPI)
open(CADDYFILE, "w").write(resultat)
ok, ud = caddy_ok()
if not ok:
    shutil.copy2(KOPI, CADDYFILE)
    die("Caddy godkendte ikke den nye opsætning. Den gamle er lagt tilbage, intet er ændret.\n" + ud)
genindlaes()
print(f"OK: deskflow.dk kører nu Deskflow. Det gamle Studio: /studio-gammel/. Kopi af den gamle fil: {KOPI}")
