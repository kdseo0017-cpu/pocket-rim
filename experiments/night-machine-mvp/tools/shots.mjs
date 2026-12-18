// Takes screenshots of key moments: peace, alarm, lever cascade, combat, after.
import { chromium } from 'playwright';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] ?? join(root, 'dist');
const seed = process.argv[3] ?? '15838';
const dpr = Number(process.argv[4] ?? 1);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: dpr });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('file://' + join(root, 'dist/night-machine.html') + '?seed=' + seed);
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, '0-help.png') });
await page.click('#help-close');
const g = (fn, arg) => page.evaluate(fn, arg);
const stepUntil = async (cond, max = 30 * 600) => {
  for (let i = 0; i < max; i += 30) {
    const done = await page.evaluate(([c]) => { const G = window.__game; G.setPaused(true); G.step(30); return new Function('s', 'return ' + c)(G.state); }, [cond]);
    if (done) return true;
  }
  return false;
};
await g(() => { window.__game.setPaused(true); window.__game.step(30 * 75); });
await page.waitForTimeout(250);
await page.screenshot({ path: join(out, '1-peace.png') });
await stepUntil("s.story.phase === 'alarm'");
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, '2-alarm.png') });
await g(() => { const G = window.__game; G.send({ t: 'battleStations' }); });
await page.click('#al-ok').catch(() => {});
await g(() => window.__game.setPaused(true));
// wait until enemies are close, then pull the lever
await stepUntil("s.enemies.some(e => Math.max(-e.x, e.x - s.W, -e.y, e.y - s.H) < 17)");
await g(() => window.__game.send({ t: 'lever', down: true }));
await stepUntil("s.lever.cascadeDir === 'off' && s.lever.cascadeT > 0.65", 30 * 60);
await page.waitForTimeout(200);
await page.screenshot({ path: join(out, '3-lever.png') });
await stepUntil('s.combat', 30 * 120);
await g(() => { window.__game.setPaused(true); window.__game.step(30 * 6); });
await page.waitForTimeout(200);
await page.screenshot({ path: join(out, '4-combat.png') });
await stepUntil('!s.combat', 30 * 240);
await g(() => { const G = window.__game; G.send({ t: 'lever', down: false }); G.send({ t: 'standDown' }); });
await stepUntil("s.lever.cascadeDir === null && !s.lever.down", 30 * 60);
await g(() => window.__game.step(30 * 2));
await page.waitForTimeout(200);
await page.screenshot({ path: join(out, '5-after.png') });
const st = await g(() => { const s = window.__game.state; return { t: s.time, d: s.distance, phase: s.story.phase, over: s.over, raids: s.stats.raids.length, log: s.log.slice(-8).map(l => l.text) }; });
console.log(JSON.stringify(st, null, 1));
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
