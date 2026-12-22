'use strict';
/* Copper Canyon Kart Cup — an original top-down kart racer.
   Eight karts, three laps, one dusty canyon circuit: drift to charge a
   boost, grab item crates (turbo / shield / slick), dodge the cacti and
   cross the line first. Canvas 2D, no assets, no network. */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720, TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
function fmtTime(s) {
  if (!isFinite(s) || s == null) return '--:--.-';
  const m = Math.floor(s / 60), sec = s - m * 60;
  return m + ':' + (sec < 10 ? '0' : '') + sec.toFixed(1);
}
/* Deterministic decoration RNG so every visit sees the same canyon. */
let seed = 20261223;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }

/* ---------- The circuit: a closed Catmull-Rom loop through the canyon ---------- */
const CONTROL = [
  [0, -980], [620, -900], [1050, -560], [980, -60], [1280, 380], [1020, 820],
  [430, 760], [180, 1080], [-420, 1040], [-760, 650], [-1180, 700], [-1420, 180],
  [-1120, -300], [-1280, -760], [-700, -1040], [-300, -760]
];
const SAMPLES = 960, ROAD_HALF = 118;
const track = [];
for (let i = 0; i < SAMPLES; i++) {
  const seg = Math.floor(i / SAMPLES * CONTROL.length), t = (i / SAMPLES * CONTROL.length) % 1;
  const p0 = CONTROL[(seg + CONTROL.length - 1) % CONTROL.length], p1 = CONTROL[seg % CONTROL.length];
  const p2 = CONTROL[(seg + 1) % CONTROL.length], p3 = CONTROL[(seg + 2) % CONTROL.length];
  const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  track.push({ x: cr(p0[0], p1[0], p2[0], p3[0]), y: cr(p0[1], p1[1], p2[1], p3[1]) });
}
let trackLength = 0;
for (let i = 0; i < SAMPLES; i++) {
  const a = track[i], b = track[(i + 1) % SAMPLES], p = track[(i + SAMPLES - 1) % SAMPLES];
  a.tx = b.x - p.x; a.ty = b.y - p.y;
  const m = Math.hypot(a.tx, a.ty) || 1; a.tx /= m; a.ty /= m;
  a.nx = -a.ty; a.ny = a.tx; a.angle = Math.atan2(a.ty, a.tx);
  a.seg = Math.hypot(b.x - a.x, b.y - a.y); trackLength += a.seg;
}
/* Curvature ahead, used by rivals to brake for corners. */
for (let i = 0; i < SAMPLES; i++) {
  let bend = 0;
  for (let k = 4; k < 42; k += 6) bend = Math.max(bend, Math.abs(angDiff(track[(i + k) % SAMPLES].angle, track[i].angle)));
  track[i].bend = bend;
}
function trackPoint(progress, lateral) {
  const wrapped = ((progress % 1) + 1) % 1;
  const f = wrapped * SAMPLES, i = Math.floor(f) % SAMPLES, j = (i + 1) % SAMPLES, t = f - Math.floor(f);
  const a = track[i], b = track[j];
  return {
    x: lerp(a.x, b.x, t) + lerp(a.nx, b.nx, t) * lateral,
    y: lerp(a.y, b.y, t) + lerp(a.ny, b.ny, t) * lateral,
    angle: a.angle + angDiff(b.angle, a.angle) * t, bend: a.bend, index: i
  };
}
function nearestOnTrack(x, y, hint) {
  let best = hint || 0, bestD = Infinity;
  for (let k = -70; k <= 70; k++) {
    const i = ((hint + k) % SAMPLES + SAMPLES) % SAMPLES, p = track[i];
    const d = dist2(x, y, p.x, p.y);
    if (d < bestD) { bestD = d; best = i; }
  }
  const p = track[best];
  const lateral = (x - p.x) * p.nx + (y - p.y) * p.ny;
  const along = (x - p.x) * p.tx + (y - p.y) * p.ty;
  return { index: best, lateral, progress: (best + clamp(along / Math.max(1, p.seg), -1, 1)) / SAMPLES, dist: Math.sqrt(bestD) };
}

/* ---------- Canyon dressing, kept clear of the racing surface ---------- */
const decor = [];
(function scatter() {
  const kinds = ['cactus', 'cactus', 'rock', 'shrub', 'bone', 'mesa', 'tent', 'barrel'];
  for (let n = 0; n < 900 && decor.length < 340; n++) {
    const x = -1900 + rnd() * 3800, y = -1500 + rnd() * 3100;
    let clear = true;
    for (let i = 0; i < SAMPLES; i += 8) if (dist2(x, y, track[i].x, track[i].y) < (ROAD_HALF + 95) ** 2) { clear = false; break; }
    if (clear) decor.push({ x, y, kind: kinds[Math.floor(rnd() * kinds.length)], s: 0.7 + rnd() * 0.9, r: rnd() * TAU, tone: rnd() });
  }
})();
const crowd = [];
for (let i = 0; i < 260; i++) crowd.push({ x: -260 + rnd() * 520, y: -1255 + rnd() * 95, c: ['#e4572e', '#f2c14e', '#4ea5d9', '#7bc950', '#f6f0e6', '#9b5de5'][i % 6], ph: rnd() * TAU });

/* ---------- Racers ---------- */
const RIVALS = [
  { name: 'Pilar', color: '#e4572e', dark: '#8f2f14', skill: 0.985 },
  { name: 'Bodhi', color: '#4ea5d9', dark: '#215d82', skill: 0.972 },
  { name: 'Sable', color: '#9b5de5', dark: '#542b87', skill: 0.961 },
  { name: 'Otto', color: '#7bc950', dark: '#3f7425', skill: 0.949 },
  { name: 'Marisol', color: '#f2c14e', dark: '#9a7114', skill: 0.938 },
  { name: 'Kaito', color: '#ef6f9c', dark: '#94304f', skill: 0.927 },
  { name: 'Wren', color: '#39c2a5', dark: '#176b58', skill: 0.915 }
];
const TOTAL_LAPS = 3;
let state = 'title'; // title | countdown | race | paused | finish
let karts = [], player = null, crates = [], slicks = [], particles = [], floaters = [];
let raceTime = 0, countdown = 0, lastBeep = 9, banner = '', bannerT = 0, shake = 0, cam = { x: 0, y: 0, zoom: 1 };
let finishOrder = [], playerPlace = 0, bestLap = null, shotMode = new URLSearchParams(location.search).get('shot');
const keys = {};
function makeKart(def, slot, isPlayer) {
  const row = Math.floor(slot / 2), col = slot % 2;
  const prog = -0.007 - row * 0.0115, lat = col === 0 ? -46 : 46;
  const p = trackPoint(prog, lat);
  return {
    name: def.name, color: def.color, dark: def.dark, skill: def.skill || 1, isPlayer: !!isPlayer,
    x: p.x, y: p.y, angle: p.angle, vx: 0, vy: 0, speed: 0, steerVis: 0,
    progress: prog, total: prog, lap: 1, index: p.index, lateral: lat, laneSeed: rnd() * TAU,
    item: null, shieldT: 0, boostT: 0, spinT: 0, drift: 0, drifting: false, driftDir: 0,
    finished: false, finishTime: 0, lapStart: 0, lastLap: null, offTrack: false, wheel: 0
  };
}
function resetRace() {
  seed = 20261223 + Math.floor(Math.random() * 1000);
  karts = [makeKart({ name: 'You', color: '#ffd23f', dark: '#9a7114' }, 7, true)];
  RIVALS.forEach((r, i) => karts.push(makeKart(r, i, false)));
  player = karts[0];
  crates = [];
  [0.09, 0.24, 0.41, 0.58, 0.74, 0.9].forEach((prog, gi) => {
    [-58, 0, 58].forEach((lat, k) => {
      const p = trackPoint(prog, lat);
      crates.push({ x: p.x, y: p.y, prog, lat, active: true, respawn: 0, ph: gi + k });
    });
  });
  slicks = []; particles = []; floaters = []; finishOrder = [];
  raceTime = 0; bestLap = null; playerPlace = 8; banner = ''; bannerT = 0; shake = 0;
  const p = trackPoint(player.progress, 0); cam.x = p.x; cam.y = p.y; cam.zoom = 1;
}
function showBanner(text, secs = 2.2) { banner = text; bannerT = secs; }
function addFloater(x, y, text, color = '#fff') { floaters.push({ x, y, text, color, t: 0 }); }
function burst(x, y, color, n = 14, speed = 160) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, v = speed * (0.3 + rnd() * 0.9);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.4 + rnd() * 0.5, color, r: 2 + rnd() * 4 });
  }
}

/* ---------- Items ---------- */
const ITEMS = {
  turbo: { label: 'TURBO', icon: '»', color: '#ff7b33' },
  shield: { label: 'SHIELD', icon: '◉', color: '#4ea5d9' },
  slick: { label: 'SLICK', icon: '●', color: '#333' }
};
function grantItem(kart) {
  const place = standings().indexOf(kart) + 1;
  const roll = Math.random();
  kart.item = place <= 2 ? (roll < 0.45 ? 'slick' : roll < 0.8 ? 'shield' : 'turbo')
    : place >= 6 ? (roll < 0.62 ? 'turbo' : roll < 0.85 ? 'shield' : 'slick')
    : (roll < 0.4 ? 'turbo' : roll < 0.72 ? 'shield' : 'slick');
  if (kart.isPlayer) { Sound.pickup(); addFloater(kart.x, kart.y - 44, ITEMS[kart.item].label + '!', ITEMS[kart.item].color); }
}
function useItem(kart) {
  if (!kart.item || kart.finished) return;
  const item = kart.item; kart.item = null;
  if (item === 'turbo') {
    kart.boostT = Math.max(kart.boostT, 1.5);
    burst(kart.x - Math.cos(kart.angle) * 26, kart.y - Math.sin(kart.angle) * 26, '#ff9f43', 22, 220);
    if (kart.isPlayer) Sound.boost();
  } else if (item === 'shield') {
    kart.shieldT = 7;
    if (kart.isPlayer) Sound.shield();
  } else {
    slicks.push({ x: kart.x - Math.cos(kart.angle) * 42, y: kart.y - Math.sin(kart.angle) * 42, t: 0, owner: kart });
    if (kart.isPlayer) addFloater(kart.x, kart.y - 40, 'Slick dropped!', '#222');
  }
}
function hitSlick(kart) {
  if (kart.shieldT > 0) { kart.shieldT = 0; burst(kart.x, kart.y, '#9fd8ff', 18, 180); if (kart.isPlayer) { Sound.shield(); addFloater(kart.x, kart.y - 44, 'Shield saved you!', '#9fd8ff'); } return; }
  kart.spinT = 1.15; kart.boostT = 0; kart.drift = 0;
  burst(kart.x, kart.y, '#2b2b2b', 16, 150);
  if (kart.isPlayer) { Sound.spin(); shake = Math.max(shake, 7); addFloater(kart.x, kart.y - 44, 'Spun out!', '#ff5a5a'); }
}

/* ---------- Standings & laps ---------- */
function standings() { return [...karts].sort((a, b) => (b.finished - a.finished) || (a.finished ? a.finishTime - b.finishTime : b.total - a.total)); }
function updateProgress(kart) {
  const near = nearestOnTrack(kart.x, kart.y, kart.index);
  kart.index = near.index; kart.lateral = near.lateral; kart.offTrack = Math.abs(near.lateral) > ROAD_HALF + 6;
  let delta = near.progress - kart.progress;
  if (delta < -0.5) delta += 1; if (delta > 0.5) delta -= 1;
  kart.total += delta; kart.progress = near.progress;
  const lapNow = clamp(Math.floor(kart.total) + 1, 1, TOTAL_LAPS + 1);
  if (lapNow > kart.lap && !kart.finished) {
    kart.lap = lapNow;
    const lapTime = raceTime - kart.lapStart; kart.lapStart = raceTime; kart.lastLap = lapTime;
    if (kart.isPlayer && raceTime > 5) {
      if (!bestLap || lapTime < bestLap) bestLap = lapTime;
      if (lapNow <= TOTAL_LAPS) { Sound.lap(); showBanner(lapNow === TOTAL_LAPS ? 'FINAL LAP!' : 'LAP ' + lapNow, 2); }
    }
  }
  if (!kart.finished && kart.total >= TOTAL_LAPS) {
    kart.finished = true; kart.finishTime = raceTime; finishOrder.push(kart);
    burst(kart.x, kart.y, kart.color, 40, 280);
    if (kart.isPlayer) {
      playerPlace = finishOrder.length; state = 'finish'; Sound.fanfare(); Sound.engine(0, false);
    }
  }
}

/* ---------- Driving ---------- */
function drivePlayer(dt) {
  const k = player;
  if (k.spinT > 0) {
    k.spinT -= dt; k.angle += dt * 11; k.vx *= Math.pow(0.12, dt); k.vy *= Math.pow(0.12, dt);
  } else {
    const up = keys.up ? 1 : 0, down = keys.down ? 1 : 0;
    const steer = (keys.left ? -1 : 0) + (keys.right ? 1 : 0);
    const fx = Math.cos(k.angle), fy = Math.sin(k.angle);
    const fwdSpeed = k.vx * fx + k.vy * fy;
    const wantDrift = keys.drift && steer !== 0 && Math.abs(fwdSpeed) > 210;
    if (wantDrift && !k.drifting) { k.drifting = true; k.driftDir = steer; k.drift = 0; }
    if (k.drifting && (!keys.drift || Math.abs(fwdSpeed) < 150)) {
      if (k.drift > 0.85) { k.boostT = Math.max(k.boostT, k.drift > 1.7 ? 1.25 : 0.75); Sound.boost(); addFloater(k.x, k.y - 44, k.drift > 1.7 ? 'SUPER BOOST!' : 'Boost!', '#ff9f43'); }
      k.drifting = false; k.drift = 0;
    }
    if (k.drifting) {
      const before = k.drift; k.drift += dt;
      if (before < 0.85 && k.drift >= 0.85) Sound.driftReady();
      if (Math.random() < 0.75) particles.push({ x: k.x - fx * 20, y: k.y - fy * 20, vx: -k.vx * 0.15 + (rnd() - .5) * 60, vy: -k.vy * 0.15 + (rnd() - .5) * 60, t: 0, life: .45, color: k.drift > 1.7 ? '#ff5ad2' : k.drift > 0.85 ? '#ffb03a' : '#d8c9a8', r: 3 + rnd() * 4 });
    }
    const steerAuthority = clamp(Math.abs(fwdSpeed) / 240, 0, 1) * (k.drifting ? 1.55 : 1);
    k.angle += steer * 2.25 * steerAuthority * dt * (fwdSpeed < -20 ? -1 : 1);
    k.steerVis = lerp(k.steerVis, steer, Math.min(1, dt * 12));
    const top = (k.offTrack ? 255 : 468) + (k.boostT > 0 ? 190 : 0);
    if (up) { const a = k.boostT > 0 ? 560 : 385; k.vx += fx * a * dt; k.vy += fy * a * dt; }
    if (k.boostT > 0) { k.vx += fx * 430 * dt; k.vy += fy * 430 * dt; if (Math.random() < .9) particles.push({ x: k.x - fx * 28, y: k.y - fy * 28, vx: -fx * 190, vy: -fy * 190, t: 0, life: .3, color: '#ffcf5a', r: 5 }); }
    if (down) {
      if (fwdSpeed > 30) { k.vx -= fx * 520 * dt; k.vy -= fy * 520 * dt; }
      else { k.vx -= fx * 240 * dt; k.vy -= fy * 240 * dt; }
    }
    /* Grip: kill sideways velocity, less while drifting so the kart slides. */
    const nfx = Math.cos(k.angle), nfy = Math.sin(k.angle);
    const f = k.vx * nfx + k.vy * nfy, s = -k.vx * nfy + k.vy * nfx;
    const grip = Math.pow(k.drifting ? 0.22 : 0.0015, dt);
    const drag = Math.pow(k.offTrack ? 0.32 : 0.62, dt);
    let nf = clamp(f * drag, -165, top), ns = s * grip;
    k.vx = nfx * nf - nfy * ns; k.vy = nfy * nf + nfx * ns;
    if (k.offTrack && Math.abs(f) > 160 && Math.random() < .6)
      particles.push({ x: k.x, y: k.y + 14, vx: (rnd() - .5) * 90, vy: (rnd() - .5) * 90, t: 0, life: .6, color: '#c98d4e', r: 4 + rnd() * 5 });
  }
  k.x += k.vx * dt; k.y += k.vy * dt;
  k.speed = Math.hypot(k.vx, k.vy); k.wheel += k.speed * dt * 0.09;
  k.boostT = Math.max(0, k.boostT - dt); k.shieldT = Math.max(0, k.shieldT - dt);
}
function driveRival(k, dt) {
  if (k.spinT > 0) { k.spinT -= dt; k.angle += dt * 10; k.speed *= Math.pow(0.1, dt); }
  else {
    const ahead = trackPoint(k.progress + 0.012, 0);
    const cornerTop = 528 - clamp(ahead.bend, 0, 1.15) * 198;
    const gap = player.total - k.total; // gentle rubber-banding keeps the pack honest
    const catchUp = clamp(gap * 520, -30, 58);
    let target = Math.min(508, cornerTop) * k.skill + catchUp + (k.boostT > 0 ? 175 : 0);
    if (k.finished) target = 300;
    k.speed = lerp(k.speed, target, Math.min(1, dt * (target > k.speed ? 1.7 : 2.6)));
    const lane = Math.sin(k.total * TAU * 2.2 + k.laneSeed) * 52;
    const goal = trackPoint(k.progress + 0.016 + k.speed * 0.000012, lane);
    const want = Math.atan2(goal.y - k.y, goal.x - k.x);
    k.angle += clamp(angDiff(want, k.angle), -2.5 * dt, 2.5 * dt);
    k.steerVis = clamp(angDiff(want, k.angle) * 2, -1, 1);
    if (!k.item && Math.random() < dt * 0.02) { /* rivals collect crates physically below */ }
    if (k.item && Math.random() < dt * (k.item === 'turbo' ? 0.55 : 0.3)) useItem(k);
    if (k.boostT > 0 && Math.random() < .8) particles.push({ x: k.x - Math.cos(k.angle) * 28, y: k.y - Math.sin(k.angle) * 28, vx: 0, vy: 0, t: 0, life: .3, color: '#ffcf5a', r: 5 });
  }
  k.vx = Math.cos(k.angle) * k.speed; k.vy = Math.sin(k.angle) * k.speed;
  k.x += k.vx * dt; k.y += k.vy * dt; k.wheel += k.speed * dt * 0.09;
  k.boostT = Math.max(0, k.boostT - dt); k.shieldT = Math.max(0, k.shieldT - dt);
}
function collideKarts() {
  for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
    const a = karts[i], b = karts[j], dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    if (d2 > 0.01 && d2 < 46 * 46) {
      const d = Math.sqrt(d2), push = (46 - d) / 2, ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
      const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
      if (rel < -60) {
        a.vx += ux * rel * 0.42; a.vy += uy * rel * 0.42;
        b.vx -= ux * rel * 0.42; b.vy -= uy * rel * 0.42;
        if (!a.isPlayer) a.speed = Math.hypot(a.vx, a.vy);
        if (!b.isPlayer) b.speed = Math.hypot(b.vx, b.vy);
        if (a.isPlayer || b.isPlayer) { Sound.thud(); shake = Math.max(shake, 4); }
        burst((a.x + b.x) / 2, (a.y + b.y) / 2, '#fff3c4', 7, 120);
      }
    }
  }
}
function updateRace(dt) {
  raceTime += dt;
  drivePlayer(dt);
  karts.forEach(k => { if (!k.isPlayer) driveRival(k, dt); });
  collideKarts();
  karts.forEach(updateProgress);
  playerPlace = standings().indexOf(player) + 1;
  for (const c of crates) {
    if (!c.active) { c.respawn -= dt; if (c.respawn <= 0) c.active = true; continue; }
    for (const k of karts) if (!k.item && dist2(k.x, k.y, c.x, c.y) < 40 * 40) { c.active = false; c.respawn = 6; grantItem(k); burst(c.x, c.y, '#ffd23f', 14, 170); break; }
  }
  for (let i = slicks.length - 1; i >= 0; i--) {
    const s = slicks[i]; s.t += dt;
    if (s.t > 22) { slicks.splice(i, 1); continue; }
    if (s.t > 0.7) for (const k of karts) {
      if (k !== s.owner && k.spinT <= 0 && dist2(k.x, k.y, s.x, s.y) < 34 * 34) { hitSlick(k); slicks.splice(i, 1); break; }
    }
  }
  Sound.engine(clamp(player.speed / 620, 0, 1), true);
  Sound.music(dt, true);
}
function updateFx(dt) {
  bannerT = Math.max(0, bannerT - dt); shake = Math.max(0, shake - dt * 22);
  for (let i = particles.length - 1; i >= 0; i--) { const p = particles[i]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .96; p.vy *= .96; if (p.t > p.life) particles.splice(i, 1); }
  for (let i = floaters.length - 1; i >= 0; i--) { const f = floaters[i]; f.t += dt; f.y -= dt * 42; if (f.t > 1.5) floaters.splice(i, 1); }
}

/* ---------- Drawing ---------- */
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color = '#fff', align = 'center', weight = 800) {
  ctx.font = weight + ' ' + size + 'px Verdana, Geneva, sans-serif';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(40,20,8,.55)'; ctx.fillText(str, x + 2, y + 3);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function drawGround() {
  const grad = ctx.createRadialGradient(cam.x, cam.y, 100, cam.x, cam.y, 1500);
  grad.addColorStop(0, '#e0aa63'); grad.addColorStop(0.55, '#d29a52'); grad.addColorStop(1, '#b97c3c');
  ctx.fillStyle = grad; ctx.fillRect(cam.x - 1100, cam.y - 750, 2200, 1500);
  ctx.fillStyle = 'rgba(146,90,42,.20)';
  for (let gx = Math.floor((cam.x - 1000) / 180); gx < (cam.x + 1000) / 180; gx++)
    for (let gy = Math.floor((cam.y - 650) / 180); gy < (cam.y + 650) / 180; gy++)
      if ((gx * 31 + gy * 17) % 3 === 0) { ctx.beginPath(); ctx.ellipse(gx * 180 + 70, gy * 180 + 50, 76, 30, 0.5, 0, TAU); ctx.fill(); }
}
function drawDecor(d, t) {
  ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.r); ctx.scale(d.s, d.s);
  ctx.fillStyle = 'rgba(70,38,14,.28)'; ctx.beginPath(); ctx.ellipse(8, 12, 30, 12, 0, 0, TAU); ctx.fill();
  if (d.kind === 'cactus') {
    ctx.strokeStyle = '#2f7d4f'; ctx.lineCap = 'round';
    ctx.lineWidth = 17; ctx.beginPath(); ctx.moveTo(0, 18); ctx.lineTo(0, -34); ctx.stroke();
    ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(-22, -8); ctx.lineTo(-22, -30); ctx.moveTo(0, 2); ctx.lineTo(23, 2); ctx.lineTo(23, -22); ctx.stroke();
    ctx.fillStyle = '#ef6f9c'; ctx.beginPath(); ctx.arc(0, -40, 7, 0, TAU); ctx.fill();
  } else if (d.kind === 'mesa') {
    ctx.fillStyle = d.tone > .5 ? '#a55a32' : '#96502c';
    ctx.beginPath(); ctx.moveTo(-72, 34); ctx.lineTo(-46, -38); ctx.lineTo(42, -46); ctx.lineTo(76, 34); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c47a45'; ctx.beginPath(); ctx.moveTo(-46, -38); ctx.lineTo(42, -46); ctx.lineTo(54, -22); ctx.lineTo(-34, -16); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,45,20,.5)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-58, 8); ctx.lineTo(64, 2); ctx.stroke();
  } else if (d.kind === 'rock') {
    ctx.fillStyle = '#8d7a68'; ctx.beginPath(); ctx.moveTo(-30, 18); ctx.lineTo(-18, -18); ctx.lineTo(12, -28); ctx.lineTo(34, 8); ctx.lineTo(18, 22); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a8947e'; ctx.beginPath(); ctx.moveTo(-18, -18); ctx.lineTo(12, -28); ctx.lineTo(18, -2); ctx.lineTo(-8, 4); ctx.closePath(); ctx.fill();
  } else if (d.kind === 'shrub') {
    ctx.fillStyle = '#6d8f3f';
    for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(Math.cos(i * 2.4) * 16, Math.sin(i * 2.4) * 10, 13, 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#87ab52'; ctx.beginPath(); ctx.arc(0, -4, 15, 0, TAU); ctx.fill();
  } else if (d.kind === 'bone') {
    ctx.strokeStyle = '#f3ead6'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-30, 16); ctx.quadraticCurveTo(0, -34, 34, 14); ctx.stroke();
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 13, -8 - Math.abs(i) * -3); ctx.lineTo(i * 13, 14); ctx.stroke(); }
  } else if (d.kind === 'tent') {
    ctx.fillStyle = '#e8dcc0'; ctx.beginPath(); ctx.moveTo(-42, 26); ctx.lineTo(0, -38); ctx.lineTo(42, 26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c96f3b'; ctx.beginPath(); ctx.moveTo(0, -38); ctx.lineTo(42, 26); ctx.lineTo(8, 26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5b3a22'; ctx.beginPath(); ctx.moveTo(-11, 26); ctx.lineTo(0, -4); ctx.lineTo(12, 26); ctx.closePath(); ctx.fill();
  } else {
    ctx.fillStyle = '#8a5a33'; roundRect(-18, -22, 36, 46, 7); ctx.fill();
    ctx.strokeStyle = '#5f3c20'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-18, -8); ctx.lineTo(18, -8); ctx.moveTo(-18, 10); ctx.lineTo(18, 10); ctx.stroke();
  }
  ctx.restore();
}
function drawTrack(t) {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(track[0].x, track[0].y);
    for (let i = 4; i < SAMPLES; i += 4) ctx.lineTo(track[i].x, track[i].y);
    ctx.closePath();
  };
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = '#8a5a30'; ctx.lineWidth = ROAD_HALF * 2 + 34; path(); ctx.stroke();
  /* red-and-cream kerbs */
  for (let i = 0; i < SAMPLES; i += 6) {
    const a = track[i], b = track[(i + 6) % SAMPLES];
    ctx.strokeStyle = (i / 6) % 2 ? '#c8432b' : '#f6ead2'; ctx.lineWidth = ROAD_HALF * 2 + 18;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.strokeStyle = '#5d5a63'; ctx.lineWidth = ROAD_HALF * 2; path(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.lineWidth = ROAD_HALF * 1.35; path(); ctx.stroke();
  /* centre dashes */
  ctx.strokeStyle = 'rgba(246,234,210,.75)'; ctx.lineWidth = 7; ctx.setLineDash([34, 40]); path(); ctx.stroke(); ctx.setLineDash([]);
  /* start / finish checker + gantry posts */
  const s = track[0];
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 12; c++) {
    ctx.fillStyle = (r + c) % 2 ? '#191919' : '#f8f8f8';
    ctx.fillRect(-18 + r * 13, -ROAD_HALF + c * (ROAD_HALF * 2 / 12), 13, ROAD_HALF * 2 / 12);
  }
  ctx.restore();
  /* grandstand + crowd near the line */
  ctx.save(); ctx.translate(0, -1210);
  ctx.fillStyle = '#7a4a28'; roundRect(-300, -78, 600, 130, 14); ctx.fill();
  ctx.fillStyle = '#c8432b'; ctx.beginPath(); ctx.moveTo(-330, -72); ctx.lineTo(0, -150); ctx.lineTo(330, -72); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f6ead2'; roundRect(-190, -128, 380, 42, 10); ctx.fill();
  ctx.restore();
  ctx.save(); ctx.translate(0, -1210);
  ctx.font = '800 27px Verdana'; ctx.textAlign = 'center'; ctx.fillStyle = '#7a2d16';
  ctx.fillText('COPPER CANYON', 0, -106);
  ctx.restore();
  for (const c of crowd) {
    const bob = Math.sin(t * 5 + c.ph) * 3;
    ctx.fillStyle = c.c; ctx.beginPath(); ctx.arc(c.x, c.y + bob, 7, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f2c99b'; ctx.beginPath(); ctx.arc(c.x, c.y - 8 + bob, 4.5, 0, TAU); ctx.fill();
  }
  /* pennant bunting across the start */
  const pA = trackPoint(0, -ROAD_HALF - 46), pB = trackPoint(0, ROAD_HALF + 46);
  ctx.strokeStyle = '#5b3a22'; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(pA.x, pA.y); ctx.lineTo(pA.x, pA.y - 6); ctx.moveTo(pB.x, pB.y); ctx.lineTo(pB.x, pB.y - 6); ctx.stroke();
  const cols = ['#e4572e', '#f2c14e', '#4ea5d9', '#7bc950', '#ef6f9c'];
  for (let i = 0; i <= 16; i++) {
    const f = i / 16, x = lerp(pA.x, pB.x, f), y = lerp(pA.y, pB.y, f) - Math.sin(f * Math.PI) * 26;
    ctx.fillStyle = cols[i % 5];
    ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x + 11, y); ctx.lineTo(x, y + 24); ctx.closePath(); ctx.fill();
  }
}
function drawCrate(c, t) {
  if (!c.active) return;
  const bob = Math.sin(t * 3.4 + c.ph) * 4;
  ctx.save(); ctx.translate(c.x, c.y + bob); ctx.rotate(Math.sin(t * 2 + c.ph) * 0.14);
  ctx.fillStyle = 'rgba(0,0,0,.30)'; ctx.beginPath(); ctx.ellipse(4, 24 - bob, 24, 8, 0, 0, TAU); ctx.fill();
  const g = ctx.createLinearGradient(-22, -22, 22, 22);
  g.addColorStop(0, '#ffe27a'); g.addColorStop(.55, '#ffb03a'); g.addColorStop(1, '#e4572e');
  ctx.fillStyle = g; roundRect(-23, -23, 46, 46, 9); ctx.fill();
  ctx.strokeStyle = '#fff7dd'; ctx.lineWidth = 4; roundRect(-23, -23, 46, 46, 9); ctx.stroke();
  ctx.fillStyle = '#7a2d16'; ctx.font = '900 32px Verdana'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, 2);
  ctx.restore();
}
function drawKart(k, t) {
  ctx.save(); ctx.translate(k.x, k.y);
  ctx.fillStyle = 'rgba(30,16,6,.35)'; ctx.beginPath(); ctx.ellipse(5, 12, 34, 17, k.angle, 0, TAU); ctx.fill();
  ctx.rotate(k.angle);
  /* wheels */
  ctx.fillStyle = '#1c1c20';
  const wheel = (x, y, front) => {
    ctx.save(); ctx.translate(x, y); if (front) ctx.rotate(k.steerVis * 0.42);
    roundRect(-11, -7, 22, 14, 5); ctx.fill();
    ctx.fillStyle = '#c9c9c9'; ctx.beginPath(); ctx.arc(0, 0, 4, 0, TAU); ctx.fill(); ctx.fillStyle = '#1c1c20';
    ctx.restore();
  };
  wheel(21, -21, true); wheel(21, 21, true); wheel(-21, -22, false); wheel(-21, 22, false);
  /* body: nose, tub, side pods, rear wing */
  ctx.fillStyle = k.dark; roundRect(-34, -19, 20, 38, 6); ctx.fill();
  ctx.fillStyle = k.color;
  ctx.beginPath(); ctx.moveTo(38, 0); ctx.quadraticCurveTo(30, -15, 8, -16); ctx.lineTo(-24, -17);
  ctx.quadraticCurveTo(-34, 0, -24, 17); ctx.lineTo(8, 16); ctx.quadraticCurveTo(30, 15, 38, 0); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.moveTo(36, 0); ctx.quadraticCurveTo(24, -9, 6, -9); ctx.lineTo(6, 9); ctx.quadraticCurveTo(24, 9, 36, 0); ctx.fill();
  ctx.fillStyle = k.dark; roundRect(-8, -24, 24, 9, 4); ctx.fill(); roundRect(-8, 15, 24, 9, 4); ctx.fill();
  ctx.fillStyle = '#26262b'; roundRect(-30, -13, 26, 26, 8); ctx.fill();
  /* driver: suit + helmet with visor stripe */
  ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(-15, 0, 11, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f6f0e6'; ctx.beginPath(); ctx.arc(-13, 0, 10.5, 0, TAU); ctx.fill();
  ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(-13, 0, 10.5, -0.9, 0.9); ctx.lineTo(-13, 0); ctx.fill();
  ctx.fillStyle = '#22303c'; roundRect(-9, -7, 7, 14, 3); ctx.fill();
  /* exhausts + boost flame */
  ctx.fillStyle = '#9aa0a6'; ctx.fillRect(-38, -11, 7, 6); ctx.fillRect(-38, 5, 7, 6);
  if (k.boostT > 0) {
    const fl = 24 + Math.sin(t * 42 + k.x) * 9;
    const fg = ctx.createLinearGradient(-38, 0, -38 - fl, 0);
    fg.addColorStop(0, '#fff3b0'); fg.addColorStop(.45, '#ff9f43'); fg.addColorStop(1, 'rgba(228,87,46,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(-38, -9); ctx.lineTo(-38 - fl, 0); ctx.lineTo(-38, 9); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  if (k.shieldT > 0) {
    ctx.strokeStyle = 'rgba(120,205,255,' + (0.55 + Math.sin(t * 7) * 0.25) + ')'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(k.x, k.y, 43, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(120,205,255,.13)'; ctx.beginPath(); ctx.arc(k.x, k.y, 43, 0, TAU); ctx.fill();
  }
  /* name tag */
  if (k.noTag) return;
  ctx.font = '700 13px Verdana'; ctx.textAlign = 'center';
  const label = k.isPlayer ? 'YOU' : k.name;
  const wdt = ctx.measureText(label).width + 14;
  ctx.fillStyle = k.isPlayer ? 'rgba(255,210,63,.92)' : 'rgba(28,18,10,.62)';
  roundRect(k.x - wdt / 2, k.y - 56, wdt, 19, 9); ctx.fill();
  ctx.fillStyle = k.isPlayer ? '#5b3a00' : '#fff'; ctx.textBaseline = 'middle';
  ctx.fillText(label, k.x, k.y - 46);
  if (k.isPlayer) {
    const bob = Math.sin(t * 6) * 3;
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.moveTo(k.x - 9, k.y - 74 + bob); ctx.lineTo(k.x + 9, k.y - 74 + bob); ctx.lineTo(k.x, k.y - 60 + bob); ctx.closePath(); ctx.fill();
  }
}

function panel(x, y, w, h, alpha = 0.84) {
  ctx.fillStyle = 'rgba(30,18,10,' + alpha + ')'; roundRect(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,226,160,.45)'; ctx.lineWidth = 2; roundRect(x, y, w, h, 16); ctx.stroke();
}
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
function drawMinimap(x, y, w, h) {
  panel(x, y, w, h, 0.9);
  const sx = v => x + 16 + (v + 1550) / 3100 * (w - 32);
  const sy = v => y + 14 + (v + 1250) / 2500 * (h - 28);
  ctx.strokeStyle = '#f6ead2'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(sx(track[0].x), sy(track[0].y));
  for (let i = 8; i < SAMPLES; i += 8) ctx.lineTo(sx(track[i].x), sy(track[i].y));
  ctx.closePath(); ctx.stroke();
  for (const k of karts) {
    ctx.fillStyle = k.color; ctx.strokeStyle = k.isPlayer ? '#fff' : 'rgba(0,0,0,.4)'; ctx.lineWidth = k.isPlayer ? 3 : 1.5;
    ctx.beginPath(); ctx.arc(sx(k.x), sy(k.y), k.isPlayer ? 7 : 5, 0, TAU); ctx.fill(); ctx.stroke();
  }
}
function drawHUD(t) {
  /* position + lap, top left */
  panel(22, 20, 238, 104);
  text(ORD[playerPlace - 1] || playerPlace, 92, 58, 52, playerPlace === 1 ? '#ffd23f' : '#fff');
  text('of 8', 168, 66, 20, '#e8d9bd', 'left');
  text('LAP ' + clamp(player.lap, 1, TOTAL_LAPS) + ' / ' + TOTAL_LAPS, 141, 102, 23, '#ffd9a0');
  /* times, top centre */
  panel(492, 20, 296, 78);
  text(fmtTime(raceTime), 640, 48, 34, '#fff');
  text('best lap ' + fmtTime(bestLap) + (player.lastLap ? '   last ' + fmtTime(player.lastLap) : ''), 640, 80, 16, '#e8d9bd');
  /* standings strip, top right */
  panel(1002, 20, 256, 196, 0.86);
  text('STANDINGS', 1130, 42, 17, '#ffd9a0');
  standings().forEach((k, i) => {
    const y = 70 + i * 19;
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(1026, y, 6, 0, TAU); ctx.fill();
    text((i + 1) + '. ' + (k.isPlayer ? 'You' : k.name) + (k.finished ? '  ✓' : ''), 1042, y, 16, k.isPlayer ? '#ffd23f' : '#fff', 'left', k.isPlayer ? 800 : 600);
    if (i > 0 && !k.finished) text('+' + Math.max(0, (standings()[0].total - k.total) * trackLength / 460).toFixed(1) + 's', 1244, y, 13, '#cbb894', 'right', 600);
  });
  /* item slot + speed, bottom right */
  panel(1036, 556, 222, 142);
  if (player.item) {
    const it = ITEMS[player.item];
    ctx.fillStyle = it.color; roundRect(1062, 576, 76, 76, 14); ctx.fill();
    ctx.strokeStyle = '#fff7dd'; ctx.lineWidth = 3; roundRect(1062, 576, 76, 76, 14); ctx.stroke();
    text(it.icon, 1100, 616, 40, '#fff');
    text(it.label, 1188, 600, 21, '#fff');
    text('SPACE / E', 1188, 630, 15, '#e8d9bd');
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3; roundRect(1062, 576, 76, 76, 14); ctx.stroke();
    text('?', 1100, 616, 38, 'rgba(255,255,255,.45)');
    text('no item', 1188, 614, 18, '#e8d9bd');
  }
  text(Math.round(player.speed * 0.36) + ' km/h', 1147, 676, 22, player.boostT > 0 ? '#ffb03a' : '#fff');
  /* drift charge, bottom centre */
  if (player.drifting || player.drift > 0) {
    panel(500, 648, 280, 44, 0.62);
    text('DRIFT', 548, 671, 16, '#ffd9a0');
    ctx.fillStyle = 'rgba(255,255,255,.18)'; roundRect(592, 660, 164, 20, 10); ctx.fill();
    ctx.fillStyle = player.drift > 1.7 ? '#ff5ad2' : player.drift > 0.85 ? '#ffb03a' : '#4ea5d9';
    roundRect(592, 660, 164 * clamp(player.drift / 1.7, 0, 1), 20, 10); ctx.fill();
  }
  drawMinimap(22, 508, 238, 190);
  if (bannerT > 0) {
    const scale = 1 + clamp(bannerT - 1.9, 0, 0.35) * 0.7;
    ctx.save(); ctx.translate(640, 210); ctx.scale(scale, scale);
    text(banner, 0, 0, 64, '#ffd23f'); ctx.restore();
  }
  if (player.offTrack && state === 'race') text('OFF TRACK — dust slows you down!', 640, 664, 19, '#ffb59a');
}
function drawTitle(t) {
  /* live grid behind the title card */
  panel(290, 92, 700, 520, 0.82);
  text('★  ★  ★', 640, 150, 34, '#ffb03a');
  text('COPPER CANYON', 640, 212, 62, '#ffd23f');
  text('KART CUP', 640, 272, 62, '#fff');
  text('Eight karts. Three laps. One dusty trophy.', 640, 322, 22, '#f2dfba');
  const lines = [
    '↑ / W  accelerate        ↓ / S  brake & reverse',
    '← → / A D  steer          SHIFT  hold to drift, release for boost',
    'SPACE / E  use item       P  pause      M  mute      R  restart'
  ];
  lines.forEach((l, i) => text(l, 640, 378 + i * 34, 19, '#fff', 'center', 600));
  text('Grab ? crates for TURBO, SHIELD and SLICK.', 640, 492, 19, '#ffd9a0', 'center', 600);
  const pulse = 1 + Math.sin(t * 4) * 0.03;
  ctx.save(); ctx.translate(640, 556); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#e4572e'; roundRect(-190, -30, 380, 60, 30); ctx.fill();
  ctx.strokeStyle = '#fff7dd'; ctx.lineWidth = 3; roundRect(-190, -30, 380, 60, 30); ctx.stroke();
  text('PRESS ENTER OR CLICK TO RACE', 0, 1, 22, '#fff');
  ctx.restore();
}
function drawCountdown() {
  const n = Math.ceil(countdown);
  ctx.fillStyle = 'rgba(20,10,4,.28)'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = countdown <= 3 - i ? '#ff4d3a' : 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(560 + i * 80, 190, 27, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#2b1a0c'; ctx.lineWidth = 5; ctx.stroke();
  }
  text(countdown > 0.12 ? String(Math.max(1, n)) : 'GO!', 640, 330, 150, countdown > 0.12 ? '#fff' : '#7bc950');
  text('Hold ↑ to launch — drift with SHIFT through the bends', 640, 450, 22, '#f2dfba');
}
function drawFinish(t) {
  ctx.fillStyle = 'rgba(20,10,4,.45)'; ctx.fillRect(0, 0, W, H);
  panel(340, 66, 600, 588, 0.92);
  text(playerPlace === 1 ? '🏆 YOU WIN THE CUP!' : '🏁 FINISH — ' + (ORD[playerPlace - 1] || playerPlace), 640, 122, 40, playerPlace === 1 ? '#ffd23f' : '#fff');
  text('Your time ' + fmtTime(player.finishTime) + '   ·   best lap ' + fmtTime(bestLap), 640, 168, 20, '#f2dfba');
  /* podium */
  const order = [...finishOrder, ...standings().filter(k => !k.finished)];
  const heights = [118, 82, 56];
  [1, 0, 2].forEach((placeIdx, col) => {
    const k = order[placeIdx]; if (!k) return;
    const x = 500 + col * 140, base = 428, hgt = heights[placeIdx];
    ctx.fillStyle = ['#f2c14e', '#c9ced6', '#c47a45'][placeIdx];
    roundRect(x - 58, base - hgt, 116, hgt, 8); ctx.fill();
    text(String(placeIdx + 1), x, base - hgt / 2, 40, '#5b3a00');
    ctx.save(); ctx.translate(x, base - hgt - 34 + Math.sin(t * 5 + placeIdx) * 3); ctx.scale(0.85, 0.85);
    const ghost = { ...k, x: 0, y: 0, angle: -Math.PI / 2, steerVis: 0, boostT: 0, shieldT: 0, isPlayer: false };
    ctx.restore();
    drawKartAt(ghost, x, base - hgt - 34 + Math.sin(t * 5 + placeIdx) * 3, -Math.PI / 2, 0.85, t);
    text(k.isPlayer ? 'You' : k.name, x, base + 24, 19, k.isPlayer ? '#ffd23f' : '#fff');
  });
  order.slice(3).forEach((k, i) => {
    text((i + 4) + '. ' + (k.isPlayer ? 'You' : k.name), 640, 488 + i * 23, 17, k.isPlayer ? '#ffd23f' : '#e8d9bd', 'center', 600);
  });
  text('ENTER / click — race again', 640, 622, 20, '#ffd9a0');
}
function drawKartAt(k, x, y, angle, scale, t) {
  /* podium kart: same painter at a screen position, no name tag */
  const tmp = { ...k, x: 0, y: 0, angle, steerVis: 0, boostT: 0, shieldT: 0, isPlayer: false, noTag: true };
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  drawKart(tmp, t);
  ctx.restore();
}
function render(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#d9a35f'; ctx.fillRect(0, 0, W, H);
  const zoom = cam.zoom;
  const shx = shake ? (rnd() - .5) * shake : 0, shy = shake ? (rnd() - .5) * shake : 0;
  ctx.translate(W / 2 + shx, H / 2 + shy); ctx.scale(zoom, zoom); ctx.translate(-cam.x, -cam.y);
  drawGround();
  for (const d of decor) if (Math.abs(d.x - cam.x) < 1050 && Math.abs(d.y - cam.y) < 760) drawDecor(d, t);
  drawTrack(t);
  for (const s of slicks) {
    ctx.fillStyle = 'rgba(18,18,22,.88)';
    ctx.beginPath(); ctx.ellipse(s.x, s.y, 30, 20, s.x * 0.01, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(140,170,255,.35)';
    ctx.beginPath(); ctx.ellipse(s.x - 8, s.y - 6, 13, 6, -0.5, 0, TAU); ctx.fill();
  }
  crates.forEach(c => drawCrate(c, t));
  [...karts].sort((a, b) => a.y - b.y).forEach(k => drawKart(k, t));
  for (const p of particles) {
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1);
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of floaters) text(f.text, f.x, f.y, 21, f.color);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  /* soft vignette */
  const vg = ctx.createRadialGradient(640, 360, 420, 640, 360, 820);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(43,20,6,.34)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (state === 'title') drawTitle(t);
  else if (state === 'countdown') { drawHUD(t); drawCountdown(); }
  else if (state === 'race') drawHUD(t);
  else if (state === 'paused') {
    drawHUD(t);
    ctx.fillStyle = 'rgba(20,10,4,.55)'; ctx.fillRect(0, 0, W, H);
    panel(440, 250, 400, 210, 0.9);
    text('PAUSED', 640, 315, 46, '#ffd23f');
    text('P / ESC — resume      R — restart', 640, 380, 19, '#fff', 'center', 600);
    text(Sound.muted ? 'Sound: off (M)' : 'Sound: on (M)', 640, 418, 17, '#e8d9bd', 'center', 600);
  }
  else if (state === 'finish') drawFinish(t);
}

/* ---------- Flow & input ---------- */
function startCountdown() {
  resetRace(); state = 'countdown'; countdown = 3.6; lastBeep = 9;
  Sound.unlock();
}
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ShiftLeft: 'drift', ShiftRight: 'drift'
};
addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  Sound.unlock();
  if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = true;
  if (e.repeat) return;
  if ((e.code === 'Space' || e.code === 'KeyE') && state === 'race') useItem(player);
  if (e.code === 'Enter') {
    if (state === 'title' || state === 'finish') startCountdown();
  }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state === 'race') { state = 'paused'; Sound.engine(0, false); }
    else if (state === 'paused') state = 'race';
  }
  if (e.code === 'KeyR' && state !== 'title') startCountdown();
  if (e.code === 'KeyM') { const m = Sound.toggleMute(); if (state === 'race') showBanner(m ? 'SOUND OFF' : 'SOUND ON', 1); }
});
addEventListener('keyup', e => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
canvas.addEventListener('pointerdown', () => {
  Sound.unlock(); Sound.click();
  if (state === 'title' || state === 'finish') startCountdown();
  else if (state === 'race' && player.item) useItem(player);
});
document.querySelectorAll('#touch button').forEach(btn => {
  const k = btn.dataset.k;
  const on = e => {
    e.preventDefault(); Sound.unlock();
    if (state === 'title' || state === 'finish') { startCountdown(); return; }
    if (k === 'item') { if (state === 'race') useItem(player); }
    else keys[k] = true;
  };
  const off = e => { e.preventDefault(); if (k !== 'item') keys[k] = false; };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('pointercancel', off);
});

/* ---------- Screenshot staging (?shot=title|grid|race|finish) ---------- */
function stageShot(name) {
  resetRace();
  if (name === 'title') {
    state = 'title';
    const p = trackPoint(-0.012, 0); cam.x = p.x; cam.y = p.y - 60; cam.zoom = 0.92;
  } else if (name === 'grid') {
    state = 'countdown'; countdown = 2.4;
    playerPlace = standings().indexOf(player) + 1;
    const p = trackPoint(-0.01, 0); cam.x = p.x; cam.y = p.y; cam.zoom = 1.02;
  } else if (name === 'race') {
    state = 'race'; raceTime = 34.6; bestLap = 21.4; player.lastLap = 22.1;
    /* a mid-pack battle on lap 2, crates ahead, one slick behind */
    const spots = [
      { prog: 1.315, lat: -30 }, { prog: 1.338, lat: 34 }, { prog: 1.33, lat: -52 },
      { prog: 1.324, lat: 58 }, { prog: 1.31, lat: 20 }, { prog: 1.302, lat: -64 },
      { prog: 1.296, lat: 44 }, { prog: 1.288, lat: -12 }
    ];
    karts.forEach((k, i) => {
      const s = spots[i], p = trackPoint(s.prog, s.lat);
      k.x = p.x; k.y = p.y; k.angle = p.angle; k.progress = ((s.prog % 1) + 1) % 1;
      k.total = s.prog; k.lap = 2; k.index = p.index; k.speed = 430; k.steerVis = i % 2 ? .5 : -.4;
      k.vx = Math.cos(p.angle) * 430; k.vy = Math.sin(p.angle) * 430;
    });
    player.item = 'turbo'; player.drifting = true; player.drift = 1.25; player.boostT = 0.6;
    karts[1].shieldT = 4;
    const sp = trackPoint(1.298, 6); slicks.push({ x: sp.x, y: sp.y, t: 2, owner: karts[4] });
    /* move a crate row into frame ahead of the pack */
    crates.slice(0, 3).forEach((c, i) => {
      const p = trackPoint(1.352, [-58, 0, 58][i]);
      c.x = p.x; c.y = p.y; c.active = true;
    });
    playerPlace = standings().indexOf(player) + 1;
    cam.x = player.x + Math.cos(player.angle) * 90;
    cam.y = player.y + Math.sin(player.angle) * 90; cam.zoom = 1.04;
    showBanner('LAP 2', 9);
  } else if (name === 'finish') {
    state = 'finish'; raceTime = 64.4; bestLap = 20.9;
    const order = [player, karts[1], karts[2], karts[3], karts[4], karts[5], karts[6], karts[7]];
    order.forEach((k, i) => { k.finished = i < 5; k.finishTime = 64.4 + i * 1.9; k.total = 3 - i * 0.01; });
    finishOrder = order.slice(0, 5); playerPlace = 1; player.finishTime = 64.4;
    const p = trackPoint(0.004, 0); cam.x = p.x; cam.y = p.y - 40; cam.zoom = 0.95;
    karts.forEach((k, i) => {
      const q = trackPoint(0.002 - i * 0.006, i % 2 ? 44 : -44);
      k.x = q.x; k.y = q.y; k.angle = q.angle;
    });
    burst(player.x, player.y - 60, '#ffd23f', 30, 240);
  }
}

/* ---------- Main loop ---------- */
resetRace();
if (shotMode) stageShot(shotMode);
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  if (!shotMode) {
    if (state === 'countdown') {
      countdown -= dt;
      const n = Math.ceil(countdown);
      if (n !== lastBeep && n >= 1 && n <= 3) { lastBeep = n; Sound.beep(false); }
      if (countdown <= 0) { state = 'race'; raceTime = 0; karts.forEach(k => k.lapStart = 0); Sound.beep(true); showBanner('GO!', 1.1); }
      cam.x = lerp(cam.x, player.x, Math.min(1, dt * 4));
      cam.y = lerp(cam.y, player.y, Math.min(1, dt * 4));
      cam.zoom = lerp(cam.zoom, 1.04, Math.min(1, dt * 2));
    } else if (state === 'race') {
      /* sub-step so fast karts never tunnel through each other */
      const steps = 2;
      for (let i = 0; i < steps; i++) updateRace(dt / steps);
      const lookX = player.x + player.vx * 0.32, lookY = player.y + player.vy * 0.32;
      cam.x = lerp(cam.x, lookX, Math.min(1, dt * 5));
      cam.y = lerp(cam.y, lookY, Math.min(1, dt * 5));
      cam.zoom = lerp(cam.zoom, player.boostT > 0 ? 0.97 : 1.04, Math.min(1, dt * 2.5));
    } else if (state === 'title') {
      const p = trackPoint(-0.012 + Math.sin(t * 0.11) * 0.004, 0);
      cam.x = lerp(cam.x, p.x, Math.min(1, dt * 2));
      cam.y = lerp(cam.y, p.y - 60, Math.min(1, dt * 2));
      cam.zoom = lerp(cam.zoom, 0.92, Math.min(1, dt * 2));
    } else if (state === 'finish') {
      karts.forEach(k => { if (!k.isPlayer) driveRival(k, dt); updateProgress(k); });
      if (Math.random() < dt * 2.2) burst(player.x + (rnd() - .5) * 320, player.y - 80 - rnd() * 120, ['#ffd23f', '#e4572e', '#4ea5d9', '#7bc950'][Math.floor(rnd() * 4)], 22, 240);
    }
    updateFx(dt);
  } else {
    /* staged screenshots: gentle idle motion only */
    bannerT = Math.max(bannerT, shotMode === 'race' ? 5 : 0);
    updateFx(Math.min(dt, 0.016));
  }
  render(t);
}
requestAnimationFrame(frame);
/* exposed for headless play-tests */
window.__kart = { get state() { return state; }, get player() { return player; }, get karts() { return karts; }, startCountdown, standings, trackPoint };
