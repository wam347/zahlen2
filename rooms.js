// Zahlen-Escape – Räume, Rätsel-Generatoren und Prüfung (nur auf dem Server, Lösungen bleiben hier).
// Jedes Rätsel bekommt je Team eigene Zahlen (Seed aus Team-ID + Rätsel-ID).
'use strict';

// ---------- Zufall ----------
function rng(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rint = (r, a, b) => a + Math.floor(r() * (b - a + 1));
function distinct(r, k, a, b, ok = () => true) { const s = new Set(); let guard = 0; while (s.size < k && guard++ < 5000) { const v = rint(r, a, b); if (ok(v, s)) s.add(v); } return [...s]; }
function shuffle(r, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- Darstellung ----------
const group4 = s => s.replace(/\B(?=(\d{4})+(?!\d))/g, ' ');
const bin = (n, w = 0) => group4(n.toString(2).padStart(w, '0'));
const hex = (n, w = 0) => n.toString(16).toUpperCase().padStart(w, '0');
const fmt = (n, base, w) => base === 2 ? bin(n, w) : base === 16 ? hex(n, w) : String(n);

// Eingabe in einer Basis lesen. Ergebnis: Zahl | null (ungültig)
function parseIn(v, base) {
  let s = String(v == null ? '' : v).trim().replace(/[\s_.]/g, '');
  if (base === 16) s = s.replace(/^(0x|#)/i, '').replace(/h$/i, '');
  if (base === 2) s = s.replace(/^0b/i, '');
  if (!s) return null;
  const re = { 2: /^[01]+$/, 10: /^\d+$/, 16: /^[0-9a-f]+$/i }[base];
  if (!re.test(s) || s.length > 20) return null;
  return parseInt(s, base);
}

// ---------- Rätsel ----------
// gen(r) liefert { view: an den Browser, sol: Lösung }. view.type bestimmt die Eingabe.
// input: { base } · bits: { bits, sum } · rest: {} · choice: { options } · match: { left, right } · multi: { fields } · order: { items }
const P = {};
const TOPIC = {"r1p1": "Stellenwerte dezimal", "r1p2": "dez→bin 4 Bit (Schalter mit Summe)", "r1p3": "bin→dez 4 Bit (mit Tabelle)", "r1d": "dez→bin 4 Bit", "r2p1": "bin→dez 8 Bit (mit Tabelle)", "r2p2": "bin→dez 8 Bit", "r2p3": "dez→bin 8 Bit (Schalter mit Summe)", "r2d": "dez→bin 8 Bit (Schalter ohne Summe)", "r3p1": "Restwertmethode (geführt)", "r3p2": "dez→bin bis 127", "r3p3": "Binärzahlen vergleichen", "r3d": "dez→bin 128–255", "r4p1": "Hex-Ziffern A–F", "r4p2": "hex→dez 2-stellig (mit Tabelle)", "r4p3": "dez→hex bis 255", "r4d": "hex→dez 3-stellig", "r5p1": "bin→hex 8 Bit", "r5p2": "hex→bin 8 Bit", "r5p3": "Farbcode #RRGGBB → RGB dezimal", "r5d": "bin→hex 12 Bit", "r6p1": "gemischt zuordnen (bin/hex → dez)", "r6p2": "IP-Adresse binär → dezimal", "r6p3": "gemischt sortieren", "r6p4": "hex→bin 12 Bit", "r6d": "dez→hex 4-stellig"};
const def = (id, room, level, gen, extra = {}) => { P[id] = Object.assign({ id, room, level, gen, topic: TOPIC[id] }, extra); };
const inp = (base, sol, params, more = {}) => ({ view: Object.assign({ type: 'input', base, params }, more), sol: { type: 'value', base, value: sol, w: more.w || 0 } });

// Raum 1 – Keller: Stellenwerte, 4 Bit
def('r1p1', 'r1', 1, r => { const h = rint(r, 1, 9), t = rint(r, 0, 9), o = rint(r, 1, 9); return inp(10, 100 * h + 10 * t + o, { h, t, o }); });
def('r1p2', 'r1', 1, r => { const n = rint(r, 5, 15); return { view: { type: 'bits', bits: 4, sum: true, params: { n } }, sol: { type: 'value', base: 2, value: n, w: 4 } }; });
def('r1p3', 'r1', 1, r => { const n = rint(r, 5, 15); return inp(10, n, { b: bin(n, 4) }, { table: { base: 2, digits: n.toString(2).padStart(4, '0') } }); });
def('r1d', 'r1', 1, r => { const n = rint(r, 6, 15); return inp(2, n, { n }, { w: 4 }); }, { door: true });

// Raum 2 – Küche: 8 Bit, binär → dezimal
def('r2p1', 'r2', 2, r => { const n = rint(r, 180, 250); return inp(10, n, { b: bin(n, 8) }, { table: { base: 2, digits: n.toString(2).padStart(8, '0') } }); });
def('r2p2', 'r2', 2, r => { const n = rint(r, 20, 99); return inp(10, n, { b: bin(n, 8) }); });
def('r2p3', 'r2', 2, r => { const n = rint(r, 60, 200); return { view: { type: 'bits', bits: 8, sum: true, params: { n } }, sol: { type: 'value', base: 2, value: n, w: 8 } }; });
def('r2d', 'r2', 2, r => { const n = rint(r, 129, 254); return { view: { type: 'bits', bits: 8, sum: false, params: { n } }, sol: { type: 'value', base: 2, value: n, w: 8 } }; }, { door: true });

// Raum 3 – Gastraum: dezimal → binär (Restwertmethode)
def('r3p1', 'r3', 3, r => { const n = rint(r, 20, 60); return { view: { type: 'rest', params: { n } }, sol: { type: 'value', base: 2, value: n, w: 0 } }; });
def('r3p2', 'r3', 3, r => { const n = rint(r, 30, 127); return inp(2, n, { n }); });
def('r3p3', 'r3', 3, r => { const ns = distinct(r, 4, 130, 250); const max = Math.max(...ns); return { view: { type: 'choice', options: ns.map(n => bin(n, 8)), params: {} }, sol: { type: 'index', index: ns.indexOf(max), shown: bin(max, 8) } }; });
def('r3d', 'r3', 3, r => { const n = rint(r, 128, 255); return inp(2, n, { n }, { w: 8 }); }, { door: true });

// Raum 4 – Lieferwagen: Hexadezimal
def('r4p1', 'r4', 4, r => {
  const letters = shuffle(r, ['A', 'B', 'C', 'D', 'E', 'F']).slice(0, 4); const vals = letters.map(l => parseInt(l, 16)); const right = shuffle(r, vals.map(String));
  return { view: { type: 'match', left: letters, right, params: {} }, sol: { type: 'match', map: vals.map(v => right.indexOf(String(v))), shown: letters.map((l, i) => `${l} = ${vals[i]}`) } };
});
def('r4p2', 'r4', 4, r => { const n = rint(r, 26, 255); return inp(10, n, { x: hex(n, 2) }, { table: { base: 16, digits: hex(n, 2) } }); });
def('r4p3', 'r4', 4, r => { const n = rint(r, 30, 255); return inp(16, n, { n }); });
def('r4d', 'r4', 4, r => { const n = rint(r, 0x10A, 0xFFF); return inp(10, n, { x: hex(n, 3) }); }, { door: true });

// Raum 5 – Büro: binär ↔ hexadezimal (Nibbles), Farbcodes
const COLORS = [['tomato', 0xE6, 0x39, 0x46], ['basil', 0x52, 0xB7, 0x88], ['cheese', 0xF4, 0xD3, 0x5E], ['crust', 0xC8, 0x8A, 0x4B], ['olive', 0x55, 0x6B, 0x2F], ['sky', 0x4C, 0xC9, 0xF0], ['plum', 0x9B, 0x5D, 0xE5], ['mario', 0xFF, 0x00, 0x00]];
def('r5p1', 'r5', 5, r => { const n = rint(r, 16, 255); return inp(16, n, { b: bin(n, 8) }); });
def('r5p2', 'r5', 5, r => { const n = rint(r, 16, 255); return inp(2, n, { x: hex(n, 2) }, { w: 8 }); });
def('r5p3', 'r5', 5, r => {
  const [name, R, G, B] = COLORS[rint(r, 0, COLORS.length - 1)]; const code = '#' + hex(R, 2) + hex(G, 2) + hex(B, 2);
  return { view: { type: 'multi', fields: [{ base: 10, label: 'R' }, { base: 10, label: 'G' }, { base: 10, label: 'B' }], params: { code, name } }, sol: { type: 'multi', values: [R, G, B], bases: [10, 10, 10] } };
});
def('r5d', 'r5', 5, r => { const n = rint(r, 0x100, 0xFFF); return inp(16, n, { b: bin(n, 12) }); }, { door: true });

// Raum 6 – Tresor: alles gemischt
def('r6p1', 'r6', 6, r => {
  const ns = distinct(r, 4, 20, 255); const left = [bin(ns[0], 8), '0x' + hex(ns[1], 2), bin(ns[2], 8), '0x' + hex(ns[3], 2)]; const right = shuffle(r, ns.map(String));
  return { view: { type: 'match', left, right, params: {} }, sol: { type: 'match', map: ns.map(v => right.indexOf(String(v))), shown: left.map((l, i) => `${l} = ${ns[i]}`) } };
});
def('r6p2', 'r6', 6, r => {
  const ip = [192, 168, rint(r, 0, 255), rint(r, 1, 254)];
  return { view: { type: 'multi', fields: ip.map((_, i) => ({ base: 10, label: String(i + 1) })), sep: '.', params: { b: ip.map(o => o.toString(2).padStart(8, '0')).join('.') } }, sol: { type: 'multi', values: ip, bases: [10, 10, 10, 10] } };
});
def('r6p3', 'r6', 6, r => {
  const base = rint(r, 60, 200); const ns = distinct(r, 5, base - 25, base + 25);
  const forms = shuffle(r, [10, 2, 16, 2, 16]); const items = ns.map((n, i) => forms[i] === 10 ? String(n) : forms[i] === 2 ? bin(n, 8) : '0x' + hex(n, 2));
  const order = ns.map((n, i) => i).sort((a, b) => ns[a] - ns[b]);
  return { view: { type: 'order', items, params: {} }, sol: { type: 'order', order, shown: order.map(i => `${items[i]} (${ns[i]})`) } };
});
def('r6p4', 'r6', 6, r => { const n = rint(r, 0x100, 0xFFF); return inp(2, n, { x: hex(n, 3) }, { w: 12 }); });
def('r6d', 'r6', 6, r => { const n = rint(r, 1000, 9999); return inp(16, n, { n }); }, { door: true });

const ROOMS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((id, i) => ({ id, nr: i + 1, puzzles: Object.values(P).filter(p => p.room === id).map(p => p.id) }));

// ---------- Prüfen ----------
// Ergebnis: { ok: true } | { ok: false, invalid?: 'digits'|'empty', partial?: [Bool] }
function check(sol, a) {
  a = a || {};
  if (sol.type === 'value') { const v = parseIn(a.value, sol.base); if (v === null) return { ok: false, invalid: String(a.value || '').trim() ? 'digits' : 'empty' }; return { ok: v === sol.value }; }
  if (sol.type === 'index') return { ok: Number(a.index) === sol.index };
  if (sol.type === 'match') { const m = Array.isArray(a.map) ? a.map.map(Number) : []; if (m.length !== sol.map.length || m.some(x => !(x >= 0))) return { ok: false, invalid: 'empty' }; const partial = sol.map.map((x, i) => x === m[i]); return { ok: partial.every(Boolean), partial }; }
  if (sol.type === 'multi') {
    const vs = (Array.isArray(a.values) ? a.values : []).map((v, i) => parseIn(v, sol.bases[i]));
    if (vs.length !== sol.values.length || vs.some(v => v === null)) return { ok: false, invalid: (a.values || []).some(v => String(v || '').trim()) ? 'digits' : 'empty' };
    const partial = sol.values.map((x, i) => x === vs[i]); return { ok: partial.every(Boolean), partial };
  }
  if (sol.type === 'order') { const o = Array.isArray(a.order) ? a.order.map(Number) : []; if (o.length !== sol.order.length) return { ok: false, invalid: 'empty' }; return { ok: o.every((x, i) => x === sol.order[i]) }; }
  return { ok: false };
}
// Lösung als Text (für „Lösung zeigen“ und Lehrkraft)
function solText(sol) {
  if (sol.type === 'value') return fmt(sol.value, sol.base, sol.w);
  if (sol.type === 'index') return sol.shown;
  if (sol.type === 'match' || sol.type === 'order') return sol.shown.join(' · ');
  if (sol.type === 'multi') return sol.values.join(sol.values.length === 4 ? '.' : ' / ');
  return '';
}
// Teil-Tipp: die erste Hälfte der Lösung (Ziffern) bzw. das erste Element
function partialHint(sol, view) {
  if (sol.type === 'value') { const s = fmt(sol.value, sol.base, sol.w).replace(/ /g, ''); const k = Math.ceil(s.length / 2); return { k: 'starts', v: group4ish(s.slice(0, k) + '?'.repeat(s.length - k), sol.base) }; }
  if (sol.type === 'index') { const wrong = view.options.map((_, i) => i).filter(i => i !== sol.index); const keep = wrong[(sol.index + 1) % wrong.length]; return { k: 'oneOf', v: [view.options[sol.index], view.options[keep]].sort().join('  |  ') }; }
  if (sol.type === 'match' || sol.type === 'order') return { k: 'first', v: sol.shown[0] };
  if (sol.type === 'multi') return { k: 'first', v: String(sol.values[0]) };
  return { k: 'none', v: '' };
}
const group4ish = (s, base) => base === 2 ? s.replace(/\B(?=(.{4})+(?!.))/g, ' ') : s;

function build(pid, seed) { const p = P[pid]; const g = p.gen(rng(seed)); return { id: pid, room: p.room, level: p.level, door: !!p.door, view: g.view, sol: g.sol }; }

// Endlos-Training: zufälliges Rätsel aus allen Räumen (Türen eingeschlossen)
const TRAINABLE = Object.keys(P);

module.exports = { P, ROOMS, build, check, solText, partialHint, TRAINABLE, parseIn, bin, hex };
