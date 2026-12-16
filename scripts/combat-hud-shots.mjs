#!/usr/bin/env node
/**
 * Combat screen HUD v4 review screenshots (UX-12 v4, director 2026-12-13): 7 captioned PNGs for the PR review.
 *
 * Usage:
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/combat-hud-shots.mjs http://localhost:4173 docs/screenshots/combat-hud-v4 [mockup.png]
 * Needs Playwright with Chromium (not a project dependency; e.g. `npx -p playwright node scripts/combat-hud-shots.mjs`).
 *
 * Every shot is the default gl renderer, entered like a player would: the start screen (`?seed=1&setup=1`) →
 * [전투 테스트 바로 시작] → [전투준비] → 「환복 후 배치」, at deviceScaleFactor 2 with the landscape iPhone insets
 * (left / right 59 px, bottom 21 px — OQ-117). Each PNG carries a Korean title and the "눈으로 확인할 것" lines on top.
 * The 7th shot puts the director mockup (third argument) next to shot 1 when it is given. `SHOTS=3,4` re-takes only
 * those shots. The committed files are these PNGs re-saved as WebP (Pillow, quality 88) to keep the repository small.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const OUT = process.argv[3] ?? 'docs/screenshots/combat-hud-v4';
const MOCKUP = process.argv[4] ?? null;
/** `SHOTS=3,4` re-takes only those shots (7 reuses the saved raw shot 1). */
const ONLY = process.env.SHOTS ? new Set(process.env.SHOTS.split(',').map(Number)) : null;
const want = (n) => ONLY === null || ONLY.has(n);
const RAW_FULL = `${tmpdir()}/combat-hud-v4-raw-full.png`;
const NOTCH = { top: 0, right: 59, bottom: 21, left: 59 };
const SCALE = 2;
const RAID_WAIT_MS = 60000;

const START_URL = (() => {
  const url = new URL(BASE);
  url.searchParams.set('seed', '1');
  url.searchParams.set('setup', '1');
  return url.toString();
})();

const S = {
  quickRaid: '[data-hud="setup"] [data-setup-action="quickRaid"]',
  hero: '[data-hud-label="hero"]',
  musterStandard: '[data-sheet="muster"] [data-muster-mode="standard"]',
  dock: '[data-combat-dock]',
  engaged: '[data-combat-top] [data-combat-timer="engaged"]',
  pause: '[data-combat-time] [data-hud-button] >> nth=0',
  speed: '[data-combat-time] [data-hud-button] >> nth=1',
  hub: '.hud-top-right [data-hud-button] >> nth=1',
  hubSheet: '[data-sheet="hub"]',
  spell: (id) => `[data-combat-spell="${id}"]`,
  ammo: (kind) => `[data-combat-ammo="${kind}"]`,
};

async function open(browser, vp, wounds = []) {
  const context = await browser.newContext({
    viewport: vp,
    deviceScaleFactor: SCALE,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto(START_URL, { waitUntil: 'networkidle' });
  await page.addStyleTag({
    content: `:root{--safe-top:${NOTCH.top}px !important;--safe-right:${NOTCH.right}px !important;--safe-bottom:${NOTCH.bottom}px !important;--safe-left:${NOTCH.left}px !important;}`,
  });
  await page.waitForSelector(S.quickRaid);
  await page.locator(S.quickRaid).click();
  await page.waitForSelector(S.hero);
  await page.waitForTimeout(500);
  if (wounds.length > 0) {
    await page.locator(S.hub).click();
    await page.waitForSelector(S.hubSheet);
    await page.locator(`${S.hubSheet} [data-hub-tab="system"]`).click();
    await page.waitForTimeout(150);
    await page.locator(`${S.hubSheet} [data-hub-page="developer"]`).click();
    await page.waitForTimeout(150);
    const damage = page.locator(`${S.hubSheet} section`, {
      has: page.locator('select option[value="physical"]'),
    });
    for (const { index, hits } of wounds) {
      await damage.locator('select').nth(0).selectOption({ index });
      await damage.locator('select').nth(1).selectOption('physical');
      for (let i = 0; i < hits; i++) {
        await damage.getByRole('button').last().click();
        await page.waitForTimeout(60);
      }
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await page.locator(S.hero).click();
  await page.waitForTimeout(300);
  await page.locator(S.musterStandard).click();
  await page.waitForSelector(S.dock);
  await page.waitForTimeout(800);
  return { context, page };
}

/**
 * Runs at 3× until `done()`, then back to 1×. Not faster: at deviceScaleFactor 2 headless Chromium draws GL on the CPU
 * and answers slowly, so 12× would run the whole fight between two checks.
 */
async function fastUntil(page, done) {
  const until = Date.now() + RAID_WAIT_MS;
  while (Date.now() < until && !(await done())) {
    if ((await page.locator(S.pause).getAttribute('aria-pressed')) === 'true') await page.locator(S.pause).click();
    const speed = (await page.locator(S.speed).getAttribute('aria-label')) ?? '';
    if (!speed.startsWith('현재 3×')) await page.locator(S.speed).click();
    await page.waitForTimeout(150);
  }
  await setSpeedOne(page);
  return done();
}

async function setSpeedOne(page) {
  for (let i = 0; i < 4; i++) {
    const speed = (await page.locator(S.speed).getAttribute('aria-label')) ?? '';
    if (speed.startsWith('현재 1×')) return;
    await page.locator(S.speed).click();
    await page.waitForTimeout(120);
  }
}

async function shot(page, clip) {
  return page.screenshot(clip === undefined ? {} : { clip });
}

/**
 * The dock band with its cells above the cards (bottom inset + dock + cell lift ≈ 131 px), without the aux row,
 * horizontally around the elements `selector` matches (± `pad` px).
 */
async function dockClip(page, vp, selector, pad = 16) {
  const boxes = await page.locator(selector).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right };
    }),
  );
  const left = Math.max(0, Math.min(...boxes.map((b) => b.left)) - pad);
  const right = Math.min(vp.width, Math.max(...boxes.map((b) => b.right)) + pad);
  return { x: left, y: vp.height - 136, width: right - left, height: 136 };
}

/** Renders the caption (title + checks) over one or more images (side by side) and writes the PNG. */
async function compose(browser, file, title, checks, images, labels = [], scale = 1) {
  const widths = (await Promise.all(images.map((img) => imageWidth(img)))).map((w) => Math.round(w * scale));
  const total = widths.reduce((a, b) => a + b, 0) + (images.length - 1) * 24;
  const width = Math.max(total + 64, 1200);
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const imgs = images
    .map((img, i) => {
      const label = labels[i] === undefined ? '' : `<div class="label">${labels[i]}</div>`;
      return `<figure>${label}<img style="width:${widths[i]}px" src="data:image/png;base64,${img.toString('base64')}"></figure>`;
    })
    .join('');
  await page.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{margin:0;background:#0f1216;color:#e8edf2;font-family:'Noto Sans CJK KR','Noto Sans KR','Apple SD Gothic Neo',sans-serif}
    .cap{padding:28px 32px 18px}
    h1{margin:0 0 12px;font-size:40px;font-weight:800}
    .k{font-size:26px;font-weight:700;color:#2ec8d8;margin-bottom:6px}
    ul{margin:0;padding-left:30px;font-size:26px;line-height:1.5}
    .row{display:flex;gap:24px;padding:8px 32px 32px;align-items:flex-start}
    figure{margin:0}
    .label{font-size:24px;font-weight:700;margin:0 0 8px;color:#f2c94c}
    img{display:block;border-radius:6px}
  </style></head><body><div class="cap"><h1>${title}</h1><div class="k">눈으로 확인할 것</div><ul>${checks
    .map((c) => `<li>${c}</li>`)
    .join('')}</ul></div><div class="row">${imgs}</div></body></html>`);
  await page.waitForTimeout(200);
  const body = await page.locator('body').boundingBox();
  const height = Math.ceil(body?.height ?? 800);
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(100);
  const png = await page.screenshot({ clip: { x: 0, y: 0, width, height } });
  writeFileSync(`${OUT}/${file}`, png);
  await context.close();
}

async function imageWidth(buffer) {
  // PNG IHDR width (bytes 16..19).
  return buffer.readUInt32BE(16);
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const BIG = { width: 932, height: 430 };
const SMALL = { width: 780, height: 360 };

let context;
let page;

// 1) The whole combat screen at 932x430, raiders on the map.
if (want(1)) {
  ({ context, page } = await open(browser, BIG));
  await fastUntil(page, async () => (await page.locator(S.engaged).count()) === 1);
  // The 교전 clock starts at the first shot: wait for it to run a few seconds at 1×.
  await page.waitForFunction(
    () => /교전 0:(0[4-9]|[1-5]\d)/.test(document.querySelector('[data-combat-timer]')?.textContent ?? ''),
    null,
    {
      timeout: 90000,
    },
  );
  const full = await shot(page);
  writeFileSync(RAW_FULL, full);
  await compose(
    browser,
    '01-combat-screen-932x430.png',
    '1) 전투 화면 전체 — 932×430 (iPhone 15 Plus 가로)',
    [
      '날짜·⚡·건설 버튼 같은 내정 표시가 사라졌는가',
      '위쪽에 적 수·사기 막대 / 타이머(교전 m:ss) / 축전기가 보이는가',
      '아래 독에 정착민 카드·탄종·스펠 3장이 겹치지 않는가',
      '전장이 화면 높이의 60% 이상 보이는가 (자동 검사: 932×430 노치 65.3%)',
    ],
    [full],
  );
  await context.close();
}

// 2) A colonist in crisis (developer physical hits before the muster).
if (want(2)) {
  ({ context, page } = await open(browser, BIG, [{ index: 0, hits: 6 }]));
  const crisis = await shot(page, await dockClip(page, BIG, '[data-combat-card]'));
  await compose(
    browser,
    '02-crisis-card.png',
    '2) 위기 정착민 카드',
    [
      '출혈 경고(붉은 물방울)와 큰 청록 「엄폐」 덮개가 보이는가',
      '초상화·카드 윗줄의 스카프 색으로 누구인지 구분되는가',
      '덮개가 있어도 체력 막대(노랑/빨강)가 보이는가',
    ],
    [crisis],
  );
  await context.close();
}

// 3) Spell card states: ready + locked first, then cooling down + 🔋 short after a few pulses (a fresh, unhurt squad
// so the fight lasts through ~5 pulse cooldowns).
if (want(3)) {
  ({ context, page } = await open(browser, BIG));
  const ready = await shot(page, await dockClip(page, BIG, '[data-combat-spell]'));
  const canvas = await page.locator('canvas').first().boundingBox();
  // Batteries recharge about as fast as 전자기 펄스 alone drains them, so fire 방벽 펄스 (70) once first, then keep firing
  // 전자기 펄스 (25) at 1× (15 s game time per cooldown; faster speeds overshoot and the fight ends first). When 방벽
  // 펄스 comes off its 45 s cooldown the stock is below its cost: 🔋 short next to a cooling 전자기 펄스.
  const fire = async (id) => {
    await page.locator(S.spell(id)).click();
    await page.waitForTimeout(200);
    await page.mouse.click(canvas.x + canvas.width * 0.72, canvas.y + canvas.height * 0.3);
    await page.waitForTimeout(400);
  };
  let barrierFired = false;
  for (let i = 0; i < 16; i++) {
    const barrier = await page.locator(S.spell('barrierPulse')).getAttribute('data-combat-spell-state');
    const em = await page.locator(S.spell('emPulse')).getAttribute('data-combat-spell-state');
    console.log(`shot 3 pulse loop ${i}: emPulse ${em}, barrierPulse ${barrier}`);
    if (barrier === 'insufficientEnergy' && em === 'coolingDown') break;
    if (!barrierFired && barrier === 'ready') {
      await fire('barrierPulse');
      barrierFired = true;
    } else if (em === 'ready') await fire('emPulse');
    else {
      await page.waitForFunction(
        () =>
          ['emPulse', 'barrierPulse'].some(
            (id) =>
              document.querySelector(`[data-combat-spell="${id}"]`)?.getAttribute('data-combat-spell-state') !==
              'coolingDown',
          ),
        null,
        { timeout: 90000 },
      );
    }
  }
  const spent = await shot(page, await dockClip(page, BIG, '[data-combat-spell]'));
  await compose(
    browser,
    '03-spell-card-states.png',
    '3) 스펠 카드 상태',
    [
      '쓸 수 있는 카드(밝은 청록 테두리) / 🔋 부족(회색) / 쿨타임(회색 + 위에서 줄어드는 어두운 덮개) / 잠긴 긴급 보강(점선 빈 칸 + 자물쇠)이 구분되는가',
      '비용 배지(25 · 70)가 모두 축전기 막대와 같은 청록인가',
      '방벽 펄스에 작은 「임시」 표시가 있는가',
    ],
    [ready, spent],
    ['처음: 전자기 펄스·방벽 펄스 사용 가능', '펄스를 여러 번 쓴 뒤: 전자기 펄스 쿨타임 · 방벽 펄스 🔋 부족'],
  );
  await context.close();
}

// 4) EMP picked.
if (want(4) || want(5)) {
  ({ context, page } = await open(browser, BIG));
  await page.locator(S.ammo('emp')).click();
  await page.waitForTimeout(500);
  const emp = await shot(page, await dockClip(page, BIG, '[data-combat-ammo]'));
  await compose(
    browser,
    '04-ammo-emp.png',
    '4) 탄종 전환 — EMP 선택',
    [
      'EMP를 골랐을 때 EMP 버튼에만 발광 테두리가 있는가',
      'EMP 버튼의 남은 수 배지(청록 숫자)가 보이는가',
      '표준(구리색)·철갑(검정·금색)·EMP(청록·은색 + 번개)가 글자 없이 구분되는가',
    ],
    [emp],
  );

  // 5) Wrench work order picking.
  const firstCard = await page.locator('[data-combat-card]').first().getAttribute('data-combat-card');
  await page.locator(`[data-combat-card="${firstCard}"] [data-combat-slot="work"]`).click();
  await page.waitForTimeout(400);
  const work = await shot(page);
  await compose(
    browser,
    '05-wrench-work-order.png',
    '5) 렌치 작업 지시 — 작업 고르는 중',
    [
      '정착민 1 카드가 청록 점선 테두리 + 렌치 칸 청록으로 "작업 고르는 중"인가',
      '맵 대상 고르기 안내(쓰러진 동료 = 구조 · 다친 동료 = 치료 · 땅 = 이동)가 보이는가',
      '렌치를 다시 누르면 취소된다 (자동 검사 combatFlows.wrench)',
    ],
    [work],
  );
  await context.close();
}

// 6) 780x360: the strip scrolls, the hidden crisis card shows the red dot.
if (want(6)) {
  ({ context, page } = await open(browser, SMALL, [{ index: 3, hits: 6 }]));
  const small = await shot(page);
  await compose(
    browser,
    '06-small-780x360.png',
    '6) 작은 화면 780×360',
    [
      '정착민 카드 영역만 가로로 스크롤되는가 (세 번째 카드가 오른쪽에서 잘림)',
      '화면 밖 위기 카드(정착민 4)의 빨간 점이 정착민 영역 오른쪽 끝에 보이는가',
      '누름 영역이 작아지지 않았는가 (자동 검사: 모든 버튼 44×44 이상)',
    ],
    [small],
  );
  await context.close();
}

// 7) Side by side with the director mockup.
if (MOCKUP !== null && want(7)) {
  const full = readFileSync(RAW_FULL);
  const mock = readFileSync(MOCKUP);
  const ctx = await browser.newContext({
    viewport: { width: 1864, height: 1048 },
    deviceScaleFactor: 1,
  });
  const p = await ctx.newPage();
  await p.setContent(
    `<body style="margin:0;background:#000"><img style="display:block;width:1864px;height:1048px;object-fit:contain" src="data:image/png;base64,${mock.toString('base64')}"></body>`,
  );
  const mockScaled = await p.screenshot({
    clip: { x: 0, y: 0, width: 1864, height: 1048 },
  });
  await ctx.close();
  await compose(
    browser,
    '07-mockup-compare.png',
    '7) 디렉터 시안과 나란히 비교',
    [
      '큰 틀이 시안과 같은가: 상단 읽기 전용 현황 / 하단 전투 독(왼쪽 정착민 카드 · 가운데 탄종 · 오른쪽 스펠 카드) / 독 위 왼쪽 빨간 「소집해제」 + 「⏸ | 1×」',
      '고친 점: 스펠 3장(전자기 펄스 · 방벽 펄스 · 긴급 보강) · 탄종 3개(표준 · 철갑 · EMP, 「철갑탄 240」 막대 없음 · EMP 배지) · 별 3개 대신 적 사기 막대 · 「적 퇴각」 상자를 왼쪽 위로 합침',
    ],
    [mockScaled, full],
    ['디렉터 시안', '구현 (932×430)'],
    0.5,
  );
}
await browser.close();
console.log(`wrote ${OUT}`);
