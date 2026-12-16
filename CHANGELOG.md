# Changelog

## 0.27.0 (2026-12-16)

- Rechten kloppen vanzelf: bij elke start van een app zet setOS de eigenaar van de appdata-mappen van die app gelijk aan de PUID en PGID waarmee de app draait (standaard 1000). Mappen die Docker als root aanmaakte worden dus goed gezet.
- Het raakt alleen de eigen appdata van de app en alleen containers die een PUID of PGID kennen. Je eigen mappen daarbuiten, zoals downloads en films, blijven onaangeroerd.
- Nieuwe knop Rechten herstellen bij de app, voor een app die nu al vastloopt.

## 0.26.1 (2026-12-16)

- De updatemelding bovenaan heeft een knop Negeren: de melding is dan weg voor die versie (in deze browser). Bij een nieuwere versie komt ze terug.

## 0.26.0 (2026-12-16)

- Apps met meerdere containers: onder de app staat één dunne rij per container, met herstarten, stoppen/starten, logs en (onder de drie puntjes) de terminal per container.
- Taakbeheer: bij een app met meerdere containers staat het verbruik (processor, geheugen, netwerk) ook per container.

## 0.25.6 (2026-12-16)

- Het potloodje om een app te bewerken staat weer bij elke app, niet alleen bij de eerste.

## 0.25.5 (2026-12-16)

- Doortypen in het formulier werkt ook als de server even traag is: een verouderd antwoord wordt niet meer toegepast, zodat het veld niet leeg wordt en je tekst in de compose terechtkomt.

## 0.25.4 (16 december 2026)

- Nieuwe app: paden uit ZimaOS/CasaOS composes (`/DATA/AppData/sabnzbd/config`) worden bij het inlezen automatisch `${APPDATA}/sabnzbd/config`; het pad erachter blijft intact. Het formulier toont dan `sabnzbd/config` met het grijze `appdata/` ervoor. Andere paden en bestaande apps blijven ongemoeid. De omzetting gebeurt op de server en heeft een automatische test.

## 0.25.3 (16 december 2026)

- Opgelost: in het compose-formulier sprong de cursor weg bij een nieuwe poort of map (de halve regel, zoals `7000:`, werd niet meer als rij gezien). Halve regels blijven nu een rij, en als het formulier ooit toch opnieuw wordt opgebouwd, komt de cursor terug in hetzelfde veld.
- Mappen in appdata: het veld toont alleen het eigen deel (`sab/config`) met een vast grijs `appdata/` ervoor; in de compose staat `${APPDATA}/sab/config`. Een nieuwe map begint standaard in appdata. Begin je met `/` of kies je een map via het mapje, dan is het een volledig pad.

## 0.25.2 (15 december 2026)

- Opgeruimd: de code van het weggehaalde blok "Waarden voor de compose" (het .env-gedeelte uit 0.25.0) is eruit. Het .env-bestand bevat weer alleen APPDATA.
- Automatische tests voor het compose-formulier (`tests/test_composetekst.py`); ze draaien bij elke nieuwe versie mee, en een versie met een mislukte test wordt niet uitgebracht.

## 0.25.1 (15 december 2026)

- Eén formulier: het blok "Waarden voor de compose" is weg. Een veld met alleen `${NAAM}` is een leeg veld met de uitleg als hint. Wat je typt komt op die plek in de compose, en op elke andere plek met dezelfde `${NAAM}` (één keer invullen is overal ingevuld). Een lege verplichte waarde wordt gemeld bij Installeren.

## 0.25.0 (15 december 2026)

- Compose en formulier, nieuwe opbouw: de tekst die je plakt is de baas. Het formulier leest de waarden zoals ze er staan (ook `${VARIABELEN}`), en een wijziging in het formulier vervangt alleen die ene waarde op zijn eigen plek. Opmerkingen, volgorde, `x-casaos`, `depends_on`, `healthcheck` en verwijzingen blijven letterlijk staan (nieuw: `app/composetekst.py`, met PyYAML).
- Nieuw blok "Waarden voor de compose": setOS zoekt de `${...}` in de compose op en jij vult de waarden in, bijvoorbeeld een wachtwoord. Ze worden bewaard in het `.env`-bestand van de app (alleen leesbaar voor root), niet in de compose. Docker Compose gebruikt ze bij het controleren en installeren. Een lege verplichte waarde wordt gemeld.
- De omweg uit 0.24.4 en 0.24.5 (tijdelijke waarden voor variabelen) is weg.
- Opgelost: opslaan op de bewerkpagina van een bestaande app liep vast met "url is not defined" (sinds 0.18.0).
- setOS bijwerken gaat nu via `apt-get install` in plaats van `dpkg -i`, zodat apt ontbrekende vereisten zelf ophaalt. Nieuw vereist pakket: `python3-yaml`.

## 0.24.5 (15 december 2026)

- Nieuwe app: variabelen zonder standaardwaarde, zoals `${NAAM}` of `${NAAM:?uitleg}`, worden nu goed gelesen. Ze krijgen tijdelijk een eigen waarde via de omgeving en komen daarna ongewijzigd terug in de compose. Dit lost de fout "refers to undefined volume SETOSVERPLICHT0X" uit 0.24.4 op, en `${NAAM}` wordt in het formulier niet meer leeg.

## 0.24.4 (15 december 2026)

- Nieuwe app: een compose met een verplichte variabele, zoals `${NAAM:?uitleg}`, wordt nu gewoon in het formulier gelezen. Eerder bleef het formulier leeg met de foutmelding "required variable is missing a value". De variabele blijft ongewijzigd in de compose staan.

## 0.24.3 (15 december 2026)

- Nieuwe app: compose en formulier lopen beter mee. Een map met een eigen pad komt nu als gewone regel `pad:pad` in de compose, niet meer als lange schrijfwijze.
- Is de compose tijdelijk niet te lezen, dan blijft jouw tekst staan en is het formulier gedimd, in plaats van dat het formulier de tekst overschrijft.

## 0.24.2 (15 december 2026)

- Dashboard: Netwerk heeft geen meter meer (er is geen maximum), maar een pijl omlaag en omhoog met de snelheid in Mbps, even groot als de waarden in de meters. De pijl beweegt sneller naarmate er meer verkeer is, en het getal telt soepel naar de nieuwe waarde.

## 0.24.1 (15 december 2026)

- Dashboard: de rij met de meest gebruikte apps staat nu onder Schijven en Status.

## 0.24.0 (15 december 2026)

- Dashboard: ronde meters voor processor, geheugen, temperatuur en systeemschijf, plus een tegel Netwerk met download en upload in Mbps. De meters bewegen soepel mee. De schaal van het netwerk volgt de snelheid van de netwerkkaart (anders 1 Gbit/s).

## 0.23.1 (15 december 2026)

- Schijven: echte icoontjes voor harddisk (rechtop) en ssd, in de lijst en op de detailpagina.
- Taakbeheer: dunnere scrollbalk bij Processen, in de rand van de kaart, zodat de kolommen gelijk uitlijnen met Apps. De kolomkop blijft bovenaan staan.

## 0.23.0 (15 december 2026)

- Taakbeheer: bij de apps staat nu ook het netwerkverbruik (↓ en ↑) en je kunt sorteren op app, CPU, geheugen of netwerk.
- Dashboard: een rij met de meest gebruikte apps (hoogste processorgebruik), met dezelfde tegels als de Apps-pagina maar zonder potlood.

## 0.22.0 (15 december 2026)

- Schijven: op de pagina van een schijf staat nu een kaart Gezondheid (SMART): beoordeling, temperatuur, bedrijfsuren, aantal starts en bij NVMe slijtage en reserve, bij SATA de belangrijkste foutteller.
- Ontbreekt smartmontools, dan installeer je het met één knop. Het pakket staat nu als aanbevolen in de .deb.

## 0.21.0 (15 december 2026)

- Nieuw: Taakbeheer. Tegels voor processor, geheugen, netwerk, schijven, temperatuur en (als aanwezig) videokaart, elk met een grafiekje van de afgelopen 24 uur. Daaronder het verbruik per app (docker stats) en de lopende processen, te sorteren.
- De geschiedenis wordt elke minuut bewaard (gemiddelde) en overleeft een herstart.

## 0.20.4 (2026-12-15)
- Bestanden: de startpagina is ruimer (meer ruimte onder de knoppenbalk, hogere regels) en de soort staat weer naast de naam.

## 0.20.3 (2026-12-15)
- Zijbalk: een blauw bolletje bij Updates zodra er iets bij te werken is (setOS, een app of het systeem), in plaats van een getal.
- Bestanden en Schijven: de naam is minder zwaar en de regel eronder staat er dicht onder, rustiger om te lezen.

## 0.20.2 (2026-12-15)
- Schijven met exFAT, FAT of NTFS (Windows- en Mac-schijven) worden nu aangekoppeld zodat de groep setos er ook mag schrijven. Zo werkt een share op zo'n schijf ook om bestanden op te slaan. Geldt voor schijven die je vanaf nu aankoppelt; een al aangekoppelde schijf eerst ontkoppelen en opnieuw aankoppelen.

## 0.20.1 (2026-12-15)
Controle van Apps, Schijven en Instellingen op betrouwbaarheid. Opgelost:
- Bestanden zoals /etc/fstab worden nu echt op de schijf gezet (fsync) voordat het oude bestand wordt vervangen, en houden hun rechten. Een stroomstoring op het verkeerde moment kan /etc/fstab zo niet meer leeg achterlaten.
- Docker wacht bij het opstarten nu op alle schijven waar gegevens van apps op staan, niet alleen op de laatst gekozen appdata-schijf. Wissel je van schijf, dan blijven bestaande apps op de oude schijf beschermd.
- Een app starten, herstarten, wijzigen of bijwerken wordt geweigerd als de schijf met zijn gegevens niet is aangekoppeld. Anders maakt Docker lege mappen op de systeemschijf en lijkt de app zijn gegevens kwijt.
- Ontkoppelen en formatteren worden geweigerd zolang er gegevens van een app of een share op die schijf staan, ook als de schijf op dat moment niet is aangekoppeld.
- Twee handelingen tegelijk op dezelfde app (bijvoorbeeld twee keer snel klikken) kunnen niet meer door elkaar lopen.
- Bij het wijzigen van een app blijft het vorige compose-bestand bewaard als docker-compose.vorige.yml.
- Bij het bewerken van een app gelden zijn eigen udp-poorten niet meer als bezet.
- De controle van Docker Compose wordt niet meer bij elke aanvraag opnieuw gedaan (sneller bij veel apps).
- Controleren en omzetten van compose (het live formulier) wacht niet meer op andere handelingen, zoals formatteren.
- Servernaam: de nieuwe naam komt altijd op de regel 127.0.1.1 in /etc/hosts, ook als die regel er nog niet was.

## 0.20.0 (2026-12-15)
- Terminal: een gewone inlogprompt op de server. Eerst vraagt hij om een gebruiker en dan om het wachtwoord (het standaard `login` van het systeem, dus via PAM), daarna volgt de eigen shell van die gebruiker. De sessie loopt door als je even naar een andere pagina gaat; na afmelden kun je opnieuw verbinden.
- Instellingen: servernaam, tijdzone en je eigen wachtwoord (met controle van het huidige wachtwoord). Het wachtwoord geldt ook voor de netwerkmappen. Bij een nieuwe servernaam past setOS ook de regel 127.0.1.1 in /etc/hosts aan, zoals Debian en Ubuntu die zelf aanmaken.

## 0.19.0 (2026-12-15)
- App-updates: setOS vergelijkt de images van elke app met de registry (alleen een HEAD-aanvraag, geen download). Dat gebeurt elke 6 uur en op de knop Nu controleren.
- Updates-pagina: een aparte kaart Apps met de apps die een update hebben, en een knop Naar de app.
- App-pagina: onder de actieregel staat de update (met versies) met een knop Bijwerken, en een hokje Automatisch bijwerken. Bijwerken haalt de nieuwe images op en maakt de containers opnieuw.
- Apps-overzicht: een blauw stipje rechtsboven in de tegel als er een update is.

## 0.18.0 (2026-12-15)
- App-pagina (potlood): bovenaan staat nu de regel uit Dock met stip, naam, status, poorten en pictogrammen voor herstarten, stoppen of starten, compose, informatie, logs en terminal. De status ververst zelf.
- Terminal in een container is terug, nu per app (kies de container als er meer zijn). De WebSocket-terminal staat in een eigen module (`wsterminal.py`), zodat de terminal voor de server zelf die ook kan gebruiken.
- Nieuwe app: naam in het overzicht, adres en logo kun je nu al bij het aanmaken kiezen.
- Het compose-veld is hoger.

## 0.17.0 (2026-12-15)
- Opgeruimd: de containerbeheer-code uit setOS is weg (herstarten, logs, terminal, opruimen, automatisch bijwerken en herstellen). Dat doet Dock. setOS doet niets meer automatisch: alleen op jouw klik.
- Apps: de acties bijwerken, starten, stoppen, herstarten en verwijderen zijn uit setOS gehaald; aanmaken en bewerken (compose, naam, adres, logo) blijven.
- Updates: nieuwe kaart Systeem met de beschikbare apt-updates (beveiliging bovenaan), een knop om te controleren en Alles bijwerken met een bevestiging en live uitvoer. Het werk draait los van setOS en loopt door als je de pagina sluit. Meldt als de server moet herstarten.

## 0.16.0 (2026-12-15)
- Schijven: elke schijf staat in een eigen veld met het model (de fabrikant zit daarin) en de capaciteit. Een klik opent de pagina van die schijf, geen pop-up en geen uitgeklapte regel. Daar staan de gegevens (fabrikant, model, serienummer, pad, verbinding, type, status), de partities met aankoppelen en ontkoppelen, en formatteren.

## 0.15.2 (2026-12-15)
- Opgelost: tijdens het invullen van een nieuwe of bestaande app raakte je het veld kwijt, waardoor je niet verder kon typen. De pagina werd elke 3 seconden ververst en bouwde het formulier daarbij opnieuw op. Nu blijft het formulier staan zoals het is.
- Het naamveld herschrijft de tekst niet meer terwijl je typt. Hoofdletters en spaties mogen; de naam wordt na het typen kleine letters met streepjes (dat vraagt Docker).

## 0.15.1 (2026-12-15)
- Een logo van een app mag nu tot 3 MB groot zijn (was 400 kB).

## 0.15.0 (2026-12-15)
- Apps: een tegel opent de app (op de eerste poort, of op het adres dat je zelf instelt).
- Potloodje op elke tegel: bewerk de naam in het overzicht, het adres en het logo (PNG, JPG, GIF, WebP of SVG, tot 400 kB), en daaronder het compose-bestand en het formulier, die elkaar live aanpassen. Alleen naam, adres of logo wijzigen raakt de containers niet; wijzig je het compose-bestand, dan wordt de app opnieuw gestart.

## 0.14.0 (2026-12-15)
- Bijwerken zonder wachtwoord: bij een nieuwe versie van setOS verschijnt een melding bovenaan elke pagina. Na Bekijken zie je de releasenotes en een knop om bij te werken. Op de pagina Updates staan geen releasenotes meer.
- Terugzetten: op de pagina Updates staat de vorige versie met een knop Terugzetten. Het pakket komt van de officiële release en de controlesom wordt gecontroleerd, net als bij bijwerken. Bestanden, shares, apps en instellingen blijven staan.

## 0.13.1 (2026-12-15)
- Apps: het overzicht toont de apps als vierkante tegels (naam, status, poort). Nieuwe app opent een eigen scherm met Compose en formulier; na Installeren ben je terug in het overzicht.

## 0.13.0 (2026-12-15)
- De pagina Containers is weg. Daarvoor in de plaats komt de pagina Apps: het compose-bestand staat bovenaan en het formulier eronder, op de pagina zelf (geen pop-up meer). Ze passen elkaar direct aan: typ je in Compose, dan vult het formulier zich; vul je het formulier in, dan verandert de tekst.
- Panelen hebben weer ronde hoeken. De linker zijbalk blijft op alle schermen.
- Het stoppen, bewerken en verwijderen van bestaande apps en de containerlijst zijn uit de interface gehaald; dat gebeurt voortaan in Dock.

## 0.12.4 (2026-12-14)
- Containers: de bovenbalk staat los boven de tabel; de tabel heeft zijn eigen rand.

## 0.12.3 (2026-12-14)
- Containers: de bovenregel heeft een hiërarchie (aantal vet, details eronder) en de knoppen Alles bijwerken, App installeren en meer staan met ruimte ertussen.

## 0.12.2 (2026-12-14)
- Containers: de image staat naast de naam, alles op één regel en verticaal gecentreerd. De rijen blijven 55 px.
- Zijbalk: de naam setOS linksboven is groter en staat zonder beeldmerk. Het inlogscherm blijft zoals het was.

## 0.12.1 (2026-12-14)
- Alle pagina's gelijk: rijen van 55 px bij Bestanden, Containers, Schijven, Gebruikers en Shares, naam 15 px vet, gegevens 13,6 px, labels 10 px.

## 0.12.0 (2026-12-14)
- Containers en Schijven hebben dezelfde stijl en maten als Bestanden: rijen van 55 px, naam 15 px vet met de gegevens eronder, dunne lijn tussen de rijen en witruimte rond de lijst. De inhoud van de regels is gelijk gebleven.

## 0.11.9 (2026-12-14)
- Schijven: dezelfde lettergroottes als bij containers (naam 14,5, gegevens 12,5, label 10).

## 0.11.8 (2026-12-14)
- Schijven: de details (partities, aankoppelen, ontkoppelen, formatteren) staan in een venster per schijf in plaats van uitklappen. De rijen zijn even hoog als de containerrijen.

## 0.11.7 (2026-12-14)
- Schijven: compact. Alle schijven in één lijst met dunne regels, de naam en de gegevens op één regel, de partities eronder als dunne rijen.

## 0.11.6 (2026-12-14)
- App installeren: een leeg formulier toont niets in het rood. Hints verschijnen pas na Controleren of Installeren en zijn oranje; rood is alleen voor wat echt mislukt is. Geen dubbele foutregel meer.

## 0.11.5 (2026-12-14)
- Containers: het pictogram Openen staat niet meer in de rij (komt later terug in een andere vorm).

## 0.11.4 (2026-12-14)
- Containers: rijen 1:1 zoals Dock. Kolommen op vaste plekken, zes vaste plekken voor de knoppen (herstarten, start of stop, openen, logs, terminal, meer) met lege plekken zodat alles onder elkaar staat, lettergroottes van Dock, en een stack met alleen een klein label Stack.

## 0.11.3 (2026-12-14)
- Containers: rijen met kolommen op vaste plekken zoals in Dock (naam, image, looptijd, gezondheid als label, processor en geheugen, knoppen). Containers in een stack staan op naam.

## 0.11.2 (2026-12-14)
- Containers: één lijst op naam zoals in Dock. De kop "Losse containers" is weg; een stack (app met meerdere containers) staat op zijn plek in de lijst met het label Stack en een blauwe balk.

## 0.11.1 (2026-12-14)
- Containers: de dubbele titel in de bovenste regel is weg, App installeren is een blauwe knop bovenin.
- Dashboard: de hardware (processor, geheugen, temperatuur, systeemschijf) staat weer in losse blokken naast elkaar.

## 0.11.0 (2026-12-14)
- Updates: setOS kan zichzelf bijwerken. De pagina Updates toont de nieuwste versie op GitHub met de wijzigingen. Met Bijwerken (en je wachtwoord) haalt setOS het pakket op, controleert de controlesom (sha256) en de versie, installeert het los van de eigen dienst en herstart. De pagina laadt zelf opnieuw als de nieuwe versie draait.
- GitHub Actions bouwt bij elke nieuwe versie in VERSIE het pakket en maakt de release vX.Y.Z met het pakket, de controlesom en de tekst uit CHANGELOG.md. De eerste keer (naar 0.11.0) werk je nog zoals altijd bij met git pull.
- De naam bij het logo staat nu als setOS.

## 0.10.3 (2026-12-14)
- Containers: een stack is alleen een app met meerdere containers (blauwe streep en eigen kop). Alles met één container staat bij Losse containers, ook als SetOS de app gemaakt heeft. Die lijst staat onderaan, op naam gesorteerd.

## 0.10.2 (2026-12-14)
- Containers: de regels zijn 15% hoger. Stacks (apps) hebben een blauwe streep links en een vette kop, de overige containers staan onderaan onder een kleine grijze kop met een lijn erboven.

## 0.10.1 (2026-12-14)
- Platter opgemaakt: één rand om een blok of een lange lijst, daarbinnen geen kaders meer, alleen dunne lijntjes, tekstgrootte en een lichte tint voor de hiërarchie. De containers staan samen in één omrande lijst.
- Containers: elke container is één vloeiende regel (naam, image en versie, status, gebruik). In de regel staan maximaal drie pictogrammen, de rest zit onder de drie puntjes. Een app met één container staat op één regel. Bovenaan staan alleen Alles bijwerken (als dat kan), App installeren en de drie puntjes (controleren, opruimen, instellingen, schijf voor de appdata).
- Bestanden: de kolom Soort en bij de prullenbak de kolom Schijf zijn weg, de regels zijn dunner. De overzichtspagina met schijven is een dunne lijst in plaats van grote tegels.
- Dashboard: het blok Diensten is weggehaald (komt later in een andere vorm terug). Schijven en Status zijn compacter.

## 0.9.4 (2026-12-14)
- Dashboard: het blok Diensten blijft bij het verversen hetzelfde element, zodat een klik op een tegel niet meer verloren kan gaan (probleem in Safari).

## 0.9.3 (2026-12-14)
- Containers: een app met maar één container staat nu op één regel, met de pictogrammen van de app en de container samen. Apps met meerdere containers houden hun kop.

## 0.9.2 (2026-12-14)
- Dashboard: de bovenkant is compacter (vier kleine metingen in één balk).
- Dashboard: nieuw blok Diensten met een tegel per dienst, met een zelf geüpload logo (png, jpg, webp, gif of svg, maximaal 300 kB) en de url. Klik op een tegel om de dienst te openen, met het potlood wijzig je naam, url of logo of haal je de tegel weg. De gegevens staan in /var/lib/setos/diensten.json en /var/lib/setos/logos.

## 0.9.1 (2026-12-14)
- Apps en Containers zijn samengevoegd tot één tabblad, Containers. Elke app is een kop met pictogrammen om te openen, starten of stoppen, bij te werken, het compose-bestand te bewerken en meer (herstarten, automatisch bijwerken, logboek, verwijderen). De containers van de app staan eronder. Bovenaan staan de appdata-schijf en de pictogrammen voor App installeren, controleren, opruimen en instellingen. De oude link naar Apps gaat naar Containers.
- Containers: de lijst is veel compacter. Elke container is één dunne regel met pictogrammen (starten of stoppen, herstarten, logs, terminal, meer) zoals in Dock, in plaats van tekstknoppen. De app-kop en de balk bovenaan hebben ook pictogrammen, en het aantal beschikbare updates staat als getal op het updatepictogram. Er passen nu ruim twintig containers op een scherm zonder veel scrollen.

## 0.9.0 (2026-12-14)
- Nieuw tabblad Containers, verwerkt uit Dock. Alle containers staan onder hun app, met status, gezondheid, CPU, geheugen en poorten. Containers die niet in SetOS zijn gemaakt staan onder Overige containers.
- Per container: starten, stoppen, herstarten, verwijderen, logs (zoeken en pauzeren) en een terminal in de browser. Een container kan automatisch worden herstart als hij ongezond blijft.
- Updates: SetOS zoekt zelf naar nieuwere images (instelbaar, standaard elk uur) en laat het versienummer en een link naar de wijzigingen zien. Bijwerken gaat per app via het compose-bestand, dus de instellingen blijven kloppen. De vorige versie blijft bewaard om terug te kunnen zetten. Per app kan automatisch bijwerken, eventueel alleen in een tijdvenster. Een update kan worden overgeslagen en de geschiedenis staat onderaan.
- Bijwerken bij Apps gebruikt dezelfde route, en Apps toont of er een update is. Bewerken van het compose-bestand kan ook vanuit Containers.
- Opruimen: ongebruikte images en build-cache, en ongebruikte volumes. Volumes wissen kan alleen met je wachtwoord en alleen de volumes die je zelf aanvinkt.
- Niet overgenomen uit Dock: meldingen in de browser, en bijwerken van containers die niet in SetOS zijn gemaakt. De terminal van een container staat hier; de Terminal in het zijmenu is nog voor de server zelf.

## 0.8.4 (2026-12-14)
- Apps: het formulier is compacter. Het venster is breder, de naam van de app staat naast de knoppen Formulier en Compose, en service, image en herstarten staan op één regel. Invoervelden en tussenruimtes zijn kleiner, zodat meer op één scherm past. Op een telefoon krijgt elke tabelrij een eigen, leesbare indeling.
- Herstarten heet nu "Tenzij handmatig gestopt" in plaats van een lange zin die werd afgekapt.

## 0.8.3 (2026-12-14)
- Apps: poorten, mappen en variabelen staan in het formulier als tabel, met de kolommen Gastheer en Houder naast elkaar. De knop om een map te kiezen zit in het veld zelf, plus en min staan rechts. Het scherm Map kiezen heeft bovenaan "Map van deze app" voor een map op de appdata-schijf.
- Een volume met alleen een naam (geen pad) kan in het formulier; het wordt bovenaan het compose-bestand vanzelf aangemaakt.

## 0.8.2 (2026-12-14)
- Apps: het formulier opent nu ook een compose-bestand met meerdere services. Elke service krijgt een eigen tab met eigen image, poorten, mappen en variabelen; je kunt services toevoegen en verwijderen. Alles wat het formulier niet kent (zoals depends_on en named volumes) blijft ongewijzigd bewaard.
- De controle in het formulier kijkt over alle services, bijvoorbeeld naar een poort die twee keer wordt gebruikt.

## 0.8.1 (2026-12-14)
- Apps: het formulier opent nu elk compose-bestand met één service, ook met mapopties zoals rslave, extra volumes, poortbereiken, eigen netwerken en healthchecks. Wat het formulier niet kent, blijft ongewijzigd bewaard (de lijst staat onder het formulier). Eerder werd zo'n bestand ten onrechte geweigerd.

## 0.8.0 (2026-12-14)
- Shares: een bestaande map of hele schijf delen via SMB, naast de eigen lege share in /srv/setos. Je kiest de map in een verkenner, geeft de share een naam en stelt per gebruiker lezen of schrijven in.
- De bestanden worden niet aangeraakt: eigenaar en rechten blijven zoals ze zijn. Via het netwerk werkt de share als de eigenaar van de map.
- Een bestaande map delen vraagt je wachtwoord. Alleen mappen op een aangekoppelde schijf kunnen, geen systeemmappen, geen verwijzingen naar buiten de schijf, en een map die al gedeeld wordt niet nog eens.
- Een schijf met een share kan niet worden ontkoppeld; stop eerst het delen. Stoppen van een share laat de map en de bestanden altijd staan.

## 0.7.0 (2026-12-14)
- Apps: compose-bouwer. App installeren opent nu een formulier met image, herstartgedrag, poorten, mappen en variabelen. Daarnaast blijft de weergave Compose bestaan; je wisselt met één klik en het formulier maakt gewoon een compose-bestand.
- Mappen kiezen in een verkenner (zelfde schijven en mappen als in Bestanden, ook een nieuwe map maken), of met één klik een map voor de app op de appdata-schijf.
- Controle: direct in het formulier (namen, poorten, paden) en met een knop Controleren die Docker Compose zelf laat kijken, ook of een poort al in gebruik is en of een map bestaat. Fouten blokkeren het installeren, waarschuwingen niet.
- Een compose-bestand met één service (bijvoorbeeld uit ZimaOS) opent in het formulier. Onderdelen die het formulier niet kent, zoals privileged of een commando, blijven ongewijzigd bewaard. Instellingen van ZimaOS (x-casaos) worden weggelaten.
- Appnamen worden tijdens het typen omgezet naar kleine letters.

## 0.6.1 (2026-12-14)
- Appdata: de systeemschijf is nu ook een keuze (map /srv/setos-appdata). Dan hoeft Docker nergens op te wachten bij het opstarten. Bij weinig vrije ruimte (minder dan 10% of 5 GB) verschijnt een waarschuwing.
- Bestanden: de appdata-map staat als aparte tegel AppData in de bestandsbeheerder.
- Wisselen van aparte schijf naar de systeemschijf haalt de opstartvoorwaarde voor Docker weg. Bestaande gegevens worden niet verplaatst.

## 0.6.0 (2026-12-14)
- Apps: installeren met een compose-bestand, openen, starten, stoppen, herstarten, bijwerken, bewerken, logboek en verwijderen. Downloaden en starten lopen op de achtergrond met voortgang.
- Appdata: kies in de interface op welke schijf de apps hun gegevens bewaren (map AppData, in compose als ${APPDATA}). Docker start pas als die schijf is aangekoppeld (systemd RequiresMountsFor), en de schijf kan niet worden ontkoppeld zolang hij appdata bevat.
- Appdata wissen bij het verwijderen van een app vraagt je wachtwoord.
- Werkt op Debian 13 en Ubuntu 24.04 of nieuwer: de installatie kiest zelf de juiste Docker- en Compose-pakketten (ook docker-ce van Docker zelf).

## 0.5.0 (2026-12-14)
- Bestanden: eenvoudige bestandsbeheerder in de stijl van Files. Schijven, shares en persoonlijke mappen bekijken, map maken, uploaden (ook slepen), downloaden, hernoemen en verwijderen.
- Kopiëren, knippen en plakken, ook tussen schijven, met voortgang. Er wordt nooit iets overschreven: een dubbele naam wordt "naam (2)". Bij verplaatsen naar een andere schijf wordt het origineel pas weggehaald na een geslaagde kopie.
- Verwijderen gaat naar de prullenbak (per schijf, map .prullenbak). Terugzetten kan; definitief verwijderen vraagt je wachtwoord.

## 0.4.2 (2026-12-14)
- Docker (docker.io en docker-cli uit Debian) komt mee met de installatie, klaar voor het onderdeel Apps.

## 0.4.1 (2026-12-14)
- Schijven: weigert formatteren en aankoppelen als /etc/fstab al een eigen regel voor de schijf heeft (ook via LABEL of PARTUUID).
- Schijven: na het opnieuw indelen wordt gecontroleerd dat de nieuwe partitie de hele schijf beslaat.
- Schijven: een kaartlezer zonder kaart wordt geblokkeerd. Betere weergave op de telefoon.
- Schijven: elke schijf staat dicht en klapt open met de pijl of een klik op de regel.

## 0.4.0 (2026-12-14)
- Schijven: overzicht, aankoppelen (blijft na herstart, via /etc/fstab met nofail), ontkoppelen, wissen en formatteren naar ext4.
- Formatteren vraagt de exacte schijfnaam en je wachtwoord. De systeemschijf, LVM, RAID en versleuteling zijn geblokkeerd.

## 0.3.1 (2026-12-14)
- Opgelost: SetOS startte niet op Debian (verkeerde PAM-module).

## 0.3.0 (2026-12-14)
- Shares (Samba): aanmaken, toegang per gebruiker, niet meer delen, persoonlijke mappen aan of uit (standaard uit).

## 0.2.0 (2026-12-14)
- Gebruikers: aanmaken, wachtwoord wijzigen, beheer aan of uit, verwijderen (persoonlijke map blijft).

## 0.1.0 (2026-12-14)
- Inloggen met het Linux-account, dashboard met echte gegevens, zijpaneel, .deb-pakket.
