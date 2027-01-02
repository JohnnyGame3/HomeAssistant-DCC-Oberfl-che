/* DCC Weichen-Karte: Weichen und Signale anlegen, ändern, löschen und schalten.
 * Die Liste liegt in der Zentrale. Sie gilt damit auch für die Handyseite und die Steuereinheit.
 * Namen, die mit "Signal" beginnen, werden als Signal (Halt / Fahrt) angezeigt.
 */
const KARTEN_VERSION = 'v3';
console.info('%c DCC Weichen-Karte ' + KARTEN_VERSION, 'color:#03a9f4;font-weight:bold');

const MAX = 40;
const TYPEN = { W: 'Weiche', HP1: 'Hauptsignal 1 Flügel', HP2: 'Hauptsignal 2 Flügel', VR: 'Vorsignal', LS: 'Lichtsignal' };
const typVon = (x) => (TYPEN[x.t] ? x.t : (x.n.startsWith('Signal') ? 'HP1' : 'W'));

const HTML = `
<style>
  :host { --akzent: var(--primary-color, #03a9f4); }
  ha-card { display: block; padding: 12px; }
  h2 { margin: 0 0 8px; font-size: 1.15em; font-weight: 600; }
  .zeile { display: flex; align-items: center; gap: 6px; padding: 6px 0; border-top: 1px solid var(--divider-color, #888); }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .name small { display: block; opacity: .6; }
  button, input, select { font: inherit; color: inherit; background: none; border: 1px solid var(--divider-color, #888); border-radius: 8px; padding: 7px 10px; }
  button { cursor: pointer; }
  button.an { background: var(--akzent); border-color: transparent; color: var(--text-primary-color, #fff); font-weight: 600; }
  button:disabled, input:disabled { opacity: .4; cursor: default; }
  .form { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  #name { flex: 1; min-width: 140px; }
  #adr, #adr2 { width: 90px; }
  [hidden] { display: none !important; }
  #meldung { margin-top: 8px; font-size: .9em; }
  .hinweis { margin-top: 8px; font-size: .82em; opacity: .65; }
</style>
<ha-card>
  <h2>Weichen und Signale</h2>
  <div id="liste"></div>
  <div class="form">
    <input id="name" maxlength="24" placeholder="Name (z. B. Bahnhof oder Signal 1)">
    <select id="typ"></select>
    <input id="adr" type="number" min="1" max="2044" inputmode="numeric" placeholder="Adresse">
    <input id="adr2" type="number" min="1" max="2044" inputmode="numeric" placeholder="2. Flügel" hidden>
    <button id="speichern" class="an">Anlegen</button>
    <button id="abbrechen" hidden>Abbrechen</button>
  </div>
  <div id="meldung"></div>
  <div class="hinweis">Adressen 1-2044, die Nummern der Weichen an der Zentrale stehen in den Einstellungen. Namen mit "Signal" am Anfang zeigen Halt / Fahrt.</div>
</ha-card>`;

class DccWeichenKarte extends HTMLElement {
  setConfig(config) {
    this._cfg = Object.assign({ basis: 'dcc', status_entity: 'sensor.dcc_zentrale_status' }, config || {});
    if (this.shadowRoot) return;
    this.attachShadow({ mode: 'open' }).innerHTML = HTML;
    const q = (id) => this.shadowRoot.getElementById(id);
    this._e = { liste: q('liste'), name: q('name'), adr: q('adr'), adr2: q('adr2'), typ: q('typ'), speichern: q('speichern'), abbrechen: q('abbrechen'), meldung: q('meldung') };
    this._alt = 0;                                  // Adresse der Weiche, die gerade bearbeitet wird
    for (const [k, t] of Object.entries(TYPEN)) {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = t;
      this._e.typ.appendChild(o);
    }
    this._e.typ.value = 'W';
    this._e.adr2.hidden = true;
    this._e.typ.addEventListener('change', () => { this._e.adr2.hidden = this._e.typ.value !== 'HP2'; });
    this._e.speichern.addEventListener('click', () => this._speichern());
    this._e.abbrechen.addEventListener('click', () => this._formLeeren());
    for (const f of [this._e.name, this._e.adr]) f.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') this._speichern(); });
  }

  getCardSize() { return 6; }
  static getStubConfig() { return {}; }

  set hass(h) {
    this._hass = h;
    this._aktualisiere();
  }

  _aktualisiere() {
    const attr = Object.values(this._hass.states).map((s) => s.attributes).filter(Boolean);
    const info = attr.find((a) => a.dcc_weichenliste === true);
    const stand = attr.find((a) => a.w && typeof a.w === 'object');
    const status = this._hass.states[this._cfg.status_entity];
    const online = !status || !['unavailable', 'unknown', 'offline'].includes(status.state);
    const liste = info ? info.liste.map((x) => ({ a: Number(x.a), n: String(x.n || ''), t: x.t || '', a2: Number(x.a2) || 0 })).sort((x, y) => x.a - y.a) : [];
    const w = stand ? stand.w : {};
    const key = JSON.stringify([!!info, online, liste, liste.map((x) => [w[x.a], w[x.a2]])]);
    if (key === this._key) return;                  // nichts Neues: Liste nicht neu aufbauen
    this._key = key;
    this._liste = liste;
    this._online = online && !!info;
    this._e.speichern.disabled = !this._online;
    this._zeige(w, !!info, online);
  }

  _zeige(w, bekannt, online) {
    const box = this._e.liste;
    box.innerHTML = '';
    if (!bekannt || !online) {
      const t = document.createElement('div');
      t.textContent = bekannt ? 'Zentrale ist offline: ändern und schalten geht erst wieder, wenn sie läuft.'
                              : 'Noch keine Liste von der Zentrale (neue Firmware aufgespielt und online?).';
      box.appendChild(t);
    }
    for (const x of this._liste) {
      const zeile = document.createElement('div');
      zeile.className = 'zeile';
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = x.n || `Weiche ${x.a}`;
      const klein = document.createElement('small');
      klein.textContent = `${TYPEN[typVon(x)]} · Adresse ${x.a}${x.a2 ? ` + ${x.a2}` : ''}`;
      name.appendChild(klein);
      zeile.appendChild(name);

      const typ = typVon(x);
      const signal = typ !== 'W';
      const knopf = (text, fn, an, titel) => {
        const b = document.createElement('button');
        b.textContent = text;
        if (an) b.className = 'an';
        if (titel) b.title = titel;
        b.disabled = !this._online;
        b.addEventListener('click', fn);
        zeile.appendChild(b);
      };
      const z = w[x.a];                              // 1 = gerade / Fahrt, 0 = Abzweig / Halt
      if (typ === 'HP2' && x.a2) {                  // zwei Flügel: immer beide Adressen senden
        const z2 = w[x.a2];
        const setze = (f1, f2) => { this._schalte(x.a, f1); this._schalte(x.a2, f2); };
        knopf('Halt', () => setze('OFF', 'OFF'), z === 0);
        knopf('Fahrt', () => setze('ON', 'OFF'), z === 1 && z2 !== 1);
        knopf('Langsam', () => setze('ON', 'ON'), z === 1 && z2 === 1);
      } else {
        knopf(signal ? 'Halt' : 'Abzweig', () => this._schalte(x.a, 'OFF'), z === 0);
        knopf(signal ? 'Fahrt' : 'Gerade', () => this._schalte(x.a, 'ON'), z === 1);
      }
      knopf('✎', () => this._bearbeiten(x), false, 'Ändern');
      knopf('🗑', () => this._loeschen(x), false, 'Löschen');
      box.appendChild(zeile);
    }
  }

  _pub(topic, payload) {
    return this._hass.callService('mqtt', 'publish', { topic: `${this._cfg.basis}/${topic}`, payload });
  }

  _schalte(adr, wert) { this._pub(`weiche/${adr}/set`, wert); }

  _bearbeiten(x) {
    this._alt = x.a;
    this._e.name.value = x.n;
    this._e.adr.value = x.a;
    this._e.typ.value = typVon(x);
    this._e.adr2.value = x.a2 || '';
    this._e.adr2.hidden = this._e.typ.value !== 'HP2';
    this._e.speichern.textContent = 'Speichern';
    this._e.abbrechen.hidden = false;
    this._e.meldung.textContent = '';
    this._e.name.focus();
  }

  _formLeeren() {
    this._alt = 0;
    this._e.name.value = '';
    this._e.adr.value = '';
    this._e.adr2.value = '';
    this._e.typ.value = 'W';
    this._e.adr2.hidden = true;
    this._e.speichern.textContent = 'Anlegen';
    this._e.abbrechen.hidden = true;
    this._e.meldung.textContent = '';
  }

  _speichern() {
    if (!this._online) return;
    const n = this._e.name.value.trim();
    const a = Number(this._e.adr.value);
    const melde = (t) => { this._e.meldung.textContent = t; };
    if (!n) return melde('Bitte einen Namen eingeben.');
    if (!Number.isInteger(a) || a < 1 || a > 2044) return melde('Adresse muss zwischen 1 und 2044 liegen.');
    if (a !== this._alt && this._liste.some((x) => x.a === a)) return melde(`Adresse ${a} ist schon vergeben.`);
    if (!this._alt && this._liste.length >= MAX) return melde(`Mehr als ${MAX} Einträge gehen nicht.`);
    const t = this._e.typ.value;
    const a2 = t === 'HP2' ? Number(this._e.adr2.value) : 0;
    if (t === 'HP2' && !(Number.isInteger(a2) && a2 >= 1 && a2 <= 2044 && a2 !== a)) return melde('Bitte eine eigene Adresse für den 2. Flügel eingeben.');
    this._pub('weichenliste/set', JSON.stringify({ alt: this._alt, a, n, t, a2 }));
    this._formLeeren();
  }

  _loeschen(x) {
    if (!confirm(`"${x.n || x.a}" wirklich löschen?`)) return;
    this._pub('weichenliste/set', JSON.stringify({ alt: x.a, a: 0 }));
    if (this._alt === x.a) this._formLeeren();
  }
}

if (!customElements.get('dcc-weichen-karte')) {
  customElements.define('dcc-weichen-karte', DccWeichenKarte);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'dcc-weichen-karte',
    name: 'DCC Weichen-Karte',
    description: 'Weichen und Signale anlegen, ändern, löschen und schalten',
  });
}
