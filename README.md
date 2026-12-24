#ifndef ZUGANGSDATEN_H
#define ZUGANGSDATEN_H

// DIESE DATEI NICHT IN GIT EINCHECKEN (in .gitignore eintragen)

#define WLAN_SSID       "XXX"               // Name ihres WLANs mitdem sie die Zentrale verbinden wollen
#define WLAN_PASSWORT   "XXXXXXXX"          // Passwort ihres WLANs
#define WLAN_KANAL      1                   // fester 2,4-GHz-Kanal des Routers (muss mit dem Handregler übereinstimmen! wenn sie einen handregler verwenden wollen)

#define MQTT_HOST       "XXX.XXX.XXX.XXX"   // IP ihres Home Assistant
#define MQTT_PORT       1883
#define MQTT_USER       "XXX"               // Muss in Home Assistant als Benutzer angelegt sein, unter: Einstellungen -> Benutzer -> Benutzer hinzufügen
#define MQTT_PASSWORT   "XXXXXXXX"

// ---------------------------------------------------------------------------
// Handy und Funk
// ---------------------------------------------------------------------------
const bool WEB_AP_AN = true;                 // eigenes WLAN der Zentrale (zusätzlich zum Heimnetz)
#define AP_NAME "XXX"
#ifndef AP_PASSWORT                          // besser in Zugangsdaten.h selbst festlegen (mind. 8 Zeichen)
#define AP_PASSWORT "XXXXXXXX"
#endif
const uint32_t WEB_HALT_NACH_MS = 10000;     // Handy so lange weg -> seine Loks halten an (0 = nie)

#endif