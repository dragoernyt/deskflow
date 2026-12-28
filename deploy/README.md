# Udrulning på serveren (Hetzner, "studio-online")

Studio og deskflow.dk røres ikke af noget her.

## Engangsopsætning af test.deskflow.dk

1. **DNS hos Simply:** opret en A-post `test` → samme IP som `deskflow.dk` (og en AAAA-post, hvis deskflow.dk har en).
2. **Node og git på serveren** (tjek først med `node -v`; version 22 eller nyere er fint):
   ```
   apt-get update && apt-get install -y git
   curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs
   ```
3. **Læseadgang til GitHub (deploy key):**
   ```
   ssh-keygen -t ed25519 -f /root/.ssh/deskflow_deploy -N "" -C "deskflow-server"
   cat /root/.ssh/deskflow_deploy.pub
   ```
   Den viste linje (den offentlige nøgle) indsættes på GitHub: arkivet deskflow → Settings → Deploy keys → Add deploy key. Sæt **ikke** flueben i "Allow write access".
   ```
   printf 'Host github-deskflow\n  HostName github.com\n  User git\n  IdentityFile /root/.ssh/deskflow_deploy\n  IdentitiesOnly yes\n' >> /root/.ssh/config
   mkdir -p /opt/deskflow && git clone github-deskflow:dragoernyt/deskflow.git /opt/deskflow/repo
   install -m 755 /opt/deskflow/repo/deploy/deskflow-deploy.sh /usr/local/bin/deskflow-deploy
   ```
4. **Miljøfil:** `mkdir -p /etc/deskflow && nano /etc/deskflow/test.env`. Indhold som `web/.env.example`, med URL og publishable key fra Supabase-projektet deskflow-test (Project Settings → API Keys). Derefter `chmod 600 /etc/deskflow/test.env`.
5. **Caddy:** tilføj indholdet af `deploy/Caddyfile.test` nederst i `/etc/caddy/Caddyfile`, og kør
   `caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy`
6. **Første udrulning:** `deskflow-deploy test`

## Engangsopsætning af databaseændringer (migreringer)

1. `apt-get install -y postgresql-client`
2. I Supabase-projektet (deskflow-test): tryk **Connect** øverst, vælg **Session pooler**, og kopiér forbindelsesadressen (URI). Indsæt databaseadgangskoden i stedet for `[YOUR-PASSWORD]`.
3. `nano /etc/deskflow/test-db.env` med én linje: `DATABASE_URL=<adressen>`. Gem, og kør `chmod 600 /etc/deskflow/test-db.env`.
   Filen indeholder databasens adgangskode. Den må aldrig i chatten eller i GitHub.

## Daglig brug

- `deskflow-deploy test` – læg nyeste version ud på test
- `deskflow-deploy rollback test` – gå tilbage til forrige version
- `deskflow-deploy status test` – se hvad der kører
- `deskflow-deploy migrate-status test` – se hvilke databaseændringer der mangler
- `deskflow-deploy migrate test` – kør nye databaseændringer. Fejler en, rulles den helt tilbage

Rækkefølge ved et nyt trin: først `migrate`, derefter `deskflow-deploy test`.

Ændres selve scriptet, installeres det igen med `install -m 755 …` fra trin 3.

## Engangsopsætning af API'et til e-conomic (trin 7)

API'et er en lille Node-tjeneste på serveren. Nøglerne til e-conomic ligger kun i en miljøfil på serveren.

1. Miljøfil: `nano /etc/deskflow/test-api.env` med indholdet fra `deploy/api.env.example` (URL og publishable key som i test.env).
   Til den første test bruges e-conomics demo-aftale: `ECONOMIC_APP_SECRET=demo` og `ECONOMIC_GRANT=demo` (kun læsning).
   Derefter: `chown root:www-data /etc/deskflow/test-api.env && chmod 640 /etc/deskflow/test-api.env`
2. Tjenesten:
   ```
   install -m 644 /opt/deskflow/repo/deploy/deskflow-api@.service /etc/systemd/system/
   mkdir -p /opt/deskflow/api/test && cp -a /opt/deskflow/repo/server/. /opt/deskflow/api/test/
   systemctl daemon-reload && systemctl enable --now deskflow-api@test
   systemctl status deskflow-api@test --no-pager
   ```
3. Caddy: tilføj blokken `handle /api/* { reverse_proxy 127.0.0.1:8787 }` i test.deskflow.dk-blokken (se `deploy/Caddyfile.test`), og kør
   `caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy`
4. Opdatér udrulningsscriptet: `install -m 755 /opt/deskflow/repo/deploy/deskflow-deploy.sh /usr/local/bin/deskflow-deploy`
5. Tjek: `curl -s https://test.deskflow.dk/api/helbred` skal svare `{"ok":true,...}`.

**Jeres egen e-conomic-aftale:** Der skal bruges to nøgler fra e-conomic, AppSecretToken og AgreementGrantToken (vi gennemgår trin for trin, hvordan de hentes, når demo-testen er godkendt). De skrives i `/etc/deskflow/test-api.env` i stedet for `demo`, og tjenesten genstartes:
`systemctl restart deskflow-api@test`. Deskflow opretter kun kladder.

## Engangsopsætning af Studio på test (B3)

Studio kører på test.deskflow.dk som en del af Deskflow. Billedtjenesten kører i en egen testudgave på port 8788 og lægger billeder i SharePoint-mappen **Studio online/Test**. Den gamle tjeneste `studio-api` og deskflow.dk røres ikke.

1. **Python-miljø** (én gang):
   ```
   apt-get install -y python3-venv
   python3 -m venv /opt/deskflow/studio-venv
   /opt/deskflow/studio-venv/bin/pip install -q -r /opt/deskflow/repo/studio/api/requirements.txt
   ```
2. **Miljøfil:** `nano /etc/deskflow/test-studio.env` med indholdet fra `deploy/studio.env.example`.
   - URL og publishable key: som i `/etc/deskflow/test.env`.
   - `SUPABASE_SERVICE_ROLE_KEY`: den hemmelige nøgle fra Supabase-projektet **deskflow-test** (Project Settings → API Keys).
   - `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`: kopiér de tre linjer fra `/var/www/studio/.env`:
     `grep '^MS_' /var/www/studio/.env >> /etc/deskflow/test-studio.env`
   Derefter: `chown root:www-data /etc/deskflow/test-studio.env && chmod 640 /etc/deskflow/test-studio.env`
3. **Tjenesten:**
   ```
   install -m 644 /opt/deskflow/repo/deploy/deskflow-studio@.service /etc/systemd/system/
   mkdir -p /opt/deskflow/studio/test && cp -a /opt/deskflow/repo/studio/api/. /opt/deskflow/studio/test/
   systemctl daemon-reload && systemctl enable --now deskflow-studio@test
   systemctl status deskflow-studio@test --no-pager
   ```
4. **Caddy:** tilføj blokken `handle /api/studio/* { … }` fra `deploy/Caddyfile.test` i test.deskflow.dk-blokken, **over** `handle /api/*`. Kør
   `caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy`
5. **Supabase (deskflow-test) → Authentication → URL Configuration:** Site URL `https://test.deskflow.dk`, og tilføj `https://test.deskflow.dk/**` under Redirect URLs. Så fører invitationer og "Glemt adgangskode" til test-versionen.
6. Opdatér udrulningsscriptet: `install -m 755 /opt/deskflow/repo/deploy/deskflow-deploy.sh /usr/local/bin/deskflow-deploy`
7. Tjek: `curl -s https://test.deskflow.dk/api/studio/api/health` skal svare `{"status":"ok"}`.
