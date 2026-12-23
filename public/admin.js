'use strict';
// Zahlen-Escape – Lehrerbereich
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = s => { if (s == null) return '–'; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const D = UI.de, ROOMS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
const roomName = rid => `${rid[1]}. ${D.rooms_[rid].title}`;
let A = { me: null, tab: 'classes', cls: null, report: null, ctab: 'overview', team: null, teachers: [] };

async function api(path, body) {
  const r = await fetch('/api/t' + path, body !== undefined ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Fehler'), { status: r.status });
  return j;
}
const flash = (el, e, ok) => { el.innerHTML = `<div class="${ok ? 'ok' : 'err'}">${esc(ok || e.message)}</div>`; };
function schoolYear() { const d = new Date(); const y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1; return `${y}/${y + 1}`; }

async function boot() { try { A.me = await api('/me'); } catch (e) { A.me = null; } render(); }
function render() {
  if (!A.me) return renderLogin();
  if (A.team) return renderTeam();
  if (A.cls) return renderClass();
  const tabs = [['classes', 'Klassen'], ...(A.me.admin ? [['teachers', 'Lehrkräfte']] : []), ['account', 'Mein Konto']];
  app.innerHTML = head() + `<div class="tabs">${tabs.map(([k, l]) => `<button class="btn ${A.tab === k ? '' : 'off'}" data-tab="${k}">${l}</button>`).join('')}</div><div id="body"></div>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { A.tab = b.dataset.tab; render(); });
  bindHead();
  ({ classes: renderClasses, teachers: renderTeachers, account: renderAccount })[A.tab]();
}
function head() { return `<div class="top"><h1>🍕🔐 Zahlen-Escape · Lehrkräfte</h1><div><span class="mute">${esc(A.me.name)}${A.me.admin ? ' (Admin)' : ''}</span> <a class="btn ghost small" href="/" target="_blank">Zum Spiel</a> <button class="btn ghost small" id="out">Abmelden</button></div></div>`; }
function bindHead() { $('#out').onclick = async () => { await api('/logout', {}); A = { me: null, tab: 'classes' }; render(); }; }

function renderLogin() {
  app.innerHTML = `<div class="box" style="max-width:420px;margin:40px auto"><h1>🍕🔐 Lehrkräfte</h1><div id="err"></div>
  <input id="lg" placeholder="Benutzername" autocomplete="username"><input id="pw" type="password" placeholder="Passwort" autocomplete="current-password">
  <button class="btn" id="go">Anmelden</button><p class="mute">Erste Anmeldung: <b>admin</b> / Passwort aus ADMIN_PASSWORD (Standard <b>lehrer</b>). Weitere Lehrkräfte legst du im Reiter „Lehrkräfte“ an.</p><p><a href="/">◀ Zum Spiel</a></p></div>`;
  const go = async () => { try { await api('/login', { login: $('#lg').value, password: $('#pw').value }); A.me = await api('/me'); render(); } catch (e) { flash($('#err'), e); } };
  $('#go').onclick = go; $('#pw').onkeydown = e => { if (e.key === 'Enter') go(); };
}

async function renderClasses() {
  const list = await api('/classes');
  $('#body').innerHTML = `<div class="box"><h2>Neue Klasse</h2><div id="cerr"></div><div class="row"><input class="grow" id="cn" placeholder="Klasse, z. B. TAI11"><input id="cy" style="width:140px" value="${schoolYear()}"><button class="btn" id="cmk">Anlegen</button></div></div>
  ${list.length ? `<table class="grid"><tr><th>Klasse</th><th>Schuljahr</th><th>Code</th><th>Schüler</th><th>Teams</th><th>Freigabe</th><th>Lehrkräfte</th></tr>${list.map(c => `<tr><td><a href="#" data-cls="${c.id}"><b>${esc(c.name)}</b></a></td><td>${esc(c.year)}</td><td class="mono">${esc(c.code)}</td><td class="c">${c.users}</td><td class="c">${c.teams}</td><td>bis Raum ${c.maxRoom}</td><td>${esc([c.owner, ...c.teachers].join(', '))}</td></tr>`).join('')}</table>` : '<p class="mute">Noch keine Klassen.</p>'}`;
  $('#cmk').onclick = async () => { try { await api('/classes', { name: $('#cn').value, year: $('#cy').value }); renderClasses(); } catch (e) { flash($('#cerr'), e); } };
  app.querySelectorAll('[data-cls]').forEach(a => a.onclick = e => { e.preventDefault(); openClass(a.dataset.cls); });
}
async function renderTeachers() {
  const list = await api('/teachers');
  $('#body').innerHTML = `<div class="box"><h2>Neue Lehrkraft</h2><div id="terr"></div><div class="row"><input class="grow" id="tn" placeholder="Name"><input class="grow" id="tl" placeholder="Benutzername"><input class="grow" id="tp" placeholder="Startpasswort (ab 6)"><label><input type="checkbox" id="ta" style="width:auto"> Admin</label><button class="btn" id="tmk">Anlegen</button></div></div>
  <table class="grid"><tr><th>Name</th><th>Benutzername</th><th>Rolle</th><th>Klassen</th><th></th></tr>${list.map(t => `<tr><td>${esc(t.name)}</td><td class="mono">${esc(t.login)}${t.ldap ? ' <span class="pill">LLDAP</span>' : ''}</td><td>${t.admin ? 'Admin' : 'Lehrkraft'}</td><td class="c">${t.classes}</td><td>${t.id === A.me.id ? '' : `${t.ldap ? '' : `<button class="btn ghost small" data-tpw="${t.id}">Passwort</button>`}<button class="btn ghost small" data-tad="${t.id}">${t.admin ? 'Admin entziehen' : 'Zum Admin'}</button><button class="btn red small" data-tdel="${t.id}">Löschen</button>`}</td></tr>`).join('')}</table>`;
  $('#tmk').onclick = async () => { try { await api('/teachers', { name: $('#tn').value, login: $('#tl').value, password: $('#tp').value, admin: $('#ta').checked }); renderTeachers(); } catch (e) { flash($('#terr'), e); } };
  const act = async (id, what, body) => { try { await api(`/teachers/${id}/${what}`, body || {}); renderTeachers(); } catch (e) { alert(e.message); } };
  app.querySelectorAll('[data-tpw]').forEach(b => b.onclick = () => { const p = prompt('Neues Passwort (ab 6 Zeichen):'); if (p) act(b.dataset.tpw, 'password', { password: p }); });
  app.querySelectorAll('[data-tad]').forEach(b => b.onclick = () => act(b.dataset.tad, 'admin'));
  app.querySelectorAll('[data-tdel]').forEach(b => b.onclick = () => { if (confirm('Lehrkraft löschen? Ihre Klassen gehen an dich über.')) act(b.dataset.tdel, 'delete'); });
}
function renderAccount() {
  $('#body').innerHTML = A.me.ldap ? '<div class="box">Dein Passwort wird zentral in LLDAP verwaltet.</div>' : `<div class="box"><h2>Passwort ändern</h2><div id="perr"></div><input id="po" type="password" placeholder="Altes Passwort"><input id="pn" type="password" placeholder="Neues Passwort (ab 6)"><button class="btn" id="pgo">Ändern</button></div>`;
  if ($('#pgo')) $('#pgo').onclick = async () => { try { await api('/password', { old: $('#po').value, new: $('#pn').value }); flash($('#perr'), null, 'Passwort geändert.'); } catch (e) { flash($('#perr'), e); } };
}

// ---------- Klasse ----------
async function openClass(id) { A.cls = id; A.team = null; try { A.report = await api('/class/' + id); A.teachers = await api('/teachers'); } catch (e) { alert(e.message); A.cls = null; } render(); }
function renderClass() {
  const R = A.report, c = R.class;
  const tabs = [['overview', 'Übersicht'], ['puzzles', 'Rätsel-Analyse'], ['students', 'Schüler'], ['settings', 'Einstellungen']];
  app.innerHTML = head() + `<button class="btn ghost small" id="bk">◀ Alle Klassen</button> <button class="btn ghost small" id="rl">↻ Aktualisieren</button>
  <div class="box row" style="justify-content:space-between"><div><h1>${esc(c.name)} <span class="mute">${esc(c.year)}</span></h1><span class="mute">${c.users} Schüler · ${c.teams} Teams · freigegeben bis Raum ${c.maxRoom}</span></div><div>Klassencode<div class="code mono">${esc(c.code)}</div></div></div>
  <div class="tabs">${tabs.map(([k, l]) => `<button class="btn ${A.ctab === k ? '' : 'off'}" data-ct="${k}">${l}</button>`).join('')}</div><div id="cb"></div>`;
  bindHead();
  $('#bk').onclick = () => { A.cls = null; render(); }; $('#rl').onclick = () => openClass(c.id);
  app.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => { A.ctab = b.dataset.ct; renderClass(); });
  ({ overview: tabOverview, puzzles: tabPuzzles, students: tabStudents, settings: tabSettings })[A.ctab]();
}
function tabOverview() {
  const R = A.report;
  if (!R.matrix.length) { $('#cb').innerHTML = '<p class="mute">Noch keine Teams. Schüler registrieren sich unter der Spieladresse mit dem Klassencode.</p>'; return; }
  const rank = R.ranking.map(r => r.team);
  const rows = R.matrix.slice().sort((a, b) => rank.indexOf(a.name) - rank.indexOf(b.name));
  $('#cb').innerHTML = `<p class="mute">Zelle: Zeit im Raum · Fehler ✗ · Tipps 💡 · Lösungen 🏳️. Gesamtzeit = Spielzeit + Strafzeit (Fehler ${R.pen.error} s, Tipp ${R.pen.hint1}/${R.pen.hint2} s, Lösung ${R.pen.solution} s).</p>
  <div class="tblwrap"><table class="grid"><tr><th>#</th><th>Team</th>${ROOMS.map(r => `<th>${esc(roomName(r))}</th>`).join('')}<th>Gesamt</th><th>🎯</th></tr>
  ${rows.map((t, i) => `<tr><td>${i + 1}</td><td><a href="#" data-team="${t.id}"><span class="teamtag" style="--c:${esc(t.color)}">${esc(t.name)}</span></a><br><span class="mute small">${esc(t.members.join(', '))}</span></td>
    ${t.rooms.map(r => !r ? '<td class="cell-none c">–</td>' : `<td class="${r.done ? 'cell-done' : 'cell-run'}">${r.done ? '✔ ' + fmtTime(r.secs) : `${r.solved}/${r.of}`}<br><span class="small">✗${r.errors} 💡${r.hints} ${r.sols ? '🏳️' + r.sols : ''}</span></td>`).join('')}
    <td class="mono"><b>${fmtTime(t.stats.total)}</b><br><span class="small mute">${fmtTime(t.stats.elapsed)} + ${fmtTime(t.stats.penalty)}</span></td><td class="c">${t.training.points}</td></tr>`).join('')}</table></div>
  <a class="btn alt" href="/api/t/class/${R.class.id}/export">CSV für Excel</a>`;
  app.querySelectorAll('[data-team]').forEach(a => a.onclick = e => { e.preventDefault(); openTeam(a.dataset.team); });
}
function tabPuzzles() {
  const R = A.report; const maxE = Math.max(1, ...R.puzzles.map(p => p.avgErrors || 0));
  $('#cb').innerHTML = `<p class="mute">Ø Fehler je Team, das das Rätsel erreicht hat. Rote Balken zeigen, welche Umrechnung schwerfällt.</p>
  <table class="grid"><tr><th>Raum</th><th>Rätsel (Thema)</th><th>Erreicht</th><th>Gelöst</th><th>Lösung gezeigt</th><th>Tipps</th><th>Ø Fehler</th></tr>
  ${R.puzzles.map(p => { const ex = p.topic; const w = p.avgErrors == null ? 0 : p.avgErrors / maxE * 100;
    return `<tr><td>${esc(roomName(p.room))}</td><td>${p.door ? '🚪 ' : ''}${esc(ex)}</td><td class="c">${p.reached}</td><td class="c">${p.solved}</td><td class="c">${p.sols}</td><td class="c">${p.hints}</td><td>${p.avgErrors ?? '–'}<div class="bar"><i style="width:${w}%;background:${w > 66 ? 'var(--red)' : w > 33 ? 'var(--orange)' : 'var(--green)'}"></i></div></td></tr>`; }).join('')}</table>`;
}
function tabStudents() {
  const R = A.report, cid = R.class.id;
  $('#cb').innerHTML = `<table class="grid"><tr><th>Name</th><th>Benutzername</th><th>Team</th><th>Selbst gelöst</th><th>Fehler</th><th></th></tr>
  ${R.students.map(s => `<tr><td>${esc(s.name)}</td><td class="mono">${esc(s.login)}${s.ldap ? ' <span class="pill">LLDAP</span>' : ''}</td><td>${esc(s.team)}</td><td class="c">${s.solved}</td><td class="c">${s.errors}</td>
    <td>${s.ldap ? '' : `<button class="btn ghost small" data-upw="${s.id}">Passwort</button>`}<button class="btn ghost small" data-ukick="${s.id}">Aus Team</button><button class="btn red small" data-udel="${s.id}">Löschen</button></td></tr>`).join('')}</table>`;
  const act = async (id, what, body) => { try { await api(`/class/${cid}/user/${id}/${what}`, body || {}); openClass(cid); } catch (e) { alert(e.message); } };
  app.querySelectorAll('[data-upw]').forEach(b => b.onclick = () => { const p = prompt('Neues Passwort (ab 4 Zeichen):'); if (p) act(b.dataset.upw, 'password', { password: p }); });
  app.querySelectorAll('[data-ukick]').forEach(b => b.onclick = () => act(b.dataset.ukick, 'kick'));
  app.querySelectorAll('[data-udel]').forEach(b => b.onclick = () => { if (confirm('Schüler endgültig löschen?')) act(b.dataset.udel, 'delete'); });
}
function tabSettings() {
  const c = A.report.class;
  $('#cb').innerHTML = `<div class="box"><h2>Freigabe</h2><p>Die Räume werden immer nacheinander gespielt. Hier legst du fest, bis zu welchem Raum die Klasse heute kommen darf.</p>
    <div class="row"><select id="mr" style="width:auto">${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === c.maxRoom ? 'selected' : ''}>bis Raum ${n}: ${esc(D.rooms_['r' + n].title)}</option>`).join('')}</select><button class="btn" id="mrs">Speichern</button></div><div id="sm"></div></div>
  <div class="box"><h2>Weitere Lehrkräfte</h2>${A.teachers.filter(t => t.id !== c.ownerId).map(t => `<label style="display:block"><input type="checkbox" style="width:auto" data-tid="${t.id}" ${c.teacherIds.includes(t.id) ? 'checked' : ''}> ${esc(t.name)}</label>`).join('') || '<p class="mute">Keine weiteren Lehrkräfte angelegt.</p>'}<button class="btn" id="tsv">Speichern</button></div>
  <div class="box"><h2>Klassencode</h2><button class="btn alt" id="nc">Neuen Code erzeugen</button></div>
  <div class="box"><h2>Klasse löschen</h2><p class="mute">Löscht alle Schülerkonten, Teams und Ergebnisse dieser Klasse.</p><button class="btn red" id="cdel">Klasse löschen</button></div>`;
  const go = async (p, b) => { try { await api(`/class/${c.id}/${p}`, b || {}); await openClass(c.id); } catch (e) { alert(e.message); } };
  $('#mrs').onclick = () => go('release', { maxRoom: Number($('#mr').value) });
  $('#tsv').onclick = () => go('teachers', { teacherIds: [...app.querySelectorAll('[data-tid]')].filter(x => x.checked).map(x => x.dataset.tid) });
  $('#nc').onclick = () => { if (confirm('Neuen Klassencode erzeugen? Der alte gilt dann nicht mehr.')) go('newcode'); };
  $('#cdel').onclick = async () => { if (confirm(`Klasse ${c.name} wirklich löschen?`)) { await api(`/class/${c.id}/delete`, {}); A.cls = null; render(); } };
}

// ---------- Team-Details ----------
async function openTeam(id) { try { A.team = await api(`/class/${A.cls}/team/${id}`); render(); } catch (e) { alert(e.message); } }
function renderTeam() {
  const T = A.team, t = T.team, cid = A.cls;
  app.innerHTML = head() + `<button class="btn ghost small" id="bk">◀ Zur Klasse</button>
  <div class="box"><h1><span class="teamtag" style="--c:${esc(t.color)}">${esc(t.name)}</span></h1><p>${esc(t.members.join(', '))} · Teamcode <b class="mono">${esc(t.code)}</b></p>
  <p>Räume ${t.stats.roomsDone}/6 · Zeit ${fmtTime(t.stats.elapsed)} + Strafzeit ${fmtTime(t.stats.penalty)} = <b>${fmtTime(t.stats.total)}</b> · Fehler ${t.stats.errors} · Training ${t.training.points} Punkte</p>
  <button class="btn alt small" id="rall">Alles zurücksetzen (neue Zahlen)</button> <button class="btn red small" id="tdel">Team löschen</button></div>
  ${T.rooms.map(r => `<div class="box"><div class="row" style="justify-content:space-between"><h2>${esc(roomName(r.id))}</h2>${r.stats ? `<span>${r.stats.done ? '✔ ' + fmtTime(r.stats.secs) : 'läuft'} <button class="btn ghost small" data-rr="${r.id}">Ab hier zurücksetzen</button></span>` : '<span class="mute">nicht begonnen</span>'}</div>
    <table class="grid"><tr><th>Rätsel</th><th>Lösung</th><th>Status</th><th>Fehler</th><th>Tipps</th><th>Von</th></tr>${r.puzzles.map(p => { const s = p.state || {}; const x = p.view.params || {};
      return `<tr><td>${p.door ? '🚪 ' : ''}<b>${esc(p.topic)}</b><br><span class="small">${esc(D.p[p.id](x, x.name ? D.colors[x.name] : ''))}</span>${p.view.type === 'choice' ? `<br><span class="small mono">${esc(p.view.options.join(' | '))}</span>` : ''}${p.view.type === 'order' ? `<br><span class="small mono">${esc(p.view.items.join(' | '))}</span>` : ''}</td><td class="sol mono">${esc(p.solution)}</td><td>${s.solShown ? '🏳️ Lösung gezeigt' : s.solved ? '✔ gelöst' : p.state ? 'offen' : '–'}</td><td class="c">${s.errors ?? ''}</td><td class="c">${s.hints ?? ''}</td><td>${esc(s.by || '')}</td></tr>`; }).join('')}</table></div>`).join('')}`;
  bindHead();
  $('#bk').onclick = () => { A.team = null; openClass(cid); };
  $('#rall').onclick = async () => { if (confirm('Fortschritt des Teams komplett löschen? Das Team bekommt neue Zahlen.')) { await api(`/class/${cid}/team/${t.id}/reset`, {}); openTeam(t.id); } };
  $('#tdel').onclick = async () => { if (confirm('Team löschen? Die Mitglieder bleiben als Schüler erhalten.')) { await api(`/class/${cid}/team/${t.id}/delete`, {}); A.team = null; openClass(cid); } };
  app.querySelectorAll('[data-rr]').forEach(b => b.onclick = async () => { if (confirm('Diesen und alle späteren Räume zurücksetzen?')) { await api(`/class/${cid}/team/${t.id}/reset`, { room: b.dataset.rr }); openTeam(t.id); } });
}

boot();
