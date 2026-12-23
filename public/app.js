'use strict';
// Zahlen-Escape – Browser-Teil
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
let mode = store.get('ze-lang') || 'de';
let S = { me: null, cfg: null, view: 'home', room: null, roomData: null, regMode: false, newLogin: null, training: null, trainMsg: null };
const draft = {};      // Eingaben je Rätsel (bleiben beim Neuzeichnen erhalten)
const msg = {};        // Rückmeldung je Rätsel
let chatSince = 0, chatOpen = false, unread = 0, chatMsgs = [], lexGroup = 'all', modalKind = null, clockBase = null;

// ---------- Sprache ----------
const langs = () => ({ de: ['de'], en: ['en'], 'de-uk': ['de', 'uk'], 'de-tr': ['de', 'tr'] }[mode] || ['de']);
const getIn = (o, k) => { try { return k(o); } catch (e) { return null; } };
// B: Hauptsprache + Übersetzung darunter (HTML). B1: nur Hauptsprache (Text).
function B(g) { const [a, b] = langs(), m = getIn(UI[a], g), t = b ? getIn(UI[b], g) : null; return esc(m) + (t && t !== m ? '<span class="tr">' + esc(t) + '</span>' : ''); }
const B1 = g => getIn(UI[langs()[0]], g);
function errText(e) { const k = e.code; return k && UI.de.err[k] ? B(u => u.err[k]) : esc(e.message); }

$('#lang').value = mode;
$('#lang').onchange = () => { mode = $('#lang').value; store.set('ze-lang', mode); chrome(); render(); if (modalKind) openModal(modalKind); renderChat(); };
function chrome() {
  $('#btnHelp').textContent = B1(u => u.help); $('#btnLex').textContent = B1(u => u.lexicon); $('#btnRank').textContent = B1(u => u.ranking);
  $('#chatTitle').innerHTML = B(u => u.chat); $('#chatin').placeholder = B1(u => u.chatPh); $('#chatsend').textContent = B1(u => u.send);
  document.documentElement.lang = langs()[0]; document.title = B1(u => u.title);
}

// ---------- Server ----------
async function api(path, body) {
  const r = await fetch('/api' + path, body !== undefined ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Fehler'), { status: r.status, code: j.code });
  return j;
}
const fmtTime = s => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

// ---------- Figuren & Dialoge ----------
const avatar = who => `<div class="avatar">${META.avatars[who] || '❔'}</div>`;
function dialog(get) {
  const [a, b] = langs(); const la = get(UI[a]) || [], lb = b ? get(UI[b]) || [] : [];
  return la.map((l, i) => `<div class="scene ${l[0] === 'baron' ? 'villain' : ''}">${avatar(l[0])}<div class="bubble"><b>${esc(UI[a].who[l[0]])}</b>${esc(l[1])}${lb[i] ? '<span class="tr">' + esc(lb[i][1]) + '</span>' : ''}</div></div>`).join('');
}

// ---------- Beispiele (sprachunabhängig, Beschriftung übersetzt) ----------
const DIG = '0123456789ABCDEF';
const g4 = s => s.replace(/\B(?=(.{4})+(?!.))/g, ' ');
function placeTable(base, digits, full) {
  const ds = [...digits]; const n = ds.length;
  const pv = ds.map((_, i) => base ** (n - 1 - i)); const val = ds.map((d, i) => DIG.indexOf(d.toUpperCase()) * pv[i]);
  const row = (label, cells, cls = '') => `<tr class="${cls}"><th>${label}</th>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
  let h = '<div class="tblwrap"><table class="place">' + row(B(u => u.place), pv, 'pv') + row(B(u => u.digit), ds.map(d => `<b>${d}</b>`), 'dg');
  if (full) h += row(B(u => u.value), val.map((v, i) => base === 16 && /[A-F]/.test(ds[i]) ? `${DIG.indexOf(ds[i])}·${pv[i]}=${v}` : v)) + `<tr class="sum"><th>${B(u => u.sum)}</th><td colspan="${n}">${val.filter(Boolean).join(' + ')} = <b>${val.reduce((x, y) => x + y, 0)}</b></td></tr>`;
  return h + '</table></div>';
}
function restTable(n, base) {
  let rows = '', x = n; const rs = [];
  while (x > 0) { const q = Math.floor(x / base), r = x % base; rs.push(DIG[r]); rows += `<tr><td>${x} : ${base}</td><td>= ${q}</td><td>${B1(u => u.rest)} <b>${r}${base === 16 && r > 9 ? ' = ' + DIG[r] : ''}</b></td></tr>`; x = q; }
  return `<div class="tblwrap"><table class="rest">${rows}</table></div><p class="mute">${B(u => u.readUp)} → <b class="mono">${base === 2 ? g4(rs.reverse().join('')) : rs.reverse().join('')}</b></p>`;
}
function subSteps(n) {
  let x = n, out = [], bits = '';
  for (let p = 64; p >= 1; p /= 2) { if (p <= x) { out.push(`${x} − ${p} = ${x - p}`); x -= p; bits += '1'; } else bits += '0'; }
  return `<p class="mono">${out.join(' · ')}</p><p class="mono">${n} = <b>${g4(bits)}</b></p>`;
}
function nibbleEx(bits) {
  const gs = g4(bits).split(' ');
  return `<div class="nibbles">${gs.map(g => `<div class="nib"><span class="mono">${g}</span><span>↓</span><b>${DIG[parseInt(g, 2)]}</b></div>`).join('')}</div><p class="mono">${g4(bits)} = 0x${gs.map(g => DIG[parseInt(g, 2)]).join('')}</p>`;
}
function colorEx(code) {
  const p = [code.slice(1, 3), code.slice(3, 5), code.slice(5, 7)];
  return `<div class="row"><span class="swatch" style="background:${code}"></span><span class="mono">${code}</span></div><p class="mono">${p.map((h, i) => `${'RGB'[i]}: ${h} = ${DIG.indexOf(h[0])}·16 + ${DIG.indexOf(h[1])} = <b>${parseInt(h, 16)}</b>`).join('<br>')}</p>`;
}
function overview(k) {
  let r = ''; for (let i = 0; i < k; i++) r += `<tr><td>${i}</td><td class="mono">${i.toString(2).padStart(4, '0')}</td><td class="mono">${DIG[i]}</td></tr>`;
  return `<div class="tblwrap"><table class="ov"><tr><th>${B1(u => u.base[10])}</th><th>${B1(u => u.base[2])}</th><th>hex</th></tr>${r}</table></div>`;
}
function example(ex) {
  if (!ex) return '';
  if (ex.place) return placeTable(ex.place.base, ex.place.digits, true);
  if (ex.rest) return restTable(ex.rest, 2);
  if (ex.rest16) return restTable(ex.rest16, 16);
  if (ex.sub) return subSteps(ex.sub);
  if (ex.nibble) return nibbleEx(ex.nibble);
  if (ex.color) return colorEx(ex.color);
  if (ex.overview) return overview(ex.overview);
  return '';
}
function explanation(rid) {
  const [a, b] = langs(); const ea = UI[a].rooms_[rid].expl, eb = b ? UI[b].rooms_[rid].expl : null;
  return ea.map((e, i) => `<div class="expl"><h3>${esc(e.h)}${eb ? '<span class="tr">' + esc(eb[i].h) + '</span>' : ''}</h3>` +
    e.t.map((t, k) => `<p>${esc(t)}${eb ? '<span class="tr">' + esc(eb[i].t[k]) + '</span>' : ''}</p>`).join('') + example(META.rooms[rid].ex[i]) + '</div>').join('');
}

// ---------- Ansichten ----------
async function boot() {
  chrome();
  try { S.cfg = await api('/config'); } catch (e) { S.cfg = { register: true, pen: { error: 20, hint1: 30, hint2: 60, solution: 180 } }; }
  try { S.me = await api('/me'); } catch (e) { S.me = null; }
  render(); setInterval(tick, 1000); setInterval(sync, 2500);
}
function render() {
  $('#tools').hidden = !S.me; $('#chatbtn').hidden = !(S.me && S.me.team);
  if (!S.me) return renderLogin();
  if (!S.me.team) return renderTeam();
  if (S.view === 'room' && S.roomData) return renderRoom();
  if (S.view === 'training') return renderTraining();
  return renderHome();
}

function renderLogin() {
  const reg = S.regMode && S.cfg.register;
  app.innerHTML = `<div class="hero"><div class="logo">🍕🔐</div><h1>${B(u => u.title)}</h1><p class="sub">${B(u => u.sub)}</p></div>
  <div class="box">${dialog(u => u.intro)}</div>
  <div class="box"><h2>${reg ? B(u => u.register) : B(u => u.login)}</h2><div id="err"></div>
  ${reg ? `<input id="cc" placeholder="${esc(B1(u => u.classCode))}" autocapitalize="characters"><input id="fn" placeholder="${esc(B1(u => u.first))}"><input id="ln" placeholder="${esc(B1(u => u.last))}"><input id="lg" placeholder="${esc(B1(u => u.username))}" autocapitalize="none" autocomplete="username">`
        : `<p class="mute">${B(u => u.regInfo)}</p><input id="lg" placeholder="${esc(B1(u => u.username))}" autocapitalize="none" autocomplete="username">`}
  <input id="pw" type="password" placeholder="${esc(B1(u => u.password))}" autocomplete="${reg ? 'new-password' : 'current-password'}">
  <button class="btn" id="go">${reg ? B(u => u.register) : B(u => u.login)}</button>
  ${S.cfg.register ? `<p><a href="#" id="sw">${reg ? B(u => u.haveAccount) : B(u => u.noAccount)}</a></p>` : ''}</div>
  <div class="box">${howHTML()}</div>
  <p class="mute" style="text-align:center"><a href="/admin">👩‍🏫 ${B(u => u.teacherArea)}</a></p>`;
  if ($('#sw')) $('#sw').onclick = e => { e.preventDefault(); S.regMode = !S.regMode; render(); };
  const go = async () => {
    try {
      if (reg) { await api('/register', { classCode: $('#cc').value, first: $('#fn').value, last: $('#ln').value, login: $('#lg').value, password: $('#pw').value }); }
      else await api('/login', { login: $('#lg').value, password: $('#pw').value });
      S.me = await api('/me'); render();
    } catch (e) { $('#err').innerHTML = `<div class="err">${errText(e)}</div>`; }
  };
  $('#go').onclick = go; $('#pw').onkeydown = e => { if (e.key === 'Enter') go(); };
}

function renderTeam() {
  app.innerHTML = `${topbar()}${S.newLogin ? `<div class="ok">${B(u => u.yourLogin(S.newLogin))}</div>` : ''}
  <div class="box"><p>${B(u => u.teamIntro)}</p><div id="err"></div>
  <h2>${B(u => u.createTeam)}</h2><input id="tn" maxlength="24" placeholder="${esc(B1(u => u.teamName))}">
  <div class="row"><label>${B(u => u.color)}</label><input id="tc" type="color" value="#e63946" class="color"></div>
  <button class="btn" id="mk">${B(u => u.createTeam)}</button>
  <h2>${B(u => u.joinTeam)}</h2><input id="tj" maxlength="5" placeholder="${esc(B1(u => u.teamCode))}" autocapitalize="characters">
  <button class="btn alt" id="jn">${B(u => u.joinTeam)}</button></div>`;
  const run = async (p, b) => { try { await api(p, b); S.me = await api('/me'); render(); } catch (e) { $('#err').innerHTML = `<div class="err">${errText(e)}</div>`; } };
  $('#mk').onclick = () => run('/team/create', { name: $('#tn').value, color: $('#tc').value });
  $('#jn').onclick = () => run('/team/join', { code: $('#tj').value });
  bindTop();
}

function topbar() {
  const me = S.me, t = me.team;
  return `<div class="top"><div class="who"><b>${esc(me.user.name)}</b> <span class="mute">${esc(me.user.login)} · ${esc(me.user.class)}</span>${t ? `<br><span class="teamtag" style="--c:${esc(t.color)}">${esc(t.name)}</span> <span class="mute">${esc(t.members.join(', '))}</span>` : ''}</div>
  <button class="btn ghost small" id="out">${B(u => u.logout)}</button></div>` + (t ? statsBar(t.stats) : '');
}
function statsBar(st) {
  return `<div class="stats"><div class="stat"><div class="v" id="clock">${fmtTime(st.elapsed)}</div><div class="l">${B1(u => u.time)}</div></div>
  <div class="stat"><div class="v">+${fmtTime(st.penalty)}</div><div class="l">${B1(u => u.penalty)}</div></div>
  <div class="stat"><div class="v">${st.roomsDone}/6</div><div class="l">${B1(u => u.roomsDone)}</div></div>
  <div class="stat"><div class="v">${st.errors}</div><div class="l">${B1(u => u.errors)}</div></div></div>`;
}
function bindTop() { $('#out').onclick = async () => { await api('/logout', {}).catch(() => {}); S.me = null; S.view = 'home'; S.newLogin = null; chatMsgs = []; chatSince = 0; render(); renderChat(); }; }
function tick() {
  const t = S.me && S.me.team; const c = $('#clock'); if (!t || !c || !clockBase) return;
  const st = t.stats; if (!st.startedAt || st.finished) return;
  c.textContent = fmtTime(clockBase.elapsed + (Date.now() - clockBase.at) / 1000);
}
const setClock = st => { clockBase = { elapsed: st.elapsed, at: Date.now() }; };

function renderHome() {
  const me = S.me, t = me.team, st = t.stats; setClock(st);
  const cards = me.rooms.map(r => {
    const m = META.rooms[r.id], rs = r.stats, done = rs && rs.done;
    const status = done ? `✔ ${B1(u => u.done)} · ${fmtTime(rs.secs)}` : r.open ? (rs ? `${rs.solved}/${rs.of} ${B1(u => u.solved)}` : B1(u => u.open)) : '🔒 ' + B1(u => u[r.lock] || u.locked);
    return `<button class="roomcard ${done ? 'done' : ''} ${r.open ? '' : 'locked'}" data-room="${r.id}" ${r.open ? '' : 'disabled'} style="--c:${m.color}">
      <span class="ricon">${m.icon}</span><span class="rnr">${r.nr}</span><span class="rt">${B(u => u.rooms_[r.id].title)}</span><span class="rs">${esc(status)}</span></button>`;
  }).join('');
  app.innerHTML = `${topbar()}
  ${st.finished ? `<div class="box win"><h1>${B(u => u.escaped)}</h1><p>${B(u => u.escapedTxt)}</p>${dialog(u => u.final)}
     <p class="big">${B(u => u.yourTime)}: <b>${fmtTime(st.total)}</b> <span class="mute">(${fmtTime(st.elapsed)} + ${fmtTime(st.penalty)})</span></p>
     <button class="btn green" id="train">${B(u => u.training)}</button> <button class="btn alt" id="rank2">${B(u => u.ranking)}</button></div>` : ''}
  ${!st.startedAt ? `<div class="box">${dialog(u => u.intro)}</div>` : ''}
  <h2>${B(u => u.rooms)}</h2><div class="plan">${cards}</div>
  <div class="box"><p class="mute">${B(u => u.codeInfo(t.code))}</p><button class="btn ghost small" id="leave">${B(u => u.leave)}</button></div>`;
  app.querySelectorAll('[data-room]').forEach(b => b.onclick = () => openRoom(b.dataset.room));
  if ($('#train')) $('#train').onclick = () => { S.view = 'training'; S.training = null; S.trainMsg = null; loadTraining(); };
  if ($('#rank2')) $('#rank2').onclick = () => openModal('rank');
  $('#leave').onclick = async () => { await api('/team/leave', {}); S.me = await api('/me'); render(); };
  bindTop();
}

async function openRoom(rid) {
  try { S.roomData = await api('/room/' + rid); S.room = rid; S.view = 'room'; S.showExpl = !S.roomData.puzzles.some(p => p.solved); S.me = await api('/me'); render(); window.scrollTo(0, 0); }
  catch (e) { alert(e.message); }
}

function renderRoom() {
  const R = S.roomData, rid = R.id, m = META.rooms[rid]; setClock(S.me.team.stats);
  app.innerHTML = `${topbar()}
  <div class="roomhead" style="--c:${m.color}"><button class="btn ghost small" id="back">${B(u => u.back)}</button><span class="ricon">${m.icon}</span><h1>${R.nr}. ${B(u => u.rooms_[rid].title)}</h1></div>
  <div class="box">${dialog(u => u.rooms_[rid].intro)}</div>
  <details class="box" id="expl" ${S.showExpl ? 'open' : ''}><summary>${B(u => u.explain)}</summary>${explanation(rid)}</details>
  <div id="puzzles">${R.puzzles.map(p => `<div class="puzzle" id="pz-${p.id}">${puzzleHTML(p)}</div>`).join('')}</div>
  ${R.done ? `<div class="box win"><h2>🚪 ${B(u => u.roomDone)}</h2>${dialog(u => [['narrator', u.rooms_[rid].done]])}<button class="btn green" id="next">${R.nr < 6 ? B(u => u.next) : B(u => u.toRooms)}</button></div>` : ''}`;
  $('#back').onclick = backHome; $('#expl').ontoggle = () => { S.showExpl = $('#expl').open; };
  if ($('#next')) $('#next').onclick = () => R.nr < 6 ? openRoom(G_next(rid)) : backHome();
  R.puzzles.forEach(p => bindPuzzle(p));
  bindTop();
}
const G_next = rid => 'r' + (Number(rid[1]) + 1);
async function backHome() { S.view = 'home'; S.roomData = null; S.me = await api('/me'); render(); window.scrollTo(0, 0); }

// ---------- Rätsel ----------
function qText(p) {
  const v = p.view, x = v.params || {};
  const one = l => { const f = UI[l].p[p.id]; return f ? f(x, x.name ? UI[l].colors[x.name] : undefined) : ''; };
  const [a, b] = langs(); const ta = one(a), tb = b ? one(b) : null;
  return `<p class="q">${esc(ta)}${tb ? '<span class="tr">' + esc(tb) + '</span>' : ''}</p>`;
}
function puzzleHTML(p, training) {
  const v = p.view, d = draft[p.id] || {};
  let h = `<div class="ph">${p.door ? '🚪 ' + B1(u => u.door) : '🧩'} ${!training && p.solved ? '<span class="tick">✔</span>' : ''}</div>` + qText(p);
  if (p.locked) return h + `<div class="lockmsg">${B(u => u.doorLocked)}</div>`;
  if (!training && p.solved) return h + `<div class="ok">${p.solShown ? B(u => u.solShown(p.by)) : B(u => u.solvedBy(p.by))} – ${B1(u => u.solutionIs)} <b class="mono">${esc(p.solution)}</b></div>`;
  if (v.table) h += placeTable(v.table.base, v.table.digits, false);
  if (v.type === 'input') h += `<label>${B(u => u.answer)} (${B1(u => u.base[v.base])})</label><div class="row"><input class="ans mono grow" data-f="value" value="${esc(d.value || '')}" autocomplete="off" autocapitalize="characters" inputmode="${v.base === 10 ? 'numeric' : v.base === 2 ? 'numeric' : 'text'}"><button class="btn" data-check>${B1(u => u.check)}</button></div>`;
  if (v.type === 'bits') {
    const bits = d.bits || Array(v.bits).fill(0); const pv = bits.map((_, i) => 2 ** (v.bits - 1 - i)); const sum = bits.reduce((a, x, i) => a + x * pv[i], 0);
    h += `<p class="mute">${B(u => u.lamps)}</p><div class="lamps">${bits.map((x, i) => `<button class="lamp ${x ? 'on' : ''}" data-bit="${i}"><small>${pv[i]}</small><span>${x}</span></button>`).join('')}</div>`;
    h += v.sum ? `<p class="sumline">${B1(u => u.sum)}: <b>${sum}</b> · ${B1(u => u.target)}: <b>${v.params.n}</b></p>` : `<p class="sumline mono">${g4(bits.join(''))}</p>`;
    h += `<button class="btn" data-check>${B1(u => u.check)}</button>`;
  }
  if (v.type === 'rest') {
    const rows = []; let x = v.params.n; while (x > 0) { rows.push([x, Math.floor(x / 2)]); x = Math.floor(x / 2); }
    const rs = d.rest || Array(rows.length).fill(null);
    h += `<div class="tblwrap"><table class="rest">${rows.map((r, i) => `<tr><td>${r[0]} : 2</td><td>= ${r[1]}</td><td>${B1(u => u.rest)} <button class="rb ${rs[i] === 0 ? 'sel' : ''}" data-rest="${i}" data-v="0">0</button><button class="rb ${rs[i] === 1 ? 'sel' : ''}" data-rest="${i}" data-v="1">1</button></td></tr>`).join('')}</table></div>`;
    h += `<p class="mute">${B(u => u.readUp)}: <b class="mono">${rs.some(r => r === null) ? '…' : g4(rs.slice().reverse().join(''))}</b></p><button class="btn" data-check>${B1(u => u.check)}</button>`;
  }
  if (v.type === 'choice') h += `<div class="choices">${v.options.map((o, i) => `<button class="btn ghost mono" data-choice="${i}">🍾 ${esc(o)}</button>`).join('')}</div>`;
  if (v.type === 'match') {
    const mp = d.map || [];
    h += `<div class="match">${v.left.map((l, i) => `<div class="row"><span class="card mono">${esc(l)}</span><span>=</span><select data-match="${i}"><option value="">${B1(u => u.choose)}</option>${v.right.map((r, k) => `<option value="${k}" ${String(mp[i]) === String(k) ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></div>`).join('')}</div><button class="btn" data-check>${B1(u => u.check)}</button>`;
  }
  if (v.type === 'multi') {
    const vals = d.values || [];
    if (v.params.code) h += `<div class="row"><span class="swatch" style="background:${esc(v.params.code)}"></span><b class="mono big">${esc(v.params.code)}</b></div>`;
    h += `<div class="multi">${v.fields.map((f, i) => `${i && v.sep ? `<span class="sep">${v.sep}</span>` : ''}<label class="mf"><small>${esc(f.label)}</small><input class="mono" data-multi="${i}" value="${esc(vals[i] || '')}" inputmode="numeric" autocomplete="off"></label>`).join('')}</div><button class="btn" data-check>${B1(u => u.check)}</button>`;
  }
  if (v.type === 'order') {
    const ord = d.order || [];
    h += `<p class="mute">${B(u => u.tapOrder)}</p><div class="choices">${v.items.map((it, i) => `<button class="btn ghost mono gear" data-ord="${i}" ${ord.includes(i) ? 'disabled' : ''}>⚙️ ${esc(it)}</button>`).join('')}</div>
      <p class="mono ordline">${ord.map((i, k) => `${k + 1}. ${esc(v.items[i])}`).join('  ') || '…'}</p><button class="btn ghost small" data-ordreset>${B1(u => u.resetOrder)}</button> <button class="btn" data-check ${ord.length < v.items.length ? 'disabled' : ''}>${B1(u => u.check)}</button>`;
  }
  h += `<div class="fb">${msg[p.id] || ''}</div>`;
  if (training) return h;
  // Tipps
  const pen = S.cfg.pen;
  h += `<div class="hints">`;
  if (p.hints >= 1) h += `<div class="hint">💡 ${B(u => u.h[p.id])}</div>`;
  if (p.hints >= 2 && p.partial) h += `<div class="hint">🔎 ${B(u => u[p.partial.k === 'starts' ? 'starts' : p.partial.k === 'oneOf' ? 'oneOf' : 'first'])} <b class="mono">${esc(p.partial.v)}</b></div>`;
  h += `<div class="row">${p.hints < 1 ? `<button class="btn ghost small" data-hint="1">${B1(u => u.hint1)} +${pen.hint1}s</button>` : ''}${p.hints === 1 ? `<button class="btn ghost small" data-hint="2">${B1(u => u.hint2)} +${pen.hint2}s</button>` : ''}${p.hints >= 2 || p.errors >= 3 ? `<button class="btn red small" data-hint="3">${B1(u => u.solution)} +${pen.solution}s</button>` : ''}</div>`;
  if (p.errors || p.last) h += `<p class="mute small">${B1(u => u.errors)}: ${p.errors}${p.last ? ' · ' + esc(B1(u => u.lastTry(p.last.by, p.last.ok))) : ''}</p>`;
  return h + '</div>';
}
function answerOf(p) {
  const v = p.view, d = draft[p.id] || {};
  if (v.type === 'input') return { value: d.value || '' };
  if (v.type === 'bits') return { value: (d.bits || Array(v.bits).fill(0)).join('') };
  if (v.type === 'rest') { const rs = d.rest || []; return { value: rs.some(r => r == null) || !rs.length ? '' : rs.slice().reverse().join('') }; }
  if (v.type === 'match') return { map: v.left.map((_, i) => d.map && d.map[i] !== undefined && d.map[i] !== '' ? Number(d.map[i]) : -1) };
  if (v.type === 'multi') return { values: v.fields.map((_, i) => (d.values || [])[i] || '') };
  if (v.type === 'order') return { order: d.order || [] };
  return {};
}
function bindPuzzle(p, training) {
  const el = $('#pz-' + p.id); if (!el) return;
  const d = draft[p.id] = draft[p.id] || {}; const v = p.view;
  el.dataset.msg = msg[p.id] || '';
  const redraw = () => { el.innerHTML = puzzleHTML(p, training); bindPuzzle(p, training); };
  el.querySelectorAll('[data-f]').forEach(i => { i.oninput = () => { d[i.dataset.f] = i.value; }; i.onkeydown = e => { if (e.key === 'Enter') submit(); }; });
  el.querySelectorAll('[data-bit]').forEach(b => b.onclick = () => { d.bits = d.bits || Array(v.bits).fill(0); d.bits[b.dataset.bit] ^= 1; redraw(); });
  el.querySelectorAll('[data-rest]').forEach(b => b.onclick = () => { const n = el.querySelectorAll('tr').length; d.rest = d.rest || Array(n).fill(null); d.rest[b.dataset.rest] = Number(b.dataset.v); redraw(); });
  el.querySelectorAll('[data-match]').forEach(s => s.onchange = () => { d.map = d.map || []; d.map[s.dataset.match] = s.value; });
  el.querySelectorAll('[data-multi]').forEach(i => { i.oninput = () => { d.values = d.values || []; d.values[i.dataset.multi] = i.value; }; i.onkeydown = e => { if (e.key === 'Enter') submit(); }; });
  el.querySelectorAll('[data-ord]').forEach(b => b.onclick = () => { d.order = d.order || []; d.order.push(Number(b.dataset.ord)); redraw(); });
  const rs = el.querySelector('[data-ordreset]'); if (rs) rs.onclick = () => { d.order = []; redraw(); };
  el.querySelectorAll('[data-choice]').forEach(b => b.onclick = () => submit({ index: Number(b.dataset.choice) }));
  el.querySelectorAll('[data-check]').forEach(b => b.onclick = () => submit());
  el.querySelectorAll('[data-hint]').forEach(b => b.onclick = () => hint(p, Number(b.dataset.hint)));
  async function submit(ans) {
    ans = ans || answerOf(p);
    if (training) return trainAnswer(ans);
    try {
      const r = await api('/answer', { pid: p.id, answer: ans });
      if (r.invalid) { msg[p.id] = `<div class="err">${B(u => r.invalid === 'empty' ? u.empty : u.invalid)}</div>`; return redraw(); }
      msg[p.id] = r.ok ? `<div class="ok">${B(u => u.correct)}</div>` : `<div class="err shake">${r.partial ? B(u => u.partialOk(r.partial.filter(Boolean).length)) : B(u => u.wrong)}</div>`;
      if (r.ok) delete draft[p.id];
      applyRoom(r.room); if (r.ok) S.me = await api('/me').catch(() => S.me);
      if (r.roomDone) { renderRoom(); const w = app.querySelector('.win'); if (w) w.scrollIntoView({ behavior: 'smooth' }); }
    } catch (e) { msg[p.id] = `<div class="err">${errText(e)}</div>`; redraw(); }
  }
}
async function hint(p, level) {
  const pen = S.cfg.pen;
  if (!confirm(level === 3 ? B1(u => u.confirmSol(pen.solution)) : B1(u => u.confirmHint(level === 1 ? pen.hint1 : pen.hint2)))) return;
  try { const r = await api('/hint', { pid: p.id, level }); applyRoom(r.room); S.me = await api('/me').catch(() => S.me); if (r.room.done) renderRoom(); }
  catch (e) { msg[p.id] = `<div class="err">${errText(e)}</div>`; }
}
// Raum neu übernehmen: nur geänderte Rätsel neu zeichnen (Eingaben in anderen Rätseln bleiben)
const sig = p => JSON.stringify([p.solved, p.locked, p.errors, p.hints, p.last && p.last.at]);
function applyRoom(R) {
  if (!R || S.view !== 'room' || !S.roomData || R.id !== S.roomData.id) return;
  const old = S.roomData; S.roomData = R;
  if (R.done !== old.done) return renderRoom();
  R.puzzles.forEach((p, i) => { const o = old.puzzles[i]; const el = $('#pz-' + p.id); if (!el) return; if (sig(p) !== sig(o) || (msg[p.id] || '') !== el.dataset.msg) { el.innerHTML = puzzleHTML(p); bindPuzzle(p); } });
  const sb = app.querySelector('.stats'); if (sb && S.me.team) { sb.outerHTML = statsBar(S.me.team.stats); }
}

// ---------- Synchronisation & Chat ----------
async function sync() {
  if (!S.me || !S.me.team) return;
  try {
    const r = await api('/sync?since=' + chatSince);
    if (r.chat.length) { chatMsgs.push(...r.chat); chatSince = r.chat[r.chat.length - 1].ts; if (chatMsgs.length > 150) chatMsgs = chatMsgs.slice(-150); if (!chatOpen) unread += r.chat.filter(c => c.n !== S.me.user.name).length; renderChat(); }
    S.me.team.stats = r.stats; if (!clockBase || Math.abs(r.stats.elapsed - (clockBase.elapsed + (Date.now() - clockBase.at) / 1000)) > 3) setClock(r.stats);
    if (r.v !== S.me.v) {
      S.me = await api('/me'); S.me.v = r.v;
      if (S.view === 'room' && S.roomData) { const R = await api('/room/' + S.roomData.id).catch(() => null); if (R) applyRoom(R); }
      else if (S.view === 'home' && !document.activeElement.matches('input')) render();
    }
  } catch (e) { if (e.status === 401) { S.me = null; render(); } }
}
function renderChat() {
  $('#chatbtn').innerHTML = '💬' + (unread ? `<span class="badge">${unread}</span>` : '');
  $('#chatbox').hidden = !chatOpen;
  const me = S.me && S.me.user.name;
  $('#chatlist').innerHTML = chatMsgs.map(c => `<div class="msg ${c.n === me ? 'own' : ''}"><b>${esc(c.n)}</b>${esc(c.t)}</div>`).join('');
  $('#chatlist').scrollTop = 1e9;
}
$('#chatbtn').onclick = () => { chatOpen = !chatOpen; unread = 0; renderChat(); if (chatOpen) $('#chatin').focus(); };
$('#chatclose').onclick = () => { chatOpen = false; renderChat(); };
$('#chatform').onsubmit = async e => { e.preventDefault(); const t = $('#chatin').value.trim(); if (!t) return; $('#chatin').value = ''; await api('/chat', { text: t }).catch(() => {}); sync(); };

// ---------- Training ----------
async function loadTraining() { try { S.training = await api('/training'); delete draft[S.training.id + 'T']; } catch (e) { S.view = 'home'; } render(); }
function renderTraining() {
  const t = S.training; if (!t) { app.innerHTML = topbar() + `<p>${B(u => u.loading)}</p>`; return bindTop(); }
  const p = { id: t.id, view: t.view, door: false };
  app.innerHTML = `${topbar()}<div class="roomhead" style="--c:#f4d35e"><button class="btn ghost small" id="back">${B(u => u.back)}</button><span class="ricon">🎯</span><h1>${B(u => u.training)}</h1></div>
  <div class="box"><p>${B(u => u.trainIntro)}</p><div class="stats"><div class="stat"><div class="v">${t.stats.points}</div><div class="l">${B1(u => u.points)}</div></div><div class="stat"><div class="v">${t.stats.correct}/${t.stats.count}</div><div class="l">${B1(u => u.tasks)}</div></div><div class="stat"><div class="v">${t.room[1]}</div><div class="l">${B1(u => u.level)}</div></div><div class="stat"><div class="v">${t.tries + 1}/3</div><div class="l">🔁</div></div></div></div>
  <div class="puzzle" id="pz-${t.id}">${puzzleHTML(p, true)}</div>
  ${S.trainMsg ? `<div class="box">${S.trainMsg}<button class="btn green" id="nx">${B(u => u.newTask)}</button></div>` : `<button class="btn ghost" id="skip">${B(u => u.skip)}</button>`}`;
  bindPuzzle(p, true);
  $('#back').onclick = backHome;
  if ($('#nx')) $('#nx').onclick = () => { S.trainMsg = null; delete msg[t.id]; delete draft[t.id]; loadTraining(); };
  if ($('#skip')) $('#skip').onclick = async () => { const r = await api('/training/skip', {}); S.trainMsg = `<div class="err">${B(u => u.overSol(r.solution))}</div>`; renderTraining(); };
  bindTop();
}
async function trainAnswer(ans) {
  const t = S.training;
  const r = await api('/training/answer', { answer: ans });
  if (r.invalid) { msg[t.id] = `<div class="err">${B(u => r.invalid === 'empty' ? u.empty : u.invalid)}</div>`; return renderTraining(); }
  if (r.ok) { S.trainMsg = `<div class="ok">${B(u => u.gotPts(r.points))}</div>`; t.stats = r.stats; delete msg[t.id]; }
  else if (r.over) { S.trainMsg = `<div class="err">${B(u => u.overSol(r.solution))}</div>`; t.stats = r.stats; delete msg[t.id]; }
  else { t.tries = r.tries; msg[t.id] = `<div class="err shake">${r.partial ? B(u => u.partialOk(r.partial.filter(Boolean).length)) : B(u => u.wrong)}</div>`; }
  renderTraining();
}

// ---------- Fenster: Anleitung, Lexikon, Rangliste ----------
function howHTML() {
  const [a, b] = langs();
  return `<div class="how"><h2>${B(u => u.howTitle)}</h2><ol>${UI[a].how.map((t, i) => `<li>${esc(t)}${b ? '<span class="tr">' + esc(UI[b].how[i]) + '</span>' : ''}</li>`).join('')}</ol></div>`;
}
function TL(o) { const [a, b] = langs(), m = o[a] || o.de; return esc(m) + (b && o[b] && o[b] !== m ? '<span class="tr">' + esc(o[b]) + '</span>' : ''); }
async function openModal(kind) {
  modalKind = kind; const box = $('#mcontent'); $('#modal').hidden = false;
  if (kind === 'help') box.innerHTML = howHTML();
  if (kind === 'lex') {
    box.innerHTML = `<h2>${B(u => u.lexicon)}</h2><div class="lexbar"><input id="lq" placeholder="${esc(B1(u => u.search))}"><select id="lg2"><option value="all">${esc(B1(u => u.all))}</option>${Object.entries(GROUPS).map(([k, v]) => `<option value="${k}" ${lexGroup === k ? 'selected' : ''}>${esc(v[langs()[0]])}</option>`).join('')}</select></div><dl id="lexlist"></dl>`;
    const draw = () => { const q = $('#lq').value.toLowerCase(); $('#lexlist').innerHTML = GLOSSARY.filter(e => (lexGroup === 'all' || String(e.g) === lexGroup) && (!q || (e.term + Object.values(e.text).join(' ')).toLowerCase().includes(q))).map(e => `<div class="lex"><dt>${esc(e.term)}</dt><dd>${TL(e.text)}</dd></div>`).join(''); };
    $('#lq').oninput = draw; $('#lg2').onchange = () => { lexGroup = $('#lg2').value; draw(); }; draw();
  }
  if (kind === 'rank') {
    box.innerHTML = `<h2>${B(u => u.ranking)}</h2><p>${B(u => u.loading)}</p>`;
    try {
      const rk = await api('/ranking');
      box.innerHTML = `<h2>${B(u => u.ranking)}</h2>` + (rk.length ? `<table class="rank"><tr><th>#</th><th>${B1(u => u.team)}</th><th>${B1(u => u.roomsDone)}</th><th>${B1(u => u.total)}</th><th>🎯</th></tr>${rk.map((r, i) => `<tr><td>${i + 1}</td><td><span class="teamtag" style="--c:${esc(r.color)}">${esc(r.team)}</span></td><td>${r.roomsDone}/6${r.finished ? ' 🎉' : ''}</td><td class="mono">${fmtTime(r.total)}</td><td>${r.training}</td></tr>`).join('')}</table>` : `<p>${B(u => u.noRank)}</p>`);
    } catch (e) { box.innerHTML = `<div class="err">${errText(e)}</div>`; }
  }
}
$('#btnHelp').onclick = () => openModal('help'); $('#btnLex').onclick = () => openModal('lex'); $('#btnRank').onclick = () => openModal('rank');
$('#mclose').onclick = () => { $('#modal').hidden = true; modalKind = null; };
$('#modal').onclick = e => { if (e.target.id === 'modal') { $('#modal').hidden = true; modalKind = null; } };

boot();
