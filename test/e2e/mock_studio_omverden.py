# Efterligning af Supabase (login + admin) og Microsoft (SharePoint) til den automatiske test af
# Studios billedtjeneste. Databasekald (rpc og uploads) sendes videre til den lokale PostgREST.
# Kun til test. Port 8790.
import base64, json, subprocess, uuid, os, hmac, hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
import urllib.request, urllib.error

PGRST = "http://localhost:3001"
SECRET = b"testhemmelighed-kun-lokalt-0123456789abcdef"
LOG = "/tmp/studio_mock.jsonl"   # alt, der "sendes" (uploads, invitationer, mails)
FEJL = "/tmp/studio_mock_fejl"    # findes filen, fejler upload af stier, der indeholder filens tekst
NEDE = "/tmp/studio_mock_nede"    # findes filen, er SharePoint "nede"

def b64(d): return base64.urlsafe_b64encode(d).rstrip(b"=").decode()
def jwt(claims):
    h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()); p = b64(json.dumps(claims).encode())
    return f"{h}.{p}.{b64(hmac.new(SECRET, f'{h}.{p}'.encode(), hashlib.sha256).digest())}"
SERVICE = jwt({"role": "service_role", "exp": 4102444800})
def sql(q): return subprocess.run(["psql", "-h", "/tmp/pg", "-p", "5433", "-U", "postgres", "-d", "e2e", "-Atc", q], capture_output=True, text=True).stdout.strip()
SP_FILER = {}   # sti -> bytes (efterlignet SharePoint)
def log(**k):
    with open(LOG, "a") as f: f.write(json.dumps(k) + "\n")
def sub_af(auth):
    try:
        p = auth.split(" ", 1)[1].split(".")[1]; p += "=" * (-len(p) % 4)
        return json.loads(base64.urlsafe_b64decode(p)).get("sub")
    except Exception: return None

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def svar(self, kode, data=None):
        b = json.dumps(data if data is not None else {}).encode()
        self.send_response(kode); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def krop(self):
        n = int(self.headers.get("Content-Length") or 0); return self.rfile.read(n) if n else b""
    def videre(self, metode, sti, auth):
        req = urllib.request.Request(PGRST + sti, data=self.krop() or None, method=metode,
            headers={"Authorization": auth, "Content-Type": "application/json", "Prefer": self.headers.get("Prefer", "")})
        try:
            with urllib.request.urlopen(req) as r: b = r.read(); kode = r.status
        except urllib.error.HTTPError as e: b = e.read(); kode = e.code
        self.send_response(kode); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def er_service(self): return self.headers.get("apikey") == "svc"

    def handle_one(self, m):
        u = urlparse(self.path); s = u.path; auth = self.headers.get("Authorization", "")
        # ── Supabase ──
        if s == "/auth/v1/user":
            uid = sub_af(auth)
            if not uid or not sql(f"select 1 from auth.users where id='{uid}'"): return self.svar(401, {"msg": "ugyldig"})
            return self.svar(200, {"id": uid, "email": sql(f"select email from auth.users where id='{uid}'"), "app_metadata": {}, "user_metadata": {}})
        if s.startswith("/rest/v1/rpc/"): return self.videre(m, s.replace("/rest/v1", "") + ("?" + u.query if u.query else ""), auth)
        if s.startswith("/rest/v1/uploads"):
            if not self.er_service(): return self.svar(401, {})
            return self.videre(m, "/uploads" + ("?" + u.query if u.query else ""), f"Bearer {SERVICE}")
        if s == "/auth/v1/admin/users" and m == "GET":
            if not self.er_service(): return self.svar(401, {})
            r = sql("select coalesce(json_agg(json_build_object('id', id, 'email', email, 'confirmed_at', confirmed_at, 'created_at', now(), 'user_metadata', raw_user_meta_data, 'app_metadata', '{}'::json)), '[]') from auth.users")
            return self.svar(200, {"users": json.loads(r)})
        if s.startswith("/auth/v1/admin/users/"):
            if not self.er_service(): return self.svar(401, {})
            uid = s.rsplit("/", 1)[1]
            if m == "GET":
                r = sql(f"select json_build_object('id', id, 'email', email, 'user_metadata', raw_user_meta_data) from auth.users where id='{uid}'")
                return self.svar(200, json.loads(r)) if r else self.svar(404, {})
            if m == "DELETE":
                r = subprocess.run(["psql", "-h", "/tmp/pg", "-p", "5433", "-U", "postgres", "-d", "e2e", "-v", "ON_ERROR_STOP=1", "-c", f"delete from auth.users where id='{uid}'"], capture_output=True, text=True)
                log(type="slet", id=uid, ok=r.returncode == 0)
                return self.svar(200 if r.returncode == 0 else 500, {})
        if s == "/auth/v1/invite":
            if not self.er_service(): return self.svar(401, {})
            d = json.loads(self.krop() or b"{}"); email = d["email"]
            uid = sql(f"select id from auth.users where email='{email}'")
            if not uid:
                uid = str(uuid.uuid4())
                sql(f"insert into auth.users (id, email, raw_user_meta_data, confirmed_at) values ('{uid}', '{email}', '{json.dumps(d.get('data', {}))}', null)")
            log(type="invitation", email=email, redirect=u.query)
            return self.svar(200, {"id": uid, "email": email})
        if s == "/auth/v1/recover":
            d = json.loads(self.krop() or b"{}"); log(type="nulstil", email=d.get("email"), redirect=u.query)
            return self.svar(200, {})
        # ── Microsoft ──
        if s.endswith("/oauth2/v2.0/token"):
            self.krop(); return self.svar(200, {"access_token": "ms-test", "expires_in": 3600})
        if "/drive/root" in s and ":/createUploadSession" in s:
            self.krop()
            sti = s.split("/drive/root:/", 1)[1].rsplit(":/createUploadSession", 1)[0]
            if os.path.exists(FEJL) and open(FEJL).read().strip() in sti: return self.svar(500, {"error": "SharePoint testfejl"})
            return self.svar(200, {"uploadUrl": f"http://localhost:8790/upload/{sti}"})
        if s.startswith("/upload/"):
            data = self.krop(); sti = s[len("/upload/"):]; log(type="sharepoint", sti=sti, bytes=len(data))
            from urllib.parse import unquote
            SP_FILER[unquote(sti)] = data
            return self.svar(201, {"id": "x"})
        if s.endswith(":/children"):
            from urllib.parse import unquote
            mappe = unquote(s.split("/drive/root:/", 1)[1].rsplit(":/children", 1)[0])
            filer = [{"id": base64.urlsafe_b64encode(k.encode()).decode(), "name": k.rsplit("/", 1)[1], "size": len(v)} for k, v in SP_FILER.items() if k.rsplit("/", 1)[0] == mappe]
            return self.svar(200 if filer else 404, {"value": filer})
        if "/drive/items/" in s:
            del_ = s.split("/drive/items/", 1)[1]; iid, _, rest = del_.partition("/")
            sti = base64.urlsafe_b64decode(iid.encode()).decode()
            if m == "DELETE": SP_FILER.pop(sti, None); log(type="sp-slet", sti=sti); return self.svar(204, {})
            if rest == "content":
                b = SP_FILER.get(sti, b""); self.send_response(200); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); return
        if s.endswith("/drive/root"):
            return self.svar(503 if os.path.exists(NEDE) else 200, {})
        if "/drive/root:/" in s:
            return self.svar(200, {"webUrl": "https://example.com/sharepoint/Studio-online"})
        return self.svar(404, {"fejl": s})

    def do_GET(self): self.handle_one("GET")
    def do_POST(self): self.handle_one("POST")
    def do_PUT(self): self.handle_one("PUT")
    def do_DELETE(self): self.handle_one("DELETE")
    def do_PATCH(self): self.handle_one("PATCH")

ThreadingHTTPServer(("127.0.0.1", 8790), H).serve_forever()
