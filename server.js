// รถไฟซ่า — เซิร์ฟเวอร์: โหมดไม่จำกัดแบบ free-for-all (ทุกคนอยู่โลกเดียวกัน คนจริงเข้ามาแทนบอท) + ออนไลน์ 2v2
// รัน:  npm install  แล้ว  npm start   (ค่าเริ่มต้นพอร์ต 3000 หรือกำหนดด้วยตัวแปร PORT)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { handleApi, tokenUser, addPlay, setServerPerf, isAdminName } = require('./accounts');
// ---------- 📈 ความลื่นฝั่งเซิร์ฟเวอร์ (14 พ.ย.): เวลาที่ใช้ต่อ tick + tick มาช้ากว่ากำหนดเท่าไหร่ + event loop สะดุด · ผู้ดูแลดูได้ในหน้า 🛡️ ----------
const { monitorEventLoopDelay } = require('perf_hooks');
const ELD = monitorEventLoopDelay({ resolution: 10 }); ELD.enable();
const SP = { buf: [], i: 0, lastT: 0, cpu0: process.cpuUsage(), cpuT0: Date.now(), hist: [] };   // buf: [ms ที่ใช้, ms ที่มาช้า] ล่าสุด 6000 tick (~5 นาที)
function spRec(dur, lag) { if (SP.buf.length < 6000) SP.buf.push([dur, lag]); else SP.buf[SP.i] = [dur, lag]; SP.i = (SP.i + 1) % 6000; }
function spSum() { const d = SP.buf.map(x => x[0]).sort((a, b) => a - b), l = SP.buf.map(x => x[1]).sort((a, b) => a - b), n = d.length, q = (a, x) => n ? +a[Math.min(n - 1, Math.floor(n * x))].toFixed(1) : 0;
  const c = process.cpuUsage(SP.cpu0), el = (Date.now() - SP.cpuT0) || 1;
  let bots = 0, pl = 0; for (const r of rooms.values()) { bots += r.bots ? r.bots.size : 0; pl += r.players.size; }
  return { ticks: n, tick: { avg: n ? +(d.reduce((a, b) => a + b, 0) / n).toFixed(2) : 0, p99: q(d, .99), max: q(d, 1) }, late: { p50: q(l, .5), p99: q(l, .99), max: q(l, 1), over50: l.filter(x => x > 50).length, over100: l.filter(x => x > 100).length },
    loop: { p99: +(ELD.percentile(99) / 1e6).toFixed(1), max: +(ELD.max / 1e6).toFixed(1) }, cpu: +((c.user + c.system) / 1000 / el * 100).toFixed(1), rss: Math.round(process.memoryUsage().rss / 1048576), rooms: rooms.size, bots, players: pl, up: Math.round(process.uptime()), hist: SP.hist.slice(-36) }; }
setInterval(() => { const s = spSum(); SP.hist.push({ t: Date.now(), cpu: s.cpu, tick: s.tick.p99, late: s.late.p99, max: s.late.max, loop: s.loop.max, pl: s.players }); if (SP.hist.length > 288) SP.hist.shift();   // ทุก 5 นาที เก็บไว้ 24 ชม.
  SP.cpu0 = process.cpuUsage(); SP.cpuT0 = Date.now(); ELD.reset(); }, 300000).unref();
setServerPerf(spSum);
const botsim = require('./botsim');
// กันเซิร์ฟเวอร์ล่มทั้งตัวเพราะ error จุดเดียว (12 พ.ย. 13:10 ล่มเพราะ farSpot) — log ไว้แล้วเล่นต่อ
process.on('uncaughtException', e => console.error('uncaught', e && e.stack || e));   // บอทรันบนเซิร์ฟเวอร์

const PORT = process.env.PORT || 3000;
const R2 = 2200, RF = 4370;  // รัศมีสนาม: 2v2 / free-for-all (ffa 3000→3800 เจ้าของสั่ง 11 พ.ย. · 3800→4370 (+15%, พื้นที่ ×1.32) เจ้าของสั่ง 13 พ.ย. 10:26 → ของ ×1.32 · 40 ขบวน)
const CFG = { vs: { R: R2, food: 700, white: 40, pu: 10, max: 4 }, ffa: { R: RF, food: 2960, white: 127, pu: 34, max: 40 } };
// 🏆 ห้องแข่งขัน (เจ้าของสั่ง 30 พ.ย.): ทุกคนสู้กัน = ไม่มีบอท · ห้องรอชนกันไม่ตาย · แอดมินกดเริ่ม · ตายแล้วไม่เกิดใหม่ (ดูคนอื่นแทน) · คนสุดท้ายที่รอดชนะ · วงหดบีบให้จบ
const CUP_R = +process.env.CUP_R || 3000, CUP_T = +process.env.CUP_SECS || 300, CUP_MIN = +process.env.CUP_MIN || .3, CUP_SPD = +process.env.CUP_SPD || 12;   // ไม่จับเวลา · เหลือ 2 คน = จับเวลา CUP_T วิ · วงหดตามจำนวนคนที่เหลือ (ช้า CUP_SPD px/วิ) ไม่ต่ำกว่า CUP_MIN
CFG.cup = { R: CUP_R, food: 1400, white: 70, pu: 16, max: 80 };   // ออนไลน์: โลกละ 40 คน (ขาดเติมบอท)
const DIFFS = ['easy', 'normal', 'hard'];
const MATCH = +process.env.MATCH_SECS || 300;   // วินาทีต่อแมตช์
const SHRINK = Math.min(120, Math.round(MATCH * .4));   // วงเริ่มหดเมื่อเหลือกี่วินาที
const TEAM_MAX = 2;
const PU_KEYS = ['magnet', 'x3', 'speed', 'freeze'];
const TICK = 1 / 20;   // ส่งสถานะ 20 ครั้ง/วินาที

// ---------- เวอร์ชัน + รีเซ็ตตอนอัปเดต (เจ้าของสั่ง 7 พ.ย. 19:13) ----------
// Render: deploy ใหม่พร้อม → สลับคนเข้าใหม่ไปเครื่องใหม่ → 60 วิต่อมาส่ง SIGTERM ให้เครื่องเก่า (+ รอได้อีก 30 วิ)
// เครื่องเก่าคอยถามที่อยู่สาธารณะว่าเวอร์ชันเปลี่ยนหรือยัง → เปลี่ยนแล้วส่ง reset{s:60} ให้ทุกคน (นับถอยหลังบนจอ ครบแล้วออกจากเกม + โหลดเวอร์ชันใหม่)
const VERSION = (process.env.RENDER_GIT_COMMIT || process.env.APP_VERSION || require('crypto').createHash('sha1').update(fs.readFileSync(path.join(__dirname, 'public', 'index.html'))).update(fs.readFileSync(__filename)).digest('hex')).slice(0, 10);
const RESET_SECS = +process.env.RESET_SECS || 60;
const SELF_URL = (process.env.SELF_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
const BOOT = Date.now();   // เวลาเปิดเครื่องนี้ · ใช้แยกว่าใครใหม่กว่า (10 พ.ย.: เครื่องใหม่เคยถามไปโดนเครื่องเก่าแล้วรีเซ็ตตัวเอง)
let resetAt = 0;   // เวลา (ms) ที่จะรีเซ็ต · 0 = ยังไม่รีเซ็ต
function startReset(secs, why) {
  if (resetAt) return; resetAt = Date.now() + secs * 1000; console.log(`reset countdown ${secs}s (${why})`);
  const msg = JSON.stringify({ t: 'reset', s: secs });
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(msg);
  // 2v2 ที่เล่นอยู่ → จบแมตช์ทันที ให้ทุกคนได้สรุปผล+รางวัลก่อนปิดเครื่อง (เจ้าของแจ้ง 12 พ.ย. 13:48 ว่าโดนเด้งออกไม่ได้อะไรเลย)
  for (const r of rooms.values()) if (!r.ffa && r.phase === 'play') { try { endMatch(r); } catch (e) { console.error('endMatch on reset', e); } }
  setTimeout(() => { console.log('reset: closing'); for (const ws of wss.clients) try { ws.close(4000, 'update'); } catch (e) {} setTimeout(() => process.exit(0), 1500).unref(); }, secs * 1000 + 3000);
}
function checkNewVersion() {
  if (resetAt || !SELF_URL) return;
  const req = (SELF_URL.startsWith('https') ? require('https') : http).get(SELF_URL + '/version?from=' + VERSION, { timeout: 4000 }, r => {
    let b = ''; r.on('data', d => b += d); r.on('end', () => { try { const j = JSON.parse(b), v = j.v; if (r.statusCode === 200 && v && v !== VERSION && +j.boot > BOOT) startReset(RESET_SECS, 'new version ' + v); } catch (e) {} });
  });
  req.on('error', () => {}); req.on('timeout', () => req.destroy());
}
if (SELF_URL) setInterval(checkNewVersion, +process.env.VERSION_POLL_MS || 5000).unref();
if (process.env.RENDER || process.env.GRACEFUL) process.on('SIGTERM', () => { if (!resetAt) startReset(Math.min(RESET_SECS, 25), 'SIGTERM'); });   // เฉพาะบน Render (ในเครื่อง pkill แล้วปิดทันที)   // ไม่ได้ตรวจเจอก่อน (เช่น รีสตาร์ท) → แจ้งเท่าที่เวลาเหลือ

// ---------- static files ----------
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/wsinfo') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ deflate: !!DEFLATE, ...WSZ, resume: RS })); }
  if (p === '/version') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ v: VERSION, boot: BOOT, reset: resetAt ? Math.max(0, Math.ceil((resetAt - Date.now()) / 1000)) : 0 })); }
  if (p === '/online') {   // 🌍 คนจริงที่กำลังเล่นแต่ละโหมด (ปุ่มเลือกโหมดในเกม)
    const n = { easy: 0, normal: 0, hard: 0 }; for (const r of rooms.values()) if (r.ffa && !r.cup) n[r.diff] = (n[r.diff] || 0) + r.players.size;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(n)); }
  if (p === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  // ย้ายเซิร์ฟเวอร์: ตั้ง env REDIRECT_TO=https://ที่อยู่ใหม่ แล้วลิงก์เก่าจะพาไปที่ใหม่เอง (เก็บ ?w=โค้ดโลก ไว้ด้วย)
  if (process.env.REDIRECT_TO) { res.writeHead(301, { Location: process.env.REDIRECT_TO.replace(/\/$/, '') + (req.url || '/') }); return res.end(); }
  if (p.startsWith('/api/')) return handleApi(req, res, p);
  if (p === '/') p = '/index.html';
  const file = path.join(PUBLIC, path.normalize(p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const html = path.extname(file) === '.html';
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', ...(html ? { 'Cache-Control': 'no-cache' } : {}) });
    res.end(html ? data.toString('utf8').replace(/__APP_VER__/g, VERSION) : data);
  });
});

// ---------- helpers ----------
const rooms = new Map();
let nextId = 1;
const rnd = (a, b) => a + Math.random() * (b - a);
const arena = room => room.cup === 'ffa' ? (room.phase === 'play' && room.ar ? room.ar : room.cfg.R)
  : !room.ffa && room.phase === 'play' && room.timeLeft < SHRINK ? room.cfg.R * (.3 + .7 * Math.max(0, room.timeLeft) / SHRINK) : room.cfg.R;
// พลอย/เพชรขาว: กระจุกกลางสนามมากกว่าขอบ (เจ้าของขอ) · r = u^0.8 → ครึ่งในของสนามได้ ~42% ของพลอย (เดิม 25%), ขอบนอก 20% ได้ ~24% (เดิม 36%)
const GEM_POW = 0.8;
function gemIn(room, m) { for (let i = 0; ; i++) { const a = Math.random() * Math.PI * 2, r = Math.pow(Math.random(), GEM_POW) * Math.max(50, arena(room) - m), x = Math.round(Math.cos(a) * r), y = Math.round(Math.sin(a) * r);
  if (!room.rocks || i > 8 || !botsim.rockHit(room, x, y, 40)) return [x, y]; } }   // Hard: พลอยไม่เกิดในหิน
function randIn(room, m) { for (let i = 0; ; i++) { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * Math.max(50, arena(room) - m), x = Math.round(Math.cos(a) * r), y = Math.round(Math.sin(a) * r);
  if (!room.rocks || i > 8 || !botsim.rockHit(room, x, y, 60)) return [x, y]; } }
function send(ws, o) { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }
function bcast(room, o, except) { const s = JSON.stringify(o); for (const p of room.players.values()) if (p.ws !== except && p.ws.readyState === 1) p.ws.send(s); }
const racers = room => [...room.players.values()].filter(p => !p.spec);   // คนที่แข่งจริง (ไม่นับคนดู/แอดมิน)
const clean = (s, n) => String(s || '').replace(/[<>&]/g, '').slice(0, n);

const DROP_TTL = 30;   // พลอยที่หล่นตอนตายอยู่ได้ 30 วินาที ถ้าไม่มีใครเก็บจะหายไป
// 💍📿 เครื่องประดับ (สีพลอย index 7/8/9) = พลอย 5 เม็ด — ต้องตรงกับ index.html
// 6% ของของที่เกิดเอง · รอบ ๆ เครื่องประดับ (JEWEL_CLEAR) ไม่มีพลอย · นับเป็นพลอย 5 เม็ดในเพดานจำนวนพลอย (foodWeight) → พลอยรวมน้อยลง
const JEWEL_V = 5, JEWEL_P = .06, JEWEL_CLEAR = 110;
const isJewel = f => f[4] >= 7;
const nearJewel = (room, x, y) => { for (const f of room.foods.values()) if (isJewel(f) && (f[1] - x) ** 2 + (f[2] - y) ** 2 < JEWEL_CLEAR * JEWEL_CLEAR) return true; return false; };
function foodWeight(room) { let n = 0; for (const f of room.foods.values()) n += isJewel(f) ? JEWEL_V : 1; return n; }
function newFood(room, x, y, v, ttl, gone) {
  let ci = (Math.random() * 7) | 0;
  if (x === undefined) {
    if (!v && Math.random() < JEWEL_P) { v = JEWEL_V; ci = 7 + ((Math.random() * 3) | 0); [x, y] = gemIn(room, 40);
      for (const f of room.foods.values()) if (!isJewel(f) && !room.exp.has(f[0]) && (f[1] - x) ** 2 + (f[2] - y) ** 2 < JEWEL_CLEAR * JEWEL_CLEAR) { room.foods.delete(f[0]); if (gone) gone.push(f[0]); } }   // เคลียร์พลอยรอบ ๆ
    else for (let k = 0; k < 6; k++) { [x, y] = gemIn(room, 40); if (!nearJewel(room, x, y)) break; } }
  const f = [room.nid++, Math.round(x), Math.round(y), Math.round((v || 1) * 100) / 100, ci];
  if (ttl) { f.push(ttl); room.exp.set(f[0], Date.now() + ttl * 1000); }
  room.foods.set(f[0], f); return f;
}
// ส่งอาหารให้คนที่เพิ่งเข้าห้อง: พลอยที่กำลังจะหายให้บอกเวลาที่เหลือจริง
const foodsNow = room => { const now = Date.now(); return [...room.foods.values()].map(f => f.length > 5 ? [f[0], f[1], f[2], f[3], f[4], Math.max(1, Math.round(((room.exp.get(f[0]) || now) - now) / 1000))] : f); };
function newWhite(room) { const [x, y] = gemIn(room, 60); const w = [room.nid++, x, y]; room.whites.set(w[0], w); return w; }
function newPu(room) { const [x, y] = randIn(room, 150); const p = [room.nid++, x, y, PU_KEYS[(Math.random() * PU_KEYS.length) | 0]]; room.pups.set(p[0], p); return p; }

function getRoom(code, ffa, diff, extra) {
  const key = (ffa ? 'F:' : 'V:') + code;
  let r = rooms.get(key);
  if (!r) {
    const cfg = extra && extra.cfg || (ffa ? CFG.ffa : CFG.vs);
    r = { key, code, ffa, diff: ffa && DIFFS.includes(diff) ? diff : 'normal', cfg, arena,   // arena = รัศมีวงตอนนี้ (หดใน 2v2) — botsim ใช้หลบขอบ/ปิดอุโมงค์ ต้องตรงกับที่ผู้เล่นเห็น
      players: new Map(), foods: new Map(), whites: new Map(), pups: new Map(), items: { tgs: null, gold: null },
      timers: { tgs: 30, gold: 50 }, phase: ffa ? 'play' : 'lobby', timeLeft: MATCH, nid: 1, bots: new Map(), exp: new Map(), ...(extra || {}) };
    if (ffa && r.diff === 'hard') r.rocks = botsim.buildRocks(cfg.R, code);   // 🪨 Hard: หินในสนาม (ชน = ตาย)
    for (let w = 0; w < cfg.food;) w += isJewel(newFood(r)) ? JEWEL_V : 1;
    for (let i = 0; i < cfg.white; i++) newWhite(r);
    for (let i = 0; i < cfg.pu; i++) newPu(r);
    rooms.set(key, r);
  }
  return r;
}
const pubPlayers = room => [...room.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, host: p.host, skin: p.skin, loco: p.loco, smoke: p.smoke, wag: p.wag, kfx: p.kfx, title: p.title, rk: p.rk, ready: !!p.ready, ...(p.spec ? { spec: 1 } : {}), ...(p.out ? { out: 1 } : {}) }));
const pubBots = room => [...room.bots.values()].map(b => b.info);
// บอททั้งหมดรันบนเซิร์ฟเวอร์ (botsim.js) — หัวหน้าห้องมีไว้กดเริ่มแมตช์ 2v2 เท่านั้น
function clearBots(room) { room.deadBots = 0; const had = room.bots.size; botsim.clear(room); if (had) bcast(room, { t: 'bclr' }); }
function setHost(room, p) { for (const q of room.players.values()) q.host = q === p; lobby(room); }
// ---------- ชวนผู้เล่น / พร้อม / นับถอยหลัง 2v2 (เจ้าของสั่ง 12 พ.ย. 13:11) ----------
// ผู้เล่นที่ชวนได้ = คนในโลกออนไลน์ (ffa) ทุกโลก + คนอยู่หน้าแรก/เล่นผจญภัยที่ต่อ ws แบบ idle ไว้ (หน้าแรกตั้งแต่ 12 พ.ย. 21:21)
// ประกาศคนเข้าโหมด Normal/Hard ให้ทุกคนที่ออนไลน์ (ทุกโลก + 2v2 + หน้าแรก) · คนในโลกเดียวกันได้ "เข้ามาในโลกนี้แล้ว" อยู่แล้ว → ไม่ส่งซ้ำ
// ชื่อเดียวกันประกาศได้ 1 ครั้ง/นาที (กันออก-เข้ารัว ๆ)
const GJ_CD = 60000, gjLast = new Map();
function announceJoin(me, room, ws) {
  const now = Date.now(), k = me.name.toLowerCase();
  if (now - (gjLast.get(k) || 0) < GJ_CD) return;
  if (gjLast.size > 1000) gjLast.clear(); gjLast.set(k, now);
  // ประกาศเฉพาะคนที่กำลังเล่นโหมดเดียวกัน (ทุกโลกของโหมดนั้น รวมโลกเดียวกัน) · หน้าแรก/โหมดอื่น/2v2 ไม่เห็น (เจ้าของสั่ง 14 พ.ย. 12:01)
  const msg = JSON.stringify({ t: 'gj', name: me.name, d: room.diff });
  for (const r of rooms.values()) if (r.ffa && !r.cup && r.diff === room.diff) for (const p of r.players.values()) if (p !== me && p.ws.readyState === 1) p.ws.send(msg);
}
const idle = new Map();   // ws → {name}
const VS_CD = +process.env.VS_CD_MS || 30000, INVITE_CD = 15000;
function availCount() { let n = idle.size; for (const r of rooms.values()) if (r.ffa && !r.cup) n += r.players.size; return n; }
function inviteTargets() { const out = []; for (const ws of idle.keys()) out.push(ws); for (const r of rooms.values()) if (r.ffa && !r.cup) for (const p of r.players.values()) out.push(p.ws); return out; }
const lobby = room => { if (!room.ffa) room.avail = availCount();
  bcast(room, { t: 'lobby', players: pubPlayers(room), phase: room.phase, avail: room.ffa ? 0 : room.avail, cd: room.cdAt ? Math.max(0, room.cdAt - Date.now()) : 0 }); };
function teamScore(room) {
  const sc = { A: { k: 0, l: 0 }, B: { k: 0, l: 0 } };
  for (const p of room.players.values()) { if (!sc[p.team]) continue; sc[p.team].k += p.kills; if (p.st && p.st.f & 4) sc[p.team].l += p.st.m; }
  if (!room.ffa) for (const b of room.bots.values()) { const t = sc[b.info.team]; if (!t) continue; t.k += b.kills || 0; if (b.st && b.st[5] & 4) t.l += b.st[4]; }   // 2v2: บอทที่เติมให้ทีมนับคะแนนด้วย
  return sc;
}

// ---------- match flow ----------
function startMatch(room) {
  clearBots(room); room.cdAt = null; for (const p of room.players.values()) { p.ready = false; p.inLobby = false; }
  room.phase = 'play'; room.timeLeft = MATCH; room.items = { tgs: null, gold: null }; room.timers = { tgs: 30, gold: 50 };
  const spawns = {}; const per = { A: 0, B: 0 };
  for (const p of room.players.values()) {
    flushAud(p); p.kills = 0; p.maxLen = 20; p.st = null; if (p.aud) p.aud.k0 = 0; if (p.spec) continue;
    const side = p.team === 'A' ? Math.PI : 0, a = side + (per[p.team]++ ? .5 : -.5);
    spawns[p.id] = [Math.round(Math.cos(a) * room.cfg.R * .55), Math.round(Math.sin(a) * room.cfg.R * .55), +(side + Math.PI).toFixed(2)];
  }
  bcast(room, { t: 'start', spawns, timeLeft: MATCH, players: pubPlayers(room) });
  bcast(room, { t: 'it', items: room.items });
}
function endMatch(room) {
  const sc = teamScore(room);
  // ผู้ชนะ = ทีมที่กำจัดได้มากกว่า (ตรงกับตัวเลขบนป้ายกลางจอ · เจ้าของเลือก 13 พ.ย.) · กำจัดเท่ากัน → ดูความยาวรวมของคนที่ยังมีชีวิต · เท่ากันอีก = เสมอ
  const A = sc.A.k, B = sc.B.k, lA = Math.floor(sc.A.l), lB = Math.floor(sc.B.l);
  let winner = A > B ? 'A' : B > A ? 'B' : lA > lB ? 'A' : lB > lA ? 'B' : 'draw';
  if (room.cup === 'bk' && winner === 'draw') winner = Math.random() < .5 ? 'A' : 'B';   // 🏆 สายแข่ง: เสมอเป๊ะ (กำจัด+ความยาวเท่ากัน) → จับฉลาก
  const ps = racers(room);
  for (const p of ps) if (p.aud) { p.aud.g++; flushAud(p); }   // 1 แมตช์ 2v2 = 1 เกม
  let mvp = null, mv = -1; for (const p of ps) { const v = p.kills * 100 + p.maxLen; if (v > mv) { mv = v; mvp = p.id; } }
  const bots = [...room.bots.values()].filter(b => b.info.team && (!b.dead || b.kills)).map(b => ({ id: b.info.id, name: b.info.name, team: b.info.team, kills: b.kills || 0, maxLen: b.maxLen || 20, bot: true }));
  for (const b of bots) { const v = b.kills * 100 + b.maxLen; if (v > mv) { mv = v; mvp = b.id; } }
  bcast(room, { t: 'end', winner, A, B, lA, lB, tie: A === B, mvp, ...(room.cup ? { cup: 1 } : {}),
    players: ps.map(p => ({ id: p.id, name: p.name, team: p.team, kills: p.kills, maxLen: p.maxLen })).concat(bots) });
  clearBots(room);
  if (room.cup === 'bk') { room.phase = 'done'; bkReport(room, winner); setTimeout(() => closeRoom(room), 90000).unref(); return; }
  room.phase = 'lobby'; room.timeLeft = MATCH; room.items = { tgs: null, gold: null }; room.cdAt = null; room.endAt = Date.now(); for (const p of room.players.values()) { p.ready = false; p.inLobby = false; }
  lobby(room);
}

// ---------- connections ----------
const FREE_ITEMS = process.env.TEST_FREE_ITEMS === '1';   // เทสต์เท่านั้น: ใช้ระเบิด/แช่แข็ง/ร่างทองได้โดยไม่ต้องเก็บของจริง
// บีบอัดข้อมูล (permessage-deflate): ข้อมูลต่อผู้เล่นลด ~65% (60 → 21 KB/วิ ที่ 30 คน) · ช้าลงไม่ถึง 3ms · เบราว์เซอร์ไม่รองรับ = ส่งแบบเดิมอัตโนมัติ
// ปิดได้ด้วย env WS_DEFLATE=0
const DEFLATE = process.env.WS_DEFLATE === '0' ? false : { threshold: 256, serverMaxWindowBits: 13, clientMaxWindowBits: 13, zlibDeflateOptions: { level: 3, memLevel: 7 } };
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024, perMessageDeflate: DEFLATE });
const WSZ = { offered: 0, negotiated: 0 };   // ตรวจว่าการบีบอัดใช้ได้จริงไหม (เปิดดู /wsinfo)
wss.on('connection', (ws, req) => {
  if (/permessage-deflate/.test(req.headers['sec-websocket-extensions'] || '')) WSZ.offered++;
  if (/permessage-deflate/.test(ws.extensions || '')) WSZ.negotiated++;
  let room = null, me = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!me) {
      if (m.t === 'idle') { idle.set(ws, { name: clean(m.name, 14) }); return; }   // เล่นผจญภัยอยู่ → รอรับคำชวน 2v2
      if (m.t !== 'join') { cupMsg(ws, m); return; }   // 🏆 หน้าห้องแข่งขัน / สายแข่ง 2v2 (ยังไม่ได้อยู่ในห้องเกม)
      idle.delete(ws);
      // 📶 ต่อกลับเข้าห้องเดิม (17 พ.ย.): เน็ตขาดช่วงแล้วเครื่องต่อใหม่ → ได้ขบวนเดิม id เดิม (เก็บไว้ RESUME_MS หลังหลุด)
      if (m.resume) {
        const r = rooms.get((m.mode === 'ffa' || m.mode === 'coop' || m.mode === 'cup' ? 'F:' : 'V:') + clean(m.room, 8).toUpperCase()), p = r && r.players.get(m.resume.id | 0);
        if (!p || !p.rkey || p.rkey !== String(m.resume.key || '')) { send(ws, { t: 'rsfail' }); return; }
        const old = p.ws; p.ws = ws; p.dcAt = 0; room = r; me = p; if (old && old !== ws) try { old.close(4002, 'resumed'); } catch (e) {}
        me.lastT = Date.now(); RS.ok++;
        send(ws, { t: 'welcome', resumed: 1, id: me.id, rkey: me.rkey, R: room.cfg.R, mode: room.ffa ? 'ffa' : 'vs', code: room.code, diff: room.diff, shrink: SHRINK, phase: room.phase, timeLeft: room.timeLeft, ...(room.cup === 'ffa' ? { ar: Math.round(arena(room)), fin: room.fin ? 1 : 0 } : {}), players: pubPlayers(room), ...cupWel(room, me),
          foods: foodsNow(room), whites: [...room.whites.values()], pups: [...room.pups.values()], items: room.items, bots: pubBots(room), rocks: room.rocks });
        if (resetAt) send(ws, { t: 'reset', s: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)) });
        return;
      }
      const ffa = m.mode === 'ffa' || m.mode === 'coop' || m.mode === 'cup', d = DIFFS.includes(m.diff) ? m.diff : 'normal';
      // 🏆 ห้องแข่ง ทุกคนสู้กัน: เข้าได้เฉพาะตอนแอดมินเปิดห้อง
      if (m.mode === 'cup' && !(EV.ffa && rooms.get(EV.ffa.key) === EV.ffa)) { send(ws, { t: 'err', msg: 'ห้องแข่งยังไม่เปิด รอแอดมินเปิดห้องก่อนนะ', cup: 1 }); return; }
      if (m.mode === 'cup') m.room = EV.ffa.code;   // 🌍 โลกออนไลน์ 3 โหมด easy/normal/hard (14 พ.ย.) · เข้าด้วยรหัสโลก = ใช้โหมดของโลกนั้น
      let code = clean(m.room, 8).toUpperCase().replace(/[^0-9A-Z]/g, '');
      if (ffa && !code) {   // จับคู่อัตโนมัติ: เข้าโลกที่ระดับความยากเดียวกันและยังไม่เต็ม ถ้าไม่มีก็เปิดโลกใหม่
        const open = [...rooms.values()].find(r => r.ffa && !r.cup && r.diff === d && r.players.size < r.cfg.max);
        if (open) code = open.code; else do code = d[0].toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(); while (rooms.has('F:' + code));
      }
      code = code || 'PUBLIC';
      const fresh = !rooms.has((ffa ? 'F:' : 'V:') + code);
      if (!ffa && (m.cupk || m.spec) && !rooms.has('V:' + code)) { send(ws, { t: 'err', msg: 'นัดแข่งนี้จบไปแล้ว', cup: 1 }); return; }
      room = getRoom(code, ffa, d);
      // 🏆 สายแข่ง 2v2: นัดนี้ต้องเป็นของเราเท่านั้น (ทีมกำหนดไว้แล้ว) · คนอื่นเข้าได้แค่ดู · ชื่อ = ชื่อพนักงานที่ยืนยันไว้
      let cupTeam = null, cupName = null, spec = !!m.spec && !!room.cup;
      if (room.cup === 'bk' && !spec) { const mb = EV.bk && EV.bk.byKey.get(String(m.cupk || '')), t = mb && room.expect.get(mb.mid);
        if (!t) { send(ws, { t: 'err', msg: 'นัดนี้ไม่ใช่ของคุณ — กด 👁 เพื่อดูการแข่งได้', cup: 1 }); room = null; return; }
        for (const q of [...room.players.values()]) if (q.mid === mb.mid && q.ws !== ws) { q.kicked = true; room.players.delete(q.id); try { q.ws.close(4003, 'dup'); } catch (e) {} bcast(room, { t: 'left', id: q.id }); }   // เครื่องเดิมค้างอยู่ → ใช้เครื่องใหม่
        cupTeam = t; cupName = mb.name; }
      if (!spec && (room.cup ? racers(room).length : room.players.size) >= room.cfg.max) { send(ws, { t: 'err', msg: `ห้องนี้เต็มแล้ว (${room.cfg.max} คน) ลองรหัสห้องอื่น` }); room = null; return; }
      const nA = [...room.players.values()].filter(p => p.team === 'A').length;
      me = { id: nextId++, ws, cz: !!m.cz, name: cupName || clean(m.name, 14) || 'ผู้เล่น', team: ffa || spec ? null : cupTeam || (nA <= room.players.size - nA ? 'A' : 'B'),
        host: room.players.size === 0, skin: Array.isArray(m.skin) ? m.skin.slice(0, 3).map(c => clean(c, 9)) : ['#ffd23f', '#ff8c42'],
        loco: clean(m.loco, 10), smoke: clean(m.smoke, 10), wag: clean(m.wag, 10), kfx: clean(m.kfx, 10), title: clean(m.title, 24), rk: Math.max(0, Math.min(30, m.rk | 0)), kills: 0, maxLen: 20, st: null, lastT: Date.now(), rkey: Math.random().toString(36).slice(2) + Date.now().toString(36) };
      room.players.set(me.id, me); me.easy = room.ffa && room.diff === 'easy' || !!room.cup;   // ห้องแข่งไม่นับเข้าการตรวจรางวัล
      if (room.cup) { me.host = false; me.spec = spec; me.out = room.cup === 'ffa' && room.phase === 'play' && !spec;   // เข้ามาตอนกำลังแข่ง = ดูอย่างเดียว
        if (cupTeam) me.mid = EV.bk.byKey.get(String(m.cupk)).mid; }
      me.inLobby = true;
      // บัญชีที่ล็อกอิน: เซิร์ฟเวอร์จดเวลาเล่น/เกม/กำจัดที่เห็นเอง ไว้ตรวจโกงตอนแจกรางวัล (accounts.js reviewOf)
      me.aud = { sec: 0, g: 0, k0: 0, ml: 0 }; if (m.tok) tokenUser(m.tok).then(l => { if (l && me) { me.acct = l; if (isAdminName(l)) { me.admin = true; if (room && room.cup) send(ws, { t: 'cupAdm', v: 1 }); } } }).catch(() => {});
      if (!ffa && room.phase === 'lobby') room.cdAt = null;   // มีคนเข้ามาใหม่ → นับ 30 วิใหม่ให้เขา
      send(ws, { t: 'welcome', id: me.id, rkey: me.rkey, R: room.cfg.R, mode: ffa ? 'ffa' : 'vs', code: room.code, diff: room.diff, shrink: SHRINK, phase: room.phase, timeLeft: room.timeLeft, ...(room.cup === 'ffa' ? { ar: Math.round(arena(room)), fin: room.fin ? 1 : 0 } : {}), players: pubPlayers(room), ...cupWel(room, me),
        foods: foodsNow(room), whites: [...room.whites.values()], pups: [...room.pups.values()], items: room.items, bots: pubBots(room), rocks: room.rocks });
      if (resetAt) send(ws, { t: 'reset', s: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)) });
      lobby(room);
      if (ffa && d !== 'easy' && !room.cup) announceJoin(me, room, ws);
      if (room.cup) cupPush();   // ใครเข้าโหมด Normal/Hard → ทุกคนที่ออนไลน์เห็น (14 พ.ย.)
      return;
    }
    if (me.ws !== ws) return;   // ต่อใหม่ไปแล้ว ไม่รับจากสายเก่า
    switch (m.t) {
      case 'team':
        if (room.ffa || room.phase !== 'lobby' || room.cup) break;
        { const want = m.k === 'A' || m.k === 'B' ? m.k : me.team === 'A' ? 'B' : 'A';
          if (want !== me.team && [...room.players.values()].filter(p => p.team === want).length < TEAM_MAX) { me.team = want; lobby(room); } }
        break;
      case 'start':
        if (!room.ffa && room.phase === 'lobby' && !room.cup) {
          const ps = [...room.players.values()];
          // คนเดียว = หัวหน้ากดเริ่มได้ · หลายคน = ต้องพร้อมทุกคนก่อน (ไม่งั้นรอนับถอยหลัง 30 วิ)
          if (resetAt) { send(ws, { t: 'err', msg: 'กำลังอัปเดตเวอร์ชันใหม่ เริ่มแมตช์ไม่ได้ รอสักครู่นะ' }); break; }
          if (ps.length === 1 ? me.host : ps.every(p => p.ready)) startMatch(room);   // คนไม่ครบ → เซิร์ฟเวอร์เติมบอทให้ทีมที่ขาด
        }
        break;
      case 'bye': me.bye = true; break;
      case 'cupStart': case 'cupStop': case 'cupClose': if (me.admin) cupMsg(ws, m, true); break;   // แอดมินกดจากในห้องแข่ง   // ออกเอง (กดออก/ปิดหน้า) → ปิดสายแล้วเอาออกทันที ไม่ต้องรอต่อกลับ
      case 'inlobby': me.inLobby = true; break;   // เปิดหน้าห้องแล้ว (ไม่ได้ค้างหน้าสรุปผล)
      case 'ready':
        if (!room.ffa && room.phase === 'lobby') { me.ready = !!m.v; lobby(room); }
        break;
      case 'invite': {
        if (room.ffa || room.cup || room.phase !== 'lobby' || room.players.size >= room.cfg.max) break;
        const now = Date.now(); if (now - (room.invT || 0) < INVITE_CD) { send(ws, { t: 'invd', n: 0, wait: Math.ceil((INVITE_CD - now + room.invT) / 1000) }); break; }
        room.invT = now; const msg = JSON.stringify({ t: 'inv', code: room.code, from: me.name, n: room.players.size }); let n = 0;
        for (const w of inviteTargets()) if (w !== ws && w.readyState === 1) { w.send(msg); n++; }
        send(ws, { t: 'invd', n }); break; }
      case 'st':
        { const now = Date.now(); if (me.st && (me.st.f & 4) && (room.ffa || room.phase === 'play')) me.aud.sec += Math.min(1000, now - me.lastT) / 1000; me.lastT = now; }
        me.st = { x: +m.x || 0, y: +m.y || 0, a: +m.a || 0, m: Math.min(5000, +m.m || 0), f: m.f | 0, ts: +m.ts || Date.now() };   // ts = เวลาของเครื่องผู้ส่ง ใช้ทำการเคลื่อนไหวให้ลื่น
        if (me.st.m > me.maxLen) me.maxLen = me.st.m; if (me.st.m > me.aud.ml) me.aud.ml = me.st.m;
        if (Array.isArray(m.eat) && m.eat.length) {
          const gone = [];
          for (const id of m.eat.slice(0, 200)) if (room.foods.delete(id)) { gone.push(id); room.exp.delete(id); }
          if (gone.length) bcast(room, { t: 'fr', f: gone }, ws);
        }
        break;
      case 'white': if (room.whites.delete(m.id)) bcast(room, { t: 'wr', id: m.id }, ws); break;
      case 'pu': { const pu = room.pups.get(m.id); if (room.pups.delete(m.id)) { bcast(room, { t: 'pr', id: m.id }, ws); if (pu && pu[3] === 'freeze') me.frz = (me.frz || 0) + 1; } break; }
      case 'item':
        if ((m.k === 'tgs' || m.k === 'gold') && room.items[m.k]) {
          room.items[m.k] = null; room.timers[m.k] = m.k === 'tgs' ? rnd(45, 75) : rnd(60, 90);
          if (m.k === 'tgs') me.bombs = Math.min(5, (me.bombs || 0) + 1); else me.goldUntil = Date.now() + 70000;   // กันโกง: ใช้ระเบิด/ร่างทองได้เฉพาะคนที่เก็บของจริง
          bcast(room, { t: 'it', items: room.items });
        }
        break;
      case 'die': {
        if (room.ffa && me.st && (me.st.f & 4)) me.aud.g++;
        if (me.st) me.st.f &= ~4;
        const killer = room.players.get(m.k), kb = !killer && room.bots.get(m.k);
        if (killer && (room.ffa || killer.team !== me.team)) killer.kills++;
        if (kb && kb.info.team !== me.team) kb.kills = (kb.kills || 0) + 1;
        bcast(room, { t: 'kill', v: me.id, k: killer ? killer.id : kb ? kb.info.id : null }, ws);
        dropFoods(room, m.drop, m.v, DROP_TTL);
        if (room.cup === 'ffa' && room.phase === 'play' && !me.out && !me.spec) { me.out = true; room.order.push(me.id); lobby(room); cupCheck(room); }
        break;
      }
      case 'drop': dropFoods(room, m.drop, m.v); break;
      case 'bomb': { if (!(me.bombs > 0) && !FREE_ITEMS) break; me.bombs--; const x = +m.x || 0, y = +m.y || 0; bcast(room, { t: 'bomb', by: me.id, x, y }, ws); botsim.onBomb(room, me, x, y); break; }
      case 'cut': { const x = +m.x || 0, y = +m.y || 0; if (m.v < 0 && !(me.goldUntil > Date.now()) && !FREE_ITEMS) break; if (m.v < 0) botsim.onCut(room, me, m.v, x, y); else bcast(room, { t: 'cut', by: me.id, v: m.v, x, y }, ws); break; }
      case 'frz': { if (!(me.frz > 0) && !FREE_ITEMS) break; me.frz--; const x = +m.x || 0, y = +m.y || 0; bcast(room, { t: 'frz', by: me.id, x, y }, ws); botsim.onFreeze(room, me, x, y); break; }
      case 'horn': { const now = Date.now(); const k = clean(m.k, 10); if (now - (me.hornT || 0) > (k === 'classic' ? 2000 : 7000)) { me.hornT = now; bcast(room, { t: 'horn', by: me.id, k, ...(m.x !== undefined ? { x: Math.round(+m.x || 0), y: Math.round(+m.y || 0) } : {}) }, ws); if (m.x !== undefined) botsim.onHorn(room, me, +m.x || 0, +m.y || 0, k); } break; }   // หวูดไล่บอท (ใช้ได้ทุก 8 วิ)
      // ---- ผลกับบอทบนเซิร์ฟเวอร์ ----
      case 'bhit': if (typeof m.id === 'number') botsim.onBossHit(room, me, m.id, m.d); break;
      // ---- คนชนคน: เครื่องเจ้าของลำตัวเห็นหัวผู้เล่นอื่นแตะลำตัวตัวเองบนจอ → ผู้เล่นนั้นตาย (ชดเชยดีเลย์ เหมือนบอท) ----
      // ตรวจว่าเป็นไปได้: ทั้งคู่ยังมีชีวิต, คนชนไม่ใช่ผี/อมตะ, ไม่ใช่ทีมเดียวกัน, หัวคนชนจริงอยู่ใกล้ลำตัวเรา ≤ 400px, กันซ้ำ 1.5 วิ
      case 'hitme': {
        const a = room.players.get(m.id), now = Date.now();
        if (!a || a === me || !a.st || !(a.st.f & 4) || (a.st.f & 48) || !me.st || !(me.st.f & 4) || (me.st.f & 32)) break;
        if (!room.ffa && a.team === me.team) break;
        if (now - (a.crashT || 0) < 1500) break;
        const b = me.body; let near = false;
        if (b) for (let i = 0; i < b.pts.length; i += 3) { const q = b.pts[i]; if ((q.x - a.st.x) ** 2 + (q.y - a.st.y) ** 2 < 260 * 260) { near = true; break; } }
        if (!near) break;
        a.crashT = now; send(a.ws, { t: 'crash', k: me.id }); break;
      }
    }
  });
  ws.on('pong', () => { ws.alive = true; });
  ws.on('close', () => {
    idle.delete(ws);
    if (!room || !me || me.kicked || me.ws !== ws) { if (me && !room) flushAud(me); return; }
    // ระหว่างเล่น: เก็บขบวนไว้ RESUME_MS เผื่อเน็ตขาดช่วงแล้วต่อกลับมา (เป็นผี ใครชนก็ไม่ตาย) · ครบเวลาแล้วค่อยออกจริง
    if (!me.bye && (room.ffa || room.phase === 'play')) { me.dcAt = Date.now(); if (me.st) me.st.f |= 32; RS.dc++; return; }
    dropPlayer(room, me);
  });
});
const RESUME_MS = +process.env.RESUME_MS || 15000, RS = { dc: 0, ok: 0, gone: 0 };
function dropPlayer(room, me) {
  if (me.st && (me.st.f & 4) && room.ffa) me.aud.g++;
  flushAud(me);
  if (room.players.get(me.id) !== me) return;
  room.players.delete(me.id);
  bcast(room, { t: 'left', id: me.id });
  if (room.cup === 'ffa' && room.phase === 'play' && !me.out && !me.spec) { me.out = true; room.order.push(me.id); cupCheck(room); }
  if (room.cup === 'bk' && room.phase !== 'done' && !racers(room).length && room.made && Date.now() - room.made > BK_WAIT) bkForfeit(room);
  if (room.cup) cupPush();
  if (!room.players.size) { if (!room.keep) rooms.delete(room.key); return; }
  if (me.host) setHost(room, room.players.values().next().value); else lobby(room);
}
setInterval(() => { const now = Date.now();
  for (const room of [...rooms.values()]) for (const p of [...room.players.values()]) if (p.dcAt && now - p.dcAt > RESUME_MS) { p.dcAt = 0; RS.gone++; dropPlayer(room, p); }
}, 1000).unref();
// สายที่ตายเงียบ (มือถือเปลี่ยนเน็ต/สัญญาณหาย ไม่มีใครส่ง close) → ping ทุก 10 วิ ไม่ตอบภายในรอบถัดไป = ตัดทิ้ง (แล้วเข้าช่วงรอต่อกลับ)
setInterval(() => { for (const ws of wss.clients) { if (ws.alive === false) { try { ws.terminate(); } catch (e) {} continue; } ws.alive = false; try { ws.ping(); } catch (e) {} } }, +process.env.PING_MS || 10000).unref();
// ส่งเวลาเล่น/เกม/กำจัดที่เซิร์ฟเวอร์เห็นให้ accounts.js (ทุก 60 วิ + ตอนออก) · kills นับจาก p.kills (เซิร์ฟเวอร์ตัดสิน: บอทชนเรา / คนตายแจ้งชื่อเรา)
function flushAud(p) { if (!p || !p.acct || !p.aud) return; const a = p.aud, k = Math.max(0, p.kills - a.k0);
  if (p.easy) { p.aud = { sec: 0, g: 0, k0: p.kills, ml: 0 }; return; }   // 🌍 Easy ไม่ได้รางวัล → ไม่นับเวลาเล่น/เกม/กำจัดเข้าการตรวจรางวัล
  addPlay(p.acct, { sec: a.sec, g: a.g, k, ml: a.ml }); p.aud = { sec: 0, g: 0, k0: p.kills, ml: 0 }; }
setInterval(() => { for (const r of rooms.values()) for (const p of r.players.values()) flushAud(p); }, 60000).unref();
function dropFoods(room, drop, v, ttl) {
  if (!Array.isArray(drop)) return;
  v = Math.max(.1, Math.min(20, +v || 1));
  const add = [];
  for (const d of drop.slice(0, 200)) if (Array.isArray(d)) add.push(newFood(room, +d[0] || 0, +d[1] || 0, v, ttl));
  if (add.length) bcast(room, { t: 'fa', f: add });
}

// ครบเวลานับถอยหลังแล้วใครไม่กดพร้อม → เชิญออกจากห้อง บอทเข้าแทน (เจ้าของสั่ง 12 พ.ย. 21:31) · คืน false ถ้าไม่เหลือใครในห้อง
function kickUnready(room) {
  const out = [...room.players.values()].filter(p => !p.ready);
  for (const p of out) {
    p.kicked = true; room.players.delete(p.id);
    try { p.ws.send(JSON.stringify({ t: 'kick', why: 'ready' })); } catch (e) {}
    try { p.ws.close(4001, 'not ready'); } catch (e) {}
    bcast(room, { t: 'left', id: p.id });
  }
  if (!room.players.size) { rooms.delete(room.key); return false; }
  if (out.some(p => p.host)) { const h = room.players.values().next().value; for (const q of room.players.values()) q.host = q === h; }
  return true;
}
// =====================================================================
//  🏆 ห้องแข่งขัน (เจ้าของสั่ง 30 พ.ย. 2026) — แอดมิน (ชื่อใน ADMINS) เปิด/ปิดห้อง กดเริ่ม/จับคู่
//  1) ⚔️ ทุกคนสู้กัน (EV.ffa): ห้องรอ = วิ่งเล่นได้ ชนกันไม่ตาย (ผี) → แอดมินกดเริ่ม → ตายแล้วไม่เกิดใหม่ (ดูคนที่เหลือ ◀ ▶) → คนสุดท้ายที่รอดชนะ
//     ไม่มีบอท · ไม่จับเวลา · วงหดช้า ๆ ตามจำนวนคนที่เหลือ (ต่ำสุด CUP_MIN) · เหลือ 2 คน = จับเวลา CUP_T วิ ครบแล้วคนยาวกว่าชนะ
//  2) 🤝 สายแข่ง 2v2 (EV.bk): พนักงานกดเข้ามารวมกัน → แอดมินกดจับคู่ (สุ่มทีมละ 2 · คนเศษได้บอทเป็นคู่) → ทุกคนเห็นว่าคู่กับใคร
//     → แอดมินกดเริ่ม → รอบละทุกนัดพร้อมกัน (ห้อง 2v2 แยกนัดละห้อง กติกา 2v2 เดิม ไม่มีนักล่ากลาง) → ผู้ชนะเจอกันจนได้แชมป์ · จำนวนทีมคี่ = ทีมสุดท้ายได้บาย
//  ทั้งสองแบบ: ไม่นับเหรียญ/แรงก์/สถิติ · ชื่อที่แสดง = ชื่อพนักงานที่กรอกและยืนยันตอนเข้า (ไม่ใช่ชื่อบัญชี)
// =====================================================================
const EV = { ffa: null, bk: null }, CUPWS = new Set();
const BK_WAIT = +process.env.BK_WAIT_MS || 20000;
const cupWel = (room, me) => room.cup ? { cup: room.cup, spec: me.spec ? 1 : 0, out: me.out ? 1 : 0, cupT: CUP_T, ...(me.admin ? { admin: 1 } : {}) } : {};
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
function cupView(ws) {
  const f = EV.ffa && rooms.get(EV.ffa.key) === EV.ffa ? EV.ffa : null, B = EV.bk, my = B && ws.cupKey ? B.byKey.get(ws.cupKey) : null;
  const rs = f ? racers(f) : [];
  return { t: 'cupSt', admin: !!ws.cupAdmin,
    ffa: f ? { open: 1, code: f.code, phase: f.phase, n: rs.length, alive: f.phase === 'play' ? rs.filter(p => !p.out).length : rs.length, last: f.last || null } : { open: 0 },
    bk: B ? { open: 1, phase: B.phase, cur: B.cur, champ: B.champ,
      members: [...B.members.values()].map(x => ({ mid: x.mid, name: x.name, on: !!(x.ws && x.ws.readyState === 1) })),
      teams: B.teams.map(t => ({ tid: t.tid, m: t.m })),
      rounds: B.rounds.map(r => r.map(x => ({ a: x.a, b: x.b, w: x.w, st: x.st, code: x.code }))),
      you: my ? my.mid : 0 } : { open: 0 } };
}
let cupPushT = null;
function cupPush() { if (cupPushT) return; cupPushT = setTimeout(() => { cupPushT = null; for (const ws of CUPWS) if (ws.readyState === 1) send(ws, cupView(ws)); else CUPWS.delete(ws); }, 60); }
function closeRoom(room) { if (rooms.get(room.key) !== room) return; for (const p of room.players.values()) { p.kicked = true; try { p.ws.close(4004, 'closed'); } catch (e) {} } rooms.delete(room.key); }
function cupMsg(ws, m, viaRoom) {
  if (m.t === 'cupHello') { if (!CUPWS.has(ws)) ws.on('close', () => { CUPWS.delete(ws); cupPush(); }); CUPWS.add(ws); ws.cupKey = clean(m.ckey, 40);
    const B = EV.bk, mb = B && B.byKey.get(ws.cupKey); if (mb) mb.ws = ws;
    if (m.tok) tokenUser(m.tok).then(l => { ws.cupAdmin = isAdminName(l); send(ws, cupView(ws)); }).catch(() => send(ws, cupView(ws))); else send(ws, cupView(ws));
    cupPush(); return; }
  const admin = viaRoom || ws.cupAdmin, B = EV.bk;
  switch (m.t) {
    case 'bkJoin': { if (!B || B.phase !== 'gather' || !ws.cupKey) { send(ws, { t: 'cupErr', msg: B ? 'จับคู่ไปแล้ว เข้าร่วมไม่ทันรอบนี้ — กด 👁 ดูการแข่งได้' : 'สายแข่ง 2v2 ยังไม่เปิด' }); return; }
      const name = clean(m.name, 14).trim(); if (name.length < 1) return;
      let mb = B.byKey.get(ws.cupKey); if (!mb) { mb = { mid: B.nid++, key: ws.cupKey }; B.byKey.set(mb.key, mb); B.members.set(mb.mid, mb); }
      mb.name = name; mb.ws = ws; cupPush(); return; }
    case 'bkLeave': { const mb = B && B.byKey.get(ws.cupKey); if (mb && B.phase === 'gather') { B.byKey.delete(mb.key); B.members.delete(mb.mid); cupPush(); } return; }
  }
  if (!admin) return;   // ↓ แอดมินเท่านั้น
  switch (m.t) {
    case 'cupOpen':
      if (m.k === 'ffa' && !(EV.ffa && rooms.get(EV.ffa.key) === EV.ffa)) { let code; do code = 'CUP' + Math.random().toString(36).slice(2, 4).toUpperCase(); while (rooms.has('F:' + code));
        EV.ffa = getRoom(code, true, 'normal', { cfg: CFG.cup, cup: 'ffa', noBots: true, keep: true, phase: 'wait', timeLeft: CUP_T, order: [] }); }
      if (m.k === 'bk' && !EV.bk) EV.bk = { phase: 'gather', members: new Map(), byKey: new Map(), nid: 1, teams: [], rounds: [], cur: -1, champ: null };
      break;
    case 'cupClose':
      if (m.k === 'ffa' && EV.ffa) { const r = EV.ffa; EV.ffa = null; bcast(r, { t: 'cupClosed' }); setTimeout(() => closeRoom(r), 300); }
      if (m.k === 'bk' && EV.bk) { for (const ws2 of CUPWS) send(ws2, { t: 'cupClosed', k: 'bk' }); EV.bk = null; }
      break;
    case 'cupStart': {   // ⚔️ ทุกคนสู้กัน: เริ่มแข่ง (ต้องมีคนแข่ง ≥ 2)
      const r = EV.ffa; if (!r || r.phase !== 'wait') break; const cs = racers(r);
      if (cs.length < 2) { send(ws, { t: 'cupErr', msg: 'ต้องมีผู้เข้าแข่งอย่างน้อย 2 คน' }); break; }
      r.phase = 'play'; r.timeLeft = CUP_T; r.ar = r.cfg.R; r.n0 = cs.length; r.fin = false; r.order = []; r.last = null; r.items = { tgs: null, gold: null }; r.timers = { tgs: 30, gold: 50 };
      const spawns = {}, n = cs.length; shuffle(cs).forEach((p, i) => { const a = i / n * Math.PI * 2; spawns[p.id] = [Math.round(Math.cos(a) * r.cfg.R * .62), Math.round(Math.sin(a) * r.cfg.R * .62), +(a + Math.PI).toFixed(2)]; p.out = false; p.kills = 0; p.maxLen = 20; });
      bcast(r, { t: 'start', spawns, timeLeft: CUP_T, players: pubPlayers(r), cup: 1 }); bcast(r, { t: 'it', items: r.items }); break; }
    case 'cupStop': if (EV.ffa && EV.ffa.phase === 'play') cupFinish(EV.ffa); break;   // แอดมินหยุดรอบนี้ → คนยาวสุดในคนที่รอดชนะ
    case 'bkPair': {   // จับคู่ (หรือจับใหม่) — ทุกคนเห็นว่าคู่กับใครก่อน แล้วแอดมินค่อยกดเริ่ม
      if (!B || (B.phase !== 'gather' && B.phase !== 'paired')) break; const ms = shuffle([...B.members.keys()]);
      if (ms.length < 3) { send(ws, { t: 'cupErr', msg: 'ต้องมีอย่างน้อย 3 คน (2 ทีม) ถึงจะจับคู่ได้' }); break; }
      B.teams = []; for (let i = 0; i < ms.length; i += 2) B.teams.push({ tid: B.teams.length + 1, m: [ms[i], ms[i + 1] || 0] });   // 0 = บอทเป็นคู่ (คนเศษ)
      B.rounds = [bkRound(B.teams.map(t => t.tid))]; B.cur = -1; B.phase = 'paired'; B.champ = null; break; }
    case 'bkUnpair': if (B && B.phase === 'paired') { B.teams = []; B.rounds = []; B.phase = 'gather'; } break;
    case 'bkStart': {   // เริ่มรอบแรก / รอบถัดไป
      if (!B) break;
      if (B.phase === 'paired') { B.cur = 0; bkLaunch(B); }
      else if (B.phase === 'between') { const win = B.rounds[B.cur].map(x => x.w); B.rounds.push(bkRound(win)); B.cur++; bkLaunch(B); }
      break; }
    case 'bkKick': if (B && B.phase === 'gather') { const mb = B.members.get(m.mid | 0); if (mb) { B.members.delete(mb.mid); B.byKey.delete(mb.key); } } break;
    default: return;
  }
  cupPush();
}
const bkRound = tids => { const r = []; for (let i = 0; i < tids.length; i += 2) r.push({ a: tids[i], b: tids[i + 1] || null, w: tids[i + 1] ? null : tids[i], st: tids[i + 1] ? 'wait' : 'bye', code: null }); return r; };
function bkLaunch(B) {   // สร้างห้อง 2v2 ให้ทุกนัดของรอบนี้ แล้วเรียกคนของแต่ละนัดเข้าห้อง
  B.phase = 'round';
  for (const x of B.rounds[B.cur]) { if (x.st === 'bye') continue;
    let code; do code = 'K' + Math.random().toString(36).slice(2, 6).toUpperCase(); while (rooms.has('V:' + code));
    const ta = B.teams[x.a - 1], tb = B.teams[x.b - 1], expect = new Map();
    for (const mid of ta.m) if (mid) expect.set(mid, 'A'); for (const mid of tb.m) if (mid) expect.set(mid, 'B');
    getRoom(code, false, 'normal', { cup: 'bk', bkm: x, expect, made: Date.now(), keep: true }); x.code = code; x.st = 'ready';
    for (const mid of expect.keys()) { const mb = B.members.get(mid); if (mb && mb.ws) send(mb.ws, { t: 'bkGo', code }); } }
  bkCheck(B);
}
function bkReport(room, winner) { const x = room.bkm, B = EV.bk; if (!x || x.w) return; x.w = winner === 'B' ? x.b : x.a; x.st = 'done'; if (B && B.rounds[B.cur] && B.rounds[B.cur].includes(x)) bkCheck(B); cupPush(); }
function bkForfeit(room) {   // นัดที่ไม่มีใครมาเลย / ทุกคนหลุด → ตัดสินจากคะแนนตอนนี้ (ไม่มี = จับฉลาก)
  if (room.phase === 'done') return; const sc = teamScore(room), w = sc.A.k !== sc.B.k ? (sc.A.k > sc.B.k ? 'A' : 'B') : Math.random() < .5 ? 'A' : 'B';
  room.phase = 'done'; clearBots(room); bkReport(room, w); setTimeout(() => closeRoom(room), 5000).unref(); }
function bkCheck(B) { const r = B.rounds[B.cur]; if (!r || r.some(x => !x.w)) return;
  const win = r.map(x => x.w); if (win.length === 1) { B.champ = win[0]; B.phase = 'done'; } else B.phase = 'between'; }
function cupCheck(room) { const alive = racers(room).filter(p => !p.out); if (alive.length <= 1) cupFinish(room, alive[0]); cupPush(); }
function cupFinish(room, w) {   // จบรอบ ⚔️ ทุกคนสู้กัน → ประกาศผล แล้วกลับเป็นห้องรอ
  if (room.phase !== 'play') return;
  const cs = racers(room), alive = cs.filter(p => !p.out).sort((a, b) => ((b.st && b.st.m) || 0) - ((a.st && a.st.m) || 0));
  if (!w) w = alive[0] || null;
  const byId = new Map(cs.map(p => [p.id, p])), seq = [...alive, ...room.order.slice().reverse().map(id => byId.get(id)).filter(Boolean)];
  const rank = seq.map((p, i) => ({ id: p.id, name: p.name, kills: p.kills, len: Math.floor(p.maxLen), p: i + 1, alive: !p.out ? 1 : 0 }));
  room.last = { win: w ? w.name : null, n: cs.length, at: Date.now() };
  bcast(room, { t: 'cupEnd', win: w ? { id: w.id, name: w.name } : null, rank });
  room.phase = 'wait'; room.timeLeft = CUP_T; room.ar = 0; room.fin = false; room.order = []; room.items = { tgs: null, gold: null }; bcast(room, { t: 'it', items: room.items });
  for (const p of room.players.values()) p.out = false;
  lobby(room); cupPush();
}
// ---------- ห้อง 2v2 ที่รออยู่: นับถอยหลัง 30 วิเมื่อมีคนจริง ≥ 2 · อัปเดตจำนวนคนที่ชวนได้ ----------
setInterval(() => {
  const av = availCount(), now = Date.now();
  for (const room of rooms.values()) {
    if (room.ffa || room.phase !== 'lobby') continue;
    if (room.cup === 'bk') { const got = new Set(racers(room).map(p => p.mid));   // 🏆 นัดในสายแข่ง: เริ่มเองเมื่อคนของนัดนี้มาครบ หรือรอครบ BK_WAIT (คนที่ไม่มา = บอทเล่นแทน)
      if ([...room.expect.keys()].every(k => got.has(k)) || now - room.made > BK_WAIT) { if (got.size) { startMatch(room); room.bkm.st = 'play'; cupPush(); } else bkForfeit(room); }
      continue; }
    let ch = room.avail !== av;
    // นับถอยหลังเมื่อคนจริง ≥2 และทุกคนอยู่หน้าห้องแล้ว (ไม่ดึงคนที่ยังดูหน้าสรุปผลเข้าแมตช์ใหม่) หรือจบแมตช์ไปเกิน 45 วิ · ระหว่างอัปเดตไม่เริ่ม
    const inL = [...room.players.values()].every(p => p.inLobby) || now - (room.endAt || 0) > 45000;
    if (room.players.size >= 2 && inL && !resetAt) { if (!room.cdAt) { room.cdAt = now + VS_CD; ch = true; } else if (now >= room.cdAt) { if (kickUnready(room)) startMatch(room); continue; } }
    else if (room.cdAt) { room.cdAt = null; ch = true; }
    if (ch) lobby(room);
  }
}, 500);

// ---------- game loop ----------
setInterval(() => {
  const t0 = performance.now(), lag = SP.lastT ? Math.max(0, t0 - SP.lastT - TICK * 1000) : 0; SP.lastT = t0;
  for (const room of rooms.values()) {
    if (room.phase !== 'play' && room.phase !== 'wait') continue;   // wait = ห้องแข่งรอแอดมินกดเริ่ม (วิ่งเล่นได้ ชนกันไม่ตาย)
    if (!room.ffa) room.timeLeft -= TICK;
    if (room.cup === 'ffa' && room.phase === 'play') {   // ไม่จับเวลา จนเหลือ 2 คน → จับเวลา CUP_T วิ · วงค่อย ๆ หดตามจำนวนคนที่เหลือ
      const al = racers(room).filter(p => !p.out).length, R = room.cfg.R;
      if (al <= 2 && !room.fin) { room.fin = true; room.timeLeft = CUP_T; }
      if (room.fin) room.timeLeft -= TICK;
      const tg = R * (CUP_MIN + (1 - CUP_MIN) * Math.max(0, al - 2) / Math.max(1, (room.n0 || 2) - 2));
      room.ar = Math.max(tg, (room.ar || R) - CUP_SPD * TICK);
    }
    // พลอยจากการตายที่หมดเวลา → ลบทิ้ง
    if (room.exp.size) { const now = Date.now(), gone = [];
      for (const [id, t] of room.exp) if (t <= now) { room.exp.delete(id); if (room.foods.delete(id)) gone.push(id); }
      if (gone.length) bcast(room, { t: 'fr', f: gone }); }
    // top up world
    const fa = [], cfg = room.cfg;
    const fgone = []; let fw = foodWeight(room);
    for (let i = 0; i < 10 && fw < cfg.food; i++) { const f = newFood(room, undefined, undefined, undefined, undefined, fgone); fa.push(f); fw += isJewel(f) ? JEWEL_V : 1; }
    if (fgone.length) bcast(room, { t: 'fr', f: fgone });
    if (fa.length) bcast(room, { t: 'fa', f: fa });
    if (room.whites.size < cfg.white && Math.random() < .1) bcast(room, { t: 'wa', w: [newWhite(room)] });
    if (room.pups.size < cfg.pu && Math.random() < .03) bcast(room, { t: 'pa', p: [newPu(room)] });
    for (const k of ['tgs', 'gold']) {
      if (!room.items[k] && room.phase === 'play') { room.timers[k] -= TICK; if (room.timers[k] <= 0) { room.items[k] = randIn(room, 300); bcast(room, { t: 'it', items: room.items }); } }
    }
    // บอท: คิด + ขยับ + ชน + กิน บนเซิร์ฟเวอร์
    try { botsim.step(room, TICK, bcast, dropFoods); } catch (e) { console.error('botsim error in room', room.key, e && e.stack || e); }   // บอทพังห้องเดียว ไม่ให้ล่มทั้งเซิร์ฟเวอร์
    // states
    // ส่งแบบย่อ (cz) ให้เครื่องที่รองรับ: เวลาเป็นส่วนต่างจาก T, id บอทสั้นลง (−(1e8+k) → −(k+1)) · Render ตัด permessage-deflate ทิ้ง เลยย่อเองแทน
    const p = [], pc = [], T = Date.now(), tl = +room.timeLeft.toFixed(2), sc = teamScore(room), cx = room.cup === 'ffa' && room.phase === 'play' ? { ar: Math.round(room.ar), fin: room.fin ? 1 : 0 } : null;
    for (const pl of room.players.values()) if (pl.st) { const s = pl.st; p.push([pl.id, s.x, s.y, s.a, s.m, s.f, s.ts]); pc.push([pl.id, s.x, s.y, +(+s.a).toFixed(2), s.m, s.f, s.ts - T]); }
    for (const b of room.bots.values()) if (b.st && b.alive) { p.push(b.st); const r = [b.st[0] + 1e8 - 1, b.st[1], b.st[2], b.st[3], b.st[4], b.st[5], b.st[6] - T]; if (b.st.length > 7) r.push(b.st[7]); pc.push(r); }
    let sL = null, sC = null;
    for (const pl of room.players.values()) if (pl.ws.readyState === 1) pl.ws.send(pl.cz ? (sC || (sC = JSON.stringify({ t: 's', p: pc, T, tl, sc, ...cx }))) : (sL || (sL = JSON.stringify({ t: 's', p, tl, sc, ...cx }))));
    if (!room.ffa && room.timeLeft <= 0) endMatch(room);
    if (room.cup === 'ffa' && room.phase === 'play' && room.fin && room.timeLeft <= 0) cupFinish(room);
  }
  spRec(performance.now() - t0, lag);
}, TICK * 1000);

server.listen(PORT, () => console.log(`รถไฟซ่า server running → http://localhost:${PORT}`));
