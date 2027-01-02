// Einstellungen: Farbe, Hardware der Zentrale, Home-Assistant-Zugang, WLAN, Firmware-Version. ziel: 'ha' (Standard) oder 'esp'
// ► Mindestversion der Zentrale für diese Oberfläche. Hier anpassen, wenn neue Funktionen eine neue Firmware brauchen.
const MIN_ZENTRALE = '0.9.5.4';

// "V0.9.5.4 (02-01-2027)" gegen "0.9.5.4" vergleichen, Stelle für Stelle
const zuAlt = (version) => {
  const ist = (String(version).match(/[\d.]+/) || ['0'])[0].split('.').map(Number);
  const soll = MIN_ZENTRALE.split('.').map(Number);
  for (let i = 0; i < Math.max(ist.length, soll.length); i++) {
    if ((ist[i] || 0) !== (soll[i] || 0)) return (ist[i] || 0) < (soll[i] || 0);
  }
  return false;
};

const pin = (id, text) => `<label>${text}<input type="number" min="1" max="48" id="${id}" inputmode="numeric"></label>`;
const zahl = (id, text) => `<label>${text}<input type="number" step="0.1" min="0" id="${id}" inputmode="decimal"></label>`;
const an = (id, text) => `<label class="an"><span>${text}</span><input type="checkbox" id="${id}"></label>`;

const HTML = `<style>
  ha-card { display: block; padding: 16px; max-width: 560px; }
  details { border-top: 1px solid var(--divider-color); }
  summary { cursor: pointer; padding: 12px 0; font-weight: 600; font-size: 1.05em; }
  details > div { padding: 0 0 14px; }
  h4 { margin: 14px 0 6px; font-size: .95em; }
  input, button, select { font: inherit; min-height: 40px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); padding: 0 10px; box-sizing: border-box; min-width: 0; }
  select { display: block; width: 100%; margin: 3px 0 8px; }
  .text { display: block; width: 100%; margin-bottom: 8px; }
  input[type=color] { width: 64px; padding: 4px; }
  input[type=checkbox] { width: 22px; min-height: 22px; accent-color: var(--primary-color); }
  button { cursor: pointer; }
  .haupt { background: var(--primary-color); color: var(--text-primary-color); border-color: transparent; }
  .breit { width: 100%; margin-top: 12px; }
  .zeile { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .raster { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 8px; }
  label { display: flex; flex-direction: column; gap: 3px; font-size: .85em; color: var(--secondary-text-color); }
  label.an { flex-direction: row; justify-content: space-between; align-items: center; font-size: 1em; color: var(--primary-text-color); min-height: 36px; }
  .liste > div { display: grid; gap: 8px; margin-bottom: 8px; align-items: center; }
  #wListe > div, .kopfW { grid-template-columns: 1fr 1fr 1fr 44px; }
  #rListe > div { grid-template-columns: 1fr 80px 44px; }
  .kopfW { display: grid; gap: 8px; font-size: .85em; color: var(--secondary-text-color); margin: 8px 0 3px; }
  .punkt { font-size: .85em; color: var(--secondary-text-color); }
  small { color: var(--secondary-text-color); display: block; margin-top: 6px; }
  [hidden] { display: none !important; }
  #meldung { margin-top: 10px; font-weight: 600; }
</style>
<ha-card>
  <details open><summary>Darstellung</summary><div class="zeile"><input type="color" id="farbe" value="#03a9f4" aria-label="Farbe"><button id="standard"></button></div></details>

  <details><summary>Hauptgleis</summary><div>
    <h4>ESP-Pinbelegung H-Brücke BTS7960</h4>
    <div class="raster">${pin('r', 'ESP-Pin → RPWM')}${pin('l', 'ESP-Pin → LPWM')}${pin('ren', 'ESP-Pin → R_EN')}${pin('len', 'ESP-Pin → L_EN')}</div>
    ${an('strom', 'Strommessung mit Kurzschlussabschaltung')}
    <div id="stromBox">
      <label>Messung über<select id="art"><option value="0">IS-Pins der BTS7960</option><option value="1">externer Sensor ACS758</option></select></label>
      <div class="raster" id="isBox">${pin('ris', 'ESP-Pin (1-10) ← R_IS')}<label>ESP-Pin (1-10) ← L_IS<input type="number" min="0" max="10" id="lis" inputmode="numeric"></label></div>
      <small id="isHinweis">L_IS = 0: R_IS und L_IS sind verbunden und hängen gemeinsam am Pin von R_IS. Vor dem Anschließen Schaltplan und Schutzwiderstand in der Anleitung beachten.</small>
      <div class="raster" id="acsBox">${pin('sp', 'ESP-Pin (1-10) ← OUT')}</div>
      <div class="raster">${zahl('mva', 'mV pro A')}${zahl('grenze', 'Aus ab A (100 ms)')}${zahl('sofort', 'Sofort aus ab A')}</div>
      <small>mV pro A: IS mit je 1 kΩ, beide verbunden = 59; getrennt = 118; ACS758-050B = 26,4.</small>
    </div>
  </div></details>

  <details><summary>Programmiergleis</summary><div>
    ${an('prog', 'Programmiergleis angeschlossen (L298N oder DRV8874)')}
    <div id="progBox">
      <small id="parallel"></small>
      <h4>Zusätzliche ESP-Pinbelegung</h4>
      <div class="raster">${pin('ena', 'ESP-Pin → ENA / SLEEP')}${pin('sense', 'ESP-Pin (1-10) ← SENSE / CS')}</div>
      <div class="raster">${zahl('pmax', 'Aus ab mA')}${zahl('pmv', 'mV pro A')}</div>
      <small>mV pro A: 1 Ω am L298N = 1000, DRV8874-Modul (Pololu) = 1100.</small>
    </div>
    <div id="svcBox">${an('svc', 'Ohne Programmiergleis über das Hauptgleis senden')}</div>
  </div></details>

  <details><summary>Weichen an der Zentrale</summary><div>
    ${an('weichen', 'Direkt angeschlossene Weichen')}
    <div id="wBox">
      <div class="raster"><label>Schaltimpuls in ms<input type="number" min="50" max="2000" id="imp" inputmode="numeric"></label></div>
      ${an('low', 'Relaismodul schaltet bei LOW')}
      <div class="kopfW"><span>Nummer</span><span>ESP-Pin gerade</span><span>ESP-Pin abzweig</span></div><div class="liste" id="wListe"></div><button id="wNeu">+ Weiche</button>
      <small>Die Nummer (1-2044) ist die Adresse, mit der die Weiche angesteuert wird. Für DCC-Decoder ist sie dann belegt.</small>
    </div>
  </div></details>

  <details><summary>Reed-Rückmeldekontakte</summary><div>
    ${an('reed', 'Reed-Kontakte angeschlossen')}
    <div id="rBox"><h4>Name und ESP-Pin je Kontakt</h4><div class="liste" id="rListe"></div><button id="rNeu">+ Kontakt</button>
    <small>Kontakt zwischen ESP-Pin und GND. In der Automatik bei „Auf Sensor warten“ wählbar, in HA als Belegt-Sensor.</small></div>
  </div></details>

  <button id="hwOk" class="haupt breit">Hardware speichern und neu starten</button>

  <details><summary>Funk an Decoder</summary><div>
    ${an('funk', 'DCC zusätzlich per Funk senden')}
    <small>Gilt sofort, ohne Neustart. Nur für eigene Decoder mit Funkempfang auf demselben WLAN-Kanal.</small>
  </div></details>

  <details><summary>Home Assistant (MQTT)</summary><div>
    <input class="text" id="mHost" placeholder="IP von Home Assistant (leer = ohne HA)" maxlength="63">
    <input class="text" id="mPort" type="number" placeholder="Port (1883)" min="1" max="65535">
    <input class="text" id="mUser" placeholder="Benutzer" maxlength="63" autocomplete="off">
    <input class="text" id="mPw" type="password" placeholder="Passwort (leer = unverändert)" maxlength="63" autocomplete="new-password">
    <button id="mqttOk" class="haupt">Speichern und neu starten</button>
    <small>Falsche Angaben trennen die Verbindung zu Home Assistant. Korrigieren geht dann über die ESP-Seite.</small>
  </div></details>

  <details><summary>Heimnetz der Zentrale</summary><div>
    <input class="text" id="ssid" placeholder="WLAN-Name" maxlength="32">
    <input class="text" id="pw" type="password" placeholder="Passwort (leer = unverändert)" maxlength="63" autocomplete="new-password">
    <button id="wlanOk" class="haupt">Speichern und neu starten</button>
    <label>WLAN-Kanal (wie im Router und Handregler)<input type="number" min="1" max="13" id="kanal" inputmode="numeric"></label>
    <button id="kanalOk">Kanal speichern und neu starten</button>
  </div></details>

  <details><summary>Eigenes WLAN der Zentrale</summary><div>
    <input class="text" id="apName" placeholder="Name" maxlength="32">
    <input class="text" id="apPw" type="password" placeholder="Passwort, mind. 8 Zeichen (leer = unverändert)" maxlength="63" autocomplete="new-password">
    <button id="apOk" class="haupt">Speichern und neu starten</button>
  </div></details>

  <details><summary>Firmware-Update per WLAN</summary><div>
    <button id="updateOk" class="haupt">Update-Modus starten</button>
    <small>Die Gleise werden abgeschaltet, Home Assistant und die ESP-Seite sind so lange nicht erreichbar. Dann in PlatformIO die Umgebung „zentrale_ota“ hochladen. Ohne Upload startet die Zentrale nach 10 Minuten normal, Aus- und Einschalten beendet den Modus sofort.</small>
  </div></details>

  <div id="meldung" role="status"></div>
  <small>Beim Neustart halten alle Loks an. Vertippt? BOOT-Taste der laufenden Zentrale 5 Sekunden halten: WLAN, MQTT und Hardware stehen wieder auf den Startwerten.</small>
  <details open><summary>Zentrale</summary><div id="info"></div></details>
</ha-card>`;

const ZAHLEN = ['r', 'l', 'ren', 'len', 'pmax', 'pmv', 'art', 'ris', 'lis', 'sp', 'imp', 'mva', 'grenze', 'sofort', 'ena', 'sense'];
const HAKEN = ['strom', 'prog', 'svc', 'weichen', 'low', 'reed'];

class DccEinstellungenKarte extends HTMLElement {
  setConfig(config) {
    this._cfg = Object.assign({ basis: 'dcc', ziel: 'ha' }, config || {});
    if (this.shadowRoot) return;
    this.attachShadow({ mode: 'open' }).innerHTML = HTML;
    const q = (i) => this.shadowRoot.getElementById(i);
    this._q = q;
    const schluessel = () => `farbe_${this._cfg.ziel}`;
    q('standard').textContent = this._cfg.ziel === 'ha' ? 'Farbe von Home Assistant' : 'Standardfarbe';
    q('farbe').onchange = () => this._senden({ [schluessel()]: q('farbe').value });
    q('standard').onclick = () => this._senden({ [schluessel()]: '' });

    const netz = (art, feld, name, pw) => {
      if (!q(name).value.trim()) { q('meldung').textContent = 'Bitte einen Namen eingeben.'; return; }
      if (!confirm('WLAN speichern und die Zentrale neu starten?')) return;
      this._senden({ [art]: { [feld]: q(name).value.trim(), pw: q(pw).value } });
      q(pw).value = '';
    };
    q('wlanOk').onclick = () => netz('wlan', 'ssid', 'ssid', 'pw');
    q('apOk').onclick = () => netz('ap', 'name', 'apName', 'apPw');
    q('kanalOk').onclick = () => {
      if (confirm('Kanal speichern und die Zentrale neu starten?')) this._senden({ kanal: Number(q('kanal').value) });
    };
    q('updateOk').onclick = () => {
      if (confirm('Gleise abschalten und in den Update-Modus wechseln?')) this._senden({ update: true });
    };
    q('mqttOk').onclick = () => {
      if (!confirm('Zugang speichern und die Zentrale neu starten?')) return;
      this._senden({ mqtt: { host: q('mHost').value.trim(), port: Number(q('mPort').value) || 1883, user: q('mUser').value.trim(), pw: q('mPw').value } });
      q('mPw').value = '';
    };

    for (const id of HAKEN) q(id).onchange = () => this._sichtbar();
    for (const id of ['r', 'l']) q(id).oninput = () => this._sichtbar();
    q('art').onchange = () => {                       // passenden Umrechnungswert vorschlagen
      q('mva').value = q('art').value === '1' ? 26.4 : Number(q('lis').value) ? 118 : 59;
      this._sichtbar();
    };
    q('funk').onchange = () => this._senden({ funk: q('funk').checked });
    q('wNeu').onclick = () => this._weiche();
    q('rNeu').onclick = () => this._reed();
    q('hwOk').onclick = () => {
      if (!this._geladen) { q('meldung').textContent = 'Noch keine Daten von der Zentrale.'; return; }
      if (!confirm('Hardware speichern und die Zentrale neu starten? Pins bitte vorher mit der Verdrahtung vergleichen.')) return;
      this._senden({ hw: this._hardware() });
    };
  }

  getCardSize() { return 8; }
  static getStubConfig() { return {}; }

  _sichtbar() {
    const q = this._q;
    q('stromBox').hidden = !q('strom').checked;
    const acs = q('art').value === '1';
    q('acsBox').hidden = !acs;
    q('isBox').hidden = q('isHinweis').hidden = acs;
    q('parallel').textContent = `Parallel zur BTS7960 angesteuert: IN1 an ESP-Pin ${q('r').value || '?'} (wie RPWM), IN2 an ESP-Pin ${q('l').value || '?'} (wie LPWM). Dafür sind keine eigenen Pins nötig. Beim L298N den ENA-Jumper abziehen.`;
    q('progBox').hidden = !q('prog').checked;
    q('svcBox').hidden = q('prog').checked;
    q('wBox').hidden = !q('weichen').checked;
    q('rBox').hidden = !q('reed').checked;
  }

  // Eine Zeile mit Eingabefeldern und Löschtaste
  _zeile(liste, felder) {
    const box = this._q(liste);
    if (box.children.length >= 8) return;
    const z = document.createElement('div');
    for (const [typ, wert, text] of felder) {
      const i = document.createElement('input');
      i.type = typ;
      i.value = wert;
      i.setAttribute('aria-label', text);
      i.placeholder = text;
      if (typ === 'text') i.maxLength = 24;
      z.append(i);
    }
    const x = document.createElement('button');
    x.textContent = '✕';
    x.setAttribute('aria-label', 'Entfernen');
    x.onclick = () => z.remove();
    z.append(x);
    box.append(z);
  }

  _weiche(w) {
    const nr = Math.max(128, ...this._werte('wListe').map((x) => Number(x[0]) || 0)) + 1;
    const [a, g, s] = w || [nr, '', ''];
    this._zeile('wListe', [['number', a, 'Nummer'], ['number', g, 'Pin gerade'], ['number', s, 'Pin abzweig']]);
  }

  _reed(r) {
    const [name, p] = r || [`Reed ${this._q('rListe').children.length + 1}`, ''];
    this._zeile('rListe', [['text', name, 'Name'], ['number', p, 'Pin']]);
  }

  _werte(liste) {
    return [...this._q(liste).children].map((z) => [...z.querySelectorAll('input')].map((i) => i.value.trim()));
  }

  _hardware() {
    const h = {};
    for (const id of ZAHLEN) if (this._q(id).value !== '') h[id] = Number(this._q(id).value);
    for (const id of HAKEN) h[id] = this._q(id).checked;
    h.w = this._werte('wListe').map((z) => z.map(Number));
    h.rd = this._werte('rListe').map(([name, p]) => [name, Number(p)]);
    return h;
  }

  // Formulare nur füllen, wenn sich der Wert in der Zentrale ändert, sonst gehen Eingaben verloren
  _neu(name, wert) {
    this._alt = this._alt || {};
    const t = JSON.stringify(wert);
    if (this._alt[name] === t) return false;
    this._alt[name] = t;
    return true;
  }

  _senden(daten) {
    this._hass.callService('mqtt', 'publish', { topic: `${this._cfg.basis}/einstellungen/set`, payload: JSON.stringify(daten) });
  }

  set hass(h) {
    this._hass = h;
    const s = Object.values(h.states).find((x) => x.attributes && x.attributes.dcc_einstellungen);
    const q = this._q;
    if (!s) { q('info').textContent = 'Noch keine Daten von der Zentrale (neue Firmware aufgespielt?)'; return; }
    const a = s.attributes;
    if (!this._neu('alles', a)) return;
    if (this._neu('farbe', a[`farbe_${this._cfg.ziel}`])) q('farbe').value = a[`farbe_${this._cfg.ziel}`] || '#03a9f4';
    for (const [id, wert] of [['ssid', a.wlan], ['apName', a.ap], ['mHost', a.mqtt_host], ['mPort', a.mqtt_port], ['mUser', a.mqtt_user], ['kanal', a.soll_kanal]]) {
      if (this._neu(id, wert)) q(id).value = wert ?? '';
    }
    if (a.hw && this._neu('hw', a.hw)) {
      this._geladen = true;
      for (const id of ZAHLEN) q(id).value = typeof a.hw[id] === 'number' ? Math.round(a.hw[id] * 10) / 10 : '';
      for (const id of HAKEN) q(id).checked = !!a.hw[id];
      q('wListe').replaceChildren();
      q('rListe').replaceChildren();
      for (const w of a.hw.w || []) this._weiche(w);
      for (const r of a.hw.rd || []) this._reed(r);
      this._sichtbar();
    }
    if (this._neu('funk', a.funk)) q('funk').checked = !!a.funk;
    q('meldung').textContent = a.meldung || '';
    const zeilen = [`Firmware ${a.version}`, a.ip ? `Im Heimnetz: ${a.ip}` : 'Nicht im Heimnetz', `WLAN-Kanal ${a.kanal}`];
    if (a.ip && a.kanal !== a.soll_kanal) zeilen.push(`Achtung: Handregler erwarten Kanal ${a.soll_kanal}.`);
    if (zuAlt(a.version)) zeilen.push(`Achtung: Diese Oberfläche braucht mindestens V${MIN_ZENTRALE}. Bitte die Zentrale neu flashen.`);
    if (a.standard_pw) zeilen.push('Achtung: Das WLAN der Zentrale hat noch das Standard-Passwort. Bitte ändern.');
    q('info').innerText = zeilen.join('\n');
  }
}

customElements.define('dcc-einstellungen-karte', DccEinstellungenKarte);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'dcc-einstellungen-karte', name: 'DCC Einstellungen', description: 'Farbe, Hardware, MQTT, WLAN und Firmware-Version' });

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
