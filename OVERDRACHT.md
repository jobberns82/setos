# Overdracht

## Opbouw
- `app/server.py`: webserver (alleen Python-standaardbibliotheek en python3-pam), draait als systemd-dienst onder root.
- `web/`: losse HTML, CSS en JavaScript, zonder bouwstap of bibliotheken.
- `pakket/`, `bouw.sh`: het .deb-pakket. Versie staat in `VERSIE`.

## Afspraken
- Nederlands. Indeling met zijpaneel zoals CUE, rustig en zakelijk.
- Vast inlogscherm: logo met naam in het venster, versie met Auto/zon/maan eronder.
- Geen paginering. Zo standaard mogelijk, geen omwegen.
- Schermwijzigingen eerst als screenshot tonen, pas pushen na akkoord.
- Geen Docker voor SetOS zelf; apps draaien wel in Docker.
- Schijfacties: systeemschijf vergrendeld, wissen apart en bevestigen door typen, eerst testen op virtuele schijven.

## Nog te doen
Bestanden, groepen, shares op bestaande schijven en mappen, schijven (formatteren, partitioneren, aankoppelen), rechten, apps installeren, terminal, updates, logboek, instellingen, HTTPS, apt-bron.
