# Skift deskflow.dk til Deskflow (28/12 2026)

Kør alt som root på serveren (`ssh root@5.222.82.238`). Ét trin ad gangen. Står der FEJL, så stop og send teksten til Claude.
Ingen nøgler eller adgangskoder vises i Terminal eller sendes i chatten: de flyttes direkte fra Studios egen fil.

## 0. I Supabase (browseren), projektet **backbone**
- [ ] Opgradér til **Pro** (Organization → Billing).
- [ ] Authentication → URL Configuration: **Site URL** `https://deskflow.dk`. Under **Redirect URLs**: tilføj `https://deskflow.dk/**`.
- [ ] Tryk **Connect** øverst → **Session pooler** → kopiér adressen (URI). Den skal bruges i trin 2. Sæt databasens adgangskode ind i stedet for `[YOUR-PASSWORD]`.

## 1. Hent den nye kode og det nye script
```
cd /opt/deskflow/repo && git fetch -q origin main && git checkout -q --force origin/main
install -m 755 deploy/deskflow-deploy.sh /usr/local/bin/deskflow-deploy
```

## 2. Miljøfiler til den rigtige version
Adresse og offentlig nøgle hentes fra det gamle Studio:
```
URL=$(grep -o 'https://[a-z0-9]*\.supabase\.co' /var/www/studio/index.html | head -1)
KEY=$(grep -o 'sb_publishable_[A-Za-z0-9_-]*' /var/www/studio/index.html | head -1)
echo "Adresse: $URL  Nøgle fundet: ${KEY:+ja}"
printf 'VITE_SUPABASE_URL=%s\nVITE_SUPABASE_PUBLISHABLE_KEY=%s\nVITE_DESKFLOW_ENV=prod\n' "$URL" "$KEY" > /etc/deskflow/prod.env
chmod 600 /etc/deskflow/prod.env
```
Der skal stå `Adresse: https://drfzsfyjqwfvsacfpqoc.supabase.co  Nøgle fundet: ja`.

Billedtjenesten (nøglerne kopieres fra `/var/www/studio/.env`):
```
{ echo STUDIO_PORT=8789; echo "SUPABASE_URL=$URL"; echo "SUPABASE_KEY=$KEY"
  grep '^SUPABASE_SERVICE_ROLE_KEY=' /var/www/studio/.env; grep '^MS_' /var/www/studio/.env
  echo APP_URL=https://deskflow.dk/; echo 'SP_ROOT_FOLDER=Studio online'; } > /etc/deskflow/prod-studio.env
chown root:www-data /etc/deskflow/prod-studio.env && chmod 640 /etc/deskflow/prod-studio.env
cut -d= -f1 /etc/deskflow/prod-studio.env
```
Den sidste kommando viser kun navnene. Der skal stå: STUDIO_PORT, SUPABASE_URL, SUPABASE_KEY, SUPABASE_SERVICE_ROLE_KEY, MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, APP_URL, SP_ROOT_FOLDER.

Databasen (adressen fra trin 0):
```
nano /etc/deskflow/prod-db.env
```
Én linje: `DATABASE_URL=<adressen>`. Gem (Ctrl+O, Enter, Ctrl+X), og kør `chmod 600 /etc/deskflow/prod-db.env`.

## 3. Sikkerhedskopi af databasen
```
pg_dump "$(sed -n 's/^DATABASE_URL=//p' /etc/deskflow/prod-db.env)" -Fc -f /root/backbone-foer-deskflow.dump && ls -lh /root/backbone-foer-deskflow.dump
```
Står der "server version mismatch", så spring trinnet over: Supabase Pro tager selv backup, og trin 4 rører ikke Studios data.

## 4. Opdatér databasen
```
deskflow-deploy migrate-status prod
deskflow-deploy migrate prod
```
Skriv **JA**, når scriptet spørger. Tjek bagefter, hvem der er administrator:
```
psql "$(sed -n 's/^DATABASE_URL=//p' /etc/deskflow/prod-db.env)" -c "select p.fulde_navn, p.email from bruger_roller br join profiler p on p.id = br.bruger_id where br.rolle = 'administrator'"
```
Du skal stå på listen. Hvis listen er tom:
`psql "$(sed -n 's/^DATABASE_URL=//p' /etc/deskflow/prod-db.env)" -c "select foerste_administrator('din@mail.dk')"`

## 5. Studios nye billedtjeneste
(Spring de to første linjer over, hvis du allerede har lavet testudgaven.)
```
apt-get install -y python3-venv && python3 -m venv /opt/deskflow/studio-venv
/opt/deskflow/studio-venv/bin/pip install -q -r /opt/deskflow/repo/studio/api/requirements.txt
install -m 644 /opt/deskflow/repo/deploy/deskflow-studio@.service /etc/systemd/system/
mkdir -p /opt/deskflow/studio/prod && cp -a /opt/deskflow/repo/studio/api/. /opt/deskflow/studio/prod/
systemctl daemon-reload && systemctl enable --now deskflow-studio@prod
sleep 3; curl -s http://127.0.0.1:8789/api/health
```
Der skal stå `{"status":"ok"}`.

## 6. Byg Deskflow
```
deskflow-deploy prod
```
Der skal stå `OK: prod kører nu version …` og `OK: Studio (prod) genstartet.` Indtil trin 7 kører deskflow.dk stadig det gamle Studio.

## 7. Skift deskflow.dk
Se først, hvad der bliver skrevet (ændrer intet):
```
python3 /opt/deskflow/repo/deploy/caddy_skift.py --vis | head -3
```
Der skal stå blokken for deskflow.dk og den gamle billedtjenestes adresse. Skift så:
```
python3 /opt/deskflow/repo/deploy/caddy_skift.py
```

## 8. Kontrol
- [ ] https://deskflow.dk viser Deskflows login. Log ind.
- [ ] ⚙ → Administration: giv kollegerne roller (fx Journalist), og tryk Gem ændringer.
- [ ] Studio: send ét testbillede. Det skal ligge i SharePoint under **Studio online/Original/…** og **/Web/…**. Slet det bagefter i SharePoint og i Studio → Log.
- [ ] https://deskflow.dk/studio-gammel/ viser det gamle Studio.

## Fortryd
```
python3 /opt/deskflow/repo/deploy/caddy_skift.py --tilbage
```
Så kører deskflow.dk som før skiftet. Databaseændringerne kan blive liggende: de rører ikke Studios brugere og log.
