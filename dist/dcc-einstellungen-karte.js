// Einstellungen: Farbe, WLAN der Zentrale, Firmware-Version. ziel: 'ha' (Standard) oder 'esp'
const HTML = `<style>
  ha-card { display: block; padding: 16px; max-width: 520px; }
  h3 { margin: 20px 0 8px; font-size: 1.05em; }
  h3:first-child { margin-top: 0; }
  input, button { font: inherit; min-height: 40px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); padding: 0 12px; }
  input:not([type]), input[type=password] { display: block; width: 100%; box-sizing: border-box; margin-bottom: 8px; }
  input[type=color] { width: 64px; padding: 4px; }
  button { cursor: pointer; }
  .haupt { background: var(--primary-color); color: var(--text-primary-color); border-color: transparent; }
  .zeile { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  small { color: var(--secondary-text-color); display: block; margin-top: 6px; }
</style>
<ha-card>
  <h3>Farbe</h3>
  <div class="zeile"><input type="color" id="farbe" value="#03a9f4" aria-label="Farbe"><button id="standard"></button></div>
  <h3>Heimnetz der Zentrale</h3>
  <input id="ssid" placeholder="WLAN-Name" maxlength="32">
  <input id="pw" type="password" placeholder="Passwort (leer = unverändert)" maxlength="63" autocomplete="new-password">
  <button id="wlanOk" class="haupt">Speichern und neu starten</button>
  <h3>Eigenes WLAN der Zentrale</h3>
  <input id="apName" placeholder="Name" maxlength="32">
  <input id="apPw" type="password" placeholder="Passwort, mind. 8 Zeichen (leer = unverändert)" maxlength="63" autocomplete="new-password">
  <button id="apOk" class="haupt">Speichern und neu starten</button>
  <small>Beim Neustart halten alle Loks an. Vertippt? BOOT-Taste der laufenden Zentrale 5 Sekunden halten stellt das WLAN aus dem Programm wieder her.</small>
  <h3>Zentrale</h3>
  <div id="info" role="status"></div>
</ha-card>`;

class DccEinstellungenKarte extends HTMLElement {
  setConfig(config) {
    this._cfg = Object.assign({ basis: 'dcc', ziel: 'ha' }, config || {});
    if (this.shadowRoot) return;
    this.attachShadow({ mode: 'open' }).innerHTML = HTML;
    const q = (i) => this.shadowRoot.getElementById(i);
    const schluessel = () => `farbe_${this._cfg.ziel}`;
    q('standard').textContent = this._cfg.ziel === 'ha' ? 'Farbe von Home Assistant' : 'Standardfarbe';
    q('farbe').onchange = () => this._senden({ [schluessel()]: q('farbe').value });
    q('standard').onclick = () => this._senden({ [schluessel()]: '' });
    const netz = (art, feld, name, pw) => {
      if (!q(name).value.trim()) { q('info').textContent = 'Bitte einen Namen eingeben.'; return; }
      if (!confirm('WLAN speichern und die Zentrale neu starten?')) return;
      this._senden({ [art]: { [feld]: q(name).value.trim(), pw: q(pw).value } });
      q(pw).value = '';
    };
    q('wlanOk').onclick = () => netz('wlan', 'ssid', 'ssid', 'pw');
    q('apOk').onclick = () => netz('ap', 'name', 'apName', 'apPw');
  }

  getCardSize() { return 8; }
  static getStubConfig() { return {}; }

  _senden(daten) {
    this._hass.callService('mqtt', 'publish', { topic: `${this._cfg.basis}/einstellungen/set`, payload: JSON.stringify(daten) });
  }

  set hass(h) {
    this._hass = h;
    const s = Object.values(h.states).find((x) => x.attributes && x.attributes.dcc_einstellungen);
    const q = (i) => this.shadowRoot.getElementById(i);
    if (!s) { q('info').textContent = 'Noch keine Daten von der Zentrale (neue Firmware aufgespielt?)'; return; }
    const a = s.attributes;
    const key = JSON.stringify(a);
    if (key === this._key) return;
    this._key = key;
    q('farbe').value = a[`farbe_${this._cfg.ziel}`] || '#03a9f4';
    for (const [id, wert] of [['ssid', a.wlan], ['apName', a.ap]]) if (this.shadowRoot.activeElement !== q(id)) q(id).value = wert || '';
    const zeilen = [`Firmware ${a.version}`, a.ip ? `Im Heimnetz: ${a.ip}` : 'Nicht im Heimnetz', `WLAN-Kanal ${a.kanal}`];
    if (a.ip && a.kanal !== a.soll_kanal) zeilen.push(`Achtung: Handregler erwarten Kanal ${a.soll_kanal}.`);
    if (a.meldung) zeilen.push(a.meldung);
    q('info').innerText = zeilen.join('\n');
  }
}

customElements.define('dcc-einstellungen-karte', DccEinstellungenKarte);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'dcc-einstellungen-karte', name: 'DCC Einstellungen', description: 'Farbe, WLAN und Firmware-Version' });

// Gewählte Farbe auf alle DCC-Karten in Home Assistant anwenden (die ESP-Seite macht das selbst)
for (const name of ['lok', 'gleisplan', 'cv', 'weichen', 'automatik', 'einstellungen']) {
  const tag = `dcc-${name}-karte`;
  if (window.dccEsp) break;
  customElements.whenDefined(tag).then(() => {
    const proto = customElements.get(tag).prototype;
    const alt = Object.getOwnPropertyDescriptor(proto, 'hass');
    Object.defineProperty(proto, 'hass', {
      configurable: true,
      get: alt.get,
      set(h) {
        alt.set.call(this, h);
        let s = h.states[this._farbId];
        if (!s) {
          s = Object.values(h.states).find((x) => x.attributes && x.attributes.dcc_einstellungen);
          this._farbId = s && s.entity_id;
        }
        const farbe = s && s.attributes.farbe_ha;
        if (farbe) this.style.setProperty('--primary-color', farbe);
        else this.style.removeProperty('--primary-color');
      },
    });
  });
}
