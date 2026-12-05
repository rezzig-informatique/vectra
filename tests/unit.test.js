const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/core/geom.js');
const B = require('../src/core/boolean.js');
const M = require('../src/core/model.js');
const IO = require('../src/core/svgio.js');
const CUT = require('../src/core/cutexport.js');
global.VX = global.VX || {}; global.VX.bool = B;
const O = require('../src/core/offset.js');

const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const area = (loops) => Math.abs(loops.reduce((a, l) => a + B.area(l) * (loops.length ? 1 : 0), 0));

test('matrix mul/inv/apply', () => {
  const m = G.mul(G.translate(10, 5), G.scale(2, 3));
  const p = G.apply(m, 1, 1); assert.deepStrictEqual([p.x, p.y], [12, 8]);
  const q = G.apply(G.inv(m), 12, 8); assert.ok(Math.abs(q.x - 1) < 1e-9 && Math.abs(q.y - 1) < 1e-9);
});
test('parseTransform', () => {
  const m = G.parseTransform('translate(10 20) scale(2)'); assert.deepStrictEqual(m, [2, 0, 0, 2, 10, 20]);
  const r = G.parseTransform('rotate(90)'); assert.ok(Math.abs(r[0]) < 1e-9 && Math.abs(r[1] - 1) < 1e-9);
});
test('path parse/serialize roundtrip incl. relative, H/V, arcs', () => {
  const s = G.parsePath('M10 10 h10 v10 l-10 0 z m20 0 a5 5 0 0 1 10 0');
  assert.strictEqual(s.length, 2); assert.strictEqual(s[0].closed, true); assert.strictEqual(s[0].pts.length, 4);
  const d = G.pathToD(s); const s2 = G.parsePath(d); assert.strictEqual(s2.length, 2);
  const bb = G.subsBBox(s2); assert.ok(bb.w >= 29.9);
});
test('arc becomes cubic curves ending at target', () => {
  const s = G.parsePath('M0 0 A10 10 0 0 1 20 0'); const last = s[0].pts[s[0].pts.length - 1];
  assert.ok(Math.abs(last.x - 20) < 1e-6 && Math.abs(last.y) < 1e-6);
});
test('shapes: rounded rect, ellipse, star bbox', () => {
  const r = G.subsBBox(G.rectSubs(0, 0, 100, 50, 10)); assert.ok(Math.abs(r.w - 100) < 0.5 && Math.abs(r.h - 50) < 0.5);
  const e = G.subsBBox(G.ellipseSubs(50, 50, 40, 20)); assert.ok(Math.abs(e.w - 80) < 0.5 && Math.abs(e.h - 40) < 0.5);
  assert.strictEqual(G.starSubs(0, 0, 10, 10, 5, 0.5)[0].pts.length, 10);
});
test('splitSegment keeps curve shape', () => {
  const sub = G.parsePath('M0 0 C0 10 10 10 10 0')[0]; const before = G.cubicPoint(sub.pts[0], { x: 0, y: 10 }, { x: 10, y: 10 }, sub.pts[1], 0.5);
  G.splitSegment(sub, 0, 0.5); const mid = sub.pts[1]; assert.ok(Math.abs(mid.x - before.x) < 1e-9 && Math.abs(mid.y - before.y) < 1e-9);
});
test('smoothing freehand points gives bezier handles', () => {
  const sp = G.smoothSubpath([[0, 0], [10, 5], [20, 0], [30, 5]], false); assert.ok(sp.pts[1].ox !== null && sp.pts[0].ix === null);
});

test('boolean: union of overlapping squares', () => {
  const r = B.boolOp([sq(0, 0, 10)], [sq(5, 5, 10)], 'union'); assert.strictEqual(r.length, 1);
  assert.ok(Math.abs(area(r) - (100 + 100 - 25)) < 1e-6);
});
test('boolean: intersection', () => {
  const r = B.boolOp([sq(0, 0, 10)], [sq(5, 5, 10)], 'intersect'); assert.strictEqual(r.length, 1); assert.ok(Math.abs(area(r) - 25) < 1e-6);
});
test('boolean: subtract', () => {
  const r = B.boolOp([sq(0, 0, 10)], [sq(5, 5, 10)], 'subtract'); assert.ok(Math.abs(area(r) - 75) < 1e-6);
});
test('boolean: subtract makes a hole (even-odd area check)', () => {
  const r = B.boolOp([sq(0, 0, 10)], [sq(3, 3, 4)], 'subtract'); assert.strictEqual(r.length, 2);
  const a = r.map((l) => Math.abs(B.area(l))).sort((x, y) => y - x); assert.ok(Math.abs(a[0] - a[1] - 84) < 1e-6);
});
test('boolean: disjoint intersect is empty, disjoint union keeps both', () => {
  assert.strictEqual(B.boolOp([sq(0, 0, 5)], [sq(20, 20, 5)], 'intersect').length, 0);
  assert.strictEqual(B.boolOp([sq(0, 0, 5)], [sq(20, 20, 5)], 'union').length, 2);
});
test('boolean: shared edge union merges into one loop', () => {
  const r = B.boolOp([sq(0, 0, 10)], [sq(10, 0, 10)], 'union'); assert.strictEqual(r.length, 1); assert.ok(Math.abs(area(r) - 200) < 1e-6);
});
test('boolean: circle minus circle', () => {
  const c = (cx) => G.flatten(G.ellipseSubs(cx, 0, 10, 10), 0.1)[0].pts;
  const r = B.boolOp([c(0)], [c(8)], 'subtract'); assert.strictEqual(r.length, 1);
  assert.ok(area(r) > 0 && area(r) < Math.PI * 100);
});

test('model: exportSVG has gradient, textPath-free plain path, escapes text', () => {
  const d = M.newDoc(200, 100); const o = M.mkShape(d, 'rect', 0, 0, 50, 50);
  o.fill = { type: 'linear', angle: 45, stops: [{ o: 0, color: '#000000', a: 1 }, { o: 1, color: '#ffffff', a: 1 }] }; d.layers[0].objs.push(o);
  const t = M.newObj(d, 'text', { x: 5, y: 80, text: 'a<b & مرحبا', font: 'Cairo', size: 12 }); d.layers[0].objs.push(t);
  const s = M.exportSVG(d, { embedFonts: false });
  assert.ok(s.includes('<linearGradient') && s.includes('a&lt;b &amp;') && s.includes('direction="rtl"'));
});
test('model: Arabic text is rtl automatically', () => { assert.strictEqual(M.textDir({ text: 'مرحبا' }), 'rtl'); assert.strictEqual(M.textDir({ text: 'hello' }), 'ltr'); });
test('model: locate nested and bbox with matrix', () => {
  const d = M.newDoc(); const a = M.mkShape(d, 'rect', 0, 0, 10, 10); const g = M.newObj(d, 'group', { children: [a], fill: null });
  g.m = G.translate(100, 0); d.layers[0].objs.push(g);
  assert.strictEqual(M.locate(d, a.id).list, g.children); const b = M.bbox(g); assert.ok(Math.abs(b.x - 100) < 1e-6);
});
test('color parsing', () => {
  assert.deepStrictEqual(M.parseColor('#f00'), { color: '#ff0000', opacity: 1 });
  assert.strictEqual(M.parseColor('rgb(0,128,255)').color, '#0080ff'); assert.strictEqual(M.parseColor('none'), null);
});
test('pdf writer produces valid structure', () => {
  const out = IO.pdfFromJPEG(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 10, 10, 100, 100); const txt = Buffer.from(out).toString('latin1');
  assert.ok(txt.startsWith('%PDF-1.4') && txt.includes('/DCTDecode') && txt.trimEnd().endsWith('%%EOF'));
  const xref = +/startxref\n(\d+)/.exec(txt)[1]; assert.ok(txt.slice(xref).startsWith('xref'));
});

test('curve refit: circle polyline becomes few beziers within tolerance', () => {
  const loop = G.flatten(G.ellipseSubs(0, 0, 50, 50), 0.05)[0].pts;
  const sub = G.refitLoop(loop, 0.3); assert.ok(sub.pts.length >= 2 && sub.pts.length <= 12, 'nodes=' + sub.pts.length);
  const fl = G.flatten([sub], 0.05)[0].pts; let worst = 0;
  fl.forEach((p) => { worst = Math.max(worst, Math.abs(Math.hypot(p[0], p[1]) - 50)); }); assert.ok(worst < 0.6, 'worst=' + worst);
});
test('curve refit: square keeps 4 sharp corners and straight edges', () => {
  const sub = G.refitLoop([[0,0],[2,0],[4,0],[6,0],[8,0],[10,0],[10,2],[10,4],[10,6],[10,8],[10,10],[8,10],[6,10],[4,10],[2,10],[0,10],[0,8],[0,6],[0,4],[0,2]], 0.3);
  assert.strictEqual(sub.pts.length, 4); assert.ok(sub.pts.every((p) => p.ox === null && p.ix === null));
});
test('boolean + refit: union of two circles has few nodes', () => {
  const c = (cx) => G.flatten(G.ellipseSubs(cx, 0, 10, 10), 0.15)[0].pts;
  const r = B.boolOp([c(0)], [c(8)], 'union'); const sub = G.refitLoop(r[0], 0.3);
  assert.ok(sub.pts.length < 16, 'nodes=' + sub.pts.length);
});

function demoDoc() {
  const d = M.newDoc(210 / 25.4 * 96, 297 / 25.4 * 96); const r = M.mkShape(d, 'rect', 0, 0, 96, 96); d.layers[0].objs.push(r);
  const e = M.mkShape(d, 'ellipse', 200, 200, 300, 300); e.m = G.translate(10, 0); d.layers[0].objs.push(e);
  d.layers[0].objs.push(M.newObj(d, 'text', { x: 0, y: 0, text: 'x', font: 'Cairo', size: 10 })); return d;
}
test('DXF export: polylines, mm units, y flipped, text skipped', () => {
  const r = CUT.dxf(demoDoc()); assert.strictEqual(r.count, 2); assert.strictEqual(r.skipped.text, 1);
  assert.ok(r.text.includes('POLYLINE') && r.text.includes('SEQEND') && r.text.trimEnd().endsWith('EOF'));
  assert.ok(r.text.includes('\r\n 4\r\n') || r.text.includes('$INSUNITS'));
  const vals = r.text.split('\r\n'); const i = vals.indexOf('VERTEX'); const x = parseFloat(vals[i + 4]), y = parseFloat(vals[i + 6]);
  assert.ok(Math.abs(x - 0) < 1e-3 && Math.abs(y - 297) < 1e-2, 'first vertex x=' + x + ' y=' + y);
});
test('HPGL export: 40 units/mm, PU/PD sequence, closed shapes return to start', () => {
  const r = CUT.hpgl(demoDoc()); assert.ok(r.text.startsWith('IN;')); assert.strictEqual((r.text.match(/PD/g) || []).length, 2);
  assert.ok(r.text.includes('PU0,11880;')); // top-left of A4 = (0, 297mm*40)
  const pd = /PD([^;]+);/.exec(r.text)[1].split(',').map(Number); assert.strictEqual(pd.slice(-2).join(), '0,11880');
});
test('cut SVG: mm size, stroke only', () => {
  const r = CUT.cutSVG(demoDoc()); assert.ok(r.text.includes('width="210.000mm"') && r.text.includes('fill="none"') && r.text.includes('stroke="#ff0000"'));
});

test('offset: grow/shrink a square, miter and round joins', () => {
  const s = sq(0, 0, 100), A = (l) => l.reduce((a, p) => a + Math.abs(B.area(p)), 0);
  assert.ok(Math.abs(A(O.offset([s], 10, { join: 'miter' })) - 14400) < 1);
  assert.ok(Math.abs(A(O.offset([s], 10)) - (14000 + Math.PI * 100)) < 10);
  assert.ok(Math.abs(A(O.offset([s], -10)) - 6400) < 1);
});
test('strokeOutline: L-shaped polyline with miter join; dashes', () => {
  const st = O.strokeOutline([{ pts: [[0, 0], [100, 0], [100, 100]], closed: false }], 10, { join: 'miter', cap: 'butt' });
  assert.ok(Math.abs(st.reduce((a, p) => a + Math.abs(B.area(p)), 0) - 2000) < 1);
  assert.strictEqual(O.dashPolyline([[0, 0], [100, 0]], false, [10, 10]).length, 5);
});

test('refitLoop keeps sparse polygons exact (star with a hole)', () => {
  const star = G.flatten(G.starSubs(0, 0, 100, 100, 7, 0.5), 0.1)[0].pts;
  const hole = []; for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; hole.push([40 * Math.cos(a) + 10, 40 * Math.sin(a)]); }
  const res = B.boolOp([star], [hole], 'subtract');
  for (const l of res) {
    const fl = G.flatten([G.refitLoop(l, 0.3)], 0.1)[0].pts;
    assert.ok(Math.abs(Math.abs(B.area(fl)) - Math.abs(B.area(l))) / Math.abs(B.area(l)) < 0.02);
  }
});
