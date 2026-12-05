#!/usr/bin/env node
/**
 * ARCH-15 / UX-16 viewport audit for the UX v1 P0 field HUD (landscape 852x393 and 780x360).
 *
 * Usage:
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/viewport-audit.mjs http://localhost:4173 [screenshotDir]
 * Needs Playwright with Chromium (not a project dependency; e.g. `npx -p playwright node scripts/viewport-audit.mjs`).
 *
 * The app is opened with `?seed=1` so every run audits the same map (the app picks a random seed otherwise).
 *
 * Every viewport is measured twice: plain (no insets) and "notch" — the app's safe-area CSS variables
 * (--safe-top/right/bottom/left, which default to env(safe-area-inset-*)) are overridden with the landscape
 * iPhone insets confirmed on device for OQ-117 (2026-12-02: left/right 59 px, bottom 21 px).
 *
 * Per viewport x inset mode x HUD state (view / colonist sheet with the W2-2 needs block / lens bar / power / temp / zone
 * lens / object sheet / build + 2-step selection / build after a placement ([되돌리기]) / facility catalog + placement /
 * W2-2 [구역 ▸] tools + zone selection / stockpile and growing zone sheets (half, full) / command / W2-3 hub 정착민 › 개인 ·
 * 작업 · 일과 / 물자 › 재고 / hub save page / hub
 * developer page):
 *   1) smallest field HUD touch target ([data-hud-button]) — its hit box (the button element, not the drawn icon /
 *      frame; ARCH-15 / UX-03 / UX-16) must be >= 44x44 px; roster portraits (inside .hud-roster) may narrow to
 *      >= 36 px wide x 44 px tall for the dense 8-colonist roster (2026-12-02 decision 12)
 *   2) field HUD screen share = union area of [data-hud="field"] boxes / viewport area — must be <= 20%
 *   3) visible text characters inside field HUD buttons, digits excluded (badges) — must be 0, except the
 *      label exception [data-hud-label="hero"] (UX-08 / ARCH-15: at most 1 element, text exactly 전투준비 or
 *      소집해제, <= 4 characters; P0 has none); status text of [data-hud="field"] groups may only contain
 *      digits, whitespace and the number signs : / + - . — except the date-clock token `Day N · HH:MM`
 *      (AI-43 / WLD-16 fixed notation, W2-3), which is removed whole before counting
 *   4) text overflow: elements in the field HUD / opened sheets whose content overflows their box, or HUD boxes
 *      leaving the viewport — must be 0
 *   5) safe area (notch mode): every field HUD box and every interactive element of an opened sheet / hub lies
 *      inside the viewport minus the insets
 *   6) top band budget: lowest bottom edge of [data-hud-band="top"] boxes minus the top inset <= 52 px (OQ-117, confirmed)
 * Interaction regression checks per viewport:
 *   - long-press tooltips of every HUD group are shown unclipped inside the viewport
 *   - active mode / tool buttons keep a non-transparent highlight background
 *   - a paint drag released outside the map leaves no stuck preview
 *   - speed gear cycles 1 -> 3 -> 6 -> 12 -> 1 (tooltip "현재 N× · 누르면 M×"); speed tap while paused keeps the pause (OQ-114)
 *   - hub (≡) pauses on open, restores the previous state on close and remembers the last tab / page for the session
 *     (W2-3: the first open is 정착민 › 개인)
 *   - ESC: mid-drag cancel, then pending tiles cleared, then back to the view state
 *   - roster: tap opens the colonist sheet, re-tap closes it; double tap marks the portrait as followed; closing the
 *     sheet with its X button also stops following (same as ESC / empty ground / roster re-tap)
 *   - simple right click closes the sheet; right drag pans in build mode without painting tiles
 *   - lens bar presets switch the zoom preset (active state) and close the bar
 *   - W2-1: lens toggles (power / temp, after the presets) light one lens at a time and close the bar; the [설비]
 *     tray button opens the facility catalog half-sheet; picking a living / temp facility auto-lights the temp lens
 *     and placing it shows [회전]
 *   - W2-2: [구역 ▸] switches the build tray to the zone tools (structure tools hidden) and back; a pending selection
 *     hides the category buttons and [되돌리기]; painted stockpile / growing zones open their zone sheets on tap; the
 *     food indicator's long-press tooltip shows and its tap opens 관리 허브 › 물자 › 재고 (W2-3, UX-02 / AI-43; the zone lens stays
 *     off) (UX-02 / UX-04 / UX-07 / UX-10)
 *   - [기지 복귀] chip appears only when the hatch is off screen and brings the camera back
 *   - tapping a natural object (view state, nothing selected) opens the object sheet; its verb designates and closes it
 *   - rotate hint: shown for a coarse-pointer portrait phone, never for a fine-pointer portrait desktop window
 * Prints one JSON report; exit code 1 when any check fails.
 */
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://localhost:4173';
/** Deterministic map for every run (the app reads `?seed=<integer>`, otherwise it picks a random seed). */
const APP_URL = (() => {
  const url = new URL(BASE);
  url.searchParams.set('seed', '1');
  return url.toString();
})();
const SHOTS = process.argv[3] ?? null;
const VIEWPORTS = [
  { width: 852, height: 393 },
  { width: 780, height: 360 },
];
const MIN_TARGET = 44;
/** ARCH-15 / UX-03: roster portrait hit boxes may narrow to 36~40 px wide (height stays MIN_TARGET). */
const ROSTER_MIN_WIDTH = 36;
const MAX_RATIO = 0.2;
/** OQ-117 values confirmed on device (UX-16, 2026-12-02): landscape iPhone notch / home bar insets, top band budget. */
const NOTCH = { top: 0, right: 59, bottom: 21, left: 59 };
const TOP_BAND_MAX = 52;
const HERO_LABELS = ['전투준비', '소집해제'];
/** AI-43 / WLD-16: the top-left date-clock `Day N · HH:MM` is the one allowed lettered status token (W2-3). */
const STATUS_DAY_CLOCK = String.raw`Day\s+\d+\s+·\s+\d{2}:\d{2}`;
const LONG_PRESS_MS = 450;
const DOUBLE_TAP_MS = 300;

// ---------------------------------------------------------------------------
// In-page measurement
// ---------------------------------------------------------------------------

function measure(args) {
  const { insets, heroLabels, topBandMax, minTarget, rosterMinWidth, statusDayClock } = args;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible = (el) => el.getClientRects().length > 0;
  const groups = [...document.querySelectorAll('[data-hud="field"]')].filter(visible);
  const buttons = [...document.querySelectorAll('[data-hud-button]')].filter(visible);
  const sheets = [...document.querySelectorAll('[data-sheet]')].filter(visible);
  const heroes = [...document.querySelectorAll('[data-hud-label="hero"]')].filter(visible);

  // Union area of the field HUD boxes on a 1 px grid (overlaps counted once).
  const grid = new Uint8Array(vw * vh);
  for (const g of groups) {
    const r = g.getBoundingClientRect();
    const x0 = Math.max(0, Math.floor(r.left));
    const x1 = Math.min(vw, Math.ceil(r.right));
    const y0 = Math.max(0, Math.floor(r.top));
    const y1 = Math.min(vh, Math.ceil(r.bottom));
    for (let y = y0; y < y1; y++) grid.fill(1, y * vw + x0, y * vw + x1);
  }
  let covered = 0;
  for (const v of grid) covered += v;

  const sizes = buttons.map((b) => {
    const r = b.getBoundingClientRect();
    return {
      label: b.getAttribute('aria-label'),
      roster: b.closest('.hud-roster') !== null,
      w: Math.round(r.width * 10) / 10,
      h: Math.round(r.height * 10) / 10,
    };
  });
  const minW = sizes.length ? Math.min(...sizes.map((s) => s.w)) : 0;
  const minH = sizes.length ? Math.min(...sizes.map((s) => s.h)) : 0;
  const tooSmall = sizes.filter((s) => s.w < (s.roster ? rosterMinWidth : minTarget) || s.h < minTarget);

  // 3) text: field buttons 0 letters (digits = badges), hero label exception, status groups numbers only.
  const fieldButtons = buttons.filter((b) => b.closest('[data-hud="field"]') !== null);
  const buttonText = fieldButtons
    .filter((b) => b.getAttribute('data-hud-label') !== 'hero')
    .map((b) => ({ label: b.getAttribute('aria-label'), text: (b.innerText ?? '').replace(/[\d\s]/g, '') }))
    .filter((t) => t.text.length > 0);
  const heroText = heroes.map((h) => (h.innerText ?? '').trim());
  const heroOk =
    heroes.length <= 1 && heroText.every((t) => heroLabels.includes(t) && [...t].length <= 4);
  const statusText = groups
    .map((g) => {
      const clone = g.cloneNode(true);
      for (const b of clone.querySelectorAll('[data-hud-button], .tooltip')) b.remove();
      return (clone.textContent ?? '')
        .replace(new RegExp(statusDayClock, 'g'), '')
        .replace(/[\d\s:/+\-.]/g, '');
    })
    .join('');

  // 4) overflow inside the field HUD and opened sheets; HUD boxes leaving the viewport.
  const overflow = [];
  for (const root of [...groups, ...sheets]) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!(el instanceof HTMLElement) || !visible(el)) continue;
      if (el.classList.contains('tooltip')) continue;
      const style = getComputedStyle(el);
      const scrollsX = style.overflowX === 'auto' || style.overflowX === 'scroll';
      const scrollsY = style.overflowY === 'auto' || style.overflowY === 'scroll';
      if (!scrollsX && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
        overflow.push({ el: el.className || el.tagName, axis: 'x', text: el.innerText?.slice(0, 30) });
      if (!scrollsY && el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0)
        overflow.push({ el: el.className || el.tagName, axis: 'y', text: el.innerText?.slice(0, 30) });
    }
  }
  for (const g of groups) {
    const r = g.getBoundingClientRect();
    if (r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5)
      overflow.push({ el: g.className, axis: 'viewport' });
  }

  // 5) safe area: field HUD boxes + interactive elements of opened sheets inside the inset rectangle.
  const safe = { left: insets.left, top: insets.top, right: vw - insets.right, bottom: vh - insets.bottom };
  const outsideSafe = [];
  const inSafe = (r) =>
    r.left >= safe.left - 0.5 && r.top >= safe.top - 0.5 && r.right <= safe.right + 0.5 && r.bottom <= safe.bottom + 0.5;
  for (const g of groups) {
    const r = g.getBoundingClientRect();
    if (!inSafe(r)) outsideSafe.push({ el: g.className, box: [r.left, r.top, r.right, r.bottom].map(Math.round) });
  }
  // Sheets: every scroll container and every interactive element, clipped by its scrolling ancestors
  // (content scrolled out of a scroll area is not on screen; the scroll area itself must be inside the safe area).
  const scrolls = (el) => {
    const cs = getComputedStyle(el);
    return ['auto', 'scroll', 'hidden'].includes(cs.overflowY) || ['auto', 'scroll', 'hidden'].includes(cs.overflowX);
  };
  const clipped = (el, root) => {
    let r = el.getBoundingClientRect();
    let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let a = el.parentElement; a !== null && a !== root.parentElement; a = a.parentElement) {
      if (!scrolls(a)) continue;
      const c = a.getBoundingClientRect();
      box = { left: Math.max(box.left, c.left), top: Math.max(box.top, c.top), right: Math.min(box.right, c.right), bottom: Math.min(box.bottom, c.bottom) };
    }
    return box;
  };
  for (const s of sheets) {
    const name = s.getAttribute('data-sheet');
    for (const el of s.querySelectorAll('*')) {
      if (!(el instanceof HTMLElement) || !visible(el)) continue;
      const interactive = el.matches('button, input, select, textarea');
      const scroller = el !== s && scrolls(el) && el.scrollHeight > el.clientHeight + 1;
      if (!interactive && !scroller) continue;
      const box = scroller ? el.getBoundingClientRect() : clipped(el, s);
      if (box.right - box.left <= 0 || box.bottom - box.top <= 0) continue; // scrolled out of view
      if (!inSafe(box)) outsideSafe.push({ el: `${name} ${scroller ? 'scroll ' : ''}${el.tagName}.${el.className}`, text: el.innerText?.slice(0, 20), box: [box.left, box.top, box.right, box.bottom].map(Math.round) });
    }
  }

  // 6) top band height budget.
  const band = groups.filter((g) => g.getAttribute('data-hud-band') === 'top');
  const bandBottom = band.length ? Math.max(...band.map((g) => g.getBoundingClientRect().bottom)) : 0;
  const topBandPx = Math.round((bandBottom - insets.top) * 10) / 10;

  return {
    viewport: `${vw}x${vh}`,
    hudGroups: groups.length,
    buttons: buttons.length,
    minTarget: `${minW}x${minH}`,
    tooSmall,
    hudRatioPct: Math.round((covered / (vw * vh)) * 1000) / 10,
    buttonTextChars: buttonText.reduce((n, t) => n + t.text.length, 0),
    buttonText,
    heroLabels: heroText,
    heroOk,
    statusTextChars: statusText.length,
    statusText,
    overflow,
    outsideSafe,
    topBandPx,
    topBandOk: band.length > 0 && topBandPx <= topBandMax,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SEL = {
  lens: '.hud-top-right [data-hud-button] >> nth=0',
  hub: '.hud-top-right [data-hud-button] >> nth=1',
  presets: '.hud-lens-bar [data-hud-button]',
  pause: '.hud-time [data-hud-button] >> nth=0',
  speed: '.hud-time [data-hud-button] >> nth=1',
  build: '.hud-bottom-left [data-hud-button] >> nth=0',
  command: '.hud-bottom-left [data-hud-button] >> nth=1',
  baseReturn: '.hud-base-return [data-hud-button]',
  portraits: '.hud-roster .roster-portrait',
  tray: '.tool-tray [data-hud-button]',
  confirm: '.tool-tray .tone-confirm',
  clear: '.tool-tray .tone-danger',
  targetSheet: '[data-sheet="target"]',
  sheetClose: '[data-sheet="target"] .target-sheet-close',
  hubSheet: '[data-sheet="hub"]',
  lensPower: '.hud-lens-bar [data-hud-button] >> nth=3',
  lensTemp: '.hud-lens-bar [data-hud-button] >> nth=4',
  facility: '.tool-tray .tool-facility',
  rotate: '.tool-tray .tool-rotate',
  facilitySheet: '[data-sheet="facility"]',
  lensZone: '.hud-lens-bar [data-hud-button] >> nth=5',
  food: '.hud-top-left-row2 [data-hud-button] >> nth=1',
  zones: '.tool-tray .tool-zones',
  zoneTools: '.tool-tray .tool-zone',
  zoneSheet: '[data-sheet="target"][data-target-kind="zone"]',
};

async function newPage(browser, vp, options = {}) {
  const context = await browser.newContext({
    viewport: vp,
    deviceScaleFactor: options.scale ?? 1,
    hasTouch: options.hasTouch ?? true,
    isMobile: options.isMobile ?? false,
  });
  const page = await context.newPage();
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  if (options.insets) {
    const i = options.insets;
    await page.addStyleTag({
      content: `:root{--safe-top:${i.top}px !important;--safe-right:${i.right}px !important;--safe-bottom:${i.bottom}px !important;--safe-left:${i.left}px !important;}`,
    });
  }
  if (options.waitHud !== false) {
    await page.waitForSelector('[data-hud="field"]');
    await page.waitForTimeout(500);
  }
  return { context, page };
}

async function canvasBox(page) {
  return page.locator('canvas').first().boundingBox();
}

async function mouseDrag(page, a, b, { button = 'left', steps = 10, holdKey = null } = {}) {
  if (holdKey) await page.keyboard.down(holdKey);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down({ button });
  for (let i = 1; i <= steps; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
  await page.mouse.up({ button });
  if (holdKey) await page.keyboard.up(holdKey);
}

/** Long-presses `locator` and reports whether its tooltip shows unclipped inside the viewport. */
async function longPressTooltip(page, locator) {
  if ((await locator.count()) === 0) return { shown: false, inView: false, clipped: false, pass: false, missing: true };
  const box = await locator.first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(LONG_PRESS_MS + 200);
  const result = await page.evaluate(() => {
    const tip = document.querySelector('.tooltip');
    if (tip === null) return { shown: false, inView: false, clipped: false };
    const r = tip.getBoundingClientRect();
    const inView = r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
    let clipped = false;
    for (let el = tip.parentElement; el !== null && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const a = el.getBoundingClientRect();
      if (r.left < a.left - 0.5 || r.right > a.right + 0.5 || r.top < a.top - 0.5 || r.bottom > a.bottom + 0.5) clipped = true;
    }
    return { shown: true, inView, clipped, text: tip.textContent };
  });
  await page.mouse.up();
  await page.waitForTimeout(150);
  return { ...result, pass: result.shown && result.inView && !result.clipped };
}

async function backgroundAlpha(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el === null) return -1;
    const m = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/);
    if (m === null) return 0;
    const parts = m[1].split(',').map((v) => Number(v.trim()));
    return parts.length === 4 ? parts[3] : 1;
  }, selector);
}

const pressed = async (page, sel) => (await page.locator(sel).first().getAttribute('aria-pressed')) === 'true';
const label = async (page, sel) => page.locator(sel).first().getAttribute('aria-label');
const count = async (page, sel) => page.locator(sel).count();

/** Clicks a grid of canvas points until the object sheet opens (view state, nothing selected). */
async function openObjectSheet(page) {
  const box = await canvasBox(page);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  for (let gy = 0.3; gy <= 0.72; gy += 0.07) {
    for (let gx = 0.22; gx <= 0.78; gx += 0.04) {
      const x = box.x + box.width * gx;
      const y = box.y + box.height * gy;
      if (Math.abs(x - cx) < 90 && Math.abs(y - cy) < 60) continue; // colonists stand on the hatch
      await page.mouse.click(x, y);
      await page.waitForTimeout(40);
      if ((await count(page, SEL.targetSheet)) > 0) {
        const text = await page.locator(SEL.targetSheet).first().innerText();
        return { found: true, text: text.split('\n')[0] };
      }
    }
  }
  return { found: false };
}

/** Presses ESC until no tray, sheet or lens bar is open (the view state). */
async function toViewState(page) {
  for (let i = 0; i < 6; i++) {
    const open = (await count(page, '.tool-tray')) + (await count(page, SEL.targetSheet)) + (await count(page, '.hud-lens-bar'));
    if (open === 0) return;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
  }
}

/** Clicks the [확정] button when it is enabled (some painted tiles are valid); reports whether it did. */
async function confirmIfValid(page) {
  const confirm = page.locator(SEL.confirm).first();
  if ((await confirm.count()) === 0 || !(await confirm.isEnabled())) return false;
  await confirm.click();
  await page.waitForTimeout(250);
  return true;
}

/** Taps around `p` (view state) until a zone sheet opens; other sheets are closed again. */
async function openZoneSheet(page, p) {
  for (const [dx, dy] of [[0, 0], [-12, 0], [12, 0], [0, -12], [0, 12], [-24, 0], [24, 0]]) {
    await page.mouse.click(p.x + dx, p.y + dy);
    await page.waitForTimeout(150);
    if ((await count(page, SEL.zoneSheet)) > 0) return true;
    if ((await count(page, SEL.targetSheet)) > 0) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
    }
  }
  return false;
}

/** W2-2 zone rectangles (canvas fractions): soil west of the hatch on seed 1, clear of the HUD at both viewports. */
const ZONE_RECTS = {
  stockpile: [0.22, 0.42, 0.32, 0.56],
  growing: [0.22, 0.62, 0.32, 0.74],
};
const rectPoints = (box, [x0, y0, x1, y1]) => [
  { x: box.x + box.width * x0, y: box.y + box.height * y0 },
  { x: box.x + box.width * x1, y: box.y + box.height * y1 },
];
const midpoint = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

async function measureStates(browser, vp, insets, scale) {
  const { context, page } = await newPage(browser, vp, { insets, scale });
  const tag = insets === null ? 'plain' : 'notch';
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  const states = [];
  const snap = async (name, field) => {
    if (scale === 1) {
      const m = await page.evaluate(measure, {
        insets: insets ?? zero,
        heroLabels: HERO_LABELS,
        statusDayClock: STATUS_DAY_CLOCK,
        topBandMax: TOP_BAND_MAX,
        minTarget: MIN_TARGET,
        rosterMinWidth: ROSTER_MIN_WIDTH,
      });
      states.push({ state: name, insets: tag, field, ...m });
    }
    if (SHOTS && scale === 2) await page.screenshot({ path: `${SHOTS}/${vp.width}x${vp.height}-${tag}-${name}.png` });
  };
  await snap('view', true);
  // Colonist sheet (roster tap), half then full.
  await page.locator(SEL.portraits).first().click();
  await page.waitForTimeout(DOUBLE_TAP_MS + 100);
  await snap('colonist-sheet', true);
  const expand = page.locator(`${SEL.targetSheet} button`).first();
  if ((await expand.count()) > 0) {
    await expand.click();
    await page.waitForTimeout(200);
    await snap('colonist-sheet-full', true);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  // Lens bar.
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  await snap('lens', true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  // W2-1 lenses (UX-04): the power / temp toggles close the bar and keep their lens lit.
  for (const [sel, name] of [[SEL.lensPower, 'lens-power'], [SEL.lensTemp, 'lens-temp']]) {
    await page.locator(SEL.lens).click();
    await page.waitForTimeout(150);
    await page.locator(sel).click();
    await page.waitForTimeout(250);
    await snap(name, true);
  }
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.lensTemp).click(); // toggle off
  await page.waitForTimeout(150);
  // W2-2 zone lens (UX-04 / P1a-01): the third lens toggle.
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.lensZone).click();
  await page.waitForTimeout(250);
  await snap('lens-zone', true);
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.lensZone).click(); // toggle off
  await page.waitForTimeout(150);
  // Object sheet.
  const obj = await openObjectSheet(page);
  if (obj.found) await snap('object-sheet', true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  // Build mode with a dragged 2-step selection.
  await page.locator(SEL.build).click();
  await page.waitForTimeout(200);
  const box = await canvasBox(page);
  await mouseDrag(
    page,
    { x: box.x + box.width * 0.45, y: box.y + box.height * 0.38 },
    { x: box.x + box.width * 0.58, y: box.y + box.height * 0.6 },
  );
  await page.waitForTimeout(300);
  await snap('build-selection', true);
  // W2-2: confirm the walls -> the widest build tray (structure tools + [구역 ▸] + [설비] + [되돌리기]).
  const wallsPlaced = await confirmIfValid(page);
  if (wallsPlaced) await snap('build-undo', true);
  else {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
  // W2-1 facility catalog half-sheet (UX-07) and a cooler placement with [회전] + embedded sides.
  await page.locator(SEL.facility).click();
  await page.waitForSelector(SEL.facilitySheet);
  await page.waitForTimeout(250);
  await snap('facility-catalog', true);
  await page.locator(`${SEL.facilitySheet} .facility-tile[data-building="cooler"]`).click();
  await page.waitForTimeout(200);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.waitForTimeout(250);
  await snap('facility-placement', true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  // W2-2 [구역 ▸] category (UX-07 / P1a-03) and the stockpile / growing zone sheets (UX-10 / P1a-04). Paused, so no
  // colonist walks onto a zone before it is tapped.
  await page.locator(SEL.pause).click();
  await page.waitForTimeout(120);
  await toViewState(page);
  await page.locator(SEL.build).click();
  await page.waitForTimeout(200);
  await page.locator(SEL.zones).click(); // selects the first zone tool (stockpile)
  await page.waitForTimeout(250);
  await snap('zone-tools', true);
  const stockpileRect = rectPoints(box, ZONE_RECTS.stockpile);
  await mouseDrag(page, stockpileRect[0], stockpileRect[1]);
  await page.waitForTimeout(300);
  await snap('zone-selection', true);
  const zones = { stockpilePainted: await confirmIfValid(page) };
  await page.locator(SEL.zoneTools).nth(1).click(); // growing
  await page.waitForTimeout(200);
  const growingRect = rectPoints(box, ZONE_RECTS.growing);
  await mouseDrag(page, growingRect[0], growingRect[1]);
  await page.waitForTimeout(300);
  zones.growingPainted = await confirmIfValid(page);
  await toViewState(page);
  for (const [name, rect] of [['stockpile', stockpileRect], ['growing', growingRect]]) {
    zones[`${name}Sheet`] = await openZoneSheet(page, midpoint(rect));
    if (!zones[`${name}Sheet`]) continue;
    await snap(`${name}-sheet`, true);
    const zoneExpand = page.locator(`${SEL.zoneSheet} button`).first();
    await zoneExpand.click();
    await page.waitForTimeout(200);
    await snap(`${name}-sheet-full`, true);
    await toViewState(page);
  }
  zones.pass = zones.stockpilePainted && zones.growingPainted && zones.stockpileSheet && zones.growingSheet;
  await page.locator(SEL.pause).click();
  await page.waitForTimeout(120);
  // Command mode.
  await page.locator(SEL.command).click();
  await page.waitForTimeout(250);
  await snap('command', true);
  await page.locator(SEL.command).click();
  await page.waitForTimeout(150);
  // Hub (W2-3 AI-40~43): the first open is 정착민 › 개인, then 작업 · 일과, 물자 › 재고, 시스템 › 저장 · 개발자.
  await page.locator(SEL.hub).click();
  await page.waitForSelector(SEL.hubSheet);
  await page.waitForTimeout(400);
  await snap('hub-personal', false);
  for (const hubPage of ['work', 'schedule']) {
    await page.locator(`${SEL.hubSheet} [data-hub-page="${hubPage}"]`).click();
    await page.waitForTimeout(300);
    await snap(`hub-${hubPage}`, false);
  }
  await page.locator(`${SEL.hubSheet} [data-hub-tab="stock"]`).click();
  await page.waitForTimeout(300);
  await snap('hub-inventory', false);
  await page.locator(`${SEL.hubSheet} [data-hub-tab="system"]`).click();
  await page.waitForTimeout(300);
  await snap('hub-save', false);
  const devTab = page.locator(`${SEL.hubSheet} [data-hub-page="developer"]`);
  if ((await devTab.count()) > 0) {
    await devTab.click();
    await page.waitForTimeout(300);
    await snap('hub-developer', false);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await context.close();
  return { states, objectSheet: obj, zones };
}

function judge(s) {
  const ok =
    s.tooSmall.length === 0 &&
    (!s.field || s.hudRatioPct <= MAX_RATIO * 100) &&
    s.buttonTextChars === 0 &&
    s.heroOk &&
    s.statusTextChars === 0 &&
    s.overflow.length === 0 &&
    s.outsideSafe.length === 0 &&
    (!s.field || s.topBandOk);
  return ok;
}

// ---------------------------------------------------------------------------
// Interaction regression checks
// ---------------------------------------------------------------------------

async function interactionChecks(browser, vp) {
  const { context, page } = await newPage(browser, vp);
  const out = { viewport: `${vp.width}x${vp.height}` };
  const box = await canvasBox(page);
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  // Tooltips of every HUD group.
  out.tooltips = {
    topLeft: await longPressTooltip(page, page.locator('.hud-top-left .status-item')),
    roster: await longPressTooltip(page, page.locator(SEL.portraits)),
    lens: await longPressTooltip(page, page.locator(SEL.lens)),
    hub: await longPressTooltip(page, page.locator(SEL.hub)),
    pause: await longPressTooltip(page, page.locator(SEL.pause)),
    speed: await longPressTooltip(page, page.locator(SEL.speed)),
    build: await longPressTooltip(page, page.locator(SEL.build)),
    food: await longPressTooltip(page, page.locator(SEL.food)),
  };
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  out.tooltips.lensPreset = await longPressTooltip(page, page.locator(SEL.presets).last());
  await page.keyboard.press('Escape');
  await page.locator(SEL.build).click();
  await page.waitForTimeout(200);
  out.tooltips.toolTray = await longPressTooltip(page, page.locator(SEL.tray).first());
  out.tooltips.resourceBar = await longPressTooltip(page, page.locator('.hud-resource-bar .status-item'));
  out.tooltips.pass = Object.values(out.tooltips).every((t) => t.pass);

  // Active highlight (build mode button + selected tool).
  const modeAlpha = await backgroundAlpha(page, '.hud-bottom-left .hud-button.active');
  const toolAlpha = await backgroundAlpha(page, '.tool-tray .hud-button.active');
  out.activeHighlight = { modeAlpha, toolAlpha, pass: modeAlpha > 0 && toolAlpha > 0 };

  // ESC: cancel mid-drag -> nothing pending.
  await page.mouse.move(centre.x - 60, centre.y - 30);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(centre.x - 60 + i * 15, centre.y - 30 + i * 6);
  await page.keyboard.press('Escape');
  for (let i = 1; i <= 4; i++) await page.mouse.move(centre.x + 30 + i * 10, centre.y + i * 5);
  await page.mouse.up();
  await page.waitForTimeout(250);
  const confirmAfterEscDrag = await count(page, SEL.confirm);
  // ESC: pending tiles cleared, then back to the view state (roster back, tray gone).
  await mouseDrag(page, { x: centre.x - 60, y: centre.y - 30 }, { x: centre.x + 40, y: centre.y + 30 });
  await page.waitForTimeout(250);
  const confirmAfterDrag = await count(page, SEL.confirm);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const confirmAfterEsc = await count(page, SEL.confirm);
  const trayAfterEsc1 = await count(page, '.tool-tray');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const trayAfterEsc2 = await count(page, '.tool-tray');
  const rosterAfterEsc2 = await count(page, SEL.portraits);
  out.escape = {
    confirmAfterEscDrag,
    confirmAfterDrag,
    confirmAfterEsc,
    trayAfterEsc1,
    trayAfterEsc2,
    rosterAfterEsc2,
    pass:
      confirmAfterEscDrag === 0 &&
      confirmAfterDrag > 0 &&
      confirmAfterEsc === 0 &&
      trayAfterEsc1 > 0 &&
      trayAfterEsc2 === 0 &&
      rosterAfterEsc2 > 0,
  };

  // Right drag pans in build mode without painting; it moves the camera off the hatch (base-return chip).
  await page.locator(SEL.build).click();
  await page.waitForTimeout(200);
  const chipBefore = await count(page, SEL.baseReturn);
  await mouseDrag(page, { x: centre.x, y: centre.y }, { x: centre.x + box.width * 0.45, y: centre.y + box.height * 0.4 }, { button: 'right', steps: 12 });
  await mouseDrag(page, { x: centre.x - 100, y: centre.y - 60 }, { x: centre.x + box.width * 0.4, y: centre.y + box.height * 0.4 }, { button: 'right', steps: 12 });
  await page.waitForTimeout(400);
  const confirmAfterRightDrag = await count(page, SEL.confirm);
  const chipAfter = await count(page, SEL.baseReturn);
  out.rightDragPan = { chipBefore, chipAfter, confirmAfterRightDrag, pass: chipBefore === 0 && chipAfter > 0 && confirmAfterRightDrag === 0 };
  // Base return chip brings the camera back (chip disappears).
  if (chipAfter > 0) await page.locator(SEL.baseReturn).click();
  await page.waitForTimeout(300);
  out.baseReturn = { chipAfterReturn: await count(page, SEL.baseReturn) };
  out.baseReturn.pass = chipAfter > 0 && out.baseReturn.chipAfterReturn === 0;
  // Space + left drag pans in build mode too — right after clicking [건설] (focused HUD button must not take the key).
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator(SEL.build).click();
  await page.waitForTimeout(150);
  await mouseDrag(page, { x: centre.x, y: centre.y }, { x: centre.x + box.width * 0.45, y: centre.y + box.height * 0.4 }, { holdKey: 'Space', steps: 12 });
  await mouseDrag(page, { x: centre.x - 100, y: centre.y - 60 }, { x: centre.x + box.width * 0.4, y: centre.y + box.height * 0.4 }, { holdKey: 'Space', steps: 12 });
  await page.waitForTimeout(400);
  out.spaceDragPan = { confirm: await count(page, SEL.confirm), chip: await count(page, SEL.baseReturn), buildStillActive: (await count(page, '.tool-tray')) > 0 };
  out.spaceDragPan.pass = out.spaceDragPan.confirm === 0 && out.spaceDragPan.chip > 0 && out.spaceDragPan.buildStillActive;
  if (out.spaceDragPan.chip > 0) await page.locator(SEL.baseReturn).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Paint drag released outside the map: zoom out to the minimum (map narrower than the screen), drag from
  // the map to the empty margin left of it, release there; after "clear" nothing stays selected.
  await page.locator(SEL.build).click();
  await page.waitForTimeout(200);
  await page.mouse.move(centre.x, centre.y);
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 600);
  await page.waitForTimeout(200);
  const outsideX = box.x + 20;
  await mouseDrag(page, { x: centre.x, y: centre.y - 40 }, { x: outsideX, y: centre.y - 40 }, { steps: 14 });
  await page.waitForTimeout(300);
  const confirmAfterRelease = await count(page, SEL.confirm);
  if ((await count(page, SEL.clear)) > 0) await page.locator(SEL.clear).first().click();
  await page.waitForTimeout(250);
  const confirmAfterClear = await count(page, SEL.confirm);
  out.dragReleasedOutsideMap = { confirmAfterRelease, confirmAfterClear, pass: confirmAfterClear === 0 };
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  // Back to the base preset for the rest.
  await page.locator(SEL.lens).click();
  await page.locator(SEL.presets).nth(1).click();
  await page.waitForTimeout(150);
  if ((await count(page, SEL.baseReturn)) > 0) await page.locator(SEL.baseReturn).click();
  await page.waitForTimeout(200);

  // Lens presets: strategic becomes active and the bar closes; reopening shows it active.
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.presets).nth(2).click();
  await page.waitForTimeout(200);
  const barClosed = (await count(page, '.hud-lens-bar')) === 0;
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  const strategicActive = await pressed(page, `${SEL.presets} >> nth=2`);
  await page.locator(SEL.presets).nth(1).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  const baseActive = await pressed(page, `${SEL.presets} >> nth=1`);
  await page.keyboard.press('Escape');
  out.lensPresets = { barClosed, strategicActive, baseActive, pass: barClosed && strategicActive && baseActive };

  // W2-1 lens toggles: one lens at a time, the bar closes, a second tap turns it off.
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.lensPower).click();
  await page.waitForTimeout(150);
  const lensBarClosed = (await count(page, '.hud-lens-bar')) === 0;
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  const powerOn = await pressed(page, SEL.lensPower);
  await page.locator(SEL.lensTemp).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  const tempOnly = (await pressed(page, SEL.lensTemp)) && !(await pressed(page, SEL.lensPower));
  await page.locator(SEL.lensTemp).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  const allOff = !(await pressed(page, SEL.lensTemp)) && !(await pressed(page, SEL.lensPower));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  out.lensToggles = { lensBarClosed, powerOn, tempOnly, allOff, pass: lensBarClosed && powerOn && tempOnly && allOff };

  // W2-1 facility flow: [설비] opens the catalog, a living / temp facility lights the temp lens, placing shows [회전].
  await page.locator(SEL.build).click();
  await page.waitForTimeout(200);
  await page.locator(SEL.facility).click();
  await page.waitForTimeout(250);
  const catalogOpen = (await count(page, SEL.facilitySheet)) > 0;
  await page.locator(`${SEL.facilitySheet} .facility-tile[data-building="heater"]`).click();
  await page.waitForTimeout(200);
  const catalogClosed = (await count(page, SEL.facilitySheet)) === 0;
  const fbox = await canvasBox(page);
  await page.mouse.click(fbox.x + fbox.width * 0.5, fbox.y + fbox.height * 0.5);
  await page.waitForTimeout(250);
  const rotateShown = (await count(page, SEL.rotate)) > 0;
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  const autoTempLens = await pressed(page, SEL.lensTemp);
  if (autoTempLens) await page.locator(SEL.lensTemp).click();
  else await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  out.facilityFlow = { catalogOpen, catalogClosed, rotateShown, autoTempLens, pass: catalogOpen && catalogClosed && rotateShown && autoTempLens };

  // W2-3 food indicator (UX-02 / AI-43): a tap opens 관리 허브 › 물자 › 재고 (replaces the W2-2 zone-lens toggle) and
  // leaves the zone lens off; ESC closes the hub. Before it, the first ≡ open of the session shows 정착민 › 개인 (AI-40).
  await page.locator(SEL.hub).click();
  await page.waitForSelector(SEL.hubSheet);
  await page.waitForTimeout(250);
  const firstPersonal =
    (await page.locator(`${SEL.hubSheet} [data-hub-tab="colonists"]`).getAttribute('aria-pressed')) === 'true' &&
    (await page.locator(`${SEL.hubSheet} [data-hub-page="personal"]`).getAttribute('aria-pressed')) === 'true';
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  await page.locator(SEL.food).click();
  await page.waitForTimeout(300);
  const foodHubOpen = (await count(page, SEL.hubSheet)) === 1;
  const foodInventory =
    foodHubOpen &&
    (await page.locator(`${SEL.hubSheet} [data-hub-tab="stock"]`).getAttribute('aria-pressed')) === 'true' &&
    (await page.locator(`${SEL.hubSheet} [data-hub-page="inventory"]`).getAttribute('aria-pressed')) === 'true';
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const foodHubClosed = (await count(page, SEL.hubSheet)) === 0;
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  const foodLensOff = !(await pressed(page, SEL.lensZone));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  out.foodIndicator = {
    firstPersonal,
    foodHubOpen,
    foodInventory,
    foodHubClosed,
    foodLensOff,
    pass: firstPersonal && foodHubOpen && foodInventory && foodHubClosed && foodLensOff,
  };

  // W2-2 [구역 ▸] (UX-07): the 3 zone tools replace the 5 structure tools, the zone lens lights, a pending selection hides the
  // category buttons, and [구역 ▸] again returns to the structure tools.
  await toViewState(page);
  await page.locator(SEL.build).click();
  await page.waitForTimeout(200);
  const structureTools = await count(page, '.tool-tray [data-hud-button]');
  await page.locator(SEL.zones).click();
  await page.waitForTimeout(200);
  const zoneToolCount = await count(page, SEL.zoneTools);
  const trayInZones = await count(page, '.tool-tray [data-hud-button]');
  const zonesActive = await pressed(page, SEL.zones);
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  const autoZoneLens = await pressed(page, SEL.lensZone);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const zbox = await canvasBox(page);
  const zrect = rectPoints(zbox, ZONE_RECTS.stockpile);
  await mouseDrag(page, zrect[0], zrect[1]);
  await page.waitForTimeout(250);
  const pendingHidesCategories =
    (await count(page, SEL.confirm)) > 0 && (await count(page, SEL.zones)) === 0 && (await count(page, SEL.facility)) === 0;
  if ((await count(page, SEL.clear)) > 0) await page.locator(SEL.clear).first().click();
  await page.waitForTimeout(150);
  await page.locator(SEL.zones).click();
  await page.waitForTimeout(200);
  const backToStructure = (await count(page, SEL.zoneTools)) === 0 && (await count(page, '.tool-tray [data-hud-button]')) === structureTools;
  await toViewState(page);
  out.zoneTray = {
    structureTools,
    zoneToolCount,
    trayInZones,
    zonesActive,
    autoZoneLens,
    pendingHidesCategories,
    backToStructure,
    pass: zoneToolCount === 3 && trayInZones === structureTools - 2 && zonesActive && autoZoneLens && pendingHidesCategories && backToStructure,
  };

  // Speed gear 1 -> 3 -> 6 -> 12 -> 1 and its tooltip text; speed tap while paused keeps the pause (OQ-114).
  const speedLabels = [await label(page, SEL.speed)];
  for (let i = 0; i < 4; i++) {
    await page.locator(SEL.speed).click();
    await page.waitForTimeout(120);
    speedLabels.push(await label(page, SEL.speed));
  }
  const expected = ['현재 1× · 누르면 3×', '현재 3× · 누르면 6×', '현재 6× · 누르면 12×', '현재 12× · 누르면 1×', '현재 1× · 누르면 3×'];
  await page.locator(SEL.pause).click();
  await page.waitForTimeout(120);
  const pausedBefore = await pressed(page, SEL.pause);
  await page.locator(SEL.speed).click();
  await page.waitForTimeout(120);
  const pausedAfterSpeed = await pressed(page, SEL.pause);
  const labelWhilePaused = await label(page, SEL.speed);
  await page.locator(SEL.speed).click(); // 3 -> 6
  await page.locator(SEL.speed).click(); // 6 -> 12
  await page.locator(SEL.speed).click(); // 12 -> 1
  await page.locator(SEL.pause).click();
  await page.waitForTimeout(120);
  out.speedGear = {
    speedLabels,
    pausedBefore,
    pausedAfterSpeed,
    labelWhilePaused,
    pass:
      JSON.stringify(speedLabels) === JSON.stringify(expected) &&
      pausedBefore &&
      pausedAfterSpeed &&
      labelWhilePaused === expected[1],
  };

  // Hub: pauses on open, restores on close, remembers the last page.
  const runningBefore = !(await pressed(page, SEL.pause));
  await page.locator(SEL.hub).click();
  await page.waitForSelector(SEL.hubSheet);
  await page.waitForTimeout(250);
  const pausedInHub = await pressed(page, SEL.pause);
  // W2-3 (AI-40): the session remembers 물자 › 재고 from the earlier food-indicator tap; move to 시스템 to test the
  // remembered page again.
  const rememberedStock =
    (await page.locator(`${SEL.hubSheet} [data-hub-tab="stock"]`).getAttribute('aria-pressed')) === 'true' &&
    (await page.locator(`${SEL.hubSheet} [data-hub-page="inventory"]`).getAttribute('aria-pressed')) === 'true';
  await page.locator(`${SEL.hubSheet} [data-hub-tab="system"]`).click();
  await page.waitForTimeout(150);
  const devTab = page.locator(`${SEL.hubSheet} [data-hub-page="developer"]`);
  const hasDevTab = (await devTab.count()) > 0;
  if (hasDevTab) await devTab.click();
  await page.waitForTimeout(150);
  await page.locator(`${SEL.hubSheet} [data-hub-close]`).click();
  await page.waitForTimeout(250);
  const hubClosed = (await count(page, SEL.hubSheet)) === 0;
  const runningAfter = !(await pressed(page, SEL.pause));
  await page.locator(SEL.hub).click();
  await page.waitForSelector(SEL.hubSheet);
  await page.waitForTimeout(150);
  const rememberedPage =
    (await page.locator(`${SEL.hubSheet} [data-hub-tab="system"]`).getAttribute('aria-pressed')) === 'true' &&
    (hasDevTab
      ? (await page.locator(`${SEL.hubSheet} [data-hub-page="developer"]`).getAttribute('aria-pressed')) === 'true'
      : true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const escClosedHub = (await count(page, SEL.hubSheet)) === 0;
  out.hub = {
    runningBefore,
    pausedInHub,
    rememberedStock,
    hubClosed,
    runningAfter,
    rememberedPage,
    escClosedHub,
    pass: runningBefore && pausedInHub && rememberedStock && hubClosed && runningAfter && rememberedPage && escClosedHub,
  };

  // Roster: tap opens the colonist sheet, re-tap closes it; double tap marks the portrait followed.
  const portrait = page.locator(SEL.portraits).first();
  await portrait.click();
  await page.waitForTimeout(DOUBLE_TAP_MS + 100);
  const sheetAfterTap = await count(page, SEL.targetSheet);
  const activeAfterTap = ((await portrait.getAttribute('class')) ?? '').includes('active');
  await portrait.click();
  await page.waitForTimeout(DOUBLE_TAP_MS + 100);
  const sheetAfterRetap = await count(page, SEL.targetSheet);
  await portrait.click();
  await page.waitForTimeout(60);
  await portrait.click();
  await page.waitForTimeout(250);
  const following = ((await portrait.getAttribute('class')) ?? '').includes('following');
  const sheetAfterDouble = await count(page, SEL.targetSheet);
  out.roster = {
    sheetAfterTap,
    activeAfterTap,
    sheetAfterRetap,
    following,
    sheetAfterDouble,
    pass: sheetAfterTap > 0 && activeAfterTap && sheetAfterRetap === 0 && following && sheetAfterDouble > 0,
  };
  // A pan by hand stops following.
  await mouseDrag(page, { x: centre.x + 80, y: centre.y + 40 }, { x: centre.x + 200, y: centre.y + 80 }, { button: 'right' });
  await page.waitForTimeout(200);
  out.roster.followStoppedByPan = !(((await portrait.getAttribute('class')) ?? '').includes('following'));
  out.roster.pass = out.roster.pass && out.roster.followStoppedByPan;
  // Simple right click closes the sheet (one ESC level). Clicked above the centre: at 780x360 the colonist half sheet
  // with the W2-2 needs block reaches its 112px cap and covers centre + 60.
  await page.mouse.click(centre.x + 120, centre.y - 60, { button: 'right' });
  await page.waitForTimeout(200);
  out.rightClickDeselect = { sheetAfter: await count(page, SEL.targetSheet) };
  out.rightClickDeselect.pass = out.roster.sheetAfterDouble > 0 && out.rightClickDeselect.sheetAfter === 0;
  // The sheet's X button closes it and stops following too (D-6, same as ESC / empty ground / roster re-tap).
  await portrait.click();
  await page.waitForTimeout(60);
  await portrait.click();
  await page.waitForTimeout(250);
  const followingBeforeX = ((await portrait.getAttribute('class')) ?? '').includes('following');
  if ((await count(page, SEL.sheetClose)) > 0) await page.locator(SEL.sheetClose).first().click();
  await page.waitForTimeout(200);
  out.sheetCloseStopsFollow = {
    followingBeforeX,
    sheetAfter: await count(page, SEL.targetSheet),
    followingAfter: ((await portrait.getAttribute('class')) ?? '').includes('following'),
  };
  out.sheetCloseStopsFollow.pass =
    out.sheetCloseStopsFollow.followingBeforeX && out.sheetCloseStopsFollow.sheetAfter === 0 && !out.sheetCloseStopsFollow.followingAfter;
  if ((await count(page, SEL.baseReturn)) > 0) await page.locator(SEL.baseReturn).click();
  await page.waitForTimeout(200);

  // Object sheet: open by tapping a natural object, designate with the first verb, sheet closes.
  const obj = await openObjectSheet(page);
  let closedAfterVerb = false;
  if (obj.found) {
    const verbs = page.locator(`${SEL.targetSheet} [data-sheet-verb]`);
    if ((await verbs.count()) > 0) {
      await verbs.first().click();
      await page.waitForTimeout(250);
      closedAfterVerb = (await count(page, SEL.targetSheet)) === 0;
    }
  }
  out.objectSheet = { ...obj, closedAfterVerb, pass: obj.found && closedAfterVerb };

  out.pass = [
    out.tooltips,
    out.activeHighlight,
    out.escape,
    out.rightDragPan,
    out.baseReturn,
    out.spaceDragPan,
    out.dragReleasedOutsideMap,
    out.lensPresets,
    out.lensToggles,
    out.facilityFlow,
    out.foodIndicator,
    out.zoneTray,
    out.speedGear,
    out.hub,
    out.roster,
    out.rightClickDeselect,
    out.sheetCloseStopsFollow,
    out.objectSheet,
  ].every((c) => c.pass);
  await context.close();
  return out;
}

/** Rotate hint: coarse-pointer portrait phone shows it; fine-pointer portrait desktop window does not. */
async function rotateChecks(browser) {
  const phone = await newPage(browser, { width: 393, height: 852 }, { hasTouch: true, isMobile: true, waitHud: false });
  await phone.page.waitForTimeout(600);
  const coarse = await phone.page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const phoneHint = await phone.page.locator('.rotate-hint').count();
  await phone.context.close();
  const desk = await newPage(browser, { width: 700, height: 900 }, { hasTouch: false, isMobile: false, waitHud: false });
  await desk.page.waitForTimeout(600);
  const fine = await desk.page.evaluate(() => !matchMedia('(pointer: coarse)').matches);
  const deskHint = await desk.page.locator('.rotate-hint').count();
  await desk.context.close();
  return { coarse, phoneHint, fine, deskHint, pass: coarse && phoneHint === 1 && fine && deskHint === 0 };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const browser = await chromium.launch();
const report = [];
const interactions = [];
const objectSheets = [];
const zoneFlows = [];
let failed = false;
for (const vp of VIEWPORTS) {
  for (const insets of [null, NOTCH]) {
    for (const scale of SHOTS ? [1, 2] : [1]) {
      const { states, objectSheet, zones } = await measureStates(browser, vp, insets, scale);
      if (scale === 1) objectSheets.push({ viewport: `${vp.width}x${vp.height}`, insets: insets === null ? 'plain' : 'notch', ...objectSheet });
      if (scale === 1) {
        zoneFlows.push({ viewport: `${vp.width}x${vp.height}`, insets: insets === null ? 'plain' : 'notch', ...zones });
        if (!zones.pass) failed = true;
      }
      for (const s of states) {
        s.pass = judge(s);
        if (!s.pass) failed = true;
        report.push(s);
      }
    }
  }
  const checks = await interactionChecks(browser, vp);
  if (!checks.pass) failed = true;
  interactions.push(checks);
}
const rotate = await rotateChecks(browser);
if (!rotate.pass) failed = true;
await browser.close();
console.log(
  JSON.stringify(
    {
      appUrl: APP_URL,
      minTarget: MIN_TARGET,
      rosterMinWidth: ROSTER_MIN_WIDTH,
      maxRatioPct: MAX_RATIO * 100,
      topBandMaxPx: TOP_BAND_MAX,
      notchInsets: NOTCH,
      heroLabels: HERO_LABELS,
      results: report,
      objectSheets,
      zoneFlows,
      interactions,
      rotate,
    },
    null,
    2,
  ),
);
process.exit(failed ? 1 : 0);
