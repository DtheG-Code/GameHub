# Game Hub

Eine Oberfläche für alle deine PC-Spiele und deine Xbox Series X. PC-Spiele starten direkt auf der Grafikkarte. Konsolenspiele kommen per Remote Play, dazu gibt es eigene Bildglättung und eine Maus- und Tastatursteuerung.

## Installieren

Lade **[GameHub-Setup.exe](https://github.com/DtheG-Code/GameHub/releases/latest/download/GameHub-Setup.exe)** und starte die Datei. Game Hub wird nur für dich installiert, ohne Administratorrechte, nach `%LOCALAPPDATA%\Programs\Game Hub` (änderbar), mit Eintrag im Startmenü und auf Wunsch auf dem Desktop und im Autostart. Danach hält es sich über die eingebauten Updates selbst aktuell.

- **Warnung von Windows:** Die Setup-Datei trägt kein gekauftes Herausgeber-Zertifikat. Windows zeigt deshalb beim ersten Start „Der Computer wurde durch Windows geschützt“. Mit „Weitere Informationen“ → „Trotzdem ausführen“ geht es weiter.
- **Virenalarm:** Weil das Zertifikat fehlt, stuft die automatische Erkennung von Windows Sicherheit einzelne Fassungen gelegentlich als verdächtig ein (Namen mit `!ml` am Ende, etwa `Bearfoos.B!ml` oder `Wacatac.B!ml`). Das ist eine Schätzung eines Lernmodells, kein Fund eines bekannten Schädlings. Jede Fassung wird vor dem Veröffentlichen mit Windows Sicherheit geprüft und nur ohne Befund herausgegeben; meldet dein PC trotzdem etwas, nimm die neueste Fassung. Der gesamte Quelltext liegt offen in diesem Repository.
- **Voraussetzungen:** Windows 10 oder 11 (64 Bit) und die WebView2-Laufzeit von Microsoft. Unter Windows 11 ist sie dabei; fehlt sie, sagt das Setup es am Ende und führt zum Download bei Microsoft.
- **Was drin ist:** nur das Programm. Keine Einstellungen, keine Spieleliste, keine Serveradresse und kein Konto. Wer mit dir spielen will, braucht zusätzlich eine Einladung von deinem Server (siehe „Freunde“).
- **Entfernen:** in Windows unter „Installierte Apps“ → Game Hub → Deinstallieren. Deine Daten bleiben liegen, außer du kreuzt „Auch meine Daten löschen“ an; dann verschwinden auch die Anmeldungen und der Geräteschlüssel für den Freunde-Server.
- **Ohne Fenster:** `GameHub-Setup.exe /S` installiert still (`/D=Ordner`, `--desktop`, `--autostart`), `Uninstall.exe --uninstall /S` entfernt still (`--purge` löscht auch die Daten).

## Bibliothek

Game Hub findet deine Spiele selbst, auf allen Laufwerken:

- **Launcher:** Steam, Xbox-App, Epic Games, Ubisoft Connect, GOG, Battle.net, EA, Rockstar und Riot.
- **Laufwerke:** Zusätzlich durchsucht es alle Festplatten nach Spielen ohne Launcher, etwa im Download-Ordner. Es erkennt sie an den Bausteinen, die Spiele mitbringen.
- **Von Hand:** Über das Plus in der Bibliothek fügst du ein einzelnes Programm oder einen Ordner hinzu, den es bei jeder Suche gründlich durchsieht.

Deinstallierte Spiele, die ein Launcher noch führt, lässt Game Hub weg.

| Bereich | Inhalt |
|---|---|
| Start | Weiterspielen, zuletzt gespielt, Favoriten, neu installiert |
| Bibliothek | Alle Spiele als Kacheln oder Liste. Suchen, sortieren nach Name, Spielzeit, Größe, zuletzt gespielt, neu installiert |
| Favoriten, Quellen, Sammlungen | Reiter über der Bibliothek. Sammlungen legst du am Spiel selbst an |
| Nicht installiert, Downloads | Reiter über der Bibliothek, siehe unten |
| Xbox Konsole | Remote Play von deiner Konsole, Cloud Gaming und deine Konsolen-Kacheln |
| Speicher | Je Laufwerk: frei, von Spielen belegt, die größten Spiele |
| Hotbar | Leiste über allen Fenstern, siehe unten |
| Einstellungen | Fenster und Start, Suche, Titelbilder, Stream |

Ein Klick auf ein Spiel zeigt rechts die Details: Spielzeit, zuletzt gespielt, Größe, Laufwerk, Ordner. Ein Doppelklick, die Eingabetaste oder der Knopf auf der Kachel startet es. Der Rechtsklick öffnet alles Weitere: Favorit, Sammlung, in die Hotbar legen, Ordner öffnen, Shopseite, Verknüpfung auf den Desktop, umbenennen, eigenes Titelbild, Startoptionen, als Administrator starten, ausblenden.

**Spielzeit:** Game Hub zählt, solange ein Programm aus dem Ordner eines Spiels läuft, egal von wo du es gestartet hast. Dafür muss Game Hub laufen, das Fenster darf im Infobereich liegen.

**Titelbilder:** Steam-Spiele bringen ihre Bilder mit. Für alle anderen ohne Bild, etwa von Ubisoft und Battle.net, sucht Game Hub nach jeder Suche von selbst im Netz: zuerst im Steam-Shop, sonst im Wikipedia-Artikel des Spiels. Dabei gehen nur die Namen dieser Spiele an Steam und Wikipedia. Was nicht zu finden war, wird zwei Wochen lang nicht erneut gefragt und zeigt weiter das Programmsymbol. Abschalten lässt sich das unter **Einstellungen → Bibliothek → Titelbilder von selbst suchen**; ein eigenes Bild wählst du per Rechtsklick auf das Spiel.

## Nicht installierte Spiele und Downloads

Unter **Bibliothek → Nicht installiert** stehen die Spiele, die dir gehören, aber nicht auf der Platte liegen. **Installieren** öffnet die Installation im jeweiligen Launcher; dort wählst du das Laufwerk. Die Suche findet sie ebenfalls.

| Quelle | Woher die Liste kommt | Fortschritt in Game Hub |
|---|---|---|
| Steam | Aus den Dateien von Steam auf deinem PC. Für die Namen fragt Game Hub einmalig bei Steam die Nummern deiner Bibliothek ab, ohne Anmeldung | Prozent, Tempo, Restzeit |
| Epic Games | Aus dem Katalog, den der Epic-Launcher auf deinem PC ablegt. Die Titelbilder kommen aus dem Netz | Prozent und Tempo, geschätzt am Wachsen des Ordners |
| Ubisoft Connect | Welche Produkte dir gehören, liest Game Hub aus den Dateien von Ubisoft Connect. Die Namen stammen aus einer mitgelieferten öffentlichen Liste; was dort fehlt, erscheint nicht. Der Knopf öffnet das Spiel in Ubisoft Connect | Keiner |
| Battle.net | Battle.net legt lokal nicht ab, was dir gehört. Gezeigt wird der Katalog von Battle.net; ob du ein Spiel installieren kannst, steht dort auf der Seite des Spiels | Keiner |
| Xbox | Xbox verrät lokal nicht, was dir gehört. Zuschaltbar ist der öffentliche Katalog des PC Game Pass: spielbar mit laufendem Abo | Keiner, den zeigt die Xbox-App |

Epic hat Ende 2026 einen neuen Launcher eingeführt, der pro Benutzer installiert wird und seine Daten unter `%LOCALAPPDATA%\com.epicgames.eglv2` führt. Game Hub liest beide: den alten (unter `C:\ProgramData\Epic`) und den neuen (installierte Spiele, Bibliothek, laufende Downloads). Die Anmeldedaten des Launchers fasst Game Hub nicht an.

Der Epic-Launcher löscht seinen Katalog zeitweise, solange er läuft. Game Hub merkt sich deshalb die zuletzt gelesene Epic-Liste.

Läuft ein Download, erscheint oben eine Anzeige mit Anzahl und Gesamttempo, auf der Kachel ein Balken und in den Details Größe und Restzeit. Das Herunterladen selbst machen weiterhin Steam und Epic. Ist ein Download fertig, rückt das Spiel von selbst in die Bibliothek.

Steam zählt deine Spielzeit selbst mit. Game Hub übernimmt sie, deshalb stehen bei Steam-Spielen von Anfang an Stunden und letzter Start.

Beides lässt sich unter **Einstellungen → Bibliothek** abschalten.

## Hotbar

Die Hotbar ist eine schmale Leiste über allen Fenstern, auch über Spielen im randlosen Fenster. Sie startet Spiele, Programme, Ordner und Internetadressen mit einem Klick und nimmt dem laufenden Programm nicht den Fokus weg. Du schaltest sie unter **Hotbar** ein.

| Einstellung | Möglichkeiten |
|---|---|
| Position | Oben, unten, links oder rechts |
| Einblenden | Am Rand (Mauszeiger stößt an den Bildschirmrand), immer oder nur per Tastenkürzel |
| In Vollbildspielen | Ob sie am Rand auch erscheint, während ein Spiel den ganzen Bildschirm belegt |
| Tastenkürzel | Vorgabe Strg + Alt + H, überall in Windows |
| Größe, Namen, Uhr | Nach Geschmack |

Den Inhalt stellst du daneben zusammen: Spiele aus der Bibliothek, Programme oder Dateien, Ordner, Internetadressen und Windows-Funktionen wie Bildschirmfoto oder Task-Manager. Die Reihenfolge änderst du durch Ziehen. Ein Rechtsklick auf die Leiste führt zurück zum Bearbeiten.

**Tasten in der Hotbar:**

- **Taste als Knopf:** Über **Hinzufügen → Taste oder Tastenkürzel** nimmt ein Knopf eine Taste oder Kombination auf, zum Beispiel Win + Alt + R, und drückt sie später im Programm, das gerade im Vordergrund ist. Fertig dabei sind Wiedergabe/Pause, nächster und vorheriger Titel, Ton aus, lauter, leiser.
- **Kürzel je Eintrag:** Das Tastatursymbol in jeder Zeile legt ein eigenes Kürzel fest, das diesen Eintrag von überall in Windows startet. Die Rücktaste entfernt es.
- **Welche Kürzel gehen:** Kombinationen mit Strg, Alt oder Win, außerdem Funktionstasten allein (außer F1, F2, F3 und F11, die Game Hub selbst braucht).

Solange die Hotbar an ist, bleibt Game Hub beim Schließen im Infobereich neben der Uhr. Soll sie nach dem Hochfahren bereitstehen, schalte unter **Einstellungen → Allgemein** den Start mit Windows ein.

## Freunde: Räume, Sprache und Bildschirm über deinen eigenen Server

Unter **Freunde** verbindet sich Game Hub mit einem Server, der dir gehört. Die Seite ist aufgebaut wie ein Chatprogramm: ganz links eine Leiste mit dem Server und Schnellzugriffen (Einladen, privater Raum, Lobby, Sicherheit, Mikrofon, Darstellung), daneben die Räume, in der Mitte der Chat, rechts Mitglieder und Lobbys.

- **Im Sprachraum** zeigt eine Bühne über dem Chat, wer da ist: Wer spricht, leuchtet grün; geteilte Bildschirme erscheinen groß darüber. Darunter liegen die Knöpfe für Mikrofon, Kopfhörer, Bildschirm und Auflegen. Ein Doppelklick auf einen Sprachraum tritt sofort bei.
- **Klick auf ein Mitglied** klappt seine Profilkarte auf; von dort geht es zu Lautstärke, Lobby-Einladung und den Geräten.
- **Suche im Raum** (oben rechts) hebt Treffer hervor. Das Symbol daneben blendet die Mitgliederliste aus.
- **Neue Nachrichten** in einem anderen Raum melden sich oben rechts als Karte und als Punkt am Raum; im Raum steht die Marke „Neu“ über der ersten ungelesenen.

- **Räume**: Textkanäle, Sprachkanäle und private Räume für ausgewählte Mitglieder. Öffentliche Räume legt der Besitzer an, private jedes Mitglied. Rechtsklick auf einen Raum öffnet sein Menü.
- **Chat**: Text, Symbole, Reaktionen, Bilder und GIFs (Knopf, Hineinziehen oder Einfügen aus der Zwischenablage, bis 10 MB), Videos und beliebige Dateien bis 5 GB (siehe unten). Eigene Nachrichten lassen sich löschen; der Besitzer kann jede löschen.
- **Deine GIFs**: eine eigene Sammlung auf diesem PC. Füg Dateien hinzu oder öffne ein Bild im Chat und wähl „Merken“. Eine Suche bei fremden Diensten gibt es absichtlich nicht.
- **Sprache**: In einem Sprachkanal „Sprache beitreten“. Unten links erscheinen Mikrofon, Taub schalten, Bildschirm teilen, Einstellungen und Auflegen. **Strg + Alt + M** schaltet das Mikrofon überall in Windows stumm, solange du im Sprachraum bist. Beim ersten Beitreten fragt Game Hub einmal, ob es das Mikrofon nutzen darf; zurücknehmen lässt sich das unter Einstellungen › Info. Blockiert Windows selbst das Mikrofon, führt ein Knopf direkt zur passenden Windows-Einstellung.
- **Videos**: Der Plus-Knopf, Hineinziehen und Einfügen nehmen auch Videos (MP4 oder WebM, bis 29 MB). Sie werden wie Bilder vor dem Hochladen auf deinem PC verschlüsselt; weil der Server je Anhang 10 MB annimmt, gehen sie in bis zu drei Teilen hinaus, dazu ein kleines Vorschaubild. Im Chat erscheint das Vorschaubild mit Länge und Größe; erst ein Klick lädt das Video und spielt es ab. Was sich in Game Hub nicht abspielen lässt (etwa HEVC) oder größer ist, geht als Datei zum Herunterladen hinaus. Löschen entfernt alle Teile vom Server.
- **Dateien bis 5 GB**: Derselbe Plus-Knopf (oder Hineinziehen, Einfügen) nimmt jede Datei. Sie geht in Stücken von 8 MB hinaus; jedes Stück wird vorher auf deinem PC verschlüsselt (AES-256-GCM, ein eigener Schlüssel je Datei, der nur in der verschlüsselten Nachricht steht). Der Server sieht weder Inhalt noch Name noch Art. Über dem Eingabefeld läuft eine Zeile mit Prozent, Tempo und Restzeit; währenddessen kannst du weiterschreiben und den Raum wechseln, „✕“ bricht ab. Ziehst du eine Datei hinein oder fügst sie ein, fragt Game Hub vor dem Senden einmal nach, damit nichts versehentlich hinausgeht. Im Chat erscheint eine Karte mit Name und Größe. Erst ein Klick auf den Pfeil lädt herunter: Du wählst den Speicherort, die Datei wird Stück für Stück direkt auf die Platte geschrieben (nicht in den Arbeitsspeicher) und dabei geprüft; ist ein Stück verändert oder fehlt eines, bricht der Download ab und es bleibt nichts liegen. Gespeicherte Dateien tragen wie bei einem Browser den Vermerk „aus dem Internet“, damit Windows vor dem Ausführen warnt. Game Hub öffnet oder startet empfangene Dateien nie von selbst; öffne nur, was du von der Person erwartest. Dateien bleiben auf dem Server 30 Tage (einstellbar), danach steht auf der Karte „nicht mehr vorhanden“; Löschen der Nachricht entfernt die Datei sofort. Ordner gehen nicht, pack sie vorher in ein Archiv. Bricht die Verbindung kurz ab, versucht Game Hub das Stück erneut; nach einem Neustart von Game Hub fängt ein Upload von vorn an. Braucht den Server ab Fassung 4.
- **Kamera**: Der Kamera-Knopf im Sprachraum schaltet dein Bild ein und aus. Beim ersten Mal fragt Game Hub einmal, ob es die Kamera nutzen darf (zurücknehmbar unter Einstellungen › Info). Die Kamera läuft nie von selbst: Sie ist bei jedem Beitreten aus und geht beim Verlassen aus. Dein Bild geht wie der Ton verschlüsselt direkt an die anderen im Raum, nicht über den Server. Deine eigene Vorschau ist gespiegelt (abschaltbar), die anderen sehen dich richtig herum. Die Stecknadel auf einer Kamerakachel hebt sie groß hervor, das Vollbild-Symbol füllt den Bildschirm. Welche Kamera benutzt wird, stellst du unter  Windows fragt, welcher Bildschirm oder welches Fenster. Die anderen im Sprachraum sehen eine Kachel über dem Chat; ein Klick auf das Vollbild-Symbol macht sie groß. Der Ton des geteilten Bildschirms wird nicht übertragen.
- **Profil**: Bild oder animiertes GIF, Status, ein Satz über dich, Farbe deines Namens.
- **Darstellung**: bewegte Hintergründe (Polarlicht, Sterne, Raster, Glut) oder eine eigene Datei (Bild, GIF, Video), Abdunklung, Akzentfarbe, kompakte Nachrichten, Töne.
- **Lobbys**: Lobby erstellen, Freunde einladen, „Bereit“ melden. Mit **Alle starten** fragt Game Hub bei jedem kurz nach und startet das Spiel.
- **Abgleich** zwischen deinen eigenen PCs: Favoriten, Sammlungen, Ausgeblendetes, eigene Namen, Spielzeit.

- **Profilkarte beim Zeigen**: Bleibt der Mauszeiger auf einem Profilbild oder Namen, klappt die Karte auf: Banner, Status, Abzeichen, Rollen, laufendes Spiel, zuletzt gespielt, Mitglied seit.
- **Profil gestalten**: Profilbild und Banner (auch animiert, bis 10 MB), zwei Farben für Name und Karte, bewegter Rahmen um das Profilbild, Effekt auf der Karte, Emoji vor dem Status, Pronomen. Beim Bearbeiten siehst du rechts die Vorschau.
- **Rollen und Rechte**: Der Besitzer legt Rollen an (Name, Farbe) und gibt damit einzelne Rechte weiter: einladen, Räume verwalten, Nachrichten löschen, Mitglieder entfernen.
- **Musik-Jam**: Im Sprachraum legt einer Musik auf und alle hören dasselbe zur selben Zeit. Quelle sind eigene Musikdateien mit Warteschlange oder der Ton des PCs (im Windows-Dialog „Gesamter Bildschirm“ wählen und „Systemaudio teilen“ anhaken). Übertragen wird direkt zwischen den PCs als eigene Spur: Opus, Stereo, 48 kHz, bis 510 kbit/s. Das ist sehr hohe Qualität, aber nicht verlustfrei.
- **Freunde überall**: In der Kopfzeile steht, wer online ist. Die Startseite zeigt, was Freunde gerade spielen, mit „Auch spielen“ und „Dazukommen“. An Spielekacheln und in den Spieldetails erscheinen Freunde, die das Spiel gerade spielen oder zuletzt gespielt haben. Kommt jemand online oder startet ein Spiel, meldet sich oben rechts eine Karte.
- **Verlauf**: Nachrichten bleiben verschlüsselt auf dem Server und werden beim Hochscrollen nachgeladen, bis zur Obergrenze je Raum (Vorgabe 64 MB, einstellbar mit `GAMEHUB_HISTORY_MB`).

Was Freunde von dir sehen: was du gerade spielst, und, solange du es im Profil nicht abschaltest, deine zuletzt gespielten Spiele.

Noch nicht enthalten: LAN-Spiele übers Internet und Couch-Koop übers Internet.

### So ist alles gesichert

- **Verbindung an deinen Server gebunden.** Der Server erzeugt ein eigenes Zertifikat. Jede Einladung nennt dessen Fingerabdruck, und Game Hub nimmt nur genau dieses Zertifikat an (TLS 1.2 und 1.3).
- **Kein Passwort.** Jedes Gerät hat zwei Schlüssel im Schlüsselspeicher von Windows, als nicht auslesbar angelegt: einen zum Anmelden und Unterschreiben, einen zum Auspacken von Raumschlüsseln.
- **Ende-zu-Ende verschlüsselt.** Jeder Raum hat einen eigenen Schlüssel (AES-256-GCM), den der Server nicht kennt. Er wird für jedes Gerät einzeln verpackt (ECDH auf P-256). Nachrichten und Bilder werden auf deinem PC verschlüsselt und vom Gerät unterschrieben; auf dem Server liegt nur Chiffrat. Alles stammt aus dem Browser und aus Windows, nichts ist selbst erfunden.
- **Sprache und Bildschirm laufen direkt zwischen den PCs** (WebRTC, verschlüsselt mit DTLS-SRTP). Der Server vermittelt nur den Verbindungsaufbau, und auch der ist mit dem Raumschlüssel verschlüsselt und unterschrieben. So kann niemand dazwischen die Prüfsummen der Verbindung austauschen.
- **Neue Geräte brauchen eine Bestätigung.** Ein weiteres Gerät eines Mitglieds bekommt Raumschlüssel erst, wenn ein schon bekanntes Gerät desselben Mitglieds es unterschrieben hat. Beide Geräte zeigen dazu denselben achtstelligen Code. So kann auch ein manipulierter Server kein Gerät unterschieben.
- **Wer geht, liest nicht weiter.** Wird ein Mitglied oder Gerät entfernt, bekommen die Räume neue Schlüssel.
- **Nur mit Einladung.** Einladungen gelten einmal und laufen ab; der Server speichert sie nur als Prüfsumme.

Die Grenzen, ehrlich:

- Der Server sieht, wer Mitglied ist, wer wann online ist, wer in welchem Raum schreibt und wie groß Nachrichten sind. Profil (Name, Bild, Status) liegt unverschlüsselt dort.
- Wer Mitglied wird, bestimmt der Server über Einladungen. Das erste Gerät eines neuen Mitglieds gilt beim ersten Sehen als bekannt. Wer ganz sicher gehen will, vergleicht die Geräte-Codes einmal über einen anderen Weg (unter **Sicherheit und Geräte**).
- Neue Schlüssel gibt es beim Entfernen von Mitgliedern oder Geräten, nicht bei jeder Nachricht. Wer einen Raumschlüssel einmal hatte, kann die Nachrichten aus dieser Zeit weiter lesen.
- Ein neues Mitglied kann erst lesen, wenn ein anderes Mitglied online ist und ihm die Schlüssel verpackt. Das geschieht von selbst.
- Sprache braucht eine direkte Verbindung zwischen den PCs. Bei manchen Anschlüssen (strenge Router, Mobilfunk) klappt das nicht; dann braucht der Server zusätzlich ein Relais (TURN, zum Beispiel coturn), das noch nicht eingerichtet ist. In einem Sprachraum sind höchstens acht Personen, weil jeder an jeden sendet.

### Server einrichten (Linux)

Der Server ist eine einzige Datei und braucht nur Node.js ab Version 18 und `openssl`.

1. Ordner `server/` auf den Server kopieren.
2. `sudo ./install.sh https://ADRESSE:8443` ausführen. ADRESSE ist die Domain oder feste IP, unter der der Server von außen erreichbar ist.
3. Den Port an der Firewall freigeben, TCP für alles und UDP für den Aufbau von Sprachverbindungen: `sudo ufw allow 8443/tcp` und `sudo ufw allow 8443/udp`.
4. Das Skript zeigt am Ende die **Einladung für den Besitzer**. In Game Hub unter Freunde einfügen, Namen wählen, beitreten.

Das Skript legt einen eigenen Benutzer `gamehub` ohne Anmeldung an, das Programm nach `/opt/gamehub-server`, die Daten nach `/var/lib/gamehub` und startet den Dienst `gamehub` abgeschottet vom restlichen System. Eine neue Besitzer-Einladung gibt es mit `sudo systemctl kill -s USR2 gamehub` und danach `sudo journalctl -u gamehub -n 8 -o cat`; sie ersetzt eine noch offene.

Einstellungen des Dienstes (Umgebungsvariablen): `GAMEHUB_BLOB_MB` begrenzt den Platz für Anhänge (Vorgabe 2048), `GAMEHUB_FILES_GB` den Platz für alle großen Dateien zusammen (Vorgabe 50), `GAMEHUB_FILES_USER_GB` den Anteil eines Mitglieds (Vorgabe 20), `GAMEHUB_FILES_DAYS` die Tage, nach denen eine Datei verschwindet (Vorgabe 30; 0 heißt: bis die Nachricht gelöscht wird). Unabhängig davon nimmt der Server keine Datei an, nach der weniger als 2 GB auf der Platte frei wären; unfertige Uploads ohne neues Stück seit zwei Stunden räumt er weg. `GAMEHUB_STUN=off` schaltet die eingebaute Adressauskunft ab, `GAMEHUB_TURN_URLS` und `GAMEHUB_TURN_SECRET` tragen ein Relais ein (coturn mit `use-auth-secret`).

In `/var/lib/gamehub` liegen: `state.json` (Mitglieder, öffentliche Schlüssel, Räume, verpackte Raumschlüssel, Abgleich), `rooms/` (Verlauf als Chiffrat, höchstens 2000 Nachrichten je Raum), `blobs/` (verschlüsselte Bilder und Videos), `files/` (verschlüsselte große Dateien, je Datei eine), `avatars/` (Profilbilder), `cert.pem` und `key.pem`. Wird das Zertifikat ersetzt, brauchen alle Geräte eine neue Einladung: diese beiden Dateien also mitsichern.

Freunde lädst du im Server-Menü (drei Punkte oben links) mit **Freund einladen** ein. Einen weiteren eigenen PC meldest du dort mit **Weiteres eigenes Gerät** an und bestätigst ihn danach auf dem ersten PC.

## Updates

Game Hub fragt kurz nach dem Start und dann alle sechs Stunden bei GitHub nach einer neuen Fassung (abschaltbar unter **Einstellungen → Info**). Gibt es eine, erscheint ein Fenster mit den Neuerungen. Erst nach deinem Klick wird das Paket geladen, an seiner Unterschrift geprüft, eingespielt und Game Hub neu gestartet. Deine Daten im Ordner `data` bleiben unberührt.

Ein Paket wird nur angenommen, wenn seine Unterschrift zum im Programm eingebauten öffentlichen Schlüssel passt. Der geheime Schlüssel liegt nur auf dem PC des Herausgebers im Schlüsselspeicher von Windows. Selbst wer das GitHub-Konto übernimmt, kann so kein fremdes Programm unterschieben.

Eine neue Fassung veröffentlichen: `.\release.ps1 -Notes "Was neu ist"`. Das Skript baut, packt, unterschreibt und legt die Veröffentlichung bei GitHub an. Es baut dabei auch `GameHub-Setup.exe` (Quelltext in `setup\`), in der dasselbe unterschriebene Paket steckt, und hängt sie an die Veröffentlichung. Vorher prüft Windows Sicherheit Paket und Setup; bei einem Befund bricht das Skript ab und veröffentlicht nichts (dann noch einmal laufen lassen; bleibt der Befund, die Datei bei Microsoft als Fehlalarm einreichen).

## Fenster, Infobereich und Tastenkürzel

- **Strg + Alt + G** holt Game Hub nach vorn oder legt es weg, überall in Windows. Beide Kürzel lassen sich ändern.
- **F11** wechselt zwischen Vollbild und Fenster.
- Das Symbol im Infobereich öffnet Game Hub, schaltet die Hotbar und startet die zuletzt gespielten Spiele.
- Beim Start eines Spiels minimiert sich Game Hub und kommt danach zurück. Beides ist einstellbar.
- Der Knopf oben rechts beendet Game Hub oder versetzt den PC nach Rückfrage in den Ruhezustand, startet ihn neu oder fährt ihn herunter.

## Xbox Konsole: erster Start

1. Auf der Series X: **Einstellungen → Geräte & Verbindungen → Remotefunktionen** einschalten.
2. Im Spiel die Kamera-Empfindlichkeit hoch und die Totzone klein einstellen.
3. **Game Hub** (Verknüpfung in diesem Ordner) öffnen und unter **Xbox Konsole** auf **Remote Play starten** oder eine Spielkachel klicken. **Cloud Gaming** auf derselben Seite braucht keine Konsole: Das Spiel läuft auf den Servern von Xbox; was verfügbar ist, hängt von deinem Abo und vom Spiel ab.
4. Auf der Xbox-Seite mit deinem Microsoft-Konto anmelden, die Konsole auswählen und das Spiel dort starten.
5. Ins Bild klicken, um mit Maus und Tastatur zu spielen.

## Tasten im Stream

| Taste | Wirkung |
|---|---|
| F1 | Schnellmenü: Glättung, Schärfe, Mausregler, Tastensymbole, Messwerte |
| F2 | Tastensymbole ansehen und nachlernen |
| F3 | Knöpfe für Menüs im Spiel: Pause-Menü, Karte, Handy und mehr |
| Feststelltaste | Steuerung wechseln: Zu Fuß / Fahren |
| Esc | Maus freigeben |
| F11 | Vollbild an/aus |
| Ansicht + Menü 1,5 s halten (Controller) | Zurück zu Game Hub |

Solange die Maus frei ist, stehen **Menü**, **Knöpfe** und **Tastensymbole** auch als Schaltflächen unten rechts im Bild. Esc gibt die Maus frei.

Die Belegung änderst du in Game Hub unter **Einstellungen → Stream: Tasten**.

## Knöpfe für Menüs im Spiel (F3)

F3 blendet oben eine Leiste ein und gibt die Maus frei. Ein Klick auf einen Knopf drückt die passende Controller-Taste, schließt die Leiste und fängt die Maus wieder. Statt zu klicken, kannst du auch die Ziffer vor dem Knopf drücken. Hinter jedem Namen steht die Taste, die im Spiel dasselbe auslöst.

| Knopf | Controller-Taste |
|---|---|
| Pause-Menü | Menü |
| Karte | Ansicht |
| Handy | Steuerkreuz hoch |
| Ziel zeigen | Steuerkreuz runter |
| Schnellnavigation | Steuerkreuz runter, eine Sekunde gehalten |
| Partner-Menü | Steuerkreuz rechts, eine Sekunde gehalten |
| Xbox-Menü | Xbox-Taste |

Die Vorgabe folgt der Belegung von GTA VI. Unter **Bearbeiten** entfernst du Knöpfe und legst eigene an, mit Name, Controller-Taste und Art des Drucks (antippen, halten, gedrückt lassen bis zum nächsten Mausklick). **Anheften** lässt die Leiste beim Spielen als Spickzettel stehen.

## Fahren von selbst erkennen

Die App kann am Bild erkennen, ob du fährst, und die Tasten selbst umstellen. Dafür muss sie einmal sehen, wie das Spiel in beiden Fällen aussieht:

1. Steig in ein Fahrzeug, drück die **Feststelltaste** und fahr ein paar Sekunden. Die App meldet „Fahren gemerkt“.
2. Steig aus, drück die **Feststelltaste** noch einmal und lauf ein paar Sekunden. Die App meldet, dass sie ab jetzt selbst umstellt.

Sie merkt sich dabei feste Anzeigen am Bildrand, etwa die Form der Minikarte, und was davon nur beim Fahren oder nur zu Fuß zu sehen ist. Das gilt je Spiel und bleibt gespeichert. Stellt sie einmal falsch oder gar nicht um, drück die Feststelltaste: Daraus lernt sie nach. Im Schnellmenü (F1) unter **Zu Fuß und Fahren** schaltest du die Erkennung ab oder lässt sie neu lernen.

Eine Taste, die du beim Umstellen gerade hältst, gilt sofort in der neuen Belegung: Wer beim Einsteigen schon W hält, gibt Gas.

## Tastensymbole im Spielbild

Konsolenspiele zeigen Controller-Symbole, zum Beispiel ein A. Die App ersetzt sie im Bild durch die Taste, die du dafür drücken musst.

**Von selbst:** Die App sucht laufend nach A, B, X, Y, LB, RB, LT und RT. Steht ein solches Symbol etwa eine Sekunde ruhig im Bild, lernt sie sein genaues Aussehen und ersetzt es ab dann überall, auch wenn es sich bewegt. Im Schnellmenü (F1) lässt sich das abschalten.

**Von Hand (F2):** Für alles, was die App nicht selbst findet (Sticks, Steuerkreuz, sehr kleine oder ungewöhnlich gezeichnete Symbole):

1. Im Spiel eine Stelle aufrufen, an der das Symbol zu sehen ist, und **F2** drücken.
2. Im Standbild einen engen Rahmen um das Symbol ziehen. Die Lupe hilft beim Zielen.
3. Die Controller-Taste wählen.

In der Liste rechts stehen alle gelernten Symbole. Hat die App etwas falsch erkannt, klick dort auf ✕: Das Symbol wird dann nicht mehr ersetzt und auch nicht erneut gelernt.

Die Symbole gelten für die Kachel, über die du gestartet hast (zum Beispiel GTA VI). Wechselst du mit der Feststelltaste zwischen Zu Fuß und Fahren, ändern sich die Tasten im Bild mit.

## Bildformat und Bildfehler

Die Konsole liefert immer ein Bild im Format 16:9. Im Schnellmenü (F1) oder in den Einstellungen von Game Hub wählst du, wie es auf einem breiteren Bildschirm erscheint:

| Bildformat | Wirkung auf 3440×1440 |
|---|---|
| Original | Ganzes Bild, unverzerrt, schwarze Ränder links und rechts |
| Füllen | Füllt den Bildschirm, oben und unten fehlen je etwa 13 % |
| Strecken | Füllt den Bildschirm ohne Beschnitt, das Bild ist 34 % breiter gezogen |

Zeigt die Bildglättung verzerrte Stellen, stell **Bei Bildfehlern** auf **Vorsichtig**. Dann zeigt die App an unsicheren Stellen das Originalbild; dort ruckelt es leicht, statt zu verzerren.

## Bedienung von Game Hub

| Tastatur | Controller | Wirkung |
|---|---|---|
| Pfeiltasten | Stick oder Steuerkreuz | Bewegen |
| Eingabe | A | Spiel starten, sonst auswählen |
| F | X | Favorit an oder aus |
| M oder Rechtsklick | Y | Menü zum Spiel |
| Esc | B | Zurück |
| Strg + F oder einfach lostippen | | Suchen |
| Entf | | Spiel ausblenden |
| | LB / RB | Bereich wechseln |
| | Menü-Taste | Einstellungen |

## Grenzen

- Konsolenspiele berechnet weiterhin die Series X. Die Glättung macht das Bild flüssiger, die Steuerung reagiert dadurch etwa 25 bis 35 ms später.
- Maus und Tastatur werden in Controller-Eingaben umgewandelt. Nur im Story-Modus nutzen: In Online-Spielen wie GTA Online kann das als Regelverstoß gelten.
- Die automatische Erkennung findet Symbole in üblichen Schriften. Sehr kleine Beschriftungen (unter etwa 10 Bildpunkten), sehr schmale Schriften und Symbole ohne umgebende Taste findet sie nicht; die lernst du mit F2.
- Symbole, die sich fast gleichen, kann die App verwechseln, zum Beispiel RB und RS oder B und 8.
- Die Fahr-Erkennung braucht eine feste Anzeige, die sich zwischen Fahren und Zu Fuß unterscheidet. Zeigt das Spiel keine oder blendet es alle Anzeigen aus, meldet die App das, und du wechselst weiter mit der Feststelltaste. Nach dem Ein- oder Aussteigen dauert das Umstellen etwa eine Sekunde.
- Die Knöpfe der Leiste drücken Controller-Tasten. Belegt ein Spiel sie anders als GTA VI, passt du die Leiste unter Bearbeiten an.
- Die Suche auf den Laufwerken erkennt Spiele an typischen Bausteinen. Ein Spiel ohne diese Bausteine findet sie nicht, dann fügst du es von Hand hinzu. Was fälschlich auftaucht, blendest du aus.
- Die Hotbar liegt über Fenstern und randlosen Spielen. Über einem Spiel im exklusiven Vollbild kann Windows sie nicht zeigen.
- Spielzeit von vor dem Umstieg kennt Game Hub nicht, es zählt ab jetzt.
- Ändert Microsoft die Remote-Play-Seite, kann eine Anpassung nötig werden.

## Aufbau

- `server/` Server für Freunde, Lobbys und Abgleich (Node.js, läuft auf dem eigenen Linux-Server)
- `src/` Programm (C#), `web/launcher/` Oberfläche, `web/hotbar/` Hotbar, `web/stream/` Glättung, Steuerung und Tastensymbole, `web/test/` Testbild
- `build.ps1` baut alles neu nach `app/`
- `data/` enthält Einstellungen (`settings.json`), deine Angaben zu den Spielen samt Spielzeit (`library.json`) und deine Xbox-Anmeldung. Diesen Ordner nicht weitergeben.
- `data/diagnose.log` protokolliert für die Fehlersuche, was im Stream-Fenster passiert: Adressen ohne Parameter, erkannte Bildgröße, gedrückte F-Tasten. Keine Inhalte, keine Anmeldedaten.
