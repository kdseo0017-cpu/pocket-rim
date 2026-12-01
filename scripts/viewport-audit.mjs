#!/usr/bin/env node
/**
 * ARCH-15 viewport audit for the field HUD (landscape 852x393 and 780x360).
 *
 * Usage:
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/viewport-audit.mjs http://localhost:4173 [screenshotDir]
 * Needs Playwright with Chromium (not a project dependency; e.g. `npx -p playwright node scripts/viewport-audit.mjs`).
 *
 * Measured per viewport and HUD state (select mode / build mode with a 2-step selection / designate mode):
 *   1) smallest field HUD touch target ([data-hud-button]) — must be >= 44x44 px
 *   2) field HUD screen share = union area of [data-hud="field"] boxes / viewport area — must be <= 20%
 *   3) visible text characters inside field HUD buttons, digits excluded (badges) — must be 0;
 *      plus non-digit text in the status bar (only digits and ':' allowed)
 *   4) text overflow: elements in the field HUD / opened sheets whose content overflows their box, or HUD boxes
 *      leaving the viewport — must be 0
 * Interaction regression checks per viewport (PR #9 review):
 *   - long-press tooltips of the status bar, left rail, right rail and tool tray show unclipped in the viewport
 *   - active mode / tool buttons keep a non-transparent highlight background
 *   - a tile-selection drag released outside the map leaves no stuck preview (after "clear" no confirm button)
 * Prints one JSON report; exit code 1 when any check fails.
 */
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const SHOTS = process.argv[3] ?? null;
const VIEWPORTS = [
  { width: 852, height: 393 },
  { width: 780, height: 360 },
];
const MIN_TARGET = 44;
const MAX_RATIO = 0.2;

function measure() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const groups = [...document.querySelectorAll('[data-hud="field"]')];
  const buttons = [...document.querySelectorAll('[data-hud-button]')].filter((b) => b.getClientRects().length > 0);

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
    return { label: b.getAttribute('aria-label'), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
  });
  const minW = Math.min(...sizes.map((s) => s.w));
  const minH = Math.min(...sizes.map((s) => s.h));
  const tooSmall = sizes.filter((s) => s.w < 44 || s.h < 44);

  const buttonText = buttons
    .map((b) => ({ label: b.getAttribute('aria-label'), text: (b.innerText ?? '').replace(/[\d\s]/g, '') }))
    .filter((t) => t.text.length > 0);
  const statusText = groups
    .filter((g) => !g.querySelector('[data-hud-button]'))
    .map((g) => (g.innerText ?? '').replace(/[\d\s:]/g, ''))
    .join('');

  const overflow = [];
  const scope = [...groups, ...document.querySelectorAll('[data-sheet]')];
  for (const root of scope) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!(el instanceof HTMLElement) || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      const scrolls = style.overflowY === 'auto' || style.overflowY === 'scroll';
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) overflow.push({ el: el.className || el.tagName, axis: 'x', text: el.innerText?.slice(0, 30) });
      if (!scrolls && el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0) overflow.push({ el: el.className || el.tagName, axis: 'y', text: el.innerText?.slice(0, 30) });
    }
  }
  for (const g of groups) {
    const r = g.getBoundingClientRect();
    if (r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5) overflow.push({ el: g.className, axis: 'viewport' });
  }

  return {
    viewport: `${vw}x${vh}`,
    hudGroups: groups.length,
    buttons: buttons.length,
    minTarget: `${minW}x${minH}`,
    tooSmall,
    hudRatioPct: Math.round((covered / (vw * vh)) * 1000) / 10,
    buttonTextChars: buttonText.reduce((n, t) => n + t.text.length, 0),
    buttonText,
    statusTextChars: statusText.length,
    overflow,
  };
}

async function clickHud(page, label) {
  await page.locator(`[data-hud-button][aria-label="${label}"]`).first().click();
}

async function dragOnCanvas(page, from, to) {
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  const a = { x: box.x + box.width * from[0], y: box.y + box.height * from[1] };
  const b = { x: box.x + box.width * to[0], y: box.y + box.height * to[1] };
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
  await page.mouse.up();
}

/** Long-presses `locator` and reports whether its tooltip shows unclipped inside the viewport. */
async function longPressTooltip(page, locator, ms) {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms + 200);
  const result = await page.evaluate(() => {
    const tip = document.querySelector('.tooltip');
    if (tip === null) return { shown: false, inView: false, clipped: false };
    const r = tip.getBoundingClientRect();
    const inView = r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
    // Clipped when an ancestor with non-visible overflow does not contain the tooltip box.
    let clipped = false;
    for (let el = tip.parentElement; el !== null && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const a = el.getBoundingClientRect();
      if (r.left < a.left - 0.5 || r.right > a.right + 0.5 || r.top < a.top - 0.5 || r.bottom > a.bottom + 0.5) clipped = true;
    }
    return { shown: true, inView, clipped };
  });
  await page.mouse.up();
  await page.waitForTimeout(150);
  return { ...result, pass: result.shown && result.inView && !result.clipped };
}

/** Computed background alpha of an element (0 = transparent). */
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

/**
 * Regression checks (Antigravity PR #9 review):
 *  - long-press tooltips of the status bar, both rails and the tool tray are shown unclipped (ARCH-15)
 *  - active mode / tool buttons keep their highlight background
 *  - a selection drag released outside the map leaves no stuck drag preview: after "clear" no tiles remain
 */
async function interactionChecks(browser, vp) {
  const context = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: true });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-hud="field"]');
  await page.waitForTimeout(400);
  const longPressMs = 450;
  const out = { viewport: `${vp.width}x${vp.height}` };
  out.tooltipStatus = await longPressTooltip(page, page.locator('.status-bar .status-item').first(), longPressMs);
  out.tooltipLeftRail = await longPressTooltip(page, page.locator('.left-rail [data-hud-button]').first(), longPressMs);
  out.tooltipRightRail = await longPressTooltip(page, page.locator('.right-rail [data-hud-button]').first(), longPressMs);
  // Build mode: 2nd left-rail button.
  await page.locator('.left-rail [data-hud-button]').nth(1).click();
  await page.waitForTimeout(250);
  out.tooltipToolTray = await longPressTooltip(page, page.locator('.tool-tray [data-hud-button]').first(), longPressMs);
  const modeAlpha = await backgroundAlpha(page, '.left-rail .hud-button.active');
  const toolAlpha = await backgroundAlpha(page, '.tool-tray .hud-button.active');
  out.activeHighlight = { modeAlpha, toolAlpha, pass: modeAlpha > 0 && toolAlpha > 0 };
  // Zoom out to the minimum so the map is narrower than the screen, then drag from the map centre to the
  // empty margin left of the map (between the left rail and the map) and release there.
  const canvas = await page.locator('canvas').first().boundingBox();
  const cx = canvas.x + canvas.width / 2;
  const cy = canvas.y + canvas.height / 2;
  await page.mouse.move(cx, cy);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 600);
  await page.waitForTimeout(200);
  const outsideX = canvas.x + 110;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(cx + ((outsideX - cx) * i) / 12, cy);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const confirmAfterRelease = await page.locator('.tool-tray .tone-confirm').count();
  const clear = page.locator('.tool-tray .tone-danger');
  if ((await clear.count()) > 0) await clear.first().click();
  await page.waitForTimeout(300);
  const confirmAfterClear = await page.locator('.tool-tray .tone-confirm').count();
  out.dragReleasedOutsideMap = { confirmAfterRelease, confirmAfterClear, pass: confirmAfterClear === 0 };
  out.pass = [
    out.tooltipStatus,
    out.tooltipLeftRail,
    out.tooltipRightRail,
    out.tooltipToolTray,
    out.activeHighlight,
    out.dragReleasedOutsideMap,
  ].every((c) => c.pass);
  await context.close();
  return out;
}

const browser = await chromium.launch();
const report = [];
const interactions = [];
let failed = false;
for (const vp of VIEWPORTS) {
  for (const scale of SHOTS ? [1, 2] : [1]) {
    const context = await browser.newContext({ viewport: vp, deviceScaleFactor: scale, hasTouch: true });
    const page = await context.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-hud="field"]');
    await page.waitForTimeout(600);
    const tips = await page.evaluate(() =>
      [...document.querySelectorAll('[data-hud-button]')].map((b) => b.getAttribute('aria-label')),
    );
    const states = [];
    const snap = async (name) => {
      if (scale === 1) {
        const m = await page.evaluate(measure);
        states.push({ state: name, ...m });
      }
      if (SHOTS && scale === 2) await page.screenshot({ path: `${SHOTS}/${vp.width}x${vp.height}-${name}.png` });
    };
    await snap('select');
    // Build mode (2nd left-rail button) with a dragged 2-step selection.
    await clickHud(page, tips[1]);
    await page.waitForTimeout(200);
    await dragOnCanvas(page, [0.45, 0.4], [0.6, 0.62]);
    await page.waitForTimeout(400);
    await snap('build-selection');
    // Designate mode (3rd left-rail button).
    const tips2 = await page.evaluate(() =>
      [...document.querySelectorAll('[data-hud-button]')].map((b) => b.getAttribute('aria-label')),
    );
    await clickHud(page, tips2[2]);
    await page.waitForTimeout(300);
    await snap('designate');
    // Sheets: debug (4th) and save (5th) left-rail buttons — overflow inside opened sheets.
    for (const [index, name] of [
      [3, 'debug-sheet'],
      [4, 'save-sheet'],
    ]) {
      const t = await page.evaluate(() =>
        [...document.querySelectorAll('[data-hud-button]')].map((b) => b.getAttribute('aria-label')),
      );
      await clickHud(page, t[index]);
      await page.waitForSelector('[data-sheet]');
      await page.waitForTimeout(400);
      await snap(name);
      await page.locator('[data-sheet] button').first().click();
      await page.waitForTimeout(200);
    }
    for (const s of states) {
      const field = !s.state.endsWith('sheet');
      const ok =
        s.tooSmall.length === 0 &&
        (!field || s.hudRatioPct <= MAX_RATIO * 100) &&
        s.buttonTextChars === 0 &&
        s.statusTextChars === 0 &&
        s.overflow.length === 0;
      s.pass = ok;
      if (!ok) failed = true;
      report.push(s);
    }
    await context.close();
  }
  const checks = await interactionChecks(browser, vp);
  if (!checks.pass) failed = true;
  interactions.push(checks);
}
await browser.close();
console.log(
  JSON.stringify({ minTarget: MIN_TARGET, maxRatioPct: MAX_RATIO * 100, results: report, interactions }, null, 2),
);
process.exit(failed ? 1 : 0);
