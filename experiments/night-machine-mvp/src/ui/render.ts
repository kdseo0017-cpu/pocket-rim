import { CONFIG } from '../sim/config';
import { isLit, towerRange } from '../sim/combat';
import { generator, moduleCenter, modulesOf } from '../sim/deck';
import { roomPowered } from '../sim/power';
import type { Enemy, GameState, Module, Otter } from '../sim/types';

export interface Camera { cx: number; cy: number; tile: number; w: number; h: number }
export interface View {
  selected: number | null;
  hoverTile: { x: number; y: number } | null;
  hoverModule: number | null;
  t: number; // real time for animation
}

const ROOM_TINT: Record<string, string> = {
  'Engine Room': 'rgba(120,140,170,0.10)', Greenhouse: 'rgba(90,160,90,0.10)', Bunks: 'rgba(150,110,170,0.10)',
  Workshop: 'rgba(180,140,80,0.10)', Galley: 'rgba(190,110,80,0.10)',
};

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function toScreen(cam: Camera, x: number, y: number): [number, number] {
  return [(x - cam.cx) * cam.tile + cam.w / 2, (y - cam.cy) * cam.tile + cam.h / 2];
}
export function toWorld(cam: Camera, sx: number, sy: number): [number, number] {
  return [(sx - cam.w / 2) / cam.tile + cam.cx, (sy - cam.h / 2) / cam.tile + cam.cy];
}

function roomVisiblyLit(s: GameState, rid: number, t: number): boolean {
  const r = s.rooms[rid];
  let lit = r.lit && roomPowered(s, rid);
  if (r.flicker > 0) lit = Math.floor(t * 30) % 2 === 0 ? !lit : lit;
  return lit;
}

export function render(ctx: CanvasRenderingContext2D, lctx: CanvasRenderingContext2D, s: GameState, cam: Camera, v: View): void {
  const T = cam.tile;
  const S = (x: number, y: number) => toScreen(cam, x, y);
  ctx.save();
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, cam.w, cam.h);

  // ---- ground (world-fixed, so it scrolls as the machine moves) ----
  const [x0, y0] = toWorld(cam, 0, 0);
  const [x1, y1] = toWorld(cam, cam.w, cam.h);
  const d = s.distance;
  for (let gx = Math.floor(x0) - 1; gx <= Math.ceil(x1) + 1; gx++) {
    for (let wy = Math.floor(y0 - d) - 1; wy <= Math.ceil(y1 - d) + 1; wy++) {
      const h = hash(gx, wy);
      if (h > 0.12) continue;
      const fx = gx + hash(gx + 7, wy) , fy = wy + d + hash(gx, wy + 7);
      const [sx, sy] = S(fx, fy);
      ctx.fillStyle = h < 0.03 ? '#1b1f27' : '#12151b';
      ctx.beginPath();
      const r = (0.08 + h * 1.6) * T;
      ctx.ellipse(sx, sy, r * 1.4, r, h * 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // tread tracks behind the machine
  ctx.fillStyle = 'rgba(30,34,42,0.8)';
  for (const tx of [-0.55, s.W]) {
    const [sx, sy] = S(tx, s.H - 0.3);
    ctx.fillRect(sx, sy, 0.55 * T, cam.h - sy);
  }
  ctx.fillStyle = 'rgba(16,18,23,0.9)';
  for (const tx of [-0.55, s.W]) {
    for (let k = 0; k < 60; k++) {
      const yy = s.H + k * 0.5 - ((d * 1) % 0.5);
      const [sx, sy] = S(tx, yy);
      if (sy > cam.h) break;
      ctx.fillRect(sx, sy, 0.55 * T, 0.12 * T);
    }
  }

  // ---- wrecks ----
  for (const w of s.wrecks) drawWreck(ctx, s, cam, w.x, w.y, w.id, w.scrap, w.maxScrap);

  // ---- deck ----
  drawDeck(ctx, s, cam, v);
  for (const m of s.modules) drawModule(ctx, s, cam, m, v);

  // salvage line
  const crane = modulesOf(s, 'crane')[0];
  const salv = s.otters.some((o) => o.job?.work === 'salvage' && Math.hypot(o.x - o.job.x, o.y - o.job.y) < 0.1);
  if (crane && salv) {
    const w = s.wrecks.find((x) => x.scrap > 0 && Math.abs(x.y - s.H / 2) < CONFIG.wrecks.salvageRange);
    if (w) {
      const [ax, ay] = S(crane.x + 0.5, crane.y + 0.5);
      const [bx, by] = S(w.x, w.y);
      ctx.strokeStyle = '#d4b483'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  // ---- otters ----
  for (const o of s.otters) if (!o.dead) drawOtter(ctx, s, cam, o, v);
  // ---- enemies (bodies) ----
  for (const e of s.enemies) drawEnemy(ctx, cam, e, v.t, false);

  // ---- darkness pass ----
  lctx.globalCompositeOperation = 'source-over';
  lctx.clearRect(0, 0, cam.w, cam.h);
  lctx.fillStyle = 'rgba(2,3,8,0.86)';
  lctx.fillRect(0, 0, cam.w, cam.h);
  lctx.globalCompositeOperation = 'destination-out';
  {
    // deck lighting fades as rooms go dark: the blackout reads across the whole machine
    const litN = s.rooms.filter((r) => roomVisiblyLit(s, r.id, v.t)).length;
    const amb = 0.62 * litN / Math.max(1, s.rooms.length);
    if (amb > 0.01) {
      const [ax, ay] = S(0, 0);
      lctx.fillStyle = `rgba(0,0,0,${amb})`;
      lctx.fillRect(ax, ay, s.W * T, s.H * T);
    }
  }
  const hole = (x: number, y: number, r: number, a = 1) => {
    const [sx, sy] = S(x, y);
    const g = lctx.createRadialGradient(sx, sy, 0, sx, sy, r * T);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.6, `rgba(0,0,0,${a * 0.75})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = g;
    lctx.beginPath(); lctx.arc(sx, sy, r * T, 0, Math.PI * 2); lctx.fill();
  };
  for (const r of s.rooms) {
    if (!roomVisiblyLit(s, r.id, v.t)) continue;
    const [sx, sy] = S(r.x - 0.1, r.y - 0.1);
    lctx.fillStyle = 'rgba(0,0,0,1)';
    lctx.fillRect(sx, sy, (r.w + 0.2) * T, (r.h + 0.2) * T);
    hole(r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) * 0.95, 0.7);
  }
  if (!s.gen.stalled) { const g = moduleCenter(generator(s)); hole(g.x, g.y, CONFIG.light.generatorRadius + 0.6, 0.95); }
  for (const m of s.modules) {
    if (m.kind === 'searchlight' && m.spin > 0.05) hole(m.x + 0.5, m.y + 0.5, CONFIG.light.searchlightRadius * m.spin, 0.9);
    if (m.kind === 'tower' && m.spin > 0.05) hole(m.x + 0.5, m.y + 0.5, 1.0, 0.6 * m.spin);
  }
  for (const f of s.flares) hole(f.x, f.y, CONFIG.light.flareRadius * Math.min(1, f.t), 1);
  for (const o of s.otters) if (!o.dead) hole(o.x, o.y, 0.9, 0.35); // their little lamps
  for (const t of s.tracers) hole(t.x2, t.y2, 0.6, 0.5);
  ctx.drawImage(lctx.canvas, 0, 0, cam.w, cam.h);

  // warm / cold glows on top
  ctx.globalCompositeOperation = 'lighter';
  for (const r of s.rooms) {
    if (!roomVisiblyLit(s, r.id, v.t)) continue;
    const [sx, sy] = S(r.x, r.y);
    ctx.fillStyle = 'rgba(255,175,90,0.08)';
    ctx.fillRect(sx, sy, r.w * T, r.h * T);
  }
  for (const m of modulesOf(s, 'searchlight')) {
    if (m.spin <= 0.05) continue;
    const [sx, sy] = S(m.x + 0.5, m.y + 0.5);
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, CONFIG.light.searchlightRadius * T);
    g.addColorStop(0, 'rgba(170,220,255,0.16)'); g.addColorStop(1, 'rgba(170,220,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, CONFIG.light.searchlightRadius * T, 0, Math.PI * 2); ctx.fill();
  }
  drawConduits(ctx, s, cam, v.t);
  ctx.globalCompositeOperation = 'source-over';

  // things that pierce the dark
  for (const e of s.enemies) drawEnemy(ctx, cam, e, v.t, true);
  for (const t of s.tracers) {
    const [ax, ay] = S(t.x1, t.y1), [bx, by] = S(t.x2, t.y2);
    ctx.strokeStyle = t.hit ? 'rgba(255,240,170,0.95)' : 'rgba(255,240,170,0.45)';
    ctx.lineWidth = t.hit ? 2.2 : 1.2;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  for (const f of s.flares) {
    const [sx, sy] = S(f.x, f.y);
    ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(sx, sy, 0.15 * T, 0, Math.PI * 2); ctx.fill();
  }

  // labels & UI marks
  drawLabels(ctx, s, cam, v);
  for (const f of s.floats) {
    const [sx, sy] = S(f.x, f.y);
    ctx.globalAlpha = Math.min(1, f.t * 1.5);
    ctx.fillStyle = f.color; ctx.font = `bold ${Math.max(10, T * 0.36)}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(f.text, sx, sy);
    ctx.globalAlpha = 1;
  }
  drawIndicators(ctx, s, cam);

  // alarm vignette
  if (s.story.phase === 'alarm' || s.combat) {
    const a = s.combat ? 0.32 + 0.12 * Math.sin(v.t * 8) : 0.18 + 0.1 * Math.sin(v.t * 5);
    const g = ctx.createRadialGradient(cam.w / 2, cam.h / 2, Math.min(cam.w, cam.h) * 0.35, cam.w / 2, cam.h / 2, Math.max(cam.w, cam.h) * 0.75);
    g.addColorStop(0, 'rgba(160,0,0,0)'); g.addColorStop(1, `rgba(170,10,0,${a})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, cam.w, cam.h);
  }
  ctx.restore();
}

function drawWreck(ctx: CanvasRenderingContext2D, s: GameState, cam: Camera, x: number, y: number, id: number, scrap: number, max: number): void {
  const T = cam.tile;
  for (let k = 0; k < 4; k++) {
    const ox = (hash(id, k) - 0.5) * 2.4, oy = (hash(k, id) - 0.5) * 2.4;
    const [sx, sy] = toScreen(cam, x + ox, y + oy);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(hash(id + k, 3) * 3);
    ctx.fillStyle = scrap > 0 ? '#3b2a20' : '#221c18';
    ctx.fillRect(-0.7 * T, -0.35 * T, 1.4 * T, 0.7 * T);
    ctx.strokeStyle = scrap > 0 ? '#6b4a32' : '#33291f'; ctx.lineWidth = 1.5;
    ctx.strokeRect(-0.7 * T, -0.35 * T, 1.4 * T, 0.7 * T);
    ctx.restore();
  }
  const [sx, sy] = toScreen(cam, x, y - 1.9);
  ctx.font = `${Math.max(10, T * 0.32)}px sans-serif`; ctx.textAlign = 'center';
  ctx.fillStyle = scrap > 0 ? '#d4b483' : '#6b5e50';
  ctx.fillText(scrap > 0 ? `WRECK · ${scrap} scrap` : 'picked clean', sx, sy);
  if (scrap > 0 && max > 0) {
    ctx.fillStyle = '#2a2018'; ctx.fillRect(sx - T, sy + 4, 2 * T, 4);
    ctx.fillStyle = '#d4b483'; ctx.fillRect(sx - T, sy + 4, 2 * T * (scrap / max), 4);
  }
  void s;
}

function drawDeck(ctx: CanvasRenderingContext2D, s: GameState, cam: Camera, v: View): void {
  const T = cam.tile;
  // treads on both sides
  for (const tx of [-0.55, s.W]) {
    const [sx, sy] = toScreen(cam, tx, 0.2);
    ctx.fillStyle = '#16191f'; ctx.fillRect(sx, sy, 0.55 * T, (s.H - 0.4) * T);
    ctx.fillStyle = '#2b303a';
    const off = (s.distance * 2) % 0.5;
    for (let yy = 0.2 + off; yy < s.H - 0.2; yy += 0.5) {
      const [, py] = toScreen(cam, tx, yy);
      ctx.fillRect(sx, py, 0.55 * T, 0.16 * T);
    }
  }
  for (let y = 0; y < s.H; y++) for (let x = 0; x < s.W; x++) {
    const t = s.tiles[y * s.W + x];
    const [sx, sy] = toScreen(cam, x, y);
    if (t.kind === 'floor') {
      ctx.fillStyle = (x + y) % 2 ? '#262b34' : '#232831';
      ctx.fillRect(sx, sy, T + 0.5, T + 0.5);
      if (t.room >= 0) { ctx.fillStyle = ROOM_TINT[s.rooms[t.room].name] ?? 'rgba(130,130,150,0.08)'; ctx.fillRect(sx, sy, T + 0.5, T + 0.5); }
    } else if (t.kind === 'wall') {
      const f = t.hp / t.maxHp;
      const r = Math.round(75 + (1 - f) * 90), g = Math.round(82 - (1 - f) * 40), b = Math.round(94 - (1 - f) * 50);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(sx, sy, T + 0.5, T + 0.5);
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(sx, sy, T, 3);
      if (f < 0.999) {
        ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(sx + T * 0.2, sy + T * 0.3); ctx.lineTo(sx + T * 0.5, sy + T * 0.55); ctx.lineTo(sx + T * 0.4, sy + T * 0.85);
        if (f < 0.5) { ctx.moveTo(sx + T * 0.7, sy + T * 0.15); ctx.lineTo(sx + T * 0.55, sy + T * 0.5); }
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#120c0c'; ctx.fillRect(sx, sy, T + 0.5, T + 0.5);
      ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
      ctx.strokeRect(sx + 2, sy + 2, T - 4, T - 4); ctx.setLineDash([]);
    }
  }
  // room names
  ctx.font = `${Math.max(9, T * 0.27)}px sans-serif`; ctx.textAlign = 'left';
  for (const r of s.rooms) {
    const [sx, sy] = toScreen(cam, r.x + 0.08, r.y + 0.28);
    ctx.fillStyle = 'rgba(210,215,230,0.35)';
    ctx.fillText(r.name.toUpperCase(), sx, sy);
  }
  // empty slots
  for (const sl of s.slots) {
    if (sl.moduleId !== null) continue;
    const [sx, sy] = toScreen(cam, sl.x, sl.y);
    ctx.strokeStyle = v.hoverTile && v.hoverTile.x === sl.x && v.hoverTile.y === sl.y ? '#f3c76b' : 'rgba(243,199,107,0.35)';
    ctx.setLineDash([4, 3]); ctx.lineWidth = 1.2;
    ctx.strokeRect(sx + 3, sy + 3, T - 6, T - 6); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(243,199,107,0.45)'; ctx.font = `${Math.max(10, T * 0.5)}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('+', sx + T / 2, sy + T * 0.68);
  }
}

function led(ctx: CanvasRenderingContext2D, sx: number, sy: number, on: boolean, T: number): void {
  ctx.fillStyle = on ? '#7bed9f' : '#3a2222';
  ctx.beginPath(); ctx.arc(sx, sy, Math.max(2, T * 0.07), 0, Math.PI * 2); ctx.fill();
}

function drawModule(ctx: CanvasRenderingContext2D, s: GameState, cam: Camera, m: Module, v: View): void {
  const T = cam.tile;
  const [sx, sy] = toScreen(cam, m.x, m.y);
  const w = m.w * T, h = m.h * T;
  const cx = sx + w / 2, cy = sy + h / 2;
  if (!m.built) {
    ctx.strokeStyle = '#f3c76b'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5;
    ctx.strokeRect(sx + 3, sy + 3, w - 6, h - 6); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(243,199,107,0.15)'; ctx.fillRect(sx + 3, sy + h - 7, (w - 6) * m.progress, 4);
    ctx.fillStyle = '#f3c76b'; ctx.font = `${Math.max(8, T * 0.24)}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(m.kind.toUpperCase(), cx, cy);
    return;
  }
  ctx.textAlign = 'center';
  ctx.font = `bold ${Math.max(8, T * 0.22)}px sans-serif`;
  switch (m.kind) {
    case 'generator': {
      const heat = s.gen.heat / 100;
      ctx.fillStyle = '#2d333e'; ctx.fillRect(sx + 3, sy + 3, w - 6, h - 6);
      ctx.strokeStyle = '#5b6578'; ctx.lineWidth = 2; ctx.strokeRect(sx + 3, sy + 3, w - 6, h - 6);
      const pulse = s.gen.stalled ? 0 : 0.5 + 0.5 * Math.sin(v.t * (4 + heat * 10));
      const r = T * (0.45 + 0.08 * pulse);
      const col = s.gen.stalled ? '#2a1a1a' : heat > 0.7 ? '#ff5a3c' : heat > 0.35 ? '#f3a53c' : '#f3d36b';
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI * 2); ctx.stroke();
      if (s.gen.stalled) { ctx.fillStyle = '#ff4d4d'; ctx.fillText('STALLED', cx, cy + 4); }
      if (s.gen.overdrive) { ctx.fillStyle = '#ffb08a'; ctx.fillText('OVERDRIVE', cx, sy + h - 4); }
      const hpF = m.hp / m.maxHp;
      if (hpF < 1) { ctx.fillStyle = '#300'; ctx.fillRect(sx + 4, sy + 1, w - 8, 4); ctx.fillStyle = '#ff6b6b'; ctx.fillRect(sx + 4, sy + 1, (w - 8) * hpF, 4); }
      break;
    }
    case 'panel': {
      ctx.fillStyle = '#343a46'; ctx.fillRect(sx + T * 0.2, sy + T * 0.15, T * 0.6, T * 0.7);
      const down = s.lever.down;
      ctx.strokeStyle = down ? '#ff5a5a' : '#7bed9f'; ctx.lineWidth = Math.max(2, T * 0.09);
      ctx.beginPath(); ctx.moveTo(cx, cy + T * 0.05); ctx.lineTo(cx + T * 0.18, down ? cy + T * 0.3 : cy - T * 0.3); ctx.stroke();
      ctx.fillStyle = down ? '#ff5a5a' : '#7bed9f'; ctx.beginPath(); ctx.arc(cx + T * 0.18, down ? cy + T * 0.3 : cy - T * 0.3, T * 0.08, 0, Math.PI * 2); ctx.fill();
      if (s.lever.pending !== null) { ctx.strokeStyle = 'rgba(255,200,80,' + (0.5 + 0.5 * Math.sin(v.t * 12)) + ')'; ctx.lineWidth = 2; ctx.strokeRect(sx + 1, sy + 1, T - 2, T - 2); }
      break;
    }
    case 'hvac': {
      ctx.fillStyle = '#2f3a44'; ctx.fillRect(sx + 4, sy + 4, w - 8, h - 8);
      const a = m.powered ? v.t * 8 : 0;
      ctx.strokeStyle = m.powered ? '#9fd8ff' : '#4a5560'; ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) { const ang = a + k * 2.09; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * T * 0.3, cy + Math.sin(ang) * T * 0.3); ctx.stroke(); }
      led(ctx, sx + w - 6, sy + 6, m.powered, T);
      break;
    }
    case 'farm': {
      ctx.fillStyle = '#3a2a1c'; ctx.fillRect(sx + 3, sy + 3, w - 6, h - 6);
      const g = m.growth;
      for (let k = 0; k < 6; k++) {
        const px = sx + T * (0.22 + (k % 3) * 0.28), py = sy + T * (0.32 + Math.floor(k / 3) * 0.36);
        ctx.fillStyle = g >= 1 ? '#b6e36b' : '#4f9a4a';
        ctx.beginPath(); ctx.arc(px, py, T * (0.03 + 0.08 * g), 0, Math.PI * 2); ctx.fill();
        if (g >= 1) { ctx.fillStyle = '#f3d36b'; ctx.beginPath(); ctx.arc(px + 2, py - 2, T * 0.035, 0, Math.PI * 2); ctx.fill(); }
      }
      led(ctx, sx + w - 6, sy + 6, m.powered, T);
      if (m.cooldown <= 0 && m.growth < 1) { ctx.fillStyle = '#e8a64b'; ctx.font = `bold ${Math.max(8, T * 0.2)}px sans-serif`; ctx.fillText('dry', cx, sy + h - 3); }
      break;
    }
    case 'bunk': {
      ctx.fillStyle = '#3d3347'; ctx.fillRect(sx + 3, sy + 4, w * 0.42, h - 8); ctx.fillRect(sx + w * 0.55, sy + 4, w * 0.42, h - 8);
      ctx.fillStyle = '#cfc6dd'; ctx.fillRect(sx + 5, sy + 6, w * 0.42 - 4, T * 0.15); ctx.fillRect(sx + w * 0.55 + 2, sy + 6, w * 0.42 - 4, T * 0.15);
      break;
    }
    case 'tower': {
      const on = m.spin > 0;
      ctx.fillStyle = '#2a3038'; ctx.beginPath(); ctx.arc(cx, cy, T * 0.44, 0, Math.PI * 2); ctx.fill();
      if (on) {
        ctx.strokeStyle = `rgba(79,210,232,${0.35 + 0.65 * m.spin})`; ctx.lineWidth = 2 + 2 * m.spin;
        ctx.beginPath(); ctx.arc(cx, cy, T * 0.44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * m.spin); ctx.stroke();
      } else { ctx.strokeStyle = '#4a5260'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, T * 0.44, 0, Math.PI * 2); ctx.stroke(); }
      ctx.strokeStyle = on ? '#cfe9f0' : '#6a7280'; ctx.lineWidth = Math.max(3, T * 0.12);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(m.aim) * T * 0.55, cy + Math.sin(m.aim) * T * 0.55); ctx.stroke();
      if (m.operatorId === null && s.lever.down) { ctx.fillStyle = '#ffb08a'; ctx.font = `bold ${Math.max(8, T * 0.22)}px sans-serif`; ctx.fillText('NO CREW', cx, sy - 3); }
      if (v.hoverModule === m.id) {
        const op = s.otters.find((o) => o.id === m.operatorId) ?? null;
        const r = towerRange(s, op);
        ctx.strokeStyle = 'rgba(79,210,232,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, r * T, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(cx, cy, CONFIG.tower.darkRange * T, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
      break;
    }
    case 'searchlight': {
      ctx.fillStyle = '#2a3038'; ctx.fillRect(sx + T * 0.2, sy + T * 0.2, T * 0.6, T * 0.6);
      ctx.fillStyle = m.spin > 0.05 ? `rgba(220,245,255,${0.4 + 0.6 * m.spin})` : '#4a5260';
      ctx.beginPath(); ctx.arc(cx, cy, T * 0.2, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'crane': {
      ctx.fillStyle = '#4a3b26'; ctx.fillRect(sx + 4, sy + 4, w - 8, h - 8);
      ctx.strokeStyle = '#d4b483'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(sx - T * 0.3, sy + T * 0.2); ctx.stroke();
      ctx.fillStyle = '#d4b483'; ctx.fillText('CRANE', cx, sy + h + T * 0.25);
      break;
    }
    default: {
      const col: Record<string, string> = { workbench: '#5a4630', research: '#2f4a5a', stove: '#5a3328', table: '#4a3a2a', storage: '#3b3b30' };
      const label: Record<string, string> = { workbench: 'BENCH', research: 'LAB', stove: 'STOVE', table: 'TABLE', storage: 'STORE' };
      ctx.fillStyle = col[m.kind] ?? '#333'; ctx.fillRect(sx + 4, sy + 5, w - 8, h - 10);
      ctx.fillStyle = 'rgba(240,230,210,0.85)'; ctx.fillText(label[m.kind] ?? m.kind, cx, cy + T * 0.08);
      if (m.kind !== 'table' && m.kind !== 'storage') led(ctx, sx + w - 6, sy + 7, m.powered, T);
      if (m.kind === 'stove' && m.powered && s.otters.some((o) => o.job?.work === 'cook' && Math.hypot(o.x - o.job.x, o.y - o.job.y) < 0.1)) {
        ctx.fillStyle = `rgba(255,140,60,${0.5 + 0.5 * Math.sin(v.t * 14)})`; ctx.beginPath(); ctx.arc(cx, sy + 8, T * 0.08, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}

function jobLabel(o: Otter): string {
  if (o.towerId !== null) return 'gunner';
  if (o.sleeping) return 'zz';
  if (!o.job) return '';
  if (o.job.kind === 'work') return o.job.work!;
  if (o.job.kind === 'idle') return '';
  return o.job.kind;
}

function drawOtter(ctx: CanvasRenderingContext2D, s: GameState, cam: Camera, o: Otter, v: View): void {
  const T = cam.tile;
  const [sx, sy0] = toScreen(cam, o.x, o.y);
  const working = !!o.job && o.job.kind === 'work' && Math.hypot(o.x - o.job.x, o.y - o.job.y) < 0.05;
  const bob = working ? Math.sin(v.t * 10 + o.id) * T * 0.04 : 0;
  const sy = sy0 + bob;
  const r = T * 0.28;
  if (o.downed || o.sleeping) {
    ctx.fillStyle = o.downed ? '#6b3a22' : '#7a5232';
    ctx.beginPath(); ctx.ellipse(sx, sy, r * 1.3, r * 0.7, 0.3, 0, Math.PI * 2); ctx.fill();
    if (o.downed) {
      ctx.strokeStyle = `rgba(255,60,60,${0.5 + 0.5 * Math.sin(v.t * 6)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, r * 1.7, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(200,210,255,0.8)'; ctx.font = `${Math.max(9, T * 0.3)}px sans-serif`; ctx.textAlign = 'center';
      ctx.fillText('z', sx + r + 2 + Math.sin(v.t * 2) * 2, sy - r - ((v.t * 6) % 6));
    }
    return;
  }
  // body
  ctx.fillStyle = '#8b5a2b';
  ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d2a679';
  ctx.beginPath(); ctx.ellipse(sx, sy + r * 0.25, r * 0.55, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1b120b';
  ctx.beginPath(); ctx.arc(sx - r * 0.3, sy - r * 0.15, r * 0.11, 0, Math.PI * 2); ctx.arc(sx + r * 0.3, sy - r * 0.15, r * 0.11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6e4420';
  ctx.beginPath(); ctx.arc(sx - r * 0.75, sy - r * 0.7, r * 0.22, 0, Math.PI * 2); ctx.arc(sx + r * 0.75, sy - r * 0.7, r * 0.22, 0, Math.PI * 2); ctx.fill();
  if (o.bleed > 0) {
    ctx.fillStyle = '#d42a2a';
    for (let k = 0; k < 2; k++) { const ph = (v.t * 1.5 + k * 0.5) % 1; ctx.beginPath(); ctx.arc(sx + (k ? 4 : -3), sy + r + ph * T * 0.3, 2, 0, Math.PI * 2); ctx.fill(); }
  }
  if (working && o.job) {
    ctx.strokeStyle = '#f3c76b'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx, sy, r + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, o.job.progress)); ctx.stroke();
  }
  if (o.furyT > 0) { ctx.strokeStyle = 'rgba(255,90,40,0.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, r + 6, 0, Math.PI * 2); ctx.stroke(); }
  if (v.selected === o.id) {
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, r + 5, 0, Math.PI * 2); ctx.stroke();
    if (o.job) {
      const [jx, jy] = toScreen(cam, o.job.x, o.job.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(jx, jy); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  void s;
}

function drawEnemy(ctx: CanvasRenderingContext2D, cam: Camera, e: Enemy, t: number, overDark: boolean): void {
  const T = cam.tile;
  const [sx, sy] = toScreen(cam, e.x, e.y);
  if (sx < -50 || sy < -50 || sx > cam.w + 50 || sy > cam.h + 50) return;
  const def = CONFIG.enemies[e.kind];
  const r = def.radius * T;
  if (e.ghost) {
    if (!overDark) return;
    const a = e.lit ? 0.85 : 0.07 + 0.05 * Math.sin(t * 3 + e.id);
    ctx.globalAlpha = a;
    ctx.fillStyle = e.kind === 'wraith' ? '#9fb0ff' : '#cfe0ff';
    ctx.beginPath(); ctx.arc(sx, sy - r * 0.2, r, Math.PI, 0);
    for (let k = 0; k <= 4; k++) ctx.lineTo(sx + r - (2 * r * k) / 4, sy + r * 0.7 + Math.sin(t * 6 + k + e.id) * r * 0.2);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#10142a';
    ctx.beginPath(); ctx.arc(sx - r * 0.35, sy - r * 0.25, r * 0.15, 0, Math.PI * 2); ctx.arc(sx + r * 0.35, sy - r * 0.25, r * 0.15, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    if (e.lit && e.hp < e.maxHp) hpBar(ctx, sx, sy - r - 6, r * 2, e.hp / e.maxHp);
    return;
  }
  if (!overDark) {
    ctx.fillStyle = e.hitT > 0 ? '#ffffff' : e.kind === 'brute' ? '#7a2222' : e.kind === 'gnawer' ? '#b83a32' : '#c0503a';
    ctx.beginPath();
    if (e.kind === 'skitter') {
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + t * 4; const rr = k % 2 ? r * 0.55 : r; ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
    } else if (e.kind === 'brute') {
      ctx.roundRect(sx - r, sy - r, 2 * r, 2 * r, r * 0.4);
    } else ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.closePath(); ctx.fill();
    return;
  }
  // eyes glow through the dark; a dim silhouette if unlit
  if (!e.lit) {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#5a1a1a'; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#ff3b2f';
  ctx.beginPath(); ctx.arc(sx - r * 0.35, sy - r * 0.2, Math.max(1.5, r * 0.14), 0, Math.PI * 2); ctx.arc(sx + r * 0.35, sy - r * 0.2, Math.max(1.5, r * 0.14), 0, Math.PI * 2); ctx.fill();
  if (e.hp < e.maxHp) hpBar(ctx, sx, sy - r - 6, Math.max(14, r * 2), e.hp / e.maxHp);
}

function hpBar(ctx: CanvasRenderingContext2D, cx: number, y: number, w: number, f: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(cx - w / 2, y, w, 4);
  ctx.fillStyle = f > 0.5 ? '#ffb347' : '#ff4d4d'; ctx.fillRect(cx - w / 2, y, w * Math.max(0, f), 4);
}

function drawConduits(ctx: CanvasRenderingContext2D, s: GameState, cam: Camera, t: number): void {
  if (s.gen.stalled) return;
  const g = moduleCenter(generator(s));
  const [gx, gy] = toScreen(cam, g.x, g.y);
  const line = (x: number, y: number, col: string, speed: number, w: number) => {
    const [tx, ty] = toScreen(cam, x, y);
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash([6, 8]); ctx.lineDashOffset = -t * speed;
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(tx, ty); ctx.stroke();
  };
  for (const r of s.rooms) if (r.lit && roomPowered(s, r.id) && r.name !== 'Engine Room') line(r.x + r.w / 2, r.y + r.h / 2, 'rgba(232,166,75,0.32)', 18, 1.5);
  for (const m of s.modules) {
    if ((m.kind === 'tower' || m.kind === 'searchlight') && m.spin > 0.02) line(m.x + 0.5, m.y + 0.5, `rgba(79,210,232,${0.25 + 0.6 * m.spin})`, 60, 1.5 + 2.5 * m.spin);
  }
  if (s.power.engineGot > 0) {
    const a = 0.12 + 0.3 * (s.speed / CONFIG.machine.flankSpeed);
    line(0.6, s.H - 0.6, `rgba(220,228,240,${a})`, 30 + 60 * s.speed, 1.5);
    line(s.W - 0.6, s.H - 0.6, `rgba(220,228,240,${a})`, 30 + 60 * s.speed, 1.5);
  }
  ctx.setLineDash([]); ctx.lineDashOffset = 0;
}

function drawLabels(ctx: CanvasRenderingContext2D, s: GameState, cam: Camera, v: View): void {
  const T = cam.tile;
  ctx.textAlign = 'center';
  for (const o of s.otters) {
    if (o.dead) continue;
    const [sx, sy] = toScreen(cam, o.x, o.y);
    ctx.font = `bold ${Math.max(9, T * 0.27)}px sans-serif`;
    ctx.fillStyle = o.downed ? '#ff8a8a' : v.selected === o.id ? '#ffffff' : '#f0e3c8';
    ctx.fillText(o.name, sx, sy + T * 0.62);
    const jl = jobLabel(o);
    if (jl && T >= 22) { ctx.font = `${Math.max(8, T * 0.22)}px sans-serif`; ctx.fillStyle = 'rgba(160,185,220,0.85)'; ctx.fillText(jl, sx, sy - T * 0.42); }
    if (o.hp < 100 && !o.downed) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(sx - T * 0.3, sy + T * 0.68, T * 0.6, 3);
      ctx.fillStyle = o.hp > 50 ? '#7bed9f' : '#ff6b6b'; ctx.fillRect(sx - T * 0.3, sy + T * 0.68, T * 0.6 * Math.max(0, o.hp) / 100, 3);
    }
  }
  if (v.hoverTile) {
    const [sx, sy] = toScreen(cam, v.hoverTile.x, v.hoverTile.y);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1; ctx.strokeRect(sx + 0.5, sy + 0.5, T - 1, T - 1);
  }
  // unlit room hint during combat power
  if (s.lever.down) {
    ctx.font = `${Math.max(8, T * 0.22)}px sans-serif`;
    for (const r of s.rooms) {
      if (r.lit) continue;
      const [sx, sy] = toScreen(cam, r.x + r.w / 2, r.y + r.h - 0.2);
      ctx.fillStyle = 'rgba(160,170,200,0.45)'; ctx.fillText('dark · click to relight', sx, sy);
    }
  }
  void isLit;
}

function drawIndicators(ctx: CanvasRenderingContext2D, s: GameState, cam: Camera): void {
  const groups = new Map<number, { n: number; ghost: number; a: number }>();
  for (const e of s.enemies) {
    const [sx, sy] = toScreen(cam, e.x, e.y);
    if (sx >= 0 && sy >= 0 && sx <= cam.w && sy <= cam.h) continue;
    const a = Math.atan2(sy - cam.h / 2, sx - cam.w / 2);
    const key = Math.round(a / (Math.PI / 6));
    const g = groups.get(key) ?? { n: 0, ghost: 0, a: 0 };
    g.n++; if (e.ghost) g.ghost++; g.a += a;
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    const a = g.a / g.n;
    const mx = cam.w / 2 - 28, my = cam.h / 2 - 28;
    const k = Math.min(mx / Math.abs(Math.cos(a) || 1e-6), my / Math.abs(Math.sin(a) || 1e-6));
    const x = cam.w / 2 + Math.cos(a) * k, y = cam.h / 2 + Math.sin(a) * k;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = g.ghost === g.n ? 'rgba(190,210,255,0.9)' : 'rgba(255,80,60,0.9)';
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-6, -9); ctx.lineTo(-6, 9); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(String(g.n), x - Math.cos(a) * 18, y - Math.sin(a) * 18 + 4);
  }
}
