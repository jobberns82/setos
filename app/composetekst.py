"""Compose-tekst lezen en gericht aanpassen voor het formulier.

De tekst die je plakt is de baas. Het formulier leest de waarden zoals ze er staan (ook ${VARIABELEN}), en een wijziging in het
formulier vervangt alleen die ene waarde op die plek in de tekst. Al het andere (opmerkingen, volgorde, x-casaos, healthcheck,
verwijzingen naar variabelen) blijft letter voor letter staan.

Lezen gebeurt met PyYAML (pakket python3-yaml), dat van elke waarde de plek in de tekst weet. Variabelen worden hier niet
ingevuld; dat doet Docker Compose zelf bij het controleren en installeren, met de waarden uit het .env-bestand van de app.
"""
import json
import re

try:
    import yaml
except ImportError:   # setOS vraagt python3-yaml als vereiste; zonder lukt alleen dit onderdeel niet
    yaml = None


class TekstFout(Exception):
    pass


VARIABELE = re.compile(r"(?<!\$)\$(?:\{([A-Za-z_][A-Za-z0-9_]*)([^}]*)\}|([A-Za-z_][A-Za-z0-9_]*))")
POORT = re.compile(r"(\d{1,5}):(\d{1,5})(?:/(tcp|udp))?")
HERSTART = ("no", "always", "unless-stopped", "on-failure")


# ---- hulpjes voor de knopen (nodes) van PyYAML

def _boom(tekst):
    if yaml is None:
        raise TekstFout("Het pakket python3-yaml ontbreekt op deze server. Installeer het met: sudo apt install python3-yaml")
    try:
        wortel = yaml.compose(tekst, Loader=yaml.SafeLoader)
    except yaml.YAMLError as e:
        plek = getattr(e, "problem_mark", None)
        waar = f" (regel {plek.line + 1})" if plek else ""
        raise TekstFout(f"De tekst is nog geen geldige YAML{waar}: {getattr(e, 'problem', None) or e}")
    if not isinstance(wortel, yaml.MappingNode):
        raise TekstFout("Er staat geen service in het bestand.")
    return wortel


def _scalar(n):
    return isinstance(n, yaml.ScalarNode)


def _leeg(n):
    return _scalar(n) and n.tag == "tag:yaml.org,2002:null" and n.value in ("", "~", "null", "Null", "NULL")


def _zoek(m, sleutel):
    for k, w in m.value:
        if _scalar(k) and k.value == sleutel:
            return k, w
    return None, None


def _splits(tekst, teken):
    """Splitst op teken, maar niet binnen ${...} (daar mag een : of = in staan)."""
    delen, diep, huidig, i = [], 0, "", 0
    while i < len(tekst):
        c = tekst[i]
        if c == "$" and tekst[i + 1:i + 2] == "{":
            diep += 1
            huidig += "${"
            i += 2
            continue
        if c == "}" and diep:
            diep -= 1
        elif c == teken and not diep:
            delen.append(huidig)
            huidig = ""
            i += 1
            continue
        huidig += c
        i += 1
    delen.append(huidig)
    return delen


def _poort(n):
    """host:container[/udp]; ook een halve regel zoals "8080:" telt mee (zo blijft de rij bestaan terwijl je typt)."""
    if not _scalar(n):
        return None
    d = _splits(n.value.strip(), ":")
    if len(d) != 2:
        return None
    h, c, proto = d[0], d[1], "tcp"
    if "/" in c and c.rsplit("/", 1)[1] in ("tcp", "udp"):
        c, proto = c.rsplit("/", 1)
    return [h, c, proto]


def _map(n):
    if not _scalar(n):
        return None
    d = _splits(n.value.strip(), ":")
    if len(d) == 2 or (len(d) == 3 and d[2] in ("ro", "rw")):   # ook halve regels ("/srv/x:") tellen mee
        return [d[0], d[1], len(d) == 3 and d[2] == "ro"]
    return None


def _env_lijst(n):
    if not _scalar(n) or not n.value.strip():
        return None
    d = _splits(n.value, "=")
    return [d[0].strip(), "=".join(d[1:])]


# ---- lezen

def variabelen(tekst):
    """Alle ${NAAM} in de tekst (behalve APPDATA, die vult setOS zelf in), met of ze verplicht zijn en de uitleg."""
    uit = {}
    for m in VARIABELE.finditer(tekst):
        naam = m.group(1) or m.group(3)
        if naam == "APPDATA":
            continue
        rest = m.group(2) or ""
        v = uit.setdefault(naam, {"naam": naam, "verplicht": False, "uitleg": "", "standaard": ""})
        if rest.startswith((":?", "?")):
            v["verplicht"] = True
            v["uitleg"] = v["uitleg"] or rest.lstrip(":?").strip()
        elif rest.startswith((":-", "-")):
            v["standaard"] = v["standaard"] or rest.lstrip(":-")
    return list(uit.values())


def _diensten_knoop(wortel):
    _, s = _zoek(wortel, "services")
    if s is None or not isinstance(s, yaml.MappingNode) or not s.value:
        raise TekstFout("Er staat geen service in het bestand.")
    return s


def lees(tekst):
    """De velden van het formulier, per service, precies zoals ze in de tekst staan."""
    if not tekst.strip() or len(tekst) > 60000:
        raise TekstFout("Vul een compose-bestand in")
    wortel = _boom(tekst)
    lijst = []
    for k, s in _diensten_knoop(wortel).value:
        if not isinstance(s, yaml.MappingNode):
            raise TekstFout(f"De service {k.value} is leeg of geen lijst van instellingen.")
        d = _dienst_model(k, s)
        lijst.append(d)
    return {"diensten": lijst, "variabelen": variabelen(tekst)}


# ---- aanpassen

def _regel_begin(t, i):
    return t.rfind("\n", 0, i) + 1


def _regel_eind(t, i):
    if i > 0 and t[i - 1] == "\n":
        return i
    j = t.find("\n", i)
    return len(t) if j < 0 else j + 1


def _laatste(n):
    """Het einde van de laatste echte waarde in een knoop (zonder lege regels of opmerkingen erna)."""
    if isinstance(n, yaml.MappingNode) and n.value:
        k, w = n.value[-1]
        return max(k.end_mark.index, _laatste(w))
    if isinstance(n, yaml.SequenceNode) and n.value:
        return _laatste(n.value[-1])
    return n.end_mark.index


def _plain_kan(w):
    if w != w.strip() or not w or "\n" in w:
        return False
    try:
        return yaml.safe_load(f"k: {w}") == {"k": w}
    except yaml.YAMLError:
        return False


def _fmt(w, oud=None):
    """Een waarde zo schrijven dat YAML hem precies zo terugleest; zonder aanhalingstekens als dat kan en het al zo stond."""
    w = str(w)
    if (oud is None or oud.style in (None, "")) and _plain_kan(w):
        return w
    return json.dumps(w, ensure_ascii=False)


def _sleutel(w):
    return w if re.fullmatch(r"[A-Za-z0-9_.-]+", w) else json.dumps(w, ensure_ascii=False)


class _Wijzigingen:
    def __init__(self, tekst):
        self.t = tekst
        self.lijst = []   # (begin, eind, nieuw)

    def vervang(self, b, e, nieuw):
        self.lijst.append((b, e, nieuw))

    def scalar(self, n, w):
        if n.value == str(w) and not _leeg(n):
            return
        if _leeg(n) and n.start_mark.index == n.end_mark.index:   # "SLEUTEL:" zonder waarde
            self.vervang(n.start_mark.index, n.end_mark.index, " " + _fmt(w))
        else:
            self.vervang(n.start_mark.index, n.end_mark.index, _fmt(w, n))

    def wis_regels(self, b, e):
        self.vervang(_regel_begin(self.t, b), _regel_eind(self.t, e), "")

    def voeg_in(self, na, regels):
        p = _regel_eind(self.t, na)
        voor = "" if p == 0 or self.t[p - 1] == "\n" else "\n"
        self.vervang(p, p, voor + "".join(r + "\n" for r in regels))

    def resultaat(self):
        t = self.t
        for b, e, nieuw in sorted(self.lijst, key=lambda x: (x[0], x[1]), reverse=True):
            t = t[:b] + nieuw + t[e:]
        return t


def _inspring(t, n):
    """Het aantal spaties voor het streepje van een lijst-item."""
    b = _regel_begin(t, n.start_mark.index)
    streep = t.rfind("-", b, n.start_mark.index)
    return " " * ((streep if streep >= 0 else n.start_mark.index) - b)


def _lijst(w, s, sk, sw, sleutel, items, oud_i, extra_i):
    """Een lijst (ports of volumes) bijwerken. items: [(tekst, i of None)] in de volgorde van het formulier."""
    insp = " " * (sk or s.value[0][0]).start_mark.column
    if sw is None or _leeg(sw):
        if not items:
            return
        regels = [f"{insp}  - {_fmt(x)}" for x, _ in items]
        if sw is None:
            w.voeg_in(_laatste(s), [f"{insp}{sleutel}:"] + regels)
        else:
            w.vervang(sk.start_mark.index, _regel_eind(w.t, sw.end_mark.index), f"{sleutel}:\n" + "".join(r + "\n" for r in regels))
        return
    if sw.flow_style or not isinstance(sw, yaml.SequenceNode):
        nieuw = [n.value if _scalar(n) else None for n in sw.value] if isinstance(sw, yaml.SequenceNode) else []
        houd = [i for i in extra_i]
        tekst = [w.t[sw.value[i].start_mark.index:sw.value[i].end_mark.index] for i in houd] + [_fmt(x) for x, _ in items]
        if nieuw != [x for x, _ in items] or houd:
            w.vervang(sw.start_mark.index, sw.end_mark.index, "[" + ", ".join(tekst) + "]")
        return
    if not items and not extra_i:   # alles weg: de sleutel zelf ook
        w.vervang(_regel_begin(w.t, sk.start_mark.index), _regel_eind(w.t, _laatste(sw)), "")
        return
    bekend = {i for _, i in items if i is not None}
    for i in oud_i:
        if i not in bekend:
            n = sw.value[i]
            w.wis_regels(n.start_mark.index, _laatste(n))
    for x, i in items:
        if i is not None:
            w.scalar(sw.value[i], x)
    nieuw = [x for x, i in items if i is None]
    if nieuw:
        insp_item = _inspring(w.t, sw.value[0])
        w.voeg_in(_laatste(sw), [f"{insp_item}- {_fmt(x)}" for x in nieuw])


def _omgeving(w, s, sk, sw, env, oud):
    insp = " " * (sk.start_mark.column if sk else s.value[0][0].start_mark.column)
    rijen = [(k, v, i) for k, v, i in env if k]
    if sw is None or _leeg(sw):
        if not rijen:
            return
        regels = [f"{insp}  {_sleutel(k)}: {_fmt(v)}" for k, v, _ in rijen]
        if sw is None:
            w.voeg_in(_laatste(s), [f"{insp}environment:"] + regels)
        else:
            w.vervang(sk.start_mark.index, _regel_eind(w.t, sw.end_mark.index), "environment:\n" + "".join(r + "\n" for r in regels))
        return
    if sw.flow_style:
        if isinstance(sw, yaml.MappingNode):
            w.vervang(sw.start_mark.index, sw.end_mark.index, "{" + ", ".join(f"{_sleutel(k)}: {_fmt(v)}" for k, v, _ in rijen) + "}")
        else:
            w.vervang(sw.start_mark.index, sw.end_mark.index, "[" + ", ".join(_fmt(f"{k}={v}") for k, v, _ in rijen) + "]")
        return
    if not rijen:   # alles weg: de sleutel zelf ook
        w.vervang(_regel_begin(w.t, sk.start_mark.index), _regel_eind(w.t, _laatste(sw)), "")
        return
    bekend = {i for _, _, i in rijen if i is not None}
    is_map = isinstance(sw, yaml.MappingNode)
    for i in oud:
        if i not in bekend:
            if is_map:
                ek, ew = sw.value[i]
                w.wis_regels(ek.start_mark.index, _laatste(ew) if not _leeg(ew) else ek.end_mark.index)
            else:
                w.wis_regels(sw.value[i].start_mark.index, _laatste(sw.value[i]))
    for k, v, i in rijen:
        if i is None:
            continue
        if is_map:
            ek, ew = sw.value[i]
            if ek.value != k:
                w.vervang(ek.start_mark.index, ek.end_mark.index, _sleutel(k))
            w.scalar(ew, v)
        elif not (v == "" and sw.value[i].value.strip() == k):   # "NAAM" zonder = blijft zo staan
            w.scalar(sw.value[i], f"{k}={v}")
    nieuw = [(k, v) for k, v, i in rijen if i is None]
    if nieuw:
        if is_map:
            ins = " " * sw.value[0][0].start_mark.column
            w.voeg_in(_laatste(sw), [f"{ins}{_sleutel(k)}: {_fmt(v)}" for k, v in nieuw])
        else:
            ins = _inspring(w.t, sw.value[0])
            w.voeg_in(_laatste(sw), [f"{ins}- {_fmt(f'{k}={v}')}" for k, v in nieuw])


def _nieuwe_dienst(insp, d):
    i2 = insp + "  "
    r = [f"{insp}{_sleutel(d['dienst'])}:", f"{i2}image: {_fmt(d.get('image', ''))}"]
    if d.get("restart") and d["restart"] != "no":
        r.append(f"{i2}restart: {_fmt(d['restart'])}")
    p = [x for x in _poorten(d)]
    if p:
        r += [f"{i2}ports:"] + [f"{i2}  - {_fmt(x)}" for x, _ in p]
    v = [x for x in _mappen(d)]
    if v:
        r += [f"{i2}volumes:"] + [f"{i2}  - {_fmt(x)}" for x, _ in v]
    e = [(k, w) for k, w, _ in _env(d) if k]
    if e:
        r += [f"{i2}environment:"] + [f"{i2}  {_sleutel(k)}: {_fmt(w)}" for k, w in e]
    return r


def _poorten(d):
    uit = []
    for p in d.get("poorten") or []:
        if str(p[0]).strip() or str(p[1]).strip():
            uit.append((f"{str(p[0]).strip()}:{str(p[1]).strip()}" + ("/udp" if p[2] == "udp" else ""), p[3] if len(p) > 3 else None))
    return uit


def _mappen(d):
    uit = []
    for v in d.get("volumes") or []:
        if str(v[0]).strip() or str(v[1]).strip():
            uit.append((f"{str(v[0]).strip()}:{str(v[1]).strip()}" + (":ro" if v[2] else ""), v[4] if len(v) > 4 else None))
    return uit


def _env(d):
    return [(str(e[0]).strip(), str(e[1]), e[2] if len(e) > 2 else None) for e in d.get("env") or [] if str(e[0]).strip()]


ZIMA_APPDATA = "/DATA/AppData/"


def appdata_omzetten(tekst):
    """Composes uit ZimaOS/CasaOS wijzen naar /DATA/AppData/...; dat wordt ${APPDATA}/... (het pad erachter blijft). Anders niets."""
    wortel = _boom(tekst)
    w = _Wijzigingen(tekst)
    for _, s in _diensten_knoop(wortel).value:
        if not isinstance(s, yaml.MappingNode):
            continue
        _, vw = _zoek(s, "volumes")
        if not isinstance(vw, yaml.SequenceNode):
            continue
        for n in vw.value:
            v = _map(n)
            if v and v[0].startswith(ZIMA_APPDATA) and len(v[0]) > len(ZIMA_APPDATA):
                w.scalar(n, f"${{APPDATA}}/{v[0][len(ZIMA_APPDATA):]}:{v[1]}" + (":ro" if v[2] else ""))
    return w.resultaat()


def pas_toe(tekst, diensten):
    """Het formulier op de tekst toepassen: alleen wat anders is, wordt op zijn eigen plek vervangen."""
    wortel = _boom(tekst)
    sk_all, sn = _zoek(wortel, "services")
    if sn is None or not isinstance(sn, yaml.MappingNode) or sn.flow_style:
        raise TekstFout("Pas de services eerst in de tekst aan; het formulier kan deze schrijfwijze niet bijwerken.")
    w = _Wijzigingen(tekst)
    origineel = {k.value: (k, s) for k, s in sn.value}
    gezien = set()
    nieuwe = []
    for d in diensten:
        oud = d.get("oud")
        if not oud or oud not in origineel:
            nieuwe.append(d)
            continue
        gezien.add(oud)
        k, s = origineel[oud]
        if d.get("dienst") and d["dienst"] != oud:
            w.vervang(k.start_mark.index, k.end_mark.index, _sleutel(d["dienst"]))
        if not isinstance(s, yaml.MappingNode) or s.flow_style or not s.value:
            continue
        model = _dienst_model(k, s)
        insp = " " * s.value[0][0].start_mark.column
        ik, iw = _zoek(s, "image")
        if iw is not None and _scalar(iw):
            w.scalar(iw, d.get("image", ""))
        elif d.get("image"):
            w.voeg_in(_laatste(s), [f"{insp}image: {_fmt(d['image'])}"])
        rk, rw = _zoek(s, "restart")
        nieuw_r = d.get("restart") or "no"
        if rw is not None and _scalar(rw) and rw.value in HERSTART:
            w.scalar(rw, nieuw_r)
        elif rw is None and nieuw_r != "no":
            w.voeg_in(_laatste(s), [f"{insp}restart: {_fmt(nieuw_r)}"])
        pk, pw = _zoek(s, "ports")
        _lijst(w, s, pk, pw, "ports", _poorten(d), [p[3] for p in model["poorten"]], model["poortenExtra"])
        vk, vw = _zoek(s, "volumes")
        _lijst(w, s, vk, vw, "volumes", _mappen(d), [v[4] for v in model["volumes"]], model["volumesExtra"])
        ek, ew = _zoek(s, "environment")
        _omgeving(w, s, ek, ew, _env(d), [e[2] for e in model["env"]])
    for naam, (k, s) in origineel.items():
        if naam not in gezien:
            w.wis_regels(k.start_mark.index, _laatste(s))
    if nieuwe:
        insp = " " * sn.value[0][0].start_mark.column
        regels = []
        for d in nieuwe:
            regels += _nieuwe_dienst(insp, d)
        w.voeg_in(_laatste(sn), regels)
    uit = w.resultaat()
    return {"compose": uit, **lees(uit)}


def _dienst_model(k, s):
    d = {"dienst": k.value, "oud": k.value, "image": "", "restart": "no", "poorten": [], "poortenExtra": [],
         "volumes": [], "volumesExtra": [], "env": [], "extra": {}}
    for sk, sw in s.value:
        naam = sk.value
        if naam == "image" and _scalar(sw):
            d["image"] = sw.value
        elif naam == "restart" and _scalar(sw) and sw.value in HERSTART:
            d["restart"] = sw.value
        elif naam == "ports" and isinstance(sw, yaml.SequenceNode):
            for i, n in enumerate(sw.value):
                p = _poort(n)
                (d["poorten"].append(p + [i]) if p else d["poortenExtra"].append(i))
        elif naam == "volumes" and isinstance(sw, yaml.SequenceNode):
            for i, n in enumerate(sw.value):
                v = _map(n)
                (d["volumes"].append(v + [None, i]) if v else d["volumesExtra"].append(i))
        elif naam == "environment" and isinstance(sw, yaml.SequenceNode):
            for i, n in enumerate(sw.value):
                e = _env_lijst(n)
                if e:
                    d["env"].append(e + [i])
        elif naam == "environment" and isinstance(sw, yaml.MappingNode):
            for i, (ek, ew) in enumerate(sw.value):
                if _scalar(ew):
                    d["env"].append([ek.value, "" if _leeg(ew) else ew.value, i])
        elif not _leeg(sw) and naam not in ("image", "ports", "volumes", "environment"):
            d["extra"][naam] = True
    return d
