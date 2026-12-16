"""Taakbeheer: metingen van de server (processor, geheugen, netwerk, schijf, videokaart, temperaturen), de laatste 24 uur
als geschiedenis, de lopende processen en het verbruik per app (docker stats).

Alleen de standaardbibliotheek. Elke 2 seconden wordt gemeten; per minuut wordt het gemiddelde bewaard (1440 punten = 24 uur)
en elke 5 minuten naar schijf geschreven, zodat de grafieken een herstart overleven.
"""
import glob, json, os, re, shutil, subprocess, threading, time

STAAT = "/var/lib/setos/metrics.json"
STAP = 60                 # seconden per punt in de geschiedenis
PUNTEN = 24 * 3600 // STAP
REEKSEN = ("cpu", "mem", "swap", "net_in", "net_uit", "io_lees", "io_schrijf", "temp", "gpu", "gpu_temp")
slot = threading.Lock()
nu = {}                   # laatste meting
geschiedenis = {"t": [], **{r: [] for r in REEKSEN}}   # t: tijdstip per punt; None = geen meting


def lees(pad, anders=""):
    try:
        with open(pad, errors="replace") as f:
            return f.read()
    except OSError:
        return anders


# ---- losse metingen -------------------------------------------------------------------------------------------

def cpu_tijden():
    v = [int(x) for x in lees("/proc/stat").split("\n")[0].split()[1:9]]
    return sum(v), v[3] + v[4]


def geheugen():
    m = {}
    for regel in lees("/proc/meminfo").splitlines():
        k, _, w = regel.partition(":")
        if w.split():
            m[k] = int(w.split()[0]) * 1024
    totaal = m.get("MemTotal", 0)
    swap = m.get("SwapTotal", 0)
    return {"totaal": totaal, "gebruikt": totaal - m.get("MemAvailable", 0),
            "swap_totaal": swap, "swap_gebruikt": swap - m.get("SwapFree", 0)}


def netwerk_tellers():
    """Som van alle echte netwerkkaarten (geen lo, docker, veth of bruggen)."""
    inn = uit = 0
    for regel in lees("/proc/net/dev").splitlines()[2:]:
        naam, _, rest = regel.partition(":")
        naam = naam.strip()
        if not rest or naam == "lo" or re.match(r"(docker|veth|br-|virbr|tun|tap)", naam):
            continue
        v = rest.split()
        inn += int(v[0])
        uit += int(v[8])
    return inn, uit


def schijf_tellers():
    """Gelezen en geschreven bytes van alle hele schijven (geen partities, loop of ram)."""
    lees_b = schrijf_b = 0
    for pad in glob.glob("/sys/block/*"):
        naam = os.path.basename(pad)
        if re.match(r"(loop|ram|zram|dm-|md|sr|fd)", naam):
            continue
        v = lees(f"{pad}/stat").split()
        if len(v) >= 7:
            lees_b += int(v[2]) * 512
            schrijf_b += int(v[6]) * 512
    return lees_b, schrijf_b


def hwmon():
    """Alle temperatuursensoren: [{naam, label, waarde, bron}], bron cpu/gpu/overig."""
    uit = []
    for d in sorted(glob.glob("/sys/class/hwmon/hwmon*")):
        chip = lees(f"{d}/name").strip()
        for pad in sorted(glob.glob(f"{d}/temp*_input")):
            w = lees(pad).strip()
            if not w.lstrip("-").isdigit():
                continue
            waarde = round(int(w) / 1000)
            if not -40 < waarde < 150:
                continue
            label = lees(pad.replace("_input", "_label")).strip()
            bron = "cpu" if chip in ("coretemp", "k10temp", "cpu_thermal", "zenpower") else "gpu" if chip in ("amdgpu", "nouveau", "radeon") else "overig"
            uit.append({"chip": chip, "label": label or os.path.basename(pad).replace("_input", ""), "waarde": waarde, "bron": bron})
    return uit


def cpu_temperatuur(sensoren):
    cpu = [s for s in sensoren if s["bron"] == "cpu"]
    if not cpu:
        return None
    # liefst het pakket/Tctl, anders de hoogste kern
    voor = [s for s in cpu if re.search(r"package|tctl|tdie|temp1", s["label"], re.I)]
    return (voor or cpu)[0]["waarde"] if voor else max(s["waarde"] for s in cpu)


def gpu_meting(sensoren):
    """Videokaart: nvidia-smi als die er is, anders de amdgpu-gegevens in /sys. Geen kaart (of Intel zonder meter): None."""
    if shutil.which("nvidia-smi"):
        try:
            r = subprocess.run(["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
                                "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=5)
            if r.returncode == 0 and r.stdout.strip():
                n, u, mu, mt, t = [x.strip() for x in r.stdout.splitlines()[0].split(",")]
                return {"naam": n, "pct": float(u), "mem_gebruikt": float(mu) * 1048576, "mem_totaal": float(mt) * 1048576, "temp": float(t)}
        except (OSError, subprocess.SubprocessError, ValueError):
            pass
    for kaart in sorted(glob.glob("/sys/class/drm/card[0-9]*/device")):
        busy = lees(f"{kaart}/gpu_busy_percent").strip()
        if busy.isdigit():
            g = {"naam": "", "pct": float(busy), "temp": next((s["waarde"] for s in sensoren if s["bron"] == "gpu"), None)}
            mu, mt = lees(f"{kaart}/mem_info_vram_used").strip(), lees(f"{kaart}/mem_info_vram_total").strip()
            if mu.isdigit() and mt.isdigit():
                g["mem_gebruikt"], g["mem_totaal"] = float(mu), float(mt)
            return g
    return None


# ---- de meetlus ----------------------------------------------------------------------------------------------

def meet_een(vorig):
    """Eén meting; `vorig` bevat de tellers van de vorige meting voor de snelheden."""
    t = time.time()
    cpu = cpu_tijden()
    net = netwerk_tellers()
    io = schijf_tellers()
    sens = hwmon()
    gpu = gpu_meting(sens)
    mem = geheugen()
    m = {"t": t, "mem_pct": 100 * mem["gebruikt"] / mem["totaal"] if mem["totaal"] else 0, "geheugen": mem,
         "swap_pct": 100 * mem["swap_gebruikt"] / mem["swap_totaal"] if mem["swap_totaal"] else 0,
         "temp": cpu_temperatuur(sens), "sensoren": sens, "gpu": gpu,
         "belasting": [float(x) for x in lees("/proc/loadavg", "0 0 0").split()[:3]], "kernen": os.cpu_count()}
    if vorig:
        dt = max(0.5, t - vorig["t"])
        tot, stil = cpu[0] - vorig["cpu"][0], cpu[1] - vorig["cpu"][1]
        m["cpu"] = max(0, min(100, 100 * (tot - stil) / tot)) if tot > 0 else 0
        m["net_in"] = max(0, (net[0] - vorig["net"][0]) / dt)
        m["net_uit"] = max(0, (net[1] - vorig["net"][1]) / dt)
        m["io_lees"] = max(0, (io[0] - vorig["io"][0]) / dt)
        m["io_schrijf"] = max(0, (io[1] - vorig["io"][1]) / dt)
    else:
        m.update(cpu=0, net_in=0, net_uit=0, io_lees=0, io_schrijf=0)
    return m, {"t": t, "cpu": cpu, "net": net, "io": io}


def punt(metingen):
    """Het gemiddelde van de metingen van de afgelopen minuut, als één punt voor de geschiedenis."""
    def gem(sleutel, bron=None):
        w = [(bron(m) if bron else m.get(sleutel)) for m in metingen]
        w = [x for x in w if x is not None]
        return round(sum(w) / len(w), 1) if w else None
    return {"t": int(metingen[-1]["t"]), "cpu": gem("cpu"), "mem": gem("mem_pct"), "swap": gem("swap_pct"),
            "net_in": gem("net_in"), "net_uit": gem("net_uit"), "io_lees": gem("io_lees"), "io_schrijf": gem("io_schrijf"),
            "temp": gem("temp"), "gpu": gem("gpu", lambda m: m["gpu"]["pct"] if m.get("gpu") else None),
            "gpu_temp": gem("gpu_temp", lambda m: m["gpu"].get("temp") if m.get("gpu") else None)}


def voeg_toe(p):
    with slot:
        # gaten (server was uit): vul op met lege punten, zodat de tijdas klopt
        if geschiedenis["t"]:
            gat = int((p["t"] - geschiedenis["t"][-1]) // STAP) - 1
            for i in range(min(max(gat, 0), PUNTEN)):
                geschiedenis["t"].append(geschiedenis["t"][-1] + STAP)
                for r in REEKSEN:
                    geschiedenis[r].append(None)
        geschiedenis["t"].append(p["t"])
        for r in REEKSEN:
            geschiedenis[r].append(p[r])
        for k in geschiedenis:
            del geschiedenis[k][:-PUNTEN]


def bewaar():
    try:
        os.makedirs(os.path.dirname(STAAT), exist_ok=True)
        with slot:
            tekst = json.dumps(geschiedenis)
        tmp = STAAT + ".tmp"
        with open(tmp, "w") as f:
            f.write(tekst)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, STAAT)
    except OSError:
        pass


def laad():
    try:
        with open(STAAT) as f:
            d = json.load(f)
        grens = time.time() - 24 * 3600
        t = d["t"]
        start = next((i for i, x in enumerate(t) if x >= grens), len(t))
        with slot:
            geschiedenis["t"] = t[start:]
            for r in REEKSEN:
                geschiedenis[r] = (d.get(r) or [])[start:start + len(geschiedenis["t"])]
                geschiedenis[r] += [None] * (len(geschiedenis["t"]) - len(geschiedenis[r]))
    except (OSError, ValueError, KeyError, TypeError):
        pass


def lus():
    laad()
    vorig, minuut, laatst_bewaard = None, [], time.time()
    while True:
        try:
            m, vorig = meet_een(vorig)
            nu.clear()
            nu.update(m)
            minuut.append(m)
            if m["t"] - minuut[0]["t"] >= STAP - 1:
                voeg_toe(punt(minuut))
                minuut = []
            if time.time() - laatst_bewaard > 300:
                bewaar()
                laatst_bewaard = time.time()
        except Exception as e:   # een mislukte meting mag de meetlus nooit stoppen
            print("Meting mislukt:", e, flush=True)
        time.sleep(2)


def overzicht():
    """Wat de pagina elke paar seconden nodig heeft."""
    m = dict(nu)
    return m


def verloop():
    with slot:
        return {"stap": STAP, "punten": PUNTEN, **{k: list(v) for k, v in geschiedenis.items()}}


# ---- processen -----------------------------------------------------------------------------------------------

_proc = {"t": 0, "ticks": {}}
_proc_slot = threading.Lock()
KLOK = os.sysconf("SC_CLK_TCK")
PAGINA = os.sysconf("SC_PAGE_SIZE")
_gebruikers = {}


def gebruiker_naam(uid):
    if uid not in _gebruikers:
        try:
            import pwd
            _gebruikers[uid] = pwd.getpwuid(uid).pw_name
        except (KeyError, ImportError):
            _gebruikers[uid] = str(uid)
    return _gebruikers[uid]


def lees_processen():
    uit = {}
    for pad in glob.glob("/proc/[0-9]*"):
        pid = int(os.path.basename(pad))
        try:
            stat = open(f"{pad}/stat", errors="replace").read()
            uid = os.stat(pad).st_uid
        except OSError:
            continue
        # de naam staat tussen haakjes en kan zelf haakjes of spaties bevatten
        a, z = stat.index("("), stat.rindex(")")
        naam = stat[a + 1:z]
        v = stat[z + 2:].split()
        if len(v) < 22:
            continue
        uit[pid] = {"pid": pid, "naam": naam, "gebruiker": gebruiker_naam(uid), "staat": v[0],
                    "ticks": int(v[11]) + int(v[12]), "geheugen": int(v[21]) * PAGINA, "threads": int(v[17])}
    return uit


def processen():
    """Alle processen met processorgebruik (in % van één kern, zoals top) sinds de vorige aanroep."""
    with _proc_slot:
        t0 = time.time()
        if t0 - _proc["t"] > 15 or not _proc["ticks"]:
            _proc["ticks"] = {p: x["ticks"] for p, x in lees_processen().items()}
            _proc["t"] = t0
            time.sleep(0.7)
        nu_ = lees_processen()
        t1 = time.time()
        dt = max(0.2, t1 - _proc["t"])
        vorig = _proc["ticks"]
        nieuwe = {pid: x["ticks"] for pid, x in nu_.items()}
        lijst = []
        for pid, p in nu_.items():
            if p["geheugen"] == 0:   # kernelprocessen: geen eigen geheugen, alleen ruis
                continue
            d = p["ticks"] - vorig.get(pid, p["ticks"])
            p["cpu"] = round(max(0, 100 * d / KLOK / dt), 1)
            del p["ticks"]
            lijst.append(p)
        _proc["ticks"] = nieuwe
        _proc["t"] = t1
    return lijst


# ---- containers per app --------------------------------------------------------------------------------------

_cont = {"t": 0, "data": [], "teller": {}}   # teller: app -> (tijd, ingaand, uitgaand) van de vorige meting
_cont_slot = threading.Lock()
EENHEID = {"b": 1, "kb": 1000, "mb": 1000 ** 2, "gb": 1000 ** 3, "tb": 1000 ** 4, "kib": 1024, "mib": 1024 ** 2, "gib": 1024 ** 3, "tib": 1024 ** 4}


def bytes_uit(tekst):
    m = re.fullmatch(r"\s*([\d.,]+)\s*([A-Za-z]+)\s*", tekst or "")
    if not m or m[2].lower() not in EENHEID:
        return 0
    return float(m[1].replace(",", ".")) * EENHEID[m[2].lower()]


def containers():
    """Verbruik per app: de containers van één compose-project worden opgeteld. Containers zonder project staan op eigen naam."""
    with _cont_slot:
        if time.time() - _cont["t"] < 4:
            return _cont["data"]
        if not shutil.which("docker"):
            return {"fout": "Docker is niet gevonden", "apps": []}
        try:
            r = subprocess.run(["docker", "stats", "--no-stream", "--format", "{{json .}}"], capture_output=True, text=True, timeout=25)
            p = subprocess.run(["docker", "ps", "--format", "{{.Names}}\t{{.Label \"com.docker.compose.project\"}}\t{{.Label \"com.docker.compose.service\"}}"], capture_output=True, text=True, timeout=10)
        except (OSError, subprocess.SubprocessError):
            return {"fout": "Docker gaf geen antwoord", "apps": []}
        if r.returncode or p.returncode:
            return {"fout": "Docker gaf geen antwoord", "apps": []}
        project, dienst = {}, {}
        for regel in p.stdout.splitlines():
            delen = (regel.split("\t") + ["", ""])[:3]
            project[delen[0]] = delen[1].strip()
            dienst[delen[0]] = delen[2].strip()
        groepen = {}
        nu_t = time.time()
        teller = {}
        for regel in r.stdout.splitlines():
            try:
                c = json.loads(regel)
            except ValueError:
                continue
            naam = c.get("Name", "")
            app = project.get(naam) or naam
            g = groepen.setdefault(app, {"app": app, "containers": 0, "cpu": 0.0, "mem": 0.0, "mem_limiet": 0.0, "net_in": 0.0, "net_uit": 0.0, "onderdelen": []})
            gebr, _, lim = (c.get("MemUsage") or "").partition("/")
            n_in, _, n_uit = (c.get("NetIO") or "").partition("/")
            o = {"dienst": dienst.get(naam) or naam, "cpu": float((c.get("CPUPerc") or "0").strip("%").replace(",", ".") or 0),
                 "mem": bytes_uit(gebr), "mem_limiet": bytes_uit(lim), "net_in": None, "net_uit": None}
            inn, uit = bytes_uit(n_in), bytes_uit(n_uit)
            teller[naam] = (nu_t, inn, uit)
            vorig = _cont["teller"].get(naam)   # docker geeft opgetelde bytes; de snelheid is het verschil met de vorige meting
            if vorig and nu_t - vorig[0] > 0.5:
                o["net_in"] = max(0, (inn - vorig[1]) / (nu_t - vorig[0]))
                o["net_uit"] = max(0, (uit - vorig[2]) / (nu_t - vorig[0]))
            g["containers"] += 1
            g["cpu"] += o["cpu"]
            g["mem"] += o["mem"]
            g["mem_limiet"] = max(g["mem_limiet"], o["mem_limiet"])
            g["onderdelen"].append(o)
        for g in groepen.values():
            g["onderdelen"].sort(key=lambda o: o["dienst"])
            if any(o["net_in"] is None for o in g["onderdelen"]):
                g["net_in"] = g["net_uit"] = None   # eerste meting: nog geen snelheid
            else:
                g["net_in"] = sum(o["net_in"] for o in g["onderdelen"])
                g["net_uit"] = sum(o["net_uit"] for o in g["onderdelen"])
        _cont["teller"] = teller
        for g in groepen.values():
            for o in g["onderdelen"]:
                o["cpu"] = round(o["cpu"], 1)
        data = {"apps": sorted(({**g, "cpu": round(g["cpu"], 1)} for g in groepen.values()), key=lambda g: (-g["cpu"], g["app"]))}
        _cont.update(t=nu_t, data=data)
        return data
