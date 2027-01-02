/* DCC CV-Karte für Home Assistant (Lovelace Custom Card): Decoder programmieren (CVs schreiben)
 *
 *  - Lok aus der Liste wählen (die in der Lok-Karte angelegten Loks) oder eine beliebige Adresse eintragen.
 *  - Betrieb (POM): Befehle gehen an die Adresse der Lok. Programmiergleis (Service-Mode): ohne Adresse.
 *  - Profile: "Eigener ESP32-Decoder" (alle CVs aus der CV-Anleitung, mit Bereichen, Standardwerten und
 *    Berechnungshilfen) und "Allgemein (NMRA)" für andere Decoder. Dazu eine freie CV.
 *  - Kurze Adresse (CV1) und lange Adresse (CV17, CV18, CV29 Bit 5, in der richtigen Reihenfolge).
 *  - Lesen und Quittieren geht nur auf dem Programmiergleis mit Strommessung (L298N). Die Zentrale meldet das
 *    Ergebnis über "dcc/prog/status". Die Karte merkt sich außerdem die Werte je Adresse (nur in diesem Browser).
 *
 * Voraussetzung: MQTT-Integration, Topic-Basis "dcc", Zentrale mit der Firmware, die "dcc/prog/set" versteht.
 * Optionen: basis (Standard "dcc"), status_entity (Status-Sensor der Zentrale, Standard "sensor.dcc_zentrale_status")
 */
const KARTEN_VERSION = 'v7 (Adressänderung wird in HA übernommen)';
console.info('%c DCC CV-Karte ' + KARTEN_VERSION, 'color:#03a9f4;font-weight:bold');

const prozent = (v) => `${Math.round((v * 100) / 255)} % PWM`;

// ---------------------------------------------------------------------------
// CV-Profile
// def: cv, name, min, max, std, info(v) = Berechnungshilfe, hinweis
//      adresse: kurze Adresse (CV1 + CV29 Bit 5 aus), lang: lange Adresse (CV17, CV18, CV29 Bit 5 an)
//      bits: Schalter für ein Bit-Feld, fest: fester Wert mit Rückfrage (Werkseinstellung, Update)
// ---------------------------------------------------------------------------
const CV29_BITS = [
  [0, 'Fahrtrichtung umkehren (Motor und Licht)'],
  [1, '28 Fahrstufen (aus = 14)'],
  [2, 'Analogbetrieb erlaubt'],
  [5, 'Lange Adresse (CV17/18) statt kurzer (CV1)'],
];

// Ausgänge des eigenen Decoders: CV70..79. Wert = Funktion 0..28, +32 nur vorwärts, +64 nur rückwärts, 255 = unbenutzt
const AUSGAENGE = [
  ['LV (Licht vorne)', 32], ['LH (Licht hinten)', 64], ['LZ (Zusatzlicht)', 0], ['ZF1', 1], ['ZF2', 2], ['ZF3', 3],
  ['ZF4', 255], ['GP8', 255], ['GP9 / Servo 1', 255], ['GP10 / Servo 2', 255],
].map(([name, std], i) => ({ cv: 70 + i, name, std, min: 0, max: 255, ausgang: true }));

const PROFILE = {
  esp32: {
    name: 'Eigener ESP32-Decoder',
    gruppen: [
      { titel: 'Adresse und Konfiguration', offen: true, cvs: [
        { cv: 1, name: 'Kurze Adresse', min: 1, max: 127, std: 61, adresse: true,
          hinweis: 'Stellt zugleich auf die kurze Adresse um (CV29 Bit 5 aus). Danach hört die Lok auf die neue Adresse.' },
        { name: 'Lange Adresse (CV17, CV18, CV29)', min: 128, max: 10239, lang: true,
          hinweis: 'Schreibt CV17, dann CV18, zuletzt CV29 Bit 5 an, in dieser Reihenfolge.' },
        { cv: 17, name: 'Lange Adresse, oberes Byte', min: 192, max: 231, std: 192,
          info: (v) => `Adressbereich ab ${(v - 192) * 256}`, hinweis: 'Einzeln nur nötig, wenn du CV17/CV18 von Hand setzen willst.' },
        { cv: 18, name: 'Lange Adresse, unteres Byte', min: 0, max: 255, std: 0 },
        { cv: 29, name: 'Konfiguration (Bits)', min: 0, max: 255, std: 6, bits: CV29_BITS },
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
      { titel: 'Ausgänge (welche Taste schaltet was)', cvs: AUSGAENGE },
      { titel: 'Funk (drahtlose Übertragung)', cvs: [
        { cv: 60, name: 'Funk', min: 0, max: 2, std: 0,
          auswahl: [[0, 'Aus'], [1, 'Zusätzlich zum DCC-Gleis'], [2, 'Auch ohne DCC (z. B. Gleichspannung)']],
          hinweis: 'Zum Einschalten am Gleis programmieren. Bei 2 fährt die Lok nicht analog.' },
        { cv: 61, name: 'Funkkanal (WLAN)', min: 1, max: 13, std: 1,
          info: (v) => `Kanal ${v}, muss zur Zentrale passen, wirkt nach einem Neustart` },
      ] },
      { titel: 'Servos (nur mit SERVOS = true)', cvs: [
        { cv: 50, name: 'Servo 1: Position aus', min: 50, max: 250, std: 200, info: (v) => `${(v / 100).toFixed(2)} ms Impulsbreite` },
        { cv: 51, name: 'Servo 1: Position an', min: 50, max: 250, std: 100, info: (v) => `${(v / 100).toFixed(2)} ms Impulsbreite` },
        { cv: 52, name: 'Servo 2: Position aus', min: 50, max: 250, std: 100, info: (v) => `${(v / 100).toFixed(2)} ms Impulsbreite` },
        { cv: 53, name: 'Servo 2: Position an', min: 50, max: 250, std: 200, info: (v) => `${(v / 100).toFixed(2)} ms Impulsbreite` },
        { cv: 54, name: 'Servo-Tempo', min: 0, max: 255, std: 15,
          info: (v) => (v === 0 ? 'sofort' : `${((1000 / v) * 0.02).toFixed(1)} s für 1000 µs Weg`) },
        { cv: 55, name: 'Servo-Signal abschalten nach', min: 0, max: 255, std: 10,
          info: (v) => (v === 0 ? 'Signal bleibt dauerhaft an' : `${(v / 10).toFixed(1)} s`) },
      ] },
      { titel: 'Sonderfunktionen', cvs: [
        { cv: 98, name: 'Funk für 10 Minuten einschalten', min: 1, max: 13, nurSchreiben: true,
          hinweis: 'Wert = WLAN-Kanal der Zentrale. Nur nötig bei CV60 = 0, wird nicht gespeichert. Unter "Per Funk" setzt die Zentrale den Kanal selbst.' },
        { cv: 8, name: 'Werkseinstellung', fest: 8, knopf: 'Zurücksetzen',
          warnung: 'Setzt ALLE CVs auf die Standardwerte zurück, auch die Adresse (dann gilt wieder LOK_ADRESSE aus Defines.h). Wirklich zurücksetzen?' },
        { cv: 99, name: 'Firmware-Update per WLAN', fest: 42, knopf: 'Update starten',
          hinweis: 'Die Lok startet neu, das Licht blinkt. Dann am Handy oder PC mit dem WLAN "Lok-Update" verbinden (Passwort dccupdate) und http://192.168.4.1 öffnen.',
          warnung: 'Die Lok fährt im Update-Modus nicht und startet nach 10 Minuten ohne Aktivität wieder normal. Update-Modus jetzt starten?' },
      ] },
    ],
  },
  nmra: {
    name: 'Allgemein (NMRA-Standard)',
    gruppen: [
      { titel: 'Adresse und Konfiguration', offen: true, cvs: [
        { cv: 1, name: 'Kurze Adresse', min: 1, max: 127, std: 3, adresse: true,
          hinweis: 'Stellt zugleich auf die kurze Adresse um (CV29 Bit 5 aus).' },
        { name: 'Lange Adresse (CV17, CV18, CV29)', min: 128, max: 10239, lang: true,
          hinweis: 'Schreibt CV17, dann CV18, zuletzt CV29 Bit 5 an.' },
        { cv: 29, name: 'Konfiguration (Bits)', min: 0, max: 255, std: 6, bits: CV29_BITS,
          hinweis: 'Achtung: Hier wird das ganze Byte geschrieben. Andere Decoder nutzen weitere Bits, die dann auf 0 gesetzt werden.' },
      ] },
      { titel: 'Fahrverhalten', cvs: [
        { cv: 2, name: 'Anfahrspannung (Vstart)', min: 0, max: 255, std: 3 },
        { cv: 3, name: 'Anfahrverzögerung', min: 0, max: 255, std: 3 },
        { cv: 4, name: 'Bremsverzögerung', min: 0, max: 255, std: 3 },
        { cv: 5, name: 'Höchstgeschwindigkeit (Vhigh)', min: 0, max: 255, std: 255 },
        { cv: 6, name: 'Mittengeschwindigkeit (Vmid)', min: 0, max: 255, std: 0 },
      ] },
      { titel: 'Sonderfunktionen', cvs: [
        { cv: 8, name: 'Werkseinstellung (Wert 8)', fest: 8, knopf: 'Zurücksetzen',
          warnung: 'Bei den meisten Decodern setzt CV8 = 8 alle CVs zurück, auch die Adresse. Wirklich zurücksetzen?' },
      ] },
    ],
  },
};

const KARTE_STIL = `
  :host { display: block; height: 100%; --akzent: var(--primary-color, #03a9f4); --auf-akzent: var(--text-primary-color, #fff); }
  * { box-sizing: border-box; }
  ha-card { display: block; min-height: 100%; }
  button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
  button:disabled { opacity: .4; cursor: default; }
  input, select { font: inherit; padding: 9px; border-radius: 8px; border: 1px solid var(--divider-color, #888);
                  background: var(--secondary-background-color, #eee); color: var(--primary-text-color, #000); }
  .app { padding: 12px max(12px, env(safe-area-inset-right)) 12px max(12px, env(safe-area-inset-left)); }
  .top { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
  .titel { font-weight: 600; font-size: 1.1em; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: #43a047; }
  .dot.aus { background: #e53935; }
  .reihe { display: flex; gap: 8px; margin-bottom: 8px; }
  .reihe > * { flex: 1; min-width: 0; }
  label.kl { display: block; font-size: .78em; color: var(--secondary-text-color); margin: 2px 0 3px; }
  .modus { display: flex; gap: 6px; margin: 4px 0 8px; }
  .modus button { flex: 1; padding: 10px 6px; border-radius: 10px; border: 1px solid var(--divider-color, #888); background: none; font-size: .88em; }
  .modus button.an { background: var(--akzent); border-color: transparent; color: var(--auf-akzent); font-weight: 600; }
  .hinweis { padding: 8px 10px; border-radius: 8px; font-size: .82em; margin-bottom: 8px; background: var(--secondary-background-color, #eee); }
  .hinweis.warn { background: #ffa600; color: #000; }
  .offline { display: none; margin-bottom: 8px; padding: 8px 12px; border-radius: 8px; background: #ffa600; color: #000; font-size: .85em; }
  details.gruppe { border-top: 1px solid var(--divider-color, #888); }
  details.gruppe > summary { padding: 11px 2px; font-weight: 600; cursor: pointer; }
  .zeile { padding: 8px 0; border-bottom: 1px dashed var(--divider-color, #888); }
  .name { font-size: .92em; }
  .name b { color: var(--akzent); margin-right: 6px; }
  .name .std { margin-left: 6px; font-size: .78em; color: var(--secondary-text-color); }
  .ein { display: flex; gap: 6px; margin-top: 5px; }
  .ein input { flex: 1; min-width: 0; }
  .ein button { flex: 0 0 auto; padding: 0 14px; min-height: 40px; border-radius: 8px; border: 1px solid var(--divider-color, #888); background: none; }
  .ein button.sende { background: var(--akzent); border-color: transparent; color: var(--auf-akzent); font-weight: 600; }
  .ein button.rot { border-color: #e53935; color: #e53935; }
  .hint { font-size: .75em; color: var(--secondary-text-color); min-height: 1.1em; margin-top: 3px; }
  .hint.fehler { color: #e53935; }
  .bits label { display: flex; align-items: center; gap: 8px; margin: 6px 0; font-size: .85em; }
  .bits input { width: auto; }
  .status { position: sticky; bottom: 0; margin-top: 10px; padding: 8px 10px; border-radius: 8px; font-size: .82em; min-height: 2.4em;
            background: var(--secondary-background-color, #eee); border: 1px solid var(--divider-color, #888); }
  .ver { font-size: .62em; color: var(--secondary-text-color); text-align: right; opacity: .7; margin-top: 6px; }
`;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

class DccCvKarte extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._built = false;
    this._loks = [];
    this._online = true;
    this._modus = 0;
    this._profil = 'esp32';
    this._busy = false;
    this._loksKey = '';
  }

  setConfig(config) {
    this._cfg = Object.assign({ basis: 'dcc', status_entity: 'sensor.dcc_zentrale_status' }, config || {});
    if (!this._built) this._baue();
  }

  getCardSize() { return 12; }
  getGridOptions() { return { columns: 12, rows: 'auto' }; }
  static getStubConfig() { return {}; }

  set hass(h) {
    this._hass = h;
    if (this._built) this._aktualisiere();
  }

  // ---------------------------------------------------------------- Aufbau
  _baue() {
    const profile = Object.entries(PROFILE).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join('');
    this.shadowRoot.innerHTML = `
      <style>${KARTE_STIL}</style>
      <ha-card>
        <div class="app">
          <div class="top"><span class="titel">CV programmieren</span><span id="dot" class="dot"></span><span id="progStrom" style="margin-left:auto;opacity:.75"></span></div>
          <div id="offline" class="offline">Zentrale offline: Es kann nichts gesendet werden.</div>
          <div class="reihe">
            <div><label class="kl">Decoder-Profil</label><select id="profil">${profile}</select></div>
            <div><label class="kl">Lok</label><select id="lok"></select></div>
          </div>
          <div id="freiZeile" class="reihe" style="display:none">
            <div><label class="kl">Adresse (1-10239)</label><input id="adrFrei" type="number" min="1" max="10239" inputmode="numeric" placeholder="z. B. 3"></div>
          </div>
          <div class="modus">
            <button id="pom" class="an">Betrieb (POM)</button>
            <button id="svc">Programmiergleis</button>
            <button id="funk">Per Funk</button>
          </div>
          <div id="hinweis" class="hinweis"></div>
          <div id="funkKnoepfe" class="modus" style="display:none">
            <button id="funkEin">📶 Funk 10 min</button>
            <button id="alleLesen">Alle CVs lesen</button>
            <button id="alleSchreiben">Geänderte schreiben</button>
          </div>
          <div id="liste"></div>
          <div id="status" class="status">Wert eintragen und auf Senden tippen.</div>
          <div class="ver">CV-Karte ${KARTEN_VERSION}</div>
        </div>
      </ha-card>`;
    const q = (id) => this.shadowRoot.getElementById(id);
    this._e = {};
    ['dot', 'offline', 'profil', 'lok', 'freiZeile', 'adrFrei', 'pom', 'svc', 'funk', 'funkEin', 'funkKnoepfe', 'alleLesen', 'alleSchreiben', 'hinweis', 'liste', 'status']
      .forEach((id) => (this._e[id] = q(id)));
    const e = this._e;

    this._profil = this._lies('profil') || 'esp32';
    if (!PROFILE[this._profil]) this._profil = 'esp32';
    e.profil.value = this._profil;
    e.profil.addEventListener('change', () => { this._profil = e.profil.value; this._schreibe('profil', this._profil); this._bauListe(); });
    e.lok.addEventListener('change', () => { this._schreibe('lok', e.lok.value); this._lokGewaehlt(); });
    e.adrFrei.addEventListener('input', () => { this._schreibe('frei', e.adrFrei.value); this._bauListe(); this._modusText(); });
    e.pom.addEventListener('click', () => this._modusSetzen(0));
    e.svc.addEventListener('click', () => this._modusSetzen(1));
    e.funk.addEventListener('click', () => this._modusSetzen(4));
    e.funkEin.addEventListener('click', () => this._funkEinschalten());
    e.alleLesen.addEventListener('click', () => this._sende([{ aktion: 6, cv: 0, wert: 0 }]));
    e.alleSchreiben.addEventListener('click', () => this._geaenderteSchreiben());
    e.adrFrei.value = this._lies('frei') || '';

    this._built = true;
    this._baueLokListe();
    this._modusSetzen(0);
    if (this._hass) this._aktualisiere();
  }

  _aktualisiere() {
    const loks = [];
    for (const st of Object.values(this._hass.states)) {
      const a = st.attributes;
      if (a && a.dcc_info === true) loks.push({ adr: Number(a.adr), name: String(a.name) });
    }
    // Nach einer Adressänderung melden die Zustände kurz noch den alten Stand
    const u = this._umzug;
    if (u) {
      const alteWeg = !loks.some((l) => l.adr === u.alt);
      if ((alteWeg && loks.some((l) => l.adr === u.neu)) || Date.now() > u.bis) this._umzug = null;
      else {
        for (let i = loks.length - 1; i >= 0; i--) if (loks[i].adr === u.alt || loks[i].adr === u.neu) loks.splice(i, 1);
        loks.push({ adr: u.neu, name: u.name });
      }
    }
    loks.sort((x, y) => x.adr - y.adr);
    const key = JSON.stringify(loks);
    if (key !== this._loksKey) { this._loksKey = key; this._loks = loks; this._baueLokListe(); }

    const se = this._hass.states[this._cfg.status_entity];
    this._online = se ? se.state === 'online' : true;
    this._e.dot.classList.toggle('aus', !this._online);
    this._e.offline.style.display = this._online ? 'none' : 'block';
    const strom = Object.values(this._hass.states).find((x) => x.attributes && x.attributes.dcc_progstrom);
    this.shadowRoot.getElementById('progStrom').textContent = strom
      ? `Prog.-Gleis: ${strom.attributes.ma} mA (zuletzt max. ${strom.attributes.max} mA)` : '';
  }

  _baueLokListe() {
    const sel = this._e.lok;
    const gespeichert = this._lies('lok');
    sel.innerHTML = '';
    for (const l of this._loks) sel.appendChild(Object.assign(el('option'), { value: String(l.adr), textContent: `#${l.adr} ${l.name}` }));
    sel.appendChild(Object.assign(el('option'), { value: 'frei', textContent: 'Andere Adresse …' }));
    const vorhanden = [...sel.options].some((o) => o.value === gespeichert);
    sel.value = vorhanden ? gespeichert : (this._loks.length ? String(this._loks[0].adr) : 'frei');
    this._lokGewaehlt();
  }

  _lokGewaehlt() {
    this._e.freiZeile.style.display = this._e.lok.value === 'frei' ? 'flex' : 'none';
    this._bauListe();
    this._modusText();
  }

  // Zieladresse für den Betrieb (POM); null, wenn ungültig
  _ziel() {
    const v = this._e.lok.value;
    const adr = v === 'frei' ? parseInt(this._e.adrFrei.value, 10) : parseInt(v, 10);
    return Number.isInteger(adr) && adr >= 1 && adr <= 10239 ? adr : null;
  }

  _modusSetzen(m) {
    this._modus = m;
    this._e.pom.classList.toggle('an', m === 0);
    this._e.svc.classList.toggle('an', m === 1);
    this._e.funk.classList.toggle('an', m === 4);
    this._e.funkKnoepfe.style.display = m === 4 ? 'flex' : 'none';
    this._e.hinweis.classList.toggle('warn', m === 1);
    this._bauListe();
    this._modusText();
    this._statusText('Wert eintragen und auf Senden tippen.');
  }

  _modusText() {
    const adr = this._ziel();
    if (this._modus === 4) {
      this._e.hinweis.textContent = `Per Funk (nur eigener ESP32-Decoder), Adresse ${adr || '?'}: Die Zentrale schaltet den Funk im Decoder über das Gleis ein (10 Minuten). Ohne DCC am Gleis muss CV60 im Decoder schon eingeschaltet sein.`;
      return;
    }
    this._e.hinweis.textContent = this._modus === 0
      ? (adr
        ? `Betrieb (POM): Die Befehle gehen an Adresse ${adr}, die Lok steht auf dem Gleis. Lesen geht nur am Programmiergleis, ungültige Werte ignoriert der Decoder still.`
        : 'Betrieb (POM): Bitte oben eine gültige Adresse wählen oder eintragen.')
      : 'Programmiergleis (Service-Mode): Es gibt keine Adresse, JEDER Decoder am Gleis führt den Befehl aus. Nur diese eine Lok darf auf dem Gleis stehen, und der Strom sollte begrenzt sein. Lesen und Quittung funktionieren nur, wenn in der Zentrale das Programmiergleis (L298N) aktiviert ist.';
  }

  _statusText(t) { this._e.status.textContent = t; }

  // ---------------------------------------------------------------- Merken (nur in diesem Browser)
  _cvLies(adr) {
    try { return JSON.parse(window.localStorage.getItem('dcc_cv_' + adr) || '{}'); } catch (_) { return {}; }
  }
  _cvMerke(adr, cv, wert) {
    const o = this._cvLies(adr);
    o[cv] = wert;
    try { window.localStorage.setItem('dcc_cv_' + adr, JSON.stringify(o)); } catch (_) { /* ignorieren */ }
  }
  _lies(k) { try { return window.localStorage.getItem('dcc_cv_karte_' + k); } catch (_) { return null; } }
  _schreibe(k, v) { try { window.localStorage.setItem('dcc_cv_karte_' + k, String(v)); } catch (_) { /* ignorieren */ } }

  // ---------------------------------------------------------------- CV-Liste
  _bauListe() {
    const liste = this._e.liste;
    liste.innerHTML = '';
    this._felder = [];
    this._funkKnopf();
    const adr = this._ziel();
    const bekannt = adr ? this._cvLies(adr) : {};
    for (const g of PROFILE[this._profil].gruppen) {
      const d = el('details', 'gruppe');
      if (g.offen) d.open = true;
      d.appendChild(el('summary', null, g.titel));
      for (const def of g.cvs) d.appendChild(this._zeile(def, bekannt));
      liste.appendChild(d);
    }
    liste.appendChild(this._freieCv());
  }

  _freieCv() {
    const d = el('details', 'gruppe');
    d.appendChild(el('summary', null, 'Freie CV'));
    const z = el('div', 'zeile');
    const ein = el('div', 'ein');
    const cv = Object.assign(el('input'), { type: 'number', min: 1, max: 1024, placeholder: 'CV (1-1024)' });
    const wert = Object.assign(el('input'), { type: 'number', min: 0, max: 255, placeholder: 'Wert (0-255)' });
    const knopf = el('button', 'sende', 'Senden');
    const hint = el('div', 'hint', 'Für CVs, die nicht in der Liste stehen.');
    knopf.addEventListener('click', () => {
      const c = parseInt(cv.value, 10), w = parseInt(wert.value, 10);
      if (!(c >= 1 && c <= 1024 && w >= 0 && w <= 255)) { hint.textContent = 'CV 1-1024 und Wert 0-255 eintragen.'; hint.classList.add('fehler'); return; }
      hint.classList.remove('fehler'); hint.textContent = '';
      this._sende([{ aktion: 3, cv: c, wert: w }]);
    });
    ein.append(cv, wert, knopf);
    this._leseKnopf(ein, () => parseInt(cv.value, 10), (w) => { wert.value = w; });
    z.append(ein, hint);
    d.appendChild(z);
    return d;
  }

  _zeile(def, bekannt) {
    const z = el('div', 'zeile');
    const name = el('div', 'name');
    if (def.cv != null) name.appendChild(el('b', null, 'CV' + def.cv));
    name.appendChild(document.createTextNode(def.name));
    if (def.std != null) name.appendChild(el('span', 'std', 'Standard ' + def.std));
    const hint = el('div', 'hint');
    const ein = el('div', 'ein');
    z.append(name, ein, hint);
    const zuletzt = def.cv != null && !def.nurSchreiben ? bekannt[def.cv] : undefined;
    const zeigeStandard = () => {
      if (hint.dataset.fehler === '1') return;
      hint.textContent = zuletzt != null ? `zuletzt bekannt: ${zuletzt}` : (def.hinweis || '');
    };

    // feste Werte (Werkseinstellung, Firmware-Update): nur ein Knopf mit Rückfrage
    if (def.fest != null) {
      const knopf = el('button', 'rot', def.knopf);
      knopf.addEventListener('click', () => {
        if (!confirm(def.warnung)) return;
        this._sende([{ aktion: 3, cv: def.cv, wert: def.fest }]);
      });
      ein.appendChild(knopf);
      hint.textContent = def.hinweis || '';
      return z;
    }

    // CV29: Schalter statt Zahl
    if (def.bits) {
      const start = zuletzt != null ? zuletzt : def.std;
      const box = el('div', 'bits');
      const checks = def.bits.map(([bit, text]) => {
        const l = el('label');
        const c = Object.assign(el('input'), { type: 'checkbox', checked: ((start >> bit) & 1) === 1 });
        l.append(c, document.createTextNode(text));
        box.appendChild(l);
        return [bit, c];
      });
      const wert = () => checks.reduce((a, [bit, c]) => a | (c.checked ? 1 << bit : 0), 0);
      const anzeige = el('span');
      const knopf = el('button', 'sende', 'Senden');
      const aktualisiere = () => {
        const w = wert();
        anzeige.textContent = `CV${def.cv} = ${w}`;
        const lang = ((w >> 5) & 1) === 1 && def.cv === 29;
        hint.dataset.fehler = lang ? '1' : '0';
        hint.classList.toggle('fehler', lang);
        hint.textContent = lang ? 'Lange Adresse an: Nur sinnvoll, wenn CV17/CV18 eine gültige Adresse enthalten. Die Zeile "Lange Adresse" oben stellt alles in der richtigen Reihenfolge ein.' : '';
        if (!lang) zeigeStandard();
      };
      checks.forEach(([, c]) => c.addEventListener('change', aktualisiere));
      this._felder.push({ cv: def.cv, wert });
      knopf.addEventListener('click', () => this._sende([{ aktion: 3, cv: def.cv, wert: wert() }]));
      ein.append(anzeige, knopf);
      this._leseKnopf(ein, () => def.cv, (w) => { checks.forEach(([bit, c]) => { c.checked = ((w >> bit) & 1) === 1; }); aktualisiere(); });
      ein.style.justifyContent = 'space-between';
      ein.style.alignItems = 'center';
      z.insertBefore(box, ein);
      aktualisiere();
      return z;
    }

    // Ausgang: Funktion und Fahrtrichtung auswählen; CV60: Auswahlliste
    if (def.ausgang || def.auswahl) {
      const start = zuletzt != null ? zuletzt : def.std;
      const liste = (eintraege) => {
        const s = el('select');
        for (const [v, t] of eintraege) s.appendChild(Object.assign(el('option'), { value: String(v), textContent: t }));
        s.style.flex = '1';
        s.style.minWidth = '0';
        return s;
      };
      const fkt = def.ausgang
        ? liste([[255, 'unbenutzt'], ...Array.from({ length: 29 }, (_, n) => [n, 'F' + n])])
        : liste(def.auswahl);
      const richtung = def.ausgang ? liste([[0, 'immer'], [32, 'nur vorwärts'], [64, 'nur rückwärts']]) : null;
      const wert = () => {
        const f = Number(fkt.value);
        return richtung && f !== 255 ? f + Number(richtung.value) : f;
      };
      const zeige = () => {
        if (richtung) richtung.disabled = fkt.value === '255';
        hint.textContent = `CV${def.cv} = ${wert()}` + (zuletzt != null ? `, zuletzt von hier geschrieben: ${zuletzt}` : (def.hinweis ? `. ${def.hinweis}` : ''));
      };
      const setze = (w) => {
        if (richtung) {
          fkt.value = String(w === 255 ? 255 : w & 31);
          richtung.value = String(w === 255 ? 0 : w & 96);
        } else fkt.value = String(w);
        zeige();
      };
      const knopf = el('button', 'sende', 'Senden');
      knopf.addEventListener('click', () => {
        if (fkt.selectedIndex < 0 || (richtung && richtung.selectedIndex < 0)) return;
        this._sende([{ aktion: 3, cv: def.cv, wert: wert() }]);
      });
      ein.append(fkt, ...(richtung ? [richtung] : []), knopf);
      this._leseKnopf(ein, () => def.cv, setze);
      fkt.addEventListener('change', zeige);
      if (richtung) richtung.addEventListener('change', zeige);
      setze(start);
      this._felder.push({ cv: def.cv, wert });
      return z;
    }

    // normale CV, kurze Adresse und lange Adresse: Zahl eintragen
    const input = Object.assign(el('input'), { type: 'number', min: def.min, max: def.max, placeholder: `${def.min}-${def.max}` });
    input.setAttribute('inputmode', 'numeric');
    const knopf = el('button', 'sende', 'Senden');
    knopf.disabled = true;
    ein.append(input, knopf);
    if (def.cv != null && !def.nurSchreiben) this._leseKnopf(ein, () => def.cv, (w) => { input.value = w; input.dispatchEvent(new Event('input')); });
    if (def.cv != null && !def.nurSchreiben) {
      if (this._modus === 4 && zuletzt != null) { input.value = zuletzt; knopf.disabled = false; }
      this._felder.push({ cv: def.cv, wert: () => parseInt(input.value, 10), min: def.min, max: def.max });
    }
    zeigeStandard();
    input.addEventListener('input', () => {
      const t = input.value.trim();
      const v = parseInt(t, 10);
      const gueltig = t !== '' && Number.isInteger(v) && v >= def.min && v <= def.max;
      knopf.disabled = !gueltig;
      hint.dataset.fehler = !gueltig && t !== '' ? '1' : '0';
      hint.classList.toggle('fehler', !gueltig && t !== '');
      if (t === '') { zeigeStandard(); return; }
      if (!gueltig) { hint.textContent = `Erlaubt ist ${def.min} bis ${def.max}.`; return; }
      hint.textContent = def.lang ? `CV17 = ${192 + (v >> 8)}, CV18 = ${v & 255}, danach CV29 Bit 5 an` : (def.info ? def.info(v) : '');
    });
    knopf.addEventListener('click', () => {
      const v = parseInt(input.value, 10);
      if (def.lang) this._sende([{ aktion: 4, cv: 17, wert: v }]);
      else if (def.adresse) this._sende([{ aktion: 1, cv: 1, wert: v }]);
      else this._sende([{ aktion: 3, cv: def.cv, wert: v }]);
    });
    return z;
  }

  // ---------------------------------------------------------------- Senden
  _pub(topic, payload) {
    return this._hass.callService('mqtt', 'publish', { topic, payload: String(payload) });
  }

  // Ist CV60 dieser Lok bekannt und nicht 0, funkt der Decoder dauerhaft: Dann braucht es den Knopf nicht
  _funkKnopf() {
    const adr = this._ziel();
    const immer = adr ? Number(this._cvLies(adr)[60]) > 0 : false;
    this._e.funkEin.disabled = immer;
    this._e.funkEin.textContent = immer ? '📶 Funk immer an' : '📶 Funk 10 min';
  }

  // Funk im Decoder einschalten (CV98 macht die Zentrale) und CV1 zur Kontrolle lesen
  async _funkEinschalten() {
    if (this._busy) return;
    const erg = await this._sende([{ aktion: 5, cv: 1, wert: 0 }]);
    if (erg && erg.ok) this._statusText('Funk ist an. Du kannst jetzt per Funk lesen und schreiben (10 Minuten ab der letzten Anfrage).');
  }

  // Alle Felder, die vom zuletzt bekannten Wert abweichen, in einem Auftrag schreiben
  _geaenderteSchreiben() {
    const adr = this._ziel();
    if (!adr) { this._statusText('Bitte oben eine gültige Adresse wählen oder eintragen.'); return; }
    const bekannt = this._cvLies(adr);
    const cvs = {};
    for (const f of this._felder) {
      const w = f.wert();
      if (bekannt[f.cv] == null || !Number.isInteger(w) || w < (f.min ?? 0) || w > (f.max ?? 255)) continue;
      if (w !== bekannt[f.cv]) cvs[f.cv] = w;
    }
    const n = Object.keys(cvs).length;
    if (!n) { this._statusText('Nichts geändert. Vorher "Alle CVs lesen", dann Werte ändern.'); return; }
    if (!confirm(`${n} CV(s) schreiben? ${Object.entries(cvs).map(([c, w]) => `CV${c}=${w}`).join(', ')}`)) return;
    this._sende([{ aktion: 7, cv: 0, wert: 0, cvs }]);
  }

  // Knopf "Lesen": am Programmiergleis und per Funk
  _leseKnopf(ein, cvVon, setze) {
    if (this._modus !== 1 && this._modus !== 4) return;
    const knopf = el('button', null, 'Lesen');
    knopf.addEventListener('click', async () => {
      const cv = cvVon();
      if (!(cv >= 1 && cv <= 1024)) { this._statusText('Bitte eine CV von 1 bis 1024 eintragen.'); return; }
      const erg = await this._sende([{ aktion: 5, cv, wert: 0 }]);
      if (erg && erg.ok) setze(Number(erg.wert));
    });
    ein.appendChild(knopf);
  }

  // Wartet auf die Rückmeldung der Zentrale (Sensor mit den Attributen aus dcc/prog/status)
  async _ergebnis(id, ms) {
    const ende = Date.now() + ms;
    while (Date.now() < ende) {
      for (const st of Object.values(this._hass.states)) {
        const a = st.attributes;
        if (a && a.dcc_prog === true && a.id === id) return a;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    return null;
  }

  // Befehle nacheinander an die Zentrale schicken (MQTT dcc/prog/set) und auf die Antwort warten
  // Wurde die Adresse im Decoder geändert, die Lok in Home Assistant mitziehen und oben auswählen
  async _adresseUebernehmen(befehle, alt) {
    const ADR_CVS = [1, 17, 18, 29];
    const cache = this._cvLies(alt);
    let neu = null;
    for (const b of befehle) {
      if (b.aktion === 1) { neu = b.wert; cache[1] = b.wert; if (cache[29] != null) cache[29] &= ~32; }
      else if (b.aktion === 4) { neu = b.wert; cache[17] = 192 + (b.wert >> 8); cache[18] = b.wert & 255; if (cache[29] != null) cache[29] |= 32; }
      else if ((b.aktion === 3 && ADR_CVS.includes(b.cv)) || (b.aktion === 7 && ADR_CVS.some((c) => c in b.cvs))) {
        if (cache[29] == null) continue;           // unbekannt, ob kurze oder lange Adresse gilt
        if (!(cache[29] & 32)) neu = cache[1] ?? null;
        else if (cache[17] != null && cache[18] != null) neu = ((cache[17] - 192) << 8) | cache[18];
      }
    }
    if (!(neu >= 1 && neu <= 10239) || neu === alt) return;

    const infos = Object.values(this._hass.states).map((s) => s.attributes).filter((a) => a && a.dcc_info === true);
    const info = infos.find((a) => Number(a.adr) === alt);
    if (!info) return;                             // keine angelegte Lok mit der alten Adresse
    if (infos.some((a) => Number(a.adr) === neu)) {
      this._statusText(`Adresse ${neu} ist in Home Assistant schon vergeben. Die Lok "${info.name}" wurde nicht geändert.`);
      return;
    }
    // Am Programmiergleis kann auch ein anderer Decoder stehen als die oben gewählte Lok
    if (this._modus === 1 && !confirm(`Auch die Lok "${info.name}" in Home Assistant von Adresse ${alt} auf ${neu} ändern?`)) return;

    const lokKarte = customElements.get('dcc-lok-karte');
    if (!lokKarte) { this._statusText('Die Lok-Karte ist nicht geladen, bitte die Adresse dort ändern.'); return; }
    const ich = { _cfg: this._cfg };
    const eintraege = (cfg) => lokKarte.prototype._entitaeten.call(ich, cfg);
    const basis = this._cfg.basis;
    const retained = (topic, payload) => this._hass.callService('mqtt', 'publish', { topic, payload, retain: true });
    const alteLok = { adr: alt, name: String(info.name), stufen: Number(info.stufen), f: info.f || [], img: info.img || '' };
    const neueLok = Object.assign({}, alteLok, { adr: neu });

    await this._pub(`${basis}/lok/${alt}/speed/set`, '0');
    for (const x of eintraege(alteLok)) await retained(x.topic, '');
    await retained(`${basis}/lok/${alt}/info`, '');
    for (const x of eintraege(neueLok)) await retained(x.topic, JSON.stringify(x.payload));
    await retained(`${basis}/lok/${neu}/info`, lokKarte.prototype._infoPayload.call(ich, neueLok));

    // Gemerkte CV-Werte und Auswahl mitnehmen
    try {
      window.localStorage.setItem('dcc_cv_' + neu, JSON.stringify(cache));
      window.localStorage.removeItem('dcc_cv_' + alt);
      for (const k of ['dcc_lok_karte_p0', 'dcc_lok_karte_p1']) {
        if (Number(window.localStorage.getItem(k)) === alt) window.localStorage.setItem(k, String(neu));
      }
    } catch (_) { /* ignorieren */ }
    this._umzug = { alt, neu, name: neueLok.name, bis: Date.now() + 15000 };
    this._loks = this._loks.filter((l) => l.adr !== alt && l.adr !== neu).concat({ adr: neu, name: neueLok.name }).sort((x, y) => x.adr - y.adr);
    this._loksKey = JSON.stringify(this._loks);
    this._schreibe('lok', neu);
    this._baueLokListe();
    this._statusText(`Lok "${neueLok.name}" hat jetzt auch in Home Assistant die Adresse ${neu} und ist oben ausgewählt.`);
  }

  async _sende(befehle) {
    if (this._busy) return null;
    if (!this._online) { this._statusText('Die Zentrale ist offline, es wurde nichts gesendet.'); return null; }
    let adr = this._ziel();
    if (this._modus !== 1 && !adr) { this._statusText('Bitte oben eine gültige Adresse wählen oder eintragen.'); return null; }
    if (this._modus === 1) adr = adr || 1;                       // im Service-Mode wird die Adresse nicht benutzt
    this._busy = true;
    const knoepfe = [...this._e.liste.querySelectorAll('button'), ...this._e.funkKnoepfe.querySelectorAll('button')].map((k) => [k, k.disabled]);
    for (const [k] of knoepfe) k.disabled = true;
    let erg = null;
    let gelesen = false;
    try {
      for (const b of befehle) {
        gelesen = b.aktion === 5;
        const id = 1 + Math.floor(Math.random() * 1e9);
        this._statusText(gelesen ? `Lese CV${b.cv} …` : 'Sende …');
        await this._pub(`${this._cfg.basis}/prog/set`, JSON.stringify({
          id, aktion: b.aktion, modus: this._modus, lok: adr, cv: b.cv, wert: b.wert, cvs: b.cvs,
        }));
        erg = await this._ergebnis(id, 20000);
        if (!erg) { this._statusText('Keine Rückmeldung von der Zentrale.'); break; }
        const was = b.aktion === 4 ? `Lange Adresse ${b.wert}` : (gelesen ? `CV${b.cv}${erg.ok ? ' = ' + erg.wert : ''}` : `CV${b.cv} = ${b.wert}`);
        this._statusText(`${was}: ${erg.text}`);
        if (this._modus === 4) {                                   // Decoder meldet die echten Werte zurück
          for (const [c, w] of Object.entries(erg.cvs || {})) this._cvMerke(adr, c, Number(w));
          this._statusText(`Funk, Adresse ${adr}: ${erg.text}`);
        }
        if (!erg.ok) break;
        if (this._modus === 4) continue;
        if (b.aktion === 4) {
          this._cvMerke(adr, 17, 192 + (b.wert >> 8));
          this._cvMerke(adr, 18, b.wert & 255);
        } else {
          this._cvMerke(adr, b.aktion === 1 ? 1 : b.cv, gelesen ? erg.wert : b.wert);
        }
      }
      if (erg && erg.ok) await this._adresseUebernehmen(befehle, adr);
    } catch (err) {
      this._statusText('Senden fehlgeschlagen: ' + (err && err.message ? err.message : err));
    } finally {
      this._busy = false;
      for (const [k, war] of knoepfe) k.disabled = war;
      if (!gelesen || this._modus === 4) this._bauListe();
    }
    return erg;
  }
}

if (typeof customElements !== 'undefined') {
  customElements.define('dcc-cv-karte', DccCvKarte);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'dcc-cv-karte',
    name: 'DCC CV-Karte',
    description: 'Decoder programmieren: CVs schreiben, kurze und lange Adresse einstellen',
  });
}