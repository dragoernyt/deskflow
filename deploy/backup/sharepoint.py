#!/usr/bin/env python3
"""Backup-kopier i SharePoint (mappen "Deskflow backup" i Teamwebsted), via Microsoft Graph.
Bruger samme Entra-app som Studio. Nøglerne læses fra miljøfilen (standard /etc/deskflow/prod-studio.env).

  sharepoint.py upload <fil>          Lægger filen i mappen
  sharepoint.py ryd <antal>           Sletter de ældste, så kun <antal> kopier er tilbage
  sharepoint.py hent-nyeste <mappe>   Henter den nyeste kopi og skriver dens sti
  sharepoint.py liste                 Viser kopierne (navn og størrelse)
"""
import os, sys, requests
from dotenv import dotenv_values

MILJOE = os.environ.get("BACKUP_MILJOEFIL", "/etc/deskflow/prod-studio.env")
SITE_ID = os.environ.get("SP_SITE_ID", "starcografisk.sharepoint.com,cdd816c5-518a-4aa8-9e69-5cf6fdf83814,e8f7bd54-559b-4845-b707-e0400bdd8c49")
MAPPE = os.environ.get("BACKUP_SP_MAPPE", "Deskflow backup")
FORSTAVELSE = "deskflow-backup-"

e = {**dotenv_values(MILJOE), **{k: v for k, v in os.environ.items() if k.startswith(("MS_", "GRAPH_URL"))}}
GRAPH = (e.get("GRAPH_URL") or "https://graph.microsoft.com").rstrip("/")
LOGIN = (e.get("MS_LOGIN_URL") or "https://login.microsoftonline.com").rstrip("/")

def die(t): print("FEJL:", t, file=sys.stderr); sys.exit(1)

def token():
    if not (e.get("MS_TENANT_ID") and e.get("MS_CLIENT_ID") and e.get("MS_CLIENT_SECRET")):
        die(f"MS_TENANT_ID, MS_CLIENT_ID eller MS_CLIENT_SECRET mangler i {MILJOE}")
    r = requests.post(f"{LOGIN}/{e['MS_TENANT_ID']}/oauth2/v2.0/token", timeout=20, data={
        "client_id": e["MS_CLIENT_ID"], "client_secret": e["MS_CLIENT_SECRET"],
        "scope": "https://graph.microsoft.com/.default", "grant_type": "client_credentials"})
    if not r.ok: die(f"Kunne ikke logge på Microsoft: {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}

def drev(): return f"{GRAPH}/v1.0/sites/{SITE_ID}/drive"

def kopier(h):
    r = requests.get(f"{drev()}/root:/{MAPPE}:/children", headers=h, params={"$top": "999"}, timeout=30)
    if r.status_code == 404: return []
    if not r.ok: die(f"Kunne ikke læse mappen {MAPPE}: {r.status_code}")
    return sorted([x for x in r.json().get("value", []) if x.get("name", "").startswith(FORSTAVELSE)], key=lambda x: x["name"])

def upload(sti):
    h = token(); navn = os.path.basename(sti); data = open(sti, "rb").read()
    s = requests.post(f"{drev()}/root:/{MAPPE}/{navn}:/createUploadSession", headers=h, timeout=30,
                      json={"item": {"@microsoft.graph.conflictBehavior": "replace"}})
    if not s.ok: die(f"Kunne ikke starte upload: {s.status_code} {s.text[:200]}")
    url, bid = s.json()["uploadUrl"], 10 * 1024 * 1024
    for start in range(0, len(data), bid):
        stk = data[start:start + bid]
        r = requests.put(url, data=stk, timeout=300, headers={"Content-Length": str(len(stk)),
                         "Content-Range": f"bytes {start}-{start + len(stk) - 1}/{len(data)}"})
        if r.status_code not in (200, 201, 202): die(f"Upload fejlede undervejs: {r.status_code}")
    print(f"OK: {navn} ligger i SharePoint/{MAPPE}")

def ryd(antal):
    h = token(); l = kopier(h)
    for x in l[:max(0, len(l) - antal)]:
        r = requests.delete(f"{drev()}/items/{x['id']}", headers=h, timeout=30)
        print(("Slettet: " if r.ok else "Kunne ikke slette: ") + x["name"])

def hent_nyeste(mappe):
    h = token(); l = kopier(h)
    if not l: die(f"Der er ingen kopier i SharePoint/{MAPPE}")
    x = l[-1]
    r = requests.get(f"{drev()}/items/{x['id']}/content", headers=h, timeout=300)
    if not r.ok: die(f"Kunne ikke hente {x['name']}: {r.status_code}")
    sti = os.path.join(mappe, x["name"]); open(sti, "wb").write(r.content); print(sti)

if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["upload"] and len(a) == 2: upload(a[1])
    elif a[:1] == ["ryd"] and len(a) == 2: ryd(int(a[1]))
    elif a[:1] == ["hent-nyeste"] and len(a) == 2: hent_nyeste(a[1])
    elif a[:1] == ["liste"]:
        for x in kopier(token()): print(f"{x['name']}  {x.get('size', 0) / 1e6:.1f} MB")
    else: print(__doc__); sys.exit(1)
