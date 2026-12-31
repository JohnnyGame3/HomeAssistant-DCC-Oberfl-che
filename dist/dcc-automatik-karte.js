// Automatik-Karte: Abläufe bearbeiten, starten und verfolgen. Ausgeführt wird in der Zentrale.
const ARTEN = { w: 'Weiche / Signal', fahr: 'Lok fahren', halt: 'Lok anhalten', f: 'Funktion', warte: 'Warten' };

const HTML = `<style>
  ha-card { padding: 16px; }
  [hidden] { display: none !important; }
  .zeile { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  button, select, input { font: inherit; color: var(--primary-text-color); background: var(--card-background-color);
    border: 1px solid var(--divider-color); border-radius: 8px; min-height: 40px; padding: 0 10px; }
  button { cursor: pointer; }
  button:disabled { opacity: .4; }
  button.haupt { background: var(--primary-color); color: var(--text-primary-color); border-color: transparent; }
  button.stop { background: var(--error-color); color: #fff; border-color: transparent; }
  input[type=number] { width: 72px; }
  #wahl, #name { flex: 1; min-width: 160px; }
  #status { margin: 12px 0; min-height: 1.4em; }
  ol { list-style: none; margin: 12px 0; padding: 0; }
  li { position: relative; padding: 6px 0 6px 28px; }
  li::before { content: ""; position: absolute; left: 7px; top: 0; bottom: 0; width: 3px; background: var(--divider-color); }
  li::after { content: ""; position: absolute; left: 2px; top: 50%; width: 13px; height: 13px; margin-top: -6px;
    border-radius: 50%; background: var(--card-background-color); border: 2px solid var(--secondary-text-color); box-sizing: border-box; }
  li.jetzt { font-weight: 600; }
  li.jetzt::after { background: var(--primary-color); border-color: var(--primary-color); }
</style>
<ha-card>
  <div class="zeile"><select id="wahl" aria-label="Ablauf"></select><button id="neu">Neu</button><button id="bearbeiten">Bearbeiten</button></div>
  <div class="zeile" style="margin-top:8px"><button id="start" class="haupt">Start</button><button id="pause">Pause</button><button id="stop" class="stop">Stop</button></div>
  <div id="status" role="status"></div>
  <div id="kopf" class="zeile" hidden><input id="name" maxlength="30" placeholder="Name des Ablaufs"><label><input type="checkbox" id="endlos"> endlos wiederholen</label></div>
  <ol id="schritte"></ol>
  <div id="fuss" class="zeile" hidden><button id="dazu">Schritt hinzufügen</button><button id="speichern" class="haupt">Speichern</button><button id="abbrechen">Abbrechen</button><button id="loeschen">Ablauf löschen</button></div>
</ha-card>`;

class DccAutomatikKarte extends HTMLElement {
  setConfig(config) {
    this._cfg = Object.assign({ basis: 'dcc', status_entity: 'sensor.dcc_zentrale_status' }, config || {});
    if (this.shadowRoot) return;
    this.attachShadow({ mode: 'open' }).innerHTML = HTML;
    this._id = 0;
    this._entwurf = null;                  // Kopie des Ablaufs beim Bearbeiten
    const q = (i) => this._q(i);
    q('wahl').onchange = () => { this._id = Number(q('wahl').value); this._zeige(); };
    q('neu').onclick = () => this._oeffne({ id: 0, name: '', endlos: false, schritte: [{ t: 'warte', v: 10 }] });
    q('bearbeiten').onclick = () => this._oeffne(this._ablauf());
    q('start').onclick = () => this._pub('cmd', { cmd: 'start', id: this._id });
    q('pause').onclick = () => this._pub('cmd', { cmd: this._st.zustand === 'pause' ? 'weiter' : 'pause' });
    q('stop').onclick = () => this._pub('cmd', { cmd: 'stop' });
    q('dazu').onclick = () => { this._entwurf.schritte.push({ t: 'warte', v: 10 }); this._zeige(); };
    q('abbrechen').onclick = () => { this._entwurf = null; this._zeige(); };
    q('name').oninput = () => { this._entwurf.name = q('name').value; };
    q('endlos').onchange = () => { this._entwurf.endlos = q('endlos').checked; };
    q('speichern').onclick = () => {
      if (!this._entwurf.name) this._entwurf.name = 'Ablauf';
      this._pub('set', this._entwurf);
      this._entwurf = null;
      this._zeige();
    };
    q('loeschen').onclick = () => {
      const b = q('loeschen');
      if (b.textContent !== 'Wirklich löschen') { b.textContent = 'Wirklich löschen'; return; }
      this._pub('set', { id: this._entwurf.id, loeschen: true });
      this._entwurf = null;
      this._zeige();
    };
  }

  getCardSize() { return 8; }
  static getStubConfig() { return {}; }
  connectedCallback() { this._takt = setInterval(() => this._zeigeStatus(), 1000); }
  disconnectedCallback() { clearInterval(this._takt); }

  set hass(h) {
    this._hass = h;
    let liste = null, st = null, stZeit = 0, weichen = [];
    const loks = [];
    for (const s of Object.values(h.states)) {
      const a = s.attributes || {};
      if (a.dcc_auto_liste) liste = a.liste || [];
      else if (a.dcc_auto_status) { st = a; stZeit = Date.parse(s.last_updated); }
      else if (a.dcc_weichenliste) weichen = a.liste || [];
      else if (a.dcc_info) loks.push({ adr: Number(a.adr), name: a.name, f: a.f || [] });
    }
    const z = h.states[this._cfg.status_entity];
    const online = !!liste && (!z || !['offline', 'unavailable', 'unknown'].includes(z.state));
    loks.sort((a, b) => a.adr - b.adr);
    const key = JSON.stringify([liste, st, weichen, loks, online]);
    if (key === this._key) return;
    this._key = key;
    Object.assign(this, { _liste: liste || [], _st: st || { zustand: 'aus' }, _stZeit: stZeit, _weichen: weichen, _loks: loks, _online: online });
    // Beim Bearbeiten nicht neu aufbauen, sonst verliert das Eingabefeld den Fokus
    if (this._entwurf) this._zeigeStatus(); else this._zeige();
  }

  _q(id) { return this.shadowRoot.getElementById(id); }
  _ablauf() { return this._liste.find((a) => a.id === this._id); }
  _pub(rest, daten) { this._hass.callService('mqtt', 'publish', { topic: `${this._cfg.basis}/auto/${rest}`, payload: JSON.stringify(daten) }); }
  _oeffne(a) { this._entwurf = JSON.parse(JSON.stringify(a)); this._zeige(); }
  _lokName(adr) { return (this._loks.find((l) => l.adr === adr) || {}).name || `Lok ${adr}`; }
  _weicheName(adr) { return (this._weichen.find((w) => Number(w.a) === adr) || {}).n || `Weiche ${adr}`; }

  _text(s) {
    if (s.t === 'w') return `${this._weicheName(s.a)}: ${s.v ? 'gerade / Fahrt' : 'Abzweig / Halt'}`;
    if (s.t === 'fahr') return `${this._lokName(s.a)}: ${s.r === 0 ? 'rückwärts' : 'vorwärts'} mit ${s.v} %`;
    if (s.t === 'halt') return `${this._lokName(s.a)}: anhalten`;
    if (s.t === 'f') return `${this._lokName(s.a)}: F${s.n} ${['aus', 'ein', 'kurz'][s.v]}`;
    return `${s.v} s warten`;
  }

  _zeige() {
    if (!this._liste) return;
    if (!this._ablauf()) this._id = this._st.zustand !== 'aus' ? this._st.id : (this._liste[0] || {}).id || 0;
    const wahl = this._q('wahl');
    wahl.replaceChildren(...this._liste.map((a) => new Option(a.name, a.id)));
    wahl.value = this._id;
    const e = this._entwurf;
    this._q('kopf').hidden = this._q('fuss').hidden = !e;
    this._q('loeschen').hidden = !e || !e.id;
    this._q('loeschen').textContent = 'Ablauf löschen';
    if (e) { this._q('name').value = e.name; this._q('endlos').checked = e.endlos; }
    const schritte = (e || this._ablauf() || { schritte: [] }).schritte;
    this._q('schritte').replaceChildren(...schritte.map((s, i) => {
      const li = document.createElement('li');
      if (e) li.append(this._editor(s, i)); else li.textContent = this._text(s);
      return li;
    }));
    this._zeigeStatus();
  }

  _editor(s, i) {
    const box = document.createElement('div');
    box.className = 'zeile';
    const liste = this._entwurf.schritte;
    const wahl = (paare, wert, fn) => {
      const el = document.createElement('select');
      el.append(...paare.map(([v, t]) => new Option(t, v)));
      if (!paare.some(([v]) => String(v) === String(wert))) el.append(new Option(`Adresse ${wert}`, wert));
      el.value = wert;
      el.onchange = () => fn(el.value);
      box.append(el);
    };
    const zahl = (key, min, max, einheit) => {
      const el = document.createElement('input');
      Object.assign(el, { type: 'number', min, max, value: s[key], inputMode: 'numeric' });
      el.setAttribute('aria-label', einheit);
      el.onchange = () => { s[key] = Math.min(max, Math.max(min, Math.round(Number(el.value) || min))); el.value = s[key]; };
      box.append(el, einheit);
    };
    const lok = () => (this._loks[0] || { adr: 3 }).adr;

    wahl(Object.entries(ARTEN), s.t, (t) => {
      const start = {
        w: { a: Number((this._weichen[0] || { a: 1 }).a), v: 1 }, fahr: { a: lok(), v: 30, r: 1 },
        halt: { a: lok() }, f: { a: lok(), n: 0, v: 1 }, warte: { v: 10 },
      }[t];
      liste[i] = { t, ...start };
      this._zeige();
    });
    if (s.t === 'w') {
      wahl(this._weichen.map((w) => [w.a, w.n || `Weiche ${w.a}`]), s.a, (v) => { s.a = Number(v); });
      wahl([[1, 'gerade / Fahrt'], [0, 'Abzweig / Halt']], s.v, (v) => { s.v = Number(v); });
    } else if (s.t !== 'warte') {
      wahl(this._loks.map((l) => [l.adr, l.name]), s.a, (v) => { s.a = Number(v); this._zeige(); });
    }
    if (s.t === 'fahr') {
      wahl([[1, 'vorwärts'], [0, 'rückwärts']], s.r, (v) => { s.r = Number(v); });
      zahl('v', 1, 100, '% Tempo');
    }
    if (s.t === 'f') {
      const f = (this._loks.find((l) => l.adr === s.a) || { f: [] }).f;
      wahl(f.length ? f.map((x) => [x[0], `F${x[0]} ${x[1]}`]) : [[0, 'F0'], [1, 'F1'], [2, 'F2']], s.n, (v) => { s.n = Number(v); });
      wahl([[1, 'ein'], [0, 'aus'], [2, 'kurz']], s.v, (v) => { s.v = Number(v); });
    }
    if (s.t === 'warte') zahl('v', 1, 3600, 'Sekunden');

    const knopf = (text, titel, fn, aus) => {
      const b = document.createElement('button');
      Object.assign(b, { textContent: text, title: titel, disabled: aus });
      b.setAttribute('aria-label', titel);
      b.onclick = () => { fn(); this._zeige(); };
      box.append(b);
    };
    knopf('↑', 'Nach oben', () => liste.splice(i - 1, 0, ...liste.splice(i, 1)), i === 0);
    knopf('↓', 'Nach unten', () => liste.splice(i + 1, 0, ...liste.splice(i, 1)), i === liste.length - 1);
    knopf('✕', 'Schritt entfernen', () => liste.splice(i, 1), liste.length === 1);
    return box;
  }

  _zeigeStatus() {
    if (!this._st) return;
    const { zustand, id, schritt, rest, meldung } = this._st;
    const aktiv = zustand !== 'aus';
    const a = this._liste.find((x) => x.id === id);
    let text = meldung || 'Bereit';
    if (aktiv && a) {
      const r = zustand === 'pause' ? rest : Math.max(0, Math.round(rest - (Date.now() - this._stZeit) / 1000));
      const n = a.schritte[schritt + 1] || (a.endlos ? a.schritte[0] : null);
      const warte = a.schritte[schritt] && a.schritte[schritt].t === 'warte' ? ` (noch ${r} s)` : '';
      text = `${zustand === 'pause' ? 'Pause' : 'Läuft'}: ${a.name}${warte}. Danach: ${n ? this._text(n) : 'Ende'}`;
    }
    if (!this._online) text = 'Keine Verbindung zur Zentrale (neue Firmware aufgespielt und online?)';
    this._q('status').textContent = text;
    this._q('start').disabled = !this._online || aktiv || !this._ablauf() || !!this._entwurf;
    this._q('pause').disabled = !this._online || !aktiv;
    this._q('pause').textContent = zustand === 'pause' ? 'Weiter' : 'Pause';
    this._q('stop').disabled = !this._online || !aktiv;
    this._q('speichern').disabled = !this._online;
    this._q('bearbeiten').disabled = !this._ablauf() || !!this._entwurf || (aktiv && id === this._id);
    this._q('neu').disabled = this._q('wahl').disabled = !!this._entwurf;
    [...this._q('schritte').children].forEach((li, i) => li.classList.toggle('jetzt', !this._entwurf && aktiv && id === this._id && i === schritt));
  }
}

customElements.define('dcc-automatik-karte', DccAutomatikKarte);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'dcc-automatik-karte', name: 'DCC Automatik', description: 'Abläufe bearbeiten und starten' });
