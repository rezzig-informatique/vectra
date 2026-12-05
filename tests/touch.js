/* Touch / small-screen test: emulates a phone (touch events, 412x915) against dist/vectra.html. */
const puppeteer = require('puppeteer-core'); const path = require('path'); const assert = require('assert');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome', SHOTS = process.env.SHOTS_DIR || path.join(__dirname, '..', 'docs', 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let passed = 0;
const ok = (n, c) => { assert.ok(c, n); passed++; console.log('  ok -', n); };
(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.setViewport({ width: 412, height: 915, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.goto('file://' + path.join(__dirname, '..', 'dist', 'vectra.html')); await sleep(600);
  const cdp = await p.createCDPSession();
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })) });
  const cvb = await (await p.$('#cv')).boundingBox();
  ok('side panel hidden on a phone, toggle button visible', await p.evaluate(() => getComputedStyle(document.getElementById('side')).display === 'none' && getComputedStyle(document.getElementById('side-toggle')).display !== 'none'));
  ok('touch action bar visible', await p.evaluate(() => getComputedStyle(document.getElementById('touchbar')).display !== 'none'));
  ok('touch targets are at least 40px', await p.evaluate(() => [...document.querySelectorAll('#tools button')].every((x) => x.getBoundingClientRect().width >= 40 && x.getBoundingClientRect().height >= 40)));
  // menu opens by tap
  await p.tap('.menu>button'); await sleep(100);
  ok('menu opens on tap (no hover needed)', await p.evaluate(() => getComputedStyle(document.querySelector('.menu .dd')).display === 'block'));
  await p.tap('#cv'); await sleep(100);
  ok('menu closes when tapping elsewhere', await p.evaluate(() => getComputedStyle(document.querySelector('.menu .dd')).display === 'none'));
  // draw a rectangle with a finger
  await p.tap('#tools button[data-tool=rect]'); await sleep(100);
  const x0 = cvb.x + 120, y0 = cvb.y + 250;
  await touch('touchStart', [[x0, y0]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[x0 + i * 20, y0 + i * 15]]); await touch('touchEnd', []);
  await sleep(150);
  ok('one-finger drag draws a rectangle', await p.evaluate(() => VX.model.allObjs(VX.S.doc).length === 1));
  // pinch zoom
  const z0 = await p.evaluate(() => VX.S.zoom), cx = cvb.x + 200, cy = cvb.y + 300;
  await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 40 - i * 8, cy], [cx + 40 + i * 8, cy]]);
  await touch('touchEnd', []); await sleep(100);
  const z1 = await p.evaluate(() => VX.S.zoom);
  ok('pinch out zooms in', z1 > z0 * 1.8);
  ok('pinch did not create extra objects', await p.evaluate(() => VX.model.allObjs(VX.S.doc).length === 1));
  // two-finger pan
  const pan0 = await p.evaluate(() => [VX.S.px, VX.S.py]);
  await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx - 40, cy + i * 10], [cx + 40, cy + i * 10]]); await touch('touchEnd', []); await sleep(100);
  const pan1 = await p.evaluate(() => [VX.S.px, VX.S.py]);
  ok('two-finger drag pans the canvas', Math.abs(pan1[1] - pan0[1]) > 30);
  // touchbar actions (CDP taps, to stay in the same touch sequence as the gestures above)
  const tapEl = async (sel) => { const r = await p.evaluate((q) => { const e = document.querySelector(q); e.scrollIntoView({ inline: 'center' }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, sel); await touch('touchStart', [r]); await touch('touchEnd', []); await sleep(120); };
  await sleep(600); await tapEl('#touchbar [data-act=undo]');
  ok('undo via on-screen button', await p.evaluate(() => VX.model.allObjs(VX.S.doc).length === 0));
  await tapEl('[data-act=toggleSide]'); await sleep(100);
  ok('properties drawer opens', await p.evaluate(() => getComputedStyle(document.getElementById('side')).display === 'flex'));
  await p.screenshot({ path: path.join(SHOTS, '07-mobile-drawer.png') });
  await tapEl('#side-close'); await sleep(100);
  ok('drawer closes with its close button', await p.evaluate(() => getComputedStyle(document.getElementById('side')).display === 'none'));
  await tapEl('.menu>button'); await sleep(100);
  await p.screenshot({ path: path.join(SHOTS, '08-mobile-menu.png') });
  ok('no page errors', errs.length === 0 || (console.log(errs), false));
  console.log(`\n${passed} touch checks passed`); await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
