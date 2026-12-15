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
 * Renderer (W2, director 2026-12-13: the WebGL2 world layer is the app's default): the audit opens every URL without a
 * `renderer` query (= GL world + 2D overlay). `AUDIT_RENDERER=2d node scripts/viewport-audit.mjs ...` adds
 * `renderer=2d` to every URL (the Canvas 2D safety net). The report's `renderer` block records which layer drew the
 * field (`.game-canvas-gl` visible = the GL world drew; hidden = the 2D fallback, e.g. no WebGL2 in the browser) — in
 * GL mode the check passes when the GL world drew, in 2D mode when the GL canvas never appeared.
 *
 * Every viewport is measured twice: plain (no insets) and "notch" — the app's safe-area CSS variables
 * (--safe-top/right/bottom/left, which default to env(safe-area-inset-*)) are overridden with the landscape
 * iPhone insets confirmed on device for OQ-117 (2026-12-02: left/right 59 px, bottom 21 px).
 *
 * Per viewport x inset mode x HUD state (view / colonist sheet with the W2-2 needs block / lens bar / power / temp / zone
 * lens / object sheet / build + 2-step selection / build after a placement ([되돌리기]) / facility catalog + placement /
 * W2-2 [구역 ▸] tools + zone selection / stockpile and growing zone sheets (half, full) / command / W2-3 hub 정착민 › 개인 ·
 * 작업 · 일과 / 물자 › 재고 / hub save page / hub
 * developer page / W2-4 locked catalog tile tooltip (RES-32) / hub 연구 (fresh, a selected node) · 생산 (empty state, then a
 * built electric stove card with two bills — RES-40/41) / the colonist sheet and 정착민 › 개인 carry the mood block (MOOD-41)
 * and the roster the mood ring (MOOD-40)):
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
 *   - W2-5 P1a-02 / WLD-117~119 (alert scenario, fresh page: 개발자 › +1일 × 8 = hunger -> mood + food chips, then torso
 *     damage on colonist 1 until death = injury chip + central death banner; one more +1일 = two starvation deaths, `+2`):
 *     states `alerts` (3 chips + banner) and `alerts-multi` (`+2`) are measured like every other state — the banner
 *     ([data-hud="alert"], an emergency overlay outside the 20% field budget) must stay inside the safe area, without
 *     overflow, its icon-only buttons >= 44 px; interactions: exactly the 3 chips food / injury / mood, the death left the
 *     game paused at 1x, chip long-press tooltip, [현장 점프] keeps the banner, food chip tap lights the zone lens, injury
 *     chip tap opens the colonist sheet, a horizontal swipe hides the mood chip, [확인] walks the queue (+2, +1, none)
 *     and the pause stays
 *   - W2-6 P1a-07 / AI-36 / AI-37 start screen [해치 개방] (data-hud="setup", a full-screen overlay outside the 20% field
 *     budget): states `setup` (fresh `?seed=1&setup=1`), `setup-locked` (slot 1 locked + one [다시 뽑기]) and
 *     `setup-newgame` (`?seed=1` field -> ≡ › 시스템 › 저장 › [새 게임], [닫기] shown) are measured with their own rules —
 *     every button hit box >= 44 px, buttons / cards / flaw badge inside the safe area (notch), no text overflow, no
 *     vertical scroll, cards = colonistCount, the A-03 background loaded, no visible field HUD; interactions: `?seed=1`
 *     still opens the field HUD directly, the first start screen ignores ESC / right click (no [닫기]), lock tap /
 *     move / release (never two locks), [다시 뽑기] keeps the locked card and changes another, [해치 개방] = field HUD at
 *     `Day 1 · 06:00`, unpaused, 1x, hatch on screen; [새 게임] -> [닫기] restores the pre-hub pause / speed (paused 3x)
 *     with the same clock and the hub closed, ESC restores running 1x without the world running behind the overlay,
 *     right click cancels too, [새 게임] on day 2 -> [해치 개방] = day 1 06:00 unpaused 1x
 *   - PR-W3-3A minimal combat HUD (UX-04 / UX-06 / UX-08 / UX-12 / UX-14, P1b-01~03 subset) on its own entry
 *     `?preset=raid` (WLD-140 raid-imminent base; the `?seed=1&raids=0` path above is unchanged): states `raid-warning`
 *     (raid banner + urgent [전투준비] + [기지 지원]), `raid-support` ([기지 지원] popup, a sheet), `raid-aim` (pulse picked:
 *     aim hint alert + [취소]), `raid-sheet` (colonist sheet with [징집]), PR-W3-3B `raid-muster` ([전투 준비 시트], a
 *     sheet), `raid-combat` (mustered, raiders on the map, reached at 12×), PR-W3-3B `raid-dismiss` ([소집해제] confirm
 *     bubble, an alert) and `raid-result` (PR-W3-3B result card, an alert) are measured like every other state — the
 *     banner / controls are field HUD inside the 20% budget with the hero label as the only lettered button;
 *     interactions: `?seed=1&raids=0` shows no combat HUD, the preset opens in warning with the urgent hero,
 *     [기지 지원] pauses and ESC closes it and resumes, a pulse long press shows the two-layer tooltip ([자세히] → number
 *     lines, inside the viewport, an outside tap closes it), a picked pulse aims and ESC cancels, the hero opens the
 *     paused sheet (two estimates, ESC closes and resumes), a sheet choice musters, [소집해제] asks first (cancel keeps,
 *     confirm dismisses), the raid start drops 12× to 1× (UX-06), and the start screen [전투 테스트 바로 시작] enters
 *     the preset
 * Prints one JSON report; exit code 1 when any check fails.
 */
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://localhost:4173';
/** W2: '' = the app default (GL world layer), '2d' = `?renderer=2d` on every URL. */
const RENDERER = process.env.AUDIT_RENDERER === '2d' ? '2d' : 'gl';
const withRenderer = (url) => {
  if (RENDERER === '2d') url.searchParams.set('renderer', '2d');
  return url;
};
/**
 * Deterministic map for every run (the app reads `?seed=<integer>`, otherwise it picks a random seed).
 * PR-W3-2A: `raids=0` keeps the audited sessions raid-free (STY-02 switch, world.md §10) — the W2-5 alert scenario
 * skips 8 game days to starve a colonist, and the first raids (day 2~3) would otherwise wipe the undefended colony.
 */
const APP_URL = (() => {
  const url = withRenderer(new URL(BASE));
  url.searchParams.set('seed', '1');
  url.searchParams.set('raids', '0');
  return url.toString();
})();
/** W2-6 AI-36: the deterministic start screen (`?seed=1&setup=1`); plain `?seed=1` keeps opening the field HUD. */
const SETUP_URL = (() => {
  const url = new URL(APP_URL);
  url.searchParams.set('setup', '1');
  return url.toString();
})();
/**
 * PR-W3-3A WLD-140: the raid playtest preset (`?preset=raid`, seed-1 canyon map, raid 40 s out). Its own entry: the
 * `?seed=1&raids=0` APP_URL audit path above is unchanged.
 */
const RAID_URL = (() => {
  const url = withRenderer(new URL(BASE));
  url.searchParams.set('preset', 'raid');
  return url.toString();
})();
const SHOTS = process.argv[3] ?? null;
const VIEWPORTS = [
  { width: 852, height: 393 },
  { width: 780, height: 360 },
];
/** UX-16 v4 combat profile (director 2026-12-13): the base device 932x430 plus the two small landscape phones. */
const COMBAT_VIEWPORTS = [{ width: 932, height: 430 }, ...VIEWPORTS];
/** UX-16 v4 combat budgets: top band <= 12% of the height, dock band (slot faces included) <= 25%, field >= 60% (932x430). */
const COMBAT_TOP_MAX = 0.12;
const COMBAT_DOCK_MAX = 0.25;
const COMBAT_FIELD_MIN = 0.6;
/** UX-12 v4 director-approved words on the combat screen (everything else is digits / signs). */
const COMBAT_WORDS = { cover: '엄폐', waiting: '대기', provisional: '임시' };
const COMBAT_TIMER = String.raw`^(교전|돌격까지|도착까지) \d+:\d{2}$`;
const MIN_TARGET = 44;
/** ARCH-15 / UX-03: roster portrait hit boxes may narrow to 36~40 px wide (height stays MIN_TARGET). */
const ROSTER_MIN_WIDTH = 36;
const MAX_RATIO = 0.2;
/**
 * UX-16 temporary exception (director 2026-12-15, siege S2 `[방어 ▸]`; removed with the UI overhaul): only the 780x360
 * build tray at its widest (9 slots) may cover up to EXCEPTION_MAX_RATIO of the field (measured 20.7~20.8%). Matched
 * exactly by viewport x insets x state name; every other viewport / state keeps MAX_RATIO.
 */
const EXCEPTION_MAX_RATIO = 0.21;
const EXCEPTION_LABEL = '예외(UX-16 임시)';
const RATIO_EXCEPTIONS = ['plain', 'notch'].flatMap((insets) =>
  ['build-undo', 'facility-catalog', 'facility-catalog-locked'].map((state) => ({ viewport: '780x360', insets, state })),
);
/** The field HUD ratio cap for one measured state (UX-16 + its temporary exception list). */
function ratioCap(s) {
  return RATIO_EXCEPTIONS.some((e) => e.viewport === s.viewport && e.insets === s.insets && e.state === s.state)
    ? EXCEPTION_MAX_RATIO
    : MAX_RATIO;
}
/** OQ-117 values confirmed on device (UX-16, 2026-12-02): landscape iPhone notch / home bar insets, top band budget. */
const NOTCH = { top: 0, right: 59, bottom: 21, left: 59 };
const TOP_BAND_MAX = 52;
const HERO_LABELS = ['전투준비', '소집해제'];
/** AI-43 / WLD-16: the top-left date-clock `Day N · HH:MM` is the one allowed lettered status token (W2-3). */
const STATUS_DAY_CLOCK = String.raw`Day\s+\d+\s+·\s+\d{2}:\d{2}`;
const LONG_PRESS_MS = 450;
/** W2-6 AI-37: cards on the start screen = SIM_CONFIG.world.colonistCount (src/data/worldConfig.ts). */
const COLONIST_COUNT = 3;
/** AI-36 / WLD-16: the confirmed world starts at tick 0 = day 1 06:00 (startHour). */
const DAY1_CLOCK = 'Day 1 · 06:00';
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
  // W2-5 emergency overlays (death banner): not field HUD (no share budget), but overflow / safe area apply.
  const alerts = [...document.querySelectorAll('[data-hud="alert"]')].filter(visible);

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
        .replace(/[\d\s:/+\-.\u2014]/g, ''); // '—' = "no value" placeholder of a numeric slot (food days with no eaters)
    })
    .join('');

  // 4) overflow inside the field HUD and opened sheets; HUD boxes leaving the viewport. An open tooltip is an overlay,
  // not text overflow: it is hidden while measuring so the box that anchors it (W2-4 locked catalog tile) is judged
  // on its own content.
  const overflow = [];
  const openTips = [...document.querySelectorAll('.tooltip')].filter((t) => t instanceof HTMLElement);
  const tipDisplay = openTips.map((t) => t.style.display);
  for (const t of openTips) t.style.display = 'none';
  for (const root of [...groups, ...sheets, ...alerts]) {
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
  openTips.forEach((t, i) => {
    t.style.display = tipDisplay[i] ?? '';
  });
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
  for (const g of [...groups, ...alerts]) {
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
    alerts: alerts.length,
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
  rotate: '.context-bar .context-rotate',
  placeClear: '.context-bar .context-placeClear',
  lineSelect: '.context-bar .context-lineSelect',
  lineRemove: '.context-bar .context-lineRemove',
  facilitySheet: '[data-sheet="facility"]',
  lensZone: '.hud-lens-bar [data-hud-button] >> nth=5',
  food: '.hud-top-left-row2 [data-hud-button] >> nth=1',
  zones: '.tool-tray .tool-zones',
  zoneTools: '.tool-tray .tool-zone',
  zoneSheet: '[data-sheet="target"][data-target-kind="zone"]',
  chips: '[data-hud-chips] [data-chip-cause]',
  banner: '[data-death-banner]',
  bannerJump: '[data-death-banner] [data-hud-button] >> nth=0',
  bannerConfirm: '[data-death-banner] [data-hud-button] >> nth=1',
  bannerMore: '[data-death-banner] [data-death-more]',
  colonistSheet: '[data-sheet="target"][data-target-kind="colonist"]',
};
/** CoC build UI card row (director 2026-12-13): the category tab each audited card lives in. */
const CARD_TAB = {
  heater: 'livingTemp',
  cooler: 'livingTemp',
  bed: 'livingTemp',
  lamp: 'livingTemp',
  electricStove: 'production',
};

/** Clicks a card of the bottom build card row (its category tab first); `force` for an aria-disabled locked card. */
async function pickCard(page, kind, { force = false } = {}) {
  const tab = CARD_TAB[kind];
  if (tab !== undefined) {
    await page.locator(`${SEL.facilitySheet} .build-cards-tab[data-category="${tab}"]`).click();
    await page.waitForTimeout(120);
  }
  await page.locator(`${SEL.facilitySheet} .facility-tile[data-building="${kind}"]`).click({ force });
}

/** True when two DOMRect-like boxes overlap (by more than half a pixel). */
function boxesOverlap(a, b) {
  return a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
}

/** W2-5 alert scenario: developer +1 day presses until hunger raises the mood / food chips (seed 1: day 8). */
const HUNGER_SKIP_DAYS = 8;
/** Developer torso hits (10 damage each) at most, until colonist 1 dies. */
const MAX_DAMAGE_HITS = 30;

async function newPage(browser, vp, options = {}) {
  const context = await browser.newContext({
    viewport: vp,
    deviceScaleFactor: options.scale ?? 1,
    hasTouch: options.hasTouch ?? true,
    isMobile: options.isMobile ?? false,
  });
  const page = await context.newPage();
  await page.goto(options.url ?? APP_URL, { waitUntil: 'networkidle' });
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

/**
 * Two taps 60 ms apart at the locator's centre (UX-03 double tap, viewConfig.doubleTapMs 300). Raw mouse clicks, not
 * locator.click(): the actionability wait of locator.click() sits out two animation frames, and with the GL world
 * drawn by the CPU (SwiftShader in headless Chromium, ~270 ms a frame) that alone spread the taps to ~600 ms.
 */
async function doubleTap(page, locator) {
  const box = await locator.first().boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.click(x, y);
  await page.waitForTimeout(60);
  await page.mouse.click(x, y);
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

/**
 * W2-2 zone rectangles (canvas fractions): soil next to the hatch on seed 1, clear of the HUD at both viewports.
 * PR-W3-0: on the seed-1 canyon map an inner rock outcrop sits west of the hatch, so the stockpile moved south-west
 * of the hatch room (the growing rectangle is still on soil).
 */
const ZONE_RECTS = {
  stockpile: [0.36, 0.66, 0.44, 0.76],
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
  // W2-1 facility catalog half-sheet (UX-07) and a facility placement with [회전].
  await page.locator(SEL.facility).click();
  await page.waitForSelector(SEL.facilitySheet);
  await page.waitForTimeout(250);
  await snap('facility-catalog', true);
  // W2-4 RES-32: on a fresh game the climate facilities are research-locked; a tap only shows the tooltip (forced:
  // the locked tile is aria-disabled). The placement below uses the always-unlocked bed (rotatable, 생활/온도).
  await pickCard(page, 'cooler', { force: true });
  await page.waitForTimeout(200);
  await snap('facility-catalog-locked', true);
  await pickCard(page, 'bed');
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
  // W2-4 RES-30 / RES-40: 연구 (fresh, then the first available node selected) and 생산 (empty state).
  await page.locator(`${SEL.hubSheet} [data-hub-tab="research"]`).click();
  await page.waitForTimeout(300);
  await snap('hub-research', false);
  await page.locator(`${SEL.hubSheet} [data-research-node][data-status="available"]`).first().click();
  await page.waitForTimeout(300);
  await snap('hub-research-active', false);
  await page.locator(`${SEL.hubSheet} [data-hub-tab="production"]`).click();
  await page.waitForTimeout(300);
  await snap('hub-production-empty', false);
  await page.locator(`${SEL.hubSheet} [data-hub-tab="stock"]`).click();
  await page.waitForTimeout(300);
  await snap('hub-inventory', false);
  await page.locator(`${SEL.hubSheet} [data-hub-tab="system"]`).click();
  await page.waitForTimeout(300);
  await snap('hub-save', false);
  // PR-W3-3B 시스템 › 설정 (sound toggle).
  await page.locator(`${SEL.hubSheet} [data-hub-page="settings"]`).click();
  await page.waitForTimeout(300);
  await snap('hub-settings', false);
  const devTab = page.locator(`${SEL.hubSheet} [data-hub-page="developer"]`);
  if ((await devTab.count()) > 0) {
    await devTab.click();
    await page.waitForTimeout(300);
    await snap('hub-developer', false);
  }
  const production = await productionScenario(page, box);
  if (production.built) await snap('hub-production', false);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await context.close();
  return { states, objectSheet: obj, zones, production };
}

/**
 * W2-4 RES-40 / RES-41: 개발자 › 자원 추가 (steel, parts) + 연구 완료 (electricCooking) -> place an electric stove (catalog,
 * map centre, [확정]) ->
 * skip game days on the developer page until the colonists finish it -> 생산 card; adds two bills so the card shows the
 * order numbers, mode chips and ▲ / ▼. Starts and ends with the hub open (developer page / 생산 tab).
 */
async function productionScenario(page, box) {
  const out = { unlocked: false, placed: false, built: false, bills: 0, moveButtons: 0, pass: false };
  const complete = page.locator(`${SEL.hubSheet} [data-debug="completeResearch"]`);
  if ((await complete.count()) === 0) return out;
  // The stove costs steel and parts the starting stock may lack: 개발자 › 자원 추가 (RESOURCE_IDS order: wood, stone,
  // steel, parts) adds both before the placement.
  const addRow = page.locator(`${SEL.hubSheet} .sheet-row`, { has: page.getByRole('button', { name: /\+\d+$/ }) });
  for (const index of [2, 3]) {
    await addRow.getByRole('button').nth(index).click();
    await page.waitForTimeout(100);
  }
  await page
    .locator(`${SEL.hubSheet} section`, { has: page.locator('[data-debug="completeResearch"]') })
    .locator('select')
    .selectOption('electricCooking');
  await complete.click();
  await page.waitForTimeout(200);
  await page.locator(`${SEL.hubSheet} [data-hub-tab="production"]`).click();
  await page.waitForTimeout(200);
  out.unlocked = (await count(page, `${SEL.hubSheet} [data-production-empty] span`)) === 1;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.locator(SEL.build).click();
  await page.waitForTimeout(200);
  await page.locator(SEL.facility).click();
  await page.waitForSelector(SEL.facilitySheet);
  await pickCard(page, 'electricStove');
  await page.waitForTimeout(200);
  for (const [fx, fy] of [[0.5, 0.5], [0.56, 0.44], [0.62, 0.5], [0.5, 0.36]]) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(200);
    if (await confirmIfValid(page)) {
      out.placed = true;
      break;
    }
  }
  await toViewState(page);
  if (!out.placed) return out;
  await page.locator(SEL.hub).click();
  await page.waitForSelector(SEL.hubSheet);
  await page.locator(`${SEL.hubSheet} [data-hub-tab="system"]`).click();
  await page.waitForTimeout(150);
  await page.locator(`${SEL.hubSheet} [data-hub-page="developer"]`).click();
  await page.waitForTimeout(150);
  const skipRow = page.locator(`${SEL.hubSheet} .sheet-row`, { has: page.getByRole('button', { name: /^\+6/ }) });
  for (let day = 0; day < 4 && !out.built; day++) {
    await skipRow.getByRole('button').last().click();
    await page.waitForTimeout(400);
    await page.locator(`${SEL.hubSheet} [data-hub-tab="production"]`).click();
    await page.waitForTimeout(200);
    out.built = (await count(page, `${SEL.hubSheet} [data-production-card]`)) > 0;
    if (!out.built) {
      await page.locator(`${SEL.hubSheet} [data-hub-tab="system"]`).click();
      await page.waitForTimeout(150);
    }
  }
  if (!out.built) return out;
  const addBill = page.locator(`${SEL.hubSheet} [data-production-card] [data-sheet-verb="addBill"]`).first();
  for (let i = 0; i < 2; i++) {
    await addBill.click();
    await page.waitForTimeout(200);
  }
  out.bills = await count(page, `${SEL.hubSheet} [data-production-card] .bill-row`);
  out.moveButtons = await count(page, `${SEL.hubSheet} [data-production-card] [data-bill-move]`);
  out.pass = out.unlocked && out.placed && out.built && out.bills === 2 && out.moveButtons === 2;
  return out;
}

/** Opens 관리 허브 › 시스템 › 개발자 (the hub pauses the game). */
async function openDeveloperPage(page) {
  await page.locator(SEL.hub).click();
  await page.waitForSelector(SEL.hubSheet);
  await page.locator(`${SEL.hubSheet} [data-hub-tab="system"]`).click();
  await page.waitForTimeout(150);
  await page.locator(`${SEL.hubSheet} [data-hub-page="developer"]`).click();
  await page.waitForTimeout(150);
}

async function skipDays(page, days) {
  const skipRow = page.locator(`${SEL.hubSheet} .sheet-row`, { has: page.getByRole('button', { name: /^\+6/ }) });
  for (let d = 0; d < days; d++) {
    await skipRow.getByRole('button').last().click();
    await page.waitForTimeout(300);
  }
}

/**
 * W2-5 WLD-117~119 phase 1: hunger days (mood + food chips), then torso hits on colonist 1 until the death banner
 * appears (injury chip); closes the hub. Phase 2 (`more`): one more day starves the two others (`+2`).
 */
async function deathScenario(page, phase) {
  await openDeveloperPage(page);
  if (phase === 'first') {
    await skipDays(page, HUNGER_SKIP_DAYS);
    const damage = page.locator(`${SEL.hubSheet} section`, { has: page.locator('select option[value="torso"]') });
    await damage.locator('select').nth(0).selectOption({ index: 0 });
    await damage.locator('select').nth(1).selectOption('torso');
    for (let i = 0; i < MAX_DAMAGE_HITS && (await count(page, SEL.banner)) === 0; i++) {
      await damage.getByRole('button').last().click();
      await page.waitForTimeout(120);
    }
  } else {
    await skipDays(page, 1);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if ((await count(page, SEL.hubSheet)) > 0) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
}

/** W2-5: measured states `alerts` (3 chips + banner) and `alerts-multi` (banner `+2`) on a fresh page. */
async function alertStates(browser, vp, insets, scale) {
  const { context, page } = await newPage(browser, vp, { insets, scale });
  const tag = insets === null ? 'plain' : 'notch';
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  const states = [];
  const snap = async (name) => {
    if (scale === 1) {
      const m = await page.evaluate(measure, {
        insets: insets ?? zero,
        heroLabels: HERO_LABELS,
        statusDayClock: STATUS_DAY_CLOCK,
        topBandMax: TOP_BAND_MAX,
        minTarget: MIN_TARGET,
        rosterMinWidth: ROSTER_MIN_WIDTH,
      });
      const present = (await count(page, SEL.banner)) === 1 && (await count(page, SEL.chips)) > 0;
      states.push({ state: name, insets: tag, field: true, alertPresent: present, ...m });
    }
    if (SHOTS && scale === 2) await page.screenshot({ path: `${SHOTS}/${vp.width}x${vp.height}-${tag}-${name}.png` });
  };
  await deathScenario(page, 'first');
  await snap('alerts');
  await deathScenario(page, 'more');
  await snap('alerts-multi');
  await context.close();
  return states;
}

/** W2-5 WLD-117~119 interaction checks (plain insets). */
async function alertChecks(browser, vp) {
  const { context, page } = await newPage(browser, vp);
  const out = {};
  const speedLabel = async () => (await page.locator(SEL.speed).getAttribute('aria-label')) ?? '';
  const chipCauses = async () =>
    page.locator(SEL.chips).evaluateAll((els) => els.map((e) => e.getAttribute('data-chip-cause')));
  await deathScenario(page, 'first');
  const causes = await chipCauses();
  out.chips = { causes, pass: [...causes].sort().join(',') === 'food,injury,mood' };
  out.emergencyPause = { paused: await pressed(page, SEL.pause), speed: await speedLabel() };
  out.emergencyPause.pass = out.emergencyPause.paused && out.emergencyPause.speed.startsWith('현재 1×');
  out.chipTooltip = await longPressTooltip(page, page.locator(`${SEL.chips}[data-chip-cause="mood"]`));
  await page.locator(SEL.bannerJump).click();
  await page.waitForTimeout(200);
  out.bannerJump = { bannerAfter: await count(page, SEL.banner) };
  out.bannerJump.pass = out.bannerJump.bannerAfter === 1;
  await page.locator(`${SEL.chips}[data-chip-cause="food"]`).click();
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape'); // close the colonist sheet the food chip may have opened (incapacitated colonist)
  await page.waitForTimeout(150);
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  out.foodChipLens = { zoneLens: await pressed(page, SEL.lensZone) };
  out.foodChipLens.pass = out.foodChipLens.zoneLens;
  await page.locator(SEL.lensZone).click(); // zone lens off, bar closed
  await page.waitForTimeout(200);
  await page.locator(`${SEL.chips}[data-chip-cause="injury"]`).click();
  await page.waitForTimeout(250);
  out.injuryChipSheet = { colonistSheet: await count(page, SEL.colonistSheet) };
  out.injuryChipSheet.pass = out.injuryChipSheet.colonistSheet === 1;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const mood = await page.locator(`${SEL.chips}[data-chip-cause="mood"]`).boundingBox();
  if (mood !== null) {
    const c = { x: mood.x + mood.width / 2, y: mood.y + mood.height / 2 };
    await mouseDrag(page, c, { x: c.x - 60, y: c.y }, { steps: 6 });
    await page.waitForTimeout(250);
  }
  const afterSwipe = await chipCauses();
  out.swipeHide = { causes: afterSwipe, pass: !afterSwipe.includes('mood') && afterSwipe.length === 2 };
  await deathScenario(page, 'more');
  const mores = [];
  for (let i = 0; i < 4 && (await count(page, SEL.banner)) > 0; i++) {
    mores.push((await count(page, SEL.bannerMore)) > 0 ? ((await page.locator(SEL.bannerMore).innerText()) ?? '') : '');
    await page.locator(SEL.bannerConfirm).click();
    await page.waitForTimeout(200);
  }
  out.bannerQueue = {
    mores,
    bannerAfter: await count(page, SEL.banner),
    pausedAfter: await pressed(page, SEL.pause),
  };
  out.bannerQueue.pass =
    mores.join(',') === '+2,+1,' && out.bannerQueue.bannerAfter === 0 && out.bannerQueue.pausedAfter;
  out.pass = [
    out.chips,
    out.emergencyPause,
    out.chipTooltip,
    out.bannerJump,
    out.foodChipLens,
    out.injuryChipSheet,
    out.swipeHide,
    out.bannerQueue,
  ].every((c) => c.pass);
  await context.close();
  return out;
}

function judge(s) {
  const ok =
    s.tooSmall.length === 0 &&
    (!s.field || s.hudRatioPct <= ratioCap(s) * 100) &&
    s.buttonTextChars === 0 &&
    s.heroOk &&
    s.statusTextChars === 0 &&
    s.overflow.length === 0 &&
    s.outsideSafe.length === 0 &&
    (!s.field || s.topBandOk) &&
    s.alertPresent !== false;
  return ok;
}

// ---------------------------------------------------------------------------
// CoC build UI (director 2026-12-13): the "스펠 이름 · 🔋비용" label over the support-aim ring. Kept apart from
// raidChecks (the combat HUD profile belongs to message T): `?preset=raid` → [기지 지원] → weak pulse → hover the map
// centre and the map's top-left corner (the label is pushed back inside the viewport there).
// ---------------------------------------------------------------------------

async function aimLabelChecks(browser, vp) {
  const { context, page } = await newPage(browser, vp, { url: RAID_URL });
  const out = {};
  await page.waitForSelector(RAID.banner);
  await page.locator(RAID.support).click();
  await page.waitForTimeout(200);
  await page.locator(RAID.pulse('weakPulse')).click();
  await page.waitForTimeout(150);
  const box = await canvasBox(page);
  const read = () =>
    page.evaluate(() => {
      const el = document.querySelector('.support-aim-label');
      if (!(el instanceof HTMLElement)) return { shown: false };
      const r = el.getBoundingClientRect();
      return {
        shown: el.style.visibility === 'visible',
        text: el.innerText,
        inside: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
      };
    });
  for (const [key, fx, fy] of [
    ['centre', 0.5, 0.45],
    ['corner', 0.04, 0.06],
  ]) {
    await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(250);
    const r = await read();
    out[key] = { ...r, pass: r.shown === true && r.inside === true && String(r.text).includes('🔋') };
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  out.hiddenAfterEsc = (await page.locator('.support-aim-label').count()) === 0;
  out.pass = out.centre.pass && out.corner.pass && out.hiddenAfterEsc;
  await context.close();
  return out;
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
  // W2-4 RES-32: a locked tile (heater, climateControl not researched) keeps the catalog open, selects no facility
  // (no [회전]) and shows its tooltip; the always-unlocked bed (생활/온도) then runs the W2-1 flow.
  await page.locator(`${SEL.facilitySheet} .build-cards-tab[data-category="livingTemp"]`).click();
  await page.waitForTimeout(120);
  const lockedTile = page.locator(`${SEL.facilitySheet} .facility-tile[data-building="heater"]`);
  const lockedMarked = (await lockedTile.getAttribute('data-locked')) === 'true';
  await lockedTile.click({ force: true });
  await page.waitForTimeout(200);
  const lockedTap =
    lockedMarked &&
    (await count(page, SEL.facilitySheet)) > 0 &&
    (await count(page, SEL.rotate)) === 0 &&
    (await count(page, `${SEL.facilitySheet} .facility-tile[data-building="heater"] .tooltip`)) === 1;
  // CoC build UI (2026-12-13): a card puts the ghost on the map at once ([비우기] [회전] at the bottom centre) and the
  // card row stays open (switch buildings like the CoC layout editor); the row never covers [확정] / the context bar.
  await pickCard(page, 'bed');
  await page.waitForTimeout(250);
  const catalogStays = (await count(page, SEL.facilitySheet)) > 0;
  const ghostSpawned = (await count(page, SEL.rotate)) > 0 && (await count(page, SEL.placeClear)) > 0;
  const cardsBox = await page.locator(SEL.facilitySheet).boundingBox();
  const dockBoxes = [];
  for (const sel of ['.context-bar', '.tool-tray']) {
    if ((await count(page, sel)) > 0) dockBoxes.push(await page.locator(sel).boundingBox());
  }
  const dockClear = cardsBox !== null && dockBoxes.length === 2 && dockBoxes.every((b) => b !== null && !boxesOverlap(b, cardsBox));
  const fbox = await canvasBox(page);
  await page.mouse.click(fbox.x + fbox.width * 0.5, fbox.y + fbox.height * 0.5);
  await page.waitForTimeout(250);
  const rotateShown = (await count(page, SEL.rotate)) > 0;
  // A fixed-direction kind (lamp: rotatable false) hides [회전] but keeps [비우기].
  await pickCard(page, 'lamp');
  await page.waitForTimeout(200);
  const rotateHiddenFixed = (await count(page, SEL.rotate)) === 0 && (await count(page, SEL.placeClear)) > 0;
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
  out.facilityFlow = {
    catalogOpen,
    lockedTap,
    catalogStays,
    ghostSpawned,
    dockClear,
    rotateShown,
    rotateHiddenFixed,
    autoTempLens,
    pass: catalogOpen && lockedTap && catalogStays && ghostSpawned && dockClear && rotateShown && rotateHiddenFixed && autoTempLens,
  };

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

  // W2-4 MOOD-40 / RES-30 / RES-40: every living portrait carries a mood ring; 연구 is a single page (no sub-tab
  // buttons, close kept); tapping an available node makes it active and shows [중단], [중단] clears it, a locked node
  // only shows its tooltip; 생산 shows the empty state on a fresh game.
  const portraitCount = await count(page, SEL.portraits);
  const ringCount = await count(page, `${SEL.portraits} .roster-mood-ring`);
  await page.locator(SEL.hub).click();
  await page.waitForSelector(SEL.hubSheet);
  await page.locator(`${SEL.hubSheet} [data-hub-tab="research"]`).click();
  await page.waitForTimeout(200);
  const singlePage =
    (await count(page, `${SEL.hubSheet} [data-hub-page]`)) === 0 && (await count(page, `${SEL.hubSheet} [data-hub-close]`)) === 1;
  const stopBefore = await count(page, `${SEL.hubSheet} [data-research-stop]`);
  const available = page.locator(`${SEL.hubSheet} [data-research-node][data-status="available"]`).first();
  const nodeId = await available.getAttribute('data-research-node');
  await available.click();
  await page.waitForTimeout(250);
  const selected =
    (await page.locator(`${SEL.hubSheet} [data-research-node="${nodeId}"]`).getAttribute('data-status')) === 'active' &&
    (await count(page, `${SEL.hubSheet} [data-research-stop]`)) === 1;
  await page.locator(`${SEL.hubSheet} [data-research-stop]`).click();
  await page.waitForTimeout(250);
  const stopped =
    (await count(page, `${SEL.hubSheet} [data-research-node][data-status="active"]`)) === 0 &&
    (await count(page, `${SEL.hubSheet} [data-research-stop]`)) === 0;
  const locked = page.locator(`${SEL.hubSheet} [data-research-node][data-status="prerequisitesMissing"]`).first();
  const lockedId = await locked.getAttribute('data-research-node');
  await locked.click({ force: true });
  await page.waitForTimeout(200);
  const lockedTip =
    (await page.locator(`${SEL.hubSheet} [data-research-node="${lockedId}"]`).getAttribute('data-status')) ===
      'prerequisitesMissing' && (await count(page, `${SEL.hubSheet} [data-research-node="${lockedId}"] .tooltip`)) === 1;
  await page.locator(`${SEL.hubSheet} [data-hub-tab="production"]`).click();
  await page.waitForTimeout(200);
  const productionEmpty =
    (await count(page, `${SEL.hubSheet} [data-production-empty]`)) === 1 && (await count(page, `${SEL.hubSheet} [data-hub-page]`)) === 0;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  out.researchMood = {
    portraitCount,
    ringCount,
    singlePage,
    stopBefore,
    selected,
    stopped,
    lockedTip,
    productionEmpty,
    pass:
      portraitCount > 0 &&
      ringCount === portraitCount &&
      singlePage &&
      stopBefore === 0 &&
      selected &&
      stopped &&
      lockedTip &&
      productionEmpty,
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
  await doubleTap(page, portrait);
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
  await doubleTap(page, portrait);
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
    out.researchMood,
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

/**
 * Centre (CSS px) of the selected tile near `p`: the bounding box of the cyan preview border (palette
 * previewValidStroke #3fd6ea) on the front 2D canvas, within ±40 px of `p` (the handle arrows' fill is another cyan).
 */
async function tileCentreNear(page, p) {
  return page.evaluate(({ x, y }) => {
    for (const canvas of document.querySelectorAll('canvas')) {
      const ctx = canvas.getContext('2d');
      if (ctx === null) continue;
      const r = canvas.getBoundingClientRect();
      const k = canvas.width / r.width;
      const x0 = Math.max(0, Math.round((x - r.left - 40) * k));
      const y0 = Math.max(0, Math.round((y - r.top - 40) * k));
      const w = Math.round(80 * k);
      const data = ctx.getImageData(x0, y0, w, w).data;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let j = 0; j < w; j++) {
        for (let i = 0; i < w; i++) {
          const o = (j * w + i) * 4;
          if (Math.abs(data[o] - 63) <= 6 && Math.abs(data[o + 1] - 214) <= 6 && Math.abs(data[o + 2] - 234) <= 6) {
            minX = Math.min(minX, i);
            maxX = Math.max(maxX, i);
            minY = Math.min(minY, j);
            maxY = Math.max(maxY, j);
          }
        }
      }
      if (minX === Infinity) return null;
      return { x: r.left + (x0 + (minX + maxX + 1) / 2) / k, y: r.top + (y0 + (minY + maxY + 1) / 2) / k };
    }
    return null;
  }, p);
}

/**
 * CoC build UI (director 2026-12-13) wall line handles (UX-07 / UX-15), on its own page at the tactical zoom: a wall
 * tap shows [줄 선택] [제거]; dragging the right handle lays a straight run (the [확정] badge grows by the run); the
 * down handle of the new end turns it (ㄱ); [줄 선택] then [제거] drops the down stroke (the line through the handle
 * end) from the selection.
 */
async function lineHandleChecks(browser, vp) {
  const { context, page } = await newPage(browser, vp);
  const out = {};
  await page.locator(SEL.pause).click();
  await page.locator(SEL.lens).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.presets).first().click(); // tactical zoom: tile = VIEW_CONFIG.zoomPresets.tactical px
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.locator(SEL.build).click(); // first build tool = wall
  await page.waitForTimeout(200);
  const tile = 32;
  const push = tile / 2 + 6 + 10; // half tile + buildHandles.gapPx + arrowPx / 2
  const box = await canvasBox(page);
  // A clear stretch at both viewports (seed 1): 5 tiles right and 3 down stay free of rocks / trees (red tiles would
  // not count in the [확정] badge).
  const p = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.3 };
  const badge = async () => {
    const confirm = page.locator(SEL.confirm);
    return (await confirm.count()) === 0 ? 0 : Number((await confirm.innerText()).replace(/\D/g, '') || '0');
  };
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(200);
  out.tap = { badge: await badge(), lineSelect: await count(page, SEL.lineSelect), lineRemove: await count(page, SEL.lineRemove) };
  const c = (await tileCentreNear(page, p)) ?? p;
  out.tap.centre = [Math.round(c.x), Math.round(c.y)];
  out.tap.pass = out.tap.badge === 1 && out.tap.lineSelect === 1 && out.tap.lineRemove === 1;
  await mouseDrag(page, { x: c.x + push, y: c.y }, { x: c.x + 4 * tile, y: c.y + 10 });
  await page.waitForTimeout(200);
  out.extend = { badge: await badge() };
  out.extend.pass = out.extend.badge === 5;
  await mouseDrag(page, { x: c.x + 4 * tile, y: c.y + push }, { x: c.x + 4 * tile - 10, y: c.y + 3 * tile });
  await page.waitForTimeout(200);
  out.turn = { badge: await badge() };
  out.turn.pass = out.turn.badge === 8;
  // [줄 선택] picks the straight line through the last tapped / handle end tile (the bottom of the down stroke):
  // the corner + 3 tiles. [제거] drops them from the selection: 8 - 4 = 4 left (the first 4 tiles of the top row).
  await page.locator(SEL.lineSelect).click();
  await page.waitForTimeout(150);
  await page.locator(SEL.lineRemove).click();
  await page.waitForTimeout(200);
  out.remove = { badge: await badge() };
  out.remove.pass = out.remove.badge === 4;
  await context.close();
  out.pass = [out.tap, out.extend, out.turn, out.remove].every((c) => c.pass);
  return out;
}

// ---------------------------------------------------------------------------
// PR-W3-3A minimal combat HUD (UX-04 / UX-06 / UX-08 / UX-12 / UX-14, P1b-01~03 subset) on `?preset=raid`
// ---------------------------------------------------------------------------

const RAID = {
  banner: '[data-raid-banner]',
  combatBanner: '[data-raid-banner="combat"]',
  bannerButton: '[data-raid-banner] .raid-banner-button',
  controls: '[data-combat-controls]',
  hero: '[data-hud-label="hero"]',
  support: '[data-combat-controls] .hud-support',
  aimCancel: '[data-combat-controls] .hud-aim-cancel',
  popup: '[data-sheet="support"]',
  popupClose: '[data-sheet="support"] .support-popup-close',
  pulse: (kind) => `[data-sheet="support"] [data-support-pulse="${kind}"]`,
  ammo: (kind) => `[data-sheet="support"] [data-support-ammo="${kind}"]`,
  aimHint: '[data-aim-hint]',
  result: '[data-raid-result]',
  resultConfirm: '[data-raid-result] [data-raid-result-confirm]',
  // PR-W3-3B UX-08 [전투 준비 시트] / [소집해제] confirm / two-layer tooltip
  muster: '[data-sheet="muster"]',
  musterMode: (mode) => `[data-sheet="muster"] [data-muster-mode="${mode}"]`,
  dismissConfirm: '[data-dismiss-confirm]',
  dismissAction: (action) => `[data-dismiss-confirm] [data-dismiss-action="${action}"]`,
  tip: '[data-two-layer-tip]',
  tipMore: '[data-two-layer-tip] [data-tip-more]',
  draft: '[data-sheet="target"] [data-draft-toggle]',
  quickSetup: '[data-hud="setup"] [data-setup-action="quickRaid"]',
  // UX-12 v4 combat screen (director 2026-12-13): replaces the domestic HUD while mustered.
  combatTop: '[data-combat-top]',
  combatEngaged: '[data-combat-top] [data-combat-timer="engaged"]',
  combatDock: '[data-combat-dock]',
};
/** Real-time budget for the raid to arrive / end while the audit keeps the speed at 12× (preset: arrival 40 s at 1×). */
const RAID_WAIT_MS = 30000;

/** Keeps the top gear (UX-06 drops to 1× on the raid warning and the raid start) until `done()` or the time budget. */
async function fastUntil(page, done) {
  const until = Date.now() + RAID_WAIT_MS;
  while (Date.now() < until) {
    if (await done()) return true;
    // A colonist death pauses at 1× (WLD-119); the audit resumes so the raid can play out.
    if (await pressed(page, SEL.pause)) await page.locator(SEL.pause).click();
    const speed = (await label(page, SEL.speed)) ?? '';
    // Check again right before the click: a raid start between the check above and this click drops to 1× (UX-06),
    // and a late click would undo that drop (seen once under load as `raidStartSpeed` = 3×).
    if (!speed.startsWith('현재 12×') && !(await done())) await page.locator(SEL.speed).click();
    await page.waitForTimeout(150);
  }
  return done();
}

/**
 * PR-W3-3A measured states on a fresh `?preset=raid` page: `raid-warning` (banner + urgent [전투준비] + [기지 지원]),
 * `raid-support` (popup), `raid-aim` (pulse picked: aim hint + [취소]), `raid-sheet` (colonist sheet with [징집]),
 * `raid-muster` (PR-W3-3B [전투 준비 시트]), `raid-combat` (mustered, raiders on the map), `raid-dismiss` ([소집해제]
 * confirm bubble) and `raid-result` (PR-W3-3B result card). The banner / controls are
 * field HUD (20% budget, no letters but the hero label); the popup is a sheet; the aim hint / result banner are alerts.
 */
async function raidStates(browser, vp, insets, scale) {
  const { context, page } = await newPage(browser, vp, { insets, scale, url: RAID_URL });
  const tag = insets === null ? 'plain' : 'notch';
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  const states = [];
  const snap = async (name, present) => {
    if (scale === 1) {
      const m = await page.evaluate(measure, {
        insets: insets ?? zero,
        heroLabels: HERO_LABELS,
        statusDayClock: STATUS_DAY_CLOCK,
        topBandMax: TOP_BAND_MAX,
        minTarget: MIN_TARGET,
        rosterMinWidth: ROSTER_MIN_WIDTH,
      });
      states.push({ state: name, insets: tag, field: true, alertPresent: present, ...m });
    }
    if (SHOTS && scale === 2) await page.screenshot({ path: `${SHOTS}/${vp.width}x${vp.height}-${tag}-${name}.png` });
  };
  await page.waitForSelector(RAID.banner);
  await snap('raid-warning', (await count(page, '[data-raid-banner="warning"]')) === 1 && (await count(page, RAID.support)) === 1);
  await page.locator(RAID.support).click();
  await page.waitForTimeout(250);
  await snap('raid-support', (await count(page, RAID.popup)) === 1);
  await page.locator(RAID.pulse('strongPulse')).click();
  await page.waitForTimeout(250);
  await snap('raid-aim', (await count(page, RAID.aimHint)) === 1 && (await count(page, RAID.aimCancel)) === 1);
  await page.locator(RAID.aimCancel).click();
  await page.locator(SEL.portraits).first().click();
  await page.waitForTimeout(250);
  await snap('raid-sheet', (await count(page, RAID.draft)) === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  // PR-W3-3B: [전투준비] opens the sheet (paused); the standard choice musters.
  await page.locator(RAID.hero).click();
  await page.waitForTimeout(250);
  await snap('raid-muster', (await count(page, RAID.muster)) === 1 && (await count(page, RAID.musterMode('emergency'))) === 1);
  await page.locator(RAID.musterMode('standard')).click();
  // UX-12 v4: the muster swaps the domestic HUD for the combat screen — judged by the combat profile.
  const combat = await fastUntil(page, async () => (await count(page, RAID.combatEngaged)) === 1);
  await page.waitForTimeout(300);
  await snapCombatState(page, states, vp, insets, scale, tag, 'raid-combat', combat);
  // [소집해제] asks first (the bubble is an alert overlay); cancel keeps the muster.
  await page.locator(RAID.hero).click();
  await page.waitForTimeout(200);
  await snapCombatState(page, states, vp, insets, scale, tag, 'raid-dismiss', (await count(page, RAID.dismissConfirm)) === 1);
  await page.locator(RAID.dismissAction('cancel')).click();
  const ended = await fastUntil(page, async () => (await count(page, RAID.result)) === 1);
  await snap('raid-result', ended && (await count(page, RAID.resultConfirm)) === 1);
  await context.close();
  return states;
}

/**
 * PR-W3-3A interaction checks (plain insets): `?seed=1&raids=0` shows no combat HUD (unchanged audit path); the preset
 * opens in warning with the urgent hero; [기지 지원] pauses and ESC restores; a picked pulse aims, ESC cancels; the hero
 * musters / dismisses; the raid start drops 12× to 1× (UX-06); the start screen [전투 테스트 바로 시작] enters the preset.
 */
async function raidChecks(browser, vp) {
  const out = {};
  let { context, page } = await newPage(browser, vp);
  out.peace = { banner: await count(page, RAID.banner), controls: await count(page, RAID.controls) };
  out.peace.pass = out.peace.banner === 0 && out.peace.controls === 0;
  await context.close();

  ({ context, page } = await newPage(browser, vp, { url: RAID_URL }));
  await page.waitForSelector(RAID.banner);
  const heroClass = (await page.locator(RAID.hero).getAttribute('class')) ?? '';
  out.entry = {
    phase: await page.locator(RAID.banner).getAttribute('data-raid-banner'),
    hero: (await page.locator(RAID.hero).innerText()).trim(),
    urgent: heroClass.includes('urgent'),
    support: await count(page, RAID.support),
  };
  out.entry.pass = out.entry.phase === 'warning' && out.entry.hero === '전투준비' && out.entry.urgent && out.entry.support === 1;

  await page.locator(RAID.support).click();
  await page.waitForTimeout(200);
  const pausedOpen = await pressed(page, SEL.pause);
  const pulses = await page.locator('[data-sheet="support"] [data-support-pulse]').count();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  out.supportPause = { pausedOpen, pulses, popupAfterEsc: await count(page, RAID.popup), pausedAfter: await pressed(page, SEL.pause) };
  out.supportPause.pass = pausedOpen && pulses === 2 && out.supportPause.popupAfterEsc === 0 && !out.supportPause.pausedAfter;

  // PR-W3-3B two-layer tooltip: long press a pulse → one line + [자세히]; [자세히] → number lines; it stays inside the
  // viewport; a tap outside closes it (the popup stays open).
  await page.locator(RAID.support).click();
  await page.waitForTimeout(200);
  const pulseBox = await page.locator(RAID.pulse('strongPulse')).boundingBox();
  let twoLayer = { shown: 0, more: 0, details: 0, inside: false, closed: false };
  if (pulseBox !== null) {
    await page.mouse.move(pulseBox.x + pulseBox.width / 2, pulseBox.y + pulseBox.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await page.waitForTimeout(150);
    const shown = await count(page, RAID.tip);
    const more = await count(page, RAID.tipMore);
    if (more === 1) await page.locator(RAID.tipMore).click();
    await page.waitForTimeout(100);
    const details = await page.locator(`${RAID.tip} .tip-detail`).count();
    const box = await page.locator(RAID.tip).boundingBox();
    const inside = box !== null && box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height;
    await page.locator('[data-sheet="support"] .support-popup-title').click();
    await page.waitForTimeout(150);
    twoLayer = { shown, more, details, inside, closed: (await count(page, RAID.tip)) === 0 };
  }
  const popupKept = await count(page, RAID.popup);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  out.twoLayerTip = { ...twoLayer, popupKept };
  out.twoLayerTip.pass =
    twoLayer.shown === 1 && twoLayer.more === 1 && twoLayer.details >= 2 && twoLayer.inside && twoLayer.closed && popupKept === 1;

  await page.locator(RAID.support).click();
  await page.locator(RAID.pulse('weakPulse')).click();
  await page.waitForTimeout(150);
  const hint = await count(page, RAID.aimHint);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  out.aimCancel = { hint, hintAfterEsc: await count(page, RAID.aimHint), paused: await pressed(page, SEL.pause) };
  out.aimCancel.pass = hint === 1 && out.aimCancel.hintAfterEsc === 0 && !out.aimCancel.paused;

  // PR-W3-3B UX-08: [전투준비] opens the sheet (paused, nothing mustered yet), ESC closes it and restores the time;
  // a choice musters; [소집해제] asks first — cancel keeps, confirm dismisses.
  await page.locator(RAID.hero).click();
  await page.waitForTimeout(250);
  const sheetOpen = await count(page, RAID.muster);
  const sheetPaused = await pressed(page, SEL.pause);
  const sheetHero = (await page.locator(RAID.hero).innerText()).trim();
  const etas = await page.locator(`${RAID.muster} [data-muster-eta]`).count();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const sheetAfterEsc = await count(page, RAID.muster);
  const pausedAfterEsc = await pressed(page, SEL.pause);
  await page.locator(RAID.hero).click();
  await page.locator(RAID.musterMode('standard')).click();
  await page.waitForTimeout(250);
  const mustered = (await page.locator(RAID.hero).innerText()).trim();
  await page.locator(RAID.hero).click();
  await page.waitForTimeout(200);
  const bubble = await count(page, RAID.dismissConfirm);
  await page.locator(RAID.dismissAction('cancel')).click();
  await page.waitForTimeout(200);
  const kept = (await page.locator(RAID.hero).innerText()).trim();
  await page.locator(RAID.hero).click();
  await page.locator(RAID.dismissAction('confirm')).click();
  await page.waitForTimeout(250);
  const dismissed = (await page.locator(RAID.hero).innerText()).trim();
  await page.locator(RAID.hero).click();
  await page.locator(RAID.musterMode('emergency')).click();
  await page.waitForTimeout(200);
  const emergency = (await page.locator(RAID.hero).innerText()).trim();
  out.hero = {
    sheetOpen,
    sheetPaused,
    sheetHero,
    etas,
    sheetAfterEsc,
    pausedAfterEsc,
    mustered,
    bubble,
    kept,
    dismissed,
    emergency,
  };
  out.hero.pass =
    sheetOpen === 1 &&
    sheetPaused &&
    sheetHero === '전투준비' &&
    etas === 2 &&
    sheetAfterEsc === 0 &&
    !pausedAfterEsc &&
    mustered === '소집해제' &&
    bubble === 1 &&
    kept === '소집해제' &&
    dismissed === '전투준비' &&
    emergency === '소집해제';

  const combat = await fastUntil(page, async () => (await count(page, RAID.combatEngaged)) === 1);
  await page.waitForTimeout(200);
  out.raidStartSpeed = { combat, speed: await label(page, SEL.speed) };
  out.raidStartSpeed.pass = combat && (out.raidStartSpeed.speed ?? '').startsWith('현재 1×');
  await context.close();

  // Raids on here (`?seed=1&setup=1` without `raids=0`): the preset's raid must run after the quick start.
  const raidsOnSetup = new URL(BASE);
  raidsOnSetup.searchParams.set('seed', '1');
  raidsOnSetup.searchParams.set('setup', '1');
  ({ context, page } = await newPage(browser, vp, { url: raidsOnSetup.toString(), waitHud: false }));
  await waitSetup(page);
  await page.locator(RAID.quickSetup).click();
  await page.waitForSelector(RAID.banner, { timeout: 5000 }).catch(() => null);
  out.quickStart = { setup: await count(page, SETUP.root), banner: await count(page, RAID.banner) };
  out.quickStart.pass = out.quickStart.setup === 0 && out.quickStart.banner === 1;
  await context.close();

  out.pass = Object.values(out).every((v) => v.pass === true);
  return out;
}

// ---------------------------------------------------------------------------
// UX-12 v4 combat screen HUD (director 2026-12-13): its own profile (UX-16 v4) on `?preset=raid` after a muster
// ---------------------------------------------------------------------------

/**
 * In-page measurement of the combat screen (not the domestic 20% budget): the domestic HUD is hidden; the top band
 * <= COMBAT_TOP_MAX of the height, the dock band <= COMBAT_DOCK_MAX, the field between them; every button hit box
 * >= 44x44; the top parts, the aux row, the slot hit strip, the ammo and spell zones never overlap, nor do the dock
 * buttons (the crisis cover overlay sits on its own card by design); everything inside the safe area; no text overflow;
 * letters only in the director-approved places (hero 소집해제, the timer line, 엄폐 · 대기 · 임시).
 */
function measureCombat(args) {
  const { insets, heroLabels, minTarget, words, timerPattern } = args;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible = (el) => el.getClientRects().length > 0;
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const q = (sel) => [...document.querySelectorAll(sel)].filter(visible);
  const one = (sel) => q(sel)[0] ?? null;
  const top = one('[data-combat-top]');
  const dock = one('[data-combat-dock]');
  const aux = one('[data-combat-aux]');
  const strip = one('[data-combat-strip]');
  const roots = [top, dock, aux].filter((r) => r !== null);
  const alerts = q('[data-hud="alert"]');

  // Domestic HUD pieces that must be gone (UX-12 v4 A).
  const domestic = [
    '.hud-top-left',
    '.hud-top-left-row2',
    '.hud-roster',
    '.hud-top-right',
    '.hud-lens-bar',
    '[data-hud-chips]',
    '.hud-bottom-left',
    '.hud-base-return',
    '[data-raid-banner]',
    '[data-combat-controls]',
    '.hud-time:not(.combat-time)',
    '.hud-resource-bar',
  ].filter((sel) => q(sel).length > 0);

  // Budgets.
  const topBox = top === null ? null : box(top);
  const dockBox = dock === null ? null : box(dock);
  const topPct = topBox === null ? 0 : Math.round(((topBox.bottom - insets.top) / vh) * 1000) / 10;
  const dockPct = dockBox === null ? 0 : Math.round((dockBox.height / vh) * 1000) / 10;
  const fieldPct =
    topBox === null || dockBox === null ? 0 : Math.round(((dockBox.top - topBox.bottom) / vh) * 1000) / 10;
  const slotLiftPx = dockBox === null || strip === null ? 0 : Math.round(dockBox.top - box(strip).top);

  // Hit boxes.
  const buttons = roots.flatMap((r) => [...r.querySelectorAll('button')]).filter(visible);
  const sizes = buttons.map((b) => {
    const r = box(b);
    return { label: b.getAttribute('aria-label'), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
  });
  const tooSmall = sizes.filter((s) => s.w < minTarget - 0.5 || s.h < minTarget - 0.5);
  const minW = sizes.length ? Math.min(...sizes.map((s) => s.w)) : 0;
  const minH = sizes.length ? Math.min(...sizes.map((s) => s.h)) : 0;

  // Overlaps between the parts, then between the dock buttons (each card's cover overlay over its own card is fine).
  const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const parts = [
    ['topLeft', one('.combat-top-left')],
    ['timer', one('[data-combat-timer]')],
    ['battery', one('[data-combat-battery]')],
    ['aux', aux],
    ['slotStrip', strip],
    ['ammo', one('[data-combat-zone="ammo"]')],
    ['spells', one('[data-combat-zone="spells"]')],
  ].filter(([, el]) => el !== null);
  const overlaps = [];
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      if (hit(box(parts[i][1]), box(parts[j][1]))) overlaps.push(`${parts[i][0]}~${parts[j][0]}`);
    }
  }
  const stripRect = strip === null ? null : box(strip);
  const dockButtons = dock === null ? [] : [...dock.querySelectorAll('button')].filter(visible);
  for (let i = 0; i < dockButtons.length; i++) {
    for (let j = i + 1; j < dockButtons.length; j++) {
      const a = dockButtons[i];
      const b = dockButtons[j];
      if (a.closest('.combat-card') !== null && a.closest('.combat-card') === b.closest('.combat-card')) continue;
      // A card button inside the scrolled strip is clipped by it (its hidden part takes no taps): clip to the strip.
      const clip = (el) => {
        const r = box(el);
        if (stripRect === null || !strip.contains(el)) return r;
        return { left: Math.max(r.left, stripRect.left), top: r.top, right: Math.min(r.right, stripRect.right), bottom: r.bottom };
      };
      const ra = clip(a);
      const rb = clip(b);
      if (ra.right - ra.left <= 0 || rb.right - rb.left <= 0) continue; // scrolled out of the strip = not on screen
      if (hit(ra, rb)) overlaps.push(`${a.getAttribute('aria-label')?.slice(0, 16)}~${b.getAttribute('aria-label')?.slice(0, 16)}`);
    }
  }

  // Safe area: the combat parts and alerts inside the inset rectangle (the dark band under the home indicator is a
  // pseudo-element, not a box).
  const safe = { left: insets.left, top: insets.top, right: vw - insets.right, bottom: vh - insets.bottom };
  const inSafe = (r) =>
    r.left >= safe.left - 0.5 && r.top >= safe.top - 0.5 && r.right <= safe.right + 0.5 && r.bottom <= safe.bottom + 0.5;
  const outsideSafe = [];
  for (const el of [...roots, ...(strip === null ? [] : [strip]), ...alerts]) {
    const r = box(el);
    if (!inSafe(r)) outsideSafe.push({ el: el.className, box: [r.left, r.top, r.right, r.bottom].map(Math.round) });
  }

  // Text overflow: an element with its own text whose content is wider / taller than its box (tooltips hidden).
  const overflow = [];
  for (const root of [...roots, ...alerts]) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!(el instanceof HTMLElement) || !visible(el) || el.closest('.tooltip') !== null) continue;
      const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      if (!ownText) continue;
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) overflow.push({ el: el.className, axis: 'x', text: el.innerText.slice(0, 20) });
      if (el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0) overflow.push({ el: el.className, axis: 'y', text: el.innerText.slice(0, 20) });
    }
  }

  // Letters: the hero label, the timer line and the three approved words; everything else digits and signs only.
  const timerRe = new RegExp(timerPattern);
  const wordFaults = [];
  let letters = '';
  for (const root of roots) {
    const clone = root.cloneNode(true);
    for (const t of clone.querySelectorAll('.tooltip')) t.remove();
    for (const h of clone.querySelectorAll('[data-hud-label="hero"]')) {
      if (!heroLabels.includes((h.textContent ?? '').trim())) wordFaults.push(`hero:${h.textContent}`);
      h.remove();
    }
    for (const t of clone.querySelectorAll('.combat-timer-text')) {
      if (!timerRe.test((t.textContent ?? '').trim())) wordFaults.push(`timer:${t.textContent}`);
      t.remove();
    }
    for (const [cls, word] of [
      ['.combat-cover-face', words.cover],
      ['.combat-card-tag.waiting', words.waiting],
      ['.combat-card-tag.provisional', words.provisional],
    ]) {
      for (const t of clone.querySelectorAll(cls)) {
        if ((t.textContent ?? '').trim() !== word) wordFaults.push(`${cls}:${t.textContent}`);
        t.remove();
      }
    }
    letters += (clone.textContent ?? '').replace(/[\d\s:/+\-.×]/g, '');
  }

  // Off-screen crisis cards of the scrolled strip (the red dot).
  const scrollable = strip !== null && strip.scrollWidth > strip.clientWidth + 1;
  const crisisHidden =
    strip === null
      ? false
      : [...strip.querySelectorAll('[data-combat-crisis="true"]')].some((c) => {
          const r = box(c);
          const centre = (r.left + r.right) / 2;
          return centre < stripRect.left || centre > stripRect.right;
        });

  return {
    viewport: `${vw}x${vh}`,
    profile: 'combat',
    domesticVisible: domestic,
    topPct,
    dockPct,
    fieldPct,
    slotLiftPx,
    cards: q('[data-combat-card]').length,
    ammo: q('[data-combat-ammo]').length,
    spells: q('[data-combat-spell]').length,
    buttons: buttons.length,
    minTarget: `${minW}x${minH}`,
    tooSmall,
    overlaps,
    outsideSafe,
    overflow,
    letters,
    wordFaults,
    stripScrollable: scrollable,
    crisisHidden,
    redDots: q('[data-combat-strip-dot]').length,
    alerts: alerts.length,
  };
}

function judgeCombat(s) {
  return (
    s.domesticVisible.length === 0 &&
    s.topPct <= COMBAT_TOP_MAX * 100 &&
    s.dockPct <= COMBAT_DOCK_MAX * 100 &&
    (s.viewport !== '932x430' || s.fieldPct >= COMBAT_FIELD_MIN * 100) &&
    s.cards >= 1 &&
    s.ammo === 3 &&
    s.spells === 3 &&
    s.tooSmall.length === 0 &&
    s.overlaps.length === 0 &&
    s.outsideSafe.length === 0 &&
    s.overflow.length === 0 &&
    s.letters.length === 0 &&
    s.wordFaults.length === 0 &&
    s.crisisHidden === (s.redDots > 0) &&
    s.alertPresent !== false
  );
}

/** Measures (scale 1) / screenshots (scale 2) one combat-screen state into `states`. */
async function snapCombatState(page, states, vp, insets, scale, tag, name, present) {
  if (scale === 1) {
    const m = await page.evaluate(measureCombat, {
      insets: insets ?? { top: 0, right: 0, bottom: 0, left: 0 },
      heroLabels: HERO_LABELS,
      minTarget: MIN_TARGET,
      words: COMBAT_WORDS,
      timerPattern: COMBAT_TIMER,
    });
    states.push({ state: name, insets: tag, alertPresent: present, ...m });
  }
  if (SHOTS && scale === 2) await page.screenshot({ path: `${SHOTS}/${vp.width}x${vp.height}-${tag}-${name}.png` });
}

const COMBAT = {
  card: (id) => `[data-combat-card="${id}"]`,
  cardButton: (id) => `[data-combat-card="${id}"] [data-combat-card-button]`,
  cover: (id) => `[data-combat-card="${id}"] [data-combat-cover-overlay]`,
  slot: (id, slot) => `[data-combat-card="${id}"] [data-combat-slot="${slot}"]`,
  selected: '.combat-column.selected',
  working: '[data-combat-working="true"]',
  ammo: (kind) => `[data-combat-ammo="${kind}"]`,
  spell: (id) => `[data-combat-spell="${id}"]`,
  notice: '[data-combat-notice]',
  workHint: '[data-work-hint]',
  build: '[data-combat-aux] .combat-build',
  buildReturn: '[data-combat-build-return] [data-hud-button]',
  redDot: '[data-combat-strip-dot]',
  pause: '[data-combat-time] [data-hud-button] >> nth=0',
};

/** Opens the preset, optionally wounds colonists (developer torso hits) first, then musters from the sheet. */
async function openCombatScreen(browser, vp, insets, scale, wounds = []) {
  const { context, page } = await newPage(browser, vp, { insets, scale, url: RAID_URL });
  await page.waitForSelector(RAID.hero);
  if (wounds.length > 0) {
    await openDeveloperPage(page);
    const damage = page.locator(`${SEL.hubSheet} section`, { has: page.locator('select option[value="torso"]') });
    for (const { index, hits } of wounds) {
      await damage.locator('select').nth(0).selectOption({ index });
      await damage.locator('select').nth(1).selectOption('torso');
      for (let i = 0; i < hits; i++) {
        await damage.getByRole('button').last().click();
        await page.waitForTimeout(60);
      }
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await page.locator(RAID.hero).click();
  await page.waitForTimeout(250);
  await page.locator(RAID.musterMode('standard')).click();
  await page.waitForSelector(RAID.combatDock);
  await page.waitForTimeout(600);
  return { context, page };
}

/** Developer torso hits that put a preset colonist into crisis (bleeding, below the crisis HP line). */
const CRISIS_HITS = 6;

/**
 * UX-12 v4 measured states: `combat-muster` (warning: arrival timer), `combat-emp` (EMP picked: glow + stock badge),
 * `combat-aim` (spell card aiming: hint alert), `combat-work` (wrench picking: hint alert), `combat-crisis` (fresh page,
 * the last colonist wounded: bleed + cover overlay; on a scrolled strip the red dot) and `combat-engaged` (raiders on
 * the map: "교전 m:ss").
 */
async function combatStates(browser, vp, insets, scale) {
  const tag = insets === null ? 'plain' : 'notch';
  const states = [];
  let { context, page } = await openCombatScreen(browser, vp, insets, scale);
  await snapCombatState(page, states, vp, insets, scale, tag, 'combat-muster', (await count(page, '[data-combat-timer="arrival"]')) === 1);
  await page.locator(COMBAT.ammo('emp')).click();
  await page.waitForTimeout(400);
  await snapCombatState(page, states, vp, insets, scale, tag, 'combat-emp', (await count(page, `${COMBAT.ammo('emp')}[data-combat-ammo-selected]`)) === 1);
  await page.locator(COMBAT.spell('emPulse')).click();
  await page.waitForTimeout(250);
  await snapCombatState(page, states, vp, insets, scale, tag, 'combat-aim', (await count(page, RAID.aimHint)) === 1);
  await page.locator(COMBAT.spell('emPulse')).click();
  await page.waitForTimeout(150);
  const first = await page.locator('[data-combat-card]').first().getAttribute('data-combat-card');
  await page.locator(COMBAT.slot(first, 'work')).click();
  await page.waitForTimeout(250);
  await snapCombatState(page, states, vp, insets, scale, tag, 'combat-work', (await count(page, COMBAT.workHint)) === 1);
  await page.locator(COMBAT.slot(first, 'work')).click();
  await page.waitForTimeout(150);
  const engaged = await fastUntil(page, async () => (await count(page, RAID.combatEngaged)) === 1);
  await page.waitForTimeout(300);
  await snapCombatState(page, states, vp, insets, scale, tag, 'combat-engaged', engaged);
  await context.close();

  ({ context, page } = await openCombatScreen(browser, vp, insets, scale, [{ index: 3, hits: CRISIS_HITS }]));
  await snapCombatState(page, states, vp, insets, scale, tag, 'combat-crisis', (await count(page, '[data-combat-crisis="true"] [data-combat-cover-overlay]')) === 1);
  await context.close();
  return states;
}

/**
 * UX-12 v4 interaction checks (plain insets): the muster hides the domestic HUD and [소집해제] → confirm brings it back;
 * card tap selects (one card), double tap = the cover notice (rule in PR S), the crisis overlay tap = the same notice;
 * the wrench picks (hint), re-tap cancels, a ground tap issues a move and ends the pick; the ammo tap switches the shared
 * kind; a spell card aims, re-tap cancels, a map tap fires and the card cools down; the locked card only notifies;
 * [건설] opens the build screen and its return button restores the dock; [⏸] pauses; a hidden crisis card shows the
 * red dot on the scrolled strip (780x360).
 */
async function combatChecks(browser, vp) {
  const out = {};
  let { context, page } = await openCombatScreen(browser, vp, null, 1, [{ index: 3, hits: CRISIS_HITS }]);
  out.screen = {
    dock: await count(page, RAID.combatDock),
    top: await count(page, RAID.combatTop),
    domesticStatus: await count(page, '.hud-top-left'),
    hub: await count(page, '.hud-top-right'),
    modes: await count(page, '.hud-bottom-left'),
  };
  out.screen.pass = out.screen.dock === 1 && out.screen.top === 1 && out.screen.domesticStatus === 0 && out.screen.hub === 0 && out.screen.modes === 0;

  const ids = await page.locator('[data-combat-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-combat-card')));
  const a = ids[0];
  const crisisId = ids[3];
  await page.locator(COMBAT.cardButton(a)).click();
  await page.waitForTimeout(600);
  const selected = await page.locator(COMBAT.selected).evaluateAll((els) => els.map((e) => e.getAttribute('data-combat-card')));
  await doubleTap(page, page.locator(COMBAT.cardButton(a)));
  await page.waitForTimeout(150);
  const doubleNotice = await count(page, COMBAT.notice);
  out.cardTap = { order: ids, selected, doubleNotice };
  out.cardTap.pass = selected.length === 1 && selected[0] === a && doubleNotice === 1;

  // The crisis card: overlay present; on a narrow screen it may be scrolled out first — scroll it into view.
  await page.locator(COMBAT.card(crisisId)).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const overlay = await count(page, COMBAT.cover(crisisId));
  const orderAfter = await page.locator('[data-combat-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-combat-card')));
  if (overlay === 1) await page.locator(COMBAT.cover(crisisId)).click();
  await page.waitForTimeout(150);
  out.crisis = { overlay, bleed: await count(page, `${COMBAT.card(crisisId)} [data-combat-bleed]`), notice: await count(page, COMBAT.notice), orderKept: JSON.stringify(orderAfter) === JSON.stringify(ids) };
  out.crisis.pass = overlay === 1 && out.crisis.bleed === 1 && out.crisis.notice === 1 && out.crisis.orderKept;

  await page.locator(COMBAT.card(a)).scrollIntoViewIfNeeded();
  await page.locator(COMBAT.slot(a, 'work')).click();
  await page.waitForTimeout(200);
  const picking = { hint: await count(page, COMBAT.workHint), working: await count(page, COMBAT.working) };
  await page.locator(COMBAT.slot(a, 'work')).click();
  await page.waitForTimeout(200);
  const cancelled = await count(page, COMBAT.workHint);
  await page.locator(COMBAT.slot(a, 'work')).click();
  await page.waitForTimeout(200);
  const canvas = await canvasBox(page);
  await page.mouse.click(canvas.x + canvas.width * 0.42, canvas.y + canvas.height * 0.4);
  await page.waitForTimeout(300);
  out.wrench = { ...picking, cancelled, afterGround: await count(page, COMBAT.workHint) };
  out.wrench.pass = picking.hint === 1 && picking.working === 1 && cancelled === 0 && out.wrench.afterGround === 0;

  await page.locator(COMBAT.ammo('armorPiercing')).click();
  await page.waitForTimeout(400);
  const ap = await count(page, `${COMBAT.ammo('armorPiercing')}[data-combat-ammo-selected]`);
  await page.locator(COMBAT.ammo('emp')).click();
  await page.waitForTimeout(400);
  out.ammo = {
    ap,
    emp: await count(page, `${COMBAT.ammo('emp')}[data-combat-ammo-selected]`),
    selected: await count(page, '[data-combat-ammo-selected]'),
    empBadge: await count(page, `${COMBAT.ammo('emp')} [data-combat-ammo-stock]`),
  };
  out.ammo.pass = ap === 1 && out.ammo.emp === 1 && out.ammo.selected === 1 && out.ammo.empBadge === 1;

  await page.locator(COMBAT.spell('emPulse')).click();
  await page.waitForTimeout(200);
  const aimed = { hint: await count(page, RAID.aimHint), paused: await pressed(page, COMBAT.pause) };
  await page.locator(COMBAT.spell('emPulse')).click();
  await page.waitForTimeout(200);
  const aimCancel = await count(page, RAID.aimHint);
  await page.locator(COMBAT.spell('emPulse')).click();
  await page.waitForTimeout(200);
  await page.mouse.click(canvas.x + canvas.width * 0.7, canvas.y + canvas.height * 0.35);
  await page.waitForTimeout(500);
  const firedState = await page.locator(COMBAT.spell('emPulse')).getAttribute('data-combat-spell-state');
  await page.locator(COMBAT.spell('emergencyReinforce')).click();
  await page.waitForTimeout(150);
  out.spell = {
    ...aimed,
    aimCancel,
    firedState,
    afterFireHint: await count(page, RAID.aimHint),
    lockedState: await page.locator(COMBAT.spell('emergencyReinforce')).getAttribute('data-combat-spell-state'),
    lockedNotice: await count(page, COMBAT.notice),
    provisional: await count(page, `${COMBAT.spell('barrierPulse')} .combat-card-tag.provisional`),
  };
  out.spell.pass =
    aimed.hint === 1 &&
    aimed.paused &&
    aimCancel === 0 &&
    firedState === 'coolingDown' &&
    out.spell.afterFireHint === 0 &&
    out.spell.lockedState === 'locked' &&
    out.spell.lockedNotice === 1 &&
    out.spell.provisional === 1;

  await page.locator(COMBAT.build).click();
  await page.waitForTimeout(300);
  const building = { tray: await count(page, '.tool-tray'), dock: await count(page, RAID.combatDock), ret: await count(page, COMBAT.buildReturn) };
  await page.locator(COMBAT.buildReturn).click();
  await page.waitForTimeout(300);
  out.build = { ...building, back: await count(page, RAID.combatDock), trayAfter: await count(page, '.tool-tray') };
  out.build.pass = building.tray === 1 && building.dock === 0 && building.ret === 1 && out.build.back === 1 && out.build.trayAfter === 0;

  const pausedBefore = await pressed(page, COMBAT.pause);
  await page.locator(COMBAT.pause).click();
  await page.waitForTimeout(200);
  out.time = { pausedBefore, pausedAfter: await pressed(page, COMBAT.pause) };
  out.time.pass = out.time.pausedAfter !== pausedBefore;
  if (out.time.pausedAfter) await page.locator(COMBAT.pause).click();

  await page.locator(RAID.hero).click();
  await page.waitForTimeout(200);
  const bubble = await count(page, RAID.dismissConfirm);
  await page.locator(RAID.dismissAction('confirm')).click();
  await page.waitForTimeout(400);
  out.dismiss = { bubble, dock: await count(page, RAID.combatDock), domestic: await count(page, '.hud-top-left'), hero: (await page.locator(RAID.hero).innerText()).trim() };
  out.dismiss.pass = bubble === 1 && out.dismiss.dock === 0 && out.dismiss.domestic === 1 && out.dismiss.hero === '전투준비';
  await context.close();

  // Narrow screens: the last colonist in crisis is scrolled out → a red dot at the strip end.
  ({ context, page } = await openCombatScreen(browser, vp, NOTCH, 1, [{ index: 3, hits: CRISIS_HITS }]));
  const strip = await page.evaluate(() => {
    const s = document.querySelector('[data-combat-strip]');
    return s === null ? null : { scrollWidth: s.scrollWidth, clientWidth: s.clientWidth };
  });
  out.redDot = { ...strip, dots: await page.locator(COMBAT.redDot).evaluateAll((els) => els.map((e) => e.getAttribute('data-combat-strip-dot'))) };
  const scrolls = strip !== null && strip.scrollWidth > strip.clientWidth + 1;
  out.redDot.pass = scrolls ? out.redDot.dots.includes('right') : out.redDot.dots.length === 0;
  await context.close();

  out.pass = Object.values(out).every((v) => v.pass === true);
  return out;
}

// ---------------------------------------------------------------------------
// W2-6 start screen [해치 개방] (docs/spec/ai.md AI-36 / AI-37, UX_V1 P1a-07)
// ---------------------------------------------------------------------------

const SETUP = {
  root: '[data-hud="setup"]',
  cards: '[data-hud="setup"] [data-setup-card]',
  locked: '[data-hud="setup"] [data-setup-card][data-locked="true"]',
  lock: (i) => `[data-hud="setup"] [data-setup-lock="${i}"]`,
  reroll: '[data-hud="setup"] [data-setup-action="reroll"]',
  confirm: '[data-hud="setup"] [data-setup-action="confirm"]',
  cancel: '[data-hud="setup"] [data-setup-action="cancel"]',
  header: '[data-hud="setup"] .start-setup-header',
  newGame: '[data-sheet="hub"] [data-save-action="newGame"]',
  dayClock: '.hud-top-left .status-item .status-value',
};

/**
 * AI-37 in-page measurement of the start screen (not field HUD: no 20% budget, no top band, its buttons carry text):
 * every button hit box >= minTarget, every button / card / flaw badge inside the safe area, no text overflow, no
 * vertical scroll of the overlay, card / lock / cancel counts, the A-03 background loaded, no visible field HUD.
 */
function measureSetup(args) {
  const { insets, minTarget } = args;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible = (el) => el.getClientRects().length > 0;
  const root = document.querySelector('[data-hud="setup"]');
  const fieldHud = [...document.querySelectorAll('[data-hud="field"]')].filter(visible).length;
  if (root === null || !visible(root)) return { viewport: `${vw}x${vh}`, setupPresent: false, fieldHud };

  const buttons = [...root.querySelectorAll('button')].filter(visible);
  const sizes = buttons.map((b) => {
    const r = b.getBoundingClientRect();
    return {
      name: b.getAttribute('data-setup-action') ?? `lock-${b.getAttribute('data-setup-lock')}`,
      w: Math.round(r.width * 10) / 10,
      h: Math.round(r.height * 10) / 10,
    };
  });
  const tooSmall = sizes.filter((s) => s.w < minTarget || s.h < minTarget);

  const safe = { left: insets.left, top: insets.top, right: vw - insets.right, bottom: vh - insets.bottom };
  const inSafe = (r) =>
    r.left >= safe.left - 0.5 && r.top >= safe.top - 0.5 && r.right <= safe.right + 0.5 && r.bottom <= safe.bottom + 0.5;
  const outsideSafe = [];
  for (const el of [...buttons, ...root.querySelectorAll('[data-setup-card], .start-card-flaw')]) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (!inSafe(r)) outsideSafe.push({ el: el.className, box: [r.left, r.top, r.right, r.bottom].map(Math.round) });
  }

  const overflow = [];
  const openTips = [...root.querySelectorAll('.tooltip')].filter((t) => t instanceof HTMLElement);
  const tipDisplay = openTips.map((t) => t.style.display);
  for (const t of openTips) t.style.display = 'none';
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!(el instanceof HTMLElement) || !visible(el)) continue;
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
      overflow.push({ el: el.className || el.tagName, axis: 'x', text: el.innerText?.slice(0, 30) });
    if (el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0)
      overflow.push({ el: el.className || el.tagName, axis: 'y', text: el.innerText?.slice(0, 30) });
  }
  openTips.forEach((t, i) => {
    t.style.display = tipDisplay[i] ?? '';
  });
  const rr = root.getBoundingClientRect();
  if (rr.left < -0.5 || rr.top < -0.5 || rr.right > vw + 0.5 || rr.bottom > vh + 0.5)
    overflow.push({ el: root.className, axis: 'viewport' });
  const doc = document.scrollingElement ?? document.documentElement;
  const noScroll = root.scrollHeight <= root.clientHeight && doc.scrollHeight <= window.innerHeight;
  const bg = root.querySelector('img');

  return {
    viewport: `${vw}x${vh}`,
    setupPresent: true,
    fieldHud,
    buttons: buttons.length,
    minTarget: sizes.length ? `${Math.min(...sizes.map((s) => s.w))}x${Math.min(...sizes.map((s) => s.h))}` : '0x0',
    tooSmall,
    outsideSafe,
    overflow,
    noScroll,
    cards: root.querySelectorAll('[data-setup-card]').length,
    lockedCards: root.querySelectorAll('[data-setup-card][data-locked="true"]').length,
    cancelButtons: root.querySelectorAll('[data-setup-action="cancel"]').length,
    bgLoaded: bg instanceof HTMLImageElement && bg.complete && bg.naturalWidth > 0,
  };
}

function judgeSetup(s) {
  return (
    s.setupPresent === true &&
    s.fieldHud === 0 &&
    s.tooSmall.length === 0 &&
    s.outsideSafe.length === 0 &&
    s.overflow.length === 0 &&
    s.noScroll &&
    s.cards === COLONIST_COUNT &&
    s.lockedCards === s.expect.locked &&
    s.cancelButtons === s.expect.cancel &&
    s.bgLoaded
  );
}

async function waitSetup(page) {
  await page.waitForSelector(SETUP.root);
  await page.waitForFunction(() => {
    const img = document.querySelector('[data-hud="setup"] img');
    return img instanceof HTMLImageElement && img.complete;
  });
  await page.waitForTimeout(200);
}

/** 시스템 › 저장 › [새 게임] from the field HUD (the hub remembers its page, so the tab / page are picked explicitly). */
async function openNewGame(page) {
  if ((await count(page, SEL.hubSheet)) === 0) {
    await page.locator(SEL.hub).click();
    await page.waitForSelector(SEL.hubSheet);
  }
  await page.locator(`${SEL.hubSheet} [data-hub-tab="system"]`).click();
  await page.waitForTimeout(150);
  await page.locator(`${SEL.hubSheet} [data-hub-page="save"]`).click();
  await page.waitForTimeout(150);
  await page.locator(SETUP.newGame).click();
  await waitSetup(page);
}

const cardTexts = (page) => page.locator(SETUP.cards).evaluateAll((cards) => cards.map((c) => c.innerText));
const lockedFlags = (page) =>
  page.locator(SETUP.cards).evaluateAll((cards) => cards.map((c) => c.getAttribute('data-locked') === 'true'));
const dayClock = async (page) => ((await page.locator(SETUP.dayClock).first().textContent()) ?? '').trim();
/** `Day N · HH:MM` -> minutes since day 1 00:00 (null when unreadable). */
const clockMinutes = (text) => {
  const m = /^Day\s+(\d+)\s+·\s+(\d{2}):(\d{2})$/.exec(text);
  return m === null ? null : (Number(m[1]) - 1) * 1440 + Number(m[2]) * 60 + Number(m[3]);
};

/** AI-37 measured states: `setup`, `setup-locked` (slot 1 locked + one reroll), `setup-newgame` ([닫기] shown). */
async function setupStates(browser, vp, insets, scale) {
  const tag = insets === null ? 'plain' : 'notch';
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  const states = [];
  const snap = async (page, name, expect) => {
    if (scale === 1) {
      const m = await page.evaluate(measureSetup, { insets: insets ?? zero, minTarget: MIN_TARGET });
      states.push({ state: name, insets: tag, setup: true, expect, ...m });
    }
    if (SHOTS && scale === 2) await page.screenshot({ path: `${SHOTS}/${vp.width}x${vp.height}-${tag}-${name}.png` });
  };
  let { context, page } = await newPage(browser, vp, { insets, scale, url: SETUP_URL, waitHud: false });
  await waitSetup(page);
  await snap(page, 'setup', { locked: 0, cancel: 0 });
  await page.locator(SETUP.lock(1)).click();
  await page.locator(SETUP.reroll).click();
  await page.waitForTimeout(200);
  await snap(page, 'setup-locked', { locked: 1, cancel: 0 });
  await context.close();
  ({ context, page } = await newPage(browser, vp, { insets, scale }));
  await openNewGame(page);
  await snap(page, 'setup-newgame', { locked: 0, cancel: 1 });
  await context.close();
  return states;
}

/** AI-36 / AI-37 interaction checks (plain insets). */
async function setupChecks(browser, vp) {
  const out = {};

  // Legacy entry: `?seed=1` opens the field HUD directly, no start screen (the 128 existing items rely on it).
  let { context, page } = await newPage(browser, vp);
  out.fieldDirect = { setup: await count(page, SETUP.root), field: await count(page, '[data-hud="field"]') };
  out.fieldDirect.pass = out.fieldDirect.setup === 0 && out.fieldDirect.field > 0;
  await context.close();

  // `?seed=1&setup=1`: the first start screen cannot be cancelled (no [닫기], ESC / right click ignored).
  ({ context, page } = await newPage(browser, vp, { url: SETUP_URL, waitHud: false }));
  await waitSetup(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const header = await page.locator(SETUP.header).boundingBox();
  if (header !== null) await page.mouse.click(header.x + header.width - 10, header.y + header.height / 2, { button: 'right' });
  await page.waitForTimeout(150);
  out.initialNoCancel = {
    setup: await count(page, SETUP.root),
    cancelButtons: await count(page, SETUP.cancel),
    field: await count(page, '[data-hud="field"]'),
  };
  out.initialNoCancel.pass =
    out.initialNoCancel.setup === 1 && out.initialNoCancel.cancelButtons === 0 && out.initialNoCancel.field === 0;

  // Lock: tap -> only that card; another card -> the lock moves; the same card again -> released (never 2 locks).
  const flags = [];
  for (const i of [0, 2, 2]) {
    await page.locator(SETUP.lock(i)).click();
    await page.waitForTimeout(100);
    flags.push(await lockedFlags(page));
  }
  const ariaPressed0 = await page.locator(SETUP.lock(0)).getAttribute('aria-pressed');
  out.lockToggle = { flags, ariaPressed0 };
  out.lockToggle.pass =
    JSON.stringify(flags) === JSON.stringify([[true, false, false], [false, false, true], [false, false, false]]) &&
    ariaPressed0 === 'false';

  // Reroll with slot 1 locked: its card text is unchanged, at least one other card changes; unlimited (5 more taps).
  await page.locator(SETUP.lock(1)).click();
  await page.waitForTimeout(100);
  const before = await cardTexts(page);
  await page.locator(SETUP.reroll).click();
  await page.waitForTimeout(150);
  const after = await cardTexts(page);
  for (let k = 0; k < 5; k++) await page.locator(SETUP.reroll).click();
  await page.waitForTimeout(150);
  const afterMore = await cardTexts(page);
  out.rerollKeepsLocked = {
    lockedSame: before[1] === after[1] && before[1] === afterMore[1],
    othersChanged: [0, 2].some((i) => before[i] !== after[i]),
    flags: await lockedFlags(page),
  };
  out.rerollKeepsLocked.pass =
    out.rerollKeepsLocked.lockedSame &&
    out.rerollKeepsLocked.othersChanged &&
    JSON.stringify(out.rerollKeepsLocked.flags) === JSON.stringify([false, true, false]);

  // [해치 개방]: the overlay closes, field HUD shows day 1 06:00, unpaused, 1x, hatch on screen (no [기지 복귀]).
  await page.locator(SETUP.confirm).click();
  await page.waitForSelector('[data-hud="field"]');
  await page.waitForTimeout(100);
  out.confirm = {
    setup: await count(page, SETUP.root),
    clock: await dayClock(page),
    paused: await pressed(page, SEL.pause),
    speed: await label(page, SEL.speed),
    baseReturn: await count(page, SEL.baseReturn),
  };
  out.confirm.pass =
    out.confirm.setup === 0 &&
    out.confirm.clock === DAY1_CLOCK &&
    !out.confirm.paused &&
    (out.confirm.speed ?? '').startsWith('현재 1×') &&
    out.confirm.baseReturn === 0;
  await context.close();

  // 시스템 › 저장 › [새 게임] then [닫기]: paused at 3x before the hub -> exactly paused at 3x again, same clock, hub
  // closed, field HUD back.
  ({ context, page } = await newPage(browser, vp));
  await page.locator(SEL.speed).click(); // 1 -> 3
  await page.waitForTimeout(150);
  await page.locator(SEL.pause).click();
  await page.waitForTimeout(250);
  const clockBefore = await dayClock(page);
  await openNewGame(page);
  const newGame = {
    setup: await count(page, SETUP.root),
    cancelButtons: await count(page, SETUP.cancel),
    field: await count(page, '[data-hud="field"]'),
    hub: await count(page, SEL.hubSheet),
  };
  await page.locator(SETUP.cancel).click();
  await page.waitForSelector('[data-hud="field"]');
  await page.waitForTimeout(150);
  out.newGameClose = {
    newGame,
    setupAfter: await count(page, SETUP.root),
    hubAfter: await count(page, SEL.hubSheet),
    clockBefore,
    clockAfter: await dayClock(page),
    paused: await pressed(page, SEL.pause),
    speed: await label(page, SEL.speed),
  };
  out.newGameClose.pass =
    newGame.setup === 1 &&
    newGame.cancelButtons === 1 &&
    newGame.field === 0 &&
    newGame.hub === 0 &&
    out.newGameClose.setupAfter === 0 &&
    out.newGameClose.hubAfter === 0 &&
    out.newGameClose.clockAfter === clockBefore &&
    out.newGameClose.paused &&
    (out.newGameClose.speed ?? '').startsWith('현재 3×');

  // Running at 1x: the start screen keeps the world paused (2.5 s there = 4 game minutes if it ran), ESC returns to
  // running 1x. Clock read with the hub open (paused) vs right after ESC: at most 1 minute apart.
  // Commands are queued and applied on the next frame: wait after every tap so a busy run never merges them.
  for (let i = 0; i < 3; i++) {
    await page.locator(SEL.speed).click(); // 3 -> 6 -> 12 -> 1
    await page.waitForTimeout(150);
  }
  await page.locator(SEL.pause).click(); // running
  await page.waitForTimeout(250);
  const runningBeforeHub = !(await pressed(page, SEL.pause));
  const speedBeforeHub = await label(page, SEL.speed);
  await page.locator(SEL.hub).click();
  await page.waitForSelector(SEL.hubSheet);
  await page.waitForTimeout(150);
  const hubClock = clockMinutes(await dayClock(page));
  await openNewGame(page);
  await page.waitForTimeout(2500);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-hud="field"]');
  const escClock = clockMinutes(await dayClock(page));
  // PR-W3-3A: the restore commands apply on the next frame — read the time controls after it (the clock above is read
  // at once). Reading them in the same instant raced the frame (reproduced on main: 2 of 6 runs read `paused`).
  await page.waitForTimeout(150);
  out.newGameEsc = {
    runningBeforeHub,
    speedBeforeHub,
    setupAfter: await count(page, SETUP.root),
    hubAfter: await count(page, SEL.hubSheet),
    hubClock,
    escClock,
    paused: await pressed(page, SEL.pause),
    speed: await label(page, SEL.speed),
  };
  out.newGameEsc.pass =
    runningBeforeHub &&
    (speedBeforeHub ?? '').startsWith('현재 1×') &&
    out.newGameEsc.setupAfter === 0 &&
    out.newGameEsc.hubAfter === 0 &&
    hubClock !== null &&
    escClock !== null &&
    escClock - hubClock >= 0 &&
    escClock - hubClock <= 1 &&
    !out.newGameEsc.paused &&
    (out.newGameEsc.speed ?? '').startsWith('현재 1×');

  // Right click cancels a [새 게임] start screen too.
  await openNewGame(page);
  const rc = await page.locator(SETUP.header).boundingBox();
  if (rc !== null) await page.mouse.click(rc.x + rc.width - 10, rc.y + rc.height / 2, { button: 'right' });
  await page.waitForTimeout(200);
  out.newGameRightClick = { setupAfter: await count(page, SETUP.root), hubAfter: await count(page, SEL.hubSheet) };
  out.newGameRightClick.pass = out.newGameRightClick.setupAfter === 0 && out.newGameRightClick.hubAfter === 0;

  // [새 게임] on day 2 then [해치 개방]: a new world at day 1 06:00, unpaused, 1x.
  await openDeveloperPage(page);
  await skipDays(page, 1);
  await page.waitForTimeout(150);
  const dayBefore = await dayClock(page);
  await openNewGame(page);
  await page.locator(SETUP.confirm).click();
  await page.waitForSelector('[data-hud="field"]');
  await page.waitForTimeout(100);
  out.newGameConfirm = {
    dayBefore,
    clock: await dayClock(page),
    hub: await count(page, SEL.hubSheet),
    paused: await pressed(page, SEL.pause),
    speed: await label(page, SEL.speed),
  };
  // Same 1-minute slack as the ESC check above: at 1× a game minute is ~0.6 s, so a slow headless frame can read 06:01.
  const confirmClock = clockMinutes(out.newGameConfirm.clock);
  const day1Clock = clockMinutes(DAY1_CLOCK);
  out.newGameConfirm.pass =
    dayBefore.startsWith('Day 2') &&
    confirmClock !== null &&
    day1Clock !== null &&
    confirmClock - day1Clock >= 0 &&
    confirmClock - day1Clock <= 1 &&
    out.newGameConfirm.hub === 0 &&
    !out.newGameConfirm.paused &&
    (out.newGameConfirm.speed ?? '').startsWith('현재 1×');
  await context.close();

  out.pass = [
    out.fieldDirect,
    out.initialNoCancel,
    out.lockToggle,
    out.rerollKeepsLocked,
    out.confirm,
    out.newGameClose,
    out.newGameEsc,
    out.newGameRightClick,
    out.newGameConfirm,
  ].every((c) => c.pass);
  return out;
}

/**
 * W2: which world layer drew the field at 852x393 (`?seed=1`, then `?preset=raid` after the raid starts is not needed:
 * the layer is chosen per page load). GL mode passes when `.game-canvas-gl` is visible (the GL world drew a frame);
 * 2D mode passes when there is no GL canvas at all.
 */
async function rendererCheck(browser) {
  const { context, page } = await newPage(browser, VIEWPORTS[0]);
  await page.waitForTimeout(1500);
  const probe = await page.evaluate(() => {
    const gl = document.querySelector('.game-canvas-gl');
    const probeCanvas = document.createElement('canvas');
    return {
      glCanvasPresent: gl !== null,
      glVisible: gl !== null && getComputedStyle(gl).visibility === 'visible',
      browserHasWebgl2: probeCanvas.getContext('webgl2') !== null,
    };
  });
  await context.close();
  const pass = RENDERER === '2d' ? !probe.glCanvasPresent : probe.glVisible;
  return { mode: RENDERER, ...probe, pass };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const browser = await chromium.launch();
const renderer = await rendererCheck(browser);
const report = [];
const interactions = [];
const objectSheets = [];
const zoneFlows = [];
const productionFlows = [];
const alertFlows = [];
const setupFlows = [];
const raidFlows = [];
const lineFlows = [];
const aimLabelFlows = [];
let failed = !renderer.pass;
// Progress goes to stderr so stdout stays one JSON document.
const progress = (msg) => process.stderr.write(`[audit] ${msg}\n`);
/** `AUDIT_ONLY=combat` runs the combat profile (+ the renderer check) only — a quick loop while tuning the combat HUD. */
const ONLY_COMBAT = process.env.AUDIT_ONLY === 'combat';
for (const vp of ONLY_COMBAT ? [] : VIEWPORTS) {
  for (const insets of [null, NOTCH]) {
    for (const scale of SHOTS ? [1, 2] : [1]) {
      progress(`${vp.width}x${vp.height} ${insets === null ? 'plain' : 'notch'} x${scale}: states`);
      const { states, objectSheet, zones, production } = await measureStates(browser, vp, insets, scale);
      if (scale === 1) objectSheets.push({ viewport: `${vp.width}x${vp.height}`, insets: insets === null ? 'plain' : 'notch', ...objectSheet });
      if (scale === 1) {
        zoneFlows.push({ viewport: `${vp.width}x${vp.height}`, insets: insets === null ? 'plain' : 'notch', ...zones });
        if (!zones.pass) failed = true;
        productionFlows.push({ viewport: `${vp.width}x${vp.height}`, insets: insets === null ? 'plain' : 'notch', ...production });
        if (!production.pass) failed = true;
      }
      for (const s of [
        ...states,
        ...(await alertStates(browser, vp, insets, scale)),
        ...(await raidStates(browser, vp, insets, scale)),
      ]) {
        s.pass = s.profile === 'combat' ? judgeCombat(s) : judge(s);
        if (s.profile !== 'combat' && ratioCap(s) !== MAX_RATIO) {
          s.ratioException = EXCEPTION_LABEL;
          progress(`${EXCEPTION_LABEL} ${s.viewport} ${s.insets} ${s.state}: HUD ${s.hudRatioPct}% (cap ${EXCEPTION_MAX_RATIO * 100}%)`);
        }
        if (!s.pass) failed = true;
        report.push(s);
      }
      for (const s of await setupStates(browser, vp, insets, scale)) {
        s.pass = judgeSetup(s);
        if (!s.pass) failed = true;
        report.push(s);
      }
    }
  }
  progress(`${vp.width}x${vp.height}: flows`);
  const checks = await interactionChecks(browser, vp);
  if (!checks.pass) failed = true;
  interactions.push(checks);
  const alerts = await alertChecks(browser, vp);
  if (!alerts.pass) failed = true;
  alertFlows.push({ viewport: `${vp.width}x${vp.height}`, ...alerts });
  const raid = await raidChecks(browser, vp);
  if (!raid.pass) failed = true;
  raidFlows.push({ viewport: `${vp.width}x${vp.height}`, ...raid });
  const setup = await setupChecks(browser, vp);
  if (!setup.pass) failed = true;
  setupFlows.push({ viewport: `${vp.width}x${vp.height}`, ...setup });
  progress(`${vp.width}x${vp.height}: aim label`);
  const aimLabel = await aimLabelChecks(browser, vp);
  if (!aimLabel.pass) failed = true;
  aimLabelFlows.push({ viewport: `${vp.width}x${vp.height}`, ...aimLabel });
  progress(`${vp.width}x${vp.height}: line handles`);
  const line = await lineHandleChecks(browser, vp);
  if (!line.pass) failed = true;
  lineFlows.push({ viewport: `${vp.width}x${vp.height}`, ...line });
}
// UX-12 v4 / UX-16 v4 combat profile: 932x430 (base device) + the two small phones, plain and notch.
const combatFlows = [];
for (const vp of COMBAT_VIEWPORTS) {
  progress(`combat ${vp.width}x${vp.height}`);
  for (const insets of [null, NOTCH]) {
    for (const scale of SHOTS ? [1, 2] : [1]) {
      for (const s of await combatStates(browser, vp, insets, scale)) {
        s.pass = judgeCombat(s);
        if (!s.pass) failed = true;
        report.push(s);
      }
    }
  }
  const combat = await combatChecks(browser, vp);
  if (!combat.pass) failed = true;
  combatFlows.push({ viewport: `${vp.width}x${vp.height}`, ...combat });
}
progress('rotate');
const rotate = await rotateChecks(browser);
if (!rotate.pass) failed = true;
await browser.close();
progress(`done: ${failed ? 'FAIL' : 'PASS'}`);
console.log(
  JSON.stringify(
    {
      appUrl: APP_URL,
      raidUrl: RAID_URL,
      renderer,
      minTarget: MIN_TARGET,
      rosterMinWidth: ROSTER_MIN_WIDTH,
      maxRatioPct: MAX_RATIO * 100,
      ratioExceptions: { label: EXCEPTION_LABEL, maxRatioPct: EXCEPTION_MAX_RATIO * 100, states: RATIO_EXCEPTIONS },
      topBandMaxPx: TOP_BAND_MAX,
      notchInsets: NOTCH,
      heroLabels: HERO_LABELS,
      results: report,
      objectSheets,
      zoneFlows,
      productionFlows,
      alertFlows,
      setupFlows,
      raidFlows,
      combatProfile: {
        viewports: COMBAT_VIEWPORTS.map((v) => `${v.width}x${v.height}`),
        topMaxPct: COMBAT_TOP_MAX * 100,
        dockMaxPct: COMBAT_DOCK_MAX * 100,
        fieldMinPct932: COMBAT_FIELD_MIN * 100,
      },
      combatFlows,
      lineFlows,
      aimLabelFlows,
      interactions,
      rotate,
    },
    null,
    2,
  ),
);
process.exit(failed ? 1 : 0);
