/* Builds a demo scene through the app API and takes screenshots (docs/shots). */
const puppeteer = require('puppeteer-core'); const path = require('path');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome', OUT = path.join(__dirname, '..', 'docs', 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1360, height: 820 });
  await p.goto('file://' + path.join(__dirname, '..', 'dist', 'vectra.html')); await sleep(400);
  await p.evaluate(() => {
    const M = VX.model, G = VX.geom, S = VX.S, d = S.doc; localStorage.clear();
    d.page.w = 1123; d.page.h = 794; const L = d.layers[0];
    const add = (o) => { L.objs.push(o); return o; };
    const bg = add(M.mkShape(d, 'rect', 0, 0, 1123, 794, { r: 0 })); bg.fill = { type: 'linear', angle: 90, stops: [{ o: 0, color: '#0f2027', a: 1 }, { o: 1, color: '#2c5364', a: 1 }] };
    const c1 = add(M.mkShape(d, 'ellipse', 80, 120, 380, 420)), c2 = add(M.mkShape(d, 'ellipse', 230, 120, 530, 420));
    c1.fill = M.solid('#2fb8a6'); c2.fill = M.solid('#4f8cff'); S.sel = [c1.id, c2.id]; VX.ACT.union();
    const u = L.objs[L.objs.length - 1]; u.fill = { type: 'radial', stops: [{ o: 0, color: '#9ff3e6', a: 1 }, { o: 1, color: '#2563eb', a: 1 }] }; u.stroke = { color: '#ffffff', opacity: 1, width: 3, dash: '', cap: 'round', join: 'round' };
    const st = add(M.mkShape(d, 'star', 640, 110, 900, 370, { n: 7, ratio: 0.5 })); st.fill = { type: 'linear', angle: 45, stops: [{ o: 0, color: '#ffd200', a: 1 }, { o: 1, color: '#f7971e', a: 1 }] };
    st.fx = { shadow: { dx: 8, dy: 10, blur: 7, color: '#000000', opacity: 0.55 } };
    const hole = add(M.mkShape(d, 'ellipse', 720, 190, 820, 290)); hole.fill = M.solid('#000'); S.sel = [st.id, hole.id]; VX.ACT.subtract(); st.fx = L.objs[L.objs.length - 1].fx = { shadow: { dx: 8, dy: 10, blur: 7, color: '#000000', opacity: 0.55 } };
    const arc = add(M.newObj(d, 'path', { subs: G.parsePath('M80 640 C300 470 700 470 1040 640'), fill: null })); arc.stroke = { color: '#ffffff55', opacity: 1, width: 1, dash: '6 4', cap: 'butt', join: 'miter' };
    const tp = add(M.newObj(d, 'text', { x: 0, y: 0, text: 'فيكترا · رسم متجهي حر بالعربية', font: 'Amiri', size: 46 })); tp.fill = M.solid('#ffffff'); tp.pathRef = arc.id; tp.align = 'left'; tp.offset = 3;
    const t1 = add(M.newObj(d, 'text', { x: 1060, y: 520, text: 'فيكترا\nVectra', font: 'Cairo', size: 64, bold: true, align: 'right' })); t1.fill = { type: 'linear', angle: 0, stops: [{ o: 0, color: '#2fb8a6', a: 1 }, { o: 1, color: '#9ff3e6', a: 1 }] };
    d.guides = [{ o: 'h', pos: 560 }, { o: 'v', pos: 560 }]; S.sel = [u.id]; VX.app.commit(); VX.app.zoomFit();
  });
  await sleep(500); await p.screenshot({ path: path.join(OUT, '01-editor.png') });
  await p.evaluate(() => { VX.ACT.print(); });
  await sleep(300); await p.screenshot({ path: path.join(OUT, '03-print-dialog.png') });
  await p.evaluate(() => { document.getElementById('modal').style.display = 'none'; });
  await p.evaluate(() => { const S = VX.S; const o = S.doc.layers[0].objs.filter((x) => x.type === 'path' && x.subs.length > 1 && x.fillRule === 'evenodd')[0]; S.sel = [o.id]; VX.app.setTool('node'); });
  await sleep(300); await p.screenshot({ path: path.join(OUT, '02-node-edit.png') });
  await p.evaluate(() => { VX.app.setTool('select'); });
  await p.evaluate(async () => { const S = VX.S, t = S.doc.layers[0].objs.filter((x) => x.type === 'text' && !x.pathRef)[0]; S.sel = [t.id]; VX.ACT.toCurves(); await new Promise((r) => setTimeout(r, 2500)); VX.app.setTool('select'); });
  await sleep(300); await p.screenshot({ path: path.join(OUT, '04-text-to-curves.png') });
  const b64 = await p.evaluate(() => new Promise((res) => VX.buildVectorPDF((u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); res(btoa(s)); })));
  require('fs').writeFileSync(path.join(OUT, 'demo.pdf'), Buffer.from(b64, 'base64'));
  await b.close();
})();
