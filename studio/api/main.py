from fastapi import FastAPI, UploadFile, File, Form, Header, Depends, HTTPException
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageFile, ImageOps
from datetime import datetime, timedelta
from dotenv import load_dotenv
import pillow_heif
import rawpy
import requests
import io
import os
import re
import subprocess
import tempfile
import time
import unicodedata

# Læs hemmelige værdier (fx MS_CLIENT_SECRET) fra en .env-fil i samme mappe som denne fil.
# Filen ligger kun på serveren og bliver aldrig sendt i chatten.
load_dotenv()

# Gør at Pillow (billedbiblioteket) også kan åbne HEIC-filer (fx fra iPhone).
pillow_heif.register_heif_opener()

# Som udgangspunkt skal en ødelagt/ufuldstændig fil give en fejl (ikke blive gættet færdig).
ImageFile.LOAD_TRUNCATED_IMAGES = False

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_WIDTH = 1200
JPEG_QUALITY = 40

# Filendelser, der er RAW-billeder fra kameraer (læses med rawpy/libraw).
RAW_EXTENSIONS = {"nef", "cr2", "cr3", "arw", "dng", "raf", "orf", "rw2"}

# --- Opsætning: Supabase-projekt (adresse og offentlig nøgle) ---
# Sættes i miljøfilen på serveren, så samme kode kan køre mod test (deskflow-test) og mod
# det rigtige projekt (backbone). Ingen nøgler i koden.
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "")
# Adressen, invitationer og nulstillingsmails fører tilbage til (fx https://test.deskflow.dk/).
APP_URL = os.environ.get("APP_URL", "")

# --- Opsætning: Microsoft Graph / SharePoint ---
# Tenant-id, app-id og klienthemmelighed står IKKE her i koden.
# De ligger i filen .env på serveren (se note nederst i filen).
MS_TENANT_ID = os.environ.get("MS_TENANT_ID")
MS_CLIENT_ID = os.environ.get("MS_CLIENT_ID")
MS_CLIENT_SECRET = os.environ.get("MS_CLIENT_SECRET")
# Adresserne kan kun ændres til den automatiske test (en efterligning af Microsoft).
GRAPH_URL = os.environ.get("GRAPH_URL", "https://graph.microsoft.com").rstrip("/")
MS_LOGIN_URL = os.environ.get("MS_LOGIN_URL", "https://login.microsoftonline.com").rstrip("/")

# --- Opsætning: Supabase "service role"-nøgle ---
# Denne nøgle er MEGET kraftigere end den almindelige publishable key ovenfor: den giver
# fuld administrator-adgang til hele brugerdatabasen (kan oprette/invitere/rette alle
# brugere). Den står derfor heller IKKE her i koden, men kun i .env på serveren.
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")

# Site-id'et for Teamwebsted er ikke hemmeligt (det peger bare på det ene SharePoint-site).
SITE_ID = "starcografisk.sharepoint.com,cdd816c5-518a-4aa8-9e69-5cf6fdf83814,e8f7bd54-559b-4845-b707-e0400bdd8c49"

# Rodmappen i SharePoint, som "Original" og "Web" ligger under. Thomas har samlet dem i
# denne mappe, så han kan synkronisere ét enkelt link i Finder i stedet for to.
# Test-versionen sætter SP_ROOT_FOLDER="Studio online/Test", så testbilleder lander i
# Test/Original og Test/Web og aldrig blandes med de rigtige.
SP_ROOT_FOLDER = os.environ.get("SP_ROOT_FOLDER", "Studio online")

# --- Opsætning: CMS'et på dragoernyt.dk (Trin 10) ---
# Leverandørens API-specifikation er modtaget (14/12, se afsnit 3a i byggemetode-dokumentet).
# Selve login-oplysningerne til den dedikerede konto "dn-studios-upload" mangler stadig og
# sættes af Thomas selv i .env på serveren, når leverandøren har sendt dem - ALDRIG i chatten
# eller i koden her. Så længe CMS_UPLOAD_EMAIL/CMS_UPLOAD_PASSWORD er tomme, er CMS-delen
# bare ikke i brug endnu (se get_cms_token nedenfor).
CMS_BASE_URL = os.environ.get("CMS_BASE_URL", "https://dragoernyt.dk")
CMS_UPLOAD_EMAIL = os.environ.get("CMS_UPLOAD_EMAIL", "")
CMS_UPLOAD_PASSWORD = os.environ.get("CMS_UPLOAD_PASSWORD", "")
CMS_FOLDER = os.environ.get("CMS_FOLDER", "dn-studios")
CMS_FOLDER_TEST = os.environ.get("CMS_FOLDER_TEST", "dn-studios-test")

_cms_token_cache = {"token": None, "expires_at": 0}


def get_cms_token() -> str:
    """Henter et login-token til CMS'ets API (gyldigt i 24 timer, ifølge leverandøren) og
    genbruger det, til det snart udløber. Logger automatisk ind igen lidt før udløb, så vi
    aldrig risikerer at ramme udløbstidspunktet midt i en upload."""
    now = time.time()
    if _cms_token_cache["token"] and _cms_token_cache["expires_at"] - 300 > now:
        return _cms_token_cache["token"]

    if not (CMS_UPLOAD_EMAIL and CMS_UPLOAD_PASSWORD):
        raise HTTPException(
            status_code=500,
            detail="CMS-login mangler på serveren endnu (CMS_UPLOAD_EMAIL/CMS_UPLOAD_PASSWORD er ikke sat i .env).",
        )

    resp = requests.post(
        f"{CMS_BASE_URL}/api/auth/login",
        json={"email": CMS_UPLOAD_EMAIL, "password": CMS_UPLOAD_PASSWORD},
        timeout=15,
    )
    if not resp.ok:
        raise HTTPException(status_code=502, detail="Kunne ikke logge ind hos CMS'et på dragoernyt.dk.")

    try:
        token = resp.json().get("token")
    except ValueError:
        token = None
    if not token:
        raise HTTPException(status_code=502, detail="CMS'et svarede uden et login-token.")

    _cms_token_cache["token"] = token
    _cms_token_cache["expires_at"] = now + 24 * 60 * 60  # 24 timer, ifølge leverandøren
    return token


def cms_upload_image(
    filename: str,
    data: bytes,
    content_type: str,
    *,
    title: str = "",
    alt_text: str = "",
    keywords: str = "",
    person: str = "",
    place: str = "",
    caption: str = "",
    copyright: str = "",
    folder: str = None,
    _retried_login: bool = False,
    _attempt: int = 1,
) -> dict:
    """Sender ét billede til Dragør Nyts CMS via leverandørens API (/api/admin/media).
    Prøver automatisk igen ved 401 (logger ind igen én gang - tokenet kan være udløbet
    midt i det hele) og ved 5xx/netværksfejl (op til 3 forsøg med 5 sekunders mellemrum),
    præcis som leverandøren har bedt om."""
    folder = folder or CMS_FOLDER
    token = get_cms_token()

    form_fields = {
        "Title": title,
        "Alt_text": alt_text,
        "Keywords": keywords,
        "Person": person,
        "Place": place,
        "Caption": caption,
        "copyright": copyright,
        "folder": folder,
    }

    try:
        resp = requests.post(
            f"{CMS_BASE_URL}/api/admin/media",
            headers={"Authorization": f"Bearer {token}"},
            files={"file": (filename, data, content_type)},
            data=form_fields,
            timeout=30,
        )
    except requests.RequestException:
        if _attempt < 3:
            time.sleep(5)
            return cms_upload_image(
                filename, data, content_type, title=title, alt_text=alt_text, keywords=keywords,
                person=person, place=place, caption=caption, copyright=copyright, folder=folder,
                _retried_login=_retried_login, _attempt=_attempt + 1,
            )
        raise HTTPException(status_code=502, detail="Kunne ikke få forbindelse til CMS'et (netværksfejl).")

    if resp.status_code == 401 and not _retried_login:
        _cms_token_cache["token"] = None  # tokenet var udløbet - tving et nyt login
        return cms_upload_image(
            filename, data, content_type, title=title, alt_text=alt_text, keywords=keywords,
            person=person, place=place, caption=caption, copyright=copyright, folder=folder,
            _retried_login=True, _attempt=_attempt,
        )

    if resp.status_code >= 500 and _attempt < 3:
        time.sleep(5)
        return cms_upload_image(
            filename, data, content_type, title=title, alt_text=alt_text, keywords=keywords,
            person=person, place=place, caption=caption, copyright=copyright, folder=folder,
            _retried_login=_retried_login, _attempt=_attempt + 1,
        )

    try:
        body = resp.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="CMS'et svarede ikke med gyldig JSON.")

    if not resp.ok or body.get("success") is False:
        raise HTTPException(status_code=502, detail=body.get("message") or "CMS-upload fejlede.")

    return body


def safe_filename(name: str) -> str:
    """Laver et filnavn, der kun bruger almindelige bogstaver/tal, så det trygt kan
    stå i en teknisk HTTP-header (danske bogstaver som å/ø/æ er ikke tilladt der)."""
    normalized = unicodedata.normalize("NFKD", name)
    ascii_name = normalized.encode("ascii", "ignore").decode("ascii")
    ascii_name = re.sub(r"[^A-Za-z0-9._-]", "_", ascii_name)
    return ascii_name or "billede"


def graph_safe_name(name: str) -> str:
    """Fjerner tegn, som SharePoint ikke tillader i fil-/mappenavne (danske bogstaver er OK her)."""
    cleaned = re.sub(r'[~"#%&*:<>?/\\{|}]', "_", name).strip()
    return cleaned or "fil"


def _extension(filename: str) -> str:
    if filename and "." in filename:
        return filename.rsplit(".", 1)[-1].lower()
    return ""


def open_image(filename: str, data: bytes) -> Image.Image:
    """Åbner en billedfil uanset type og returnerer et almindeligt Pillow-billede."""
    ext = _extension(filename)
    if ext in RAW_EXTENSIONS:
        with rawpy.imread(io.BytesIO(data)) as raw:
            # auto-hvidbalance og automatisk drejning efter kameraets egne data
            rgb = raw.postprocess(use_camera_wb=True, output_bps=8)
        return Image.fromarray(rgb)
    return Image.open(io.BytesIO(data))


def make_web_version(filename: str, data: bytes) -> bytes:
    """Fælles omregningslogik, brugt af både /api/convert og /api/upload-to-sharepoint."""
    try:
        img = open_image(filename, data)
        img.load()  # tving Pillow til at læse hele filen nu, så en ødelagt fil fejler her
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Filen kunne ikke læses. Den er muligvis beskadiget, ufuldstændig, eller har en filtype, vi ikke understøtter endnu.",
        )

    try:
        img = ImageOps.exif_transpose(img)

        if img.mode != "RGB":
            img = img.convert("RGB")

        width, height = img.size
        if width > MAX_WIDTH:
            new_height = round(height * MAX_WIDTH / width)
            img = img.resize((MAX_WIDTH, new_height), Image.LANCZOS)

        out = io.BytesIO()
        img.save(out, format="JPEG", quality=JPEG_QUALITY)
        return out.getvalue()
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Kunne ikke konvertere billedet: {e}")


# --- Login-tjek ---
# Tjekker, at kaldet kommer fra en, der rent faktisk er logget ind i Studio online
# (via Supabase). Uden dette ville hvem som helst på internettet kunne bruge
# adressen direkte og fx lægge filer op i SharePoint uden at logge ind.
def require_login(authorization: str = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Du skal være logget ind.")

    token = authorization.split(" ", 1)[1]
    try:
        resp = requests.get(
            f"{SUPABASE_URL}/auth/v1/user",
            headers={"Authorization": f"Bearer {token}", "apikey": SUPABASE_KEY},
            timeout=10,
        )
    except Exception:
        raise HTTPException(status_code=401, detail="Kunne ikke bekræfte login. Prøv at logge ind igen.")

    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Du skal være logget ind.")

    return resp.json()


# --- Rolle-tjek (Deskflow) ---
# Rollerne ligger i Deskflows database (bruger_roller). Vi spørger databasen med brugerens
# eget login, så det er de samme regler som i resten af Deskflow:
#   er_intern()  = har en rolle ud over Moderator og Ekstern grafiker, og er ikke slået fra
#   er_admin()   = har rollen Administrator
# Studios gamle "is_admin"-markering bruges ikke længere (én slags administrator, T3a).
def _deskflow_rpc(fn: str, authorization: str) -> bool:
    try:
        resp = requests.post(
            f"{SUPABASE_URL}/rest/v1/rpc/{fn}",
            headers={"Authorization": authorization, "apikey": SUPABASE_KEY, "Content-Type": "application/json"},
            json={},
            timeout=10,
        )
    except Exception:
        raise HTTPException(status_code=503, detail="Kunne ikke tjekke dine roller. Prøv igen om lidt.")
    return resp.ok and resp.json() is True


def require_intern(user: dict = Depends(require_login), authorization: str = Header(None)):
    if not _deskflow_rpc("er_intern", authorization):
        raise HTTPException(status_code=403, detail="Du har ikke adgang til Studio. Kontakt en administrator.")
    return user


def require_admin(user: dict = Depends(require_login), authorization: str = Header(None)):
    if not _deskflow_rpc("er_admin", authorization):
        raise HTTPException(status_code=403, detail="Kun administratorer har adgang til dette.")
    return user


def supabase_admin_headers():
    if not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=500,
            detail="Adminopsætningen mangler på serveren (SUPABASE_SERVICE_ROLE_KEY er ikke sat i .env).",
        )
    return {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }


# --- Microsoft Graph (SharePoint) ---
_graph_token_cache = {"token": None, "expires_at": 0}


def get_graph_token() -> str:
    now = time.time()
    if _graph_token_cache["token"] and _graph_token_cache["expires_at"] - 60 > now:
        return _graph_token_cache["token"]

    if not (MS_TENANT_ID and MS_CLIENT_ID and MS_CLIENT_SECRET):
        raise HTTPException(
            status_code=500,
            detail="SharePoint-opsætningen mangler på serveren (MS_TENANT_ID/MS_CLIENT_ID/MS_CLIENT_SECRET er ikke sat i .env).",
        )

    resp = requests.post(
        f"{MS_LOGIN_URL}/{MS_TENANT_ID}/oauth2/v2.0/token",
        data={
            "client_id": MS_CLIENT_ID,
            "client_secret": MS_CLIENT_SECRET,
            "scope": "https://graph.microsoft.com/.default",
            "grant_type": "client_credentials",
        },
        timeout=15,
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Kunne ikke logge på Microsoft Graph: {resp.text}")

    data = resp.json()
    _graph_token_cache["token"] = data["access_token"]
    _graph_token_cache["expires_at"] = now + data.get("expires_in", 3600)
    return _graph_token_cache["token"]


def graph_upload(folder_path: str, filename: str, data: bytes, conflict_behavior: str = "rename"):
    """Uploader én fil til en mappe i SharePoint-sitet via Microsoft Graph.
    Findes der i forvejen en fil med samme navn, tilføjer Graph selv et tal (ved "rename") —
    eller overskriver den tidligere fil (ved "replace", brugt når det er et "Prøv igen")."""
    token = get_graph_token()
    headers = {"Authorization": f"Bearer {token}"}
    item_path = f"{folder_path}/{filename}"
    size = len(data)

    session_resp = requests.post(
        f"{GRAPH_URL}/v1.0/sites/{SITE_ID}/drive/root:/{item_path}:/createUploadSession",
        headers=headers,
        json={"item": {"@microsoft.graph.conflictBehavior": conflict_behavior}},
        timeout=30,
    )
    if session_resp.status_code not in (200, 201):
        raise HTTPException(status_code=502, detail=f"Kunne ikke starte upload til SharePoint: {session_resp.text}")

    upload_url = session_resp.json()["uploadUrl"]

    chunk_size = 10 * 1024 * 1024  # 10 MB ad gangen
    result = None
    for start in range(0, size, chunk_size):
        end = min(start + chunk_size, size)
        chunk = data[start:end]
        chunk_headers = {
            "Content-Length": str(len(chunk)),
            "Content-Range": f"bytes {start}-{end - 1}/{size}",
        }
        chunk_resp = requests.put(upload_url, headers=chunk_headers, data=chunk, timeout=120)
        if chunk_resp.status_code not in (200, 201, 202):
            raise HTTPException(status_code=502, detail=f"Upload til SharePoint fejlede undervejs: {chunk_resp.text}")
        if chunk_resp.status_code in (200, 201):
            result = chunk_resp.json()

    return result


def embed_metadata(ext: str, data: bytes, keywords: str, person: str, location: str, copyright_notice: str) -> bytes:
    """Skriver Nøgleord, Person, Sted og Copyright ind i billedets IPTC/XMP-metadata
    med exiftool, og returnerer de ændrede bytes. Virker på tværs af filtyper, også RAW/NEF."""
    with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as tmp:
        tmp.write(data)
        tmp_path = tmp.name

    try:
        args = ["exiftool", "-m", "-overwrite_original", "-codedcharacterset=utf8"]

        for kw in [k.strip() for k in keywords.split(",") if k.strip()]:
            args.append(f"-IPTC:Keywords={kw}")
            args.append(f"-XMP-dc:Subject={kw}")

        for p in [p.strip() for p in person.split(",") if p.strip()]:
            args.append(f"-XMP-iptcExt:PersonInImage={p}")

        if location.strip():
            args.append(f"-IPTC:Sub-location={location.strip()}")
            args.append(f"-XMP-iptcCore:Location={location.strip()}")

        if copyright_notice.strip():
            args.append(f"-IPTC:CopyrightNotice={copyright_notice.strip()}")
            args.append(f"-XMP-dc:Rights={copyright_notice.strip()}")
            args.append(f"-EXIF:Copyright={copyright_notice.strip()}")

        args.append(tmp_path)

        try:
            result = subprocess.run(args, capture_output=True, text=True, timeout=60)
        except FileNotFoundError:
            raise HTTPException(
                status_code=500,
                detail="exiftool er ikke installeret på serveren. Kør 'sudo apt install -y libimage-exiftool-perl'.",
            )

        if result.returncode != 0:
            raise HTTPException(status_code=400, detail=f"Kunne ikke skrive metadata ind i filen: {result.stderr.strip()}")

        with open(tmp_path, "rb") as f:
            return f.read()
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass


def log_upload_attempt(
    user: dict,
    batch_time,
    title: str,
    initials: str,
    index: int,
    filename: str,
    folder_name,
    status: str,
    error_message,
):
    """Gemmer ét forsøg (ét billede) i log-tabellen 'uploads' i Supabase.
    Bruges til logsiden (afsnit: parti-oversigt + fejl-fane). Et nyt forsøg på samme
    plads (samme parti + løbenummer + bruger) OVERSKRIVER det forrige — det er derfor,
    et billede forsvinder fra fejl-fanen igen, når det lykkes med 'Prøv igen'.
    Logning må aldrig vælte selve uploaden, derfor fejler denne funktion aldrig højlydt."""
    try:
        row = {
            "user_id": user.get("id"),
            "user_email": user.get("email"),
            "batch_time": batch_time.isoformat() if hasattr(batch_time, "isoformat") else batch_time,
            "title": title,
            "initials": initials,
            "file_index": index,
            "original_filename": filename,
            "folder_name": folder_name,
            "status": status,
            "error_message": error_message,
        }
        headers = dict(supabase_admin_headers())
        headers["Prefer"] = "resolution=merge-duplicates"
        requests.post(
            f"{SUPABASE_URL}/rest/v1/uploads?on_conflict=batch_time,file_index,user_id",
            headers=headers,
            json=row,
            timeout=10,
        )
    except Exception:
        pass


def editorial_edition_date(now: datetime):
    """Avisugen følger ikke kalenderugen (mandag-søndag), men redaktionens egen uge:
    onsdag til tirsdag, med tryktid tirsdag kl. 14. Denne funktion regner ud, hvilken
    onsdag (udgivelsesdato) et billede uploadet på tidspunktet 'now' hører til:
    - Mandag og tirsdag FØR kl. 14 hører til den først kommende onsdag.
    - Tirsdag FRA kl. 14, samt onsdag-søndag, hører til onsdagen UGEN EFTER.
    Bruges til både ugenummeret og årstals-mappen i SharePoint, så et billede, der fx
    uploades sidst i december men hører til ugen efter nytår, lander i det rigtige
    (nye) års mappe, ikke i kalenderårets."""
    weekday = now.weekday()  # mandag=0 ... søndag=6, tirsdag=1
    days_until_tuesday = (1 - weekday) % 7
    next_press_deadline = (now + timedelta(days=days_until_tuesday)).replace(
        hour=14, minute=0, second=0, microsecond=0
    )
    if next_press_deadline < now:
        next_press_deadline += timedelta(days=7)
    return (next_press_deadline + timedelta(days=1)).date()


def build_folder_name(now: datetime, title: str, initials: str):
    """Laver mappenavnet efter den faste navngivning: ugeår-dato-klokken-Titel_Initialer,
    fx 5126-1012-0930-Julekoncert_TM. Ugenummer og årstal regnes ud fra redaktionens
    avisuge (onsdag-tirsdag, tryktid tirsdag kl. 14), ikke fra selve upload-tidspunktets
    rå kalenderdato - se editorial_edition_date ovenfor. Dato og klokkeslæt i selve
    mappenavnet er derimod det virkelige upload-tidspunkt, uændret."""
    edition_date = editorial_edition_date(now)
    iso_year, iso_week, _ = edition_date.isocalendar()
    weekyear = f"{iso_week:02d}{iso_year % 100:02d}"
    date_part = now.strftime("%d%m")
    time_part = now.strftime("%H%M")

    clean_title = graph_safe_name(title.strip()).replace(" ", "_")
    clean_initials = re.sub(r"[^A-Za-zÆØÅæøå]", "", initials.strip()).upper()

    if not clean_title:
        raise HTTPException(
            status_code=400,
            detail="Titlen ser tom ud, efter vi har fjernet ugyldige tegn. Tjek om der er sneget sig et specialtegn ind (fx fra autokorrektur), og prøv igen.",
        )
    if not clean_initials:
        raise HTTPException(
            status_code=400,
            detail="Initialerne ser tomme ud, efter vi har fjernet ugyldige tegn (kun bogstaver er tilladt). Tjek om der er sneget sig et specialtegn ind (fx ™ fra autokorrektur, hvis du skrev 'tm'), og prøv igen.",
        )

    folder_name = f"{weekyear}-{date_part}-{time_part}-{clean_title}_{clean_initials}"
    return iso_year, weekyear, folder_name


@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.post("/api/convert")
async def convert(file: UploadFile = File(...), user=Depends(require_intern)):
    """
    Tager imod ét billede (JPEG, PNG, HEIC, RAW/NEF m.fl.) og laver en webversion:
    - maks. 1200 px bred (skaleres ikke op, hvis det allerede er mindre)
    - JPEG, kvalitet 40
    - sRGB (ingen indlejret farveprofil, så browsere antager sRGB)
    - drejning rettet efter EXIF-orientering
    """
    data = await file.read()
    web_bytes = make_web_version(file.filename, data)

    base_name = safe_filename(file.filename.rsplit(".", 1)[0]) if file.filename else "billede"
    out_name = f"web_{base_name}.jpg"

    return StreamingResponse(
        io.BytesIO(web_bytes),
        media_type="image/jpeg",
        headers={"Content-Disposition": f'inline; filename="{out_name}"'},
    )


@app.post("/api/test-cms-upload")
async def test_cms_upload(
    file: UploadFile = File(...),
    title: str = Form(""),
    keywords: str = Form(""),
    person: str = Form(""),
    place: str = Form(""),
    copyright: str = Form(""),
    user=Depends(require_intern),
):
    """Trin 10 (forberedelse): sender ét billede til CMS'ets TESTMAPPE (dn-studios-test),
    uden for det almindelige 'Send til SharePoint'-flow. Bruges kun til at afprøve selve
    API-forbindelsen, når login til dn-studios-upload er kommet på plads i .env - rører
    aldrig den rigtige dn-studios-mappe og påvirker intet andet i programmet."""
    data = await file.read()
    web_bytes = make_web_version(file.filename, data)

    base_name = safe_filename(file.filename.rsplit(".", 1)[0]) if file.filename else "billede"
    out_name = f"web_{base_name}.jpg"

    result = cms_upload_image(
        out_name,
        web_bytes,
        "image/jpeg",
        title=title,
        keywords=keywords,
        person=person,
        place=place,
        copyright=copyright,
        folder=CMS_FOLDER_TEST,
    )
    return result


@app.post("/api/upload-to-sharepoint")
async def upload_to_sharepoint(
    file: UploadFile = File(...),
    title: str = Form(...),
    initials: str = Form(...),
    keywords: str = Form(""),
    person: str = Form(""),
    location: str = Form(""),
    copyright_notice: str = Form(""),
    batch_time: str = Form(...),
    index: int = Form(1),
    retry: str = Form("false"),
    user=Depends(require_intern),
):
    """
    Laver en webversion af billedet, skriver Nøgleord/Person/Sted/Copyright ind som
    IPTC/XMP-metadata i begge filer, og lægger BÅDE originalen og webversionen op i
    SharePoint (Teamwebsted), i mapper navngivet efter den faste konvention:
    Original/ÅR/ugeår/ugeår-dato-klokken-Titel_Initialer/
    Web/ÅR/ugeår/ugeår-dato-klokken-Titel_Initialer/

    `batch_time` er tidspunktet for HELE partiet (sat én gang af browseren, ikke
    genberegnet pr. fil), så alle billeder i samme parti lander i samme mappe.
    `index` er billedets placering i partiet (1, 2, 3 ...), brugt i filnavnet
    (...-org-3.nef, ...-web-3.jpg), så et "Prøv igen" rammer samme plads igen.
    `retry` ("true"/"false") afgør, om SharePoint skal overskrive en tidligere,
    fejlet/delvis upload på samme plads, i stedet for at oprette en dublet.
    """
    try:
        now = datetime.fromisoformat(batch_time)
    except ValueError:
        now = datetime.now()

    is_retry = retry.strip().lower() == "true"
    conflict_behavior = "replace" if is_retry else "rename"

    folder_name = None
    try:
        data = await file.read()
        web_bytes = make_web_version(file.filename, data)

        iso_year, weekyear, folder_name = build_folder_name(now, title, initials)

        original_folder = f"{SP_ROOT_FOLDER}/Original/{iso_year}/{weekyear}/{folder_name}"
        web_folder = f"{SP_ROOT_FOLDER}/Web/{iso_year}/{weekyear}/{folder_name}"

        original_ext = _extension(file.filename) or "jpg"
        original_name = f"{folder_name}-org-{index}.{original_ext}"
        web_name = f"{folder_name}-web-{index}.jpg"

        original_with_meta = embed_metadata(original_ext, data, keywords, person, location, copyright_notice)
        web_with_meta = embed_metadata("jpg", web_bytes, keywords, person, location, copyright_notice)

        graph_upload(original_folder, original_name, original_with_meta, conflict_behavior)
        graph_upload(web_folder, web_name, web_with_meta, conflict_behavior)
    except HTTPException as e:
        log_upload_attempt(user, now, title, initials, index, file.filename, folder_name, "fejl", str(e.detail))
        raise
    except Exception as e:
        log_upload_attempt(user, now, title, initials, index, file.filename, folder_name, "fejl", str(e))
        raise HTTPException(status_code=500, detail=f"Uventet fejl: {e}")

    log_upload_attempt(user, now, title, initials, index, file.filename, folder_name, "ok", None)

    return {
        "status": "ok",
        "mappe": folder_name,
        "original_sti": f"{original_folder}/{original_name}",
        "web_sti": f"{web_folder}/{web_name}",
    }


@app.get("/api/sharepoint/health")
async def sharepoint_health(user=Depends(require_intern)):
    """Tjekker, om SERVERENS forbindelse til SharePoint virker lige nu.
    Bruges til statuslampen i toppen af siden og til advarslen, før man forsøger at
    uploade. Henter bare et nyt Graph-token og spørger efter bibliotekets rod - hvis
    begge dele lykkes, er forbindelsen god."""
    try:
        token = get_graph_token()
        resp = requests.get(
            f"{GRAPH_URL}/v1.0/sites/{SITE_ID}/drive/root",
            headers={"Authorization": f"Bearer {token}"},
            timeout=10,
        )
        if not resp.ok:
            return {"connected": False}
    except Exception:
        return {"connected": False}

    return {"connected": True}


@app.get("/api/sharepoint/site-url")
async def sharepoint_site_url(user=Depends(require_intern)):
    """Henter den direkte adresse (webUrl) til selve "Studio online"-mappen i SharePoint,
    så knappen i toppen af siden kan åbne PRÆCIS den rigtige mappe i et nyt browservindue
    (med normalt Microsoft-login), i stedet for bare sitets forside. Sitets egen forside
    (webUrl på selve site-objektet) ender tit i SharePoints generiske "Start"-visning, som
    viser den mappe, man sidst har besøgt der - ikke nødvendigvis den rigtige. Derfor
    slår vi direkte op på mappen "Studio online" i dokumentbiblioteket og bruger DENS
    webUrl i stedet. Derfra kan man selv bruge SharePoints egen "Åbn i Stifinder/Finder"-
    funktion."""
    try:
        token = get_graph_token()
        resp = requests.get(
            f"{GRAPH_URL}/v1.0/sites/{SITE_ID}/drive/root:/{SP_ROOT_FOLDER}",
            headers={"Authorization": f"Bearer {token}"},
            timeout=10,
        )
        if not resp.ok:
            raise HTTPException(status_code=502, detail="Kunne ikke hente SharePoint-mappens adresse.")
        web_url = resp.json().get("webUrl")
        if not web_url:
            raise HTTPException(status_code=502, detail="Kunne ikke hente SharePoint-mappens adresse.")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Kunne ikke hente SharePoint-mappens adresse.")

    return {"webUrl": web_url}


@app.get("/api/log/batches")
async def log_batches(user=Depends(require_intern)):
    """Henter log-tabellen og grupperer rækkerne til ét parti pr. linje (samme parti =
    samme batch_time + titel + bruger), da Titel/tidspunkt er fælles for hele partiet."""
    resp = requests.get(
        f"{SUPABASE_URL}/rest/v1/uploads?select=*&order=batch_time.desc",
        headers=supabase_admin_headers(),
        timeout=15,
    )
    if not resp.ok:
        raise HTTPException(status_code=502, detail="Kunne ikke hente loggen.")

    batches = {}
    for row in resp.json():
        key = (row.get("batch_time"), row.get("user_id"), row.get("title"))
        if key not in batches:
            batches[key] = {
                "batch_time": row.get("batch_time"),
                "user_id": row.get("user_id"),
                "title": row.get("title"),
                "initials": row.get("initials"),
                "user_email": row.get("user_email"),
                "antal": 0,
                "antal_fejl": 0,
            }
        batches[key]["antal"] += 1
        if row.get("status") == "fejl":
            batches[key]["antal_fejl"] += 1

    result = sorted(batches.values(), key=lambda b: b["batch_time"] or "", reverse=True)
    return {"batches": result}


@app.get("/api/log/errors")
async def log_errors(user=Depends(require_intern)):
    """Henter kun de billeder, der stadig fejler. Et billede, der senere lykkes med
    'Prøv igen', overskriver sin egen fejl-række (se log_upload_attempt), og forsvinder
    derfor automatisk herfra."""
    resp = requests.get(
        f"{SUPABASE_URL}/rest/v1/uploads?select=*&status=eq.fejl&order=created_at.desc",
        headers=supabase_admin_headers(),
        timeout=15,
    )
    if not resp.ok:
        raise HTTPException(status_code=502, detail="Kunne ikke hente fejllisten.")

    return {"errors": resp.json()}


@app.post("/api/log/delete")
async def log_delete(
    batch_time: str = Form(...),
    user_id: str = Form(...),
    file_index: str = Form(""),
    admin=Depends(require_admin),
):
    """Sletter rækker i log-tabellen. Kun administratorer. Bruges to steder:
    - Fra Uploads-oversigten: file_index er tom, og hele partiet (alle billeder med samme
      batch_time + bruger) slettes på én gang.
    - Fra Fejl-fanen: file_index er sat, og kun det ene billede slettes.
    Siden sender ét kald pr. markeret række, så en fejl på én række ikke stopper resten."""
    params = {"batch_time": f"eq.{batch_time}", "user_id": f"eq.{user_id}"}
    if file_index != "":
        params["file_index"] = f"eq.{file_index}"

    resp = requests.delete(
        f"{SUPABASE_URL}/rest/v1/uploads",
        headers=supabase_admin_headers(),
        params=params,
        timeout=15,
    )
    if not resp.ok:
        raise HTTPException(status_code=502, detail="Kunne ikke slette.")

    return {"status": "ok"}


@app.get("/api/admin/users")
async def admin_list_users(admin=Depends(require_admin)):
    """Lister alle brugere (kun for administratorer)."""
    resp = requests.get(
        f"{SUPABASE_URL}/auth/v1/admin/users",
        headers=supabase_admin_headers(),
        timeout=15,
    )
    if not resp.ok:
        raise HTTPException(status_code=502, detail="Kunne ikke hente brugerlisten fra Supabase.")

    body = resp.json()
    raw_users = body.get("users", body) if isinstance(body, dict) else body

    users = []
    for u in raw_users:
        meta = u.get("user_metadata") or {}
        app_meta = u.get("app_metadata") or {}
        users.append({
            "id": u.get("id"),
            "email": u.get("email"),
            "full_name": meta.get("full_name", ""),
            "initials": meta.get("initials", ""),
            "is_admin": bool(app_meta.get("is_admin")),
            "created_at": u.get("created_at"),
            # confirmed_at er tom, så længe brugeren ikke har accepteret invitationen og
            # oprettet sin adgangskode endnu - det er det, vi viser "Afventer"-status ud fra.
            "confirmed_at": u.get("confirmed_at"),
        })

    return {"users": users}


@app.post("/api/admin/invite")
async def admin_invite(
    email: str = Form(...),
    full_name: str = Form(""),
    initials: str = Form(""),
    admin=Depends(require_admin),
):
    """Inviterer en ny kollega via e-mail (de sætter selv deres adgangskode via linket
    i mailen). Fulde navn og Initialer sættes med det samme, så de ikke selv skal køre
    konsol-kommandoen bagefter."""
    body = {
        "email": email.strip(),
        "data": {"full_name": full_name.strip(), "initials": initials.strip()},
    }
    resp = requests.post(
        f"{SUPABASE_URL}/auth/v1/invite",
        headers=supabase_admin_headers(),
        params={"redirect_to": APP_URL} if APP_URL else None,
        json=body,
        timeout=15,
    )
    if not resp.ok:
        try:
            detail = resp.json().get("msg") or resp.json().get("error_description") or "Kunne ikke sende invitationen."
        except ValueError:
            detail = "Kunne ikke sende invitationen."
        raise HTTPException(status_code=502, detail=detail)

    try:
        ny_id = resp.json().get("id")
    except ValueError:
        ny_id = None
    return {"status": "ok", "id": ny_id}


@app.post("/api/admin/users/{user_id}/update")
async def admin_update_user(
    user_id: str,
    full_name: str = Form(""),
    initials: str = Form(""),
    is_admin: str = Form("false"),
    admin=Depends(require_admin),
):
    """Retter en brugers Fulde navn/Initialer og admin-status. Henter først brugeren, så
    vi ikke ved et uheld sletter andre felter, vi ikke selv rører ved."""
    get_resp = requests.get(
        f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}",
        headers=supabase_admin_headers(),
        timeout=15,
    )
    if not get_resp.ok:
        raise HTTPException(status_code=404, detail="Brugeren blev ikke fundet.")

    current = get_resp.json()
    user_metadata = dict(current.get("user_metadata") or {})
    app_metadata = dict(current.get("app_metadata") or {})

    user_metadata["full_name"] = full_name.strip()
    user_metadata["initials"] = initials.strip()
    app_metadata["is_admin"] = is_admin.strip().lower() == "true"

    put_resp = requests.put(
        f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}",
        headers=supabase_admin_headers(),
        json={"user_metadata": user_metadata, "app_metadata": app_metadata},
        timeout=15,
    )
    if not put_resp.ok:
        raise HTTPException(status_code=502, detail="Kunne ikke opdatere brugeren.")

    return {"status": "ok"}


@app.post("/api/admin/users/{user_id}/send-password-reset")
async def admin_send_password_reset(user_id: str, email: str = Form(...), admin=Depends(require_admin)):
    """Sender en nulstillings-mail til brugeren. Bruger den almindelige (ikke-hemmelige)
    publishable key, da det er den samme vej som et 'Glemt adgangskode'-link ville bruge —
    kræver ikke service role-nøglen."""
    resp = requests.post(
        f"{SUPABASE_URL}/auth/v1/recover",
        params={"redirect_to": APP_URL} if APP_URL else None,
        headers={"apikey": SUPABASE_KEY, "Content-Type": "application/json"},
        json={"email": email.strip()},
        timeout=15,
    )
    if not resp.ok:
        raise HTTPException(status_code=502, detail="Kunne ikke sende nulstillings-mailen.")

    return {"status": "ok"}


@app.post("/api/admin/users/{user_id}/resend-invite")
async def admin_resend_invite(user_id: str, admin=Depends(require_admin)):
    """Gensender invitationsmailen til en bruger, der endnu ikke har accepteret sin
    oprindelige invitation (dvs. endnu ikke har oprettet en adgangskode). Supabase genbruger
    samme bruger og sender bare et nyt invitationslink."""
    get_resp = requests.get(
        f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}",
        headers=supabase_admin_headers(),
        timeout=15,
    )
    if not get_resp.ok:
        raise HTTPException(status_code=404, detail="Brugeren blev ikke fundet.")

    current = get_resp.json()
    email = current.get("email")
    if not email:
        raise HTTPException(status_code=404, detail="Brugeren har ingen e-mail registreret.")

    resp = requests.post(
        f"{SUPABASE_URL}/auth/v1/invite",
        headers=supabase_admin_headers(),
        params={"redirect_to": APP_URL} if APP_URL else None,
        json={"email": email, "data": current.get("user_metadata") or {}},
        timeout=15,
    )
    if not resp.ok:
        try:
            detail = resp.json().get("msg") or resp.json().get("error_description") or "Kunne ikke gensende invitationen."
        except ValueError:
            detail = "Kunne ikke gensende invitationen."
        raise HTTPException(status_code=502, detail=detail)

    return {"status": "ok"}


@app.delete("/api/admin/users/{user_id}")
async def admin_delete_user(user_id: str, admin=Depends(require_admin)):
    """Sletter en bruger permanent fra Supabase. Brugeren mister adgang med det samme -
    næste gang vedkommende prøver at logge ind (eller bruger en eksisterende session),
    bliver det afvist, fordi brugeren ikke længere findes. Kan ikke fortrydes."""
    if user_id == admin.get("id"):
        raise HTTPException(status_code=400, detail="Du kan ikke slette din egen bruger.")

    resp = requests.delete(
        f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}",
        headers=supabase_admin_headers(),
        timeout=15,
    )
    if not resp.ok:
        raise HTTPException(
            status_code=409,
            detail="Brugeren kunne ikke slettes. Har brugeren arbejdet i Deskflow (fx aftaler eller arbejdstid), så slå brugeren fra under Administration i stedet.",
        )

    return {"status": "ok"}
