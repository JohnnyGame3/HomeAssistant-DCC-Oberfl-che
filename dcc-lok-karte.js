/* DCC Lok-Karte für Home Assistant (Lovelace Custom Card), Fahrpult im Stil der Z21-App
 *
 *  - Feststehende Ansicht ohne Scrollen (für das Handy gedacht, in einer "Panel"-Ansicht verwenden).
 *  - Hochformat: eine Lok. Querformat / breites Fenster: zwei Loks nebeneinander (Control I und II).
 *  - Links die Funktionstasten, in der Mitte der Slider mit Stufenstrichen, rechts bzw. unten Lok-Bild,
 *    Richtung und STOP. Die Lok-Auswahl öffnet sich mit der Taste ⊞ als Kachelraster.
 *  - Jede Lok kann nur in einem Control gewählt sein.
 *  - Verknüpfungstaste (Kette) über ＋/－ von Control I: Geschwindigkeit, Richtung und STOP
 *    gelten dann für beide Loks gleichzeitig (z. B. Dampflok und Motor-Tender).
 *  - CV-Menü (Taste "CV" im Kopf jedes Controls) zum Programmieren des eigenen ESP32-Decoders: Betrieb (POM)
 *    oder Programmiergleis. Lesen ist ohne Rückmeldung der Zentrale nicht möglich, die Karte merkt sich deshalb
 *    die zuletzt geschriebenen Werte je Lok (nur in diesem Browser).
 *  - Loks anlegen, bearbeiten, löschen: auch bei ausgeschalteter Zentrale. Die Karte legt die Geräte per
 *    MQTT-Discovery selbst an und speichert die Konfiguration als "retained" Nachricht im Broker.
 *
 * Voraussetzung: MQTT-Integration, Topic-Basis "dcc".
 * Optionen: basis (Standard "dcc"), farbe (Akzentfarbe, Standard: Primärfarbe deines Themes), breit_ab (Breite in px für 2 Loks,
 *           Standard 680), status_entity (Status-Sensor der Zentrale, Standard "sensor.dcc_zentrale_status")
 */
const KARTEN_VERSION = 'v9 (CV-Menü)';
console.info('%c DCC Lok-Karte ' + KARTEN_VERSION, 'color:#03a9f4;font-weight:bold');

// Symbole für die Funktionstasten (Material Design Icons, in Home Assistant enthalten)
const ICONS = {
  licht:     ['Licht', 'mdi:car-light-dimmed'],
  licht2:    ['Fernlicht / Licht 2', 'mdi:car-light-high'],
  innen:     ['Innenlicht', 'mdi:lightbulb-on-outline'],
  horn:      ['Horn / Pfeife', 'mdi:bugle'],
  pfiff:     ['Pfiff', 'mdi:whistle'],
  glocke:    ['Glocke', 'mdi:bell'],
  sound:     ['Sound', 'mdi:volume-high'],
  dampf:     ['Dampf / Rauch', 'mdi:smoke'],
  kupplung:  ['Kupplung', 'mdi:link-variant'],
  ansage:    ['Ansage', 'mdi:bullhorn'],
  schaffner: ['Schaffner', 'mdi:account-tie-hat'],
  bremse:    ['Bremse', 'mdi:car-brake-alert'],
  motor:     ['Motor / Lüfter', 'mdi:engine'],
  warn:      ['Warnlicht', 'mdi:alarm-light'],
  tuer:      ['Tür', 'mdi:door'],
  steckdose: ['Steckdose', 'mdi:power-socket-de'],
  wlan:      ['WLAN', 'mdi:wifi'],
  stern:     ['Sonstiges', 'mdi:star-circle-outline'],
};
// Wenn kein Symbol gewählt ist, wird es aus dem Namen erraten
const RATEN = [
  [/steckdose|stecker|\bdose\b/i, 'steckdose'],
  [/fern/i, 'licht2'], [/licht|lampe|beleucht/i, 'licht'], [/pfiff/i, 'pfiff'], [/pfeif|horn|signal/i, 'horn'],
  [/glock/i, 'glocke'], [/dampf|rauch/i, 'dampf'], [/kuppl/i, 'kupplung'], [/ansage|durchsage/i, 'ansage'],
  [/schaffner/i, 'schaffner'], [/sound|ton\b|ger[aä]usch/i, 'sound'], [/wlan|wifi|update/i, 'wlan'],
  [/t[uü]r/i, 'tuer'], [/motor|l[uü]fter/i, 'motor'], [/brems/i, 'bremse'],
];
function iconFuer(f) {
  if (f[3] && ICONS[f[3]]) return f[3];
  const n = String(f[1] || '');
  for (const [re, k] of RATEN) if (re.test(n)) return k;
  return 'stern';
}

const RAUTE_I = ['I', 'II'];

// CV-Menü: CVs des eigenen ESP32-Decoders (Bereich, Standard und Berechnungshilfen laut CV-Anleitung)
const prozent = (v) => `${Math.round((v * 100) / 255)} % PWM`;
const CV_GRUPPEN = [
  { titel: 'Adresse und Konfiguration', offen: true, cvs: [
    { cv: 1, name: 'Kurze Adresse', min: 1, max: 127, std: 61, adresse: true,
      hinweis: 'Stellt zugleich auf die kurze Adresse um (CV29 Bit 5 aus). Danach hört die Lok auf die neue Adresse.' },
    { cv: 17, name: 'Lange Adresse, oberes Byte', min: 192, max: 231, std: 192,
      hinweis: 'Adresse = (CV17 − 192) × 256 + CV18. Reihenfolge: erst CV17, dann CV18, zuletzt CV29. Die Zentrale fährt bisher nur Adressen bis 127.',
      info: (v) => `Adressbereich ab ${(v - 192) * 256}` },
    { cv: 18, name: 'Lange Adresse, unteres Byte', min: 0, max: 255, std: 0 },
    { cv: 29, name: 'Konfiguration (Bits)', min: 0, max: 255, std: 6, bits: [
      [0, 'Fahrtrichtung umkehren (Motor und Licht)'],
      [1, '28 Fahrstufen (aus = 14)'],
      [2, 'Analogbetrieb erlaubt'],
      [5, 'Lange Adresse (CV17/18) statt kurzer (CV1)'],
    ] },
  ] },
  { titel: 'Fahrverhalten', cvs: [
    { cv: 2, name: 'Anfahrspannung (Vstart)', min: 0, max: 255, std: 140, info: prozent },
    { cv: 3, name: 'Anfahrverzögerung', min: 0, max: 255, std: 5,
      info: (v) => (v === 0 ? 'aus, sofort' : `0 auf 100 % in ${(v * 0.896).toFixed(1)} s`) },
    { cv: 4, name: 'Bremsverzögerung', min: 0, max: 255, std: 5,
      info: (v) => (v === 0 ? 'aus, sofort' : `100 % auf 0 in ${(v * 0.896).toFixed(1)} s`) },
    { cv: 5, name: 'Höchstgeschwindigkeit (Vhigh)', min: 0, max: 255, std: 255,
      info: (v) => (v === 0 ? 'wie 255 (100 %)' : prozent(v)) },
    { cv: 6, name: 'Mittengeschwindigkeit (Vmid)', min: 0, max: 255, std: 0,
      info: (v) => (v === 0 ? 'automatisch, gerade Kennlinie' : prozent(v)) },
    { cv: 9, name: 'Motor-PWM-Frequenz', min: 10, max: 255, std: 200,
      info: (v) => `${(v / 10).toFixed(1)} kHz, wirkt nach einem Neustart` },
    { cv: 11, name: 'Signalverlust-Zeit (Sekunden)', min: 0, max: 255, std: 2,
      info: (v) => (v === 0 ? 'Lok bremst nicht ab' : `bremst nach ${v} s ohne Signal`) },
  ] },
  { titel: 'Servos (nur mit SERVOS = true)', cvs: [
    { cv: 50, name: 'Servo 1: Position bei F2 aus', min: 50, max: 250, std: 200, info: (v) => `${(v / 100).toFixed(2)} ms Impulsbreite` },
    { cv: 51, name: 'Servo 1: Position bei F2 an', min: 50, max: 250, std: 100, info: (v) => `${(v / 100).toFixed(2)} ms Impulsbreite` },
    { cv: 52, name: 'Servo 2: Position bei F3 aus', min: 50, max: 250, std: 100, info: (v) => `${(v / 100).toFixed(2)} ms Impulsbreite` },
    { cv: 53, name: 'Servo 2: Position bei F3 an', min: 50, max: 250, std: 200, info: (v) => `${(v / 100).toFixed(2)} ms Impulsbreite` },
    { cv: 54, name: 'Servo-Tempo', min: 0, max: 255, std: 15,
      info: (v) => (v === 0 ? 'sofort' : `${((1000 / v) * 0.02).toFixed(1)} s für 1000 µs Weg`) },
    { cv: 55, name: 'Servo-Signal abschalten nach', min: 0, max: 255, std: 10,
      info: (v) => (v === 0 ? 'Signal bleibt dauerhaft an' : `${(v / 10).toFixed(1)} s`) },
  ] },
  { titel: 'Sonderfunktionen', cvs: [
    { cv: 8, name: 'Werkseinstellung', fest: 8, knopf: 'Zurücksetzen',
      warnung: 'Setzt ALLE CVs auf die Standardwerte zurück, auch die Adresse (dann gilt wieder LOK_ADRESSE aus Defines.h). Wirklich zurücksetzen?' },
    { cv: 99, name: 'Firmware-Update per WLAN', fest: 42, knopf: 'Update starten',
      hinweis: 'Die Lok startet neu, das Licht blinkt. Dann am Handy oder PC mit dem WLAN "Lok-Update" verbinden (Passwort dccupdate) und http://192.168.4.1 öffnen.',
      warnung: 'Die Lok fährt im Update-Modus nicht und startet nach 10 Minuten ohne Aktivität wieder normal. Update-Modus jetzt starten?' },
  ] },
];
const PLATZHALTER = '<svg viewBox="0 0 160 70" xmlns="http://www.w3.org/2000/svg"><g fill="#8d9096"><rect x="10" y="24" width="140" height="28" rx="6"/><rect x="96" y="8" width="44" height="22" rx="4"/><rect x="22" y="14" width="30" height="12" rx="3"/></g><g fill="#3d3f44"><circle cx="35" cy="58" r="9"/><circle cx="70" cy="58" r="9"/><circle cx="105" cy="58" r="9"/><circle cx="130" cy="58" r="9"/></g></svg>';

const DCC_STIL = `
  :host { display: block; height: 100%; --akzent: var(--primary-color, #03a9f4); --auf-akzent: var(--text-primary-color, #fff);
          -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; overscroll-behavior: none; }
  * { box-sizing: border-box; }
  ha-card { display: block; height: 100%; background: none; box-shadow: none; border: none; border-radius: 0;
            color: var(--primary-text-color); overflow: hidden; }
  button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
  button:disabled { opacity: .35; cursor: default; }
  .app { height: 100%; display: flex; flex-direction: column; gap: 6px; overflow: hidden;
         padding: 4px max(8px, env(safe-area-inset-right)) 4px max(8px, env(safe-area-inset-left)); }
  .top { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
  .titel { font-weight: 600; letter-spacing: .5px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: #43a047; }
  .dot.aus { background: #e53935; }
  .top .rechts { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .stopTop { padding: 5px 16px; border-radius: 6px; border: 1px solid #e53935; color: #e53935; background: transparent; font-weight: 700; letter-spacing: 1px; }
  .stepbtns .linkBtn { flex: 0 0 34px; display: flex; align-items: center; justify-content: center;
                       height: 34px; padding: 0; border-radius: 10px; border: 1px solid var(--divider-color, #888); background: none;
                       color: var(--secondary-text-color); --mdc-icon-size: 22px; }
  .stepbtns .linkBtn.an { background: var(--akzent); border-color: transparent; color: var(--auf-akzent); }
  .offline { display: none; flex: 0 0 auto; padding: 6px 10px; border-radius: 8px; background: #ffa600; color: #000; font-size: .85em; }
  .panels { position: relative; flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
  .breit .panels { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: 16px; }
  .panel { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  .panel[data-i="1"] { display: none; }
  .breit .panel[data-i="1"] { display: flex; }
  .pkopf { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding-bottom: 4px; border-bottom: 1px solid var(--divider-color, #888); }
  .pgrid { background: none; border: none; color: var(--akzent); font-size: 1.6em; padding: 0 6px; line-height: 1; }
  .ptab { background: none; border: none; padding: 3px 4px; color: var(--secondary-text-color); font-weight: 600; border-bottom: 2px solid transparent; }
  .panel.aktiv .ptab { color: var(--akzent); border-bottom-color: var(--akzent); }
  .pname { flex: 1; min-width: 0; font-size: .85em; color: var(--secondary-text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pedit { background: none; border: none; color: var(--secondary-text-color); padding: 3px 6px; font-size: 1.1em; }
  .pspeed { color: var(--akzent); font-weight: 700; font-variant-numeric: tabular-nums; min-width: 2.2em; text-align: right; }
  .pbody { flex: 1; min-height: 0; display: grid; gap: 8px; padding-top: 8px;
           grid-template-columns: minmax(0, 1fr) 90px 38px; grid-template-rows: minmax(0, 1fr) auto; }
  .pfunk { grid-column: 1; grid-row: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; overflow-y: auto; overscroll-behavior: contain;
           align-content: start; min-height: 0; -webkit-overflow-scrolling: touch; }
  .pinfo { grid-column: 1 / -1; grid-row: 2; display: flex; align-items: center; gap: 8px; min-width: 0; }
  .fbtn { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
          min-height: clamp(46px, 8.5vh, 72px); padding: 6px 3px; border-radius: 10px; border: 1px solid var(--divider-color, #888);
          background: none; color: var(--secondary-text-color); --mdc-icon-size: clamp(22px, 3.6vh, 30px); }
  .fbtn .fname { font-size: .68em; max-width: 100%; text-align: center; white-space: normal; overflow-wrap: break-word; line-height: 1.15; }
  .fbtn .fnr { position: absolute; top: 2px; right: 5px; font-size: .58em; opacity: .7; }
  .fbtn.an { color: var(--auf-akzent); background: var(--akzent); border-color: transparent; }
  .fbtn.taster { border-style: dashed; }
  .slider { grid-column: 2; grid-row: 1; position: relative; min-width: 0; min-height: 80px; touch-action: none; cursor: pointer; border-radius: 14px; overflow: hidden; }
  .strack { position: absolute; inset: 0; border: 1px solid var(--divider-color, #888); border-radius: 14px; }
  .sfill { position: absolute; left: 0; right: 0; bottom: 0; height: 0; background: var(--akzent); opacity: .85; }
  .sticks { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .sticks line { stroke: var(--primary-text-color); stroke-width: 1.2; vector-effect: non-scaling-stroke; opacity: .45; }
  .sticks line.gross { opacity: .8; stroke-width: 1.6; }
  .slbl { position: absolute; left: 0; right: 0; text-align: center; font-size: .62em; transform: translateY(50%); pointer-events: none;
          color: var(--primary-text-color); opacity: .8; font-variant-numeric: tabular-nums; }
  .sthumb { position: absolute; left: 0; right: 0; height: 8px; margin-bottom: -4px; bottom: 0; border-radius: 4px; background: #fff;
            box-shadow: 0 0 0 2px var(--akzent), 0 1px 4px rgba(0,0,0,.5); pointer-events: none; }
  .stepbtns { grid-column: 3; grid-row: 1; display: flex; flex-direction: column; justify-content: flex-start; gap: 10px; min-height: 0; }
  .stepbtns .plus { margin-top: auto; }
  .stepbtns .minus { margin-bottom: auto; }
  .stepbtns button { height: 40px; border-radius: 10px; border: 1px solid var(--divider-color, #888); background: none; font-size: 1.2em; }
  .bildzeile { flex: 1; display: flex; align-items: center; gap: 2px; min-width: 0; }
  .pfeil { background: none; border: none; color: var(--secondary-text-color); font-size: 1.8em; padding: 0 4px; line-height: 1; }
  .pfeil.r { color: var(--akzent); }
  .bildbox { flex: 1; height: clamp(34px, 7vh, 60px); display: flex; align-items: center; justify-content: center; cursor: pointer; min-width: 0; }
  .bildbox img, .bildbox svg { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
  .rich, .stop { height: 40px; padding: 0; border-radius: 8px; border: 1px solid var(--divider-color, #888); background: none; font-weight: 600; flex: 0 0 auto; }
  .rich { width: 46px; }
  .rich.an { background: var(--akzent); border-color: transparent; color: var(--auf-akzent); }
  .stop { padding: 0 20px; border-color: #e53935; color: #e53935; letter-spacing: .5px; }
  .pleer { display: none; padding: 40px 10px; text-align: center; color: var(--secondary-text-color); }
  .panel.leer .pbody { display: none; }
  .panel.leer .pleer { display: block; }
  .panel.gesperrt .slider, .panel.gesperrt .stepbtns, .panel.gesperrt .pfunk, .panel.gesperrt .rich, .panel.gesperrt .stop { pointer-events: none; opacity: .4; }
  .ver { flex: 0 0 auto; font-size: .62em; color: var(--secondary-text-color); text-align: right; opacity: .7; }
  dialog { border: none; border-radius: 14px; padding: 16px; max-width: 560px; width: calc(100% - 24px); max-height: 92dvh; overflow-y: auto;
           overscroll-behavior: contain; background: var(--card-background-color, #fff); color: var(--primary-text-color, #000); }
  dialog::backdrop { background: rgba(0,0,0,.6); }
  .whead { display: flex; align-items: center; margin-bottom: 12px; font-size: 1.05em; }
  .whead b { color: var(--akzent); font-weight: 600; margin-left: 8px; }
  .whead button { margin-left: auto; background: none; border: none; color: var(--secondary-text-color); }
  .wgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; max-height: 70dvh; overflow-y: auto; overscroll-behavior: contain; }
  .wtile { position: relative; text-align: left; padding: 10px; border-radius: 10px; border: 1px solid var(--divider-color, #888); min-height: 104px; cursor: pointer; }
  .wtile.belegt { opacity: .35; cursor: default; }
  .wtile .wadr { font-size: 1.6em; font-weight: 700; line-height: 1; }
  .wtile .wlbl { font-size: .65em; color: var(--secondary-text-color); }
  .wtile .wbild { position: absolute; top: 8px; right: 8px; width: 55%; height: 44px; display: flex; align-items: center; justify-content: flex-end; }
  .wtile .wbild img, .wtile .wbild svg { max-width: 100%; max-height: 44px; object-fit: contain; }
  .wtile .wname { margin-top: 18px; font-size: .9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wtile .wedit { position: absolute; bottom: 6px; right: 8px; background: none; border: none; color: var(--secondary-text-color); padding: 2px 6px; }
  .wtile.neu { display: flex; align-items: center; justify-content: center; font-size: 1.1em; color: var(--akzent); border-style: dashed; }
  dialog label { display: block; margin: 10px 0 4px; font-size: .85em; color: var(--secondary-text-color); }
  dialog input, dialog select { width: 100%; font: inherit; padding: 9px; border-radius: 8px; border: 1px solid var(--divider-color, #888);
                                background: var(--secondary-background-color, #eee); color: var(--primary-text-color, #000); }
  .frow { display: grid; grid-template-columns: 64px 1fr 40px; gap: 6px; margin: 8px 0; padding-bottom: 8px; border-bottom: 1px solid var(--divider-color, #888); align-items: center; }
  .frow .sub { grid-column: 1 / 3; display: flex; gap: 6px; }
  .frow .x { grid-column: 3; grid-row: 1 / span 2; padding: 8px; border-radius: 8px; border: 1px solid var(--divider-color, #888); background: none; }
  .dreihe { display: flex; gap: 8px; margin-top: 14px; }
  .dreihe button { flex: 1; padding: 11px; border-radius: 10px; border: 1px solid var(--divider-color, #888); background: none; }
  .dreihe button.an { background: var(--akzent); border-color: transparent; color: var(--auf-akzent); font-weight: 600; }
  .dreihe button.rot { border-color: #e53935; color: #e53935; flex: .8; }
  @media (orientation: landscape) and (max-height: 520px) { .top, .ver { display: none; } }
  .pcv { background: none; border: 1px solid var(--divider-color, #888); border-radius: 6px; color: var(--secondary-text-color);
         padding: 2px 6px; font-size: .72em; font-weight: 700; letter-spacing: .5px; }
  .cvmodus { display: flex; gap: 6px; margin-bottom: 8px; }
  .cvmodus button { flex: 1; padding: 9px 6px; border-radius: 10px; border: 1px solid var(--divider-color, #888); background: none; font-size: .85em; }
  .cvmodus button.an { background: var(--akzent); border-color: transparent; color: var(--auf-akzent); font-weight: 600; }
  .cvhinweis { padding: 8px 10px; border-radius: 8px; font-size: .82em; margin-bottom: 8px; background: var(--secondary-background-color, #eee); }
  .cvhinweis.warn { background: #ffa600; color: #000; }
  details.cvgruppe { border-top: 1px solid var(--divider-color, #888); }
  details.cvgruppe > summary { padding: 10px 2px; font-weight: 600; cursor: pointer; }
  .cvzeile { padding: 8px 0; border-bottom: 1px dashed var(--divider-color, #888); }
  .cvname { font-size: .92em; }
  .cvname b { color: var(--akzent); margin-right: 6px; }
  .cvname .cvstd { margin-left: 6px; font-size: .78em; color: var(--secondary-text-color); }
  .cvein { display: flex; gap: 6px; margin-top: 5px; }
  .cvein input { flex: 1; min-width: 0; }
  .cvein button { flex: 0 0 auto; padding: 0 14px; border-radius: 8px; border: 1px solid var(--divider-color, #888); background: none; }
  .cvein button.sende { background: var(--akzent); border-color: transparent; color: var(--auf-akzent); font-weight: 600; }
  .cvein button.rot { border-color: #e53935; color: #e53935; }
  .cvhint { font-size: .75em; color: var(--secondary-text-color); min-height: 1.1em; margin-top: 3px; }
  .cvhint.fehler { color: #e53935; }
  .cvbits label { display: flex; align-items: center; gap: 8px; margin: 6px 0; font-size: .85em; color: var(--primary-text-color); }
  .cvbits input { width: auto; }
  .cvstatus { position: sticky; bottom: -16px; margin-top: 10px; padding: 8px 10px; border-radius: 8px; font-size: .82em; min-height: 2.4em;
              background: var(--secondary-background-color, #eee); }
  .klein { padding: 8px 12px; border-radius: 8px; border: 1px solid var(--divider-color, #888); background: none; }
`;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// Lok-Bild: eigenes Bild (URL) oder schematisches Platzhalter-Symbol
function bildElement(lok) {
  const platz = () => { const s = el('span'); s.innerHTML = PLATZHALTER; return s.firstChild; };
  if (lok && lok.img) {
    const im = el('img');
    im.alt = lok.name;
    im.loading = 'lazy';
    im.addEventListener('error', () => im.replaceWith(platz()));
    im.src = lok.img;
    return im;
  }
  return platz();
}

class DccLokKarte extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._loks = [];
    this._zust = {};
    this._pan = [null, null];          // Adresse der Lok in Control I / II
    this._ziel = 0;                    // Control, das gerade eine Lok wählt oder bearbeitet
    this._built = false;
    this._loksKey = '';
    this._online = true;
    this._zieht = [false, false];
    this._lastSend = [0, 0];
    this._tm = [null, null];
    this._pend = [0, 0];
    this._wert = [0, 0];               // zuletzt angezeigte Stufe je Control
    this._p = [];
    this._breit = false;
    this._link = false;
    this._hSelbst = false;
    this._onResize = () => { this._pruefeBreite(); };
  }

  setConfig(config) {
    this._cfg = Object.assign({ basis: 'dcc', farbe: '', breit_ab: 680, status_entity: 'sensor.dcc_zentrale_status' }, config || {});
    if (!this._built) this._baue();
    if (this._cfg.farbe) this.style.setProperty('--akzent', this._cfg.farbe);
  }

  getCardSize() { return 10; }
  getGridOptions() { return { columns: 12, rows: 'auto' }; }
  static getStubConfig() { return {}; }

  connectedCallback() {
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._pruefeBreite());
      this._ro.observe(this);
    }
  }
  disconnectedCallback() {
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    if (this._ro) this._ro.disconnect();
  }

  set hass(h) {
    this._hass = h;
    if (this._built) this._aktualisiere();
  }

  _pruefeBreite() {
    const r = this.getBoundingClientRect();
    // Ansicht soll das Fenster füllen und nicht scrollen: gibt Home Assistant keine Höhe vor, selbst setzen
    if (this._hSelbst || r.height < 300) {
      this._hSelbst = true;
      this.style.height = Math.max(300, Math.round(window.innerHeight - r.top - 8)) + 'px';
    }

    const breit = r.width >= (this._cfg ? this._cfg.breit_ab : 680);

    if (breit !== this._breit) {
      this._breit = breit;
      if (this._e && this._e.app) this._e.app.classList.toggle('breit', breit);

      // HIER IST DER FIX:
      // Wir prüfen, ob die Panels bereits erstellt wurden, bevor wir die Styles ändern.
      if (this._p && this._p.length > 0) {
        if (breit) {
          // QUERFORMAT: Lösche alle manuellen Display-Befehle der JS-Logik.
          // Dadurch übernimmt das CSS wieder die Kontrolle und zeigt beide Loks an.
          this._p[0].el.style.display = '';
          this._p[1].el.style.display = '';
        } else {
          // HOCHFORMAT: Stelle sicher, dass nur das aktuell aktive Panel sichtbar ist.
          const activeIdx = this._p.findIndex((p) => p.el.classList.contains('aktiv'));
          this._p[0].el.style.display = (activeIdx === 0) ? 'flex' : 'none';
          this._p[1].el.style.display = (activeIdx === 1) ? 'flex' : 'none';
        }
      }
    }
  }

  // ---------------------------------------------------------------- Aufbau
  _baue() {
    this.shadowRoot.innerHTML = `
      <style>${DCC_STIL}</style>
      <ha-card>
        <div id="app" class="app">
          <div class="top">
            <span class="titel">DCC</span><span id="dot" class="dot"></span>
            <div class="rechts">
              <button id="stopAlle" class="stopTop" title="Nothalt für alle Loks">STOP</button>
            </div>
          </div>
          <div id="offline" class="offline">Zentrale offline: Fahren ist gesperrt. Loks kannst du trotzdem anlegen und bearbeiten.</div>
          <div id="panels" class="panels">
          </div>
          <div class="ver">Lok-Karte ${KARTEN_VERSION}</div>
        </div>
        <dialog id="waehl">
          <div class="whead">Schienenfahrzeug auswählen<b id="wZiel"></b><button id="wAbbr">Abbrechen</button></div>
          <div id="wgrid" class="wgrid"></div>
        </dialog>
        <dialog id="cvdlg">
          <div class="whead"><span id="cvTitel">CV programmieren</span><button id="cvZu">Schließen</button></div>
          <div class="cvmodus">
            <button id="cvPom" class="an">Betrieb (POM)</button>
            <button id="cvSvc">Programmiergleis</button>
          </div>
          <div id="cvHinweis" class="cvhinweis"></div>
          <div id="cvListe"></div>
          <div id="cvStatus" class="cvstatus"></div>
        </dialog>
        <dialog id="dlg">
          <h3 id="dlgTitel" style="margin-top:0">Lok</h3>
          <label>Name</label><input id="fName" placeholder="z. B. Stainz">
          <label>Adresse (1-127)</label><input id="fAdr" type="number" min="1" max="127" inputmode="numeric">
          <label>Fahrstufen</label>
          <select id="fStufen"><option value="126">126</option><option value="28">28</option></select>
          <label>Bild (Adresse, z. B. /local/loks/stainz.png), leer = Symbol</label><input id="fImg" placeholder="/local/loks/stainz.png">
          <label>Funktionen</label>
          <div id="fListe"></div>
          <button type="button" id="fPlus" class="klein">＋ Funktion</button>
          <div class="dreihe">
            <button type="button" id="del" class="rot">Löschen</button>
            <button type="button" id="abbr">Abbrechen</button>
            <button type="button" id="save" class="an">Speichern</button>
          </div>
        </dialog>
      </ha-card>`;

    const q = (id) => this.shadowRoot.getElementById(id);
    this._e = {};
    ['app', 'dot', 'stopAlle', 'offline', 'panels', 'waehl', 'wZiel', 'wAbbr', 'wgrid',
     'cvdlg', 'cvTitel', 'cvZu', 'cvPom', 'cvSvc', 'cvHinweis', 'cvListe', 'cvStatus',
     'dlg', 'dlgTitel', 'fName', 'fAdr', 'fStufen', 'fImg', 'fListe', 'fPlus', 'del', 'abbr', 'save']
      .forEach((id) => (this._e[id] = q(id)));
    const e = this._e;

    for (let i = 0; i < 2; i++) this._baueSkelett(i);
    this._p[0].link.addEventListener('click', () => this._setzeLink(!this._link));

    e.stopAlle.addEventListener('click', () => this._pub(`${this._cfg.basis}/nothalt_alle`, 'STOP'));
    e.wAbbr.addEventListener('click', () => e.waehl.close());
    e.cvZu.addEventListener('click', () => e.cvdlg.close());
    e.cvPom.addEventListener('click', () => this._cvModusSetzen(0));
    e.cvSvc.addEventListener('click', () => this._cvModusSetzen(1));
    e.fPlus.addEventListener('click', () => this._addFunktionsZeile(this._naechsteFnr(), '', 0, ''));
    e.abbr.addEventListener('click', () => e.dlg.close());
    e.save.addEventListener('click', () => this._speichere());
    e.del.addEventListener('click', () => this._loesche(this._bearbeite));

    // Die Ansicht soll feststehen: Wischen verschiebt nichts. Nur Funktionsliste, Lok-Raster und Dialoge scrollen.
    this.shadowRoot.addEventListener('touchmove', (ev) => {
      const t = ev.target;
      if (!t || !t.closest || !t.closest('.pfunk, .wgrid, dialog')) ev.preventDefault();
    }, { passive: false });

    this._link = this._lies('link') === '1';
    this._built = true;
    this._setzeAktiv(0);
    this._neuAufbauen();
    if (this._hass) this._aktualisiere();
    this._pruefeBreite();
  }

  _baueSkelett(i) {
    const div = el('div', 'panel');
    div.dataset.i = String(i);
    div.innerHTML = `
      <div class="pkopf">
        <button class="pgrid" title="Lok auswählen">⊞</button>
        <button class="ptab">Control ${RAUTE_I[i]}</button>
        <span class="pname"></span>
        <button class="pedit" title="Lok bearbeiten">✎</button>
        <button class="pcv" title="CV programmieren">CV</button>
        <span class="pspeed">0</span>
      </div>
      <div class="pbody">
        <div class="pfunk"></div>
        <div class="slider">
          <div class="strack"></div>
          <div class="sfill"></div>
          <svg class="sticks" viewBox="0 0 100 100" preserveAspectRatio="none"></svg>
          <div class="slabels"></div>
          <div class="sthumb"></div>
        </div>
        <div class="stepbtns">
          ${i === 0 ? '<button class="linkBtn" title="Loks verknüpfen"></button>' : ''}
          <button class="plus" title="eine Stufe schneller">＋</button>
          <button class="minus" title="eine Stufe langsamer">－</button>
        </div>
        <div class="pinfo">
          <div class="bildzeile">
            <button class="pfeil l" title="vorherige Lok">‹</button>
            <div class="bildbox" title="Lok auswählen"></div>
            <button class="pfeil r" title="nächste Lok">›</button>
          </div>
          <button class="rich rueck" title="rückwärts">◀</button>
          <button class="stop">STOP</button>
          <button class="rich vor" title="vorwärts">▶</button>
        </div>
      <div class="pleer">Keine Lok gewählt.<br>Mit ⊞ eine Lok auswählen.</div>`;
    this._e.panels.appendChild(div);

    const q = (s) => div.querySelector(s);
    const p = {
      el: div, funk: q('.pfunk'), slider: q('.slider'), fuell: q('.sfill'), daumen: q('.sthumb'), ticks: q('.sticks'),
      labels: q('.slabels'), link: q('.linkBtn'), speed: q('.pspeed'), bild: q('.bildbox'), name: q('.pname'), vor: q('.vor'), rueck: q('.rueck'),
    };
    this._p[i] = p;
    
    div.addEventListener('pointerdown', () => this._setzeAktiv(i), true);
    q('.ptab').addEventListener('click', () => this._setzeAktiv(i));
    q('.pgrid').addEventListener('click', () => this._oeffneWaehler(i));
    q('.pcv').addEventListener('click', () => { const l = this._loke(this._pan[i]); if (l) this._oeffneCv(l); });
    q('.pedit').addEventListener('click', () => { const l = this._loke(this._pan[i]); if (l) { this._ziel = i; this._oeffneDialog(l); } });
    q('.pfeil.l').addEventListener('click', () => this._blaettere(i, -1));
    q('.pfeil.r').addEventListener('click', () => this._blaettere(i, 1));
    p.bild.addEventListener('click', () => this._oeffneWaehler(i));
    p.vor.addEventListener('click', () => this._richtung(i, 'forward'));
    p.rueck.addEventListener('click', () => this._richtung(i, 'reverse'));
    q('.stop').addEventListener('click', () => this._sendeSpeed(i, 0, true));
    q('.plus').addEventListener('click', () => this._stufe(i, 1));
    q('.minus').addEventListener('click', () => this._stufe(i, -1));

    // Slider: antippen oder ziehen
    const sl = p.slider;
    sl.addEventListener('pointerdown', (ev) => {
      this._zieht[i] = true;
      try { sl.setPointerCapture(ev.pointerId); } catch (_) { /* ignorieren */ }
      this._sliderEreignis(i, ev, false);
    });
    sl.addEventListener('pointermove', (ev) => { if (this._zieht[i]) this._sliderEreignis(i, ev, false); });
    sl.addEventListener('pointerup', (ev) => {
      if (!this._zieht[i]) return;
      this._sliderEreignis(i, ev, true);
      setTimeout(() => (this._zieht[i] = false), 300);
    });
    sl.addEventListener('pointercancel', () => { this._zieht[i] = false; });
  }

  // ---------------------------------------------------------------- Daten aus Home Assistant
  _findeLoks() {
    const loks = [];
    const zust = {};
    for (const st of Object.values(this._hass.states)) {
      const a = st.attributes;
      if (!a) continue;
      if (a.dcc_info === true) {
        loks.push({
          adr: Number(a.adr), name: String(a.name), stufen: Number(a.stufen) >= 126 ? 126 : 28,
          f: a.f || [], img: a.img ? String(a.img) : '',
        });
      } else if (a.dcc_lok !== undefined) {
        zust[Number(a.dcc_lok)] = st;
      }
    }
    loks.sort((x, y) => x.adr - y.adr);
    return { loks, zust };
  }

  _aktualisiere() {
    const { loks, zust } = this._findeLoks();
    this._zust = zust;
    const key = JSON.stringify(loks);
    if (key !== this._loksKey) {
      this._loksKey = key;
      this._loks = loks;
      this._neuAufbauen();
    }
    this._zeigeZustand();
  }

  // Online-Status: Der Status-Sensor der Zentrale ist immer verfügbar (zeigt "online" oder "offline").
  // Die Zustands-Sensoren der Loks eignen sich nicht, denn bei ausgeschalteter Zentrale blendet Home Assistant
  // deren Attribute aus. Fehlt der Status-Sensor (noch nie verbunden oder anders benannt), gilt ersatzweise:
  // mindestens ein Zustands-Sensor verfügbar.
  _pruefeOnline() {
    const se = this._hass.states[this._cfg.status_entity];
    if (se) return se.state === 'online';
    const alle = Object.values(this._zust);
    if (alle.length === 0) return true;
    return alle.some((s) => s.state !== 'unavailable');
  }

  _loke(adr) { return adr == null ? null : this._loks.find((l) => l.adr === adr) || null; }

  // ---------------------------------------------------------------- Auswahl der Loks (jede Lok nur einmal)
  _zuweisen() {
    const adrs = this._loks.map((l) => l.adr);
    if (this._pending != null && adrs.includes(this._pending)) {
      const z = this._ziel;
      if (this._pan[1 - z] !== this._pending) { this._pan[z] = this._pending; this._schreibe('p' + z, this._pending); }
      this._pending = null;
    }
    for (let i = 0; i < 2; i++) {
      let a = this._pan[i];
      if (a == null) { const g = Number(this._lies('p' + i)); if (adrs.includes(g)) a = g; }
      this._pan[i] = adrs.includes(a) ? a : null;
    }
    if (this._pan[0] != null && this._pan[0] === this._pan[1]) this._pan[1] = null;
    if (this._pan[0] == null && adrs.length) this._pan[0] = adrs.find((a) => a !== this._pan[1]) ?? null;
    if (this._pan[1] == null && adrs.length > 1) this._pan[1] = adrs.find((a) => a !== this._pan[0]) ?? null;
    if (!this._linkMoeglich()) { /* Verknüpfung bleibt gespeichert, wirkt aber nur mit zwei Loks */ }
  }

  _waehle(adr, i) {
    if (adr === this._pan[1 - i]) return;               // nicht dieselbe Lok in beiden Controls
    this._pan[i] = adr;
    this._schreibe('p' + i, adr);
    this._neuAufbauen();
    this._zeigeZustand();
  }

  _blaettere(i, richtung) {
    const kandidaten = this._loks.filter((l) => l.adr !== this._pan[1 - i]);
    if (!kandidaten.length) return;
    const idx = kandidaten.findIndex((l) => l.adr === this._pan[i]);
    const n = kandidaten.length;
    this._waehle(kandidaten[(((idx < 0 ? 0 : idx) + richtung) % n + n) % n].adr, i);
  }

  _setzeAktiv(i) {
    // Blaue Markierung setzen
    this._p.forEach((p, k) => p.el.classList.toggle('aktiv', k === i));
    
    if (!this._breit) {
      // IMMER wenn im Hochformat: Nur das aktive Panel anzeigen
      this._p[0].el.style.display = (i === 0) ? 'flex' : 'none';
      this._p[1].el.style.display = (i === 1) ? 'flex' : 'none';
    } else {
      // IMMER wenn im Querformat: Die JS-Überschreibungen löschen, 
      // damit das CSS (die .breit Klasse) wieder beide Panels anzeigt.
      this._p[0].el.style.display = '';
      this._p[1].el.style.display = '';
    }
  }

  _neuAufbauen() {
    if (!this._built) return;
    this._zuweisen();
    for (let i = 0; i < 2; i++) this._befuelle(i);
    this._zeigeLink();
  }

  _befuelle(i) {
    const p = this._p[i];
    const l = this._loke(this._pan[i]);
    p.el.classList.toggle('leer', !l);
    p.funk.innerHTML = '';
    p.bild.innerHTML = '';
    p.name.textContent = '';
    p.ticks.innerHTML = '';
    p.labels.innerHTML = '';
    if (!l) return;

    p.bild.appendChild(bildElement(l));
    p.name.textContent = `#${l.adr} ${l.name}`;
    this._baueTicks(i, l.stufen);
    for (const f of l.f) {
      const nr = Number(f[0]);
      const typ = Number(f[2]);
      const b = el('button', 'fbtn' + (typ ? ' taster' : ''));
      b.dataset.nr = String(nr);
      const ic = document.createElement('ha-icon');
      ic.setAttribute('icon', (ICONS[iconFuer(f)] || ICONS.stern)[1]);
      b.append(ic, el('span', 'fname', f[1]), el('span', 'fnr', 'F' + nr));
      b.title = `F${nr}: ${f[1]} (${typ ? 'Taster' : 'Schalter'})`;
      b.addEventListener('click', () => {
        if (typ) this._pubLok(i, `/f/${nr}/press`, 'PRESS');
        else this._pubLok(i, `/f/${nr}/set`, this._fAn(i, nr) ? 'OFF' : 'ON');
      });
      p.funk.appendChild(b);
    }
  }

  // Striche im Slider: bei 28 Stufen jede Stufe (groß alle 4), bei 126 Stufen alle 5 (groß alle 25)
  _baueTicks(i, stufen) {
    const p = this._p[i];
    const schritt = stufen <= 32 ? 1 : 5;
    const gross = schritt === 1 ? 4 : 25;
    let linien = '';
    let beschr = '';
    for (let s = 0; s <= stufen; s += schritt) {
      const y = (100 - (s / stufen) * 100).toFixed(2);
      const g = s % gross === 0;
      const l = g ? 34 : 18;
      linien += `<line class="${g ? 'gross' : ''}" x1="0" y1="${y}" x2="${l}" y2="${y}"/><line class="${g ? 'gross' : ''}" x1="${100 - l}" y1="${y}" x2="100" y2="${y}"/>`;
      if (g && s > 0) beschr += `<span class="slbl" style="bottom:${((s / stufen) * 100).toFixed(2)}%">${s}</span>`;
    }
    p.ticks.innerHTML = linien;
    p.labels.innerHTML = beschr;
  }

  _oeffneWaehler(i) {
    this._setzeAktiv(i);
    this._ziel = i;
    const e = this._e;
    e.wZiel.textContent = this._breit ? `für Control ${RAUTE_I[i]}` : '';
    e.wgrid.innerHTML = '';
    for (const l of this._loks) {
      const belegt = l.adr === this._pan[1 - i]; // Prüft, ob sie im anderen Slot ist
      const t = el('div', 'wtile' + (belegt ? ' belegt' : ''));
      t.setAttribute('role', 'button');
      const bild = el('div', 'wbild');
      bild.appendChild(bildElement(l));
      const edit = el('button', 'wedit', '✎');
      edit.title = 'bearbeiten';
      edit.addEventListener('click', (ev) => { ev.stopPropagation(); e.waehl.close(); this._oeffneDialog(l); });
      t.append(el('div', 'wadr', String(l.adr)), el('div', 'wlbl', belegt ? `in Control ${RAUTE_I[1 - i]}` : 'Adresse'), bild, el('div', 'wname', l.name), edit);
      
      // HIER IST DIE ÄNDERUNG:
      t.addEventListener('click', () => {
        if (belegt) {
          // Die Lok ist im anderen Slot belegt
          const occupiedSlot = this._pan.indexOf(l.adr);
          if (occupiedSlot !== -1) {
            // Schalte die Ansicht auf den Slot um, in dem die Lok wirklich steckt
            this._setzeAktiv(occupiedSlot);
          }
          e.waehl.close();
        } else {
          // Die Lok ist nicht belegt, wähle sie für den aktuellen Slot aus
          this._waehle(l.adr, i);
          e.waehl.close();
        }
      });
      
      e.wgrid.appendChild(t);
    }
    const neu = el('div', 'wtile neu', '＋ Neue Lok');
    neu.addEventListener('click', () => { e.waehl.close(); this._oeffneDialog(null); });
    e.wgrid.appendChild(neu);
    e.waehl.showModal();
  }

  // ---------------------------------------------------------------- Verknüpfung (Lok und Tender gemeinsam fahren)
  _linkMoeglich() { return this._pan[0] != null && this._pan[1] != null; }
  _linkAktiv() { return this._link && this._linkMoeglich(); }

  _setzeLink(an) {
    this._link = an;
    this._schreibe('link', an ? '1' : '0');
    if (this._linkAktiv()) this._gleichziehen(this._aktivesControl());
    this._zeigeLink();
  }

  _aktivesControl() {
    const i = this._p.findIndex((p) => p.el.classList.contains('aktiv'));
    return i < 0 ? 0 : i;
  }

  // Beim Verknüpfen übernimmt die zweite Lok Geschwindigkeit und Richtung der gerade bedienten
  _gleichziehen(master) {
    const o = 1 - master;
    const lm = this._loke(this._pan[master]);
    const lo = this._loke(this._pan[o]);
    if (!lm || !lo || !this._online) return;
    const vo = Math.round((this._wert[master] / lm.stufen) * lo.stufen);
    this._zeigeLevel(o, vo, lo);
    this._pubLok(o, '/speed/set', vo);
    const st = this._zust[lm.adr];
    if (st && st.attributes.richtung !== undefined) this._pubLok(o, '/richtung/set', Number(st.attributes.richtung) === 1 ? 'forward' : 'reverse');
  }

  _zeigeLink() {
    const aktiv = this._linkAktiv();
    const moeglich = this._linkMoeglich();
    const b = this._p[0].link;
    b.classList.toggle('an', aktiv);
    b.disabled = !moeglich;
    b.title = moeglich ? (aktiv ? 'Verknüpfung aufheben' : 'Beide Loks gemeinsam fahren') : 'Dafür müssen zwei Loks gewählt sein';
    b.innerHTML = `<ha-icon icon="${aktiv ? 'mdi:link-variant' : 'mdi:link-variant-off'}"></ha-icon>`;
  }

  // ---------------------------------------------------------------- Anzeige des Zustands
  _fAn(i, nr) {
    const st = this._zust[this._pan[i]];
    const f = st && st.attributes.f;
    return !!f && f.charAt(nr) === '1';
  }

  _zeigeLevel(i, v, l) {
    const p = this._p[i];
    const pct = (100 * Math.max(0, Math.min(l.stufen, v))) / l.stufen;
    p.fuell.style.height = pct + '%';
    p.daumen.style.bottom = pct + '%';
    p.speed.textContent = String(v);
    this._wert[i] = v;
  }

  _zeigeZustand() {
    const e = this._e;
    this._online = this._pruefeOnline();
    e.offline.style.display = this._online ? 'none' : 'block';
    e.dot.classList.toggle('aus', !this._online);
    e.dot.title = this._online ? 'Zentrale online' : 'Zentrale offline';

    for (let i = 0; i < 2; i++) {
      const p = this._p[i];
      const l = this._loke(this._pan[i]);
      p.el.classList.toggle('gesperrt', !this._online);
      if (!l) continue;
      const st = this._zust[l.adr];
      const speed = st ? Number(st.state) : 0;
      const vor = st ? Number(st.attributes.richtung) === 1 : true;
      if (!this._zieht[i] && !isNaN(speed)) this._zeigeLevel(i, speed, l);
      p.vor.classList.toggle('an', !!st && vor);
      p.rueck.classList.toggle('an', !!st && !vor);
      for (const b of p.funk.children) b.classList.toggle('an', this._fAn(i, Number(b.dataset.nr)));
    }
  }

  // ---------------------------------------------------------------- Steuerung senden
  _pub(topic, payload) {
    return this._hass.callService('mqtt', 'publish', { topic, payload: String(payload) });
  }

  _pubR(topic, payload) {                          // retained, '' löscht die Nachricht im Broker
    return this._hass.callService('mqtt', 'publish', { topic, payload: String(payload), retain: true });
  }

  _pubLok(i, rest, payload) {
    const adr = this._pan[i];
    if (adr == null || !this._online) return;
    this._pub(`${this._cfg.basis}/lok/${adr}${rest}`, payload);
  }

  _richtung(i, r) {
    this._pubLok(i, '/richtung/set', r);
    if (this._linkAktiv()) this._pubLok(1 - i, '/richtung/set', r);
  }

  // Geschwindigkeit senden. Bei Verknüpfung fährt die andere Lok gleich schnell (bezogen auf ihre Stufenzahl).
  _sendeSpeed(i, v, sofortAnzeigen) {
    const l = this._loke(this._pan[i]);
    if (!l) return;
    this._lastSend[i] = Date.now();
    if (sofortAnzeigen) this._zeigeLevel(i, v, l);
    this._pubLok(i, '/speed/set', Math.round(Number(v)));
    if (this._linkAktiv()) {
      const o = 1 - i;
      const lo = this._loke(this._pan[o]);
      if (lo) {
        const vo = Math.round((v / l.stufen) * lo.stufen);
        this._zeigeLevel(o, vo, lo);
        this._pubLok(o, '/speed/set', vo);
      }
    }
  }

  _sendeGedrosselt(i, v) {
    this._pend[i] = v;
    const jetzt = Date.now();
    if (jetzt - this._lastSend[i] > 120) {
      this._sendeSpeed(i, v, false);
    } else if (!this._tm[i]) {
      this._tm[i] = setTimeout(() => { this._tm[i] = null; this._sendeSpeed(i, this._pend[i], false); }, 120);
    }
  }

  _stufe(i, d) {
    const l = this._loke(this._pan[i]);
    if (!l || !this._online) return;
    this._sendeSpeed(i, Math.max(0, Math.min(l.stufen, this._wert[i] + d)), true);
  }

  _sliderEreignis(i, ev, ende) {
    const l = this._loke(this._pan[i]);
    if (!l || !this._online) return;
    const r = this._p[i].slider.getBoundingClientRect();
    if (r.height <= 0) return;
    const frac = Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / r.height));
    const v = Math.round(frac * l.stufen);
    this._zeigeLevel(i, v, l);
    if (this._linkAktiv()) {
      const lo = this._loke(this._pan[1 - i]);
      if (lo) this._zeigeLevel(1 - i, Math.round(frac * lo.stufen), lo);
    }
    if (ende) this._sendeSpeed(i, v, false); else this._sendeGedrosselt(i, v);
  }

  // ---------------------------------------------------------------- Geräte per MQTT-Discovery anlegen
  // Liefert alle Discovery-Einträge einer Lok: [{ topic, payload }]
  _entitaeten(cfg) {
    const b = this._cfg.basis;
    const adr = cfg.adr;
    const p = `dcc_lok${adr}`;
    const geraet = { identifiers: [`dcc_lok_${adr}`], name: cfg.name, manufacturer: 'DCC-Zentrale', model: 'ESP32-S3' };
    const basis = (extra, mitVerfuegbarkeit = true) => {
      const o = Object.assign({ device: geraet, has_entity_name: true }, extra);
      if (mitVerfuegbarkeit) o.availability_topic = `${b}/status`;
      return o;
    };
    const l = (rest) => `${b}/lok/${adr}${rest}`;
    const liste = [];

    liste.push({ topic: `homeassistant/fan/${p}_fahrt/config`, payload: basis({
      name: 'Fahrt', unique_id: `${p}_fahrt`,
      command_topic: l('/fan/set'), state_topic: l('/fan'),
      percentage_command_topic: l('/speed/set'), percentage_state_topic: l('/speed'),
      speed_range_min: 1, speed_range_max: cfg.stufen,
      direction_command_topic: l('/richtung/set'), direction_state_topic: l('/richtung'),
      icon: 'mdi:train' }) });

    liste.push({ topic: `homeassistant/button/${p}_nothalt/config`, payload: basis({
      name: 'Nothalt', unique_id: `${p}_nothalt`, command_topic: l('/nothalt'),
      payload_press: 'STOP', icon: 'mdi:alert-octagon' }) });

    liste.push({ topic: `homeassistant/sensor/${p}_zustand/config`, payload: basis({
      name: 'Zustand', unique_id: `${p}_zustand`, state_topic: l('/zustand'),
      value_template: '{{ value_json.speed }}', json_attributes_topic: l('/zustand'),
      entity_category: 'diagnostic', icon: 'mdi:speedometer' }) });

    // Info-Sensor ohne availability: bleibt auch bei ausgeschalteter Zentrale lesbar
    liste.push({ topic: `homeassistant/sensor/${p}_info/config`, payload: basis({
      name: 'Info', unique_id: `${p}_info`, state_topic: l('/info'),
      value_template: '{{ value_json.name }}', json_attributes_topic: l('/info'),
      entity_category: 'diagnostic', icon: 'mdi:information-outline' }, false) });

    for (const f of cfg.f) {
      const nr = Number(f[0]);
      const name = String(f[1]);
      if (Number(f[2])) {
        liste.push({ topic: `homeassistant/button/${p}_f${nr}t/config`, payload: basis({
          name, unique_id: `${p}_f${nr}t`, command_topic: l(`/f/${nr}/press`), payload_press: 'PRESS' }) });
      } else {
        liste.push({ topic: `homeassistant/switch/${p}_f${nr}/config`, payload: basis({
          name, unique_id: `${p}_f${nr}`, command_topic: l(`/f/${nr}/set`), state_topic: l(`/f/${nr}`) }) });
      }
    }
    return liste;
  }

  // Konfiguration, die die Zentrale und die Karte lesen (klein halten: die Zentrale puffert max. 2 KB)
  _infoPayload(cfg) {
    const o = { dcc_info: true, adr: cfg.adr, name: cfg.name, stufen: cfg.stufen, f: cfg.f };
    if (cfg.img) o.img = cfg.img;
    return JSON.stringify(o);
  }

  async _veroeffentliche(cfg, alt) {
    const neu = this._entitaeten(cfg);
    if (alt) {                                      // entfernte oder umgestellte Funktionen aufräumen
      const behalten = new Set(neu.map((x) => x.topic));
      for (const x of this._entitaeten(alt)) if (!behalten.has(x.topic)) await this._pubR(x.topic, '');
    }
    for (const x of neu) await this._pubR(x.topic, JSON.stringify(x.payload));
    await this._pubR(`${this._cfg.basis}/lok/${cfg.adr}/info`, this._infoPayload(cfg));
  }

  async _loesche(lok) {
    if (!lok || !confirm(`Lok "${lok.name}" (Adresse ${lok.adr}) wirklich löschen?`)) return;
    this._e.dlg.close();
    for (const x of this._entitaeten(lok)) await this._pubR(x.topic, '');
    await this._pubR(`${this._cfg.basis}/lok/${lok.adr}/info`, '');
  }

  // ---------------------------------------------------------------- Dialog: Lok anlegen / bearbeiten
  _oeffneDialog(lok) {
    const e = this._e;
    this._bearbeite = lok || null;
    e.dlgTitel.textContent = lok ? 'Lok bearbeiten' : 'Neue Lok';
    e.fName.value = lok ? lok.name : '';
    e.fAdr.value = lok ? lok.adr : '';
    e.fAdr.disabled = !!lok;                       // Adresse ist die Identität der Lok
    e.fStufen.value = lok ? String(lok.stufen) : '126';
    e.fImg.value = lok ? lok.img || '' : '';
    e.del.style.display = lok ? '' : 'none';
    e.fListe.innerHTML = '';
    const liste = lok ? lok.f : [[0, 'Licht', 0, 'licht']];
    for (const f of liste) this._addFunktionsZeile(Number(f[0]), String(f[1]), Number(f[2]), f[3] || '');
    e.dlg.showModal();
  }

  _naechsteFnr() {
    const benutzt = [...this._e.fListe.querySelectorAll('.nr')].map((i) => Number(i.value));
    let n = 0;
    while (benutzt.includes(n) && n < 32) n++;
    return n;
  }

  _addFunktionsZeile(nr, name, typ, icon) {
    const row = el('div', 'frow');
    row.innerHTML = `
      <input class="nr" type="number" min="0" max="32" inputmode="numeric" placeholder="F">
      <input class="nm" placeholder="Name (z. B. Licht)">
      <button type="button" class="x" title="Entfernen">✕</button>
      <div class="sub">
        <select class="ty"><option value="0">Schalter</option><option value="1">Taster</option></select>
        <select class="ic"><option value="">Symbol: automatisch</option></select>
      </div>`;
    const ic = row.querySelector('.ic');
    for (const [k, v] of Object.entries(ICONS)) ic.appendChild(Object.assign(el('option'), { value: k, textContent: v[0] }));
    row.querySelector('.nr').value = nr;
    row.querySelector('.nm').value = name;
    row.querySelector('.ty').value = String(typ);
    ic.value = icon || '';
    row.querySelector('.x').addEventListener('click', () => row.remove());
    this._e.fListe.appendChild(row);
  }

  async _speichere() {
    const e = this._e;
    const adr = parseInt(e.fAdr.value, 10);
    if (!(adr >= 1 && adr <= 127)) { alert('Adresse muss zwischen 1 und 127 liegen.'); return; }
    if (!this._bearbeite && this._loks.some((l) => l.adr === adr)) {
      alert(`Adresse ${adr} ist schon vergeben. Zum Ändern die Lok auswählen und ✎ drücken.`);
      return;
    }
    const name = e.fName.value.trim() || `Lok ${adr}`;
    const f = [];
    const gesehen = new Set();
    for (const row of e.fListe.children) {
      const nr = parseInt(row.querySelector('.nr').value, 10);
      if (!(nr >= 0 && nr <= 32) || gesehen.has(nr)) continue;
      gesehen.add(nr);
      const nm = row.querySelector('.nm').value.trim() || `F${nr}`;
      const eintrag = [nr, nm, parseInt(row.querySelector('.ty').value, 10)];
      const ik = row.querySelector('.ic').value;
      if (ik) eintrag.push(ik);
      f.push(eintrag);
    }
    f.sort((a, b) => a[0] - b[0]);
    const img = e.fImg.value.trim();
    const cfg = {
      adr, name, stufen: parseInt(e.fStufen.value, 10), f,
      img: /^(\/|https?:\/\/)/.test(img) ? img : '',
    };

    e.save.disabled = true;
    try {
      await this._veroeffentliche(cfg, this._bearbeite);
      this._pending = adr;                          // danach diese Lok im gewählten Control anzeigen
      e.dlg.close();
    } catch (err) {
      alert('Speichern fehlgeschlagen: ' + (err && err.message ? err.message : err));
    } finally {
      e.save.disabled = false;
    }
  }

  // ---------------------------------------------------------------- CV-Menü
  _cvLies(adr) {
    try { return JSON.parse(window.localStorage.getItem('dcc_cv_' + adr) || '{}'); } catch (_) { return {}; }
  }
  _cvMerke(adr, cv, wert) {
    const o = this._cvLies(adr);
    o[cv] = wert;
    try { window.localStorage.setItem('dcc_cv_' + adr, JSON.stringify(o)); } catch (_) { /* ignorieren */ }
  }

  _oeffneCv(lok) {
    this._cvLok = lok;
    this._cvModus = 0;
    this._cvBusy = false;
    this._cvAbstand = this._cvAbstand || { pom: 350, svc: 1000 };
    this._e.cvTitel.textContent = `CV programmieren: #${lok.adr} ${lok.name}`;
    this._cvModusSetzen(0);
    this._e.cvdlg.showModal();
  }

  _cvModusSetzen(m) {
    this._cvModus = m;
    const e = this._e;
    e.cvPom.classList.toggle('an', m === 0);
    e.cvSvc.classList.toggle('an', m === 1);
    e.cvHinweis.classList.toggle('warn', m === 1);
    e.cvHinweis.textContent = m === 0
      ? `Betrieb (POM): Die Befehle gehen an die Adresse ${this._cvLok.adr}, die Lok steht auf dem Gleis. Lesen ist nicht möglich, ungültige Werte ignoriert der Decoder still.`
      : 'Programmiergleis (Service-Mode): Es gibt keine Adresse, JEDER Decoder am Gleis führt den Befehl aus. Nur diese eine Lok darf auf dem Gleis stehen, und der Strom sollte begrenzt sein. Die Zentrale kann keine Quittung des Decoders lesen.';
    e.cvStatus.textContent = 'Wert eintragen und auf Senden tippen.';
    this._cvBauen();
  }

  _cvStatusText(t) { this._e.cvStatus.textContent = t; }

  _cvBauen() {
    const liste = this._e.cvListe;
    liste.innerHTML = '';
    const bekannt = this._cvLies(this._cvLok.adr);
    for (const g of CV_GRUPPEN) {
      const d = el('details', 'cvgruppe');
      if (g.offen) d.open = true;
      d.appendChild(el('summary', null, g.titel));
      for (const def of g.cvs) d.appendChild(this._cvZeile(def, bekannt));
      liste.appendChild(d);
    }
    // freie CV für alles, was oben fehlt
    const d = el('details', 'cvgruppe');
    d.appendChild(el('summary', null, 'Freie CV'));
    const z = el('div', 'cvzeile');
    const ein = el('div', 'cvein');
    const cv = Object.assign(el('input'), { type: 'number', min: 1, max: 1024, placeholder: 'CV (1-1024)' });
    const wert = Object.assign(el('input'), { type: 'number', min: 0, max: 255, placeholder: 'Wert (0-255)' });
    const knopf = el('button', 'sende', 'Senden');
    const hint = el('div', 'cvhint', 'Für CVs, die nicht in der Liste stehen.');
    knopf.addEventListener('click', () => {
      const c = parseInt(cv.value, 10), w = parseInt(wert.value, 10);
      if (!(c >= 1 && c <= 1024 && w >= 0 && w <= 255)) { hint.textContent = 'CV 1-1024 und Wert 0-255 eintragen.'; hint.classList.add('fehler'); return; }
      hint.classList.remove('fehler'); hint.textContent = '';
      this._cvSende([{ aktion: 3, cv: c, wert: w }]);
    });
    ein.append(cv, wert, knopf);
    z.append(ein, hint);
    d.appendChild(z);
    liste.appendChild(d);
  }

  _cvZeile(def, bekannt) {
    const z = el('div', 'cvzeile');
    const name = el('div', 'cvname');
    name.append(el('b', null, 'CV' + def.cv), document.createTextNode(def.name));
    if (def.std != null) name.appendChild(el('span', 'cvstd', 'Standard ' + def.std));
    const hint = el('div', 'cvhint');
    const ein = el('div', 'cvein');
    z.append(name, ein, hint);
    const zuletzt = bekannt[def.cv];
    const zeigeZuletzt = () => { if (hint.dataset.fehler !== '1') hint.textContent = zuletzt != null ? `zuletzt von hier geschrieben: ${zuletzt}` : (def.hinweis || ''); };

    // Feste Werte (Werkseinstellung, Firmware-Update): nur ein Knopf mit Rückfrage
    if (def.fest != null) {
      const knopf = el('button', 'rot', def.knopf);
      knopf.addEventListener('click', () => {
        if (!confirm(def.warnung)) return;
        this._cvSende([{ aktion: 3, cv: def.cv, wert: def.fest }]);
      });
      ein.appendChild(knopf);
      hint.textContent = def.hinweis || '';
      return z;
    }

    // CV29: Schalter statt Zahl
    if (def.bits) {
      const start = zuletzt != null ? zuletzt : def.std;
      const box = el('div', 'cvbits');
      const checks = def.bits.map(([bit, text]) => {
        const l = el('label');
        const c = Object.assign(el('input'), { type: 'checkbox', checked: ((start >> bit) & 1) === 1 });
        l.append(c, document.createTextNode(text));
        box.appendChild(l);
        return [bit, c];
      });
      const wert = () => checks.reduce((a, [bit, c]) => a | (c.checked ? 1 << bit : 0), 0);
      const anzeige = el('span', null);
      const knopf = el('button', 'sende', 'Senden');
      const aktualisiere = () => {
        const w = wert();
        anzeige.textContent = `CV29 = ${w}`;
        const lang = (w >> 5) & 1;
        hint.dataset.fehler = lang ? '1' : '0';
        hint.classList.toggle('fehler', !!lang);
        hint.textContent = lang ? 'Achtung: Mit langer Adresse kann die Zentrale diese Lok nicht mehr fahren (nur Adressen bis 127). Zurück geht es nur am Programmiergleis.' : '';
        if (!lang) zeigeZuletzt();
      };
      checks.forEach(([, c]) => c.addEventListener('change', aktualisiere));
      knopf.addEventListener('click', () => this._cvSende([{ aktion: 3, cv: 29, wert: wert() }]));
      ein.append(anzeige, knopf);
      ein.style.justifyContent = 'space-between';
      ein.style.alignItems = 'center';
      z.insertBefore(box, ein);
      aktualisiere();
      return z;
    }

    // normale CV: Zahl eintragen
    const input = Object.assign(el('input'), { type: 'number', min: def.min, max: def.max, placeholder: `${def.min}-${def.max}` });
    input.setAttribute('inputmode', 'numeric');
    const knopf = el('button', 'sende', 'Senden');
    knopf.disabled = true;
    ein.append(input, knopf);
    zeigeZuletzt();
    input.addEventListener('input', () => {
      const t = input.value.trim();
      const v = parseInt(t, 10);
      const gueltig = t !== '' && Number.isInteger(v) && v >= def.min && v <= def.max;
      knopf.disabled = !gueltig;
      hint.dataset.fehler = !gueltig && t !== '' ? '1' : '0';
      hint.classList.toggle('fehler', !gueltig && t !== '');
      if (t === '') { zeigeZuletzt(); return; }
      hint.textContent = gueltig ? (def.info ? def.info(v) : '') : `Erlaubt ist ${def.min} bis ${def.max}.`;
    });
    knopf.addEventListener('click', () => {
      const v = parseInt(input.value, 10);
      if (def.adresse) this._cvSende([{ aktion: 1, cv: 1, wert: v }]);
      else this._cvSende([{ aktion: 3, cv: def.cv, wert: v }]);
    });
    return z;
  }

  // Befehle nacheinander an die Zentrale senden (MQTT dcc/prog/set), mit Pause dazwischen
  async _cvSende(befehle) {
    if (this._cvBusy) return;
    if (!this._online) { this._cvStatusText('Die Zentrale ist offline, es wurde nichts gesendet.'); return; }
    const lok = this._cvLok;
    this._cvBusy = true;
    for (const k of this._e.cvListe.querySelectorAll('button')) k.disabled = true;
    try {
      for (const b of befehle) {
        await this._pub(`${this._cfg.basis}/prog/set`, JSON.stringify({
          aktion: b.aktion, modus: this._cvModus, lok: lok.adr, cv: b.cv, wert: b.wert,
        }));
        this._cvMerke(lok.adr, b.cv, b.wert);
        const wartezeit = (this._cvModus ? this._cvAbstand.svc : this._cvAbstand.pom) * (b.aktion === 1 ? 2 : 1);
        this._cvStatusText(`Gesendet: CV${b.cv} = ${b.wert} (${this._cvModus ? 'Programmiergleis' : 'Betrieb, Adresse ' + lok.adr}). Eine Bestätigung gibt es nicht, prüfe die Wirkung an der Lok.`);
        await new Promise((r) => setTimeout(r, wartezeit));
      }
      if (befehle.some((b) => b.aktion === 1) && !this._cvModus) {
        this._cvStatusText('Adresse gesendet. Die Lok hört jetzt auf die neue Adresse: lege sie in der Karte mit dieser Adresse neu an (＋ Neue Lok) und lösche die alte.');
      }
    } catch (err) {
      this._cvStatusText('Senden fehlgeschlagen: ' + (err && err.message ? err.message : err));
    } finally {
      this._cvBusy = false;
      this._cvBauen();
    }
  }

  // ---------------------------------------------------------------- Merken der Auswahl
  _lies(k) { try { return window.localStorage.getItem('dcc_lok_karte_' + k); } catch (_) { return null; } }
  _schreibe(k, v) { try { window.localStorage.setItem('dcc_lok_karte_' + k, String(v)); } catch (_) { /* ignorieren */ } }
}

if (typeof customElements !== 'undefined') {
  customElements.define('dcc-lok-karte', DccLokKarte);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'dcc-lok-karte',
    name: 'DCC Lok-Karte',
    description: 'Fahrpult im Z21-Stil: Lok auswählen, fahren, Funktionen schalten',
  });
}
