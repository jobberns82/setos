#!/usr/bin/python3
"""SetOS: beheerpaneel voor Debian. Alleen de standaardbibliotheek en python3-pam."""
import appupdates, metrics, wsterminal
import grp, hashlib, tempfile, urllib.parse, urllib.request, ipaddress, json, os, pwd, re, secrets, shutil, socket, subprocess, threading, time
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
            "temperatuur": temperatuur(), "schijven": schijven(), "updates": updates["aantal"], "appupdates": sum(1 for r in list(appupdates.staat["resultaat"].values()) if r.get("update")),
            "netwerk": {"in": metrics.nu.get("net_in", 0), "uit": metrics.nu.get("net_uit", 0)},
            "samba": dienst("smbd"), "docker": dienst("docker")}

NAAM = re.compile(r"[a-z_][a-z0-9_-]{0,30}")
beheer_slot = threading.Lock()

class Fout(Exception):
    pass

def voer(*cmd, invoer=None, tijd=30):
    try:
        r = subprocess.run(cmd, input=invoer, capture_output=True, text=True, timeout=tijd, env={**os.environ, "LANG": "C"})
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

def share_info(db, naam):
    """(map, gebruiker, groep) van een share. Een eigen, lege share staat in /srv/setos; een bestaande map werkt als de eigenaar van die map."""
    m = db.get("mappen", {}).get(naam)
    if m:
        return m["pad"], m["gebruiker"], m["groep"]
    return f"{SHARE_MAP}/{naam}", EIGENAAR, EIGENAAR

def smb_tekst(db):
    t = ["# Beheerd door SetOS, wijzigingen hier worden overschreven",
         "[homes]", f"   available = {'yes' if db['thuis'] else 'no'}", "   read only = yes", "   valid users = %S"]
    for naam, rechten in sorted(db["shares"].items()):
        mag = sorted(rechten)
        schrijft = [g for g in mag if rechten[g] == "schrijven"]
        pad, gebruiker, groep = share_info(db, naam)
        t += ["", f"[{naam}]", f"   path = {pad}",
              # zonder namen zou Samba iedereen toelaten, dus dan staat de share uit
              f"   available = {'yes' if mag else 'no'}", f"   valid users = {' '.join(mag)}",
              "   read only = yes", f"   write list = {' '.join(schrijft)}", "   guest ok = no",
              f"   force user = {gebruiker}", f"   force group = {groep}",
              "   create mask = 0660", "   directory mask = 0770"]
    return "\n".join(t) + "\n"

def schrijf(pad, tekst):
    """Veilig schrijven: eerst een nieuw bestand volledig op schijf, dan in één keer vervangen."""
    with open(pad + ".nieuw", "w") as f:
        f.write(tekst)
        f.flush()
        os.fsync(f.fileno())
    if os.path.exists(pad):
        shutil.copymode(pad, pad + ".nieuw")
    os.replace(pad + ".nieuw", pad)
    try:
        fd = os.open(os.path.dirname(pad) or ".", os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    except OSError:
        pass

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
            "shares": [{"naam": n, "map": share_info(db, n)[0], "bestaand": n in db.get("mappen", {}), "rechten": r} for n, r in sorted(db["shares"].items(), key=lambda x: x[0].lower())],
            "gebruikers": [{"naam": u.pw_name, "smb": u.pw_name in klaar} for u in sorted(gewone_gebruikers(), key=lambda u: u.pw_name)]}

def kies_share_map(d, db, zelf):
    """Een bestaande map of schijf delen. Raakt de bestanden niet aan; vraagt wel je wachtwoord."""
    if not controleer(zelf, str(d.get("wachtwoord", ""))):
        time.sleep(2)
        raise Fout("Het wachtwoord klopt niet")
    pad = os.path.realpath(str(d.get("pad", "")))
    if re.search(r"[%\x00-\x1f]", pad):
        raise Fout("Dit pad bevat tekens die niet kunnen")
    if not any(pad == os.path.realpath(w["abs"]) or pad.startswith(os.path.realpath(w["abs"]) + "/") for w in wortels().values() if w["soort"] == "schijf"):
        raise Fout("Kies een map op een aangekoppelde schijf")
    if not os.path.isdir(pad):
        raise Fout("Deze map bestaat niet (meer)")
    if any(share_info(db, n)[0] == pad for n in db["shares"]):
        raise Fout("Deze map wordt al gedeeld")
    st = os.stat(pad)
    try:
        gebruiker = pwd.getpwuid(st.st_uid).pw_name
    except KeyError:
        raise Fout(f"Deze map is van een gebruiker die niet op deze server bestaat (nummer {st.st_uid}). Verander eerst de eigenaar.")
    try:
        groep = grp.getgrgid(st.st_gid).gr_name
    except KeyError:
        groep = grp.getgrgid(pwd.getpwnam(gebruiker).pw_gid).gr_name
    return pad, gebruiker, groep

def beheer_shares(actie, d, zelf=None):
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
        if d.get("pad"):
            pad, gebruiker, groep = kies_share_map(d, db, zelf)
            db.setdefault("mappen", {})[naam] = {"pad": pad, "gebruiker": gebruiker, "groep": groep}
            print(f"Shares: {zelf} deelde de bestaande map {pad} als {naam}", flush=True)
        else:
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
        db.get("mappen", {}).pop(naam, None)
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

# ---- Schijven ----
# Veiligheid: alles wat gegevens kan raken wordt op de server opnieuw gecontroleerd,
# los van wat de pagina toont. De systeemschijf en LVM/RAID/versleuteling blijven altijd buiten bereik.
SCHIJF_NAAM = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,15}")   # ook het ext4-label, max 16 tekens
DATA_FS = {"ext4": "ext4", "xfs": "xfs", "btrfs": "btrfs", "exfat": "exfat", "vfat": "vfat", "ntfs": "ntfs3"}
ZONDER_RECHTEN = {"exfat", "vfat", "ntfs"}   # Windows- en Mac-schijven
SAMENGESTELD = {"LVM2_member", "linux_raid_member", "crypto_LUKS", "zfs_member", "bcache"}
FSTAB = "/etc/fstab"
MERK = "# SetOS"
VELDEN = "NAME,PATH,TYPE,SIZE,VENDOR,MODEL,SERIAL,WWN,TRAN,RM,RO,ROTA,FSTYPE,LABEL,UUID,MOUNTPOINTS,FSUSED,FSSIZE,PTUUID,PARTUUID"

def is_schijf(b):
    return b["type"] == "disk" and not b["name"].startswith(("zram", "ram"))

def blokken():
    r = subprocess.run(["lsblk", "-J", "-b", "-o", VELDEN], capture_output=True, text=True, timeout=15)
    if r.returncode:
        raise Fout("De schijven konden niet worden gelezen")
    return [b for b in json.loads(r.stdout)["blockdevices"] if is_schijf(b)]

def alles(b):
    yield b
    for k in b.get("children") or []:
        yield from alles(k)

def koppelpunten(b):
    return [m for x in alles(b) for m in (x.get("mountpoints") or []) if m]

def vrij_pad(m):
    return m.startswith(("/mnt/", "/media/"))

def vingerafdruk(d):
    """Verandert zodra er een andere schijf op deze plek zit of de indeling wijzigt."""
    delen = [(x["name"], x.get("uuid"), x["size"], x.get("fstype")) for x in alles(d)]
    bron = json.dumps([d["path"], d["size"], d.get("model"), d.get("serial"), d.get("wwn"), d.get("ptuuid"), delen])
    return hashlib.sha256(bron.encode()).hexdigest()[:16]

def fstab():
    with open(FSTAB) as f:
        return f.read().splitlines()

def fstab_velden(regel):
    v = regel.split()
    return None if not v or v[0].startswith("#") or len(v) < 2 else [x.replace("\\040", " ") for x in v]

def door_setos():
    """Koppelpunten die SetOS zelf in /etc/fstab heeft gezet."""
    r = fstab()
    return {v[1] for i, regel in enumerate(r) if (v := fstab_velden(regel)) and i and r[i - 1].startswith(MERK)}

def bronnen(x):
    """Alle manieren waarop /etc/fstab naar dit deel kan verwijzen."""
    namen = {x["path"]}
    for sleutel, veld, map_ in (("UUID", "uuid", "by-uuid"), ("LABEL", "label", "by-label"), ("PARTUUID", "partuuid", "by-partuuid")):
        if x.get(veld):
            namen |= {f"{sleutel}={x[veld]}", f'{sleutel}="{x[veld]}"', f"/dev/disk/{map_}/{x[veld]}"}
    return namen

def in_fstab(mp=None, deel=None):
    namen = bronnen(deel) if deel else set()
    for regel in fstab():
        v = fstab_velden(regel)
        if v and (v[1] == mp or v[0] in namen):
            return True
    return False

def schrijf_fstab(regels):
    shutil.copy2(FSTAB, FSTAB + ".setos-reserve")   # vorige versie blijft altijd bewaard
    schrijf(FSTAB, "\n".join(regels) + "\n")
    subprocess.run(["systemctl", "daemon-reload"], capture_output=True, timeout=60)

def zonder_setos(regels, mp):
    uit = []
    for regel in regels:
        v = fstab_velden(regel)
        if v and v[1] == mp and uit and uit[-1].startswith(MERK):
            uit.pop()
            continue
        uit.append(regel)
    return uit

def schijfstaat(d):
    mt = koppelpunten(d)
    samengesteld = any(x.get("fstype") in SAMENGESTELD or (x is not d and x.get("children")) for x in alles(d))
    if any(not vrij_pad(m) for m in mt):
        reden = "Systeemschijf. Hier verandert SetOS niets."
    elif samengesteld:
        reden = "Onderdeel van LVM, RAID of versleuteling. Dat beheert SetOS niet."
    elif d.get("ro"):
        reden = "Deze schijf is alleen-lezen."
    elif not d.get("size"):
        reden = "Geen schijf of kaart gevonden."
    else:
        reden = ""
    return reden, mt

def schijvenoverzicht():
    beheerd, uit = door_setos(), []
    for d in blokken():
        reden, mt = schijfstaat(d)
        delen = d.get("children") or ([d] if d.get("fstype") else [])
        lijst = []
        for x in delen:
            mp = next((m for m in x.get("mountpoints") or [] if m), None)
            lijst.append({"naam": x["name"], "label": x.get("label") or "", "fstype": x.get("fstype") or "",
                          "grootte": x["size"], "koppel": mp, "gebruikt": x.get("fsused"), "totaal": x.get("fssize"),
                          "kan_koppelen": not reden and not mp and x.get("fstype") in DATA_FS and bool(x.get("uuid")),
                          "kan_ontkoppelen": not reden and bool(mp) and vrij_pad(mp) and (mp in beheerd or not in_fstab(mp=mp))})
        uit.append({"naam": d["name"], "pad": d["path"], "grootte": d["size"], "model": (d.get("model") or "").strip(),
                    "fabrikant": "" if (d.get("vendor") or "").strip().upper() in ("", "ATA") else d["vendor"].strip(), "serie": (d.get("serial") or "").strip(),
                    "verbinding": (d.get("tran") or "").upper(), "verwisselbaar": bool(d.get("rm")),
                    "medium": "hdd" if str(d.get("rota")).lower() in ("1", "true") else "ssd",
                    "id": vingerafdruk(d), "slot": reden or ("Ontkoppel eerst om te formatteren." if mt else ""),
                    "soort": "Systeem" if reden.startswith("Systeem") else "Geblokkeerd" if reden else "Data", "systeem": bool(reden), "delen": lijst})
    return sorted(uit, key=lambda x: (not x["systeem"], x["naam"]))

def zoek(d):
    """De schijf zoals de pagina hem zag; is er intussen iets veranderd, dan stoppen."""
    naam = str(d.get("schijf", ""))
    for b in blokken():
        if b["name"] == naam:
            if vingerafdruk(b) != d.get("id"):
                raise Fout("Deze schijf is intussen veranderd. Vernieuw de pagina en kijk opnieuw.")
            return b
    raise Fout("Deze schijf is niet meer aanwezig. Vernieuw de pagina.")

def koppel_aan(deel, fstype, mp):
    uuid = deel["uuid"]
    if in_fstab(mp=mp, deel=deel):
        raise Fout("Deze schijf of map staat al in /etc/fstab")
    if os.path.ismount(mp) or os.path.islink(mp) or (os.path.isdir(mp) and os.listdir(mp)) or (os.path.exists(mp) and not os.path.isdir(mp)):
        raise Fout(f"De map {mp} bestaat al en is niet leeg")
    nieuw = not os.path.exists(mp)
    os.makedirs(mp, exist_ok=True)
    oud = fstab()
    opties = "defaults,nofail"
    if fstype in ZONDER_RECHTEN:   # kent geen eigenaar per bestand: root is eigenaar, de groep setos mag ook schrijven
        try:
            opties += f",uid=0,gid={grp.getgrnam('setos').gr_gid},umask=0002"
        except KeyError:
            pass
    schrijf_fstab(oud + [f"{MERK}: aangekoppeld via SetOS", f"UUID={uuid} {mp} {DATA_FS[fstype]} {opties} 0 {2 if fstype == 'ext4' else 0}"])
    try:
        voer("mount", mp, tijd=120)
    except Fout:
        schrijf_fstab(oud)   # alles terug zoals het was
        if nieuw:
            os.rmdir(mp)
        raise

def in_gebruik(mp):
    """Staan er gegevens van apps of een share op dit koppelpunt? Dan niet ontkoppelen of wissen."""
    if mp in data_schijven():
        raise Fout("Op deze schijf staan gegevens van je apps. Kies eerst een andere schijf bij Apps en verplaats die apps.")
    if any((m["pad"] + "/").startswith(mp + "/") for m in lees_shares().get("mappen", {}).values()):
        raise Fout("Op deze schijf staat een share. Stop eerst het delen bij Shares.")

def wacht_udev():
    try:
        subprocess.run(["udevadm", "settle"], capture_output=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        time.sleep(2)

def beheer_schijven(actie, d, zelf):
    if actie == "smart-installeer":
        return smart_installeer(zelf)
    b = zoek(d)
    reden, mt = schijfstaat(b)
    if reden:
        raise Fout(reden)
    delen = b.get("children") or [b]
    if actie in ("koppel", "ontkoppel"):
        x = next((x for x in delen if x["name"] == d.get("deel")), None)
        if not x:
            raise Fout("Dit deel van de schijf bestaat niet")
        mp = next((m for m in x.get("mountpoints") or [] if m), None)
    if actie == "koppel":
        naam = str(d.get("naam", ""))
        if not SCHIJF_NAAM.fullmatch(naam):
            raise Fout("Gebruik letters, cijfers, - of _ (geen spaties, max 16 tekens)")
        if mp or x.get("fstype") not in DATA_FS or not x.get("uuid"):
            raise Fout("Dit deel kan niet worden aangekoppeld")
        koppel_aan(x, x["fstype"], f"/mnt/{naam}")
        print(f"Schijven: {zelf} koppelde {x['path']} aan op /mnt/{naam}", flush=True)
    elif actie == "ontkoppel":
        if not mp or not vrij_pad(mp):
            raise Fout("Dit deel kan niet worden ontkoppeld")
        in_gebruik(mp)
        setos = mp in door_setos()
        if not setos and in_fstab(mp=mp):
            raise Fout("Deze schijf staat in /etc/fstab maar is niet door SetOS toegevoegd. Pas die zelf aan.")
        r = subprocess.run(["umount", mp], capture_output=True, text=True, timeout=120)
        if r.returncode:
            raise Fout("De schijf is nog in gebruik, bijvoorbeeld door een app of een open bestand. Sluit dat eerst af." if "busy" in r.stderr else "Ontkoppelen is niet gelukt")
        if setos:
            schrijf_fstab(zonder_setos(fstab(), mp))
        try:
            os.rmdir(mp)   # alleen als de lege map overblijft
        except OSError:
            pass
        print(f"Schijven: {zelf} ontkoppelde {mp}", flush=True)
    elif actie == "wis":
        # Dubbele controle: de exacte schijfnaam en het wachtwoord van wie is ingelogd
        if mt:
            raise Fout("Ontkoppel eerst alle delen van deze schijf")
        if d.get("bevestig") != b["name"]:
            raise Fout("De schijfnaam klopt niet")
        label = str(d.get("label", ""))
        if not SCHIJF_NAAM.fullmatch(label):
            raise Fout("Gebruik voor de naam letters, cijfers, - of _ (geen spaties, max 16 tekens)")
        mp = f"/mnt/{label}"
        if in_fstab(mp=mp) or os.path.ismount(mp) or (os.path.isdir(mp) and os.listdir(mp)):
            raise Fout(f"De map {mp} is al in gebruik, kies een andere naam")
        setos = door_setos()
        for regel in fstab():
            v = fstab_velden(regel)
            if v and any(v[0] in bronnen(x) for x in alles(b)):
                if v[1] not in setos:
                    raise Fout(f"Deze schijf staat in /etc/fstab ({v[1]}) maar is niet door SetOS toegevoegd. Haal die regel eerst zelf weg.")
                in_gebruik(v[1])   # ook als hij nu niet is aangekoppeld
        if not controleer(zelf, str(d.get("wachtwoord", ""))):
            time.sleep(2)
            raise Fout("Het wachtwoord klopt niet")
        print(f"Schijven: {zelf} wist {b['path']} ({b.get('model') or ''} {b['size']} bytes)", flush=True)
        regels = fstab()   # oude SetOS-regels van deze schijf zijn na het wissen zinloos
        for x in alles(b):
            for regel in regels:
                v = fstab_velden(regel)
                if v and x.get("uuid") and v[0] == f"UUID={x['uuid']}":
                    regels = zonder_setos(regels, v[1])
        if regels != fstab():
            schrijf_fstab(regels)
        for x in reversed(list(alles(b))):
            voer("wipefs", "--all", x["path"])
        voer("sfdisk", "--wipe", "always", "--wipe-partitions", "always", b["path"], invoer="label: gpt\n,,L\n", tijd=120)
        wacht_udev()
        deel = None
        for _ in range(20):
            kind = next((k for k in blokken() if k["name"] == b["name"]), {}).get("children") or []
            # precies één nieuwe partitie die (bijna) de hele schijf beslaat, anders niet formatteren
            if len(kind) == 1 and kind[0]["size"] >= b["size"] - 16 * 2**20 and os.path.exists(kind[0]["path"]):
                deel = kind[0]["path"]
                break
            time.sleep(0.5)
        if not deel:
            raise Fout("De nieuwe indeling is gemaakt, maar de partitie verscheen niet. Start de server opnieuw op.")
        voer("mkfs.ext4", "-F", "-q", "-m", "0", "-L", label, deel, tijd=1800)
        wacht_udev()
        uuid = subprocess.run(["blkid", "-s", "UUID", "-o", "value", deel], capture_output=True, text=True, timeout=30).stdout.strip()
        if not uuid:
            raise Fout("De schijf is geformatteerd, maar aankoppelen lukte niet. Probeer het via Aankoppelen.")
        koppel_aan({"path": deel, "uuid": uuid, "label": label}, "ext4", mp)
        print(f"Schijven: {b['path']} geformatteerd als ext4 en aangekoppeld op {mp}", flush=True)
    else:
        raise Fout("Onbekende actie")

# ---- Bestanden ----
# Alleen binnen de wortels: aangekoppelde schijven (/mnt, /media), de shares en de persoonlijke mappen.
# Elk pad wordt opgelost (ook via koppelingen) en moet binnen zijn wortel blijven.
PRULLENBAK = ".prullenbak"          # zelfde map als in Files: in de bovenste map van elke wortel
DEEL = ".setos-deel"                # half geüploade bestanden

def wortels():
    uit = {}
    gezien = set()
    for regel in lees("/proc/mounts").splitlines():
        mp = re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), regel.split()[1])
        for basis, sleutel in (("/mnt/", "m"), ("/media/", "x")):
            naam = mp[len(basis):]
            if mp.startswith(basis) and naam and "/" not in naam and mp not in gezien:
                gezien.add(mp)
                uit[f"{sleutel}.{naam}"] = {"naam": naam, "abs": mp, "soort": "schijf"}
    if os.path.isdir(SHARE_MAP):
        uit["shares"] = {"naam": "Shares", "abs": SHARE_MAP, "soort": "shares"}
    if os.path.isdir(APPDATA_SYSTEEM):
        uit["appdata"] = {"naam": "AppData", "abs": APPDATA_SYSTEEM, "soort": "appdata"}
    uit["home"] = {"naam": "Persoonlijke mappen", "abs": "/home", "soort": "home"}
    return uit

def ongeldige_naam(n):
    return not n or n in (".", "..") or "/" in n or "\0" in n or len(n.encode()) > 255 or n.endswith(DEEL)

def los_op(rel, mag_bak=False):
    """'m.Films/Series/x' -> (wortel, absoluut pad). Weigert alles buiten de wortel."""
    delen = [d for d in str(rel).split("/") if d != ""]
    if not delen:
        raise Fout("Kies eerst een schijf of map")
    w = wortels().get(delen[0])
    if not w:
        raise Fout("Deze schijf of map bestaat niet (meer)")
    if any(ongeldige_naam(d) for d in delen[1:]) or (len(delen) > 1 and delen[1] == PRULLENBAK and not mag_bak):
        raise Fout("Ongeldig pad")
    basis = os.path.realpath(w["abs"])
    pad = os.path.realpath(os.path.join(basis, *delen[1:]))
    if pad != basis and not pad.startswith(basis + os.sep):
        raise Fout("Dit pad ligt buiten de schijf")
    return w, basis, pad

def zelfde_eigenaar(pad):
    """Nieuwe bestanden krijgen de eigenaar van hun map (SetOS draait als root)."""
    st = os.stat(os.path.dirname(pad))
    os.lchown(pad, st.st_uid, st.st_gid)

def maplijst(rel):
    if not str(rel).strip("/"):
        uit = []
        for sleutel, w in wortels().items():
            try:
                t = shutil.disk_usage(w["abs"])
                uit.append({"id": sleutel, "naam": w["naam"], "soort": w["soort"], "vrij": t.free, "totaal": t.total, "abs": w["abs"]})
            except OSError:
                pass
        return {"wortels": uit, "bak": len(baklijst())}
    w, basis, pad = los_op(rel)
    if not os.path.isdir(pad):
        raise Fout("Deze map bestaat niet (meer)")
    items = []
    with os.scandir(pad) as it:
        for e in it:
            if (pad == basis and e.name in (PRULLENBAK, "lost+found")) or e.name.endswith(DEEL):
                continue
            try:
                st = e.stat()
                items.append({"naam": e.name, "map": e.is_dir(), "grootte": None if e.is_dir() else st.st_size, "gewijzigd": int(st.st_mtime * 1000)})
            except OSError:
                items.append({"naam": e.name, "map": False, "grootte": None, "gewijzigd": None})
    t = shutil.disk_usage(pad)
    return {"items": items, "vrij": t.free, "totaal": t.total, "abs": pad}

def baklijst():
    uit = []
    for sleutel, w in wortels().items():
        bak = os.path.join(w["abs"], PRULLENBAK)
        try:
            namen = os.listdir(bak)
        except OSError:
            continue
        for n in namen:
            if n.endswith(".json"):
                try:
                    with open(os.path.join(bak, n)) as f:
                        info = json.load(f)
                    uit.append({"id": f"{sleutel}/{n[:-5]}", "naam": info["naam"], "pad": info["pad"], "map": info.get("map", False),
                                "grootte": info.get("grootte"), "verwijderd": info.get("verwijderd"), "wortel": w["naam"]})
                except (OSError, ValueError, KeyError):
                    pass
    return sorted(uit, key=lambda x: -(x["verwijderd"] or 0))

def bakitem(bid):
    sleutel, _, nr = str(bid).partition("/")
    w = wortels().get(sleutel)
    if not w or not re.fullmatch(r"[0-9]+-[0-9a-f]+", nr):
        raise Fout("Dit staat niet meer in de prullenbak")
    bak = os.path.join(w["abs"], PRULLENBAK)
    try:
        with open(os.path.join(bak, nr + ".json")) as f:
            info = json.load(f)
    except (OSError, ValueError):
        raise Fout("Dit staat niet meer in de prullenbak")
    if ongeldige_naam(info.get("naam", "")):
        raise Fout("Dit item is beschadigd")
    return sleutel, bak, nr, info

def naar_bak(pad, basis, rel):
    bak = os.path.join(basis, PRULLENBAK)
    os.makedirs(bak, exist_ok=True)
    nr = f"{int(time.time() * 1000)}-{secrets.token_hex(3)}"
    st = os.lstat(pad)
    os.mkdir(os.path.join(bak, nr))
    try:
        os.rename(pad, os.path.join(bak, nr, os.path.basename(pad)))
    except OSError as e:
        os.rmdir(os.path.join(bak, nr))
        raise Fout(f"{os.path.basename(pad)} kan niet naar de prullenbak" + (" (andere schijf)" if e.errno == 18 else ""))
    schrijf(os.path.join(bak, nr + ".json"), json.dumps({"pad": rel, "naam": os.path.basename(pad), "map": os.path.isdir(os.path.join(bak, nr, os.path.basename(pad))),
                                                          "grootte": None if os.path.isdir(os.path.join(bak, nr, os.path.basename(pad))) else st.st_size, "verwijderd": int(time.time() * 1000)}))

# Kopiëren en verplaatsen lopen op de achtergrond; de pagina vraagt de voortgang op
taken, taken_slot = {}, threading.Lock()

def vrije_naam(map_, naam):
    """Nooit overschrijven: 'foto.jpg' wordt 'foto (2).jpg' als die al bestaat."""
    if not os.path.lexists(os.path.join(map_, naam)):
        return naam
    stam, ext = (naam, "") if naam.startswith(".") or "." not in naam else (naam.rsplit(".", 1)[0], "." + naam.rsplit(".", 1)[1])
    i = 2
    while os.path.lexists(os.path.join(map_, f"{stam} ({i}){ext}")):
        i += 1
    return f"{stam} ({i}){ext}"

def omvang(pad):
    if os.path.islink(pad) or not os.path.isdir(pad):
        return os.lstat(pad).st_size
    totaal = 0
    for basis, _, bestanden in os.walk(pad):
        for b in bestanden:
            try:
                totaal += os.lstat(os.path.join(basis, b)).st_size
            except OSError:
                pass
    return totaal

def eigenaar_boom(pad, uid, gid):
    os.lchown(pad, uid, gid)
    if os.path.isdir(pad) and not os.path.islink(pad):
        for basis, mappen, bestanden in os.walk(pad):
            for n in mappen + bestanden:
                os.lchown(os.path.join(basis, n), uid, gid)

def voer_plak_uit(tid, bronnen, doel, knip, zelf):
    t = taken[tid]
    def kopie(src, dst):
        with open(src, "rb") as a, open(dst, "xb") as b:
            while stuk := a.read(4 * 1024 * 1024):
                b.write(stuk)
                t["gedaan"] += len(stuk)
        shutil.copystat(src, dst)
    try:
        st = os.stat(doel)
        for src in bronnen:
            naam = vrije_naam(doel, os.path.basename(src))
            t["huidig"] = os.path.basename(src)
            eind = os.path.join(doel, naam)
            if knip:
                try:
                    os.rename(src, eind)   # zelfde schijf: direct en veilig
                    t["gedaan"] += omvang(eind)
                    print(f"Bestanden: {zelf} verplaatste {src} naar {eind}", flush=True)
                    continue
                except OSError as e:
                    if e.errno != 18:   # 18 = andere schijf: dan kopiëren en daarna pas weghalen
                        raise
            deel = os.path.join(doel, f".{naam[:200]}.{secrets.token_hex(3)}{DEEL}")
            try:
                if os.path.isdir(src) and not os.path.islink(src):
                    shutil.copytree(src, deel, symlinks=True, copy_function=kopie)
                elif os.path.islink(src):
                    os.symlink(os.readlink(src), deel)
                else:
                    kopie(src, deel)
                eigenaar_boom(deel, st.st_uid, st.st_gid)
                if os.path.lexists(eind):
                    raise Fout(f"{naam} bestaat intussen al")
                os.rename(deel, eind)
                deel = None
            finally:
                if deel and os.path.lexists(deel):
                    shutil.rmtree(deel, ignore_errors=True) if os.path.isdir(deel) and not os.path.islink(deel) else os.remove(deel)
            if knip:   # pas na een geslaagde kopie het origineel weghalen
                shutil.rmtree(src) if os.path.isdir(src) and not os.path.islink(src) else os.remove(src)
            print(f"Bestanden: {zelf} {'verplaatste' if knip else 'kopieerde'} {src} naar {eind}", flush=True)
    except Fout as f:
        t["fout"] = str(f)
    except OSError as e:
        t["fout"] = "De schijf is vol" if e.errno == 28 else "Hier mag niet worden geschreven" if e.errno == 13 else f"Niet gelukt bij {t['huidig']}"
    except shutil.Error:
        t["fout"] = f"Niet alles kon worden gekopieerd ({t['huidig']})"
    finally:
        t["klaar"] = True

def plak(d, zelf):
    _, doelbasis, doel = los_op(d.get("doel"))
    if not os.path.isdir(doel):
        raise Fout("De doelmap bestaat niet (meer)")
    paden = d.get("paden")
    if not isinstance(paden, list) or not paden:
        raise Fout("Niets om te plakken")
    knip = d.get("knip") is True
    bronnen = []
    for rel in paden:
        _, basis, src = los_op(rel)
        if src == basis:
            raise Fout("Een hele schijf kun je niet kopiëren of verplaatsen")
        if not os.path.lexists(src):
            raise Fout(f"{os.path.basename(src)} bestaat niet meer")
        if doel == src or doel.startswith(src + os.sep):
            raise Fout(f"{os.path.basename(src)} kan niet in zichzelf worden geplakt")
        if knip and os.path.dirname(src) == doel:
            continue   # verplaatsen naar dezelfde map: niets te doen
        bronnen.append(src)
    tid = secrets.token_hex(6)
    with taken_slot:
        for k in [k for k, v in list(taken.items()) if v["klaar"] and v["start"] < time.time() - 3600]:
            del taken[k]
        taken[tid] = {"klaar": not bronnen, "fout": None, "gedaan": 0, "totaal": sum(omvang(b) for b in bronnen), "huidig": "", "aantal": len(bronnen), "start": time.time()}
    if bronnen:
        threading.Thread(target=voer_plak_uit, args=(tid, bronnen, doel, knip, zelf), daemon=True).start()
    return tid

# ---- Apps (Docker Compose) ----
# Elke app is een eigen compose-project in /var/lib/setos/apps/<naam>. Gegevens staan in <appdata>/<naam>,
# in het compose-bestand bereikbaar als ${APPDATA}. Docker start pas als de appdata-schijf is aangekoppeld.
APPS_MAP = "/var/lib/setos/apps"
INSTELLINGEN = "/var/lib/setos/instellingen.json"
APP_NAAM = re.compile(r"[a-z0-9][a-z0-9_-]{0,30}")
DOCKER_WACHT = "/etc/systemd/system/docker.service.d/setos-appdata.conf"
APPDATA_SYSTEEM = "/srv/setos-appdata"   # appdata op de systeemschijf (bijvoorbeeld bij een server met één schijf)

def instellingen():
    try:
        with open(INSTELLINGEN) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}

def appdata():
    return instellingen().get("appdata")

def appdata_ok(basis):
    """Is de appdata-map bereikbaar? Op een aparte schijf moet die schijf aangekoppeld zijn."""
    if not basis:
        return False
    return os.path.isdir(basis) if basis == APPDATA_SYSTEEM else os.path.ismount(os.path.dirname(basis))

_compose = []

def compose():
    if _compose:
        return _compose[0]
    c = zoek_compose()
    _compose.append(c)
    return c

def zoek_compose():
    if shutil.which("docker") and subprocess.run(["docker", "compose", "version"], capture_output=True, timeout=30).returncode == 0:
        return ["docker", "compose"]
    if shutil.which("docker-compose"):   # los programma (Debian); versie 1 kent de nodige opties niet
        v = subprocess.run(["docker-compose", "version", "--short"], capture_output=True, text=True, timeout=30).stdout.strip().lstrip("v")
        if v[:1].isdigit() and int(v.split(".")[0]) >= 2:
            return ["docker-compose"]
        raise Fout("Docker Compose 2 of nieuwer is nodig")
    raise Fout("Docker Compose is niet geïnstalleerd")

def app_map(naam):
    if not APP_NAAM.fullmatch(str(naam)):
        raise Fout("Gebruik kleine letters, cijfers, - of _ en begin met een letter of cijfer")
    return os.path.join(APPS_MAP, naam)

def dc(naam, *args, tijd=120):
    m = app_map(naam)
    return subprocess.run(compose() + ["-p", naam, "-f", os.path.join(m, "docker-compose.yml"), *args],
                          cwd=m, capture_output=True, text=True, timeout=tijd)

def zet_appdata(d):
    mp = str(d.get("schijf", ""))
    if mp == "systeem":
        os.makedirs(APPDATA_SYSTEEM, exist_ok=True)
        os.makedirs(os.path.dirname(INSTELLINGEN), exist_ok=True)
        schrijf(INSTELLINGEN, json.dumps({**instellingen(), "appdata": APPDATA_SYSTEEM}))
        werk_docker_wacht()   # bestaande apps op een andere schijf blijven daarop wachten
        return
    schijven = {w["abs"] for w in wortels().values() if w["soort"] == "schijf"}
    if mp not in schijven or not os.path.ismount(mp):
        raise Fout("Kies een aangekoppelde schijf")
    if re.search(r"\s", mp):
        raise Fout("Kies een schijf zonder spatie in de naam")
    basis = os.path.join(mp, "AppData")
    os.makedirs(basis, exist_ok=True)
    os.makedirs(os.path.dirname(INSTELLINGEN), exist_ok=True)
    schrijf(INSTELLINGEN, json.dumps({**instellingen(), "appdata": basis}))
    werk_docker_wacht()

def data_schijf(pad):
    """Het koppelpunt van de schijf waar dit appdata-pad op staat (<schijf>/AppData/<app>), of None op de systeemschijf."""
    if not pad or pad == APPDATA_SYSTEEM or pad.startswith(APPDATA_SYSTEEM + "/"):
        return None
    m = re.fullmatch(r"(/(?:mnt|media)/[^/]+(?:/[^/]+)?)/AppData(?:/.*)?", pad)   # zoals zet_appdata het maakt: <koppelpunt>/AppData
    return m.group(1) if m else None

def app_data_ok(naam):
    """Staat de schijf met de gegevens van deze app er? Anders zou Docker lege mappen op de systeemschijf maken."""
    mp = data_schijf(lees_env(naam).get("APPDATA", "").strip())
    return mp is None or os.path.ismount(mp)

def data_schijven():
    """Alle schijven waar gegevens van apps op staan, plus de gekozen appdata-schijf."""
    uit = {data_schijf(lees_env(n).get("APPDATA", "").strip()) for n in appnamen()} | {data_schijf(appdata())}
    return sorted(m for m in uit if m)

def werk_docker_wacht():
    """Standaard systemd: Docker (en dus elke app) start pas als alle schijven met appdata zijn aangekoppeld."""
    mps = [m for m in data_schijven() if not re.search(r"\s", m)]
    if not mps:
        if os.path.exists(DOCKER_WACHT):
            os.remove(DOCKER_WACHT)
            subprocess.run(["systemctl", "daemon-reload"], capture_output=True, timeout=60)
        return
    tekst = "# Beheerd door SetOS\n[Unit]\n" + "".join(f"RequiresMountsFor={m}\n" for m in mps)
    if lees(DOCKER_WACHT) != tekst:
        os.makedirs(os.path.dirname(DOCKER_WACHT), exist_ok=True)
        schrijf(DOCKER_WACHT, tekst)
        subprocess.run(["systemctl", "daemon-reload"], capture_output=True, timeout=60)

def app_containers(naam):
    r = dc(naam, "ps", "--all", "--format", "json", tijd=30)
    tekst = r.stdout.strip()
    if r.returncode or not tekst:
        return []
    try:
        data = json.loads(tekst)
        return data if isinstance(data, list) else [data]
    except ValueError:
        return [json.loads(regel) for regel in tekst.splitlines() if regel.strip().startswith("{")]

LOGO_MAX = 3 * 1024 * 1024

def app_meta(naam):
    """Weergave-gegevens van een app (naam, adres, logo); staan naast het compose-bestand en veranderen niets aan de containers."""
    m = app_map(naam)
    try:
        meta = json.loads(lees(os.path.join(m, "meta.json"), "{}"))
    except ValueError:
        meta = {}
    logo = next((f for f in ("logo.png", "logo.jpg", "logo.gif", "logo.webp", "logo.svg") if os.path.isfile(os.path.join(m, f))), "")
    return {"titel": str(meta.get("titel", "")), "url": str(meta.get("url", "")),
            "logo": int(os.path.getmtime(os.path.join(m, logo))) if logo else 0}

def logo_soort(b):
    for kop, ext in ((b"\x89PNG\r\n\x1a\n", "png"), (b"\xff\xd8\xff", "jpg"), (b"GIF8", "gif")):
        if b.startswith(kop):
            return ext
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp"
    if b"<svg" in b[:2000].lower():
        return "svg"
    raise Fout("Kies een PNG-, JPG-, GIF-, WebP- of SVG-afbeelding")

def app_logo_pad(naam):
    m = app_map(naam)
    return next((os.path.join(m, f) for f in ("logo.png", "logo.jpg", "logo.gif", "logo.webp", "logo.svg") if os.path.isfile(os.path.join(m, f))), "")

def app_meta_opslaan(d):
    naam = str(d.get("naam", ""))
    m = app_map(naam)
    if not os.path.isfile(os.path.join(m, "docker-compose.yml")):
        raise Fout("Die app bestaat niet")
    titel = str(d.get("titel", "")).strip()[:60]
    url = str(d.get("url", "")).strip()
    if url and not re.fullmatch(r"https?://[^\s<>\"']{1,300}", url):
        raise Fout("Het adres moet beginnen met http:// of https://")
    nieuw = None
    logo = d.get("logo")
    if logo:
        kop, _, b64 = str(logo).partition(",")
        if not kop.startswith("data:") or not b64:
            raise Fout("Het logo kon niet gelezen worden")
        try:
            data = __import__("base64").b64decode(b64, validate=True)
        except ValueError:
            raise Fout("Het logo kon niet gelezen worden")
        if len(data) > LOGO_MAX:
            raise Fout("Het logo is te groot (maximaal 3 MB)")
        nieuw = (logo_soort(data), data)
    schrijf(os.path.join(m, "meta.json"), json.dumps({"titel": titel, "url": url}))
    if nieuw or d.get("logo_weg"):
        for f in ("logo.png", "logo.jpg", "logo.gif", "logo.webp", "logo.svg"):
            if os.path.isfile(os.path.join(m, f)):
                os.remove(os.path.join(m, f))
    if nieuw:
        with open(os.path.join(m, "logo." + nieuw[0]), "wb") as f:
            f.write(nieuw[1])
    return {"ok": True}

def appslijst():
    uit = []
    try:
        namen = sorted(os.listdir(APPS_MAP))
    except OSError:
        namen = []
    for naam in namen:
        if not APP_NAAM.fullmatch(naam) or not os.path.isfile(os.path.join(APPS_MAP, naam, "docker-compose.yml")):
            continue
        try:
            cs = app_containers(naam)
        except (Fout, OSError, subprocess.SubprocessError, ValueError):
            cs = []
        draait = sum(c.get("State") == "running" for c in cs)
        poorten = sorted({p["PublishedPort"] for c in cs for p in (c.get("Publishers") or []) if p.get("PublishedPort") and p.get("Protocol", "tcp") == "tcp"})
        bezig = next((t for t in list(taken.values()) if t.get("app") == naam and not t["klaar"]), None)
        uit.append({"naam": naam, "containers": len(cs), "draait": draait, "poorten": poorten,
                    "status": "bezig" if bezig else "actief" if cs and draait == len(cs) else "deels" if draait else "gestopt",
                    "data": os.path.join(lees_env(naam).get("APPDATA", "")), "update": appupdates.update_nodig(naam),
                    "auto": bool(appupdates.staat["auto"].get(naam)), **app_meta(naam)})
    return uit

def lees_env(naam):
    try:
        return dict(regel.split("=", 1) for regel in lees(os.path.join(app_map(naam), ".env")).splitlines() if "=" in regel)
    except OSError:
        return {}

def app_taak(naam, stappen, zelf):
    """Docker-commando's op de achtergrond (downloaden kan lang duren); de uitvoer is te volgen."""
    if any(a[0] in ("up", "start", "restart") for a in stappen) and not app_data_ok(naam):
        raise Fout("De schijf met de gegevens van deze app is niet aangekoppeld. Koppel die eerst aan bij Schijven.")
    tid = secrets.token_hex(6)
    with taken_slot:
        if any(t.get("app") == naam and not t["klaar"] for t in list(taken.values())):
            raise Fout("Met deze app is al iets bezig")
        taken[tid] = {"klaar": False, "fout": None, "gedaan": 0, "totaal": len(stappen), "huidig": "", "aantal": 1,
                      "start": time.time(), "app": naam, "log": []}
    def werk():
        t = taken[tid]
        try:
            for args in stappen:
                t["huidig"] = " ".join(args)
                p = subprocess.Popen(compose() + ["-p", naam, "-f", os.path.join(app_map(naam), "docker-compose.yml"), *args],
                                     cwd=app_map(naam), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
                for regel in p.stdout:
                    t["log"] = (t["log"] + [regel.rstrip()])[-300:]
                if p.wait():
                    raise Fout((t["log"] or ["Docker gaf een fout"])[-1][:300])
                t["gedaan"] += 1
            print(f"Apps: {zelf} {' / '.join(' '.join(a) for a in stappen)} voor {naam}", flush=True)
        except Fout as f:
            t["fout"] = str(f)
        except (OSError, subprocess.SubprocessError):
            t["fout"] = "Docker kon niet worden gestart"
        finally:
            t["klaar"] = True
    threading.Thread(target=werk, daemon=True).start()
    return tid

def compose_fout(r):
    reden = ((r.stderr or r.stdout).strip().splitlines() or ["onbekende fout"])[-1]
    reden = re.sub(r"^(validating )?\S*docker-compose\.proef\.yml:?\s*", "", reden)   # pad van het proefbestand weglaten
    return "Het compose-bestand klopt niet: " + reden[:300]

def controleer_compose(map_, tekst):
    """Laat Docker Compose zelf het bestand controleren voordat er iets verandert."""
    if not tekst.strip() or len(tekst) > 60000:
        raise Fout("Plak een compose-bestand")
    proef = os.path.join(map_, "docker-compose.proef.yml")
    schrijf(proef, tekst)
    try:
        r = subprocess.run(compose() + ["-f", proef, "config", "-q"], cwd=map_, capture_output=True, text=True, timeout=60)
        if r.returncode:
            raise Fout(compose_fout(r))
        doel = os.path.join(map_, "docker-compose.yml")
        if os.path.exists(doel):
            shutil.copy2(doel, os.path.join(map_, "docker-compose.vorige.yml"))   # de vorige versie blijft bewaard
        os.replace(proef, doel)
    finally:
        if os.path.exists(proef):
            os.remove(proef)

PROEFNAAM = "setosproef"   # projectnaam in de proefrun; komt voor in namen van volumes en netwerken
SENTINEL = "/__SETOS_APPDATA__"   # staat in de proefrun op de plek van ${APPDATA}

VARIABELE = re.compile(r"(?<!\$)\$\{([A-Za-z_][A-Za-z0-9_]*)([^}]*)\}")

def lees_compose(tekst, soepel=False):
    """Docker Compose zelf zet het bestand om naar JSON (zo hoeft SetOS geen YAML te kunnen lezen).
    soepel (voor het formulier): variabelen zonder standaardwaarde, zoals ${NAAM} of ${NAAM:?uitleg}, krijgen tijdelijk
    een eigen waarde; die wordt in het resultaat weer de oorspronkelijke tekst, zodat die ongewijzigd terug de compose in gaat."""
    if not tekst.strip() or len(tekst) > 60000:
        raise Fout("Vul een compose-bestand in")
    omgeving = {**os.environ, "APPDATA": SENTINEL}
    terugzet = {}   # tijdelijke waarde -> oorspronkelijke tekst
    if soepel:
        per_naam = {}
        for m in VARIABELE.finditer(tekst):
            naam, rest = m.group(1), m.group(2)
            if naam == "APPDATA":
                continue
            if rest.startswith(("-", ":-", "+", ":+")):   # met standaardwaarde: Docker Compose vult die zelf in
                per_naam.setdefault(naam, None)
                continue
            if per_naam.get(naam) is None or "?" in rest:
                per_naam[naam] = m.group(0)
        for naam, origineel in per_naam.items():
            if origineel:
                waarde = "/setos-var-%s-x" % naam   # een pad: zo is het ook als map geldig
                omgeving[naam] = waarde
                terugzet[waarde] = origineel
    tmp = tempfile.mkdtemp(prefix="setos-")
    try:
        p = os.path.join(tmp, "docker-compose.proef.yml")
        schrijf(p, tekst)
        r = subprocess.run(compose() + ["-p", PROEFNAAM, "-f", p, "config", "--format", "json"], cwd=tmp, capture_output=True, text=True,
                           timeout=60, env=omgeving)
        if r.returncode:
            raise Fout(compose_fout(r))
        try:
            cfg = json.loads(r.stdout)
        except ValueError:
            raise Fout("Het compose-bestand kon niet worden gelezen")
        if terugzet:
            volgorde = sorted(terugzet, key=len, reverse=True)
            def terug(x):
                if isinstance(x, str):
                    for k in volgorde:
                        x = x.replace(k, terugzet[k])
                    return x
                if isinstance(x, list):
                    return [terug(i) for i in x]
                if isinstance(x, dict):
                    return {terug(k): terug(v) for k, v in x.items()}
                return x
            cfg = terug(cfg)
        return cfg
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

def poort_bezet(poort, proto):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM if proto == "udp" else socket.SOCK_STREAM)
    try:
        s.bind(("0.0.0.0", poort))
        return False
    except OSError:
        return True
    finally:
        s.close()

def valideer_compose(d):
    """Controle voor het installeren: de syntax (Docker Compose), poorten en mappen. Fouten blokkeren, waarschuwingen niet."""
    fouten, waarsch = [], []
    naam = str(d.get("naam", ""))
    if d.get("nieuw") is True and APP_NAAM.fullmatch(naam) and os.path.exists(os.path.join(APPS_MAP, naam)):
        fouten.append("Er is al een app met die naam")
    try:
        cfg = lees_compose(str(d.get("compose", "")))
    except Fout as f:
        return {"fouten": fouten + [str(f)], "waarschuwingen": waarsch}
    diensten = cfg.get("services") or {}
    if not diensten:
        fouten.append("Er staat geen service in het bestand")
    eigen = set()
    if APP_NAAM.fullmatch(naam) and d.get("nieuw") is not True:
        try:
            eigen = {(p["PublishedPort"], p.get("Protocol", "tcp")) for c in app_containers(naam) for p in (c.get("Publishers") or []) if p.get("PublishedPort")}
        except (Fout, OSError, subprocess.SubprocessError, ValueError):
            eigen = set()
    gezien = set()
    for dienst, s in diensten.items():
        for p in s.get("ports") or []:
            try:
                poort = int(p.get("published") or 0)
            except (TypeError, ValueError):
                continue   # een bereik, dat slaan we over
            proto = p.get("protocol", "tcp")
            if not poort:
                continue
            if (poort, proto) in gezien:
                fouten.append(f"Poort {poort} staat twee keer in het bestand")
                continue
            gezien.add((poort, proto))
            if (poort, proto) not in eigen and poort_bezet(poort, proto):
                fouten.append(f"Poort {poort} is al in gebruik op deze server")
        for v in s.get("volumes") or []:
            bron = str(v.get("source", ""))
            if v.get("type") == "bind" and bron and not bron.startswith(SENTINEL) and not os.path.exists(bron):
                waarsch.append(f"De map {bron} bestaat niet. Docker maakt hem dan zelf aan, als root.")
    return {"fouten": fouten, "waarschuwingen": waarsch}

def compose_naar_formulier(d):
    """Vertaalt een compose-bestand naar de velden van het formulier (per service).
    Wat het formulier niet kent (andere volumes, poortbereiken, netwerken, healthcheck, enzovoort) blijft ongemoeid bewaard."""
    cfg = lees_compose(str(d.get("compose", "")), soepel=True)
    diensten = cfg.get("services") or {}
    if not diensten:
        return {"kan": False, "reden": "Er staat geen service in het bestand."}
    lijst = []
    for dienst, s in diensten.items():
        poorten, poorten_extra, mappen, mappen_extra = [], [], [], []
        for p in s.get("ports") or []:
            if p.get("host_ip") or not str(p.get("published", "")).isdigit() or not p.get("target") or set(p) - {"mode", "target", "published", "protocol"}:
                poorten_extra.append(p)
            else:
                poorten.append([str(p["published"]), str(p["target"]), p.get("protocol", "tcp")])
        for v in s.get("volumes") or []:
            if v.get("type") == "volume" and v.get("source") and not set(v) - {"type", "source", "target", "read_only", "volume"} and not v.get("volume"):
                mappen.append([v["source"], v["target"], bool(v.get("read_only")), None])   # een volume met alleen een naam
            elif v.get("type") != "bind" or not v.get("source") or set(v) - {"type", "source", "target", "read_only", "bind"}:
                mappen_extra.append(v)
            else:
                opties = v.get("bind") or None
                if opties == {"create_host_path": True}:   # dat zet Docker Compose zelf overal bij: geen eigen optie
                    opties = None
                mappen.append([v["source"], v["target"], bool(v.get("read_only")), opties])
        env = [[k, "" if w is None else str(w)] for k, w in (s.get("environment") or {}).items()]
        restart = s.get("restart") or "no"
        extra = {}
        for k, w in s.items():
            if k in ("image", "ports", "volumes", "environment") or w is None:
                continue
            if k == "restart" and restart in ("no", "always", "unless-stopped", "on-failure"):
                continue
            if k == "networks" and set(w) <= {"default"}:
                continue
            extra[k] = w
        lijst.append({"dienst": dienst, "image": s.get("image", ""), "restart": restart if "restart" not in extra else "no",
                      "poorten": poorten, "poortenExtra": poorten_extra, "volumes": mappen, "volumesExtra": mappen_extra,
                      "env": env, "extra": extra})
    boven = {k: w for k, w in cfg.items() if k not in ("name", "services", "networks") and not k.startswith("x-") and w}
    nw = {k: w for k, w in (cfg.get("networks") or {}).items() if k != "default"}
    if nw:
        boven["networks"] = nw
    for soort in ("volumes", "networks"):   # namen en lege velden die Docker Compose zelf toevoegt weer weghalen
        for k, w in (boven.get(soort) or {}).items():
            if isinstance(w, dict):
                if w.get("name") == f"{PROEFNAAM}_{k}":
                    w.pop("name")
                for leeg in [x for x, y in w.items() if y in ({}, None)]:
                    w.pop(leeg)
    uit = json.loads(json.dumps({"diensten": lijst, "boven": boven}).replace(SENTINEL, "${APPDATA}"))
    return {"kan": True, "formulier": uit, "weggelaten": sorted(k for k in cfg if k.startswith("x-"))}

def beheer_apps(actie, d, zelf):
    if actie == "appdata":
        return zet_appdata(d)
    if actie == "valideer":
        return valideer_compose(d)
    if actie == "lees":
        return compose_naar_formulier(d)
    if actie == "meta":
        return app_meta_opslaan(d)
    if actie == "controleer":
        appupdates.op_achtergrond()
        return {}
    naam = str(d.get("naam", ""))
    m = app_map(naam)
    if actie == "installeer":
        basis = appdata()
        if not appdata_ok(basis):
            raise Fout("Kies eerst een schijf voor de appdata")
        if os.path.exists(m):
            raise Fout("Er is al een app met die naam")
        os.makedirs(m)
        try:
            data = os.path.join(basis, naam)
            os.makedirs(data, exist_ok=True)
            schrijf(os.path.join(m, ".env"), f"APPDATA={data}\n")
            controleer_compose(m, str(d.get("compose", "")))
            werk_docker_wacht()
        except Exception:
            shutil.rmtree(m, ignore_errors=True)
            raise
        return app_taak(naam, [["up", "-d"]], zelf)
    if not os.path.isfile(os.path.join(m, "docker-compose.yml")):
        raise Fout("Deze app bestaat niet (meer)")
    if actie == "wijzig":
        controleer_compose(m, str(d.get("compose", "")))
        return app_taak(naam, [["up", "-d", "--remove-orphans"]], zelf)
    if actie == "bijwerken":
        return {"taak": appupdates.bijwerken(naam, zelf)}
    if actie == "auto":
        appupdates.zet_auto(naam, bool(d.get("aan")))
        return {}
    if actie in ("start", "stop", "herstart"):
        return app_taak(naam, [{"start": ["start"], "stop": ["stop"], "herstart": ["restart"]}[actie]], zelf)
    raise Fout("Onbekende actie")

def appnamen():
    try:
        return {n for n in os.listdir(APPS_MAP) if APP_NAAM.fullmatch(n) and os.path.isfile(os.path.join(APPS_MAP, n, "docker-compose.yml"))}
    except OSError:
        return set()

def app_info(naam):
    m = app_map(naam)
    uit = []
    for c in app_containers(naam):
        poorten = sorted({f"{p['PublishedPort']}→{p['TargetPort']}" for p in (c.get("Publishers") or []) if p.get("PublishedPort")})
        uit.append({"id": str(c.get("ID", ""))[:12], "naam": c.get("Name", ""), "dienst": c.get("Service", ""), "image": c.get("Image", ""),
                    "staat": c.get("State", ""), "status": c.get("Status", ""), "gezond": c.get("Health", ""), "poorten": poorten})
    return {"containers": uit, "map": m, "data": os.path.join(appdata() or "", naam)}

def app_logs(naam, tail):
    r = dc(naam, "logs", "--no-color", "--timestamps", "--tail", str(max(10, min(int(tail), 2000))), tijd=30)
    return (r.stdout + r.stderr)[-200000:]

def app_terminal(h, naam, dienst, kolommen, rijen):
    cs = [c for c in app_containers(naam) if not dienst or c.get("Service") == dienst]
    if not cs:
        raise Fout("Deze app heeft geen container")
    c = cs[0]
    melding = None if c.get("State") == "running" else "De container draait niet."
    argv = ["docker", "exec", "-it", "-e", "TERM=xterm-256color", str(c.get("ID", "")), "sh", "-c", "command -v bash >/dev/null 2>&1 && exec bash || exec sh"]
    if not re.fullmatch(r"[0-9a-f]{12,64}", str(c.get("ID", ""))):
        raise Fout("Onbekende container")
    print(f"Apps: terminal geopend in {naam}/{c.get('Service', '')}", flush=True)
    return wsterminal.sessie(h, argv, kolommen, rijen, Fout, melding)

def beheer_bestanden(actie, d, zelf):
    try:
        if actie == "nieuwemap":
            naam = str(d.get("naam", "")).strip()
            if ongeldige_naam(naam) or naam == PRULLENBAK:
                raise Fout("Die naam kan niet")
            _, _, map_ = los_op(d.get("pad"))
            nieuw = os.path.join(map_, naam)
            os.mkdir(nieuw)
            zelfde_eigenaar(nieuw)
        elif actie == "hernoem":
            naam = str(d.get("naam", "")).strip()
            if ongeldige_naam(naam) or naam == PRULLENBAK:
                raise Fout("Die naam kan niet")
            _, basis, oud = los_op(d.get("pad"))
            if oud == basis:
                raise Fout("Een schijf kun je hier niet hernoemen")
            nieuw = os.path.join(os.path.dirname(oud), naam)
            if os.path.lexists(nieuw):
                raise Fout("Er bestaat al iets met die naam")
            os.rename(oud, nieuw)
        elif actie == "verwijder":
            paden = d.get("paden")
            if not isinstance(paden, list) or not paden:
                raise Fout("Niets gekozen")
            for rel in paden:
                _, basis, pad = los_op(rel)
                if pad == basis:
                    raise Fout("Een hele schijf kun je hier niet verwijderen")
                naar_bak(pad, basis, str(rel))
                print(f"Bestanden: {zelf} verplaatste {pad} naar de prullenbak", flush=True)
        elif actie == "terugzetten":
            sleutel, bak, nr, info = bakitem(d.get("id"))
            _, basis, doel = los_op(info["pad"])
            if os.path.lexists(doel):
                raise Fout(f"Op de oude plek staat al iets met de naam {info['naam']}")
            if not os.path.isdir(os.path.dirname(doel)):
                raise Fout("De map waar dit stond bestaat niet meer")
            if not doel.startswith(basis + os.sep):
                raise Fout("Ongeldig pad")
            os.rename(os.path.join(bak, nr, info["naam"]), doel)
            os.rmdir(os.path.join(bak, nr))
            os.remove(os.path.join(bak, nr + ".json"))
        elif actie == "definitief":
            # gegevens echt weg: wachtwoord als extra controle
            if not controleer(zelf, str(d.get("wachtwoord", ""))):
                time.sleep(2)
                raise Fout("Het wachtwoord klopt niet")
            ids = [i["id"] for i in baklijst()] if d.get("alles") is True else d.get("ids")
            if not isinstance(ids, list) or not ids:
                raise Fout("Niets gekozen")
            for bid in ids:
                sleutel, bak, nr, info = bakitem(bid)
                weg = os.path.join(bak, nr)
                if os.path.islink(weg) or not os.path.realpath(weg).startswith(os.path.realpath(bak) + os.sep):
                    raise Fout("Ongeldig item")
                shutil.rmtree(weg)
                os.remove(weg + ".json")
                print(f"Bestanden: {zelf} verwijderde {info['naam']} definitief", flush=True)
        else:
            raise Fout("Onbekende actie")
    except FileExistsError:
        raise Fout("Er bestaat al iets met die naam")
    except FileNotFoundError:
        raise Fout("Dit bestaat niet (meer). Vernieuw de map.")
    except PermissionError:
        raise Fout("Hier mag niet worden geschreven")
    except OSError as e:
        raise Fout("De schijf is vol" if e.errno == 28 else "Dat is niet gelukt")

BESTANDEN = {"/": ("index.html", "text/html"), "/login": ("login.html", "text/html"),
             "/stijl.css": ("stijl.css", "text/css"), "/app.js": ("app.js", "text/javascript"),
             "/thema.js": ("thema.js", "text/javascript"), "/login.js": ("login.js", "text/javascript"),
             "/icon.svg": ("icon.svg", "image/svg+xml"), "/bestanden.js": ("bestanden.js", "text/javascript"), "/apps.js": ("apps.js", "text/javascript"), "/compose.js": ("compose.js", "text/javascript"),
             "/xterm.js": ("xterm.js", "text/javascript"), "/xterm.css": ("xterm.css", "text/css"), "/updates.js": ("updates.js", "text/javascript"),
             "/terminal.js": ("terminal.js", "text/javascript"), "/taakbeheer.js": ("taakbeheer.js", "text/javascript"), "/instellingen.js": ("instellingen.js", "text/javascript")}

# SetOS zelf bijwerken (of terugzetten naar de vorige versie): releases op GitHub (een .deb met controlesom)
UPDATE_BRON = os.environ.get("SETOS_UPDATE_BRON", "https://api.github.com/repos/jobberns82/setos")
UPDATE_DOWNLOAD = "https://github.com/jobberns82/setos/releases/download/"
UPDATE_MAP = "/var/lib/setos/update"
upd = {"om": 0, "info": None}

def versie_getal(v):
    return tuple(int(x) for x in re.findall(r"\d+", v)[:3])

def update_haal_json(pad):
    aanvraag = urllib.request.Request(UPDATE_BRON + pad, headers={"Accept": "application/vnd.github+json", "User-Agent": "setos"})
    try:
        with urllib.request.urlopen(aanvraag, timeout=15) as r:
            return json.load(r)
    except (OSError, ValueError):
        raise Fout("GitHub is niet bereikbaar")

def update_info(d):
    nieuw = str(d.get("tag_name", "")).lstrip("v")
    if not re.fullmatch(r"\d+\.\d+\.\d+", nieuw):
        raise Fout("Die release heeft geen geldig versienummer")
    naam = f"setos_{nieuw}_all.deb"
    bestanden = {a.get("name"): a.get("browser_download_url") for a in d.get("assets", []) if isinstance(a, dict)}
    return {"nieuwste": nieuw, "notities": str(d.get("body") or "")[:4000], "deb": bestanden.get(naam), "som": bestanden.get(naam + ".sha256")}

def update_zoek(vers=False):
    if not vers and upd["info"] and time.time() - upd["om"] < 600:
        return upd["info"]
    upd.update(om=time.time(), info=update_info(update_haal_json("/releases/latest")))
    return upd["info"]

def update_vorige(huidig):
    """De nieuwste release die ouder is dan de geïnstalleerde versie (voor terugzetten); None als die er niet is."""
    if time.time() - upd.get("lijst_om", 0) > 600:
        try:
            lijst = update_haal_json("/releases?per_page=30")
            upd.update(lijst_om=time.time(), lijst=[str(r.get("tag_name", "")).lstrip("v") for r in lijst
                                                    if isinstance(r, dict) and not r.get("draft") and not r.get("prerelease")])
        except Fout:
            return None
    ouder = [v for v in upd.get("lijst", []) if re.fullmatch(r"\d+\.\d+\.\d+", v) and versie_getal(v) < versie_getal(huidig)]
    return max(ouder, key=versie_getal) if ouder else None

def update_status(vers=False):
    huidig = versie()
    try:
        i = update_zoek(vers)
    except Fout as f:
        return {"huidig": huidig, "fout": str(f)}
    return {"huidig": huidig, "nieuwste": i["nieuwste"], "beschikbaar": versie_getal(i["nieuwste"]) > versie_getal(huidig), "notities": i["notities"],
            "vorige": update_vorige(huidig)}

def update_haal(url, doel, maximum):
    aanvraag = urllib.request.Request(url, headers={"User-Agent": "setos"})
    totaal = 0
    with urllib.request.urlopen(aanvraag, timeout=60) as r, open(doel, "wb") as f:
        while True:
            stuk = r.read(65536)
            if not stuk:
                return
            totaal += len(stuk)
            if totaal > maximum:
                raise Fout("Het bestand is te groot")
            f.write(stuk)

def update_installeer(zelf, d):
    # Zonder wachtwoord: je bent ingelogd en de aanvraag komt van deze pagina; het pakket komt van de officiële plek en de controlesom wordt gecontroleerd.
    # "versie" in de aanvraag = terugzetten naar die oudere release; anders de nieuwste.
    huidig = versie()
    terug = str(d.get("versie", ""))
    if terug:
        if not re.fullmatch(r"\d+\.\d+\.\d+", terug):
            raise Fout("Ongeldige versie")
        i = update_info(update_haal_json(f"/releases/tags/v{terug}"))
        nieuw = i["nieuwste"]
        if nieuw != terug or versie_getal(nieuw) >= versie_getal(huidig):
            raise Fout("Terugzetten kan alleen naar een oudere versie")
    else:
        i = update_zoek(True)
        nieuw = i["nieuwste"]
        if versie_getal(nieuw) <= versie_getal(huidig):
            raise Fout("SetOS is al bijgewerkt")
    if not i["deb"] or not i["som"]:
        raise Fout("Die release heeft geen pakket of controlesom")
    if UPDATE_BRON.startswith("https://api.github.com/") and not (i["deb"].startswith(UPDATE_DOWNLOAD) and i["som"].startswith(UPDATE_DOWNLOAD)):
        raise Fout("Het pakket komt niet van de officiële plek")
    os.makedirs(UPDATE_MAP, mode=0o700, exist_ok=True)
    deb = os.path.join(UPDATE_MAP, f"setos_{nieuw}_all.deb")
    som = deb + ".sha256"
    try:
        update_haal(i["deb"], deb, 60 * 1024 * 1024)
        update_haal(i["som"], som, 1024)
    except OSError:
        raise Fout("Downloaden is niet gelukt")
    verwacht = (open(som).read().split() or [""])[0].lower()
    with open(deb, "rb") as f:
        echt = hashlib.sha256(f.read()).hexdigest()
    if verwacht != echt:
        os.remove(deb)
        raise Fout("De controlesom klopt niet, er is niets geïnstalleerd")
    veld = subprocess.run(["dpkg-deb", "--field", deb, "Package", "Version"], capture_output=True, text=True, timeout=30)
    if veld.returncode or veld.stdout.split() != ["Package:", "setos", "Version:", nieuw]:
        raise Fout("Het pakket is niet wat verwacht werd")
    if not shutil.which("systemd-run"):
        raise Fout("systemd-run ontbreekt")
    # los van deze dienst, want dpkg herstart SetOS
    subprocess.run(["systemd-run", "--unit", "setos-update", "--collect", "--no-block", "dpkg", "-i", deb], check=True, capture_output=True, timeout=30)
    print("SetOS", "terugzetten" if terug else "bijwerken", "naar", nieuw, "door", zelf, flush=True)
    return {"nieuw": nieuw}


# ---- Schijfgezondheid (SMART) via smartctl (pakket smartmontools) ----
SMART_EENHEID = "setos-smart"
ATA_ATTR = {5: "Verplaatste sectoren", 197: "Sectoren in afwachting", 198: "Onherstelbare sectoren", 199: "Communicatiefouten (CRC)"}

def smart_installeert():
    r = subprocess.run(["systemctl", "is-active", SMART_EENHEID], capture_output=True, text=True, timeout=10)
    return r.stdout.strip() in ("active", "activating")

def smart_installeer(zelf):
    if shutil.which("smartctl"):
        return
    if not shutil.which("systemd-run") or not shutil.which("apt-get"):
        raise Fout("Dit systeem gebruikt geen apt")
    if smart_installeert() or apt_bezig():
        raise Fout("Er is al een installatie of update bezig")
    subprocess.run(["systemd-run", "--unit", SMART_EENHEID, "--collect", "-E", "LANG=C", "-E", "DEBIAN_FRONTEND=noninteractive",
                    "apt-get", "install", "-y", "smartmontools"], check=True, capture_output=True, timeout=30)
    print("Schijven:", zelf, "installeert smartmontools", flush=True)

def smart_lees(pad, extra=()):
    r = subprocess.run(["smartctl", "-a", "-j", *extra, pad], capture_output=True, text=True, timeout=40)
    try:
        return json.loads(r.stdout)   # de afsluitcode is een bitmasker en zegt ook iets bij een gezonde schijf: alleen de JSON telt
    except ValueError:
        return None

def smart_info(naam):
    b = next((x for x in blokken() if x["name"] == naam), None)
    if not b:
        raise Fout("Deze schijf bestaat niet")
    if not shutil.which("smartctl"):
        return {"stand": "installeert" if smart_installeert() else "ontbreekt"}
    d = smart_lees(b["path"])
    if d and not (d.get("smart_support") or {}).get("available") and (b.get("tran") or "") == "usb":
        d = smart_lees(b["path"], ("-d", "sat")) or d   # veel USB-behuizingen praten SAT
    if not d or not (d.get("smart_support") or {}).get("available"):
        return {"stand": "geen"}   # virtuele schijf, SD-kaart of een behuizing die SMART niet doorgeeft
    uit = {"stand": "ok", "geslaagd": (d.get("smart_status") or {}).get("passed"),
           "temp": (d.get("temperature") or {}).get("current"), "uren": (d.get("power_on_time") or {}).get("hours"),
           "starts": d.get("power_cycle_count"), "waarden": []}
    nv = d.get("nvme_smart_health_information_log")
    if nv:
        uit["waarden"] = [{"naam": n, "waarde": nv[k], "eenheid": e} for k, n, e in (
            ("percentage_used", "Slijtage", "%"), ("available_spare", "Reserve beschikbaar", "%"), ("media_errors", "Mediafouten", ""),
            ("unsafe_shutdowns", "Onveilige uitschakelingen", ""), ("critical_warning", "Kritieke waarschuwing", "")) if k in nv]
        if nv.get("data_units_written") is not None:
            uit["geschreven"] = nv["data_units_written"] * 512000
        uit["slecht"] = bool(nv.get("critical_warning")) or nv.get("media_errors", 0) > 0 or nv.get("percentage_used", 0) >= 90
    else:
        tabel = {a["id"]: a for a in (d.get("ata_smart_attributes") or {}).get("table", [])}
        for i, n in ATA_ATTR.items():
            if i in tabel:
                uit["waarden"].append({"naam": n, "waarde": tabel[i]["raw"]["value"], "eenheid": ""})
        uit["slecht"] = any(w["waarde"] > 0 for w in uit["waarden"] if w["naam"] != "Communicatiefouten (CRC)")
    return uit

# Systeemupdates (apt): alleen op jouw verzoek. Het werk draait los van deze dienst (systemd-run), zodat het niet stopt als SetOS herstart.
APT_LOG, APT_EENHEID = "/run/setos-apt.log", "setos-apt"
APT_OPTIES = ["-y", "-o", "Dpkg::Options::=--force-confdef", "-o", "Dpkg::Options::=--force-confold"]

def apt_lijst():
    r = subprocess.run(["apt", "list", "--upgradable"], capture_output=True, text=True, timeout=120, env={**os.environ, "LANG": "C"})
    if r.returncode:
        raise Fout("De lijst met updates kon niet worden gelezen")
    uit = []
    for x in r.stdout.splitlines():
        m = re.match(r"^([^/\s]+)/(\S+) (\S+) \S+ \[upgradable from: (\S+)\]", x)
        if m:
            uit.append({"naam": m[1], "nieuw": m[3], "oud": m[4], "beveiliging": "security" in m[2]})
    updates["aantal"] = len(uit)
    return sorted(uit, key=lambda u: (not u["beveiliging"], u["naam"]))

def apt_bezig():
    r = subprocess.run(["systemctl", "is-active", APT_EENHEID], capture_output=True, text=True, timeout=10)
    return r.stdout.strip() in ("active", "activating")

def apt_taak():
    regels = lees(APT_LOG).splitlines()
    if not regels:
        return {"stand": "geen"}
    soort = next((r.split(":", 1)[1] for r in regels if r.startswith("SETOS-TAAK:")), "")
    klaar = next((r for r in reversed(regels) if r.startswith("SETOS-KLAAR:")), "")
    bezig = apt_bezig() and not klaar
    stand = "bezig" if bezig else "klaar" if klaar == "SETOS-KLAAR:0" else "fout"
    return {"stand": stand, "soort": soort, "log": [r for r in regels if not r.startswith("SETOS-")][-60:]}

def apt_status():
    taak = apt_taak()
    lijst = None   # tijdens een update niet opnieuw lezen: de lijst verandert dan toch nog
    if taak["stand"] != "bezig":
        try:
            lijst = apt_lijst()
        except (Fout, OSError, subprocess.SubprocessError):
            lijst = None
    return {"lijst": lijst, "taak": taak, "herstart": os.path.exists("/var/run/reboot-required")}

def apt_start(actie, zelf):
    if actie not in ("zoek", "bijwerk"):
        raise Fout("Onbekende actie")
    if not shutil.which("systemd-run") or not shutil.which("apt-get"):
        raise Fout("Dit systeem gebruikt geen apt")
    if apt_bezig():
        raise Fout("Er is al een update bezig")
    opdracht = ("apt-get update" if actie == "zoek" else "apt-get " + " ".join(APT_OPTIES) + " full-upgrade")
    subprocess.run(["systemd-run", "--unit", APT_EENHEID, "--collect", "-p", f"StandardOutput=truncate:{APT_LOG}", "-p", "StandardError=inherit",
                    "-E", "LANG=C", "-E", "DEBIAN_FRONTEND=noninteractive", "/bin/sh", "-c",
                    f"echo SETOS-TAAK:{actie}; {opdracht}; echo SETOS-KLAAR:$?"], check=True, capture_output=True, timeout=30)
    print("Systeemupdates:", zelf, "start", actie, flush=True)
    return {}


# ---- Instellingen: servernaam, tijdzone en je eigen wachtwoord ----
HOST = re.compile(r"[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?")

def tijdzones():
    r = subprocess.run(["timedatectl", "list-timezones"], capture_output=True, text=True, timeout=20)
    return r.stdout.split() if r.returncode == 0 else []

def tijdzone_nu():
    r = subprocess.run(["timedatectl", "show", "-p", "Timezone", "--value"], capture_output=True, text=True, timeout=20)
    return r.stdout.strip() if r.returncode == 0 else ""

def instellingen_lezen():
    return {"servernaam": socket.gethostname(), "tijdzone": tijdzone_nu(), "tijdzones": tijdzones()}

def beheer_instellingen(actie, d, zelf):
    if actie == "servernaam":
        nieuw = str(d.get("servernaam", "")).strip().lower()
        if not HOST.fullmatch(nieuw):
            raise Fout("Gebruik kleine letters, cijfers en - (maximaal 63 tekens), niet beginnen of eindigen met -")
        oud = socket.gethostname()
        voer("hostnamectl", "set-hostname", nieuw)
        try:   # Debian en Ubuntu zetten de eigen naam op de regel 127.0.1.1 in /etc/hosts; zonder dit klaagt sudo dat de naam niet bestaat
            regels = lees("/etc/hosts").splitlines()
            uit, gezet = [], False
            for r in regels:
                w = r.split("#", 1)[0].split()
                if w and w[0] == "127.0.1.1":
                    namen = [nieuw if x == oud else x for x in w[1:]]
                    if nieuw not in namen:
                        namen.insert(0, nieuw)
                    r, gezet = "127.0.1.1\t" + " ".join(namen), True
                uit.append(r)
            if not gezet:
                uit.append(f"127.0.1.1\t{nieuw}")
            if uit != regels:
                schrijf("/etc/hosts", "\n".join(uit) + "\n")
        except OSError:
            pass
        print("Servernaam", oud, "->", nieuw, "door", zelf, flush=True)
        return
    if actie == "tijdzone":
        zone = str(d.get("tijdzone", ""))
        if zone not in tijdzones():
            raise Fout("Onbekende tijdzone")
        voer("timedatectl", "set-timezone", zone)
        print("Tijdzone", zone, "door", zelf, flush=True)
        return
    if actie == "wachtwoord":
        huidig, nieuw = str(d.get("huidig", "")), str(d.get("nieuw", ""))
        if not controleer(zelf, huidig):
            raise Fout("Je huidige wachtwoord klopt niet")
        zet_wachtwoord(zelf, nieuw)
        print("Wachtwoord gewijzigd door", zelf, flush=True)
        return
    raise Fout("Onbekende actie")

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
                     ("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'"),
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

    def download(self, rel):
        _, _, pad = los_op(rel)
        if not os.path.isfile(pad):
            raise Fout("Dit is geen bestand")
        naam = os.path.basename(pad)
        with open(pad, "rb") as f:
            grootte = os.fstat(f.fileno()).st_size
            self.send_response(200)
            for k, v in [("Content-Type", "application/octet-stream"), ("Content-Length", str(grootte)), ("Cache-Control", "no-store"),
                         ("X-Content-Type-Options", "nosniff"),
                         ("Content-Disposition", "attachment; filename*=UTF-8''" + urllib.parse.quote(naam, safe=""))]:
                self.send_header(k, v)
            self.end_headers()
            try:
                shutil.copyfileobj(f, self.wfile, 1024 * 1024)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def do_PUT(self):
        if not self.lokaal():
            return self.antwoord(403, {"fout": "Alleen vanaf het thuisnetwerk"})
        herkomst = self.headers.get("Origin")
        if herkomst and herkomst.split("://", 1)[-1] != self.headers.get("Host"):
            return self.antwoord(403, {"fout": "Verkeerde herkomst"})
        zelf = self.gebruiker()
        if not zelf:
            return self.antwoord(401, {"fout": "Niet ingelogd"})
        if urllib.parse.urlsplit(self.path).path != "/api/upload":
            return self.antwoord(404, {"fout": "Niet gevonden"})
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        naam, deel = q.get("naam", [""])[0], None
        try:
            lengte = int(self.headers.get("Content-Length", "-1"))
            if lengte < 0:
                raise Fout("Ongeldige aanvraag")
            if ongeldige_naam(naam) or naam == PRULLENBAK:
                raise Fout(f"De naam {naam} kan niet")
            _, _, map_ = los_op(q.get("pad", [""])[0])
            doel = os.path.join(map_, naam)
            if os.path.lexists(doel):
                raise Fout(f"{naam} bestaat hier al")
            deel = os.path.join(map_, f".{naam[:200]}.{secrets.token_hex(3)}{DEEL}")
            with open(deel, "xb") as f:
                over = lengte
                while over:
                    stuk = self.rfile.read(min(over, 1024 * 1024))
                    if not stuk:
                        raise Fout("De upload is afgebroken")
                    f.write(stuk)
                    over -= len(stuk)
            if os.path.lexists(doel):
                raise Fout(f"{naam} bestaat hier al")
            os.rename(deel, doel)
            deel = None
            zelfde_eigenaar(doel)
            return self.antwoord(200, {})
        except Fout as f:
            self.close_connection = True
            return self.antwoord(400, {"fout": str(f)})
        except OSError as e:
            self.close_connection = True
            return self.antwoord(400, {"fout": "De schijf is vol" if e.errno == 28 else "Hier mag niet worden geschreven" if e.errno == 13 else "Uploaden is niet gelukt"})
        finally:
            if deel:
                try:
                    os.remove(deel)
                except OSError:
                    pass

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
        if pad in ("/api/taakbeheer", "/api/taakbeheer/geschiedenis", "/api/taakbeheer/containers"):
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            try:
                if pad.endswith("geschiedenis"):
                    return self.antwoord(200, metrics.verloop())
                if pad.endswith("containers"):
                    return self.antwoord(200, metrics.containers())
                return self.antwoord(200, {**metrics.overzicht(), "processen": metrics.processen()})
            except (OSError, subprocess.SubprocessError):
                return self.antwoord(500, {"fout": "De metingen konden niet worden gelezen"})
        if pad == "/api/instellingen":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            try:
                return self.antwoord(200, instellingen_lezen())
            except (OSError, subprocess.SubprocessError):
                return self.antwoord(500, {"fout": "De instellingen konden niet worden gelezen"})
        if pad == "/api/terminal":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            herkomst = self.headers.get("Origin")
            if not herkomst or herkomst.split("://", 1)[-1] != self.headers.get("Host"):
                return self.antwoord(403, {"fout": "Verkeerde herkomst"})
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:   # een gewone inlogprompt: eerst de gebruiker, dan het wachtwoord (PAM), dan zijn eigen shell
                print("Terminal geopend door", self.gebruiker(), flush=True)
                return wsterminal.sessie(self, ["login"], int(q.get("c", ["80"])[0]), int(q.get("r", ["24"])[0]), Fout,
                                         env={"TERM": "xterm-256color", "LANG": "C.UTF-8", "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"})
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            except ValueError:
                return self.antwoord(400, {"fout": "Ongeldige aanvraag"})
        if pad == "/api/updates/systeem":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            return self.antwoord(200, apt_status())
        if pad == "/api/updates/setos":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            return self.antwoord(200, update_status())
        if pad == "/api/gebruikers":
            naam = self.gebruiker()
            if not naam:
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            return self.antwoord(200, {"gebruikers": gebruikerslijst(), "zelf": naam})
        if pad == "/api/schijven/smart":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            try:
                naam = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("naam", [""])[0]
                return self.antwoord(200, smart_info(naam))
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            except (OSError, subprocess.SubprocessError):
                return self.antwoord(500, {"fout": "De gezondheid kon niet worden gelezen"})
        if pad == "/api/schijven":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            try:
                return self.antwoord(200, {"schijven": schijvenoverzicht()})
            except Fout as f:
                return self.antwoord(500, {"fout": str(f)})
        if pad == "/api/apps/logo":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            try:
                lp = app_logo_pad(urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("naam", [""])[0])
                with open(lp, "rb") as f:
                    inhoud = f.read()
            except (Fout, OSError):
                return self.antwoord(404, {"fout": "Geen logo"})
            soort = {"png": "image/png", "jpg": "image/jpeg", "gif": "image/gif", "webp": "image/webp", "svg": "image/svg+xml"}[lp.rsplit(".", 1)[1]]
            return self.antwoord(200, inhoud, soort, extra=[("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'")])
        if pad in ("/api/apps", "/api/apps/compose", "/api/apps/info", "/api/apps/logs", "/api/apps/terminal", "/api/apps/updates"):
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            naam = q.get("naam", [""])[0]
            try:
                if pad == "/api/apps":
                    basis = appdata()
                    ok = appdata_ok(basis)
                    ruimte = shutil.disk_usage(basis) if ok else None
                    return self.antwoord(200, {"apps": appslijst(), "appdata": basis, "appdata_ok": ok, "systeem": APPDATA_SYSTEEM,
                                               "vrij": ruimte.free if ruimte else None, "totaal": ruimte.total if ruimte else None,
                                               "docker": bool(shutil.which("docker")),
                                               "schijven": [{"pad": w["abs"], "naam": w["naam"], "vrij": shutil.disk_usage(w["abs"]).free}
                                                            for w in wortels().values() if w["soort"] == "schijf"]
                                                           + [{"pad": "systeem", "naam": "Systeemschijf", "vrij": shutil.disk_usage("/").free}]})
                if pad == "/api/apps/compose":
                    return self.antwoord(200, {"compose": lees(os.path.join(app_map(naam), "docker-compose.yml"))})
                if pad == "/api/apps/updates":
                    o = appupdates.overzicht()
                    for n, r in o["apps"].items():
                        r["titel"] = app_meta(n).get("titel", "")
                    return self.antwoord(200, o)
                if pad == "/api/apps/info":
                    return self.antwoord(200, app_info(naam))
                if pad == "/api/apps/logs":
                    app_map(naam)
                    return self.antwoord(200, {"logboek": app_logs(naam, q.get("tail", ["300"])[0])})
                if pad == "/api/apps/terminal":
                    herkomst = self.headers.get("Origin")
                    if not herkomst or herkomst.split("://", 1)[-1] != self.headers.get("Host"):
                        return self.antwoord(403, {"fout": "Verkeerde herkomst"})
                    app_map(naam)
                    return app_terminal(self, naam, q.get("dienst", [""])[0], int(q.get("c", ["80"])[0]), int(q.get("r", ["24"])[0]))
                return self.antwoord(404, {"fout": "Niet gevonden"})
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            except (OSError, subprocess.SubprocessError, ValueError):
                return self.antwoord(400, {"fout": "Dat kon niet worden gelezen"})
        if pad == "/api/taak":
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            t = taken.get(urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("id", [""])[0])
            return self.antwoord(200, {k: t[k] for k in ("klaar", "fout", "gedaan", "totaal", "huidig", "aantal", "log") if k in t}) if t else self.antwoord(404, {"fout": "Onbekende taak"})
        if pad in ("/api/bestanden", "/api/prullenbak", "/api/download"):
            if not self.gebruiker():
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                if pad == "/api/bestanden":
                    return self.antwoord(200, maplijst(q.get("pad", [""])[0]))
                if pad == "/api/prullenbak":
                    return self.antwoord(200, {"items": baklijst()})
                return self.download(q.get("pad", [""])[0])
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            except PermissionError:
                return self.antwoord(400, {"fout": "Deze map mag niet worden gelezen"})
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
        if self.path.startswith("/api/apps/"):
            zelf = self.gebruiker()
            if not zelf:
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            try:
                lengte = int(self.headers.get("Content-Length", 0))
                if not 0 < lengte <= (4500000 if self.path == "/api/apps/meta" else 65536) or "application/json" not in self.headers.get("Content-Type", ""):
                    raise ValueError
                d = json.loads(self.rfile.read(lengte))
                if not isinstance(d, dict):
                    raise ValueError
                actie = self.path.rsplit("/", 1)[1]
                if actie in ("valideer", "lees"):   # verandert niets: hoeft niet te wachten op bijvoorbeeld formatteren
                    tid = beheer_apps(actie, d, zelf)
                else:
                    with beheer_slot:
                        tid = beheer_apps(actie, d, zelf)
                return self.antwoord(200, tid if isinstance(tid, dict) else {"taak": tid})
            except ValueError:
                return self.antwoord(400, {"fout": "Ongeldige aanvraag"})
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            except (OSError, subprocess.SubprocessError) as f:
                print("Fout bij", self.path, repr(f), flush=True)
                return self.antwoord(500, {"fout": "Er ging iets mis op de server. Kijk in het logboek: journalctl -u setos"})
        if self.path in ("/api/updates/controleer", "/api/updates/installeer", "/api/updates/systeem/zoek", "/api/updates/systeem/bijwerk"):
            zelf = self.gebruiker()
            if not zelf:
                return self.antwoord(401, {"fout": "Niet ingelogd"})
            try:
                lengte = int(self.headers.get("Content-Length", 0))
                if not 0 < lengte <= 4096 or "application/json" not in self.headers.get("Content-Type", ""):
                    raise ValueError
                d = json.loads(self.rfile.read(lengte))
                if not isinstance(d, dict):
                    raise ValueError
                with beheer_slot:
                    if self.path.startswith("/api/updates/systeem/"):
                        return self.antwoord(200, apt_start(self.path.rsplit("/", 1)[1], zelf))
                    return self.antwoord(200, update_status(True) if self.path.endswith("controleer") else update_installeer(zelf, d))
            except ValueError:
                return self.antwoord(400, {"fout": "Ongeldige aanvraag"})
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            except (OSError, subprocess.SubprocessError) as f:
                print("Fout bij", self.path, repr(f), flush=True)
                return self.antwoord(500, {"fout": "Er ging iets mis op de server. Kijk in het logboek: journalctl -u setos"})
        if self.path == "/api/bestanden/plak":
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
                return self.antwoord(200, {"taak": plak(d, zelf)})
            except ValueError:
                return self.antwoord(400, {"fout": "Ongeldige aanvraag"})
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            except OSError:
                return self.antwoord(400, {"fout": "Dat is niet gelukt"})
        if self.path.startswith(("/api/gebruikers/", "/api/shares/", "/api/schijven/", "/api/bestanden/", "/api/instellingen/")):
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
                    {"shares": lambda: beheer_shares(actie, d, zelf), "schijven": lambda: beheer_schijven(actie, d, zelf), "bestanden": lambda: beheer_bestanden(actie, d, zelf), "instellingen": lambda: beheer_instellingen(actie, d, zelf)}.get(deel, lambda: beheer(actie, d, zelf))()
            except Fout as f:
                return self.antwoord(400, {"fout": str(f)})
            except (OSError, subprocess.SubprocessError, ValueError, KeyError) as f:
                print("Fout bij", self.path, repr(f), flush=True)
                return self.antwoord(500, {"fout": "Er ging iets mis op de server. Kijk in het logboek: journalctl -u setos"})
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
    threading.Thread(target=metrics.lus, daemon=True).start()
    appupdates.init(Fout=Fout, schrijf=schrijf, appnamen=appnamen, app_containers=app_containers, app_taak=app_taak, taken=taken)
    threading.Thread(target=appupdates.lus, daemon=True).start()
    if shutil.which("smbd") and not os.path.exists(SMB_EXTRA):
        try:   # eerste start: persoonlijke mappen staan echt uit, ook vóór de eerste share
            bewaar_shares(lees_shares())
        except (Fout, OSError) as f:
            print("Samba instellen is niet gelukt:", f, flush=True)
    ThreadingHTTPServer(("0.0.0.0", POORT), Aanvraag).serve_forever()
