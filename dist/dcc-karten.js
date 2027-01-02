// Lädt alle DCC-Karten. Die Versionskennung wird weitergereicht, damit nach einem Update nichts Altes im Cache bleibt.
const v = new URL(import.meta.url).search;
for (const karte of ['dcc-lok-karte', 'dcc-gleisplan-karte', 'dcc-cv-karte', 'dcc-weichen-karte', 'dcc-automatik-karte', 'dcc-einstellungen-karte']) import(`./${karte}.js${v}`);
