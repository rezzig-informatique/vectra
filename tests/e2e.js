/* End-to-end test: drives the built single-file app in headless Chrome. Run: npm run build && npm run test:e2e */
const puppeteer = require('puppeteer-core');
const path = require('path');
const assert = require('assert');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const SHOTS = process.env.SHOTS_DIR || path.join(__dirname, '..', 'docs', 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
function ok(name, cond) { assert.ok(cond, name); passed++; console.log('  ok -', name); }

(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1360, height: 820 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  p.on('dialog', (d) => d.accept());
  await p.goto('file://' + path.join(__dirname, '..', 'dist', 'vectra.html')); await sleep(500);
  await p.evaluate(() => localStorage.clear());
  const cvBox = await (await p.$('#cv')).boundingBox();
  // page -> screen
  const S = () => p.evaluate(() => ({ z: VX.S.zoom, px: VX.S.px, py: VX.S.py }));
  const scr = async (x, y) => { const s = await S(); return { x: cvBox.x + s.px + x * s.z, y: cvBox.y + s.py + y * s.z }; };
  const drag = async (x0, y0, x1, y1, opts = {}) => {
    const a = await scr(x0, y0), c = await scr(x1, y1);
    await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move((a.x + c.x) / 2, (a.y + c.y) / 2, { steps: 3 }); await p.mouse.move(c.x, c.y, { steps: 3 }); await p.mouse.up();
  };
  const click = async (x, y) => { const a = await scr(x, y); await p.mouse.click(a.x, a.y); };
  const tool = async (t) => { await p.keyboard.press(t); await sleep(30); };
  const doc = () => p.evaluate(() => JSON.parse(JSON.stringify(VX.S.doc)));
  const objs = async () => (await doc()).layers.reduce((a, l) => a.concat(l.objs), []);
  const act = (n) => p.evaluate((n) => VX.ACT[n](), n);

  console.log('shapes');
  await p.evaluate(() => VX.app.zoomFit());
  await tool('r'); await drag(60, 80, 300, 220);
  await tool('e'); await drag(200, 140, 420, 300);
  await tool('s'); await drag(450, 80, 640, 270);
  let o = await objs();
  ok('3 shapes created', o.length === 3);
  ok('rect/ellipse/star kinds', o.map((x) => x.shape.kind).join() === 'rect,ellipse,star');

  console.log('select, move, undo/redo');
  await tool('v'); await click(120, 120);
  let sel = await p.evaluate(() => VX.S.sel.length); ok('click selects', sel === 1);
  await p.evaluate(() => { VX.S.smart = false; });
  await drag(120, 120, 140, 150);
  o = await objs(); console.log('m=', JSON.stringify(o[0].m), await S()); ok('move changes matrix', Math.abs(o[0].m[4] - 20) < 1.5 && Math.abs(o[0].m[5] - 30) < 1.5);
  await act('undo'); o = await objs(); ok('undo reverts move', o[0].m[4] === 0);
  await act('redo'); o = await objs(); ok('redo reapplies', Math.abs(o[0].m[4] - 20) < 1.5);

  console.log('boolean ops');
  await p.evaluate(() => { VX.S.sel = [VX.S.doc.layers[0].objs[0].id, VX.S.doc.layers[0].objs[1].id]; });
  const before = await objs();
  await act('intersect'); o = await objs();
  ok('intersect leaves 2 shapes (rect+ellipse -> 1, star)', o.length === 2);
  await act('undo'); await p.evaluate(() => { VX.S.sel = [VX.S.doc.layers[0].objs[0].id, VX.S.doc.layers[0].objs[1].id]; });
  await act('union'); o = await objs(); ok('union leaves 2 objects', o.length === 2);
  const ub = await p.evaluate(() => { const g = VX.geom; const x = VX.S.doc.layers[0].objs[0]; return g.subsBBox(x.subs, x.m); });
  ok('union bbox spans both shapes', ub.w > 300 && ub.h > 150);
  await act('undo');
  await act('undo'); // back to before intersect? ensure shapes restored
  o = await objs(); ok('undo restores 3 shapes', o.length === 3);

  console.log('pen tool + node edit');
  await tool('b');
  await click(80, 400); await drag(250, 380, 300, 440); await click(420, 470); await click(80, 400);
  o = await objs(); const pen = o[o.length - 1];
  ok('pen path closed with 3 nodes', pen.subs[0].closed && pen.subs[0].pts.length === 3);
  ok('pen drag made bezier handles', pen.subs[0].pts[1].ox !== null);
  await tool('n');
  await p.evaluate(() => VX.app.refresh());
  const nodes = await p.$$('#ov [data-n]'); ok('node overlay shows nodes', nodes.length === 3);
  await p.evaluate(() => { VX.S.nodeSel = [{ s: 0, i: 0 }]; });
  await p.evaluate(() => VX.app.refresh());
  await p.evaluate(() => document.querySelector('[data-nop=insert]').click());
  o = await objs(); ok('insert node adds a node', o[o.length - 1].subs[0].pts.length === 4);

  console.log('text (Arabic) + text on path');
  await tool('t'); { const a = await scr(80, 560); await p.mouse.click(a.x, a.y); await sleep(100); await p.keyboard.type('مرحباً بكم في فيكترا'); await p.keyboard.down('Control'); await p.keyboard.press('Enter'); await p.keyboard.up('Control'); await sleep(100); }
  o = await objs(); const tx = o[o.length - 1];
  ok('Arabic text object created', tx.type === 'text' && tx.text.indexOf('فيكترا') > 0);
  await p.evaluate(() => { const t = VX.S.doc.layers[0].objs; const text = t[t.length - 1]; text.size = 36; });
  await tool('v');
  await p.evaluate(() => { const L = VX.S.doc.layers[0].objs; VX.S.sel = [L[L.length - 1].id, L[L.length - 2].id]; });
  await act('attachText'); o = await objs();
  ok('text attached to path', o[o.length - 1].pathRef === o[o.length - 2].id);
  const svg = await p.evaluate(() => VX.model.exportSVG(VX.S.doc));
  ok('SVG has textPath', svg.includes('<textPath'));
  ok('SVG embeds Arabic font', svg.includes('@font-face') && svg.includes('Cairo'));

  console.log('gradient');
  await p.evaluate(() => { const L = VX.S.doc.layers[0].objs; VX.S.sel = [L[2].id]; VX.app.refresh(); });
  await p.select('#f-type', 'linear'); await sleep(100);
  o = await objs(); ok('linear gradient set', o[2].fill.type === 'linear' && o[2].fill.stops.length === 2);
  const svg2 = await p.evaluate(() => VX.model.exportSVG(VX.S.doc)); ok('SVG has linearGradient', svg2.includes('<linearGradient'));

  console.log('align/distribute');
  await p.evaluate(() => { const L = VX.S.doc.layers[0].objs; VX.S.sel = [L[0].id, L[1].id, L[2].id]; VX.app.refresh(); });
  await p.evaluate(() => document.querySelector('[data-al2=L]').click());
  const lefts = await p.evaluate(() => { const L = VX.S.doc.layers[0].objs.slice(0, 3); return L.map((x) => VX.model.bbox(x).x); });
  ok('align left makes equal x', Math.max.apply(null, lefts) - Math.min.apply(null, lefts) < 0.5);

  console.log('layers');
  await p.evaluate(() => document.querySelector('[data-lact=addLayer]').click());
  ok('layer added', (await doc()).layers.length === 2);

  console.log('gradient handles');
  await p.evaluate(() => { const L = VX.S.doc.layers[0].objs; VX.S.sel = [L[2].id]; VX.app.refresh(); });
  { const hEnd = await p.$('#ov [data-gh=end]'); ok('gradient handles shown', !!hEnd); const bx = await hEnd.boundingBox(); const before = (await objs())[2].fill.angle;
    await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await p.mouse.down(); await p.mouse.move(bx.x + bx.width / 2 - 40, bx.y + bx.height / 2 + 60, { steps: 4 }); await p.mouse.up();
    ok('dragging gradient end handle changes angle', (await objs())[2].fill.angle !== before); }
  console.log('rulers, guides, cmyk, curve-preserving boolean');
  { const a = { x: cvBox.x + 400, y: cvBox.y + 8 }, c = { x: cvBox.x + 400, y: cvBox.y + 300 };
    await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(c.x, c.y, { steps: 4 }); await p.mouse.up();
    const g = (await doc()).guides; ok('dragging from ruler creates a horizontal guide', g && g.length === 1 && g[0].o === 'h'); }
  ok('CMYK conversion', await p.evaluate(() => VX.cmyk.toHex(0, 0, 0, 0) === '#ffffff' && VX.cmyk.fromHex('#ff0000').join() === '0,100,100,0'));
  await p.evaluate(() => { const d = VX.S.doc, M = VX.model; const c1 = M.mkShape(d, 'ellipse', 600, 600, 700, 700), c2 = M.mkShape(d, 'ellipse', 650, 600, 750, 700); d.layers[0].objs.push(c1, c2); VX.S.sel = [c1.id, c2.id]; });
  await act('union'); { const o2 = await objs(); const u = o2[o2.length - 1]; ok('union of 2 circles is a smooth path with <16 nodes', u.subs.length === 1 && u.subs[0].pts.length < 16 && u.subs[0].pts.some((q) => q.ox !== null)); }

  console.log('print + print-shop PDF');
  { const info = await p.evaluate(() => VX.printPrepare({ paper: 'A4', orient: 'auto', scale: 'fit', bleed: 3, marks: true }));
    ok('print sheet is A4 portrait', Math.abs(info.sheetMM[0] - 210) < 0.1 && Math.abs(info.sheetMM[1] - 297) < 0.1);
    const pdfPrint = await p.pdf({ preferCSSPageSize: true, printBackground: true }); const pbuf = Buffer.from(pdfPrint); require('fs').writeFileSync('/tmp/vectra-print.pdf', pbuf);
    ok('browser print output is a PDF', pbuf.slice(0, 5).toString() === '%PDF-');
    await p.evaluate(() => { document.getElementById('printroot').innerHTML = ''; }); }
  { const b64 = await p.evaluate(() => new Promise((res) => VX.buildVectorPDF((u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); res(btoa(s)); }, { bleed: 3 * 96 / 25.4, marks: true })));
    const buf = Buffer.from(b64, 'base64'); require('fs').writeFileSync('/tmp/vectra-marks.pdf', buf);
    ok('PDF with bleed has TrimBox and BleedBox', buf.includes('/TrimBox') && buf.includes('/BleedBox')); }
  console.log('export + import');
  await p.evaluate(() => VX.app.zoomFit()); await sleep(100);
  const exported = await p.evaluate(() => VX.model.exportSVG(VX.S.doc));
  const imp = await p.evaluate((s) => { const d = VX.model.newDoc(); const r = VX.io.importSVG(d, s); return { n: r.objs.length, w: r.page.w, kinds: r.objs.map((x) => x.type) }; }, exported);
  ok('exported SVG re-imports', imp.n >= 1 && imp.w === 794);
  const png = await p.evaluate(() => new Promise((res) => VX.rasterize(1, false, (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let nonWhite = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 250 || d[i + 1] < 250) nonWhite++; res({ w: c.width, h: c.height, nonWhite }); })));
  ok('PNG raster has content', png.w === 794 && png.nonWhite > 5000);
  const pdfB64 = await p.evaluate(() => new Promise((res) => VX.buildVectorPDF((u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); res(btoa(s)); })));
  const pdfBuf = Buffer.from(pdfB64, 'base64'); require('fs').writeFileSync(process.env.PDF_OUT || '/tmp/vectra-test.pdf', pdfBuf);
  ok('vector PDF header/trailer valid', pdfBuf.slice(0, 5).toString() === '%PDF-' && pdfBuf.slice(-5).toString() === '%%EOF');
  ok('PDF has shading (vector gradients)', pdfBuf.includes('/ShadingType'));

  console.log('text to curves / offset / stroke / tiling');
  { const r = await p.evaluate(async () => {
      const S = VX.S, M = VX.model, l = S.doc.layers[0];
      const t = M.newObj(S.doc, 'text', { x: 300, y: 900, text: 'مرحباً بالعالم 2026 Vectra', font: 'Amiri', size: 48, align: null, bold: false, italic: false, fill: M.solid('#000000') });
      l.objs.push(t); S.sel = [t.id]; VX.ACT.toCurves(); await new Promise((r) => setTimeout(r, 2500));
      const o = M.findObj(S.doc, S.sel[0]); return { type: o && o.type, subs: o && o.subs ? o.subs.length : 0 }; });
    ok('Arabic+Latin text converts to curves (HarfBuzz outlines)', r.type === 'path' && r.subs > 15); }
  { const r = await p.evaluate(async () => {
      const t = M0 = VX.model.newObj(VX.S.doc, 'text', { x: 50, y: 1000, text: 'نص PDF', font: 'Cairo', size: 40, align: null, bold: true, italic: false, fill: VX.model.solid('#000000') });
      VX.S.doc.layers[0].objs.push(t);
      return await new Promise((res) => VX.buildVectorPDF((u8) => { res(u8.length); })); });
    ok('PDF with text builds (text outlined as vectors)', r > 1000); }
  { const r = await p.evaluate(() => { const S = VX.S, M = VX.model, l = S.doc.layers[0];
      const a = M.mkShape(S.doc, 'rect', 100, 1100, 200, 1200, {}); a.stroke = null; l.objs.push(a); S.sel = [a.id];
      const area0 = VX.bool.area(VX.geom.flatten(M.worldSubs(a), 0.1)[0].pts);
      VX.ACT.offset(); document.getElementById('of-d').value = '10'; document.getElementById('of-keep').checked = false; document.getElementById('of-ok').click();
      const o = M.findObj(S.doc, S.sel[0]); const ar = VX.geom.flatten(M.worldSubs(o), 0.1).reduce((s2, q) => s2 + Math.abs(VX.bool.area(q.pts)), 0);
      return { a0: Math.abs(area0), a1: ar }; });
    const dd = 10 * 96 / 25.4; ok('offset path grows a 100x100 square by 10 mm (rounded corners)', Math.abs(r.a1 - (10000 + 400 * dd + Math.PI * dd * dd)) < 200); }
  { const r = await p.evaluate(() => { const S = VX.S, M = VX.model, l = S.doc.layers[0];
      const a = M.mkShape(S.doc, 'rect', 400, 1100, 500, 1200, {}); a.fill = null; a.stroke = { color: '#ff0000', opacity: 1, width: 10, dash: '', cap: 'butt', join: 'miter' }; l.objs.push(a); S.sel = [a.id];
      VX.ACT.strokeToPath(); const o = M.findObj(S.doc, S.sel[0]);
      const ar = VX.geom.flatten(M.worldSubs(o), 0.1).reduce((s2, q) => s2 + Math.abs(VX.bool.area(q.pts)), 0);
      return { t: o.type, hasStroke: !!o.stroke, ar }; });
    ok('stroke outlined to a filled path (outer 110^2 + inner 90^2 loops)', r.t === 'path' && !r.hasStroke && Math.abs(r.ar - 20200) < 200); }
  { const r = await p.evaluate(() => VX.printPrepare({ paper: 'A4', orient: 'portrait', scale: 'pct', pct: 200, bleed: 0, marks: false, tile: true, overlap: 10 }));
    ok('poster tiling splits a 200% print into several A4 pages', r.tiles >= 4 && r.cols >= 2);
    const pb = Buffer.from(await p.pdf({ preferCSSPageSize: true, printBackground: true })); const pages = (pb.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    ok('tiled print PDF has one page per tile', pages === r.tiles);
    await p.evaluate(() => { document.getElementById('printroot').innerHTML = ''; }); }

  console.log('trace / powerclip / effects');
  { const r = await p.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 200; c.height = 120; const x = c.getContext('2d');
      x.fillStyle = '#2255cc'; x.fillRect(0, 0, 200, 120); x.fillStyle = '#ffcc00'; x.beginPath(); x.arc(70, 60, 40, 0, 7); x.fill(); x.fillStyle = '#ffffff'; x.fillRect(130, 30, 50, 60);
      const S = VX.S, M = VX.model, im = M.newObj(S.doc, 'image', { x: 20, y: 1300, w: 200, h: 120, href: c.toDataURL('image/png') });
      S.doc.layers[0].objs.push(im); S.sel = [im.id]; VX.ACT.trace(); document.getElementById('tr-k').value = '3'; document.getElementById('tr-keep').checked = false; document.getElementById('tr-ok').click();
      await new Promise((r) => setTimeout(r, 1500));
      const g = M.findObj(S.doc, S.sel[0]); return { type: g && g.type, kids: g && g.children ? g.children.length : 0, cols: g && g.children ? g.children.map((k) => k.fill.color) : [] }; });
    console.log(r); ok('bitmap trace produces a group of 3 colour paths', r.type === 'group' && r.kids === 3); }
  { const r = await p.evaluate(() => { const S = VX.S, M = VX.model, l = S.doc.layers[0];
      const a = M.mkShape(S.doc, 'rect', 600, 1300, 800, 1400, {}); const c = M.mkShape(S.doc, 'ellipse', 650, 1300, 750, 1400, {}); l.objs.push(a, c); S.sel = [a.id, c.id]; VX.ACT.powerClip();
      const g = M.findObj(S.doc, S.sel[0]); const svg = M.exportSVG(S.doc); const bb = VX.model.bbox(g); return { clip: !!g.clip, hasClipPath: svg.includes('<clipPath id="cl' + g.id + '"'), w: Math.round(bb.w) }; });
    ok('PowerClip groups content under an exported SVG clipPath, bbox = container', r.clip && r.hasClipPath && r.w === 100); }
  { const r = await p.evaluate(async () => { const S = VX.S, M = VX.model, l = S.doc.layers[0];
      const a = M.mkShape(S.doc, 'ellipse', 600, 1450, 700, 1550, {}); a.fx = { blur: 2, shadow: { dx: 4, dy: 4, blur: 3, color: '#000000', opacity: .5 } }; a.blend = 'multiply'; l.objs.push(a);
      const svg = M.exportSVG(S.doc); const pdfLen = await new Promise((res) => VX.buildVectorPDF((u8) => res(u8.length))); return { f: svg.includes('<feGaussianBlur') && svg.includes('mix-blend-mode:multiply'), pdfLen }; });
    ok('blur/shadow/blend export to SVG and rasterise into the PDF', r.f && r.pdfLen > 1000); }

  { const r = await p.evaluate(() => { const S = VX.S, M = VX.model, l = S.doc.layers[0], n0 = M.allObjs(S.doc).length;
      const a = M.mkShape(S.doc, 'rect', 50, 1600, 90, 1640, {}); l.objs.push(a); S.sel = [a.id]; VX.ACT.stepRepeat();
      document.getElementById('sr-n').value = '4'; document.getElementById('sr-dx').value = '20'; document.getElementById('sr-dy').value = '0'; document.getElementById('sr-ok').click();
      return { added: M.allObjs(S.doc).length - n0 }; });
    ok('step & repeat creates the requested copies', r.added === 4); }

  { const r = await p.evaluate(() => { const S = VX.S, M = VX.model, l = S.doc.layers[0];
      const a = M.mkShape(S.doc, 'ellipse', 300, 700, 400, 800, {}); a.fill = M.solid('#aa2288'); a.stroke = null; l.objs.push(a); S.sel = [a.id]; VX.app.refresh(); return { id: a.id, n0: M.allObjs(S.doc).length }; });
    await p.evaluate(() => { VX.app.zoomFit(); }); await sleep(100);
    await tool('k'); await drag(350, 680, 350, 820); await tool('v');
    const r2 = await p.evaluate((id) => ({ gone: !VX.model.findObj(VX.S.doc, id), sel: VX.S.sel.length }), r.id);
    ok('knife tool cuts an ellipse into two paths', r2.gone && r2.sel === 2); }

  { const r = await p.evaluate(() => { const S = VX.S, M = VX.model, l = S.doc.layers[0];
      const a = M.mkShape(S.doc, 'rect', 100, 900, 160, 960, {}); a.fill = M.solid('#ff0000'); const b = M.mkShape(S.doc, 'ellipse', 400, 900, 480, 980, {}); b.fill = M.solid('#0000ff'); l.objs.push(a, b); S.sel = [a.id, b.id];
      VX.ACT.blend(); document.getElementById('bl-n').value = '5'; document.getElementById('bl-ok').click();
      const g = M.allObjs(S.doc).filter((o) => o.type === 'group' && /تمازج/.test(o.name))[0]; return { n: g ? g.children.length : 0, mid: g ? g.children[2].fill.color : '' }; });
    console.log(r); ok('blend creates 5 interpolated steps with intermediate colours', r.n === 5 && r.mid === '#800080'); }
  // smart guides: dragging near another object's edge snaps to it
  const sgv = await p.evaluate(() => {
    const S = VX.S, M = VX.model; S.doc = M.newDoc(); S.sel = []; S.snap = false; S.smart = true;
    const l = S.doc.layers[0];
    const a = M.mkShape(S.doc, 'rect', 200, 100, 300, 160, {}); const b = M.mkShape(S.doc, 'rect', 500, 300, 600, 360, {});
    l.objs.push(a, b); S.sel = []; S.zoom = 1; S.px = 0; S.py = 0; VX.app.refresh();
    const r = document.getElementById('cv').getBoundingClientRect();
    return { a: a.id, b: b.id, rx: r.left, ry: r.top };
  });
  await p.keyboard.press('v');
  await p.mouse.move(sgv.rx + 550, sgv.ry + 330); await p.mouse.down(); await p.mouse.move(sgv.rx + 250 + 3, sgv.ry + 400, { steps: 8 });
  const guideShown = await p.$$eval('.smartg', (e) => e.length);
  await p.mouse.up(); await sleep(100);
  const bx = await p.evaluate((id) => { const o = VX.model.locate(VX.S.doc, id).obj || VX.model.allObjs(VX.S.doc).find((q) => q.id === id); const e = document.getElementById('o' + id); return e.getBBox().x + o.m[4]; }, sgv.b);
  ok('smart guide shows while dragging', guideShown >= 1);
  ok('dragged object snapped to the other object edge', Math.abs(bx - 200) < 0.6 || Math.abs(bx - 250) < 0.6 || Math.abs(bx - 300) < 0.6);
  await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await sleep(100);
  ok('command palette opens with Ctrl+K', !!(await p.$('#cmdk')));
  await p.keyboard.type('undo'); await sleep(100);
  ok('palette filters commands', (await p.$$eval('.cmdi', (e) => e.length)) >= 1);
  await p.keyboard.press('Escape'); await sleep(50);
  ok('palette closes with Esc', !(await p.$('#cmdk')));
  ok('no page errors', errs.length === 0 || (console.log(errs), false));
  console.log(`\n${passed} checks passed`);
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
