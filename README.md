# SetOS

Visueel beheerpaneel voor een server met Debian 13 of Ubuntu 24.04 (of nieuwer). Versie 0.25.0: inloggen, dashboard, gebruikers, netwerkshares (ook van bestaande mappen), schijven, bestanden, apps (Docker Compose met een formulier, tegels met openen en bewerken) en updates (setOS met terugzetten, en systeemupdates via apt).

## Installeren
```
git clone https://github.com/jobberns82/setos
cd setos
./bouw.sh
apt install ./setos_*_all.deb     # als root
adduser JOUWNAAM setos            # als root
```
Open daarna `http://IP-VAN-DE-SERVER:8090` en log in met je Linux-gebruikersnaam en wachtwoord.

## Bijwerken
```
git pull && ./bouw.sh && apt install ./setos_*_all.deb
```
Een eigen apt-bron (bijwerken met `apt upgrade`) volgt later.

## Let op
Alleen voor het thuisnetwerk. Er is nog geen HTTPS. Niet via internet of een proxy openstellen.

## Bijwerken
Op de pagina Updates kun je setOS zelf bijwerken vanaf de nieuwste release op GitHub.
