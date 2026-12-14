#!/usr/bin/python3
"""SetOS: beheerpaneel voor Debian. Alleen de standaardbibliotheek en python3-pam."""
import grp, ipaddress, json, os, pwd, re, secrets, shutil, socket, subprocess, threading, time
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import PAM   # uit het Debian-pakket python3-pam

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

NAAM = re.compile(r"[a-z_][a-z0-9_-]{0,30}")
beheer_slot = threading.Lock()

class Fout(Exception):
    pass

def voer(*cmd, invoer=None):
    try:
        r = subprocess.run(cmd, input=invoer, capture_output=True, text=True, timeout=30, env={**os.environ, "LANG": "C"})
    except (OSError, subprocess.SubprocessError):
        raise Fout(f"{cmd[0]} is niet gelukt")
    if r.returncode:
        raise Fout((r.stderr or r.stdout).strip().split("\n")[-1][:200] or f"{cmd[0]} is niet gelukt")

def gewone_gebruikers():
    """Alleen mensen: geen root en geen systeemaccounts."""
    return [u for u in pwd.getpwall() if 1000 <= u.pw_uid < 60000 and not u.pw_shell.endswith(("nologin", "/false"))]

def in_groep(u, groep):
    try:
        return grp.getgrnam(groep).gr_gid in os.getgrouplist(u.pw_name, u.pw_gid)
    except KeyError:
        return False

def gebruikerslijst():
    return [{"naam": u.pw_name, "volledig": u.pw_gecos.split(",")[0], "map": u.pw_dir,
             "sudo": in_groep(u, "sudo"), "setos": in_groep(u, "setos")}
            for u in sorted(gewone_gebruikers(), key=lambda u: u.pw_name)]

def zet_wachtwoord(naam, ww):
    if len(ww) < 8 or any(c in ww for c in "\r\n\0"):
        raise Fout("Het wachtwoord moet minstens 8 tekens zijn")
    voer("chpasswd", invoer=f"{naam}:{ww}\n")
    if shutil.which("smbpasswd"):   # zelfde wachtwoord voor de netwerkmappen
        voer("smbpasswd", "-s", "-a", naam, invoer=f"{ww}\n{ww}\n")

def beheer(actie, d, zelf):
    naam = str(d.get("naam", ""))
    if not NAAM.fullmatch(naam):
        raise Fout("Gebruik kleine letters, cijfers, - of _ en begin met een letter")
    if actie == "nieuw":
        volledig = str(d.get("volledig", "")).strip()
        if len(volledig) > 80 or any(c in volledig for c in ":,\r\n\0"):
            raise Fout("Die volledige naam kan niet")
        ww = str(d.get("wachtwoord", ""))
        if len(ww) < 8:
            raise Fout("Het wachtwoord moet minstens 8 tekens zijn")
        voer("useradd", "--create-home", "--shell", "/bin/bash", "--comment", volledig, naam)
        try:
            zet_wachtwoord(naam, ww)
            if d.get("setos") is True:
                voer("gpasswd", "-a", naam, "setos")
        except Fout:
            voer("userdel", "--remove", naam)
            raise
        return
    if naam not in [u.pw_name for u in gewone_gebruikers()]:
        raise Fout("Deze gebruiker kan niet worden aangepast")
    if actie == "wachtwoord":
        zet_wachtwoord(naam, str(d.get("wachtwoord", "")))
    elif actie == "toegang":
        if naam == zelf:
            raise Fout("Je kunt je eigen toegang niet aanpassen")
        voer("gpasswd", "-a" if d.get("setos") is True else "-d", naam, "setos")
    elif actie == "verwijder":
        if naam == zelf:
            raise Fout("Je kunt jezelf niet verwijderen")
        if shutil.which("smbpasswd"):
            subprocess.run(["smbpasswd", "-x", naam], capture_output=True, timeout=30)
        vergeet_in_shares(naam)   # een nieuwe gebruiker met dezelfde naam erft niets
        voer("userdel", naam)   # de persoonlijke map blijft bewaard
    else:
        raise Fout("Onbekende actie")
    if actie != "wachtwoord" or naam != zelf:   # die persoon moet opnieuw inloggen
        with slot:
            for t in [t for t, s in sessies.items() if s[0] == naam]:
                sessies.pop(t, None)

SHARE_NAAM = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,30}")
SHARE_MAP = "/srv/setos"
SHARE_DB = "/var/lib/setos/shares.json"
SMB_EXTRA = "/etc/samba/setos.conf"
SMB_HOOFD = "/etc/samba/smb.conf"
EIGENAAR = "setos-data"   # alle bestanden in de shares; Samba bepaalt wie erbij mag

def lees_shares():
    try:
        with open(SHARE_DB) as f:
            return json.load(f)
    except OSError:
        return {"thuis": False, "shares": {}}

def smb_tekst(db):
    t = ["# Beheerd door SetOS, wijzigingen hier worden overschreven",
         "[homes]", f"   available = {'yes' if db['thuis'] else 'no'}", "   read only = yes", "   valid users = %S"]
    for naam, rechten in sorted(db["shares"].items()):
        mag = sorted(rechten)
        schrijft = [g for g in mag if rechten[g] == "schrijven"]
        t += ["", f"[{naam}]", f"   path = {SHARE_MAP}/{naam}",
              # zonder namen zou Samba iedereen toelaten, dus dan staat de share uit
              f"   available = {'yes' if mag else 'no'}", f"   valid users = {' '.join(mag)}",
              "   read only = yes", f"   write list = {' '.join(schrijft)}", "   guest ok = no",
              f"   force user = {EIGENAAR}", f"   force group = {EIGENAAR}",
              "   create mask = 0660", "   directory mask = 0770"]
    return "\n".join(t) + "\n"

def schrijf(pad, tekst):
    with open(pad + ".nieuw", "w") as f:
        f.write(tekst)
    os.replace(pad + ".nieuw", pad)

def bewaar_shares(db):
    if not shutil.which("smbd"):
        raise Fout("Samba is niet geïnstalleerd")
    os.makedirs(os.path.dirname(SHARE_DB), exist_ok=True)
    schrijf(SMB_EXTRA, smb_tekst(db))
    with open(SMB_HOOFD) as f:
        hoofd = f.read()
    if f"include = {SMB_EXTRA}" not in hoofd:
        schrijf(SMB_HOOFD, hoofd.rstrip("\n") + f"\n\ninclude = {SMB_EXTRA}\n")
    voer("testparm", "-s")
    schrijf(SHARE_DB, json.dumps(db))
    subprocess.run(["smbcontrol", "all", "reload-config"], capture_output=True, timeout=30)

def smb_gebruikers():
    try:
        r = subprocess.run(["pdbedit", "-L"], capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.SubprocessError):
        return set()
    return {regel.split(":")[0] for regel in r.stdout.splitlines()}

def bestaande_secties():
    r = subprocess.run(["testparm", "-s"], capture_output=True, text=True, timeout=15)
    return {m.lower() for m in re.findall(r"^\[(.+)\]$", r.stdout, re.M)}

def shareoverzicht():
    db, klaar = lees_shares(), smb_gebruikers()
    return {"samba": bool(shutil.which("smbd")), "thuis": db["thuis"],
            "shares": [{"naam": n, "map": f"{SHARE_MAP}/{n}", "rechten": r} for n, r in sorted(db["shares"].items(), key=lambda x: x[0].lower())],
            "gebruikers": [{"naam": u.pw_name, "smb": u.pw_name in klaar} for u in sorted(gewone_gebruikers(), key=lambda u: u.pw_name)]}

def beheer_shares(actie, d):
    db = lees_shares()
    if actie == "thuis":
        db["thuis"] = d.get("aan") is True
        return bewaar_shares(db)
    naam = str(d.get("naam", ""))
    if not SHARE_NAAM.fullmatch(naam):
        raise Fout("Gebruik letters, cijfers, - of _ (geen spaties)")
    if actie == "nieuw":
        if not shutil.which("smbd"):
            raise Fout("Samba is niet geïnstalleerd")
        bezet = {n.lower() for n in db["shares"]} | bestaande_secties() | {"global", "homes", "printers"} | {u.pw_name.lower() for u in pwd.getpwall()}
        if naam.lower() in bezet:
            raise Fout("Die naam is al in gebruik")
        try:
            pwd.getpwnam(EIGENAAR)
        except KeyError:
            voer("useradd", "--system", "--user-group", "--no-create-home", "--shell", "/usr/sbin/nologin", EIGENAAR)
        pad = f"{SHARE_MAP}/{naam}"
        if os.path.islink(pad):
            raise Fout("Die map is een verwijzing en kan niet gedeeld worden")
        os.makedirs(pad, exist_ok=True)
        shutil.chown(pad, EIGENAAR, EIGENAAR)
        os.chmod(pad, 0o770)
        db["shares"][naam] = {}
    elif naam not in db["shares"]:
        raise Fout("Deze share bestaat niet")
    elif actie == "rechten":
        rechten = d.get("rechten")
        mensen = {u.pw_name for u in gewone_gebruikers()}
        if not isinstance(rechten, dict) or any(g not in mensen or r not in ("geen", "lezen", "schrijven") for g, r in rechten.items()):
            raise Fout("Ongeldige rechten")
        db["shares"][naam] = {g: r for g, r in rechten.items() if r != "geen"}
    elif actie == "verwijder":
        del db["shares"][naam]   # de map en de bestanden blijven staan
    else:
        raise Fout("Onbekende actie")
    bewaar_shares(db)

def vergeet_in_shares(naam):
    db = lees_shares()
    if any(naam in r for r in db["shares"].values()):
        for r in db["shares"].values():
            r.pop(naam, None)
        bewaar_shares(db)

def controleer(naam, ww):
    """Wachtwoord en account controleren via PAM."""
    def gesprek(auth, vragen, data):
        return [(ww, 0) if soort in (PAM.PAM_PROMPT_ECHO_OFF, PAM.PAM_PROMPT_ECHO_ON) else ("", 0) for _, soort in vragen]
    try:
        auth = PAM.pam()
        auth.start("setos")
        auth.set_item(PAM.PAM_USER, naam)
        auth.set_item(PAM.PAM_CONV, gesprek)
        auth.authenticate()
        auth.acct_mgmt()
        return True
    except PAM.error:
        return False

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
        if pad == "/api/gebruikers":
            naam = self.gebruiker()
            if not naam:
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            return self.antwoord(200, {"gebruikers": gebruikerslijst(), "zelf": naam})
        if pad == "/api/shares":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            return self.antwoord(200, shareoverzicht())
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
        if self.path.startswith(("/api/gebruikers/", "/api/shares/")):
            zelf = self.gebruiker()
            if not zelf:
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            try:
                lengte = int(self.headers.get("Content-Length", 0))
                if not 0 < lengte <= 65536 or "application/json" not in self.headers.get("Content-Type", ""):
                    raise ValueError
                d = json.loads(self.rfile.read(lengte))
                if not isinstance(d, dict):
                    raise ValueError
            except ValueError:
                return self.antwoord(400, {"fout": "Ongeldige aanvraag"})
            try:
                with beheer_slot:
                    _, _, deel, actie = self.path.split("/", 3)
                    beheer_shares(actie, d) if deel == "shares" else beheer(actie, d, zelf)
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            return self.antwoord(200, {})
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
        if not (controleer(naam, ww) and mag_beheren(naam)):
            return self.antwoord(401, {"fout": "Inloggen is niet gelukt"})
        with slot:
            fouten.pop(ip, None)
            t = secrets.token_urlsafe(32)
            sessies[t] = (naam, time.time() + DUUR)
        self.antwoord(200, {}, extra=[("Set-Cookie", f"setos={t}; Path=/; HttpOnly; SameSite=Strict; Max-Age={DUUR}")])

if __name__ == "__main__":
    threading.Thread(target=meet_cpu, daemon=True).start()
    threading.Thread(target=tel_updates, daemon=True).start()
    if shutil.which("smbd") and not os.path.exists(SMB_EXTRA):
        try:   # eerste start: persoonlijke mappen staan echt uit, ook vóór de eerste share
            bewaar_shares(lees_shares())
        except (Fout, OSError) as f:
            print("Samba instellen is niet gelukt:", f, flush=True)
    ThreadingHTTPServer(("0.0.0.0", POORT), Aanvraag).serve_forever()
