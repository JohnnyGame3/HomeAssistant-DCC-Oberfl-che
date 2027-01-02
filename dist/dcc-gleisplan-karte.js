/* DCC Gleisplan-Karte für Home Assistant (Lovelace Custom Card)
 * Gleisplan mit LGB-Gleisen zeichnen (Teile aneinandersetzen), Weichen mit DCC-Adresse versehen
 * und im Betrieb per Klick schalten.
 *
 * Außerdem lassen sich Signale setzen (Hauptsignal 1 oder 2 Flügel, Vorsignal, Lichtsignal) und im Betrieb schalten.
 * Adressen 1-2044 laufen über DCC, Ausnahme 129-132: das sind die vier direkt an der Zentrale angeschlossenen Ausgänge.
 *
 * Der Plan liegt als "retained" MQTT-Nachricht (dcc/gleisplan) im Broker und wird in Home Assistant als
 * Sensor angezeigt. Bearbeiten und Speichern funktioniert auch, wenn die Zentrale offline ist.
 *
 * Alle Maße in Millimeter, Mittellinie des Gleises. Das Gleis-Sortiment steht in KATALOG und lässt sich
 * ergänzen. Weichen: gerader Strang = r*sin(w), Abzweig = Bogen mit Radius r und Winkel w.
 */

// ---------------------------------------------------------------------------
// Katalog (LGB: R1 600 mm, R2 780 mm, R3 1195 mm, R5 2320 mm Radius der Gleismitte)
// ---------------------------------------------------------------------------
const KARTEN_VERSION = 'v12 (Löschen mit Rechtsklick)';
console.info('%c DCC Gleisplan-Karte ' + KARTEN_VERSION, 'color:#03a9f4;font-weight:bold');

const KATALOG = [
  { k: 'G1200', gruppe: 'Gerade', name: '1200', typ: 'g', l: 1200 },
  { k: 'G600',  gruppe: 'Gerade', name: '600',  typ: 'g', l: 600 },
  { k: 'G300',  gruppe: 'Gerade', name: '300',  typ: 'g', l: 300 },
  { k: 'G150',  gruppe: 'Gerade', name: '150',  typ: 'g', l: 150 },
  { k: 'R1_30', gruppe: 'Bogen',  name: 'R1 30°',   typ: 'b', r: 600,  w: 30 },
  { k: 'R1_7',  gruppe: 'Bogen',  name: 'R1 7,5°',  typ: 'b', r: 600,  w: 7.5 },
  { k: 'R2_30', gruppe: 'Bogen',  name: 'R2 30°',   typ: 'b', r: 780,  w: 30 },
  { k: 'R3_22', gruppe: 'Bogen',  name: 'R3 22,5°', typ: 'b', r: 1195, w: 22.5 },
  { k: 'R5_15', gruppe: 'Bogen',  name: 'R5 15°',   typ: 'b', r: 2320, w: 15 },
  { k: 'R5_7',  gruppe: 'Bogen',  name: 'R5 7,5°',  typ: 'b', r: 2320, w: 7.5 },
  { k: 'W_R1',  gruppe: 'Weiche', name: 'Weiche R1 30°',   typ: 'w', r: 600,  w: 30 },
  { k: 'W_R3',  gruppe: 'Weiche', name: 'Weiche R3 22,5°', typ: 'w', r: 1195, w: 22.5 },
];
const KAT = {};
KATALOG.forEach((d) => (KAT[d.k] = d));

// Signale: n = Anzahl der Adressen (Flügel), Zustand 1 = Fahrt, 0 = Halt (bei Vorsignal: Fahrt erwartet / Warnung)
const SIGNALE = {
  HP1: { name: 'Hauptsignal 1 Flügel', n: 1, texte: ['Hp0 Halt', 'Hp1 Fahrt'] },
  HP2: { name: 'Hauptsignal 2 Flügel', n: 2, texte: ['Hp0 Halt', 'Hp1 Fahrt', 'Hp2 Langsamfahrt'] },
  VR:  { name: 'Vorsignal',            n: 1, texte: ['Vr0 Halt erwarten', 'Vr1 Fahrt erwarten'] },
  LS:  { name: 'Lichtsignal',          n: 1, texte: ['Rot', 'Grün'] },
};
const REL_VON = 129;   // direkt an der Zentrale angeschlossene Ausgänge
const REL_BIS = 132;
const ADR_MAX = 2044;  // höchste DCC-Zubehöradresse

function adrOk(n) { return Number.isInteger(n) && n >= 1 && n <= ADR_MAX; }

const RAD = Math.PI / 180;
const TOL_POS = 25;     // mm: so nah müssen zwei Enden beieinander liegen, um als verbunden zu gelten
const TOL_WINKEL = 8;   // Grad

// ---------------------------------------------------------------------------
// Geometrie (reine Funktionen, ohne DOM)
// ---------------------------------------------------------------------------
function norm(a) {
  a = ((a % 360) + 360) % 360;
  return a > 180 ? a - 360 : a;
}
function r2(v) { return Math.round(v * 100) / 100; }

// Teile aus dem Katalog, dazu Geraden mit freier Länge ("G:437") und Flexgleise
// ("F:Radius:Richtung:Winkel:Gerade:Richtung:Winkel", Richtung 1 = rechts, -1 = links)
function teilDef(k) {
  if (KAT[k]) return KAT[k];
  const p = String(k).split(':');
  if (p[0] === 'G' && Number(p[1]) > 0) return { gruppe: 'Gerade', name: `${Number(p[1])} mm`, typ: 'g', l: Number(p[1]) };
  if (p[0] === 'F' && p.length === 7) {
    const [R, d1, a1, S, d2, a2] = p.slice(1).map(Number);
    return { gruppe: 'Flexgleis', name: a1 > 0.5 || a2 > 0.5 ? `R ${Math.round(R)} mm` : 'gerade', typ: 'f', R, d1, a1, S, d2, a2 };
  }
  return null;
}

// Verlauf eines Flexgleises: Bogen, Gerade, Bogen
function flexGeo(d) {
  let x = 0, y = 0, h = 0, pfad = 'M0 0';
  const pts = [[0, 0]];
  const bogen = (richtung, winkel) => {
    if (winkel < 0.01) return;
    const cx = x + d.R * Math.cos((h + richtung * 90) * RAD), cy = y + d.R * Math.sin((h + richtung * 90) * RAD);
    const punkt = (a) => [cx - d.R * Math.cos((h + richtung * (a + 90)) * RAD), cy - d.R * Math.sin((h + richtung * (a + 90)) * RAD)];
    for (let i = 1; i <= 4; i++) pts.push(punkt((winkel * i) / 4));
    [x, y] = punkt(winkel);
    pfad += ` A${d.R} ${d.R} 0 ${winkel > 180 ? 1 : 0} ${richtung > 0 ? 1 : 0} ${r2(x)} ${r2(y)}`;
    h += richtung * winkel;
  };
  bogen(d.d1, d.a1);
  if (d.S > 0.01) {
    x += d.S * Math.cos(h * RAD); y += d.S * Math.sin(h * RAD);
    pts.push([x, y]);
    pfad += ` L${r2(x)} ${r2(y)}`;
  }
  bogen(d.d2, d.a2);
  return { conns: [{ x: 0, y: 0, a: 180 }, { x, y, a: norm(h) }], wege: [pfad], pts };
}

// Flexgleis vom offenen Anschluss a zum offenen Anschluss b: möglichst großer, überall gleicher Radius
function flexPlanen(a, b) {
  const c = Math.cos(a.a * RAD), s = Math.sin(a.a * RAD);
  const gx = (b.x - a.x) * c + (b.y - a.y) * s, gy = -(b.x - a.x) * s + (b.y - a.y) * c;
  const gh = norm(b.a + 180 - a.a);
  const mod = (w) => { const m = ((w % 360) + 360) % 360; return m > 359.99 ? 0 : m; };
  const abstand = Math.hypot(gx, gy);
  for (let R = 20000; R >= 300; R *= 0.997) {
    let beste = null;
    for (const d1 of [1, -1]) {
      for (const d2 of [1, -1]) {
        const vx = gx + R * Math.cos((gh + d2 * 90) * RAD), vy = gy + R * Math.sin((gh + d2 * 90) * RAD) - d1 * R;
        const D = Math.hypot(vx, vy);
        if (d1 !== d2 && D < 2 * R) continue;
        const S = d1 === d2 ? D : Math.sqrt(D * D - 4 * R * R);
        const th = Math.atan2(vy, vx) / RAD + (d1 === d2 ? 0 : (d1 * Math.atan2(2 * R, S)) / RAD);
        const a1 = mod(d1 * th), a2 = mod(d2 * (gh - th));
        const laenge = S + R * (a1 + a2) * RAD;
        if (a1 > 200 || a2 > 200 || a1 + a2 > 300 || laenge > 2 * abstand + 100) continue;
        if (!beste || laenge < beste.laenge) beste = { R: r2(R), d1, a1, S, d2, a2, laenge };
      }
    }
    if (beste) {
      const q = beste;
      return { radius: q.R, key: ['F', q.R, q.d1, r2(q.a1), r2(q.S), q.d2, r2(q.a2)].join(':') };
    }
  }
  return null;
}

// Kleines Bild eines Teils für die Kacheln
function teilBild(key) {
  const g = lokalGeo(key, 1);
  const xs = g.pts.map((p) => p[0]), ys = g.pts.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  return `<svg class="bild" viewBox="${Math.min(...xs) - 60} ${Math.min(...ys) - 60} ${w + 120} ${h + 120}">${g.wege.map((d) => `<path d="${d}"/>`).join('')}</svg>`;
}

// Lokale Geometrie eines Teils: Anschluss 0 liegt im Ursprung und zeigt nach hinten (180°).
// conns: Anschlüsse {x,y,a} (a = Richtung, in die der Anschluss nach außen zeigt)
// wege: Mittellinien als SVG-Pfad (Weichen haben zwei: 0 = gerade, 1 = Abzweig)
// pts: Punkte für die Ausdehnung. s = +1 rechts, -1 links
function lokalGeo(key, s) {
  const d = teilDef(key);
  if (!d) return { conns: [], wege: [], pts: [] };
  if (d.typ === 'f') return flexGeo(d);
  if (d.typ === 'g') {
    return {
      conns: [{ x: 0, y: 0, a: 180 }, { x: d.l, y: 0, a: 0 }],
      wege: [`M0 0 L${d.l} 0`],
      pts: [[0, 0], [d.l, 0]],
    };
  }
  const th = d.w * RAD;
  const ex = d.r * Math.sin(th);
  const ey = s * d.r * (1 - Math.cos(th));
  const sweep = s > 0 ? 1 : 0;
  const bogen = `M0 0 A${d.r} ${d.r} 0 0 ${sweep} ${r2(ex)} ${r2(ey)}`;
  const mx = d.r * Math.sin(th / 2);
  const my = s * d.r * (1 - Math.cos(th / 2));
  if (d.typ === 'b') {
    return {
      conns: [{ x: 0, y: 0, a: 180 }, { x: ex, y: ey, a: s * d.w }],
      wege: [bogen],
      pts: [[0, 0], [mx, my], [ex, ey]],
    };
  }
  // Weiche: gerader Strang genauso lang wie die x-Ausdehnung des Bogens
  return {
    conns: [{ x: 0, y: 0, a: 180 }, { x: ex, y: 0, a: 0 }, { x: ex, y: ey, a: s * d.w }],
    wege: [`M0 0 L${r2(ex)} 0`, bogen],
    pts: [[0, 0], [ex, 0], [mx, my], [ex, ey]],
    weiche: true,
  };
}

function weltPunkt(t, lx, ly) {
  const r = t.r * RAD, c = Math.cos(r), sn = Math.sin(r);
  return { x: t.x + lx * c - ly * sn, y: t.y + lx * sn + ly * c };
}

function weltConns(t) {
  return lokalGeo(t.t, t.s).conns.map((c, k) => {
    const p = weltPunkt(t, c.x, c.y);
    return { pid: t.i, k, x: p.x, y: p.y, a: norm(c.a + t.r) };
  });
}

// Neues Teil so setzen, dass sein Anschluss k an dem Weltanschluss "an" ({x,y,a}) liegt
function platziereAn(key, s, an, k) {
  const g = lokalGeo(key, s);
  if (k >= g.conns.length) k = 0;
  const c = g.conns[k];
  const r = norm(an.a + 180 - c.a);
  const rr = r * RAD;
  const ox = an.x - (c.x * Math.cos(rr) - c.y * Math.sin(rr));
  const oy = an.y - (c.x * Math.sin(rr) + c.y * Math.cos(rr));
  return { t: key, s, x: r2(ox), y: r2(oy), r: r2(r) };
}

// Alle Anschlüsse und welche davon noch frei sind
function verbindungen(teile) {
  const alle = [];
  for (const t of teile) for (const c of weltConns(t)) alle.push(c);
  const belegt = new Set();
  for (let i = 0; i < alle.length; i++) {
    for (let j = i + 1; j < alle.length; j++) {
      const a = alle[i], b = alle[j];
      if (a.pid === b.pid) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > TOL_POS) continue;
      if (Math.abs(norm(a.a - b.a + 180)) > TOL_WINKEL) continue;
      belegt.add(`${a.pid}:${a.k}`);
      belegt.add(`${b.pid}:${b.k}`);
    }
  }
  return { alle, offen: alle.filter((c) => !belegt.has(`${c.pid}:${c.k}`)) };
}

function ausdehnung(teile, signale) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  const punkt = (x, y) => {
    minx = Math.min(minx, x); maxx = Math.max(maxx, x);
    miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  };
  for (const t of teile) {
    for (const [lx, ly] of lokalGeo(t.t, t.s).pts) {
      const p = weltPunkt(t, lx, ly);
      punkt(p.x, p.y);
    }
  }
  for (const s of signale || []) { punkt(s.x - 160, s.y - 280); punkt(s.x + 160, s.y + 120); }
  return (teile.length || (signale && signale.length)) ? { minx, miny, maxx, maxy } : null;
}

// Zubehör-Adressen, für die Home Assistant je einen Schalter bekommt (Weichen und Signale)
function zubehoerListe(plan) {
  const m = new Map();
  for (const t of plan.teile || []) {
    const d = KAT[t.t];
    if (d && d.typ === 'w' && t.a != null && !m.has(t.a)) {
      m.set(t.a, { uid: `dcc_weiche${t.a}`, name: `Weiche ${t.a}`, icon: 'mdi:call-split' });
    }
  }
  for (const s of plan.signale || []) {
    if (s.a != null && !m.has(s.a)) {
      m.set(s.a, { uid: `dcc_signal${s.a}`, name: s.t === 'HP2' ? `Signal ${s.a} Flügel 1` : `Signal ${s.a}`, icon: 'mdi:traffic-light' });
    }
    if (s.t === 'HP2' && s.a2 != null && !m.has(s.a2)) {
      m.set(s.a2, { uid: `dcc_signal${s.a2}`, name: `Signal ${s.a2} Flügel 2`, icon: 'mdi:traffic-light' });
    }
  }
  return m;
}

// Aktueller Signalbegriff: z = 0 Halt, 1 Fahrt, 2 Langsamfahrt (nur Hauptsignal 2 Flügel)
function sigZustand(s, wz) {
  const phys = (adr) => {
    const l = adr != null ? (wz || {})[String(adr)] : undefined;
    if (l === undefined) return undefined;
    return s.v ? 1 - l : l;
  };
  const p1 = phys(s.a);
  if (s.t === 'HP2') {
    const p2 = phys(s.a2);
    return { z: p1 === 1 && p2 === 1 ? 2 : (p1 === 1 ? 1 : 0), bekannt: p1 !== undefined && p2 !== undefined };
  }
  return { z: p1 === 1 ? 1 : 0, bekannt: p1 !== undefined };
}

// Signalsymbol (schematisch, Ansicht von der Seite). Ursprung = Fuß des Mastes, Mast zeigt nach oben.
function signalSvg(s, wz, sel) {
  const { z, bekannt } = sigZustand(s, wz);
  const ROT = '#d32f2f', GRUEN = '#43a047', ORANGE = '#fb8c00', GELB = '#fbc02d';
  const fluegel = (y, ang, farbe) =>
    `<g transform="translate(0 ${y}) rotate(${ang})"><line x1="0" y1="0" x2="135" y2="0" stroke="${farbe}" stroke-width="34" stroke-linecap="round"/>` +
    `<line x1="45" y1="0" x2="70" y2="0" stroke="#fff" stroke-width="34"/></g>`;
  let ic = '<circle r="32" fill="#555"/><line x1="0" y1="0" x2="0" y2="-245" stroke="#555" stroke-width="18" stroke-linecap="round"/>';
  if (s.t === 'HP1') {
    ic += fluegel(-215, z ? -45 : 0, z ? GRUEN : ROT);
  } else if (s.t === 'HP2') {
    ic += fluegel(-215, z >= 1 ? -45 : 0, z === 2 ? ORANGE : (z === 1 ? GRUEN : ROT));
    ic += fluegel(-160, z >= 2 ? -45 : 0, z >= 2 ? ORANGE : ROT);
  } else if (s.t === 'VR') {
    ic += z ? `<ellipse cx="0" cy="-205" rx="24" ry="62" fill="${GRUEN}" stroke="#fff" stroke-width="8"/>`
            : `<circle cx="0" cy="-205" r="62" fill="${GELB}" stroke="#fff" stroke-width="8"/>`;
  } else if (s.t === 'LS') {
    ic += '<rect x="-48" y="-265" width="96" height="190" rx="24" fill="#212121"/>' +
          `<circle cx="0" cy="-215" r="30" fill="${z ? '#4a2a2a' : '#ff1744'}"/>` +
          `<circle cx="0" cy="-125" r="30" fill="${z ? '#00e676' : '#2a4a2a'}"/>`;
  }
  const spiegel = s.m ? -1 : 1;
  let txt = s.a != null ? `S${s.a}` : 'S?';
  if (s.t === 'HP2') txt += s.a2 != null ? `/${s.a2}` : '/?';
  if (s.a != null && !bekannt) txt += ' ?';
  const kreis = sel ? '<circle class="selkreis" cx="0" cy="-125" r="185"/>' : '';
  return `<g transform="translate(${r2(s.x)} ${r2(s.y)})">${kreis}<g transform="scale(${spiegel} 1)">${ic}</g>` +
         `<text class="lbl2" x="0" y="85">${txt}</text></g>`;
}

// ---------------------------------------------------------------------------
// Zeichnen (liefert SVG-Text)
// o: { modus, sel, selC, wz (Weichenzustand je Adresse, logisch 1/0), offen }
// Weichenzustand: logisch 1 = "gerade" laut Zentrale. Teil.v = 1 -> Anschluss vertauscht.
// ---------------------------------------------------------------------------
function weichePhysGerade(t, wz) {
  const log = t.a != null ? wz[String(t.a)] : undefined;
  if (log === undefined) return true;                 // unbekannt: gerade annehmen
  return t.v ? log === 0 : log === 1;
}

function svgInhalt(plan, o) {
  const teile = plan.teile;
  let gleise = '';
  let hits = '';
  let labels = '';
  for (const t of teile) {
    const g = lokalGeo(t.t, t.s);
    const tf = `translate(${r2(t.x)} ${r2(t.y)}) rotate(${r2(t.r)})`;
    const gerade = g.weiche ? weichePhysGerade(t, o.wz || {}) : true;
    const aktiv = g.weiche ? (gerade ? 0 : 1) : -1;

    gleise += `<g transform="${tf}">`;
    g.wege.forEach((d, w) => {
      const dim = aktiv >= 0 && w !== aktiv ? ' opacity=".55"' : '';
      gleise += `<g${dim}><path class="tie" d="${d}"/><path class="rail" d="${d}"/><path class="bett" d="${d}"/></g>`;
    });
    if (aktiv >= 0) gleise += `<path class="gruen" d="${g.wege[aktiv]}"/>`;
    if (o.modus === 'bearbeiten' && o.sel === t.i) {
      g.wege.forEach((d) => (gleise += `<path class="selekt" d="${d}"/>`));
    }
    gleise += '</g>';

    hits += `<g data-id="${t.i}" transform="${tf}">`;
    g.wege.forEach((d) => (hits += `<path class="hit" d="${d}"/>`));
    hits += '</g>';

    if (g.weiche) {
      const lp = weltPunkt(t, g.conns[1].x * 0.5, -t.s * 150);
      const txt = t.a != null ? `W${t.a}` : 'W?';
      labels += `<text class="lbl" x="${r2(lp.x)}" y="${r2(lp.y)}">${txt}</text>`;
    }
  }

  let signale = '';
  let sigHits = '';
  for (const sg of plan.signale || []) {
    signale += signalSvg(sg, o.wz, o.modus === 'bearbeiten' && o.sel === sg.i);
    sigHits += `<g data-id="${sg.i}" transform="translate(${r2(sg.x)} ${r2(sg.y)})"><circle class="hitf" cx="0" cy="-125" r="185"/></g>`;
  }

  let conns = '';
  if (o.modus === 'bearbeiten') {
    for (const c of o.offen || []) {
      const istSel = o.selC && o.selC.pid === c.pid && o.selC.k === c.k;
      conns += `<circle class="conn${istSel ? ' csel' : ''}" data-c="${c.pid}:${c.k}" cx="${r2(c.x)}" cy="${r2(c.y)}" r="${istSel ? 55 : 38}"/>`;
    }
  }
  return gleise + signale + labels + hits + sigHits + conns;
}

// Markiert das Ziel des nächsten Weichen-/Signalschritts der Automatik
function autoMarke(plan, s) {
  if (!s) return '';
  let out = '';
  for (const t of plan.teile) {
    const g = lokalGeo(t.t, t.s);
    if (!g.weiche || t.a !== s.a) continue;
    const gerade = weichePhysGerade(t, { [String(s.a)]: s.v ? 1 : 0 });
    out += `<g class="automarke" transform="translate(${r2(t.x)} ${r2(t.y)}) rotate(${r2(t.r)})"><path d="${g.wege[gerade ? 0 : 1]}"/></g>`;
    const m = weltPunkt(t, g.conns[1].x * 0.5, 0);
    out += `<circle class="automarke" cx="${r2(m.x)}" cy="${r2(m.y)}" r="220"/>`;
  }
  for (const q of plan.signale || []) {
    if (q.a === s.a || q.a2 === s.a) out += `<circle class="automarke" cx="${r2(q.x)}" cy="${r2(q.y - 125)}" r="210"/>`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Karte
// ---------------------------------------------------------------------------
const GP_STIL = `
  :host { display: block; }
  .ver { font-size: .7em; color: var(--secondary-text-color); text-align: right; margin-top: 4px; }
  ha-card { padding: 10px; }
  .leiste { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
  .leiste.scroll { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; }
  button, select, input {
    font: inherit; padding: 9px 11px; border-radius: 9px; box-sizing: border-box;
    border: 1px solid var(--divider-color, #888);
    background: var(--secondary-background-color, #eee); color: var(--primary-text-color, #000);
  }
  button { cursor: pointer; white-space: nowrap; }
  button:disabled { opacity: .4; cursor: default; }
  button.an { background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff); border-color: transparent; }
  button.rot { background: var(--error-color, #db4437); color: #fff; border-color: transparent; }
  input[type=number] { width: 80px; }
  button.pal.aktiv { background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff); border-color: transparent; }
  .gruppe { color: var(--secondary-text-color); font-size: .8em; margin: 0 2px 0 8px; }
  .info { font-size: .9em; color: var(--secondary-text-color); min-height: 1.3em; margin: 2px 0 6px; }
  .offline { display: none; margin-bottom: 8px; padding: 8px 12px; border-radius: 8px; background: var(--warning-color, #ffa600); color: #000; font-size: .9em; }
  svg { width: 100%; height: 62vh; min-height: 320px; display: block; touch-action: none; user-select: none;
        background: var(--primary-background-color, #fafafa); border-radius: 10px; border: 1px solid var(--divider-color, #888); }
  .buehne { display: flex; flex-wrap: wrap; gap: 8px; align-items: stretch; }
  .buehne svg { flex: 1 1 320px; width: auto; min-width: 0; }
  #spalte { flex: 0 0 210px; max-height: 62vh; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
  @media (max-width: 600px) { #spalte { flex: 1 1 100%; max-height: 30vh; } }
  #eintraege, #neuForm { display: flex; flex-direction: column; gap: 4px; }
  #neuForm input, #neuForm select { width: 100%; }
  [hidden] { display: none !important; }
  #kacheln { flex: 0 0 200px; max-height: 62vh; overflow-y: auto; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; align-content: start; }
  #kacheln .gruppe { grid-column: 1 / -1; margin: 2px 0 0; }
  #kacheln button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 64px; padding: 6px 4px; white-space: normal; font-size: .85em; }
  .bild { width: 100% !important; height: 26px !important; min-height: 0 !important; flex: none !important; background: none !important; border: 0 !important; }
  .bild path { fill: none; stroke: currentColor; stroke-width: 5; vector-effect: non-scaling-stroke; }
  @media (max-width: 600px) { #kacheln { flex: 1 1 100%; max-height: 34vh; grid-template-columns: repeat(3, 1fr); } }
  .richtung { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
  .chips span { padding: 2px 10px; border-radius: 20px; background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff); font-size: .85em; }
  .auto { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; padding: 8px 10px; border-radius: 10px; border: 2px solid #fb8c00; }
  .auto > div { flex: 1 1 200px; }
  .auto small { display: block; opacity: .8; }
  .automarke path, circle.automarke { fill: none; stroke: #fb8c00; pointer-events: none; animation: blink 1.2s ease-in-out infinite; }
  .automarke path { stroke-width: 34; stroke-dasharray: 70 50; }
  circle.automarke { stroke-width: 24; }
  @keyframes blink { 50% { opacity: .2; } }
  @media (prefers-reduced-motion: reduce) { .automarke path, circle.automarke { animation: none; } }
  .eintrag { display: flex; gap: 4px; }
  .eintrag button { padding: 6px 8px; }
  .eintrag .wahlKnopf { flex: 1; min-width: 0; text-align: left; white-space: normal; }
  .eintrag small { display: block; opacity: .65; }
  .tie { stroke: #7b5e4a; stroke-width: 80; fill: none; }
  .rail { stroke: #b8b8b8; stroke-width: 52; fill: none; }
  .bett { stroke: #7b5e4a; stroke-width: 38; fill: none; }
  .gruen { stroke: #43a047; stroke-width: 16; fill: none; stroke-linecap: round; }
  .selekt { stroke: var(--primary-color, #03a9f4); stroke-width: 130; fill: none; opacity: .35; }
  .hit { stroke: transparent; stroke-width: 150; fill: none; pointer-events: stroke; cursor: pointer; }
  .conn { fill: #ffb300; stroke: #fff; stroke-width: 8; cursor: pointer; }
  .csel { fill: var(--primary-color, #03a9f4); }
  .hitf { fill: transparent; pointer-events: all; cursor: pointer; }
  .selkreis { fill: var(--primary-color, #03a9f4); opacity: .25; }
  .lbl2 { font-size: 90px; font-weight: 700; fill: var(--primary-text-color, #000); text-anchor: middle; dominant-baseline: middle; pointer-events: none; }
  .lbl { font-size: 120px; font-weight: 700; fill: var(--primary-text-color, #000); text-anchor: middle; dominant-baseline: middle; pointer-events: none; }
`;

class DccGleisplanKarte extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._plan = { teile: [], signale: [], next: 1 };
    this._platz = null;
    this._verschiebe = null;
    this._gespeichert = new Set();
    this._modus = 'bearbeiten';
    this._seite = 1;
    this._ak = 0;
    this._sel = null;
    this._selC = null;
    this._undo = [];
    this._dirty = false;
    this._built = false;
    this._wz = {};
    this._wzKey = '';
    this._geladenKey = null;
    this._online = true;
    this._vb = { x: -1500, y: -1000, w: 3000, h: 2000 };
    this._verb = null;
    this._ptr = new Map();
    this._pm = (ev) => this._zeigerBewegt(ev);
    this._pu = (ev) => this._zeigerLos(ev);
  }

  setConfig(config) {
    this._cfg = Object.assign({ basis: 'dcc', status_entity: 'sensor.dcc_zentrale_status' }, config || {});
    if (!this._built) this._baue();
  }

  getCardSize() { return 9; }
  getGridOptions() { return { columns: 12, rows: 'auto' }; }
  static getStubConfig() { return {}; }

  set hass(h) {
    this._hass = h;
    if (this._built) this._aktualisiere();
  }

  // ---------------------------------------------------------------- Aufbau
  _baue() {
    const gruppen = ['Gerade', 'Bogen', 'Weiche'];
    let palette = '';
    for (const g of gruppen) {
      palette += `<b class="gruppe">${g}</b>`;
      for (const d of KATALOG.filter((x) => x.gruppe === g)) {
        palette += `<button class="pal" data-k="${d.k}">${teilBild(d.k)}<span>${d.name}</span></button>`;
      }
    }
    palette += '<b class="gruppe">Frei</b><button id="flex"><span>Flexgleis</span></button><button id="freiG"><span>Gerade frei</span></button>';
    palette += '<label class="gruppe">Länge <input id="freiL" type="number" min="30" max="3000" value="450" inputmode="numeric"> mm</label>';
    palette += '<b class="gruppe">Signal</b>';
    for (const [k, d] of Object.entries(SIGNALE)) palette += `<button class="pal" data-sk="${k}">${d.name}</button>`;
    this.shadowRoot.innerHTML = `
      <style>${GP_STIL}</style>
      <ha-card>
        <div id="offline" class="offline">Zentrale offline – Weichen lassen sich nicht schalten. Den Plan kannst du trotzdem bearbeiten.</div>
        <div id="auto" class="auto" hidden><div><b id="autoJetzt"></b><small id="autoDanach"></small><div id="autoLoks" class="chips"></div></div><button id="autoPause">Pause</button><button id="autoStop" class="rot">Stop</button></div>
        <div class="leiste">
          <button id="mBearb" class="an">Bearbeiten</button>
          <button id="mBetrieb">Betrieb</button>
          <button id="undo">↶ Rückgängig</button>
          <button id="fit">Ansicht anpassen</button>
          <button id="zin">＋</button>
          <button id="zout">－</button>
          <button id="save">Speichern</button>
          <span id="richtung" class="richtung">
            <select id="seite"><option value="1">rechts</option><option value="-1">links</option></select>
            <select id="ende">
              <option value="0">am neuen Teil: Anfang / Fuß</option>
              <option value="1">am neuen Teil: Ende / Gerade</option>
              <option value="2">am neuen Teil: Abzweig</option>
            </select>
          </span>
        </div>
        <div id="editLeiste">
          <div class="leiste" id="auswahl" style="display:none">
            <span id="auswahlText"></span>
            <span id="adrFeld">
              Adresse <select id="wahl"></select> <input id="adr" type="number" min="1" max="2044" inputmode="numeric" placeholder="1-2044">
              <span id="adr2Feld">2. Flügel <select id="wahl2"></select> <input id="adr2" type="number" min="1" max="2044" inputmode="numeric"></span>
              <label><input id="inv" type="checkbox"> vertauscht</label>
              <label id="spiegelFeld"><input id="spiegel" type="checkbox"> gespiegelt</label>
            </span>
            <button id="verschieben" class="klein">Neu setzen</button>
            <button id="loeschen" class="rot">Löschen</button>
          </div>
        </div>
        <div id="info" class="info"></div>
        <div class="buehne">
          <div id="spalte">
            <b>Weichen &amp; Signale</b>
            <div id="eintraege"></div>
            <button id="neu">＋ Neu</button>
            <div id="neuForm" hidden>
              <input id="nName" maxlength="24" placeholder="Name">
              <select id="nTyp"></select>
              <input id="nAdr" type="number" min="1" max="2044" inputmode="numeric" placeholder="Adresse">
              <input id="nAdr2" type="number" min="1" max="2044" inputmode="numeric" placeholder="Adresse 2. Flügel" hidden>
              <button id="nOk" class="an">Anlegen</button>
              <button id="nAb">Abbrechen</button>
            </div>
          </div>
          <svg id="svg" xmlns="http://www.w3.org/2000/svg" viewBox="-1500 -1000 3000 2000"><g id="inhalt"></g></svg>
          <div id="kacheln">${palette}</div>
        </div>
        <div class="ver">Gleisplan-Karte ${KARTEN_VERSION}</div>
      </ha-card>`;

    const q = (id) => this.shadowRoot.getElementById(id);
    this._e = {};
    ['offline', 'mBearb', 'mBetrieb', 'undo', 'fit', 'zin', 'zout', 'save', 'editLeiste', 'seite', 'ende', 'auswahl',
     'auswahlText', 'adrFeld', 'wahl', 'wahl2', 'adr', 'spalte', 'eintraege', 'neu', 'neuForm', 'nName', 'nTyp', 'nAdr', 'nAdr2', 'nOk', 'nAb', 'richtung', 'kacheln', 'flex', 'freiG', 'freiL', 'autoLoks', 'adr2Feld', 'adr2', 'inv', 'spiegelFeld', 'spiegel', 'verschieben', 'loeschen',
     'info', 'svg', 'inhalt', 'auto', 'autoJetzt', 'autoDanach', 'autoPause', 'autoStop']
      .forEach((id) => (this._e[id] = q(id)));
    const e = this._e;

    e.autoPause.addEventListener('click', () => this._autoBefehl(this._autoSt.zustand === 'pause' ? 'weiter' : 'pause'));
    e.autoStop.addEventListener('click', () => this._autoBefehl('stop'));
    e.mBearb.addEventListener('click', () => this._setzeModus('bearbeiten'));
    e.mBetrieb.addEventListener('click', () => this._setzeModus('betrieb'));
    e.undo.addEventListener('click', () => this._rueckgaengig());
    e.fit.addEventListener('click', () => this._anpassen());
    e.zin.addEventListener('click', () => this._zoom(0.8));
    e.zout.addEventListener('click', () => this._zoom(1.25));
    e.save.addEventListener('click', () => this._speichern());
    e.seite.addEventListener('change', () => (this._seite = Number(e.seite.value)));
    e.ende.addEventListener('change', () => (this._ak = Number(e.ende.value)));
    e.loeschen.addEventListener('click', () => this._loescheAuswahl());
    e.adr.addEventListener('change', () => this._setzeAdresse());
    // Auswahl aus der Weichenliste (dieselbe wie Handyseite und Weichen-Karte)
    e.wahl.addEventListener('change', () => {
      if (!e.wahl.value) return;
      const x = (this._liste || []).find((q) => q.a === Number(e.wahl.value));
      e.adr.value = e.wahl.value;
      this._setzeAdresse();
      if (x && x.a2) { e.adr2.value = x.a2; this._setzeAdresse2(); }
    });
    for (const [k, t] of [['W', 'Weiche'], ...Object.entries(SIGNALE).map(([k, d]) => [k, d.name])]) {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = t;
      e.nTyp.appendChild(o);
    }
    e.nTyp.addEventListener('change', () => { e.nAdr2.hidden = e.nTyp.value !== 'HP2'; });
    e.neu.addEventListener('click', () => this._formular(null));
    e.nAb.addEventListener('click', () => { e.neuForm.hidden = true; e.neu.hidden = false; });
    e.nOk.addEventListener('click', () => this._listeSpeichern());
    e.wahl2.addEventListener('change', () => { if (e.wahl2.value) { e.adr2.value = e.wahl2.value; this._setzeAdresse2(); } });
    e.inv.addEventListener('change', () => this._setzeInvers());
    e.adr2.addEventListener('change', () => this._setzeAdresse2());
    e.spiegel.addEventListener('change', () => this._setzeSpiegel());
    e.verschieben.addEventListener('click', () => this._verschiebeStart());
    e.freiG.addEventListener('click', () => {
      const l = Math.round(Number(e.freiL.value));
      if (l >= 30 && l <= 3000) this._setze(`G:${l}`); else this._hinweis('Länge von 30 bis 3000 mm eingeben.');
    });
    e.flex.addEventListener('click', () => {
      if (this._flexAn) { this._flexModus(false); this._hinweis(''); return; }
      this._flexVon = this._selC;
      this._flexModus(true);
      this._hinweis(this._flexVon ? 'Flexgleis: jetzt das zweite freie Ende antippen.' : 'Flexgleis: erstes freies Ende antippen.');
    });
    for (const b of this.shadowRoot.querySelectorAll('.pal')) {
      b.addEventListener('click', () => (b.dataset.sk ? this._waehleSignal(b.dataset.sk) : this._setze(b.dataset.k)));
    }

    e.svg.addEventListener('pointerdown', (ev) => this._zeigerHin(ev));
    // Rechtsklick löscht. Nur mit der Maus: langes Drücken am Handy soll nichts löschen
    e.svg.addEventListener('pointerdown', (ev) => (this._zeigerArt = ev.pointerType));
    e.svg.addEventListener('contextmenu', (ev) => {
      if (this._modus !== 'bearbeiten') return;
      ev.preventDefault();
      const g = ev.target.closest('[data-id]');
      if (this._zeigerArt !== 'mouse' || !g) return;
      this._sel = Number(g.dataset.id);
      this._loescheAuswahl();
    });
    e.svg.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      this._zoom(ev.deltaY < 0 ? 0.87 : 1.15, ev.clientX, ev.clientY);
    }, { passive: false });

    this._built = true;
    this._hinweis('Freies Ende (gelber Kreis) antippen, dann ein Gleisteil wählen. Das erste Teil setzt du ohne Auswahl.');
    this._zeichne();
  }

  // ---------------------------------------------------------------- Daten aus Home Assistant
  _aktualisiere() {
    const st = this._hass.states;
    let planEnt = null;
    let wzEnt = null;
    for (const s of Object.values(st)) {
      const a = s.attributes;
      if (!a) continue;
      if (a.dcc_gleisplan === true) planEnt = s;
      else if (a.dcc_weichen === true) wzEnt = s;
      else if (a.dcc_weichenliste === true) this._uebernehmeListe(a.liste || []);
    }

    if (planEnt && !this._dirty) {                     // eigene, noch nicht gespeicherte Änderungen nicht überschreiben
      const key = JSON.stringify([planEnt.attributes.teile || [], planEnt.attributes.signale || []]);
      if (key !== this._geladenKey) {
        const erster = this._geladenKey === null;
        this._geladenKey = key;
        this._plan = {
          teile: planEnt.attributes.teile || [],
          signale: planEnt.attributes.signale || [],
          next: Number(planEnt.attributes.next) || 1,
        };
        this._plan.next = Math.max(this._plan.next, ...this._plan.teile.map((t) => t.i + 1), ...this._plan.signale.map((x) => x.i + 1), 1);
        this._gespeichert = this._zubehoerTopics(this._plan);
        this._verb = null;
        this._sel = null;
        this._selC = null;
        if (erster) this._anpassen(false);
        this._zeichne();
      }
    }

    if (wzEnt) {
      const w = wzEnt.attributes.w || {};
      const key = JSON.stringify(w);
      if (key !== this._wzKey) { this._wzKey = key; this._wz = Object.assign({}, w); this._zeichne(); }
    }

    const se = this._hass.states[this._cfg.status_entity];
    const online = !se || se.state === 'online';
    if (online !== this._online) { this._online = online; this._e.offline.style.display = online ? 'none' : 'block'; }
    this._autoLesen();
  }

  // ---------------------------------------------------------------- Automatik
  connectedCallback() {
    this._takt = setInterval(() => this._autoText(), 1000);
    this._tasteFn = this._tasteFn || ((ev) => this._taste(ev));
    window.addEventListener('keydown', this._tasteFn);
  }
  disconnectedCallback() {
    clearInterval(this._takt);
    window.removeEventListener('keydown', this._tasteFn);
  }

  _autoBefehl(cmd) {
    this._hass.callService('mqtt', 'publish', { topic: `${this._cfg.basis}/auto/cmd`, payload: JSON.stringify({ cmd }) });
  }

  _autoLesen() {
    let liste = [], st = null, zeit = 0;
    const loks = {};
    for (const s of Object.values(this._hass.states)) {
      const a = s.attributes || {};
      if (a.dcc_auto_liste) liste = a.liste || [];
      else if (a.dcc_auto_status) { st = a; zeit = Date.parse(s.last_updated); }
      else if (a.dcc_info) loks[Number(a.adr)] = a.name;
    }
    const ablauf = st && st.zustand !== 'aus' ? liste.find((x) => x.id === st.id) : null;
    const key = JSON.stringify([ablauf, st && [st.zustand, st.schritt, st.rest, st.z]]);
    this._autoLoks = loks;
    if (key === this._autoKey) return;
    this._autoKey = key;
    Object.assign(this, { _ablauf: ablauf, _autoSt: st, _autoZeit: zeit, _autoWeiche: null });
    if (ablauf) {
      const n = ablauf.schritte.length;
      for (let k = 1; k <= n; k++) {
        const i = st.schritt + k;
        if (i >= n && !ablauf.endlos) break;
        if (ablauf.schritte[i % n].t === 'w') { this._autoWeiche = ablauf.schritte[i % n]; break; }
      }
    }
    this._autoText();
    this._zeichne();
  }

  _schrittText(s) {
    const lok = this._autoLoks[s.a] || `Lok ${s.a}`;
    const w = (this._liste || []).find((x) => Number(x.a) === s.a);
    const name = (w && w.n) || `Weiche ${s.a}`;
    if (s.t === 'w') return `${name} → ${s.v ? 'gerade / Fahrt' : 'Abzweig / Halt'}`;
    if (s.t === 'fahr') return `${lok} fährt ${s.r === 0 ? 'rückwärts' : 'vorwärts'}`;
    if (s.t === 'von' || s.t === 'bis') return 'Wiederholung';
    if (s.t === 'halt') return `${lok} hält an`;
    if (s.t === 'rampe') return `${lok} ${s.v ? `geht auf ${s.v} %` : 'bremst bis zum Halt'}`;
    if (s.t === 'f') return `${lok}: F${s.n} ${['aus', 'ein', 'kurz'][s.v]}`;
    if (s.t === 'sensor') {
      const q = this._hass.states[s.e];
      return `Warten auf ${s.name || (q && q.attributes.friendly_name) || s.e}`;
    }
    return `${s.v} s warten`;
  }

  _autoText() {
    if (!this._built) return;
    const a = this._ablauf, st = this._autoSt, e = this._e;
    e.auto.hidden = !a;
    if (!a) return;
    const s = a.schritte[st.schritt];
    if (!s) return;
    const pause = st.zustand === 'pause';
    const rest = pause ? st.rest : Math.max(0, Math.round(st.rest - (Date.now() - this._autoZeit) / 1000));
    const zeit = s.t === 'warte' || s.d ? ` · noch ${rest} s` : s.t === 'sensor' ? ` · max. ${rest} s` : '';
    const n = a.schritte[st.danach];
    e.autoJetzt.textContent = `${pause ? 'Pause' : 'Jetzt'}: ${this._schrittText(s)}${zeit}`;
    e.autoDanach.textContent = `Danach: ${n ? this._schrittText(n) : 'Ende'}`;
    // Welche Loks fahren gerade? Aus den bisherigen Schritten abgeleitet
    const faehrt = new Map();
    a.schritte.slice(0, st.schritt + 1).forEach((x, i) => {
      if (x.t === 'halt' || (x.t === 'rampe' && !x.v) || (x.t === 'fahr' && x.d && i < st.schritt)) faehrt.delete(x.a);
      else if (x.t === 'fahr' || x.t === 'rampe') faehrt.set(x.a, x);
    });
    e.autoLoks.replaceChildren(...(pause ? [] : [...faehrt.values()]).map((x) => {
      const c = document.createElement('span');
      c.textContent = `${this._autoLoks[x.a] || `Lok ${x.a}`} ${x.r === 0 ? '←' : '→'} ${x.v} %`;
      return c;
    }));
    e.autoPause.textContent = pause ? 'Weiter' : 'Pause';
    e.autoPause.disabled = e.autoStop.disabled = this._online === false;
  }

  // ---------------------------------------------------------------- Zeichnen
  _verbindungen() {
    if (!this._verb) this._verb = verbindungen(this._plan.teile);
    return this._verb;
  }

  _zeichne() {
    if (!this._built) return;
    const v = this._verbindungen();
    this._e.inhalt.innerHTML = svgInhalt(this._plan, {
      modus: this._modus, sel: this._sel, selC: this._selC, wz: this._wz, offen: v.offen,
    }) + autoMarke(this._plan, this._autoWeiche);
    this._e.save.classList.toggle('an', this._dirty);
    this._e.save.textContent = this._dirty ? 'Speichern ●' : 'Speichern';
    this._e.undo.disabled = this._undo.length === 0;
    this._zeigeAuswahl();
    this._setzeViewBox();
  }

  _hinweis(t) { this._e.info.textContent = t; }

  _setzeModus(m) {
    this._modus = m;
    this._sel = null;
    this._selC = null;
    this._platz = null;
    this._verschiebe = null;
    this._e.mBearb.classList.toggle('an', m === 'bearbeiten');
    this._e.mBetrieb.classList.toggle('an', m === 'betrieb');
    this._e.editLeiste.style.display = m === 'bearbeiten' ? 'block' : 'none';
    this._e.kacheln.style.display = m === 'bearbeiten' ? '' : 'none';
    this._e.richtung.style.display = m === 'bearbeiten' ? '' : 'none';
    this._flexModus(false);
    this._hinweis(m === 'betrieb' ? 'Weiche antippen, um sie zu schalten.' : 'Freies Ende (gelber Kreis) antippen, dann ein Gleisteil wählen.');
    this._zeichne();
  }

  _objekt(id) {
    if (id == null) return null;
    const t = this._plan.teile.find((x) => x.i === id);
    if (t) return { art: 'teil', o: t };
    const g = (this._plan.signale || []).find((x) => x.i === id);
    return g ? { art: 'signal', o: g } : null;
  }

  _uebernehmeListe(liste) {
    const key = JSON.stringify(liste);
    if (key === this._listeKey) return;               // Auswahlfelder nur bei Änderungen neu füllen
    this._listeKey = key;
    this._liste = liste.map((x) => ({ a: Number(x.a), n: String(x.n || `Weiche ${x.a}`), t: SIGNALE[x.t] ? x.t : 'W', a2: Number(x.a2) || 0 })).sort((x, y) => x.a - y.a);
    for (const feld of [this._e.wahl, this._e.wahl2]) {
      feld.innerHTML = '';
      for (const x of [{ a: '', n: 'aus Liste …' }, ...this._liste]) {
        const o = document.createElement('option');
        o.value = String(x.a);
        o.textContent = x.a === '' ? x.n : `${x.n} (${x.a})`;
        feld.appendChild(o);
      }
    }
    this._zeigeAuswahl();
  }

  // ---------------------------------------------------------------- Spalte links: Liste der Zentrale
  _passt(ob, x) {
    if (!ob) return false;
    if (ob.art === 'signal') return ob.o.t === x.t;
    return x.t === 'W' && !!KAT[ob.o.t] && KAT[ob.o.t].typ === 'w';
  }

  _symbol(x) {
    return this._plan.signale.find((q) => q.a === x.a) || this._plan.teile.find((q) => q.a === x.a);
  }

  _zeigeSpalte() {
    const e = this._e;
    e.spalte.style.display = this._modus === 'bearbeiten' ? 'flex' : 'none';
    const liste = this._liste || [];
    const key = JSON.stringify([liste, liste.map((x) => !!this._symbol(x))]);
    if (key === this._spalteKey) return;
    this._spalteKey = key;
    e.eintraege.innerHTML = '';
    for (const x of liste) {
      const zeile = document.createElement('div');
      zeile.className = 'eintrag';
      const wahl = document.createElement('button');
      wahl.className = 'wahlKnopf';
      wahl.textContent = `${this._symbol(x) ? '✓ ' : ''}${x.n}`;
      const klein = document.createElement('small');
      klein.textContent = `${x.t === 'W' ? 'Weiche' : SIGNALE[x.t].name} · ${x.a}${x.a2 ? ` + ${x.a2}` : ''}`;
      wahl.appendChild(klein);
      wahl.addEventListener('click', () => this._eintragGewaehlt(x));
      zeile.appendChild(wahl);
      for (const [text, fn] of [['✎', () => this._formular(x)], ['🗑', () => this._eintragLoeschen(x)]]) {
        const b = document.createElement('button');
        b.textContent = text;
        b.addEventListener('click', fn);
        zeile.appendChild(b);
      }
      e.eintraege.appendChild(zeile);
    }
  }

  _weiseZu(ob, x) {
    this._pushUndo();
    ob.o.a = x.a;
    if (x.a2) ob.o.a2 = x.a2;
    this._offen = null;
    this._dirty = true;
    this._hinweis(`"${x.n}" zugeordnet. Plan speichern nicht vergessen.`);
  }

  _eintragGewaehlt(x) {
    const da = this._symbol(x);
    const ob = this._objekt(this._sel);
    this._platz = null;
    this._verschiebe = null;
    this._offen = null;
    this._neueAdr = null;
    if (da) {                                        // schon im Plan: markieren
      this._sel = da.i;
      this._selC = null;
      this._hinweis(`"${x.n}" ist im Plan markiert.`);
    } else if (this._passt(ob, x) && ob.o.a == null) {
      this._weiseZu(ob, x);
    } else if (x.t === 'W') {
      this._offen = x;
      this._hinweis(`"${x.n}": jetzt die Weiche im Plan antippen (oder erst eine neue Weiche anbauen).`);
    } else {
      this._platz = x.t;
      this._neueAdr = x;
      this._selC = null;
      this._hinweis(`"${x.n}": auf den Plan tippen, wo das Signal stehen soll.`);
    }
    this._zeichne();
  }

  _formular(x) {
    const e = this._e;
    this._altAdr = x ? x.a : 0;
    e.nName.value = x ? x.n : '';
    e.nTyp.value = x ? x.t : 'W';
    e.nAdr.value = x ? x.a : '';
    e.nAdr2.value = x && x.a2 ? x.a2 : '';
    e.nAdr2.hidden = e.nTyp.value !== 'HP2';
    e.nOk.textContent = x ? 'Speichern' : 'Anlegen';
    e.neuForm.hidden = false;
    e.neu.hidden = true;
  }

  _listeSpeichern() {
    const e = this._e;
    const n = e.nName.value.trim(), t = e.nTyp.value;
    const a = Number(e.nAdr.value), a2 = t === 'HP2' ? Number(e.nAdr2.value) : 0;
    const liste = this._liste || [];
    const ok = (z) => Number.isInteger(z) && z >= 1 && z <= ADR_MAX;
    if (!this._online) return this._hinweis('Zentrale offline: Die Liste kann gerade nicht geändert werden.');
    if (!n) return this._hinweis('Bitte einen Namen eingeben.');
    if (!ok(a) || (t === 'HP2' && (!ok(a2) || a2 === a))) return this._hinweis(`Bitte gültige Adressen eingeben (1-${ADR_MAX}).`);
    const belegt = liste.filter((x) => x.a !== this._altAdr).flatMap((x) => [x.a, x.a2]);
    if (belegt.includes(a) || (a2 && belegt.includes(a2))) return this._hinweis('Diese Adresse ist schon vergeben.');
    if (!this._altAdr && liste.length >= 40) return this._hinweis('Mehr als 40 Einträge gehen nicht.');
    const alt = liste.find((x) => x.a === this._altAdr);
    if (alt) {                                       // Symbole im Plan auf die neuen Adressen mitziehen
      this._pushUndo();
      for (const o of [...this._plan.teile, ...this._plan.signale]) {
        if (o.a !== alt.a) continue;
        o.a = a;
        if (a2) o.a2 = a2;
        this._dirty = true;
      }
    }
    this._hass.callService('mqtt', 'publish', {
      topic: `${this._cfg.basis}/weichenliste/set`, payload: JSON.stringify({ alt: this._altAdr, a, n, t, a2 }),
    });
    e.neuForm.hidden = true;
    e.neu.hidden = false;
    this._hinweis(`"${n}" an die Zentrale gesendet.${this._dirty ? ' Plan speichern nicht vergessen.' : ''}`);
    this._zeichne();
  }

  _eintragLoeschen(x) {
    if (!this._online) return this._hinweis('Zentrale offline: Die Liste kann gerade nicht geändert werden.');
    if (!confirm(`"${x.n}" aus der Liste löschen? Ein Symbol im Plan bleibt stehen.`)) return;
    this._hass.callService('mqtt', 'publish', {
      topic: `${this._cfg.basis}/weichenliste/set`, payload: JSON.stringify({ alt: x.a, a: 0 }),
    });
  }

  _zeigeAuswahl() {
    const e = this._e;
    this._zeigeSpalte();
    for (const b of this.shadowRoot.querySelectorAll('.pal[data-sk]')) b.classList.toggle('aktiv', b.dataset.sk === this._platz);
    const ob = this._objekt(this._sel);
    e.auswahl.style.display = ob ? 'flex' : 'none';
    if (!ob) return;
    if (ob.art === 'teil') {
      const d = teilDef(ob.o.t);
      e.auswahlText.textContent = `${d ? d.gruppe : 'Teil'} ${d ? d.name : ''}`;
      const weiche = d && d.typ === 'w';
      e.adrFeld.style.display = weiche ? 'inline' : 'none';
      e.adr2Feld.style.display = 'none';
      e.spiegelFeld.style.display = 'none';
      e.verschieben.style.display = 'none';
      if (weiche) { e.adr.value = ob.o.a != null ? ob.o.a : ''; e.inv.checked = !!ob.o.v; }
    } else {
      const d = SIGNALE[ob.o.t];
      e.auswahlText.textContent = d ? d.name : 'Signal';
      e.adrFeld.style.display = 'inline';
      e.adr2Feld.style.display = ob.o.t === 'HP2' ? 'inline' : 'none';
      e.spiegelFeld.style.display = 'inline';
      e.verschieben.style.display = 'inline-block';
      e.adr.value = ob.o.a != null ? ob.o.a : '';
      e.adr2.value = ob.o.a2 != null ? ob.o.a2 : '';
      e.inv.checked = !!ob.o.v;
      e.spiegel.checked = !!ob.o.m;
    }
    // passenden Listeneintrag anzeigen, ohne Liste bleiben die Auswahlfelder verborgen
    for (const [feld, adr] of [[e.wahl, ob.o.a], [e.wahl2, ob.o.a2]]) {
      const liste = this._liste || [];
      feld.style.display = liste.length ? 'inline-block' : 'none';
      feld.value = liste.some((x) => x.a === adr) ? String(adr) : '';
    }
  }

  // ---------------------------------------------------------------- Bearbeiten
  _pushUndo() {
    this._undo.push(JSON.stringify(this._plan));
    if (this._undo.length > 40) this._undo.shift();
  }

  _rueckgaengig() {
    if (!this._undo.length) return;
    this._plan = JSON.parse(this._undo.pop());
    this._plan.signale = this._plan.signale || [];
    this._verb = null;
    this._sel = null;
    this._selC = null;
    this._dirty = true;
    this._zeichne();
  }

  _setze(key) {
    if (this._modus !== 'bearbeiten') return;
    const leer = this._plan.teile.length === 0;
    let an = null;
    if (leer) {
      an = { x: 0, y: 0, a: 0 };
    } else if (this._selC) {
      const c = this._verbindungen().offen.find((x) => x.pid === this._selC.pid && x.k === this._selC.k);
      if (c) an = c;
    }
    if (!an) { this._hinweis('Bitte zuerst ein freies Ende (gelber Kreis) antippen.'); return; }

    const geo = lokalGeo(key, this._seite);
    const k = this._ak < geo.conns.length ? this._ak : 0;
    const teil = platziereAn(key, this._seite, an, k);
    teil.i = this._plan.next++;
    this._pushUndo();
    this._plan.teile.push(teil);
    if (this._offen && KAT[teil.t] && KAT[teil.t].typ === 'w') {   // vorgemerkte Weiche aus der Spalte
      teil.a = this._offen.a;
      this._offen = null;
    }
    this._verb = null;
    this._dirty = true;
    this._sel = null;
    // nächstes freies Ende des neuen Teils vorauswählen, damit man schnell weiterbauen kann
    const nextK = geo.conns.length === 2 ? 1 - k : (k === 0 ? 1 : 0);
    this._selC = { pid: teil.i, k: nextK };
    this._hinweis('');
    this._zeichne();
  }

  _flexModus(an) {
    this._flexAn = an;
    if (!an) this._flexVon = null;
    this._e.flex.classList.toggle('an', an);
  }

  // Entf löscht das ausgewählte Teil, außer man tippt gerade in ein Feld
  _taste(ev) {
    if (!['Delete', 'Backspace'].includes(ev.key) || this._modus !== 'bearbeiten' || this._sel == null || !this.getClientRects().length) return;
    const ziel = ev.composedPath()[0];
    if (ziel && /^(INPUT|SELECT|TEXTAREA)$/.test(ziel.tagName)) return;
    ev.preventDefault();
    this._loescheAuswahl();
  }

  _flexBauen(von, nach) {
    const offen = this._verbindungen().offen;
    const finde = (q) => offen.find((x) => x.pid === q.pid && x.k === q.k);
    const a = finde(von), b = finde(nach);
    this._flexModus(false);
    if (!a || !b || a.pid === b.pid && a.k === b.k) return false;
    const f = flexPlanen(a, b);
    if (!f) { this._hinweis('Zwischen diesen Enden passt kein Flexgleis (mindestens 300 mm Radius).'); return true; }
    // _setze hängt ein Teil am gewählten Ende an; Flexgleise immer mit Anschluss 0
    const ak = this._ak;
    this._ak = 0;
    this._selC = von;
    this._setze(f.key);
    this._ak = ak;
    this._selC = null;
    this._hinweis(f.radius > 19000 ? 'Flexgleis gesetzt (gerade).' : `Flexgleis gesetzt, Radius ${Math.round(f.radius)} mm.${f.radius < 600 ? ' Achtung: enger als R1.' : ''}`);
    this._zeichne();
    return true;
  }

  _loescheAuswahl() {
    if (this._sel == null) return;
    this._pushUndo();
    this._plan.teile = this._plan.teile.filter((t) => t.i !== this._sel);
    this._plan.signale = this._plan.signale.filter((x) => x.i !== this._sel);
    this._sel = null;
    this._selC = null;
    this._verb = null;
    this._dirty = true;
    this._zeichne();
  }

  _leseAdresse(feld) {
    const txt = feld.value.trim();
    if (txt === '') return { ok: true, wert: null };
    const n = parseInt(txt, 10);
    if (adrOk(n)) return { ok: true, wert: n };
    this._hinweis(`Adresse ${txt} ist nicht möglich. Erlaubt: 1-${ADR_MAX} (${REL_VON}-${REL_BIS} = direkt an der Zentrale).`);
    return { ok: false };
  }

  _setzeAdresse() {
    const ob = this._objekt(this._sel);
    if (!ob) return;
    const r = this._leseAdresse(this._e.adr);
    if (!r.ok) { this._zeigeAuswahl(); return; }
    this._pushUndo();
    if (r.wert != null) ob.o.a = r.wert; else delete ob.o.a;
    this._dirty = true;
    this._zeichne();
  }

  _setzeAdresse2() {
    const ob = this._objekt(this._sel);
    if (!ob || ob.art !== 'signal') return;
    const r = this._leseAdresse(this._e.adr2);
    if (!r.ok) { this._zeigeAuswahl(); return; }
    this._pushUndo();
    if (r.wert != null) ob.o.a2 = r.wert; else delete ob.o.a2;
    this._dirty = true;
    this._zeichne();
  }

  _setzeInvers() {
    const ob = this._objekt(this._sel);
    if (!ob) return;
    this._pushUndo();
    if (this._e.inv.checked) ob.o.v = 1; else delete ob.o.v;
    this._dirty = true;
    this._zeichne();
  }

  _setzeSpiegel() {
    const ob = this._objekt(this._sel);
    if (!ob || ob.art !== 'signal') return;
    this._pushUndo();
    if (this._e.spiegel.checked) ob.o.m = 1; else delete ob.o.m;
    this._dirty = true;
    this._zeichne();
  }

  _waehleSignal(sk) {
    if (this._modus !== 'bearbeiten') return;
    this._platz = this._platz === sk ? null : sk;
    this._neueAdr = null;
    this._offen = null;
    this._verschiebe = null;
    this._selC = null;
    this._hinweis(this._platz ? `${SIGNALE[sk].name}: auf den Plan tippen, wo es stehen soll.` : '');
    this._zeichne();
  }

  _verschiebeStart() {
    const ob = this._objekt(this._sel);
    if (!ob || ob.art !== 'signal') return;
    this._verschiebe = ob.o.i;
    this._hinweis('Auf den Plan tippen, wohin das Signal soll.');
  }

  // Signal an Weltposition setzen oder verschieben (auf 10 mm gerastert)
  _setzeSignalAn(p) {
    const x = Math.round(p.x / 10) * 10, y = Math.round(p.y / 10) * 10;
    this._pushUndo();
    if (this._verschiebe != null) {
      const sg = this._plan.signale.find((q) => q.i === this._verschiebe);
      if (sg) { sg.x = x; sg.y = y; }
      this._verschiebe = null;
      this._hinweis('');
    } else if (this._platz) {
      const sg = { i: this._plan.next++, t: this._platz, x, y };
      const n = this._neueAdr;
      if (n && n.t === sg.t) { sg.a = n.a; if (n.a2) sg.a2 = n.a2; }
      this._neueAdr = null;
      this._plan.signale.push(sg);
      this._platz = null;
      this._sel = sg.i;
      this._selC = null;
      this._hinweis(sg.a != null ? 'Signal gesetzt. Plan speichern nicht vergessen.' : 'Signal gesetzt. Jetzt die Adresse eintragen.');
    }
    this._dirty = true;
    this._zeichne();
  }

  // ---------------------------------------------------------------- Betrieb: Weiche schalten
  _schalte(t) {
    if (t.a == null) { this._hinweis('Diese Weiche hat noch keine DCC-Adresse (Bearbeiten → Weiche wählen).'); return; }
    if (!this._online) { this._hinweis('Zentrale offline.'); return; }
    const gerade = weichePhysGerade(t, this._wz);
    const neuGerade = !gerade;
    const logisch = t.v ? (neuGerade ? 0 : 1) : (neuGerade ? 1 : 0);
    this._hass.callService('mqtt', 'publish', {
      topic: `${this._cfg.basis}/weiche/${t.a}/set`, payload: logisch ? 'ON' : 'OFF',
    });
    this._wz[String(t.a)] = logisch;                 // sofort anzeigen, die Zentrale bestätigt kurz darauf
    this._wzKey = '';
    this._hinweis(`Weiche ${t.a}: ${neuGerade ? 'gerade' : 'Abzweig'}`);
    this._zeichne();
  }

  _sendeZubehoer(adr, physisch, v) {
    const logisch = v ? 1 - physisch : physisch;
    this._hass.callService('mqtt', 'publish', {
      topic: `${this._cfg.basis}/weiche/${adr}/set`, payload: logisch ? 'ON' : 'OFF',
    });
    this._wz[String(adr)] = logisch;
  }

  _schalteSignal(sg) {
    const fehlt = sg.a == null || (sg.t === 'HP2' && sg.a2 == null);
    if (fehlt) { this._hinweis('Dieses Signal hat noch keine Adresse (Bearbeiten → Signal wählen).'); return; }
    if (!this._online) { this._hinweis('Zentrale offline.'); return; }
    const { z } = sigZustand(sg, this._wz);
    const anzahl = SIGNALE[sg.t].texte.length;
    const nz = (z + 1) % anzahl;                       // Hauptsignal 2 Flügel: Hp0 → Hp1 → Hp2 → Hp0
    if (sg.t === 'HP2') {
      this._sendeZubehoer(sg.a, nz >= 1 ? 1 : 0, sg.v);   // beide Flügel immer senden, damit sie sicher übereinstimmen
      this._sendeZubehoer(sg.a2, nz >= 2 ? 1 : 0, sg.v);
    } else {
      this._sendeZubehoer(sg.a, nz, sg.v);
    }
    this._wzKey = '';
    this._hinweis(`Signal ${sg.a}: ${SIGNALE[sg.t].texte[nz]}`);
    this._zeichne();
  }

  // ---------------------------------------------------------------- Speichern
  _zubehoerTopics(plan) {
    return new Set([...zubehoerListe(plan).values()].map((z) => `homeassistant/switch/${z.uid}/config`));
  }

  async _speichern() {
    const b = this._cfg.basis;
    const pub = (topic, payload) => this._hass.callService('mqtt', 'publish', { topic, payload, retain: true });
    const zentrale = { identifiers: ['dcc_zentrale'], name: 'DCC-Zentrale', manufacturer: 'DCC-Zentrale', model: 'ESP32-S3' };

    const liste = zubehoerListe(this._plan);
    const neu = this._zubehoerTopics(this._plan);

    this._e.save.disabled = true;
    try {
      // Sensor, über den die Karte den Plan wieder einliest (immer verfügbar)
      await pub('homeassistant/sensor/dcc_gleisplan/config', JSON.stringify({
        name: 'Gleisplan', unique_id: 'dcc_gleisplan', has_entity_name: true, device: zentrale,
        state_topic: `${b}/gleisplan`, value_template: '{{ value_json.teile | length }}',
        json_attributes_topic: `${b}/gleisplan`, entity_category: 'diagnostic', icon: 'mdi:map',
      }));
      // je Zubehör-Adresse (Weiche oder Signal) ein Schalter in Home Assistant
      for (const [adr, z] of liste) {
        await pub(`homeassistant/switch/${z.uid}/config`, JSON.stringify({
          name: ((this._liste || []).find((x) => x.a === Number(adr)) || { n: z.name }).n, unique_id: z.uid, has_entity_name: true, device: zentrale,
          availability_topic: `${b}/status`,
          command_topic: `${b}/weiche/${adr}/set`, state_topic: `${b}/weiche/${adr}`, icon: z.icon,
        }));
      }
      for (const t of this._gespeichert) if (!neu.has(t)) await pub(t, '');

      await pub(`${b}/gleisplan`, JSON.stringify({
        dcc_gleisplan: true, v: 2, next: this._plan.next, teile: this._plan.teile, signale: this._plan.signale,
      }));
      this._gespeichert = neu;
      this._geladenKey = JSON.stringify([this._plan.teile, this._plan.signale]);
      this._dirty = false;
      this._hinweis('Plan gespeichert.');
    } catch (err) {
      this._hinweis('Speichern fehlgeschlagen: ' + (err && err.message ? err.message : err));
    } finally {
      this._e.save.disabled = false;
      this._zeichne();
    }
  }

  // ---------------------------------------------------------------- Ansicht: Zoomen und Verschieben
  _flaeche() { return this._e.svg.getBoundingClientRect(); }

  _setzeViewBox() {
    const r = this._flaeche();
    if (r.width > 0 && r.height > 0) this._vb.h = this._vb.w * (r.height / r.width);   // Seitenverhältnis halten
    const v = this._vb;
    this._e.svg.setAttribute('viewBox', `${r2(v.x)} ${r2(v.y)} ${r2(v.w)} ${r2(v.h)}`);
  }

  _anpassen(zeichnen = true) {
    const bb = ausdehnung(this._plan.teile, this._plan.signale);
    const r = this._flaeche();
    const asp = r.width > 0 && r.height > 0 ? r.height / r.width : 0.66;
    let x, y, w, h;
    if (bb) {
      const rand = 300;
      x = bb.minx - rand; y = bb.miny - rand;
      w = bb.maxx - bb.minx + 2 * rand; h = bb.maxy - bb.miny + 2 * rand;
    } else { x = -1500; y = -1000; w = 3000; h = 2000; }
    if (h / w > asp) { const nw = h / asp; x -= (nw - w) / 2; w = nw; } else { const nh = w * asp; y -= (nh - h) / 2; h = nh; }
    this._vb = { x, y, w, h };
    if (zeichnen) this._setzeViewBox();
  }

  _zoom(faktor, cx, cy) {
    const r = this._flaeche();
    if (cx === undefined) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
    const v = this._vb;
    const s = v.w / r.width;
    const px = v.x + (cx - r.left) * s;
    const py = v.y + (cy - r.top) * s;
    const nw = Math.min(40000, Math.max(300, v.w * faktor));
    const ns = nw / r.width;
    this._vb = { x: px - (cx - r.left) * ns, y: py - (cy - r.top) * ns, w: nw, h: nw * (r.height / r.width) };
    this._setzeViewBox();
  }

  _zeigerHin(ev) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    this._ptr.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this._ptr.size === 1) {
      this._tapZiel = ev.target;
      this._bewegt = 0;
      this._start = { x: ev.clientX, y: ev.clientY, vb: Object.assign({}, this._vb) };
    } else if (this._ptr.size === 2) {
      this._tapZiel = null;
      const [a, b] = [...this._ptr.values()];
      this._pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), vb: Object.assign({}, this._vb), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    }
    window.addEventListener('pointermove', this._pm);
    window.addEventListener('pointerup', this._pu);
    window.addEventListener('pointercancel', this._pu);
  }

  _zeigerBewegt(ev) {
    if (!this._ptr.has(ev.pointerId)) return;
    this._ptr.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const r = this._flaeche();
    if (this._ptr.size === 1 && this._start) {
      const dx = ev.clientX - this._start.x;
      const dy = ev.clientY - this._start.y;
      this._bewegt = Math.max(this._bewegt, Math.hypot(dx, dy));
      if (this._bewegt < 6) return;
      const s = this._start.vb.w / r.width;
      this._vb = { x: this._start.vb.x - dx * s, y: this._start.vb.y - dy * s, w: this._start.vb.w, h: this._start.vb.h };
      this._setzeViewBox();
    } else if (this._ptr.size === 2 && this._pinch) {
      const [a, b] = [...this._ptr.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < 1) return;
      const p = this._pinch;
      const nw = Math.min(40000, Math.max(300, p.vb.w * (p.d / d)));
      const s0 = p.vb.w / r.width;
      const px = p.vb.x + (p.mx - r.left) * s0;
      const py = p.vb.y + (p.my - r.top) * s0;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const ns = nw / r.width;
      this._vb = { x: px - (mx - r.left) * ns, y: py - (my - r.top) * ns, w: nw, h: nw * (r.height / r.width) };
      this._setzeViewBox();
    }
  }

  _zeigerLos(ev) {
    this._ptr.delete(ev.pointerId);
    if (this._ptr.size === 0) {
      window.removeEventListener('pointermove', this._pm);
      window.removeEventListener('pointerup', this._pu);
      window.removeEventListener('pointercancel', this._pu);
      if (ev.type === 'pointerup' && this._tapZiel && this._bewegt < 6) this._tippen(this._tapZiel, ev.clientX, ev.clientY);
      this._tapZiel = null;
      this._start = null;
    } else if (this._ptr.size === 1) {
      const [p] = [...this._ptr.values()];
      this._start = { x: p.x, y: p.y, vb: Object.assign({}, this._vb) };
      this._bewegt = 99;                               // nach dem Zoomen kein versehentliches Tippen
    }
  }

  // Tippen auf ein Element
  _weltAus(cx, cy) {
    const r = this._flaeche();
    const v = this._vb;
    const sc = v.w / r.width;
    return { x: v.x + (cx - r.left) * sc, y: v.y + (cy - r.top) * sc };
  }

  _tippen(ziel, cx, cy) {
    const cEl = ziel.closest && ziel.closest('[data-c]');
    const gEl = ziel.closest && ziel.closest('[data-id]');
    if (this._modus === 'bearbeiten') {
      if (this._platz || this._verschiebe != null) {
        this._setzeSignalAn(this._weltAus(cx, cy));
        return;
      }
      if (cEl) {
        const [pid, k] = cEl.dataset.c.split(':').map(Number);
        if (this._flexAn) {
          if (this._flexVon && (this._flexVon.pid !== pid || this._flexVon.k !== k) && this._flexBauen(this._flexVon, { pid, k })) return;
          this._flexVon = this._selC = { pid, k };
          this._sel = null;
          this._hinweis('Flexgleis: jetzt das zweite freie Ende antippen.');
          this._zeichne();
          return;
        }
        this._selC = { pid, k };
        this._sel = null;
        this._hinweis('Jetzt ein Gleisteil wählen.');
      } else if (gEl) {
        this._sel = Number(gEl.dataset.id);
        this._selC = null;
        this._hinweis('');
        const ob = this._objekt(this._sel);
        if (this._offen && this._passt(ob, this._offen)) this._weiseZu(ob, this._offen);
      } else {
        this._sel = null;
        this._selC = null;
      }
      this._zeichne();
    } else if (gEl) {
      const ob = this._objekt(Number(gEl.dataset.id));
      if (ob && ob.art === 'signal') this._schalteSignal(ob.o);
      else if (ob && KAT[ob.o.t] && KAT[ob.o.t].typ === 'w') this._schalte(ob.o);
    }
  }
}

if (typeof customElements !== 'undefined') {
  customElements.define('dcc-gleisplan-karte', DccGleisplanKarte);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'dcc-gleisplan-karte',
    name: 'DCC Gleisplan',
    description: 'Gleisplan mit LGB-Gleisen zeichnen und Weichen schalten',
  });
}
if (typeof module !== 'undefined') {
  module.exports = { flexPlanen, KATALOG, SIGNALE, lokalGeo, weltConns, platziereAn, verbindungen, ausdehnung, svgInhalt, norm, zubehoerListe, sigZustand, adrOk };
}
