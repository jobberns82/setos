"""Updates van apps: vergelijkt de images van een app met de registry, en werkt een app bij op verzoek (of automatisch als je dat kiest).

Alleen de standaardbibliotheek. Een app is bij te werken als een van zijn images in de registry een andere digest heeft
dan de image die op de server draait. Bijwerken is `compose pull` en `compose up -d`; het compose-bestand blijft de bron van waarheid.
"""
import json, os, platform, re, subprocess, threading, time
import urllib.error, urllib.parse, urllib.request

STAAT = "/var/lib/setos/appupdates.json"
ARCH = {"x86_64": "amd64", "aarch64": "arm64", "armv7l": "arm"}.get(platform.machine(), platform.machine())
INTERVAL = 6 * 3600
Fout = Exception
dep = {}
slot = threading.RLock()
staat = {"auto": {}, "resultaat": {}, "laatste": None}   # auto: app -> True; resultaat: app -> {update, details, fout, om}
bezig = {"controle": False}


def init(**d):
    global Fout
    dep.update(d)
    Fout = d["Fout"]
    try:
        with open(STAAT) as f:
            staat.update({k: v for k, v in json.load(f).items() if k in staat})
    except (OSError, ValueError):
        pass


def bewaar():
    with slot:
        try:
            os.makedirs(os.path.dirname(STAAT), exist_ok=True)
            dep["schrijf"](STAAT, json.dumps(staat))
        except OSError:
            pass


def docker(*args, tijd=30):
    return subprocess.run(["docker", *args], capture_output=True, text=True, timeout=tijd)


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
    except (Fout, ValueError):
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
    except (Fout, ValueError):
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
        except Fout as f:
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
        except Fout as f:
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



def inspecteer(ids):
    if not ids:
        return []
    r = docker("inspect", *ids, tijd=40)
    try:
        return json.loads(r.stdout) if r.returncode == 0 else []
    except ValueError:
        return []


def controleer_app(naam):
    """Controleert alle images van één app en bewaart het resultaat."""
    cache, details, fout = {}, [], None
    try:
        ids = [str(c.get("ID", "")) for c in dep["app_containers"](naam) if c.get("ID")]
        for i in inspecteer(ids):
            r = controleer_een(i, cache)
            if r.get("status") == "fout":
                fout = fout or r.get("notitie")
            elif r.get("status") == "update":
                lab = (i.get("Config") or {}).get("Labels") or {}
                details.append({"dienst": lab.get("com.docker.compose.service", ""), "image": (i.get("Config") or {}).get("Image", ""),
                                "huidig": r.get("huidig"), "volgend": r.get("volgend"), "bron": r.get("bron")})
    except (Fout, OSError, subprocess.SubprocessError, ValueError, KeyError, IndexError) as f:
        fout = str(f) if isinstance(f, Fout) else "Controleren is niet gelukt"
    with slot:
        staat["resultaat"][naam] = {"update": bool(details), "details": details, "fout": fout if not details else None, "om": int(time.time())}
        staat["laatste"] = int(time.time())
        bewaar()


def controleer_alles():
    with slot:
        if bezig["controle"]:
            return
        bezig["controle"] = True
    try:
        namen = dep["appnamen"]()
        for naam in namen:
            controleer_app(naam)
        with slot:
            for n in [n for n in staat["resultaat"] if n not in namen]:
                staat["resultaat"].pop(n)
                staat["auto"].pop(n, None)
            bewaar()
    finally:
        bezig["controle"] = False


def op_achtergrond():
    if not bezig["controle"]:
        threading.Thread(target=controleer_alles, daemon=True).start()


def update_nodig(naam):
    return bool((staat["resultaat"].get(naam) or {}).get("update"))


def bijwerken(naam, zelf, automatisch=False):
    """Haalt de nieuwe images op en maakt de containers opnieuw; controleert daarna de app opnieuw."""
    tid = dep["app_taak"](naam, [["pull"], ["up", "-d"]], zelf)

    def na():
        t = dep["taken"][tid]
        while not t["klaar"]:
            time.sleep(1)
        try:
            controleer_app(naam)
        except Exception:
            pass
    threading.Thread(target=na, daemon=True).start()
    return tid


def zet_auto(naam, aan):
    with slot:
        if aan:
            staat["auto"][naam] = True
        else:
            staat["auto"].pop(naam, None)
        bewaar()


def overzicht():
    with slot:
        return {"controleert": bezig["controle"], "laatste": staat["laatste"],
                "apps": {n: {**r, "auto": bool(staat["auto"].get(n))} for n, r in staat["resultaat"].items()}}


def lus():
    """Elke paar uur controleren; apps met automatisch bijwerken worden dan meteen bijgewerkt."""
    time.sleep(120)
    while True:
        try:
            controleer_alles()
            for naam in [n for n in list(staat["auto"]) if update_nodig(n)]:
                try:
                    bijwerken(naam, "automatisch", True)
                except Fout as f:
                    print("Appupdate automatisch mislukt:", naam, f, flush=True)
        except Exception as f:   # de lus mag nooit stoppen
            print("Appupdates:", repr(f), flush=True)
        time.sleep(INTERVAL)
