"""Containers in SetOS: overzicht, bediening, logs, updates, opruimen en een terminal per container.

Verwerkt uit Dock. Alleen de standaardbibliotheek. Apps die in SetOS zijn gemaakt (Docker Compose) worden
per app bijgewerkt met `compose pull` en `compose up -d`; zo blijft het compose-bestand de bron van waarheid.
"""
import base64, fcntl, hashlib, json, os, platform, pty, re, select, signal, struct, subprocess, termios, threading, time
import urllib.error, urllib.parse, urllib.request

STAAT = "/var/lib/setos/containers.json"
ARCH = {"x86_64": "amd64", "aarch64": "arm64", "armv7l": "arm"}.get(platform.machine(), platform.machine())
ID = re.compile(r"[0-9a-f]{12,64}")
GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_TERMINALS = 5
dep = {}   # Fout, schrijf, lees, apps_map, app_taak, taken, controleer, wachtwoord_ok, logs, appnamen

staat = {
    "instelling": {"interval": 60, "venster": {"aan": False, "van": "03:00", "tot": "05:00"}},
    "auto": {},       # appnaam -> True: automatisch bijwerken
    "resultaat": {},  # containernaam -> {status, notitie, huidig, volgend, rd, bron, om}
    "terug": {},      # appnaam -> {containernaam: {id, ref}}: de vorige versie
    "overslaan": {},  # containernaam -> digest van de overgeslagen versie
    "heal": {},       # containernaam -> True: herstarten als de container ongezond blijft
    "geschiedenis": [],
    "laatste": None,
}
slot = threading.RLock()
controleert = {"bezig": False}
statistiek = {}     # korte id -> {"cpu": .., "mem": .., "limiet": ..}
gezien = {"om": 0}  # laatste keer dat de pagina is opgevraagd; zolang niemand kijkt meten we niet
terminals = {"open": 0}
ongezond = {}       # containernaam -> sinds wanneer
herstarts = {}      # containernaam -> tijden van automatisch herstarten


def Fout(*a):
    return dep["Fout"](*a)


def init(**d):
    dep.update(d)
    try:
        with open(STAAT) as f:
            for k, v in json.load(f).items():
                if k in staat:
                    staat[k] = v
    except (OSError, ValueError):
        pass
    threading.Thread(target=meet, daemon=True).start()
    threading.Thread(target=rooster, daemon=True).start()


def bewaar():
    with slot:
        try:
            os.makedirs(os.path.dirname(STAAT), exist_ok=True)
            dep["schrijf"](STAAT, json.dumps(staat))
        except OSError:
            pass


# ---------- docker ----------
def docker(*args, tijd=30, invoer=None):
    return subprocess.run(["docker", *args], capture_output=True, text=True, timeout=tijd, input=invoer)


def regel_fout(r):
    return ((r.stderr or r.stdout).strip().splitlines() or ["Docker gaf een fout"])[-1][:300]


def inspecteer():
    r = docker("ps", "-aq", tijd=20)
    ids = r.stdout.split()
    if r.returncode or not ids:
        return []
    r = docker("inspect", *ids, tijd=40)
    try:
        return json.loads(r.stdout) if r.returncode == 0 else []
    except ValueError:
        return []


def poorten_van(i):
    if (i.get("HostConfig") or {}).get("NetworkMode") == "host":
        return ["host"]
    uit = set()
    for p, bind in ((i.get("NetworkSettings") or {}).get("Ports") or {}).items():
        for b in bind or []:
            if b.get("HostPort"):
                uit.add(int(b["HostPort"]))
    return sorted(uit)


def containerlijst():
    apps = dep["appnamen"]()
    uit = []
    for i in inspecteer():
        naam = i["Name"].lstrip("/")
        st = i.get("State") or {}
        lab = (i.get("Config") or {}).get("Labels") or {}
        project = lab.get("com.docker.compose.project", "")
        s = statistiek.get(i["Id"][:12], {})
        res = staat["resultaat"].get(naam) or {}
        if res.get("status") == "update" and staat["overslaan"].get(naam) == res.get("rd"):
            res = {**res, "status": "overgeslagen"}
        uit.append({
            "id": i["Id"], "naam": naam, "image": (i.get("Config") or {}).get("Image", ""),
            "status": st.get("Status", "?"), "gezond": (st.get("Health") or {}).get("Status"),
            "sinds": st.get("StartedAt") if st.get("Running") else None,
            "poorten": poorten_van(i), "project": project, "dienst": lab.get("com.docker.compose.service", ""),
            "app": project if project in apps else "", "cpu": s.get("cpu"), "mem": s.get("mem"),
            "update": res, "heal": bool(staat["heal"].get(naam)),
        })
    return uit


def overzicht():
    gezien["om"] = time.time()
    lijst = containerlijst()
    apps = {}
    for c in lijst:
        if c["app"]:
            a = apps.setdefault(c["app"], {"naam": c["app"], "auto": bool(staat["auto"].get(c["app"])),
                                          "terug": bool(staat["terug"].get(c["app"])), "update": False})
            a["update"] = a["update"] or c["update"].get("status") == "update"
    for naam in dep["appnamen"]():
        apps.setdefault(naam, {"naam": naam, "auto": bool(staat["auto"].get(naam)), "terug": bool(staat["terug"].get(naam)), "update": False})
    with slot:
        return {"containers": lijst, "apps": sorted(apps.values(), key=lambda a: a["naam"]),
                "controle": {"bezig": controleert["bezig"], "laatste": staat["laatste"]},
                "instelling": staat["instelling"], "geschiedenis": staat["geschiedenis"][:30]}


def app_update(naam):
    """Is er voor deze SetOS-app een nieuwere versie van een van de images?"""
    ns = {c["naam"] for c in containerlijst() if c["app"] == naam}
    return any(staat["resultaat"].get(n, {}).get("status") == "update" and staat["overslaan"].get(n) != staat["resultaat"][n].get("rd") for n in ns)


def kies(cid):
    if not ID.fullmatch(str(cid)):
        raise Fout("Onbekende container")
    for c in containerlijst():
        if c["id"].startswith(cid):
            return c
    raise Fout("Deze container bestaat niet (meer)")


# ---------- bediening ----------
def doe(cid, actie):
    c = kies(cid)
    if actie == "remove" and c["status"] == "running":
        raise Fout("Stop de container eerst")
    r = docker({"start": "start", "stop": "stop", "restart": "restart", "remove": "rm"}[actie], c["id"], tijd=90)
    if r.returncode:
        raise Fout(regel_fout(r))
    if actie == "remove":
        with slot:
            for k in ("resultaat", "overslaan", "heal"):
                staat[k].pop(c["naam"], None)
            bewaar()
    print(f"Containers: {actie} {c['naam']}", flush=True)


def logs(cid, tail=300):
    c = kies(cid)
    r = docker("logs", "--timestamps", "--tail", str(max(10, min(int(tail), 2000))), c["id"], tijd=30)
    return (r.stdout + r.stderr)[-200000:]


# ---------- statistiek ----------
def eenheid(t):
    m = re.fullmatch(r"([\d.]+)\s*([KMGT]?i?B)", t.strip())
    if not m:
        return None
    return float(m.group(1)) * {"B": 1, "KB": 1e3, "KiB": 1024, "MB": 1e6, "MiB": 1024 ** 2, "GB": 1e9, "GiB": 1024 ** 3, "TB": 1e12, "TiB": 1024 ** 4}[m.group(2)]


def meet():
    while True:
        time.sleep(6)
        if time.time() - gezien["om"] > 60:
            continue
        try:
            r = docker("stats", "--no-stream", "--format", "{{json .}}", tijd=40)
            nieuw = {}
            for regel in r.stdout.splitlines():
                try:
                    j = json.loads(regel)
                except ValueError:
                    continue
                gebruikt, _, limiet = j.get("MemUsage", "").partition("/")
                nieuw[j["ID"][:12]] = {"cpu": float(j.get("CPUPerc", "0").rstrip("%") or 0), "mem": eenheid(gebruikt), "limiet": eenheid(limiet)}
            statistiek.clear()
            statistiek.update(nieuw)
        except (OSError, subprocess.SubprocessError, ValueError):
            pass


# ---------- registry ----------
class _GeenOmleiding(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


_opener = urllib.request.build_opener(_GeenOmleiding)
ACCEPT = ", ".join(["application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json",
                    "application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json"])


def http(url, methode="GET", headers=None):
    req = urllib.request.Request(url, method=methode, headers={"User-Agent": "setos", **(headers or {})})
    try:
        with _opener.open(req, timeout=15) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()
    except (urllib.error.URLError, OSError, ValueError):
        raise Fout("De registry is niet bereikbaar")


def ontleed(image):
    if not image or image.startswith("sha256:") or "@" in image:
        return None
    rest, tag = image, "latest"
    if rest.rfind(":") > rest.rfind("/"):
        rest, tag = rest[:rest.rfind(":")], image[image.rfind(":") + 1:]
    delen = rest.split("/")
    host = "docker.io"
    if len(delen) > 1 and ("." in delen[0] or ":" in delen[0] or delen[0] == "localhost"):
        host = delen.pop(0)
    repo = "/".join(delen)
    if host == "docker.io" and "/" not in repo:
        repo = "library/" + repo
    return {"host": host, "repo": repo, "tag": tag, "weergave": image}


def manifest(ref, wat, methode="GET", soort="manifests"):
    lokaal = ref["host"].startswith(("localhost", "127."))
    host = "registry-1.docker.io" if ref["host"] == "docker.io" else ref["host"]
    url = f"{'http' if lokaal else 'https'}://{host}/v2/{ref['repo']}/{soort}/{wat}"
    token = None
    for _ in range(6):
        kop = {"Accept": ACCEPT}
        if token:
            kop["Authorization"] = "Bearer " + token
        code, h, body = http(url, methode, kop)
        if code in (301, 302, 303, 307, 308) and h.get("Location"):
            url, token = urllib.parse.urljoin(url, h["Location"]), None
            continue
        if code == 401 and not token:
            m = re.search(r"Bearer\s+(.*)", h.get("WWW-Authenticate", ""), re.I)
            if not m:
                raise Fout("De registry vereist authenticatie")
            p = dict(re.findall(r'(\w+)="([^"]*)"', m.group(1)))
            q = {"scope": p.get("scope") or f"repository:{ref['repo']}:pull"}
            if p.get("service"):
                q["service"] = p["service"]
            tc, _, tb = http(p["realm"] + ("&" if "?" in p["realm"] else "?") + urllib.parse.urlencode(q))
            if tc != 200:
                raise Fout("Geen toegang tot de registry (mogelijk een privé-image)")
            j = json.loads(tb)
            token = j.get("token") or j.get("access_token")
            continue
        if code in (401, 403):
            raise Fout("Geen toegang tot het image (mogelijk privé)")
        if code == 404:
            raise Fout("Image niet gevonden in de registry")
        if code == 200:
            return h, body
        raise Fout(f"Registry antwoordde met status {code}")
    raise Fout("Te veel omleidingen bij de registry")


def digest_op_afstand(ref):
    h, _ = manifest(ref, ref["tag"], "HEAD")
    d = h.get("Docker-Content-Digest")
    if not d:
        raise Fout("De registry leverde geen digest")
    return d


def platform_manifest(ref, digest, gezien_ids=None):
    m = json.loads(manifest(ref, digest)[1])
    if not isinstance(m.get("manifests"), list):
        return m
    keuze = next((x for x in m["manifests"] if (x.get("platform") or {}).get("os") == "linux" and x["platform"].get("architecture") == ARCH), None)
    if not keuze:
        return None
    if gezien_ids is not None:
        gezien_ids.add(keuze["digest"])
    return json.loads(manifest(ref, keuze["digest"])[1])


def ids_op_afstand(ref, index):
    ids = {index}
    try:
        m = platform_manifest(ref, index, ids)
        if m and (m.get("config") or {}).get("digest"):
            ids.add(m["config"]["digest"])
    except (dep["Fout"], ValueError):
        pass
    return ids


def versie_uit(labels, tag):
    l = labels or {}
    v = l.get("org.opencontainers.image.version", "")
    if not v and l.get("build_version"):
        m = re.search(r"version:-\s*(\S+)", l["build_version"], re.I)
        v = m.group(1) if m else ""
    if re.fullmatch(r"(latest|beta|main|master|dev|nightly|stable|edge|develop)", v, re.I):
        v = ""
    if not v and re.match(r"v?\d", tag or ""):
        v = tag
    return re.sub(r"^v(?=\d)", "", v) or None


def versie_op_afstand(ref, index):
    try:
        m = platform_manifest(ref, index)
        if not m or not (m.get("config") or {}).get("digest"):
            return None
        cfg = json.loads(manifest(ref, m["config"]["digest"], "GET", "blobs")[1])
        return versie_uit((cfg.get("config") or {}).get("Labels"), ref["tag"])
    except (dep["Fout"], ValueError):
        return None


def bron_van(labels):
    u = ((labels or {}).get("org.opencontainers.image.source") or (labels or {}).get("org.opencontainers.image.url") or "").strip()
    if not u.startswith("https://"):
        return None
    m = re.fullmatch(r"https://github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?/?", u)
    return f"https://github.com/{m.group(1)}/{m.group(2)}/releases" if m else None


def controleer_een(i, cache):
    image = (i.get("Config") or {}).get("Image", "")
    ref = ontleed(image)
    if not ref:
        return {"status": "vast", "notitie": "Vastgezet op een versie"}
    lokaal, labels = [], {}
    r = docker("image", "inspect", i["Image"], tijd=20)
    if r.returncode == 0:
        try:
            img = json.loads(r.stdout)[0]
            lokaal = [d.split("@")[1] for d in img.get("RepoDigests") or [] if "@" in d]
            labels = (img.get("Config") or {}).get("Labels") or {}
        except (ValueError, IndexError):
            pass
    huidig = versie_uit(labels, ref["tag"])
    sleutel = f"{ref['host']}/{ref['repo']}:{ref['tag']}"
    if sleutel not in cache:
        try:
            cache[sleutel] = (digest_op_afstand(ref), None)
        except dep["Fout"] as f:
            cache[sleutel] = (None, str(f))
    rd, fout = cache[sleutel]
    if fout:
        return {"status": "fout", "notitie": fout}
    uit = {"huidig": huidig, "rd": rd}
    if lokaal:
        nieuw = rd not in lokaal
    elif i["Image"] in ids_op_afstand(ref, rd):
        nieuw = False
    else:
        r2 = docker("image", "inspect", ref["weergave"], tijd=20)
        if r2.returncode:
            return {"status": "lokaal", "notitie": "Lokaal gebouwd, vergelijking niet mogelijk"}
        gelijk = json.loads(r2.stdout)[0]["Id"] == i["Image"]
        nieuw = True
        if not gelijk:
            uit["notitie"] = "Nieuwere versie al op de server"
    if not nieuw:
        return {**uit, "status": "actueel"}
    volgend = versie_op_afstand(ref, rd)
    if volgend and volgend != huidig:
        uit["volgend"] = volgend
    bron = bron_van(labels)
    if bron:
        uit["bron"] = bron
    return {**uit, "status": "update"}


def controleer():
    with slot:
        if controleert["bezig"]:
            return
        controleert["bezig"] = True
    try:
        cache, nieuw = {}, {}
        for i in inspecteer():
            naam = i["Name"].lstrip("/")
            try:
                nieuw[naam] = {**controleer_een(i, cache), "om": int(time.time())}
            except (dep["Fout"], OSError, subprocess.SubprocessError, ValueError, KeyError, IndexError) as f:
                nieuw[naam] = {"status": "fout", "notitie": str(f) if isinstance(f, dep["Fout"]) else "Controleren is niet gelukt", "om": int(time.time())}
        with slot:
            staat["resultaat"] = nieuw
            for n in list(staat["overslaan"]):
                if nieuw.get(n, {}).get("rd") != staat["overslaan"][n]:
                    del staat["overslaan"][n]
            staat["laatste"] = int(time.time())
            bewaar()
    finally:
        controleert["bezig"] = False


def controleer_op_achtergrond():
    if not controleert["bezig"]:
        threading.Thread(target=controleer, daemon=True).start()


# ---------- bijwerken en terugzetten ----------
def versies(naam):
    return {c["naam"]: c for c in containerlijst() if c["app"] == naam}


def geschiedenis(**e):
    with slot:
        staat["geschiedenis"] = ([{"om": int(time.time()), **e}] + staat["geschiedenis"])[:100]
        bewaar()


def update_app(naam, zelf, auto=False):
    """Eén app bijwerken: nieuwe images ophalen en de containers opnieuw maken. De vorige versie blijft staan om terug te kunnen."""
    oud = versies(naam)
    terug = {}
    for n, c in oud.items():
        i = next((x for x in inspecteer() if x["Name"].lstrip("/") == n), None)
        if i and ontleed(c["image"]):
            terug[n] = {"id": i["Image"], "ref": c["image"], "huidig": (staat["resultaat"].get(n) or {}).get("huidig")}
    vooraf = {n: staat["resultaat"].get(n, {}) for n in oud}
    tid = dep["app_taak"](naam, [["pull"], ["up", "-d"]], zelf)

    def na():
        t = dep["taken"][tid]
        while not t["klaar"]:
            time.sleep(1)
        if t.get("fout"):
            geschiedenis(app=naam, resultaat="mislukt", door="automatisch" if auto else zelf, melding=t["fout"][:200])
            return
        with slot:
            staat["terug"][naam] = terug
            for n in oud:
                staat["resultaat"].pop(n, None)
            bewaar()
        geschiedenis(app=naam, resultaat="bijgewerkt", door="automatisch" if auto else zelf,
                     van={n: v.get("huidig") for n, v in vooraf.items() if v.get("status") == "update"},
                     naar={n: v.get("volgend") for n, v in vooraf.items() if v.get("status") == "update"})
        controleer_op_achtergrond()
    threading.Thread(target=na, daemon=True).start()
    return tid


def zet_terug(naam, zelf):
    terug = staat["terug"].get(naam)
    if not terug:
        raise Fout("Er is geen vorige versie om naar terug te gaan")
    for n, t in terug.items():
        r = docker("image", "inspect", t["id"], tijd=20)
        if r.returncode:
            raise Fout("De vorige versie is opgeruimd en bestaat niet meer")
    for n, t in terug.items():
        r = docker("tag", t["id"], t["ref"], tijd=20)
        if r.returncode:
            raise Fout(regel_fout(r))
    tid = dep["app_taak"](naam, [["up", "-d"]], zelf)

    def na():
        t = dep["taken"][tid]
        while not t["klaar"]:
            time.sleep(1)
        with slot:
            if not t.get("fout"):
                staat["terug"].pop(naam, None)
                for n in terug:   # de nieuwe versie niet meteen opnieuw aanbieden
                    r = staat["resultaat"].get(n)
                    staat["overslaan"][n] = (r or {}).get("rd")
            bewaar()
        geschiedenis(app=naam, resultaat="teruggezet" if not t.get("fout") else "mislukt", door=zelf, melding=(t.get("fout") or "")[:200])
        controleer_op_achtergrond()
    threading.Thread(target=na, daemon=True).start()
    return tid


def vergeet_app(naam):
    with slot:
        staat["auto"].pop(naam, None)
        staat["terug"].pop(naam, None)
        bewaar()


def zet(sleutel, naam, aan):
    with slot:
        if sleutel not in ("auto", "heal"):
            raise Fout("Onbekende instelling")
        if aan:
            staat[sleutel][naam] = True
        else:
            staat[sleutel].pop(naam, None)
        bewaar()


def overslaan(naam, aan):
    with slot:
        r = staat["resultaat"].get(naam) or {}
        if aan and r.get("status") == "update":
            staat["overslaan"][naam] = r.get("rd")
        else:
            staat["overslaan"].pop(naam, None)
        bewaar()


def stel_in(d):
    try:
        interval = int(d.get("interval"))
        v = d.get("venster") or {}
        van, tot = str(v.get("van", "03:00")), str(v.get("tot", "05:00"))
    except (TypeError, ValueError):
        raise Fout("Ongeldige instelling")
    if not 15 <= interval <= 1440:
        raise Fout("Kies een controle tussen 15 minuten en 24 uur")
    if not (re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", van) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", tot)):
        raise Fout("Gebruik tijden zoals 03:00")
    with slot:
        staat["instelling"] = {"interval": interval, "venster": {"aan": v.get("aan") is True, "van": van, "tot": tot}}
        bewaar()


# ---------- achtergrondwerk ----------
def in_venster():
    v = staat["instelling"]["venster"]
    if not v["aan"]:
        return True
    n = time.localtime()
    nu = n.tm_hour * 60 + n.tm_min
    mins = lambda t: int(t[:2]) * 60 + int(t[3:])
    a, b = mins(v["van"]), mins(v["tot"])
    return a <= nu < b if a < b else nu >= a or nu < b


def auto_bijwerken():
    for naam in [a for a, aan in staat["auto"].items() if aan]:
        if any(t.get("app") == naam and not t["klaar"] for t in dep["taken"].values()):
            continue
        if app_update(naam):
            print(f"Containers: automatisch bijwerken van {naam}", flush=True)
            try:
                update_app(naam, "automatisch", True)
            except (dep["Fout"], OSError, subprocess.SubprocessError):
                pass


def herstel():
    nu = time.time()
    for c in containerlijst():
        n = c["naam"]
        if c["status"] == "running" and c["gezond"] == "unhealthy" and staat["heal"].get(n):
            eerste = ongezond.setdefault(n, nu)
            recent = [t for t in herstarts.get(n, []) if t > nu - 3600]
            if nu - eerste > 120 and len(recent) < 3:
                docker("restart", c["id"], tijd=90)
                herstarts[n] = recent + [nu]
                ongezond.pop(n, None)
                print(f"Containers: {n} bleef ongezond en is herstart", flush=True)
        else:
            ongezond.pop(n, None)


def rooster():
    volgende = time.time() + 120
    while True:
        time.sleep(30)
        try:
            if shutil_docker() is False:
                continue
            herstel()
            if time.time() >= volgende:
                controleer()
                volgende = time.time() + staat["instelling"]["interval"] * 60
            if in_venster():
                auto_bijwerken()
        except Exception as e:   # de achtergrondtaak mag nooit stoppen
            print("Containers: fout in achtergrondtaak", repr(e), flush=True)


def shutil_docker():
    import shutil
    return shutil.which("docker") is not None


# ---------- opruimen ----------
def schijfgebruik():
    r = docker("system", "df", "--format", "{{json .}}", tijd=60)
    uit = {}
    for regel in r.stdout.splitlines():
        try:
            j = json.loads(regel)
        except ValueError:
            continue
        uit[j.get("Type")] = {"aantal": j.get("TotalCount"), "grootte": j.get("Size"), "terug": j.get("Reclaimable")}
    v = docker("volume", "ls", "-f", "dangling=true", "--format", "{{.Name}}", tijd=30)
    return {"gebruik": uit, "volumes": v.stdout.split()}


def opruimen(soort, d, zelf):
    if soort == "images":
        r = docker("image", "prune", "-a", "-f", tijd=300)
        with slot:
            staat["terug"].clear()
            bewaar()
    elif soort == "cache":
        r = docker("builder", "prune", "-f", tijd=300)
    elif soort == "volumes":
        # Gegevens van gestopte apps kunnen hierin staan: alleen na een wachtwoordcontrole, en alleen de volumes die de gebruiker zag
        if not dep["wachtwoord_ok"](zelf, str(d.get("wachtwoord", ""))):
            time.sleep(2)
            raise Fout("Het wachtwoord klopt niet")
        gevraagd = d.get("namen")
        nu = set(schijfgebruik()["volumes"])
        if not isinstance(gevraagd, list) or not gevraagd or not all(isinstance(n, str) for n in gevraagd):
            raise Fout("Kies de volumes die weg mogen")
        te_wissen = [n for n in gevraagd if n in nu]
        if not te_wissen:
            raise Fout("Deze volumes zijn niet meer ongebruikt")
        r = docker("volume", "rm", *te_wissen, tijd=120)
        print(f"Containers: {zelf} ruimde volumes op: {', '.join(te_wissen)}", flush=True)
    else:
        raise Fout("Onbekende actie")
    if r.returncode:
        raise Fout(regel_fout(r))


# ---------- terminal (WebSocket) ----------
def frame(op, data=b""):
    n = len(data)
    kop = bytes([0x80 | op, n]) if n < 126 else bytes([0x80 | op, 126]) + struct.pack(">H", n) if n < 65536 else bytes([0x80 | op, 127]) + struct.pack(">Q", n)
    return kop + data


def lees_frames(buf):
    """Haalt volledige frames uit buf. Geeft (lijst van (op, data), rest) of None bij een ongeldig frame."""
    uit = []
    while len(buf) >= 2:
        op, masker, n, kop = buf[0] & 0x0f, buf[1] & 0x80, buf[1] & 0x7f, 2
        if n == 126:
            if len(buf) < 4:
                break
            n, kop = struct.unpack(">H", buf[2:4])[0], 4
        elif n == 127:
            if len(buf) < 10:
                break
            n, kop = struct.unpack(">Q", buf[2:10])[0], 10
        if not masker or n > 1 << 20:
            return None
        if len(buf) < kop + 4 + n:
            break
        m, data = buf[kop:kop + 4], bytearray(buf[kop + 4:kop + 4 + n])
        for k in range(len(data)):
            data[k] ^= m[k & 3]
        uit.append((op, bytes(data)))
        buf = buf[kop + 4 + n:]
    return uit, buf


def terminal(h, cid, kolommen, rijen):
    """Verbindt de browser (WebSocket) met een shell in de container. h is de aanvraag; de sessie is al gecontroleerd."""
    sleutel = h.headers.get("Sec-WebSocket-Key")
    if not sleutel or h.headers.get("Upgrade", "").lower() != "websocket":
        raise Fout("Geen WebSocket-verbinding")
    c = kies(cid)
    with slot:
        if terminals["open"] >= MAX_TERMINALS:
            raise Fout("Er zijn al te veel terminals open")
        terminals["open"] += 1
    sock, meester, proc = h.connection, None, None
    try:
        antwoord = base64.b64encode(hashlib.sha1((sleutel + GUID).encode()).digest()).decode()
        sock.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Accept: {antwoord}\r\n\r\n").encode())
        sock.settimeout(None)
        if c["status"] != "running":
            sock.sendall(frame(2, "\r\nDe container draait niet.\r\n".encode()))
            return
        meester, slaaf = pty.openpty()
        maat = lambda k, r: fcntl.ioctl(meester, termios.TIOCSWINSZ, struct.pack("HHHH", min(max(r, 1), 200), min(max(k, 2), 500), 0, 0))
        maat(kolommen, rijen)

        def als_terminal():
            os.setsid()
            fcntl.ioctl(0, termios.TIOCSCTTY, 0)
        proc = subprocess.Popen(["docker", "exec", "-it", "-e", "TERM=xterm-256color", c["id"], "sh", "-c",
                                 "command -v bash >/dev/null 2>&1 && exec bash || exec sh"],
                                stdin=slaaf, stdout=slaaf, stderr=slaaf, preexec_fn=als_terminal, close_fds=True)
        os.close(slaaf)
        print(f"Containers: terminal geopend in {c['naam']}", flush=True)
        buf = b""
        while proc.poll() is None:
            klaar, _, _ = select.select([sock, meester], [], [], 30)
            if not klaar:
                sock.sendall(frame(9))
                continue
            if meester in klaar:
                try:
                    data = os.read(meester, 8192)
                except OSError:
                    break
                if not data:
                    break
                sock.sendall(frame(2, data))
            if sock in klaar:
                chunk = sock.recv(65536)
                if not chunk:
                    break
                buf += chunk
                r = lees_frames(buf)
                if r is None:
                    break
                frames, buf = r
                stop = False
                for op, data in frames:
                    if op == 8:
                        stop = True
                    elif op == 9:
                        sock.sendall(frame(10, data))
                    elif op in (1, 2):
                        try:
                            b = json.loads(data.decode("utf-8", "replace"))
                        except ValueError:
                            continue
                        if b.get("t") == "i" and isinstance(b.get("d"), str):
                            os.write(meester, b["d"].encode())
                        elif b.get("t") == "r":
                            try:
                                maat(int(b["c"]), int(b["r"]))
                                proc.send_signal(signal.SIGWINCH)
                            except (KeyError, TypeError, ValueError, OSError):
                                pass
                if stop:
                    break
        try:
            sock.sendall(frame(2, "\r\n[Sessie beëindigd]\r\n".encode()) + frame(8, struct.pack(">H", 1000)))
        except OSError:
            pass
    except (OSError, ValueError):
        pass
    finally:
        with slot:
            terminals["open"] -= 1
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(5)
            except subprocess.TimeoutExpired:
                proc.kill()
        if meester is not None:
            try:
                os.close(meester)
            except OSError:
                pass
        h.close_connection = True
