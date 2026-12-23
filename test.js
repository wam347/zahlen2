// Selbsttest: jedes Rätsel mit 2000 Seeds erzeugen und mit der richtigen Antwort prüfen.
'use strict';
const R = require('./rooms');
let n = 0, bad = 0;
const answerFor = (b) => {
  const s = b.sol;
  if (s.type === 'value') return { value: R.solText(s) };
  if (s.type === 'index') return { index: s.index };
  if (s.type === 'match') return { map: s.map };
  if (s.type === 'multi') return { values: s.values.map(String) };
  if (s.type === 'order') return { order: s.order };
};
for (const pid of Object.keys(R.P)) for (let seed = 1; seed <= 2000; seed++) {
  const b = R.build(pid, seed * 7919); n++;
  if (!R.check(b.sol, answerFor(b)).ok) { bad++; if (bad < 5) console.log('FEHLER', pid, seed, JSON.stringify(b)); }
  if (b.sol.type === 'match' && new Set(b.view.right).size !== b.view.right.length) { bad++; console.log('doppelt', pid); }
  if (b.sol.type === 'order' && new Set(b.sol.order).size !== b.view.items.length) { bad++; console.log('order', pid); }
}
// Eingabeformen
const t = (v, base, exp) => { const r = R.parseIn(v, base); if (r !== exp) { bad++; console.log('parse', v, base, r, exp); } };
t('1100 1000', 2, 200); t('0b101', 2, 5); t('0x2f', 16, 47); t('2Fh', 16, 47); t('#ff', 16, 255); t('12a', 10, null); t('102', 2, null); t('', 2, null);
console.log(`${n} Rätsel geprüft, ${bad} Fehler`);
process.exit(bad ? 1 : 0);
