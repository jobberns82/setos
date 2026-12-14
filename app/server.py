#!/usr/bin/python3
"""SetOS: beheerpaneel voor Debian. Alleen de standaardbibliotheek en python3-pam."""
import grp, ipaddress, json, os, pwd, re, secrets, shutil, socket, subprocess, threading, time
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import pam

HIER = os.path.dirname(os.path.abspath(__file__))
WEB = os.environ.get("SETOS_WEB") or os.path.join(HIER, "..", "web")
if not os.path.isdir(WEB):
    WEB = "/usr/share/setos/web"
POORT = int(os.environ.get("SETOS_POORT", "8090"))
GROEPEN = ("sudo", "setos")
DUUR = 12 * 3600
sessies, fouten, slot = {}, {}, threading.Lock()
updates = {"aantal": None}

def versie():
    for p in (os.path.join(HIER, "VERSIE"), os.path.join(HIER, "..", "VERSIE")):
        try:
            return open(p).read().strip()
        except OSError:
            pass
    return "?"

def lees(pad, anders=""):
    try:
        with open(pad) as f:
            return f.read()
    except OSError:
        return anders

def mag_beheren(naam):
    """Alleen root en leden van de groep sudo of setos."""
    try:
        u = pwd.getpwnam(naam)
    except KeyError:
        return False
    if u.pw_uid == 0:
        return True
    namen = set()
    for gid in os.getgrouplist(naam, u.pw_gid):
        try:
            namen.add(grp.getgrgid(gid).gr_name)
        except KeyError:
            pass
    return bool(namen.intersection(GROEPEN))

def cpu_tijden():
    v = [int(x) for x in lees("/proc/stat").split("\n")[0].split()[1:9]]
    return sum(v), v[3] + v[4]

cpu_nu = {"pct": 0}

def meet_cpu():
    vorig = cpu_tijden()
    while True:
        time.sleep(2)
        nu = cpu_tijden()
        totaal, stil = nu[0] - vorig[0], nu[1] - vorig[1]
        vorig = nu
        cpu_nu["pct"] = round(100 * (totaal - stil) / totaal) if totaal else 0

def tel_updates():
    while True:
        try:
            r = subprocess.run(["apt", "list", "--upgradable"], capture_output=True, text=True, timeout=120,
                               env={**os.environ, "LANG": "C"})
            updates["aantal"] = sum("upgradable from" in x for x in r.stdout.splitlines()) if r.returncode == 0 else None
        except (OSError, subprocess.SubprocessError):
            updates["aantal"] = None
        time.sleep(600)

def temperatuur():
    basis = "/sys/class/hwmon"
    for d in sorted(os.listdir(basis)) if os.path.isdir(basis) else []:
        if lees(f"{basis}/{d}/name").strip() in ("coretemp", "k10temp", "cpu_thermal"):
            w = lees(f"{basis}/{d}/temp1_input").strip()
            if w:
                return round(int(w) / 1000)
    return None

def schijven():
    uit, gezien = [], set()
    for regel in lees("/proc/mounts").splitlines():
        bron, pad, soort = regel.split()[:3]
        if soort in ("squashfs", "iso9660") or not bron.startswith("/dev/") or bron.startswith("/dev/loop") or bron in gezien or pad.startswith("/boot"):
            continue
        gezien.add(bron)
        pad = re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), pad)
        try:
            t = shutil.disk_usage(pad)
        except OSError:
            continue
        uit.append({"naam": "Systeem" if pad == "/" else os.path.basename(pad), "pad": pad,
                    "soort": soort, "gebruikt": t.used, "totaal": t.total})
    return sorted(uit, key=lambda s: (s["pad"] != "/", s["pad"]))

def dienst(naam):
    try:
        r = subprocess.run(["systemctl", "show", "-p", "LoadState", "-p", "ActiveState", naam],
                           capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return "onbekend"
    d = dict(x.split("=", 1) for x in r.stdout.splitlines() if "=" in x)
    if d.get("LoadState") != "loaded":
        return "niet geïnstalleerd"
    return "actief" if d.get("ActiveState") == "active" else "gestopt"

def status():
    mem = {k: int(v.split()[0]) * 1024 for k, v in (x.split(":", 1) for x in lees("/proc/meminfo").splitlines())}
    os_info = dict(x.split("=", 1) for x in lees("/etc/os-release").splitlines() if "=" in x)
    return {"naam": socket.gethostname(), "systeem": os_info.get("PRETTY_NAME", "Linux").strip('"'),
            "aan": int(float(lees("/proc/uptime", "0").split()[0])), "cpu": cpu_nu["pct"], "kernen": os.cpu_count(),
            "geheugen": {"gebruikt": mem["MemTotal"] - mem["MemAvailable"], "totaal": mem["MemTotal"]},
            "temperatuur": temperatuur(), "schijven": schijven(), "updates": updates["aantal"],
            "samba": dienst("smbd"), "docker": dienst("docker")}

BESTANDEN = {"/": ("index.html", "text/html"), "/login": ("login.html", "text/html"),
             "/stijl.css": ("stijl.css", "text/css"), "/app.js": ("app.js", "text/javascript"),
             "/thema.js": ("thema.js", "text/javascript"), "/login.js": ("login.js", "text/javascript"),
             "/icon.svg": ("icon.svg", "image/svg+xml")}

class Aanvraag(BaseHTTPRequestHandler):
    server_version, sys_version, timeout = "SetOS", "", 30

    def log_message(self, *a):
        pass

    def antwoord(self, code, inhoud=b"", soort="application/json", extra=()):
        if isinstance(inhoud, (dict, list)):
            inhoud = json.dumps(inhoud).encode()
        self.send_response(code)
        for k, v in [("Content-Type", soort + "; charset=utf-8"), ("Content-Length", str(len(inhoud))),
                     ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"),
                     ("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"),
                     *extra]:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(inhoud)

    def lokaal(self):
        """Alleen vanaf het thuisnetwerk, via een IP-adres of lokale naam."""
        ip = ipaddress.ip_address(self.client_address[0])
        host = self.headers.get("Host", "").rsplit(":", 1)[0].strip("[]").lower()
        try:
            ipaddress.ip_address(host)
            goede_host = True
        except ValueError:
            goede_host = "." not in host or host.endswith((".local", ".lan", ".home.arpa"))
        via_proxy = self.headers.get("X-Forwarded-For") or self.headers.get("Cf-Connecting-Ip")
        return (ip.is_private or ip.is_loopback) and goede_host and not via_proxy

    def token(self):
        c = cookies.SimpleCookie()
        try:
            c.load(self.headers.get("Cookie", ""))
        except cookies.CookieError:
            return None
        return c["setos"].value if "setos" in c else None

    def gebruiker(self):
        s = sessies.get(self.token())
        return s[0] if s and s[1] > time.time() and mag_beheren(s[0]) else None

    def do_GET(self):
        if not self.lokaal():
            return self.antwoord(403, {"fout": "Alleen vanaf het thuisnetwerk"})
        pad = self.path.split("?")[0]
        if pad == "/api/versie":
            return self.antwoord(200, {"versie": versie()})
        if pad == "/api/status":
            naam = self.gebruiker()
            if not naam:
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            return self.antwoord(200, {**status(), "gebruiker": naam, "versie": versie()})
        if pad == "/" and not self.gebruiker():
            return self.antwoord(302, extra=[("Location", "/login")])
        if pad in BESTANDEN:
            naam, soort = BESTANDEN[pad]
            with open(os.path.join(WEB, naam), "rb") as f:
                return self.antwoord(200, f.read(), soort)
        self.antwoord(404, {"fout": "Niet gevonden"})

    def do_POST(self):
        if not self.lokaal():
            return self.antwoord(403, {"fout": "Alleen vanaf het thuisnetwerk"})
        herkomst = self.headers.get("Origin")
        if herkomst and herkomst.split("://", 1)[-1] != self.headers.get("Host"):
            return self.antwoord(403, {"fout": "Verkeerde herkomst"})
        if self.path == "/api/uitloggen":
            sessies.pop(self.token(), None)
            return self.antwoord(200, {}, extra=[("Set-Cookie", "setos=; Path=/; Max-Age=0")])
        if self.path != "/api/login":
            return self.antwoord(404, {"fout": "Niet gevonden"})
        ip = self.client_address[0]
        try:
            lengte = int(self.headers.get("Content-Length", 0))
            if not 0 < lengte <= 4096 or "application/json" not in self.headers.get("Content-Type", ""):
                raise ValueError
            d = json.loads(self.rfile.read(lengte))
            naam, ww = str(d["gebruiker"]), str(d["wachtwoord"])
        except (ValueError, KeyError, TypeError):
            return self.antwoord(400, {"fout": "Ongeldige aanvraag"})
        with slot:
            recent = [t for t in fouten.get(ip, []) if t > time.time() - 300]
            if len(recent) >= 5:
                return self.antwoord(429, {"fout": "Te veel pogingen, wacht 5 minuten"})
            fouten[ip] = recent + [time.time()]
        if not (pam.pam().authenticate(naam, ww, service="setos") and mag_beheren(naam)):
            return self.antwoord(401, {"fout": "Inloggen is niet gelukt"})
        with slot:
            fouten.pop(ip, None)
            t = secrets.token_urlsafe(32)
            sessies[t] = (naam, time.time() + DUUR)
        self.antwoord(200, {}, extra=[("Set-Cookie", f"setos={t}; Path=/; HttpOnly; SameSite=Strict; Max-Age={DUUR}")])

if __name__ == "__main__":
    threading.Thread(target=meet_cpu, daemon=True).start()
    threading.Thread(target=tel_updates, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", POORT), Aanvraag).serve_forever()
