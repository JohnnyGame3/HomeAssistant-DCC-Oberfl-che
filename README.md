# DCC-Oberfläche für Home Assistant

Lovelace-Karten für eine selbst gebaute DCC-Zentrale (ESP32-S3) für die Gartenbahn (LGB, Spur G).
Fahren, Weichen und Signale schalten und Decoder programmieren, alles über MQTT.

| Karte | Typ | Zweck |
|Die Firmware und der Schaltplan stehen im Repository der Zentrale: [LGB-DCC-Zentrale](https://github.com/johnnygame3/LGB-DCC-Zentrale). Der Lokdecoder liegt unter [LGB-DCC-Lok-Decoder](https://github.com/JohnnyGame3/LGB-DCC-Lok-Decoder).

## So sieht es aus

Fahrpult mit zwei Loks (Querformat) und mit einer Lok (Handy):

<img src="https://raw.githubusercontent.com/JohnnyGame3/HomeAssistant-DCC-Oberfl-che/main/docs/bilder/lok-quer.png" alt="Fahrpult im Querformat" width="640"> <img src="https://raw.githubusercontent.com/JohnnyGame3/HomeAssistant-DCC-Oberfl-che/main/docs/bilder/lok-hoch.png" alt="Fahrpult auf dem Handy" width="220">

Gleisplan mit schaltbaren Weichen und Signalen:

<img src="https://raw.githubusercontent.com/JohnnyGame3/HomeAssistant-DCC-Oberfl-che/main/docs/bilder/gleisplan.png" alt="Gleisplan" width="860">

| Automatik | Einstellungen |
|---|---|
| <img src="https://raw.githubusercontent.com/JohnnyGame3/HomeAssistant-DCC-Oberfl-che/main/docs/bilder/automatik.png" alt="Automatik" width="430"> | <img src="https://raw.githubusercontent.com/JohnnyGame3/HomeAssistant-DCC-Oberfl-che/main/docs/bilder/einstellungen.png" alt="Einstellungen" width="300"> |
| **Weichen** | **CV-Programmierung** |
| <img src="https://raw.githubusercontent.com/JohnnyGame3/HomeAssistant-DCC-Oberfl-che/main/docs/bilder/weichen.png" alt="Weichen und Signale" width="430"> | <img src="https://raw.githubusercontent.com/JohnnyGame3/HomeAssistant-DCC-Oberfl-che/main/docs/bilder/cv.png" alt="CV-Programmierung" width="430"> |

**Lok-Bilder zur Auswahl**, Farbe frei wählbar (Lok bearbeiten → Lok-Bild). Gespeichert werden nur Art und Farbe, keine Bilddatei:

<img src="https://raw.githubusercontent.com/JohnnyGame3/HomeAssistant-DCC-Oberfl-che/main/docs/bilder/lok-schemata.png" alt="Sechs Lok-Schemata" width="860">

<sub>Die Bilder zeigen die Karten mit Beispieldaten im dunklen Design.</sub>

## Inhaltsverzeichnis

- [Voraussetzungen](#voraussetzungen)
- [Installation](#installation)
- [Lok-Karte](#lok-karte)
- [Gleisplan-Karte](#gleisplan-karte)
- [CV-Karte](#cv-karte)
- [Weichen-Karte](#weichen-karte)
- [Automatik-Karte](#automatik-karte)
- [Einstellungen-Karte](#einstellungen-karte)
- [MQTT-Topics](#mqtt-topics)
- [Fehlersuche](#fehlersuche)
- [Zugehörige Projekte](#zugehörige-projekte)

## Voraussetzungen

- Home Assistant mit eingerichteter **MQTT-Integration** (z. B. Mosquitto)
- DCC-Zentrale mit passender Firmware
- WLAN, in dem Zentrale und Broker erreichbar sind

## Installation

1. Ab Home Assistant 2026.11: **Einstellungen → Marketplace → Aus Link hinzufügen**, URL dieses Repositorys eintragen, Typ **Dashboard**.
2. Installieren und den Browser bzw. die App neu laden.
3. Ein neues Dashboard anlegen. Als Vorlage dient [`Ansicht.yaml`](Ansicht.yaml).

Jede Karte sollte in einer Ansicht vom Typ **Panel** liegen:

```yaml
title: Modellbahn
views:
  - title: Fahrpult
    path: fahrpult
    icon: mdi:train
    type: panel
    cards:
      - type: custom:dcc-lok-karte
  - title: Gleisplan
    path: gleisplan
    icon: mdi:map
    type: panel
    cards:
      - type: custom:dcc-gleisplan-karte
  - title: CV-Tool
    path: cv-tool
    icon: mdi:cog
    type: panel
    cards:
      - type: custom:dcc-cv-karte
  - title: Automatik
    path: automatik
    icon: mdi:play-circle-outline
    type: panel
    cards:
      - type: custom:dcc-automatik-karte
  - title: Einstellungen
    path: einstellungen
    icon: mdi:cog-outline
    type: panel
    cards:
      - type: custom:dcc-einstellungen-karte
```

### Optionen

| Option | Karten | Standard | Bedeutung |
|---|---|---|---|
| `basis` | alle | `dcc` | MQTT-Topic-Basis (die Firmware verwendet `dcc`) |
| `status_entity` | alle | `sensor.dcc_zentrale_status` | Status-Sensor der Zentrale |
| `farbe` | Lok-Karte | Theme-Farbe | Akzentfarbe |
| `breit_ab` | Lok-Karte | `680` | Breite in Pixeln, ab der zwei Loks nebeneinander erscheinen |

## Lok-Karte

- Hochformat zeigt eine Lok, Querformat zwei (Control I und II).
- Links die Funktionstasten, in der Mitte der Fahrregler, rechts die Stufentasten.
- Die Verknüpfungstaste (Kette) steuert Geschwindigkeit, Richtung und STOP beider Loks gemeinsam.
- Loks lassen sich anlegen, bearbeiten und löschen, auch bei ausgeschalteter Zentrale.
- Je Lok sind Funktionen **F0–F68** mit Name und Symbol möglich, als Schalter oder Taster (z. B. Pfeife).

Die Karte legt die Geräte per MQTT-Discovery an. Die Lok-Konfiguration liegt als „retained“ Nachricht im Broker.

## Gleisplan-Karte

- Gleisplan aus LGB-Teilen zusammensetzen: Geraden, Bögen (R1, R2, R3, R5) und Weichen (R1, R3).
- Weichen mit DCC-Adresse versehen und per Klick schalten.
- Signale: Hauptsignal mit 1 oder 2 Flügeln, Vorsignal, Lichtsignal.

| Adresse | Ausgang |
|---|---|
| 1–2044 | DCC-Zubehördecoder am Gleis |
| frei wählbar (Start: 129–132) | bis zu 8 Weichen direkt an der Zentrale, siehe Einstellungen |

Der Plan wird unter `dcc/gleisplan` im Broker gespeichert.

## CV-Karte

Zwei Betriebsarten:

- **Betrieb (POM):** Befehle gehen über das Hauptgleis an die Adresse der Lok. Es gibt keine Quittung.
- **Programmiergleis (Service-Mode):** ohne Adresse. **Lesen** und Schreibbestätigung brauchen das Programmiergleis mit Strommessung (L298N) an der Zentrale.

> ⚠️ Ist in der Firmware kein Programmiergleis aktiviert, gehen Service-Befehle über das **Hauptgleis**. Dann darf nur **eine** Lok auf der Anlage stehen.

Profile: „Eigener ESP32-Decoder“ und „Allgemein (NMRA)“, dazu eine freie CV. Kurze Adresse (CV1) und lange Adresse (CV17, CV18, CV29) werden in der richtigen Reihenfolge geschrieben.

### CVs des eigenen Decoders

| CV | Bedeutung | Standard |
|---|---|---|
| 1 | Kurze Adresse | 61 |
| 2 | Anfahrspannung | 140 |
| 3 / 4 | Anfahr- / Bremsverzögerung | 5 / 5 |
| 5 / 6 | Höchst- / Mittengeschwindigkeit | 255 / 0 (automatisch) |
| 8 | Wert 8 = Werkseinstellung | |
| 9 | Motor-PWM-Frequenz | 200 |
| 11 | Signalverlust-Zeit in Sekunden | 2 |
| 17 / 18 | Lange Adresse | 192 / 0 |
| 29 | Konfiguration (Richtung, Fahrstufen, Analog, lange Adresse). Für 14 Fahrstufen: Bit 1 aus (Wert 4), in der Lok-Karte ebenfalls 14 wählen | 6 |
| 50–55 | Servos (Positionen, Tempo, Abschaltzeit) | siehe Karte |
| 60 | Funk: 0 = aus, 1 = zusätzlich zum Gleis, 2 = auch ohne DCC | 0 |
| 61 | Funkkanal 1–13, wie in der Zentrale (wirkt nach Neustart) | 1 |
| 70–79 | Funktion je Ausgang | siehe unten |
| 99 | Wert 42 = Firmware-Update per WLAN | |

### Ausgänge zuordnen

Im Profil „Eigener ESP32-Decoder“ gibt es die Gruppe **Ausgänge**. Je Ausgang Funktion (F0–F28 oder unbenutzt) und Richtung wählen, dann **Senden**. Die Karte rechnet den CV-Wert selbst aus (Funktion, +32 nur vorwärts, +64 nur rückwärts, 255 unbenutzt).

| CV | 70 | 71 | 72 | 73 | 74 | 75 | 76 | 77 | 78 | 79 |
|---|---|---|---|---|---|---|---|---|---|---|
| Ausgang | LV | LH | LZ | ZF1 | ZF2 | ZF3 | ZF4 | GP8 | GP9 | GP10 |
| Standard | 32 | 64 | 0 | 1 | 2 | 3 | 255 | 255 | 255 | 255 |

Bei Loks mit Servos ist der Standard für CV74/75 = 255 und für CV78/79 = 2/3. Die Karte zeigt die allgemeinen Standardwerte, nicht den aktuellen Stand der Lok (außer nach „Lesen“ oder eigenem Schreiben). Die Decoder-Firmware muss Version 1.1 (CV7 = 11) oder neuer sein.

### Funk einstellen

Gruppe **Funk**: CV60 wählt die Betriebsart, CV61 den Kanal. Zusätzlich muss in der Zentrale „Funk an Decoder“ eingeschaltet sein.

## Weichen-Karte

```yaml
type: custom:dcc-weichen-karte
```

Weichen und Signale anlegen, ändern, löschen und schalten. Die Liste liegt in der Zentrale und gilt auch für die
Handyseite und die Steuereinheit. Einträge, deren Name mit `Signal` beginnt, zeigen Halt / Fahrt. Der Gleisplan zeigt
dieselbe Liste beim Bearbeiten links: dort anlegen, ändern, löschen und per Antippen in den Plan setzen.

## Automatik-Karte

```yaml
type: custom:dcc-automatik-karte
```

Abläufe zusammenstellen, kopieren, starten, pausieren und stoppen. Abschnitte lassen sich wiederholen und Wartezeiten zufällig wählen. Ausgeführt werden sie in der Zentrale (passende Firmware nötig). Schritte lassen sich am Griff ≡ oder mit den Pfeilen umsortieren, jede Schrittart hat eine eigene Farbe. Eine Lok fährt, bis "Lok anhalten", eine Rampe auf 0 % oder die eingestellte Dauer sie stoppt.

Während ein Ablauf läuft, zeigt die Gleisplan-Karte "Jetzt" und "Danach" mit Pause und Stop, und die nächste Weiche bzw. das nächste Signal blinkt.

Die Decoder-Verzögerung (CV3/CV4) wirkt zusätzlich zur Rampe.

### HA-Sensoren und eigene Auslöser

"Auf Sensor warten" kann Fenstersensoren sowie eigene Auslöser aus jeder Entität nutzen (z. B. Taster einer Fernbedienung). Bei `event.`-Entitäten zählt der `event_type`, sonst der Zustand. Die Auslöser speichert HA je Benutzer.

Diese Automation leitet alle in Abläufen verwendeten Entitäten weiter. Nur den Namen des Sensors "Automatik liste" eintragen:

```yaml
alias: DCC Sensoren weiterleiten
mode: queued
max: 20
triggers:
  - trigger: event
    event_type: state_changed
conditions:
  - condition: template
    value_template: >
      {% set d = trigger.event.data %}
      {% set liste = state_attr('sensor.DEINE_AUTOMATIK_LISTE', 'liste') or [] %}
      {% set genutzt = liste | map(attribute='schritte') | sum(start=[]) | selectattr('t', 'eq', 'sensor') | map(attribute='e') | list %}
      {{ d.entity_id in genutzt and d.old_state is not none and d.new_state is not none and d.old_state.state != d.new_state.state }}
actions:
  - action: mqtt.publish
    data:
      topic: "dcc/sensor/{{ trigger.event.data.entity_id }}"
      payload: >
        {% set n = trigger.event.data.new_state %}
        {{ n.attributes.event_type if n.entity_id.startswith('event.') else n.state }}
```

Funksensoren melden verzögert und erfassen eine schnelle Durchfahrt eventuell nicht. Vor dem Einsatz mit langsamer Fahrt testen.

## Gleisplan: Flexgleis und freie Gerade

Flexgleis: erstes freies Ende antippen, "Flexgleis", zweites freies Ende antippen. Es entsteht ein Verlauf mit überall gleichem Radius. "Gerade frei" setzt eine Gerade mit 30 bis 3000 mm.

## Einstellungen-Karte

```yaml
type: custom:dcc-einstellungen-karte
```

| Bereich | Inhalt |
|---|---|
| Darstellung | Farbe der DCC-Karten oder die von Home Assistant |
| Hauptgleis | ESP-Pins der H-Brücke, Strommessung über die IS-Pins oder einen ACS758 |
| Programmiergleis | ein/aus, ESP-Pins (IN1/IN2 laufen parallel zur H-Brücke) |
| Weichen an der Zentrale | ein/aus, Nummer und ESP-Pins je Weiche (bis 8), Impulsdauer |
| Funk an Decoder | ein/aus, gilt sofort |
| Reed-Rückmeldekontakte | ein/aus, je Kontakt Name und Pin (bis 8) |
| Home Assistant (MQTT) | IP, Port, Benutzer, Passwort |
| WLAN | Heimnetz, eigenes WLAN der Zentrale, Kanal |
| Firmware-Update per WLAN | startet den Update-Modus für PlatformIO |
| Zentrale | Firmware-Version, IP, WLAN-Kanal |

Das Fahrpult zeigt oben den Strom am Hauptgleis (nur mit Strommessung), die CV-Karte den Strom am Programmiergleis.

Nach dem Speichern von Hardware, MQTT oder WLAN startet die Zentrale neu. Passwörter gehen unverschlüsselt über MQTT. Passende Firmware nötig (ab V0.9.5.4).

Reed-Kontakte erscheinen als Belegt-Sensoren am Gerät „DCC-Zentrale“ und sind in der Automatik bei „Auf Sensor warten“ wählbar.

## MQTT-Topics

**Home Assistant → Zentrale**

| Topic | Inhalt |
|---|---|
| `dcc/lok/<adr>/speed/set`, `richtung/set`, `fan/set` | Fahren |
| `dcc/lok/<adr>/f/<n>/set` und `/press` | Funktion schalten bzw. tasten |
| `dcc/lok/<adr>/nothalt`, `dcc/nothalt_alle` | Nothalt |
| `dcc/prog/set` (`modus` 4) | CVs eigener Decoder per Funk lesen und schreiben (CV-Karte: "Per Funk") |
| `dcc/weichenliste` / `dcc/weichenliste/set` | Liste der Weichen und Signale lesen / ändern |
| `dcc/weiche/<adr>/set` | Weiche oder Signal (`ON` / `OFF`) |
| `dcc/signal/<adr>/set` | Signalbegriff `0`–`255` (erweiterter Zubehördecoder) |
| `dcc/prog/set` | Programmierauftrag (JSON) |
| `dcc/funk/set` | Funk an Decoder |
| `dcc/auto/set`, `dcc/auto/cmd` | Abläufe speichern und steuern |
| `dcc/sensor/<entity_id>` | Sensormeldung für die Automatik |
| `dcc/einstellungen/set` | Einstellungen ändern (JSON) |

**Zentrale → Home Assistant**

| Topic | Inhalt |
|---|---|
| `dcc/status` | `online` / `offline` |
| `dcc/lok/<adr>/speed`, `richtung`, `fan`, `f/<n>`, `zustand` | Zustand der Lok |
| `dcc/weiche/<adr>`, `dcc/weichen` | Weichenzustände |
| `dcc/prog/status` | Ergebnis der Programmierung |
| `dcc/funk` | Funk an / aus |
| `dcc/auto/liste`, `dcc/auto/status` | Abläufe und Stand der Automatik |
| `dcc/strom`, `dcc/kurzschluss` | nur mit Stromsensor |
| `dcc/reed/<n>` | Reed-Kontakt belegt (`ON` / `OFF`) |
| `dcc/einstellungen` | Einstellungen und Version (ohne Passwörter) |

## Fehlersuche

| Problem | Prüfen |
|---|---|
| Karte wird nicht gefunden | Browser-Cache leeren, Ressource in Home Assistant prüfen |
| Zentrale „offline“ | WLAN und MQTT-Zugangsdaten der Zentrale |
| CV-Karte meldet „Keine Rückmeldung“ | Firmware der Zentrale aktuell? |
| „Lesen geht nur …“ | Programmiergleis an der Zentrale angeschlossen und aktiviert? |

## Zugehörige Projekte

- [LGB-DCC-Lok-Decoder](https://github.com/johnnygame3/LGB-DCC-Lok-Decoder): Lokdecoder mit ESP32-S3
- [LGB-DCC-Zentrale](https://github.com/johnnygame3/LGB-DCC-Zentrale): DCC-Zentrale mit ESP32-S3
- [LGB-DCC-Steuereinheit](https://github.com/johnnygame3/LGB-DCC-Steuereinheit): Handregler mit Display, per ESP-NOW