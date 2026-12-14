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
Bestanden gelijktrekken met Files (jobberns82/files), groepen, shares op bestaande schijven en mappen, schijven (formatteren, partitioneren, aankoppelen), rechten, apps uit een catalogus, terminal, updates, logboek, instellingen, HTTPS, apt-bron.

## Veiligheidsregels Schijven (niet afzwakken)
- Elke actie zoekt de schijf opnieuw op en vergelijkt een vingerafdruk (pad, grootte, serienummer, indeling). Wijkt die af, dan stopt de actie.
- Geblokkeerd: elke schijf met iets aangekoppeld buiten /mnt of /media (systeem, swap), LVM, RAID, LUKS, ZFS, alleen-lezen.
- Formatteren: alleen als niets van de schijf is aangekoppeld, met de exacte schijfnaam en het wachtwoord van wie is ingelogd (PAM).
- /etc/fstab: SetOS wijzigt alleen regels met de markering "# SetOS" erboven. Elke wijziging bewaart eerst /etc/fstab.setos-reserve. Mislukt aankoppelen, dan gaat fstab terug.
- Alle schijfacties staan in het logboek: journalctl -u setos.
