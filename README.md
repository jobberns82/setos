# SetOS

Visueel beheerpaneel voor een Debian 13-server. Versie 0.5.0: inloggen, dashboard, gebruikers, netwerkshares, schijven en bestanden.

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
