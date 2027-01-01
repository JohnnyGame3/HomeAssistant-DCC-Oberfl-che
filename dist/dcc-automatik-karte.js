// Automatik-Karte: Abläufe bearbeiten, starten und verfolgen. Ausgeführt wird in der Zentrale.
const ARTEN = { w: 'Weiche / Signal', fahr: 'Lok fahren', halt: 'Lok anhalten', f: 'Funktion', warte: 'Warten', sensor: 'Auf Sensor warten', rampe: 'Sanft beschleunigen / bremsen', von: 'Wiederholen: Anfang', bis: 'Wiederholen: Ende' };

const FARBE = { w: '#f59e0b', fahr: '#43a047', halt: '#e53935', f: '#8e44ad', warte: '#78909c', sensor: '#1e88e5', rampe: '#00897b', von: '#3949ab', bis: '#3949ab' };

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
  .griff { cursor: grab; touch-action: none; user-select: none; font-size: 20px; padding: 8px; }
  li.zieht { background: var(--secondary-background-color); }
  .feld { padding: 8px 10px; border-radius: 8px; border-left: 6px solid var(--art); background: color-mix(in srgb, var(--art) 16%, transparent); }
  li.jetzt .feld { outline: 3px solid var(--art); font-weight: 600; }
  li::after { border-color: var(--art); }
  li.jetzt::after { background: var(--art); }
</style>
<ha-card>
  <div class="zeile"><select id="wahl" aria-label="Ablauf"></select><button id="neu">Neu</button><button id="bearbeiten">Bearbeiten</button><button id="kopie">Kopieren</button></div>
  <div class="zeile" style="margin-top:8px"><button id="start" class="haupt">Start</button><button id="pause">Pause</button><button id="stop" class="stop">Stop</button></div>
  <div id="status" role="status"></div>
  <div id="kopf" class="zeile" hidden><input id="name" maxlength="30" placeholder="Name des Ablaufs"><label><input type="checkbox" id="endlos"> endlos wiederholen</label></div>
  <ol id="schritte"></ol>
  <div id="fuss" class="zeile" hidden><button id="dazu">Schritt hinzufügen</button><button id="speichern" class="haupt">Speichern</button><button id="abbrechen">Abbrechen</button><button id="loeschen">Ablauf löschen</button></div>
  <details style="margin-top:12px"><summary>Eigene Auslöser (Taster, Fernbedienung, beliebige Entität)</summary>
    <div class="zeile" style="margin-top:8px">
      <input id="aName" placeholder="Name, z. B. Taste doppelt" maxlength="30">
      <input id="aEnt" list="aEnts" placeholder="Entität suchen" style="flex:1;min-width:200px"><datalist id="aEnts"></datalist>
      <input id="aWert" list="aWerte" placeholder="Wert (leer = jede Meldung)" maxlength="30"><datalist id="aWerte"></datalist>
      <button id="aNimm">Letzten Wert übernehmen</button><button id="aOk" class="haupt">Auslöser speichern</button>
    </div>
    <div id="aJetzt" style="margin:6px 0"></div><div id="aListe"></div>
  </details>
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
    q('kopie').onclick = () => {
      const a = this._ablauf();
      this._oeffne({ ...a, id: 0, name: `${a.name} (Kopie)`.slice(0, 30) });
    };
    this._ausloeser = [];
    q('aEnt').onfocus = () => q('aEnts').replaceChildren(...Object.values(this._hass.states).map((s) => new Option(s.attributes.friendly_name || s.entity_id, s.entity_id)));
    q('aEnt').onchange = () => {
      const s = this._hass.states[q('aEnt').value];
      const werte = !s ? [] : s.attributes.event_types || s.attributes.options || [...new Set([s.state, 'on', 'off'])];
      q('aWerte').replaceChildren(...werte.map((w) => new Option(w, w)));
      q('aWert').value = '';
      this._zeigeMeldung();
    };
    q('aNimm').onclick = () => { q('aWert').value = this._letzter(q('aEnt').value) || ''; };
    q('aOk').onclick = () => {
      const e = q('aEnt').value.trim(), name = q('aName').value.trim();
      if (!name || !this._hass.states[e] || e.length > 63) { q('aJetzt').textContent = 'Bitte Name und eine vorhandene Entität angeben.'; return; }
      this._merke([...this._ausloeser.filter((x) => x.name !== name), { name, e, w: q('aWert').value.trim() }]);
      q('aName').value = '';
    };
    q('start').onclick = () => this._pub('cmd', { cmd: 'start', id: this._id });
    q('pause').onclick = () => this._pub('cmd', { cmd: this._st.zustand === 'pause' ? 'weiter' : 'pause' });
    q('stop').onclick = () => this._pub('cmd', { cmd: 'stop' });
    q('dazu').onclick = () => { this._entwurf.schritte.push({ t: 'warte', v: 10 }); this._zeige(); };
    q('abbrechen').onclick = () => { this._entwurf = null; this._zeige(); };
    q('name').oninput = () => { this._entwurf.name = q('name').value; };
    q('endlos').onchange = () => { this._entwurf.endlos = q('endlos').checked; };
    q('speichern').onclick = () => {
      // Vor dem Senden prüfen, damit der Entwurf bei einem Fehler nicht verloren geht
      let inhalt = -1, fehler = '';
      for (const s of this._entwurf.schritte) {
        if (s.t === 'von') { if (inhalt >= 0) fehler = 'Wiederholungen nicht verschachteln'; inhalt = 0; }
        else if (s.t === 'bis') { if (inhalt < 1) fehler = 'Wiederholung ist leer oder ohne Anfang'; inhalt = -1; }
        else if (inhalt >= 0) inhalt++;
      }
      if (!fehler && inhalt >= 0) fehler = 'Wiederholung ohne Ende';
      if (!fehler && this._entwurf.schritte.length > 30) fehler = 'Höchstens 30 Schritte';
      if (fehler) { q('status').textContent = fehler; return; }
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
    const erstes = !this._hass;
    this._hass = h;
    if (erstes && h.callWS) this._ladeAusloeser();
    let liste = null, st = null, stZeit = 0, weichen = [];
    const loks = [], sensoren = [];
    for (const s of Object.values(h.states)) {
      const a = s.attributes || {};
      if (s.entity_id.startsWith('binary_sensor.') && ['door', 'window', 'opening', 'garage_door', 'motion', 'occupancy', 'presence', 'vibration'].includes(a.device_class))
        sensoren.push([s.entity_id, a.friendly_name || s.entity_id]);
      if (a.dcc_auto_liste) liste = a.liste || [];
      else if (a.dcc_auto_status) { st = a; stZeit = Date.parse(s.last_updated); }
      else if (a.dcc_weichenliste) weichen = a.liste || [];
      else if (a.dcc_info) loks.push({ adr: Number(a.adr), name: a.name, f: a.f || [] });
    }
    const z = h.states[this._cfg.status_entity];
    const online = !!liste && (!z || !['offline', 'unavailable', 'unknown'].includes(z.state));
    loks.sort((a, b) => a.adr - b.adr);
    sensoren.sort((a, b) => a[1].localeCompare(b[1]));
    const key = JSON.stringify([liste, st, weichen, loks, sensoren, online]);
    if (key === this._key) return;
    this._key = key;
    Object.assign(this, { _liste: liste || [], _st: st || { zustand: 'aus' }, _stZeit: stZeit, _weichen: weichen, _loks: loks, _sensoren: sensoren, _online: online });
    // Beim Bearbeiten nicht neu aufbauen, sonst verliert das Eingabefeld den Fokus
    if (this._entwurf) this._zeigeStatus(); else this._zeige();
  }

  // Wert, den die Weiterleitung an die Zentrale schickt
  _letzter(e) {
    const s = this._hass.states[e];
    return s ? (e.startsWith('event.') ? s.attributes.event_type : s.state) : '';
  }

  _zeigeMeldung() {
    const e = this._q('aEnt').value, s = this._hass && this._hass.states[e];
    if (s) this._q('aJetzt').textContent = `Letzte Meldung: ${this._letzter(e) || '–'} (${new Date(s.last_changed || s.last_updated).toLocaleTimeString()})`;
  }

  // Eigene Auslöser speichert Home Assistant je Benutzer
  async _ladeAusloeser() {
    try {
      const r = await this._hass.callWS({ type: 'frontend/get_user_data', key: 'dcc_ausloeser' });
      this._ausloeser = (r && r.value) || [];
    } catch (err) { console.warn('Auslöser nicht ladbar', err); this._ausloeser = null; }
    this._zeigeAusloeser();
  }

  async _merke(liste) {
    if (this._ausloeser === null) { this._q('aJetzt').textContent = 'Auslöser konnten nicht geladen werden, bitte Seite neu laden.'; return; }
    try {
      await this._hass.callWS({ type: 'frontend/set_user_data', key: 'dcc_ausloeser', value: liste });
      this._ausloeser = liste;
    } catch (err) { this._q('aJetzt').textContent = 'Speichern fehlgeschlagen.'; return; }
    this._zeigeAusloeser();
    if (this._entwurf) this._zeige();
  }

  _zeigeAusloeser() {
    this._q('aListe').replaceChildren(...(this._ausloeser || []).map((x) => {
      const z = document.createElement('div');
      z.className = 'zeile';
      const t = document.createElement('span');
      t.textContent = `${x.name}: ${x.e} = ${x.w || 'jede Meldung'}`;
      const b = document.createElement('button');
      b.textContent = '✕';
      b.setAttribute('aria-label', `${x.name} entfernen`);
      b.onclick = () => this._merke(this._ausloeser.filter((y) => y !== x));
      z.append(t, b);
      return z;
    }));
  }

  _q(id) { return this.shadowRoot.getElementById(id); }
  _ablauf() { return this._liste.find((a) => a.id === this._id); }
  _pub(rest, daten) { this._hass.callService('mqtt', 'publish', { topic: `${this._cfg.basis}/auto/${rest}`, payload: JSON.stringify(daten) }); }
  _oeffne(a) { this._entwurf = JSON.parse(JSON.stringify(a)); this._zeige(); }
  _lokName(adr) { return (this._loks.find((l) => l.adr === adr) || {}).name || `Lok ${adr}`; }
  _weicheName(adr) { return (this._weichen.find((w) => Number(w.a) === adr) || {}).n || `Weiche ${adr}`; }

  _wert(s) { return s.w !== undefined ? s.w : s.n ? 'on' : 'off'; }
  _sensorName(e) { return (this._sensoren.find((x) => x[0] === e) || [e, e])[1]; }

  _text(s) {
    if (s.t === 'von') return `Wiederholen (${s.v}-mal):`;
    if (s.t === 'bis') return 'Ende der Wiederholung';
    if (s.t === 'warte' && s.m > s.v) return `${s.v} bis ${s.m} s warten (Zufall)`;
    if (s.t === 'rampe') return `${this._lokName(s.a)}: in ${s.d} s ${s.r === 0 ? 'rückwärts ' : ''}auf ${s.v} %`;
    if (s.t === 'sensor') return `Warten auf ${s.name || `${this._sensorName(s.e)}: ${this._wert(s) || 'jede Meldung'}`} (max. ${s.v} s)`;
    if (s.t === 'w') return `${this._weicheName(s.a)}: ${s.v ? 'gerade / Fahrt' : 'Abzweig / Halt'}`;
    if (s.t === 'fahr') return `${this._lokName(s.a)}: ${s.r === 0 ? 'rückwärts' : 'vorwärts'} mit ${s.v} %${s.d ? `, ${s.d} s lang, dann Halt` : ', fährt weiter'}`;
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
    let tief = false;
    this._q('schritte').replaceChildren(...schritte.map((s, i) => {
      const li = document.createElement('li');
      if (s.t === 'bis') tief = false;
      const einzug = tief;
      if (s.t === 'von') tief = true;
      li.style.setProperty('--art', FARBE[s.t]);
      const feld = e ? this._editor(s, i) : document.createElement('div');
      if (!e) feld.textContent = this._text(s);
      feld.classList.add('feld');
      if (einzug) feld.style.marginLeft = '18px';
      li.append(feld);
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
      if (!paare.some(([v]) => String(v) === String(wert))) el.append(new Option(wert === '' ? 'kein Sensor gefunden' : String(wert), wert));
      el.value = wert;
      el.onchange = () => fn(el.value);
      box.append(el);
    };
    const zahl = (key, min, max, einheit, teile = 1) => {      // teile = 10: Zehntel erlaubt
      const el = document.createElement('input');
      Object.assign(el, { type: 'number', min, max, value: s[key] || 0, step: 1 / teile, inputMode: teile > 1 ? 'decimal' : 'numeric' });
      el.setAttribute('aria-label', einheit);
      el.onchange = () => { s[key] = Math.min(max, Math.max(min, Math.round((Number(el.value) || min) * teile) / teile)); el.value = s[key]; };
      box.append(el, einheit);
    };
    const lok = () => (this._loks[0] || { adr: 3 }).adr;

    const griff = document.createElement('span');
    griff.className = 'griff';
    griff.textContent = '≡';
    griff.title = 'Ziehen zum Verschieben';
    griff.onpointerdown = (ev) => this._ziehen(ev, griff);
    box.append(griff);

    wahl(Object.entries(ARTEN), s.t, (t) => {
      const start = {
        w: { a: Number((this._weichen[0] || { a: 1 }).a), v: 1 }, fahr: { a: lok(), v: 30, r: 1, d: 10 },
        halt: { a: lok() }, rampe: { a: lok(), v: 30, r: 1, d: 5 }, sensor: { e: (this._sensoren[0] || [''])[0], w: 'off', v: 60 }, f: { a: lok(), n: 0, v: 1 }, warte: { v: 10 }, bis: {},
      }[t];
      // Eine Wiederholung wird gleich als Anfang, Inhalt und Ende angelegt
      if (t === 'von') liste.splice(i, 1, { t, v: 3 }, { t: 'warte', v: 5 }, { t: 'bis' });
      else liste[i] = { t, ...start };
      this._zeige();
    });
    if (s.t === 'w') {
      wahl(this._weichen.map((w) => [w.a, w.n || `Weiche ${w.a}`]), s.a, (v) => { s.a = Number(v); });
      wahl([[1, 'gerade / Fahrt'], [0, 'Abzweig / Halt']], s.v, (v) => { s.v = Number(v); });
    } else if (s.t === 'sensor') {
      const eigene = this._ausloeser || [];
      const paare = [
        ...eigene.map((x, k) => [`a${k}`, x.name]),
        ...this._sensoren.flatMap(([e, n]) => [[`off|${e}`, `${n}: geschlossen / aus`], [`on|${e}`, `${n}: offen / ein`]]),
      ];
      const k = eigene.findIndex((x) => x.name === s.name && x.e === s.e);
      const wert = k >= 0 ? `a${k}` : `${this._wert(s)}|${s.e}`;
      if (!paare.some((p) => p[0] === wert)) paare.unshift([wert, s.name || (s.e ? `${s.e}: ${this._wert(s)}` : 'Sensor wählen')]);
      wahl(paare, wert, (v) => {
        delete s.n;
        if (/^a\d+$/.test(v)) { const x = eigene[Number(v.slice(1))]; Object.assign(s, { e: x.e, w: x.w, name: x.name }); }
        else { const i = v.indexOf('|'); Object.assign(s, { w: v.slice(0, i), e: v.slice(i + 1) }); delete s.name; }
      });
      zahl('v', 1, 3600, 's höchstens');
    } else if (!['warte', 'von', 'bis'].includes(s.t)) {
      wahl(this._loks.map((l) => [l.adr, l.name]), s.a, (v) => { s.a = Number(v); this._zeige(); });
    }
    if (s.t === 'fahr') {
      wahl([[1, 'vorwärts'], [0, 'rückwärts']], s.r, (v) => { s.r = Number(v); });
      zahl('v', 1, 100, '% Tempo');
      zahl('d', 0, 3600, 's Dauer (0 = weiterfahren)', 10);
    }
    if (s.t === 'rampe') {
      wahl([[1, 'vorwärts'], [0, 'rückwärts']], s.r, (v) => { s.r = Number(v); });
      zahl('v', 0, 100, '% Ziel');
      zahl('d', 0.1, 3600, 's Rampenzeit', 10);
    }
    if (s.t === 'f') {
      const f = (this._loks.find((l) => l.adr === s.a) || { f: [] }).f;
      wahl(f.length ? f.map((x) => [x[0], `F${x[0]} ${x[1]}`]) : [[0, 'F0'], [1, 'F1'], [2, 'F2']], s.n, (v) => { s.n = Number(v); });
      wahl([[1, 'ein'], [0, 'aus'], [2, 'kurz']], s.v, (v) => { s.v = Number(v); });
    }
    if (s.t === 'warte') {
      zahl('v', 0.1, 3600, 'Sekunden', 10);
      zahl('m', 0, 3600, 's höchstens (Zufall, 0 = aus)', 10);
    }
    if (s.t === 'von') zahl('v', 2, 99, '-mal');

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

  // Funktioniert mit Maus und Finger (HTML-Drag-and-drop geht auf Handys nicht)
  _ziehen(ev, griff) {
    ev.preventDefault();
    const li = griff.closest('li'), ol = this._q('schritte'), liste = this._entwurf.schritte;
    const von = [...ol.children].indexOf(li);
    griff.setPointerCapture(ev.pointerId);
    li.classList.add('zieht');
    let nach = von;
    griff.onpointermove = (e) => {
      const andere = [...ol.children].filter((x) => x !== li);
      nach = andere.filter((x) => { const r = x.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; }).length;
      // Nur die Nachbarn umsetzen: das gezogene Element darf den Zeiger nicht verlieren
      andere.slice(0, nach).forEach((x) => ol.insertBefore(x, li));
      andere.slice(nach).reverse().forEach((x) => ol.insertBefore(x, li.nextSibling));
    };
    griff.onpointerup = griff.onpointercancel = () => {
      griff.onpointermove = griff.onpointerup = griff.onpointercancel = null;
      liste.splice(nach, 0, ...liste.splice(von, 1));
      this._zeige();
    };
  }

  _zeigeStatus() {
    if (!this._st) return;
    this._zeigeMeldung();
    const { zustand, id, schritt, rest, meldung } = this._st;
    const aktiv = zustand !== 'aus';
    const a = this._liste.find((x) => x.id === id);
    let text = meldung || 'Bereit';
    if (aktiv && a) {
      const r = zustand === 'pause' ? rest : Math.max(0, Math.round(rest - (Date.now() - this._stZeit) / 1000));
      const n = a.schritte[this._st.danach];
      const warte = a.schritte[schritt] && (a.schritte[schritt].t === 'warte' || a.schritte[schritt].d) ? ` (noch ${r} s)`
        : a.schritte[schritt] && a.schritte[schritt].t === 'sensor' ? ` (wartet auf ${a.schritte[schritt].name || this._sensorName(a.schritte[schritt].e)}, noch max. ${r} s)` : '';
      text = `${zustand === 'pause' ? 'Pause' : 'Läuft'}: ${a.name}${warte}. Danach: ${n ? this._text(n) : 'Ende'}`;
    }
    if (!this._online) text = 'Keine Verbindung zur Zentrale (neue Firmware aufgespielt und online?)';
    this._q('status').textContent = text;
    this._q('start').disabled = !this._online || aktiv || !this._ablauf() || !!this._entwurf;
    this._q('pause').disabled = !this._online || !aktiv;
    this._q('pause').textContent = zustand === 'pause' ? 'Weiter' : 'Pause';
    this._q('stop').disabled = !this._online || !aktiv;
    this._q('speichern').disabled = !this._online;
    this._q('kopie').disabled = !this._ablauf() || !!this._entwurf;
    this._q('bearbeiten').disabled = !this._ablauf() || !!this._entwurf || (aktiv && id === this._id);
    this._q('neu').disabled = this._q('wahl').disabled = !!this._entwurf;
    [...this._q('schritte').children].forEach((li, i) => li.classList.toggle('jetzt', !this._entwurf && aktiv && id === this._id && i === schritt));
  }
}

customElements.define('dcc-automatik-karte', DccAutomatikKarte);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'dcc-automatik-karte', name: 'DCC Automatik', description: 'Abläufe bearbeiten und starten' });
