"""Tests voor het compose-formulier: de tekst blijft de baas, het formulier past alleen aan wat verandert."""
import copy
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))
import composetekst as ct  # noqa: E402
import yaml  # noqa: E402

SNATCH = """# snatch met downloaders
services:
  sabnzbd:
    image: lscr.io/linuxserver/sabnzbd:latest   # nieuwste
    ports:
      - 8080:8080
    volumes:
      - ${APPDATA}/sab:/config
      - ${SAB_INCOMPLETE:?Vul SAB_INCOMPLETE in}:/incomplete-downloads
    restart: unless-stopped
  snatch:
    image: ghcr.io/jobberns82/snatch:latest
    environment:
      DC_PASS: ${DC_PASS:?Vul DC_PASS in}
      COOKIE_DOMEIN: ${COOKIE_DOMEIN:-}
      TR_USER: ${DC_USER}
      TR_PASS: ${DC_PASS}
    volumes:
      - /DATA/AppData/snatch/data:/data
      - /DATA/AppData/sabnzbd/config:/sab-config:ro
    ports:
      - "5610:5610"
    depends_on:
      - sabnzbd
    healthcheck:
      test: ["CMD", "true"]

x-casaos:
  main: snatch
"""


def diensten(tekst):
    return copy.deepcopy(ct.lees(tekst)["diensten"])


class Lezen(unittest.TestCase):
    def test_waarden_zoals_ze_er_staan(self):
        d = diensten(SNATCH)
        self.assertEqual([x["dienst"] for x in d], ["sabnzbd", "snatch"])
        self.assertEqual(d[0]["volumes"][1][:2], ["${SAB_INCOMPLETE:?Vul SAB_INCOMPLETE in}", "/incomplete-downloads"])
        self.assertEqual(d[1]["env"][2][:2], ["TR_USER", "${DC_USER}"])
        self.assertTrue(d[1]["volumes"][1][2])   # :ro
        self.assertEqual(sorted(d[1]["extra"]), ["depends_on", "healthcheck"])

    def test_variabelen(self):
        v = {x["naam"]: x for x in ct.variabelen(SNATCH)}
        self.assertNotIn("APPDATA", v)
        self.assertTrue(v["DC_PASS"]["verplicht"])
        self.assertEqual(v["DC_PASS"]["uitleg"], "Vul DC_PASS in")
        self.assertFalse(v["COOKIE_DOMEIN"]["verplicht"])

    def test_kapotte_tekst(self):
        with self.assertRaises(ct.TekstFout):
            ct.lees("services:\n  a: [kapot")
        with self.assertRaises(ct.TekstFout):
            ct.lees("iets: anders\n")


class Toepassen(unittest.TestCase):
    def test_niets_veranderd_is_dezelfde_tekst(self):
        self.assertEqual(ct.pas_toe(SNATCH, diensten(SNATCH))["compose"], SNATCH)

    def test_alleen_de_veranderde_regels(self):
        d = diensten(SNATCH)
        d[0]["volumes"][1][0] = "/srv/incomplete"
        d[1]["env"][0][1] = "Geheim 123#x"
        d[1]["env"][3][1] = "Geheim 123#x"
        d[1]["env"].append(["NIEUW", "ja"])
        d[0]["poorten"].append(["9000", "9000", "udp"])
        d[1]["volumes"].pop(1)
        d[0]["restart"] = "always"
        uit = ct.pas_toe(SNATCH, d)["compose"]
        oud, nieuw = SNATCH.splitlines(), uit.splitlines()
        self.assertEqual(set(oud) - set(nieuw), {
            "      - ${SAB_INCOMPLETE:?Vul SAB_INCOMPLETE in}:/incomplete-downloads", "    restart: unless-stopped",
            "      DC_PASS: ${DC_PASS:?Vul DC_PASS in}", "      TR_PASS: ${DC_PASS}", "      - /DATA/AppData/sabnzbd/config:/sab-config:ro"})
        self.assertEqual(set(nieuw) - set(oud), {
            "      - /srv/incomplete:/incomplete-downloads", "    restart: always", "      DC_PASS: Geheim 123#x",
            "      TR_PASS: Geheim 123#x", "      NIEUW: ja", "      - 9000:9000/udp"})
        g = yaml.safe_load(uit)
        self.assertEqual(g["services"]["snatch"]["environment"]["DC_PASS"], "Geheim 123#x")
        self.assertIn("x-casaos", g)
        self.assertIn("# nieuwste", uit)

    def test_twee_keer_toepassen_verandert_niets(self):
        d = diensten(SNATCH)
        d[0]["image"] = "iets:2"
        een = ct.pas_toe(SNATCH, d)
        self.assertEqual(ct.pas_toe(een["compose"], copy.deepcopy(een["diensten"]))["compose"], een["compose"])

    def test_services_hernoemen_toevoegen_verwijderen(self):
        d = diensten(SNATCH)
        d[1]["dienst"] = "snatch2"
        d.append({"dienst": "web", "oud": None, "image": "nginx", "restart": "unless-stopped",
                  "poorten": [["80", "80", "tcp"]], "volumes": [], "env": []})
        g = yaml.safe_load(ct.pas_toe(SNATCH, d)["compose"])
        self.assertEqual(list(g["services"]), ["sabnzbd", "snatch2", "web"])
        self.assertEqual(g["services"]["web"]["ports"], ["80:80"])
        g = yaml.safe_load(ct.pas_toe(SNATCH, diensten(SNATCH)[:1])["compose"])
        self.assertEqual(list(g["services"]), ["sabnzbd"])

    def test_lijst_leeg_en_nieuwe_sleutel(self):
        t = "services:\n  a:\n    image: x\n    ports:\n      - 1:1\n"
        d = diensten(t)
        d[0]["poorten"] = []
        d[0]["env"] = [["A", "b c"], ["B", ""]]
        g = yaml.safe_load(ct.pas_toe(t, d)["compose"])
        self.assertNotIn("ports", g["services"]["a"])
        self.assertEqual(g["services"]["a"]["environment"], {"A": "b c", "B": ""})

    def test_andere_schrijfwijzen(self):
        t = 'services:\n  a:\n    image: "x"\n    environment:\n      - TZ=Europe/Amsterdam\n      - LEEG\n    ports: ["1:1"]\n'
        d = diensten(t)
        d[0]["env"][0][1] = "UTC"
        d[0]["image"] = "y:1"
        d[0]["poorten"].append(["2", "2", "tcp"])
        uit = ct.pas_toe(t, d)["compose"]
        self.assertIn("      - LEEG\n", uit)   # onaangeroerd
        self.assertEqual(yaml.safe_load(uit)["services"]["a"], {"image": "y:1", "environment": ["TZ=UTC", "LEEG"], "ports": ["1:1", "2:2"]})

    def test_lastige_waarden_blijven_kloppen(self):
        t = "services:\n  a:\n    image: x\n    environment:\n      A: b\n"
        for w in ["8080:80", "yes", "#niet", "a: b", "'quote'", '"dubbel"', "", "  spatie", "{x}", "1e3", "~"]:
            d = diensten(t)
            d[0]["env"][0][1] = w
            self.assertEqual(yaml.safe_load(ct.pas_toe(t, d)["compose"])["services"]["a"]["environment"]["A"], w, w)

    def test_halve_regels_blijven_een_rij(self):
        """Tijdens het typen staat er even "1:" of ":/data" in de tekst; dat moet een rij blijven (anders springt de cursor weg)."""
        t = "services:\n  a:\n    image: x\n"
        d = diensten(t)
        d[0]["poorten"] = [["1", "", "tcp"]]
        d[0]["volumes"] = [["/srv/x", "", False]]
        een = ct.pas_toe(t, d)
        m = een["diensten"][0]
        self.assertEqual([p[:2] for p in m["poorten"]], [["1", ""]])
        self.assertEqual([v[:2] for v in m["volumes"]], [["/srv/x", ""]])
        d = copy.deepcopy(een["diensten"])
        d[0]["poorten"][0][1] = "80"
        d[0]["volumes"][0][1] = "/data"
        g = yaml.safe_load(ct.pas_toe(een["compose"], d)["compose"])["services"]["a"]
        self.assertEqual(g["ports"], ["1:80"])
        self.assertEqual(g["volumes"], ["/srv/x:/data"])

    def test_zimaos_appdata_wordt_appdata(self):
        t = ("services:\n  a:\n    image: x\n    volumes:\n      - /DATA/AppData/sab/config:/config\n"
             "      - /DATA/AppData/sab/dl:/dl:ro\n      - /DATA/Media:/media\n      - /DATA/AppData:/kaal\n      - ${APPDATA}/al:/al\n")
        uit = ct.appdata_omzetten(t)
        self.assertEqual(yaml.safe_load(uit)["services"]["a"]["volumes"], [
            "${APPDATA}/sab/config:/config", "${APPDATA}/sab/dl:/dl:ro", "/DATA/Media:/media", "/DATA/AppData:/kaal", "${APPDATA}/al:/al"])
        self.assertEqual(ct.appdata_omzetten(uit), uit)   # nog een keer: geen verandering
        self.assertEqual(ct.appdata_omzetten(SNATCH).count("${APPDATA}/snatch/data:/data"), 1)


if __name__ == "__main__":
    unittest.main()
