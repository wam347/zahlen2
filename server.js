// Zahlen-Escape 2 (Repo wam347/zahlen2, eigene Benutzerkonten) – Escape-Game „Marios Pizzeria“ zu Zahlensystemen (dezimal, binär, hexadezimal).
// Node.js ohne externe Abhängigkeiten. Aufbau wie Projekt Mario (wam347/kundenprojekt).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const G = require('./rooms');

const PORT = process.env.PORT || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'lehrer';
const PUBLIC = path.join(__dirname, 'public');
// Zentrale Anmeldung über LLDAP (Repo wam347/login); leer oder "aus" = nur lokale Konten
const LLDAP_URL = /^(aus|off|none)$/i.test(process.env.LLDAP_URL || '') ? '' : String(process.env.LLDAP_URL || '').replace(/\/+$/, '');
const LLDAP_GROUP = String(process.env.LLDAP_GROUP || 'lehrer').trim();
const LLDAP_ADMIN_GROUP = String(process.env.LLDAP_ADMIN_GROUP || '').trim();
// Registrierung mit Klassencode: ohne LLDAP an; mit LLDAP nur, wenn REGISTRIERUNG=an
const REGISTER = process.env.REGISTRIERUNG ? /^(an|ja|on|true|1)$/i.test(process.env.REGISTRIERUNG) : !LLDAP_URL;

// Strafzeiten in Sekunden
const PEN = { error: 20, hint1: 30, hint2: 60, solution: 180 };

// ---------- Datenhaltung ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { classes: [], users: [], teams: [], teachers: [], sessions: {} };
if (fs.existsSync(DB_FILE)) {
  try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); }
  catch (e) { console.error('db.json defekt, Sicherung angelegt', e); fs.copyFileSync(DB_FILE, DB_FILE + '.broken-' + Date.now()); }
}
let saveTimer = null, dirtySince = 0;
function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!dirtySince) return;
  dirtySince = 0;
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
function save() {
  if (!dirtySince) dirtySince = Date.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, Date.now() - dirtySince > 1000 ? 0 : 150);
}
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { flush(); } finally { process.exit(0); } });

const id = () => crypto.randomBytes(8).toString('hex');
const code = (n = 6) => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < n; i++) s += a[crypto.randomInt(a.length)]; return s; };
function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) { return { salt, hash: crypto.scryptSync(pw, salt, 32).toString('hex') }; }
function checkPw(pw, u) { const h = crypto.scryptSync(pw, u.salt, 32); return crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex')); }
const norm = s => String(s || '').trim().toLowerCase();
function seedOf(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

// ---------- LLDAP ----------
async function lldapLogin(username, password) {
  const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
  let r;
  try { r = await post(`${LLDAP_URL}/auth/simple/login`, { username, password }); }
  catch (e) { console.warn('LLDAP nicht erreichbar:', e.message); return { ok: false, reason: 'offline' }; }
  if (r.status >= 500) return { ok: false, reason: 'offline' };
  if (!r.ok) return { ok: false, reason: 'denied' };
  try {
    const { token } = await r.json();
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    let u = null;
    try {
      const g = await post(`${LLDAP_URL}/api/graphql`, { query: 'query($id:String!){user(userId:$id){displayName firstName lastName}}', variables: { id: claims.user } }, { Authorization: `Bearer ${token}` });
      u = (await g.json())?.data?.user || null;
    } catch { /* Name darf fehlen */ }
    const name = String(u?.displayName || [u?.firstName, u?.lastName].filter(Boolean).join(' ') || claims.user).trim();
    const parts = name.split(/\s+/);
    const first = String(u?.firstName || parts[0] || claims.user).trim().slice(0, 40);
    const last = String(u?.lastName || (parts.length > 1 ? parts.slice(1).join(' ') : '') || String(claims.user).split('.')[1] || '?').trim().slice(0, 40);
    return { ok: true, user: String(claims.user).toLowerCase(), groups: Array.isArray(claims.groups) ? claims.groups : [], name: name.slice(0, 60), first, last };
  } catch (e) { console.warn('LLDAP-Antwort unlesbar:', e.message); return { ok: false, reason: 'offline' }; }
}
const unusablePw = () => hashPw(crypto.randomBytes(24).toString('hex'));
const squash = x => norm(x).replace(/\s+/g, '');
function classForGroups(groups) {
  const wanted = new Set(groups.map(squash));
  return db.classes.filter(c => wanted.has(squash(c.name))).sort((a, b) => String(b.year).localeCompare(String(a.year)) || (b.created || 0) - (a.created || 0))[0] || null;
}
const fails = new Map();
function tooManyFails(key) { const f = fails.get(key); if (!f) return false; if (Date.now() - f.since > 5 * 60000) { fails.delete(key); return false; } return f.n >= 5; }
function noteFail(key) { const f = fails.get(key) || { n: 0, since: Date.now() }; f.n++; fails.set(key, f); }

// Erstes Lehrer-Konto (Administrator)
if (!db.teachers.length) { db.teachers.push(Object.assign({ id: id(), name: 'Administrator', login: 'admin', admin: true, created: Date.now() }, hashPw(ADMIN_PASSWORD))); save(); }

// ---------- HTTP-Helfer ----------
function send(res, status, obj, headers = {}) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers));
  res.end(JSON.stringify(obj));
}
// Fehler mit Schlüssel, damit der Browser ihn in die gewählte Sprache übersetzt
const fail = (res, status, key, de) => send(res, status, { error: de, code: key });
function sendCsv(res, name, header, rows) {
  const cell = x => '"' + String(x ?? '').replace(/"/g, '""') + '"';
  const csv = '\ufeff' + [header.map(cell).join(';'), ...rows.map(r => r.map(cell).join(';'))].join('\r\n');
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name.replace(/[^\w.-]+/g, '_')}"` });
  res.end(csv);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 50000) { reject(new Error('zu groß')); req.destroy(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(e); } });
  });
}
function cookies(req) { const o = {}; (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1)); }); return o; }
function newSession(cookieName, payload) {
  const t = crypto.randomBytes(24).toString('hex');
  db.sessions[t] = Object.assign({ exp: Date.now() + 1000 * 60 * 60 * 24 * 60 }, payload); save();
  return { 'Set-Cookie': `${cookieName}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 60}` };
}
function sessionOf(req, cookieName) { const t = cookies(req)[cookieName]; const s = t && db.sessions[t]; return !s || s.exp < Date.now() ? null : s; }
function endSession(req, res, cookieName) { const t = cookies(req)[cookieName]; if (t) { delete db.sessions[t]; save(); } return send(res, 200, { ok: true }, { 'Set-Cookie': `${cookieName}=; Path=/; Max-Age=0` }); }

// Klasse für alle, die sich ohne Klassencode registrieren
function openClass() {
  let c = db.classes.find(x => x.open);
  if (!c) { const admin = db.teachers.find(t => t.admin) || db.teachers[0]; c = { id: id(), name: 'Offen (ohne Klassencode)', year: 'alle', code: code(), ownerId: admin.id, teacherIds: [], maxRoom: 6, created: Date.now(), open: true }; db.classes.push(c); save(); }
  return c;
}
// ---------- Spiellogik ----------
const userName = u => `${u.first} ${u.last.charAt(0)}.`;
const teamOf = u => u && db.teams.find(t => t.id === u.teamId);
const members = tm => db.users.filter(u => u.teamId === tm.id);
const roomById = rid => G.ROOMS.find(r => r.id === rid);
const puzzleOf = (team, pid) => G.build(pid, seedOf(team.id + ':' + pid + ':' + (team.round || 0)));
const roomState = (team, rid) => { team.rooms = team.rooms || {}; return (team.rooms[rid] = team.rooms[rid] || { puzzles: {} }); };
const pState = (team, rid, pid) => { const r = roomState(team, rid); return (r.puzzles[pid] = r.puzzles[pid] || { errors: 0, hints: 0 }); };
const bump = team => { team.v = (team.v || 0) + 1; save(); };
const maxRoomOf = cls => Math.min(6, Math.max(1, Number(cls && cls.maxRoom) || 6));

function roomAccess(team, cls, room) {
  if (room.nr > maxRoomOf(cls)) return { ok: false, lock: 'notReleased' };
  const prev = G.ROOMS[room.nr - 2];
  if (prev && !(team.rooms && team.rooms[prev.id] && team.rooms[prev.id].doneAt)) return { ok: false, lock: 'prevRoom' };
  return { ok: true };
}
function stats(team) {
  let errors = 0, hints1 = 0, hints2 = 0, sols = 0, solved = 0, roomsDone = 0, last = 0;
  for (const room of G.ROOMS) {
    const rs = team.rooms && team.rooms[room.id]; if (!rs) continue;
    if (rs.doneAt) { roomsDone++; last = Math.max(last, rs.doneAt); }
    for (const ps of Object.values(rs.puzzles)) { errors += ps.errors; if (ps.hints >= 1) hints1++; if (ps.hints >= 2) hints2++; if (ps.solShown) sols++; if (ps.solved) solved++; }
  }
  const finished = roomsDone === G.ROOMS.length;
  const elapsed = team.startedAt ? Math.round(((finished ? last : Date.now()) - team.startedAt) / 1000) : 0;
  const penalty = errors * PEN.error + hints1 * PEN.hint1 + hints2 * PEN.hint2 + sols * PEN.solution;
  return { errors, hints1, hints2, sols, solved, roomsDone, finished, elapsed, penalty, total: elapsed + penalty, startedAt: team.startedAt || null };
}
function roomStats(team, rid) {
  const rs = team.rooms && team.rooms[rid]; if (!rs) return null;
  let errors = 0, hints = 0, sols = 0, solved = 0;
  for (const ps of Object.values(rs.puzzles)) { errors += ps.errors; hints += ps.hints; if (ps.solShown) sols++; if (ps.solved) solved++; }
  return { started: rs.startedAt || null, done: rs.doneAt || null, secs: rs.doneAt && rs.startedAt ? Math.round((rs.doneAt - rs.startedAt) / 1000) : null, errors, hints, sols, solved, of: roomById(rid).puzzles.length };
}
function teamView(team) {
  return { id: team.id, name: team.name, color: team.color, code: team.code, members: members(team).map(userName), stats: stats(team), training: trainingStats(team) };
}
function ranking(classId) {
  return db.teams.filter(t => t.classId === classId).map(t => ({ team: t.name, color: t.color, ...stats(t), training: trainingStats(t).points }))
    .sort((a, b) => b.roomsDone - a.roomsDone || (a.finished && b.finished ? a.total - b.total : b.solved - a.solved) || a.total - b.total);
}
// Ansicht eines Raums für das Team (ohne Lösungen)
function roomView(team, room) {
  const rs = roomState(team, room.id);
  const others = room.puzzles.filter(pid => !G.P[pid].door);
  const allOthers = others.every(pid => rs.puzzles[pid] && rs.puzzles[pid].solved);
  return {
    id: room.id, nr: room.nr, done: !!rs.doneAt, startedAt: rs.startedAt || null, doneAt: rs.doneAt || null,
    puzzles: room.puzzles.map(pid => {
      const b = puzzleOf(team, pid); const ps = rs.puzzles[pid] || { errors: 0, hints: 0 };
      const out = { id: pid, door: b.door, view: b.view, locked: b.door && !allOthers, solved: !!ps.solved, by: ps.by || null, errors: ps.errors, hints: ps.hints, solShown: !!ps.solShown, last: ps.last || null };
      if (ps.hints >= 2) out.partial = G.partialHint(b.sol, b.view);
      if (ps.solved) out.solution = G.solText(b.sol);
      return out;
    })
  };
}

// ---------- Endlos-Training ----------
const trainingOf = team => (team.training = team.training || { points: 0, count: 0, correct: 0, current: null });
function trainingStats(team) { const tr = trainingOf(team); return { points: tr.points, count: tr.count, correct: tr.correct }; }
function trainingTask(team) {
  const tr = trainingOf(team);
  if (!tr.current) { const pid = G.TRAINABLE[crypto.randomInt(G.TRAINABLE.length)]; tr.current = { pid, seed: crypto.randomInt(1, 2 ** 31), tries: 0 }; save(); }
  return { cur: tr.current, b: G.build(tr.current.pid, tr.current.seed) };
}

// ---------- Auswertung für Lehrkräfte ----------
function classInfo(c) {
  const owner = db.teachers.find(t => t.id === c.ownerId);
  return { id: c.id, name: c.name, year: c.year, code: c.code, owner: owner ? owner.name : '?', ownerId: c.ownerId, teacherIds: c.teacherIds || [],
    teachers: (c.teacherIds || []).map(tid => (db.teachers.find(t => t.id === tid) || {}).name).filter(Boolean),
    users: db.users.filter(u => u.classId === c.id).length, teams: db.teams.filter(t => t.classId === c.id).length, maxRoom: maxRoomOf(c) };
}
function classReport(cls) {
  const teams = db.teams.filter(t => t.classId === cls.id);
  const users = db.users.filter(u => u.classId === cls.id);
  const matrix = teams.map(tm => ({ id: tm.id, name: tm.name, color: tm.color, code: tm.code, members: members(tm).map(u => `${u.first} ${u.last}`), stats: stats(tm), training: trainingStats(tm), rooms: G.ROOMS.map(r => roomStats(tm, r.id)) }));
  const puzzles = Object.values(G.P).map(p => {
    let reached = 0, solved = 0, errors = 0, hints = 0, sols = 0;
    for (const tm of teams) { const ps = tm.rooms && tm.rooms[p.room] && tm.rooms[p.room].puzzles[p.id]; if (!ps) continue; reached++; errors += ps.errors; hints += ps.hints; if (ps.solShown) sols++; else if (ps.solved) solved++; }
    return { id: p.id, room: p.room, topic: p.topic, door: !!p.door, reached, solved, errors, hints, sols, avgErrors: reached ? Math.round(errors / reached * 10) / 10 : null };
  });
  const students = users.map(u => {
    let solved = 0, errors = 0;
    for (const tm of teams) for (const rs of Object.values(tm.rooms || {})) for (const ps of Object.values(rs.puzzles)) { if (ps.byId === u.id && ps.solved && !ps.solShown) solved++; errors += (ps.errBy && ps.errBy[u.id]) || 0; }
    const tm = teamOf(u);
    return { id: u.id, name: `${u.first} ${u.last}`, login: u.display || u.login, ldap: !!u.ldap, team: tm ? tm.name : '–', solved, errors, created: u.created };
  });
  return { class: classInfo(cls), matrix, puzzles, students, ranking: ranking(cls.id), pen: PEN };
}
function resultRows(cls) {
  const rows = [];
  for (const tm of db.teams.filter(t => t.classId === cls.id)) {
    const st = stats(tm); const mem = members(tm).map(u => `${u.first} ${u.last}`).join(', ');
    for (const room of G.ROOMS) for (const pid of room.puzzles) {
      const ps = tm.rooms && tm.rooms[room.id] && tm.rooms[room.id].puzzles[pid];
      rows.push([tm.name, mem, room.nr, G.P[pid].topic, ps ? (ps.solShown ? 'Lösung angezeigt' : ps.solved ? 'gelöst' : 'offen') : '', ps ? ps.errors : '', ps ? ps.hints : '', ps && ps.by || '', ps && ps.at ? new Date(ps.at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }) : '', st.roomsDone, fmtTime(st.total)]);
    }
  }
  return rows;
}
const fmtTime = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function teamDetail(tm) {
  return { team: teamView(tm), rooms: G.ROOMS.map(room => ({ id: room.id, nr: room.nr, stats: roomStats(tm, room.id), puzzles: room.puzzles.map(pid => { const b = puzzleOf(tm, pid); const ps = (tm.rooms && tm.rooms[room.id] && tm.rooms[room.id].puzzles[pid]) || null; return { id: pid, topic: G.P[pid].topic, door: b.door, view: b.view, solution: G.solText(b.sol), state: ps }; }) })) };
}

// ---------- API: Lehrkräfte ----------
async function teacherApi(req, res, p, m) {
  if (p === '/t/login' && m === 'POST') {
    const b = await readBody(req);
    const login = norm(b.login), password = String(b.password || '');
    const key = 't|' + login + '|' + req.socket.remoteAddress;
    if (tooManyFails(key)) return send(res, 429, { error: 'Zu viele Fehlversuche. Bitte 5 Minuten warten.' });
    const bad = () => { noteFail(key); return send(res, 400, { error: 'Benutzername oder Passwort falsch.' }); };
    let t = db.teachers.find(x => x.login === login);
    if (LLDAP_URL && login !== 'admin') {
      const l = await lldapLogin(login, password);
      if (l.ok) {
        if (!l.groups.includes(LLDAP_GROUP)) return send(res, 403, { error: `Dein Konto ist nicht in der Gruppe „${LLDAP_GROUP}“.` });
        const isAdmin = LLDAP_ADMIN_GROUP ? l.groups.includes(LLDAP_ADMIN_GROUP) : null;
        if (!t) { t = Object.assign({ id: id(), name: l.name, login: l.user, admin: !!isAdmin, created: Date.now(), ldap: true }, unusablePw()); db.teachers.push(t); }
        else { Object.assign(t, unusablePw(), { ldap: true }); if (isAdmin !== null) t.admin = isAdmin; }
        fails.delete(key); save();
        return send(res, 200, { ok: true }, newSession('tsid', { teacherId: t.id }));
      }
      if (t && t.ldap) return l.reason === 'offline' ? send(res, 503, { error: 'LLDAP ist gerade nicht erreichbar.' }) : bad();
    }
    if (!t || t.ldap || !checkPw(password, t)) return bad();
    fails.delete(key);
    return send(res, 200, { ok: true }, newSession('tsid', { teacherId: t.id }));
  }
  if (p === '/t/logout' && m === 'POST') return endSession(req, res, 'tsid');
  const s = sessionOf(req, 'tsid');
  const me = s && db.teachers.find(t => t.id === s.teacherId);
  if (!me) return send(res, 401, { error: 'Bitte als Lehrkraft anmelden.' });
  const visible = c => me.admin || c.ownerId === me.id || (c.teacherIds || []).includes(me.id);
  const canDelete = c => me.admin || c.ownerId === me.id;
  const cleanTids = (list, ownerId) => [...new Set((Array.isArray(list) ? list : []).filter(tid => tid !== ownerId && db.teachers.some(t => t.id === tid)))];

  if (p === '/t/me') return send(res, 200, { id: me.id, name: me.name, login: me.login, admin: !!me.admin, ldap: !!me.ldap, register: REGISTER });
  if (p === '/t/password' && m === 'POST') {
    if (me.ldap) return send(res, 400, { error: 'Dein Passwort wird zentral verwaltet. Bitte in LLDAP ändern.' });
    const b = await readBody(req);
    if (!checkPw(String(b.old || ''), me)) return send(res, 400, { error: 'Altes Passwort stimmt nicht.' });
    if (String(b.new || '').length < 6) return send(res, 400, { error: 'Neues Passwort ab 6 Zeichen.' });
    Object.assign(me, hashPw(String(b.new))); save();
    return send(res, 200, { ok: true });
  }
  if (p === '/t/teachers' && m === 'GET') return send(res, 200, db.teachers.map(t => ({ id: t.id, name: t.name, login: me.admin ? t.login : undefined, admin: !!t.admin, ldap: !!t.ldap, classes: db.classes.filter(c => c.ownerId === t.id || (c.teacherIds || []).includes(t.id)).length })));
  if (p === '/t/teachers' && m === 'POST') {
    if (!me.admin) return send(res, 403, { error: 'Nur Administratoren legen Lehrkräfte an.' });
    const b = await readBody(req);
    const name = String(b.name || '').trim(), login = norm(b.login), pw = String(b.password || '');
    if (!name || login.length < 2 || pw.length < 6) return send(res, 400, { error: 'Name, Benutzername (ab 2) und Passwort (ab 6 Zeichen) angeben.' });
    if (db.teachers.some(t => t.login === login)) return send(res, 400, { error: 'Diesen Benutzernamen gibt es schon.' });
    db.teachers.push(Object.assign({ id: id(), name, login, admin: !!b.admin, created: Date.now() }, hashPw(pw))); save();
    return send(res, 200, { ok: true });
  }
  let mm = p.match(/^\/t\/teachers\/(\w+)\/(password|delete|admin)$/);
  if (mm && m === 'POST') {
    if (!me.admin) return send(res, 403, { error: 'Nur für Administratoren.' });
    const t = db.teachers.find(x => x.id === mm[1]); if (!t) return send(res, 404, { error: 'Lehrkraft nicht gefunden.' });
    const b = await readBody(req);
    if (mm[2] === 'password') { if (t.ldap) return send(res, 400, { error: 'Konto wird über LLDAP verwaltet.' }); if (String(b.password || '').length < 6) return send(res, 400, { error: 'Passwort ab 6 Zeichen.' }); Object.assign(t, hashPw(String(b.password))); }
    if (mm[2] === 'admin') { if (t.id === me.id) return send(res, 400, { error: 'Eigene Rechte nicht änderbar.' }); t.admin = !t.admin; }
    if (mm[2] === 'delete') {
      if (t.id === me.id) return send(res, 400, { error: 'Du kannst dich nicht selbst löschen.' });
      db.classes.forEach(c => { if (c.ownerId === t.id) c.ownerId = me.id; c.teacherIds = (c.teacherIds || []).filter(x => x !== t.id); });
      db.teachers = db.teachers.filter(x => x.id !== t.id);
      for (const [k, v] of Object.entries(db.sessions)) if (v.teacherId === t.id) delete db.sessions[k];
    }
    save(); return send(res, 200, { ok: true });
  }
  if (p === '/t/classes' && m === 'GET') return send(res, 200, db.classes.filter(visible).map(classInfo));
  if (p === '/t/classes' && m === 'POST') {
    const b = await readBody(req);
    const name = String(b.name || '').trim(), year = String(b.year || '').trim();
    if (!name || !/^\d{4}\/\d{4}$/.test(year)) return send(res, 400, { error: 'Klassenname und Schuljahr (z. B. 2026/2027) angeben.' });
    if (db.classes.some(c => norm(c.name) === norm(name) && c.year === year)) return send(res, 400, { error: 'Diese Klasse gibt es in dem Schuljahr schon.' });
    const c = { id: id(), name, year, code: code(), ownerId: me.id, teacherIds: cleanTids(b.teacherIds, me.id), maxRoom: 6, created: Date.now() }; db.classes.push(c); save();
    return send(res, 200, classInfo(c));
  }
  mm = p.match(/^\/t\/class\/(\w+)(?:\/(.+))?$/);
  if (!mm) return send(res, 404, { error: 'Unbekannte Anfrage.' });
  const cls = db.classes.find(c => c.id === mm[1]);
  if (!cls || !visible(cls)) return send(res, 404, { error: 'Klasse nicht gefunden.' });
  const sub = mm[2] || '';
  if (!sub && m === 'GET') return send(res, 200, classReport(cls));
  if (sub === 'teachers' && m === 'POST') { const b = await readBody(req); cls.teacherIds = cleanTids(b.teacherIds, cls.ownerId); if (!me.admin && cls.ownerId !== me.id && !cls.teacherIds.includes(me.id)) cls.teacherIds.push(me.id); save(); return send(res, 200, classInfo(cls)); }
  if (sub === 'release' && m === 'POST') { const b = await readBody(req); cls.maxRoom = Math.min(6, Math.max(1, Number(b.maxRoom) || 6)); save(); return send(res, 200, classInfo(cls)); }
  if (sub === 'newcode' && m === 'POST') { cls.code = code(); save(); return send(res, 200, classInfo(cls)); }
  if (sub === 'delete' && m === 'POST') {
    if (!canDelete(cls)) return send(res, 403, { error: 'Keine Berechtigung.' });
    db.teams = db.teams.filter(t => t.classId !== cls.id);
    const uIds = db.users.filter(u => u.classId === cls.id).map(u => u.id);
    db.users = db.users.filter(u => u.classId !== cls.id);
    for (const [k, v] of Object.entries(db.sessions)) if (uIds.includes(v.userId)) delete db.sessions[k];
    db.classes = db.classes.filter(c => c.id !== cls.id); save();
    return send(res, 200, { ok: true });
  }
  if (sub === 'export') return sendCsv(res, `zahlen-escape-${cls.name}.csv`, ['Team', 'Mitglieder', 'Raum', 'Rätsel', 'Status', 'Fehler', 'Tipps', 'Gelöst von', 'Zeitpunkt', 'Räume geschafft', 'Gesamtzeit inkl. Strafzeit'], resultRows(cls));
  let m2 = sub.match(/^team\/(\w+)(?:\/(reset|delete))?$/);
  if (m2) {
    const tm = db.teams.find(t => t.id === m2[1] && t.classId === cls.id); if (!tm) return send(res, 404, { error: 'Team nicht gefunden.' });
    if (!m2[2] && m === 'GET') return send(res, 200, teamDetail(tm));
    if (m2[2] === 'reset' && m === 'POST') {
      const b = await readBody(req);
      if (b.room && tm.rooms && tm.rooms[b.room]) { // einen Raum (und alle späteren) zurücksetzen
        const nr = roomById(b.room).nr; for (const r of G.ROOMS) if (r.nr >= nr) delete tm.rooms[r.id];
      } else { tm.rooms = {}; tm.startedAt = null; tm.round = (tm.round || 0) + 1; } // komplett neu, mit neuen Zahlen
      bump(tm); return send(res, 200, { ok: true });
    }
    if (m2[2] === 'delete' && m === 'POST') { db.users.forEach(u => { if (u.teamId === tm.id) u.teamId = null; }); db.teams = db.teams.filter(t => t.id !== tm.id); save(); return send(res, 200, { ok: true }); }
  }
  m2 = sub.match(/^user\/(\w+)\/(password|kick|delete)$/);
  if (m2 && m === 'POST') {
    const u = db.users.find(x => x.id === m2[1] && x.classId === cls.id); if (!u) return send(res, 404, { error: 'Schüler nicht gefunden.' });
    const b = await readBody(req);
    if (m2[2] === 'password') { if (u.ldap) return send(res, 400, { error: 'Konto wird über LLDAP verwaltet.' }); if (String(b.password || '').length < 4) return send(res, 400, { error: 'Passwort ab 4 Zeichen.' }); Object.assign(u, hashPw(String(b.password))); }
    if (m2[2] === 'kick') u.teamId = null;
    if (m2[2] === 'delete') { db.users = db.users.filter(x => x.id !== u.id); for (const [k, v] of Object.entries(db.sessions)) if (v.userId === u.id) delete db.sessions[k]; }
    save(); return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'Unbekannte Anfrage.' });
}

// ---------- API: Schüler ----------
async function api(req, res, url) {
  const p = url.pathname.replace(/^\/api/, '');
  const m = req.method;
  if (p.startsWith('/t/')) return teacherApi(req, res, p, m);
  const s = sessionOf(req, 'sid');
  const user = s && s.userId ? db.users.find(u => u.id === s.userId) : null;

  if (p === '/config') return send(res, 200, { register: REGISTER, ldap: !!LLDAP_URL, pen: PEN });
  if (p === '/register' && m === 'POST') {
    if (!REGISTER) return fail(res, 403, 'noRegister', 'Bitte mit deinem Schul-Benutzernamen anmelden.');
    const b = await readBody(req);
    const cc = String(b.classCode || '').trim().toUpperCase();
    const cls = cc ? db.classes.find(c => c.code === cc) : openClass();
    if (!cls) return fail(res, 400, 'badClass', 'Klassencode unbekannt.');
    const first = String(b.first || '').trim().slice(0, 30), last = String(b.last || '').trim().slice(0, 30), pw = String(b.password || '');
    const login = String(b.login || '').trim().slice(0, 40);
    if (!first || !last || login.length < 3 || pw.length < 4) return fail(res, 400, 'fillAll', 'Bitte alle Felder ausfüllen (Benutzername ab 3, Passwort ab 4 Zeichen).');
    if (db.users.some(u => u.login === norm(login))) return fail(res, 400, 'loginTaken', 'Dieser Benutzername ist schon vergeben.');
    const u = Object.assign({ id: id(), first, last, login: norm(login), display: login, classId: cls.id, teamId: null, created: Date.now() }, hashPw(pw));
    db.users.push(u); save();
    return send(res, 200, { ok: true, login }, newSession('sid', { userId: u.id }));
  }
  if (p === '/login' && m === 'POST') {
    const b = await readBody(req);
    const login = norm(b.login), password = String(b.password || '');
    const key = 's|' + login + '|' + req.socket.remoteAddress;
    if (tooManyFails(key)) return fail(res, 429, 'tooMany', 'Zu viele Fehlversuche. Bitte 5 Minuten warten.');
    const bad = () => { noteFail(key); return fail(res, 400, 'badLogin', 'Benutzername oder Passwort falsch.'); };
    let u = db.users.find(x => x.login === login);
    if (LLDAP_URL) {
      const l = await lldapLogin(login, password);
      if (l.ok) {
        const cls = classForGroups(l.groups);
        if (cls) {
          if (!u) { u = Object.assign({ id: id(), first: l.first, last: l.last, login: l.user, display: l.user, classId: cls.id, teamId: null, created: Date.now(), ldap: true }, unusablePw()); db.users.push(u); }
          else { if (u.classId !== cls.id) u.teamId = null; Object.assign(u, unusablePw(), { ldap: true, classId: cls.id }); }
          fails.delete(key); save();
          return send(res, 200, { ok: true }, newSession('sid', { userId: u.id }));
        }
        if (!u || u.ldap) return fail(res, 403, 'noClass', 'Dein Konto gehört zu keiner Klasse in diesem Spiel. Bitte die Lehrkraft fragen.');
      } else if (u && u.ldap) return l.reason === 'offline' ? fail(res, 503, 'offline', 'Die zentrale Anmeldung ist gerade nicht erreichbar.') : bad();
    }
    if (!u || u.ldap || !checkPw(password, u)) return bad();
    fails.delete(key);
    return send(res, 200, { ok: true }, newSession('sid', { userId: u.id }));
  }
  if (p === '/logout' && m === 'POST') return endSession(req, res, 'sid');
  if (!user) return fail(res, 401, 'login', 'Bitte anmelden.');
  const cls = db.classes.find(c => c.id === user.classId);
  let team = teamOf(user);

  if (p === '/me') return send(res, 200, {
    user: { name: userName(user), first: user.first, login: user.display || user.login, class: cls ? `${cls.name} (${cls.year})` : '' },
    team: team ? teamView(team) : null, v: team ? team.v || 0 : 0,
    rooms: G.ROOMS.map(r => { const a = team ? roomAccess(team, cls, r) : { ok: false, lock: 'noTeam' }; return { id: r.id, nr: r.nr, open: a.ok, lock: a.lock, stats: team ? roomStats(team, r.id) : null }; })
  });
  if (p === '/team/create' && m === 'POST') {
    if (team) return fail(res, 400, 'inTeam', 'Du bist schon in einem Team.');
    const b = await readBody(req);
    const name = String(b.name || '').trim().slice(0, 24);
    if (name.length < 3) return fail(res, 400, 'teamName', 'Teamname ab 3 Zeichen.');
    if (db.teams.some(t => t.classId === user.classId && norm(t.name) === norm(name))) return fail(res, 400, 'teamTaken', 'Diesen Teamnamen gibt es in der Klasse schon.');
    const color = /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#e63946';
    team = { id: id(), name, color, code: code(5), classId: user.classId, founderId: user.id, created: Date.now(), rooms: {}, chat: [], v: 1 };
    db.teams.push(team); user.teamId = team.id; save();
    return send(res, 200, teamView(team));
  }
  if (p === '/team/join' && m === 'POST') {
    if (team) return fail(res, 400, 'inTeam', 'Du bist schon in einem Team.');
    const b = await readBody(req);
    const t = db.teams.find(x => x.code === String(b.code || '').trim().toUpperCase() && x.classId === user.classId);
    if (!t) return fail(res, 400, 'teamCode', 'Teamcode in deiner Klasse nicht gefunden.');
    if (members(t).length >= 4) return fail(res, 400, 'teamFull', 'Das Team ist voll (max. 4).');
    user.teamId = t.id; bump(t);
    return send(res, 200, teamView(t));
  }
  if (p === '/team/leave' && m === 'POST') { if (team) { user.teamId = null; bump(team); } return send(res, 200, { ok: true }); }
  if (p === '/ranking') return send(res, 200, ranking(user.classId));
  if (!team) return fail(res, 400, 'noTeam', 'Bitte zuerst ein Team gründen oder beitreten.');

  // Synchronisation im Team: Versionszähler + neue Chatnachrichten
  if (p === '/sync') { const since = Number(url.searchParams.get('since')) || 0; return send(res, 200, { v: team.v || 0, chat: (team.chat || []).filter(c => c.ts > since), stats: stats(team) }); }
  if (p === '/chat' && m === 'POST') {
    const b = await readBody(req); const t = String(b.text || '').trim().slice(0, 300); if (!t) return send(res, 200, { ok: true });
    const now = Date.now(); if (user.lastChat && now - user.lastChat < 400) return send(res, 200, { ok: true }); user.lastChat = now;
    team.chat = team.chat || []; team.chat.push({ n: userName(user), uid: user.id, t, ts: now }); if (team.chat.length > 150) team.chat.shift(); save();
    return send(res, 200, { ok: true });
  }
  let mr = p.match(/^\/room\/(r[1-6])$/);
  if (mr && m === 'GET') {
    const room = roomById(mr[1]); const a = roomAccess(team, cls, room);
    if (!a.ok) return fail(res, 403, a.lock, 'Dieser Raum ist noch verschlossen.');
    const rs = roomState(team, room.id);
    if (!rs.startedAt) { rs.startedAt = Date.now(); if (!team.startedAt) team.startedAt = rs.startedAt; bump(team); }
    return send(res, 200, roomView(team, room));
  }
  if ((p === '/answer' || p === '/hint') && m === 'POST') {
    const b = await readBody(req); const pz = G.P[b.pid]; if (!pz) return fail(res, 404, 'unknown', 'Rätsel unbekannt.');
    const room = roomById(pz.room); if (!roomAccess(team, cls, room).ok) return fail(res, 403, 'prevRoom', 'Dieser Raum ist noch verschlossen.');
    const rs = roomState(team, room.id); const ps = pState(team, room.id, pz.id);
    if (pz.door && !room.puzzles.filter(x => !G.P[x].door).every(x => rs.puzzles[x] && rs.puzzles[x].solved)) return fail(res, 400, 'doorLocked', 'Erst alle anderen Rätsel im Raum lösen.');
    if (ps.solved) return send(res, 200, { ok: true, already: true, room: roomView(team, room) });
    const built = puzzleOf(team, pz.id);
    if (p === '/hint') {
      const level = Math.min(3, Math.max(1, Number(b.level) || 1));
      if (level <= 2) ps.hints = Math.max(ps.hints, level);
      else { ps.solShown = true; ps.solved = true; ps.by = userName(user); ps.byId = user.id; ps.at = Date.now(); }
    } else {
      const r = G.check(built.sol, b.answer);
      if (r.invalid) return send(res, 200, { ok: false, invalid: r.invalid });
      ps.last = { by: userName(user), ok: r.ok, at: Date.now() };
      if (r.ok) { ps.solved = true; ps.by = userName(user); ps.byId = user.id; ps.at = Date.now(); }
      else { ps.errors++; ps.errBy = ps.errBy || {}; ps.errBy[user.id] = (ps.errBy[user.id] || 0) + 1; }
      if (r.ok && pz.door) rs.doneAt = Date.now();
      bump(team);
      return send(res, 200, { ok: r.ok, partial: r.partial, roomDone: !!(r.ok && pz.door), finished: stats(team).finished, room: roomView(team, room) });
    }
    if (ps.solved && pz.door) rs.doneAt = Date.now();
    bump(team);
    return send(res, 200, { ok: true, room: roomView(team, room) });
  }
  // Endlos-Training (nach dem Ausbruch)
  if (p === '/training' && m === 'GET') {
    if (!stats(team).finished) return fail(res, 403, 'notFinished', 'Erst aus der Pizzeria ausbrechen.');
    const { cur, b } = trainingTask(team); return send(res, 200, { id: b.id, room: b.room, level: b.level, view: b.view, tries: cur.tries, stats: trainingStats(team) });
  }
  if (p === '/training/answer' && m === 'POST') {
    if (!stats(team).finished) return fail(res, 403, 'notFinished', 'Erst aus der Pizzeria ausbrechen.');
    const tr = trainingOf(team); const { cur, b } = trainingTask(team); const body = await readBody(req);
    const r = G.check(b.sol, body.answer); if (r.invalid) return send(res, 200, { ok: false, invalid: r.invalid });
    cur.tries++;
    if (r.ok) { const pts = Math.max(1, b.level * (cur.tries === 1 ? 2 : 1)); tr.points += pts; tr.count++; tr.correct += cur.tries === 1 ? 1 : 0; tr.current = null; bump(team); return send(res, 200, { ok: true, points: pts, stats: trainingStats(team) }); }
    if (cur.tries >= 3) { tr.count++; tr.current = null; bump(team); return send(res, 200, { ok: false, over: true, solution: G.solText(b.sol), stats: trainingStats(team) }); }
    save(); return send(res, 200, { ok: false, partial: r.partial, tries: cur.tries });
  }
  if (p === '/training/skip' && m === 'POST') { const tr = trainingOf(team); const { b } = trainingTask(team); tr.current = null; tr.count++; save(); return send(res, 200, { ok: true, solution: G.solText(b.sol) }); }
  return fail(res, 404, 'unknown', 'Unbekannte Anfrage.');
}

// ---------- Statische Dateien ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, url) {
  let f = decodeURIComponent(url.pathname);
  if (f === '/') f = '/index.html';
  if (f === '/admin' || f === '/lehrer') f = '/admin.html';
  const full = path.normalize(path.join(PUBLIC, f));
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Nicht gefunden'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    serveStatic(req, res, url);
  } catch (e) { console.error(e); send(res, 500, { error: 'Serverfehler: ' + e.message }); }
}).listen(PORT, () => console.log(`Zahlen-Escape läuft auf Port ${PORT}`));
