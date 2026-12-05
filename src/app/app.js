/* Vectra - editor application. Original code, MIT licence. Targets Chromium 108+. */
(function () {
  'use strict';
  var G = VX.geom, M = VX.model, B = VX.bool, IO = VX.io;
  var $ = function (id) { return document.getElementById(id); };
  var NS = 'http://www.w3.org/2000/svg';
  var UF = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
  var cv = $('cv');

  var COARSE = !!(window.matchMedia && matchMedia('(pointer:coarse)').matches), TS = COARSE ? 2 : 1;
  var S = {
    doc: M.newDoc(), sel: [], tool: 'select', zoom: 1, px: 0, py: 0, grid: false, snap: false, gridSize: 10,
    layer: null, unit: 'mm', undo: [], redo: [], clip: null, nodeSel: [], alignTo: 'sel', lockRatio: true,
    style: { fill: M.solid('#4f8cff'), stroke: null }, rectR: 0, polyN: 6, starN: 5, starRatio: 0.45, space: false, drag: null, pen: null, mouse: { x: 0, y: 0 }
  };
  VX.S = S;

  // ---------- helpers ----------
  function toast(msg, ms) {
    var t = $('toast'); t.textContent = msg; t.style.display = 'block';
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.style.display = 'none'; }, ms || 2600);
  }
  VX.toast = toast;
  function activeLayer() {
    var l = S.doc.layers.filter(function (x) { return x.id === S.layer; })[0];
    if (!l) { l = S.doc.layers[S.doc.layers.length - 1]; S.layer = l.id; }
    return l;
  }
  function pt(e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - S.px) / S.zoom, y: (e.clientY - r.top - S.py) / S.zoom }; }
  function snapV(v, ax) {
    var tol = 6 / S.zoom, gs = S.doc.guides || [];
    if (ax) for (var i = 0; i < gs.length; i++) { if (gs[i].o === (ax === 'x' ? 'v' : 'h') && Math.abs(gs[i].pos - v) < tol) return gs[i].pos; }
    return S.snap ? Math.round(v / S.gridSize) * S.gridSize : v;
  }
  function measure(o) {
    var el = $('o' + o.id); if (!el || !el.getBBox) return null;
    try { var b = el.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; } catch (e) { return null; }
  }
  function bboxOf(o) { return M.bbox(o, measure); }
  function selObjs() { return S.sel.map(function (id) { var l = M.locate(S.doc, id); return l ? l.list[l.index] : null; }).filter(Boolean); }
  S.smart = true;
  function smartTargets() {
    var xs = [0, S.doc.page.w / 2, S.doc.page.w], ys = [0, S.doc.page.h / 2, S.doc.page.h];
    M.allObjs(S.doc).forEach(function (o) {
      if (o.hidden || S.sel.indexOf(o.id) >= 0) return;
      var b = bboxOf(o); if (!b) return;
      xs.push(b.x, b.x + b.w / 2, b.x + b.w); ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    });
    return { xs: xs, ys: ys };
  }
  function smartSnap(d, dx, dy) {
    var tol = 6 / S.zoom, best = { x: null, y: null }, res = { dx: dx, dy: dy, gx: null, gy: null };
    var cx = [d.bx + dx, d.bx + dx + d.bw / 2, d.bx + dx + d.bw], cy = [d.by + dy, d.by + dy + d.bh / 2, d.by + dy + d.bh];
    var bdx = tol, bdy = tol;
    cx.forEach(function (c) { d.tg.xs.forEach(function (t) { var e = t - c; if (Math.abs(e) < Math.abs(bdx)) { bdx = e; res.gx = t; } }); });
    cy.forEach(function (c) { d.tg.ys.forEach(function (t) { var e = t - c; if (Math.abs(e) < Math.abs(bdy)) { bdy = e; res.gy = t; } }); });
    if (res.gx !== null) res.dx = dx + bdx; if (res.gy !== null) res.dy = dy + bdy;
    return res;
  }
  function selBBox() {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    selObjs().forEach(function (o) {
      var b = bboxOf(o); if (!b) return;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    });
    return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function eachLeaf(o, fn) { if (o.type === 'group') o.children.forEach(function (c) { eachLeaf(c, fn); }); else fn(o); }
  function typeName(o) {
    if (o.name) return o.name;
    if (o.type === 'text') return 'نص: ' + String(o.text).slice(0, 14);
    if (o.type === 'group') return 'مجموعة (' + o.children.length + ')';
    if (o.type === 'image') return 'صورة';
    var k = o.shape && o.shape.kind;
    return ({ rect: 'مستطيل', ellipse: 'قطع', polygon: 'مضلع', star: 'نجمة' })[k] || 'مسار';
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  // ---------- history ----------
  function snapshot() { return JSON.stringify(S.doc); }
  function commit() {
    S.undo.push(snapshot()); if (S.undo.length > 80) S.undo.shift(); S.redo = [];
    try { localStorage.setItem('vectra.autosave', snapshot()); } catch (e) { /* quota */ }
    refreshAll();
  }
  function restore(js) {
    S.doc = JSON.parse(js);
    S.sel = S.sel.filter(function (id) { return M.locate(S.doc, id); });
    if (!S.doc.layers.some(function (l) { return l.id === S.layer; })) S.layer = null;
    S.nodeSel = []; refreshAll();
  }
  function undo() { if (S.undo.length < 2) return; S.redo.push(S.undo.pop()); restore(S.undo[S.undo.length - 1]); }
  function redo() { if (!S.redo.length) return; var s = S.redo.pop(); S.undo.push(s); restore(s); }

  // ---------- view ----------
  function applyView() {
    $('view').setAttribute('transform', 'translate(' + S.px + ' ' + S.py + ') scale(' + S.zoom + ')');
    var p = S.doc.page;
    ['pagebg', 'pageborder', 'gridrect'].forEach(function (id) { var e = $(id); e.setAttribute('width', p.w); e.setAttribute('height', p.h); });
    var sh = $('pageshadow'); sh.setAttribute('x', 4 / S.zoom); sh.setAttribute('y', 4 / S.zoom); sh.setAttribute('width', p.w); sh.setAttribute('height', p.h);
    $('pagebg').setAttribute('fill', p.bg || '#ffffff');
    var gp = $('gridpat'); gp.setAttribute('width', S.gridSize); gp.setAttribute('height', S.gridSize);
    $('gridpath').setAttribute('d', 'M' + S.gridSize + ' 0H0V' + S.gridSize);
    $('gridrect').style.display = S.grid && S.zoom * S.gridSize > 4 ? '' : 'none';
  }
  function zoomFit() {
    var r = cv.getBoundingClientRect(), p = S.doc.page;
    S.zoom = Math.max(0.05, Math.min((r.width - 80) / p.w, (r.height - 90) / p.h));
    S.px = (r.width - p.w * S.zoom) / 2; S.py = (r.height - p.h * S.zoom) / 2 + 14; render();
  }
  function zoomAt(f, cx, cy) {
    var r = cv.getBoundingClientRect(); if (cx === undefined) { cx = r.width / 2; cy = r.height / 2; }
    var nz = Math.max(0.02, Math.min(64, S.zoom * f)); f = nz / S.zoom;
    S.px = cx - (cx - S.px) * f; S.py = cy - (cy - S.py) * f; S.zoom = nz; render();
  }

  // ---------- render ----------
  function render() {
    var r = M.renderContent(S.doc);
    $('defs').innerHTML = r.defs; $('content').innerHTML = r.body;
    applyView(); drawOverlay(); drawRulers(); updateStatus();
  }
  function refreshAll() { render(); buildProps(); buildAlign(); buildLayers(); buildTbar(); }
  function updateStatus() {
    var b = S.sel.length ? selBBox() : null;
    $('status').textContent = 'التكبير ' + Math.round(S.zoom * 100) + '%  |  ' + Math.round(S.mouse.x) + ' , ' + Math.round(S.mouse.y) + ' px' +
      (S.sel.length ? '  |  المحدد: ' + S.sel.length + (b ? ' (' + Math.round(b.w) + '×' + Math.round(b.h) + ')' : '') : '');
  }

  // ---------- overlay ----------
  var HS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  function hpos(b, h) {
    var x = h.indexOf('w') >= 0 ? b.x : (h.indexOf('e') >= 0 ? b.x + b.w : b.x + b.w / 2);
    var y = h.indexOf('n') >= 0 ? b.y : (h.indexOf('s') >= 0 ? b.y + b.h : b.y + b.h / 2);
    return { x: x, y: y };
  }
  function drawOverlay() {
    var z = S.zoom, k = 1 / z, out = '';
    var sw = 1.2 * k;
    if (S.tool === 'node') out += nodeOverlay(k);
    else if (S.sel.length && (S.tool === 'select' || S.tool !== 'node')) {
      var b = selBBox();
      if (b && S.tool === 'select') {
        out += '<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" fill="none" stroke="#2fb8a6" stroke-width="' + sw + '" stroke-dasharray="' + 4 * k + ' ' + 3 * k + '" pointer-events="none"/>';
        var hs = 8 * k * TS;
        HS.forEach(function (h) {
          var p = hpos(b, h);
          out += '<rect data-h="' + h + '" x="' + (p.x - hs / 2) + '" y="' + (p.y - hs / 2) + '" width="' + hs + '" height="' + hs + '" fill="#fff" stroke="#2fb8a6" stroke-width="' + sw + '" style="cursor:' + cursorFor(h) + '"/>';
        });
        out += '<line x1="' + (b.x + b.w / 2) + '" y1="' + b.y + '" x2="' + (b.x + b.w / 2) + '" y2="' + (b.y - 22 * k) + '" stroke="#2fb8a6" stroke-width="' + sw + '" pointer-events="none"/>';
        out += '<circle data-h="rot" cx="' + (b.x + b.w / 2) + '" cy="' + (b.y - 22 * k) + '" r="' + 5 * k * TS + '" fill="#2fb8a6" stroke="#fff" stroke-width="' + sw + '" style="cursor:crosshair"/>';
      } else if (b) {
        out += '<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" fill="none" stroke="#2fb8a6" stroke-width="' + sw + '" stroke-dasharray="' + 4 * k + ' ' + 3 * k + '" pointer-events="none"/>';
      }
    }
    out += gradOverlay(k);
    (S.doc.guides || []).forEach(function (g, gi) {
      var big = 100000;
      out += g.o === 'v' ? '<line data-g="' + gi + '" x1="' + g.pos + '" y1="-' + big + '" x2="' + g.pos + '" y2="' + big + '" stroke="#00b7ff" stroke-width="' + k + '" stroke-dasharray="' + 6 * k + ' ' + 3 * k + '"/><line data-g="' + gi + '" x1="' + g.pos + '" y1="-' + big + '" x2="' + g.pos + '" y2="' + big + '" stroke="transparent" stroke-width="' + 8 * k + '" style="cursor:ew-resize"/>'
        : '<line data-g="' + gi + '" x1="-' + big + '" y1="' + g.pos + '" x2="' + big + '" y2="' + g.pos + '" stroke="#00b7ff" stroke-width="' + k + '" stroke-dasharray="' + 6 * k + ' ' + 3 * k + '"/><line data-g="' + gi + '" x1="-' + big + '" y1="' + g.pos + '" x2="' + big + '" y2="' + g.pos + '" stroke="transparent" stroke-width="' + 8 * k + '" style="cursor:ns-resize"/>';
    });
    var d = S.drag;
    if (d && d.type === 'marquee') {
      var x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
      out += '<rect x="' + x + '" y="' + y + '" width="' + Math.abs(d.x1 - d.x0) + '" height="' + Math.abs(d.y1 - d.y0) + '" fill="#4f8cff22" stroke="#4f8cff" stroke-width="' + sw + '" stroke-dasharray="' + 4 * k + ' ' + 3 * k + '" pointer-events="none"/>';
    }
    if (S.pen && S.pen.sub.pts.length) {
      var last = S.pen.sub.pts[S.pen.sub.pts.length - 1];
      out += '<line x1="' + (last.ox !== null ? last.ox : last.x) + '" y1="' + (last.oy !== null ? last.oy : last.y) + '" x2="' + S.mouse.x + '" y2="' + S.mouse.y + '" stroke="#4f8cff" stroke-width="' + sw + '" stroke-dasharray="' + 4 * k + ' ' + 3 * k + '" pointer-events="none"/>';
      S.pen.sub.pts.forEach(function (p, i) {
        out += '<rect x="' + (p.x - 3 * k) + '" y="' + (p.y - 3 * k) + '" width="' + 6 * k + '" height="' + 6 * k + '" fill="' + (i === 0 ? '#2fb8a6' : '#fff') + '" stroke="#4f8cff" stroke-width="' + sw + '" pointer-events="none"/>';
      });
    }
    $('ov').innerHTML = out;
  }
  function cursorFor(h) { return ({ n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' })[h]; }

  function nodeTarget() { var o = selObjs()[0]; return o && o.type === 'path' ? o : null; }
  function nodeIsSel(s, i) { return S.nodeSel.some(function (n) { return n.s === s && n.i === i; }); }
  function nodeOverlay(k) {
    var o = nodeTarget(); if (!o) return '';
    var out = '', sw = 1.2 * k, m = o.m;
    out += '<path d="' + G.pathToD(o.subs) + '" transform="matrix(' + m.join(' ') + ')" fill="none" stroke="#4f8cff" stroke-width="' + sw + '" pointer-events="none"/>';
    o.subs.forEach(function (sub, si) {
      sub.pts.forEach(function (p, i) {
        var w = G.apply(m, p.x, p.y), sel = nodeIsSel(si, i);
        if (sel) {
          [['in', p.ix, p.iy], ['out', p.ox, p.oy]].forEach(function (h) {
            if (h[1] === null) return; var hw = G.apply(m, h[1], h[2]);
            out += '<line x1="' + w.x + '" y1="' + w.y + '" x2="' + hw.x + '" y2="' + hw.y + '" stroke="#e5a04b" stroke-width="' + sw + '" pointer-events="none"/>';
            out += '<circle data-hd="' + si + ',' + i + ',' + h[0] + '" cx="' + hw.x + '" cy="' + hw.y + '" r="' + 3.5 * k * TS + '" fill="#e5a04b" stroke="#fff" stroke-width="' + sw + '" style="cursor:pointer"/>';
          });
        }
        var sz = 7 * k * TS;
        out += '<rect data-n="' + si + ',' + i + '" x="' + (w.x - sz / 2) + '" y="' + (w.y - sz / 2) + '" width="' + sz + '" height="' + sz + '" fill="' + (sel ? '#2fb8a6' : '#fff') + '" stroke="#16323a" stroke-width="' + sw + '" style="cursor:pointer"/>';
      });
    });
    return out;
  }

  // ---------- hit testing ----------
  function topIdOf(el) {
    while (el && el !== cv) {
      var p = el.parentNode;
      if (p && p.getAttribute && p.hasAttribute('data-layer') && el.getAttribute && el.hasAttribute('data-id')) {
        var layer = S.doc.layers.filter(function (l) { return String(l.id) === p.getAttribute('data-layer'); })[0];
        if (layer && layer.locked) return null;
        return parseInt(el.getAttribute('data-id'), 10);
      }
      el = p;
    }
    return null;
  }
  function addToLayer(o) { activeLayer().objs.push(o); }
  function applyStyleDefaults(o, isLine) {
    o.fill = isLine ? null : clone(S.style.fill); o.stroke = S.style.stroke ? clone(S.style.stroke) : (isLine ? { color: '#000000', opacity: 1, width: 2, dash: '', cap: 'butt', join: 'miter' } : null);
  }
  function translateObj(o, dx, dy) { o.m = G.mul(G.translate(dx, dy), o.m); }



  // ---------- on-canvas gradient handles ----------
  function gradTarget() {
    var o = selObjs(); if (o.length !== 1 || o[0].type !== 'path' || !o[0].fill || !o[0].fill.stops || S.tool !== 'select') return null;
    var bb = G.subsBBox(o[0].subs); return bb && bb.w > 0 && bb.h > 0 ? { o: o[0], bb: bb } : null;
  }
  function gradPt(t, u, v) { return G.apply(t.o.m, t.bb.x + t.bb.w * u, t.bb.y + t.bb.h * v); }
  function gradOverlay(k) {
    var t = gradTarget(); if (!t) return '';
    var f = t.o.fill, out = '', sw = 1.4 * k, r = 5 * k;
    if (f.type === 'linear') {
      var a = (f.angle || 0) * Math.PI / 180, dx = Math.cos(a) / 2, dy = Math.sin(a) / 2, s = gradPt(t, 0.5 - dx, 0.5 - dy), e = gradPt(t, 0.5 + dx, 0.5 + dy);
      out += '<line x1="' + s.x + '" y1="' + s.y + '" x2="' + e.x + '" y2="' + e.y + '" stroke="#fff" stroke-width="' + sw * 2.4 + '" pointer-events="none"/><line x1="' + s.x + '" y1="' + s.y + '" x2="' + e.x + '" y2="' + e.y + '" stroke="#111" stroke-width="' + sw + '" pointer-events="none"/>';
      f.stops.forEach(function (st, i) {
        var p = { x: s.x + (e.x - s.x) * st.o, y: s.y + (e.y - s.y) * st.o };
        out += '<rect data-gh="stop:' + i + '" x="' + (p.x - r * 0.8) + '" y="' + (p.y - r * 0.8) + '" width="' + r * 1.6 + '" height="' + r * 1.6 + '" fill="' + st.color + '" stroke="#fff" stroke-width="' + sw + '" style="cursor:ew-resize"/>';
      });
      out += '<circle data-gh="start" cx="' + s.x + '" cy="' + s.y + '" r="' + r + '" fill="#fff" stroke="#111" stroke-width="' + sw + '" style="cursor:move"/><circle data-gh="end" cx="' + e.x + '" cy="' + e.y + '" r="' + r + '" fill="#111" stroke="#fff" stroke-width="' + sw + '" style="cursor:move"/>';
    } else {
      var cx = f.cx === undefined ? 0.5 : f.cx, cy = f.cy === undefined ? 0.5 : f.cy, rr = f.r === undefined ? 0.5 : f.r, c = gradPt(t, cx, cy), re = gradPt(t, cx + rr, cy);
      out += '<line x1="' + c.x + '" y1="' + c.y + '" x2="' + re.x + '" y2="' + re.y + '" stroke="#fff" stroke-width="' + sw * 2.4 + '" pointer-events="none"/><line x1="' + c.x + '" y1="' + c.y + '" x2="' + re.x + '" y2="' + re.y + '" stroke="#111" stroke-width="' + sw + '" pointer-events="none"/>';
      out += '<circle data-gh="center" cx="' + c.x + '" cy="' + c.y + '" r="' + r + '" fill="#fff" stroke="#111" stroke-width="' + sw + '" style="cursor:move"/><circle data-gh="radius" cx="' + re.x + '" cy="' + re.y + '" r="' + r + '" fill="#111" stroke="#fff" stroke-width="' + sw + '" style="cursor:move"/>';
    }
    return out;
  }
  function gradDrag(d, p) {
    var t = gradTarget(); if (!t) return;
    var l = G.apply(G.inv(t.o.m), p.x, p.y), u = (l.x - t.bb.x) / t.bb.w, v = (l.y - t.bb.y) / t.bb.h, f = t.o.fill, h = d.h;
    if (h === 'end') f.angle = Math.atan2(v - 0.5, u - 0.5) * 180 / Math.PI;
    else if (h === 'start') f.angle = Math.atan2(0.5 - v, 0.5 - u) * 180 / Math.PI;
    else if (h.indexOf('stop:') === 0) {
      var a = f.angle * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), s = { u: 0.5 - dx / 2, v: 0.5 - dy / 2 };
      var o = ((u - s.u) * dx + (v - s.v) * dy) / (dx * dx + dy * dy); f.stops[+h.slice(5)].o = Math.max(0, Math.min(1, o));
    } else if (h === 'center') { f.cx = u; f.cy = v; }
    else if (h === 'radius') f.r = Math.max(0.01, Math.hypot(u - (f.cx === undefined ? 0.5 : f.cx), v - (f.cy === undefined ? 0.5 : f.cy)));
    S.style.fill = clone(f); render();
  }

  // ---------- rulers and guides ----------
  var RT = 22;
  function niceStep(z) { var L = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000]; for (var i = 0; i < L.length; i++) if (L[i] * z >= 60) return L[i]; return 10000; }
  function drawRulers() {
    var r = cv.getBoundingClientRect(), H = $('rulerH'), V = $('rulerV'), dpr = window.devicePixelRatio || 1;
    [[H, r.width, RT], [V, RT, r.height]].forEach(function (a) { a[0].width = a[1] * dpr; a[0].height = a[2] * dpr; a[0].style.width = a[1] + 'px'; a[0].style.height = a[2] + 'px'; });
    var step = niceStep(S.zoom), minor = step / (step >= 10 ? 10 : step >= 5 ? 5 : step);
    function paint(c, horiz) {
      var ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#2a2f37e6'; ctx.fillRect(0, 0, horiz ? r.width : RT, horiz ? RT : r.height);
      ctx.strokeStyle = '#9aa5b5'; ctx.fillStyle = '#c4ccd8'; ctx.font = '10px Cairo, Tahoma, sans-serif'; ctx.lineWidth = 1;
      var off = horiz ? S.px : S.py, len = horiz ? r.width : r.height, from = Math.floor(-off / S.zoom / minor) * minor, to = (len - off) / S.zoom;
      for (var v = from; v <= to; v += minor) {
        var pos = Math.round(off + v * S.zoom) + 0.5, isMaj = Math.abs(v / step - Math.round(v / step)) < 1e-6;
        ctx.beginPath();
        if (horiz) { ctx.moveTo(pos, isMaj ? 4 : RT - 6); ctx.lineTo(pos, RT); } else { ctx.moveTo(isMaj ? 4 : RT - 6, pos); ctx.lineTo(RT, pos); }
        ctx.stroke();
        if (isMaj) { if (horiz) ctx.fillText(String(Math.round(v)), pos + 3, 11); else { ctx.save(); ctx.translate(11, pos - 3); ctx.rotate(-Math.PI / 2); ctx.fillText(String(Math.round(v)), 0, 0); ctx.restore(); } }
      }
      ctx.strokeStyle = '#414856'; ctx.beginPath(); if (horiz) { ctx.moveTo(0, RT - 0.5); ctx.lineTo(r.width, RT - 0.5); } else { ctx.moveTo(RT - 0.5, 0); ctx.lineTo(RT - 0.5, r.height); } ctx.stroke();
      // cursor marker
      ctx.strokeStyle = '#2fb8a6'; ctx.beginPath(); var mp = Math.round((horiz ? S.mouse.x : S.mouse.y) * S.zoom + off) + 0.5;
      if (horiz) { ctx.moveTo(mp, 0); ctx.lineTo(mp, RT); } else { ctx.moveTo(0, mp); ctx.lineTo(RT, mp); } ctx.stroke();
    }
    paint(H, true); paint(V, false);
  }

  // ---------- pointer interaction ----------
  cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  cv.addEventListener('wheel', function (e) {
    e.preventDefault(); var r = cv.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  // ---------- touch: pinch zoom, two-finger pan, sticky Shift ----------
  var TCH = { pts: {}, n: 0, pinch: null };
  function cancelDrag() {
    var d = S.drag; if (!d) return;
    if (d.o && (d.type === 'create' || d.type === 'line' || d.type === 'knife')) removeObj(d.o.id);
    S.drag = null; refreshAll();
  }
  cv.addEventListener('pointerdown', function (e) {
    if (S.stickyShift && !e.shiftKey) Object.defineProperty(e, 'shiftKey', { value: true });
    if (e.pointerType === 'mouse') return;
    TCH.pts[e.pointerId] = { x: e.clientX, y: e.clientY }; TCH.n = Object.keys(TCH.pts).length;
    if (TCH.n >= 2) {
      cancelDrag();
      var ks = Object.keys(TCH.pts), a = TCH.pts[ks[0]], b = TCH.pts[ks[1]], r = cv.getBoundingClientRect();
      TCH.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: S.zoom, px0: S.px, py0: S.py, cx0: (a.x + b.x) / 2 - r.left, cy0: (a.y + b.y) / 2 - r.top };
      e.stopImmediatePropagation(); e.preventDefault();
    }
  }, true);
  cv.addEventListener('pointermove', function (e) {
    if (S.stickyShift && !e.shiftKey) Object.defineProperty(e, 'shiftKey', { value: true });
    if (e.pointerType === 'mouse' || !TCH.pts[e.pointerId]) return;
    TCH.pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (TCH.pinch && TCH.n >= 2) {
      var ks = Object.keys(TCH.pts), a = TCH.pts[ks[0]], b = TCH.pts[ks[1]], r = cv.getBoundingClientRect(), P = TCH.pinch;
      var nz = Math.max(0.02, Math.min(64, P.z0 * (Math.hypot(a.x - b.x, a.y - b.y) / P.d0))), cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
      var wx = (P.cx0 - P.px0) / P.z0, wy = (P.cy0 - P.py0) / P.z0;
      S.zoom = nz; S.px = cx - wx * nz; S.py = cy - wy * nz; render();
      e.stopImmediatePropagation(); e.preventDefault();
    }
  }, true);
  function touchEnd(e) {
    if (S.stickyShift && !e.shiftKey) Object.defineProperty(e, 'shiftKey', { value: true });
    if (e.pointerType === 'mouse') return;
    var was = TCH.pinch; delete TCH.pts[e.pointerId]; TCH.n = Object.keys(TCH.pts).length;
    if (was) { if (TCH.n < 2) { if (TCH.n === 0) TCH.pinch = null; } e.stopImmediatePropagation(); if (TCH.n === 0) TCH.pinch = null; }
  }
  cv.addEventListener('pointerup', touchEnd, true); cv.addEventListener('pointercancel', touchEnd, true);

  cv.addEventListener('pointerdown', function (e) {
    if ($('txted').style.display === 'block') { $('txted').blur(); }
    cv.setPointerCapture(e.pointerId);
    var p = pt(e); S.mouse = p;
    if (e.button === 1 || S.space || S.tool === 'hand') { S.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, px: S.px, py: S.py }; return; }
    if (e.button === 2) { if (S.tool === 'pen') penFinish(false); return; }
    if (e.button !== 0) return;
    var rc = cv.getBoundingClientRect(), sx0 = e.clientX - rc.left, sy0 = e.clientY - rc.top;
    if (sy0 < RT || sx0 < RT) {
      S.doc.guides = S.doc.guides || []; var ng = { o: sy0 < RT ? 'h' : 'v', pos: sy0 < RT ? p.y : p.x };
      S.doc.guides.push(ng); S.drag = { type: 'guide', i: S.doc.guides.length - 1 }; return;
    }
    var gh = e.target.getAttribute && e.target.getAttribute('data-gh');
    if (gh) { S.drag = { type: 'gradh', h: gh }; return; }
    var gi = e.target.getAttribute && e.target.getAttribute('data-g');
    if (gi !== null && gi !== undefined && S.tool !== 'pen') { S.drag = { type: 'guide', i: +gi }; return; }
    var t = S.tool;
    if (t === 'zoom') { zoomAt(e.shiftKey ? 1 / 1.6 : 1.6, e.clientX - cv.getBoundingClientRect().left, e.clientY - cv.getBoundingClientRect().top); return; }
    if (t === 'select') return selectDown(e, p);
    if (t === 'node') return nodeDown(e, p);
    if (t === 'rect' || t === 'ellipse' || t === 'polygon' || t === 'star') {
      var sx = snapV(p.x, 'x'), sy = snapV(p.y, 'y');
      var o = M.mkShape(S.doc, t, sx, sy, sx, sy, { r: S.rectR, n: t === 'polygon' ? S.polyN : S.starN, ratio: S.starRatio });
      applyStyleDefaults(o); addToLayer(o);
      S.drag = { type: 'create', kind: t, o: o, x0: sx, y0: sy }; S.sel = [o.id]; return;
    }
    if (t === 'line') {
      var o2 = M.newObj(S.doc, 'path', { subs: [{ closed: false, pts: [G.pt(snapV(p.x, 'x'), snapV(p.y, 'y')), G.pt(snapV(p.x, 'x'), snapV(p.y, 'y'))] }] });
      applyStyleDefaults(o2, true); addToLayer(o2); S.drag = { type: 'line', o: o2 }; S.sel = [o2.id]; return;
    }
    if (t === 'knife') {
      var k0 = G.pt(p.x, p.y), ok2 = M.newObj(S.doc, 'path', { subs: [{ closed: false, pts: [k0, G.pt(p.x, p.y)] }], fill: null, stroke: { color: '#ff3366', opacity: 1, width: 1.5 / S.zoom, dash: '4 3', cap: 'butt', join: 'miter' } });
      addToLayer(ok2); S.drag = { type: 'knife', o: ok2 }; return;
    }
    if (t === 'eyedrop') {
      var el = e.target.closest && e.target.closest('[data-id]'); var src = el ? M.findObj(S.doc, +el.getAttribute('data-id')) : null;
      if (!src || !src.fill) return toast('انقر على عنصر لأخذ لونه');
      if (src.fill.type === 'solid') { S.style.fill = clone(src.fill); }
      if (S.sel.length) { var cf = clone(src.fill), cs = src.stroke ? clone(src.stroke) : null; applyToSel(function (o) { if (o.type === 'path' || o.type === 'text') { o.fill = clone(cf); if (cs && e.shiftKey) o.stroke = clone(cs); } }); }
      toast('تم أخذ اللون' + (S.sel.length ? ' وتطبيقه (Shift لنسخ الحد أيضاً)' : ' كلون افتراضي')); refreshAll(); return;
    }
    if (t === 'pen') return penDown(e, p);
    if (t === 'pencil') {
      S.drag = { type: 'pencil', pts: [[p.x, p.y]] }; return;
    }
    if (t === 'text') {
      var id = topIdOf(e.target), obj = null;
      if (id !== null) { var l = M.locate(S.doc, id); obj = l && l.list[l.index]; }
      if (obj && obj.type === 'text') { S.sel = [obj.id]; openTextEditor(obj, false); return; }
      var tx = M.newObj(S.doc, 'text', { x: snapV(p.x, 'x'), y: snapV(p.y, 'y'), text: '', font: 'Cairo', size: 32, align: null, bold: false, italic: false });
      tx.fill = M.solid('#000000'); tx.stroke = null; addToLayer(tx); S.sel = [tx.id]; openTextEditor(tx, true); return;
    }
  });

  function selectDown(e, p) {
    var h = e.target.getAttribute && e.target.getAttribute('data-h');
    var objs = selObjs();
    if (h) {
      var b = selBBox();
      var orig = objs.map(function (o) { return { o: o, m: o.m.slice() }; });
      if (h === 'rot') S.drag = { type: 'rotate', b: b, orig: orig, a0: Math.atan2(p.y - (b.y + b.h / 2), p.x - (b.x + b.w / 2)) };
      else {
        var hp = hpos(b, h), opp = hpos(b, { n: 's', s: 'n', e: 'w', w: 'e', nw: 'se', se: 'nw', ne: 'sw', sw: 'ne' }[h]);
        S.drag = { type: 'scale', h: h, b: b, hp: hp, a: opp, orig: orig };
      }
      return;
    }
    var id = topIdOf(e.target);
    if (id !== null) {
      var was = S.sel.indexOf(id) >= 0;
      if (e.shiftKey) { if (was) { S.sel = S.sel.filter(function (x) { return x !== id; }); buildProps(); buildAlign(); buildLayers(); render(); return; } S.sel.push(id); }
      else if (!was) S.sel = [id];
      var l = M.locate(S.doc, id); if (l && l.layer) S.layer = l.layer.id;
      var ob = selObjs(), bb = selBBox();
      S.drag = { type: 'move', x0: p.x, y0: p.y, bx: bb.x, by: bb.y, orig: ob.map(function (o) { return { o: o, m: o.m.slice() }; }), moved: false, bw: bb.w, bh: bb.h, tg: smartTargets() };
      buildProps(); buildAlign(); buildLayers(); render();
    } else {
      if (!e.shiftKey) S.sel = [];
      S.drag = { type: 'marquee', x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: e.shiftKey, base: S.sel.slice() };
      buildProps(); buildAlign(); buildLayers(); render();
    }
  }

  cv.addEventListener('pointermove', function (e) {
    var p = pt(e); S.mouse = p; var d = S.drag;
    if (!d) { if (S.pen) drawOverlay(); updateStatus(); return; }
    if (d.type === 'pan') { S.px = d.px + e.clientX - d.sx; S.py = d.py + e.clientY - d.sy; applyView(); return; }
    if (d.type === 'move') {
      var dx = p.x - d.x0, dy = p.y - d.y0;
      if (!d.moved && Math.hypot(dx, dy) * S.zoom < 3) return;
      d.moved = true;
      if (e.ctrlKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      if (S.snap) { dx = snapV(d.bx + dx) - d.bx; dy = snapV(d.by + dy) - d.by; }
      var sg = null;
      if (S.smart && !S.snap && d.tg && !e.altKey) { sg = smartSnap(d, dx, dy); dx = sg.dx; dy = sg.dy; }
      d.orig.forEach(function (it) { it.o.m = G.mul(G.translate(dx, dy), it.m); });
      render();
      if (sg && (sg.gx !== null || sg.gy !== null)) {
        var k = 1 / S.zoom, add = '', W = S.doc.page.w, H = S.doc.page.h, ex = 1e5;
        if (sg.gx !== null) add += '<line x1="' + sg.gx + '" y1="' + -ex + '" x2="' + sg.gx + '" y2="' + ex + '" stroke="#ff2d95" stroke-width="' + k + '" pointer-events="none" class="smartg"/>';
        if (sg.gy !== null) add += '<line x1="' + -ex + '" y1="' + sg.gy + '" x2="' + ex + '" y2="' + sg.gy + '" stroke="#ff2d95" stroke-width="' + k + '" pointer-events="none" class="smartg"/>';
        $('ov').insertAdjacentHTML('beforeend', add);
      }
      return;
    }
    if (d.type === 'scale') {
      var ax = d.a.x, ay = d.a.y, sx = 1, sy = 1;
      if (d.h.indexOf('e') >= 0 || d.h.indexOf('w') >= 0) sx = (p.x - ax) / ((d.hp.x - ax) || 1);
      if (d.h.indexOf('n') >= 0 || d.h.indexOf('s') >= 0) sy = (p.y - ay) / ((d.hp.y - ay) || 1);
      if (e.shiftKey && d.h.length === 2) { var u = Math.max(Math.abs(sx), Math.abs(sy)); sx = u * Math.sign(sx || 1); sy = u * Math.sign(sy || 1); }
      if (Math.abs(sx) < 0.001) sx = 0.001; if (Math.abs(sy) < 0.001) sy = 0.001;
      var sm = G.scale(sx, sy, ax, ay);
      d.orig.forEach(function (it) { it.o.m = G.mul(sm, it.m); });
      render(); return;
    }
    if (d.type === 'rotate') {
      var c = { x: d.b.x + d.b.w / 2, y: d.b.y + d.b.h / 2 };
      var a = (Math.atan2(p.y - c.y, p.x - c.x) - d.a0) * 180 / Math.PI;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      var rm = G.rotate(a, c.x, c.y);
      d.orig.forEach(function (it) { it.o.m = G.mul(rm, it.m); });
      render(); return;
    }
    if (d.type === 'marquee') {
      d.x1 = p.x; d.y1 = p.y;
      var rx0 = Math.min(d.x0, d.x1), ry0 = Math.min(d.y0, d.y1), rx1 = Math.max(d.x0, d.x1), ry1 = Math.max(d.y0, d.y1), ids = d.base.slice();
      S.doc.layers.forEach(function (l) {
        if (!l.visible || l.locked) return;
        l.objs.forEach(function (o) {
          var b = bboxOf(o); if (!b) return;
          if (b.x >= rx0 && b.y >= ry0 && b.x + b.w <= rx1 && b.y + b.h <= ry1 && ids.indexOf(o.id) < 0) ids.push(o.id);
        });
      });
      S.sel = ids; drawOverlay(); updateStatus(); return;
    }
    if (d.type === 'create') {
      var x1 = snapV(p.x, 'x'), y1 = snapV(p.y, 'y'), x0 = d.x0, y0 = d.y0;
      if (e.shiftKey) { var s = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x1 = x0 + s * (x1 < x0 ? -1 : 1); y1 = y0 + s * (y1 < y0 ? -1 : 1); }
      var n = M.mkShape(S.doc, d.kind, x0, y0, x1, y1, { r: S.rectR, n: d.kind === 'polygon' ? S.polyN : S.starN, ratio: S.starRatio });
      if (e.altKey) { n = M.mkShape(S.doc, d.kind, x0 - (x1 - x0), y0 - (y1 - y0), x1, y1, { r: S.rectR, n: d.kind === 'polygon' ? S.polyN : S.starN, ratio: S.starRatio }); }
      d.o.shape = n.shape; d.o.subs = n.subs; render(); return;
    }
    if (d.type === 'knife') { d.o.subs[0].pts[1] = G.pt(p.x, p.y); render(); return; }
    if (d.type === 'line') {
      var q = { x: snapV(p.x, 'x'), y: snapV(p.y, 'y') }, f = d.o.subs[0].pts[0];
      if (e.shiftKey) { var ang = Math.round(Math.atan2(q.y - f.y, q.x - f.x) / (Math.PI / 12)) * (Math.PI / 12), L = Math.hypot(q.x - f.x, q.y - f.y); q = { x: f.x + L * Math.cos(ang), y: f.y + L * Math.sin(ang) }; }
      d.o.subs[0].pts[1] = G.pt(q.x, q.y); render(); return;
    }
    if (d.type === 'pencil') {
      d.pts.push([p.x, p.y]);
      $('ov').innerHTML = '<polyline points="' + d.pts.map(function (q) { return q[0] + ',' + q[1]; }).join(' ') + '" fill="none" stroke="#4f8cff" stroke-width="' + 1.5 / S.zoom + '" pointer-events="none"/>'; return;
    }
    if (d.type === 'gradh') { gradDrag(d, p); return; }
    if (d.type === 'guide') { var g = S.doc.guides[d.i]; if (g) { g.pos = g.o === 'v' ? snapV(p.x) : snapV(p.y); drawOverlay(); } return; }
    if (d.type === 'penhandle') { penHandle(p, e); return; }
    if (d.type === 'nodemove') { nodeMove(p, e); return; }
    if (d.type === 'handlemove') { handleMove(p, e); return; }
  });

  cv.addEventListener('pointerup', function (e) {
    var d = S.drag; S.drag = null;
    if (!d) return;
    if (d.type === 'move' || d.type === 'scale' || d.type === 'rotate') { if (d.type !== 'move' || d.moved) commit(); else refreshAll(); return; }
    if (d.type === 'marquee') { refreshAll(); return; }
    if (d.type === 'create') {
      var b = M.bbox(d.o);
      if (!b || (b.w < 2 && b.h < 2)) { removeObj(d.o.id); S.sel = []; refreshAll(); return; }
      commit(); return;
    }
    if (d.type === 'knife') {
      var kp = d.o.subs[0].pts, ka = [kp[0].x, kp[0].y], kb = [kp[1].x, kp[1].y]; removeObj(d.o.id); S.sel = S.sel.filter(function (i) { return i !== d.o.id; });
      if (Math.hypot(kb[0] - ka[0], kb[1] - ka[1]) < 3 / S.zoom) { refreshAll(); return; }
      knifeCut(ka, kb); return;
    }
    if (d.type === 'line') {
      var pp = d.o.subs[0].pts; if (Math.hypot(pp[1].x - pp[0].x, pp[1].y - pp[0].y) < 2) { removeObj(d.o.id); S.sel = []; refreshAll(); } else commit(); return;
    }
    if (d.type === 'pencil') {
      var pts = G.simplifyPoints(d.pts, 2.2 / S.zoom);
      if (pts.length < 2) { render(); return; }
      var o = M.newObj(S.doc, 'path', { subs: [G.smoothSubpath(pts, false)] });
      applyStyleDefaults(o, true); addToLayer(o); S.sel = [o.id]; commit(); return;
    }
    if (d.type === 'gradh') { commit(); return; }
    if (d.type === 'guide') {
      var rc2 = cv.getBoundingClientRect(), g2 = S.doc.guides[d.i];
      if (g2 && ((g2.o === 'h' && e.clientY - rc2.top < RT) || (g2.o === 'v' && e.clientX - rc2.left < RT))) S.doc.guides.splice(d.i, 1);
      commit(); return;
    }
    if (d.type === 'penhandle') { render(); return; }
    if (d.type === 'nodemove' || d.type === 'handlemove') { commit(); return; }
  });

  cv.addEventListener('dblclick', function (e) {
    var p = pt(e);
    if (S.tool === 'pen') { penFinish(false); return; }
    if (S.tool === 'node') {
      var n = e.target.getAttribute && e.target.getAttribute('data-n');
      var o = nodeTarget(); if (!o) return;
      if (n) { var a = n.split(',').map(Number); toggleSmooth(o, a[0], a[1]); commit(); return; }
      var loc = G.transformSubs(G.cloneSubs(o.subs), G.ID()); var inv = G.inv(o.m), lp = G.apply(inv, p.x, p.y);
      for (var si = 0; si < o.subs.length; si++) {
        var h = G.nearestOnSub(o.subs[si], lp.x, lp.y);
        if (h.seg >= 0 && h.dist * S.zoom < 8) { G.splitSegment(o.subs[si], h.seg, h.t - Math.floor(h.t)); S.nodeSel = [{ s: si, i: h.seg + 1 }]; commit(); return; }
      }
      return;
    }
    if (S.tool === 'select') {
      var id = topIdOf(e.target); if (id === null) return;
      var l = M.locate(S.doc, id), ob = l && l.list[l.index];
      if (ob && ob.type === 'text') { S.sel = [ob.id]; openTextEditor(ob, false); }
      else if (ob && ob.type === 'path') { setTool('node'); }
    }
  });

  function removeObj(id) {
    var l = M.locate(S.doc, id); if (l) l.list.splice(l.index, 1);
  }

  // ---------- pen tool ----------
  function penDown(e, p) {
    var x = snapV(p.x, 'x'), y = snapV(p.y, 'y');
    if (!S.pen) {
      var o = M.newObj(S.doc, 'path', { subs: [{ closed: false, pts: [] }] });
      applyStyleDefaults(o, true); o.fill = null; addToLayer(o);
      S.pen = { o: o, sub: o.subs[0] }; S.sel = [o.id];
    }
    var sub = S.pen.sub, first = sub.pts[0];
    if (first && sub.pts.length > 2 && Math.hypot(first.x - x, first.y - y) * S.zoom < 9) {
      S.drag = { type: 'penhandle', idx: 0, closing: true, ax: first.x, ay: first.y }; penFinish(true); S.drag = null; return;
    }
    var np = G.pt(x, y); np.smooth = true; sub.pts.push(np);
    S.drag = { type: 'penhandle', idx: sub.pts.length - 1 };
    render();
  }
  function penHandle(p, e) {
    var sub = S.pen.sub, n = sub.pts[S.drag.idx]; if (!n) return;
    if (Math.hypot(p.x - n.x, p.y - n.y) * S.zoom < 3) return;
    n.ox = snapV(p.x, 'x'); n.oy = snapV(p.y, 'y'); n.ix = 2 * n.x - n.ox; n.iy = 2 * n.y - n.oy;
    render();
  }
  function penFinish(close) {
    var pen = S.pen; if (!pen) return; S.pen = null;
    var o = pen.o;
    if (pen.sub.pts.length < 2) { removeObj(o.id); S.sel = []; refreshAll(); return; }
    if (close) { pen.sub.closed = true; o.fill = clone(S.style.fill); }
    commit();
  }

  // ---------- node tool ----------
  function enterNode() {
    var o = selObjs()[0];
    if (o && o.type === 'path') M.bake(o);
    if (S.sel.length > 1) S.sel = [S.sel[0]];
  }
  function parseNode(el) { var a = el.getAttribute('data-n'); if (!a) return null; a = a.split(',').map(Number); return { s: a[0], i: a[1] }; }
  function nodeDown(e, p) {
    var o = nodeTarget();
    var hd = e.target.getAttribute && e.target.getAttribute('data-hd');
    if (hd && o) { var a = hd.split(','); var s = +a[0], i = +a[1]; S.drag = { type: 'handlemove', s: s, i: i, which: a[2], o: o }; var nd = o.subs[s].pts[i]; var ang = handleAngleDiff(nd); S.drag.smooth = nd.smooth === undefined ? ang : nd.smooth; return; }
    var nn = parseNode(e.target);
    if (nn && o) {
      if (e.shiftKey) { if (nodeIsSel(nn.s, nn.i)) S.nodeSel = S.nodeSel.filter(function (x) { return !(x.s === nn.s && x.i === nn.i); }); else S.nodeSel.push(nn); }
      else if (!nodeIsSel(nn.s, nn.i)) S.nodeSel = [nn];
      var origs = S.nodeSel.map(function (q) { var n = o.subs[q.s].pts[q.i]; return { n: n, x: n.x, y: n.y, ix: n.ix, iy: n.iy, ox: n.ox, oy: n.oy }; });
      S.drag = { type: 'nodemove', x0: p.x, y0: p.y, origs: origs, o: o, moved: false };
      drawOverlay(); buildTbar(); return;
    }
    var id = topIdOf(e.target);
    if (id !== null && S.sel.indexOf(id) < 0) { S.sel = [id]; S.nodeSel = []; enterNode(); refreshAll(); return; }
    if (id === null) { S.sel = e.shiftKey ? S.sel : []; S.nodeSel = []; refreshAll(); }
    // marquee for nodes
    if (o && id === null) { S.sel = [o.id]; }
  }
  function handleAngleDiff(n) {
    if (n.ix === null || n.ox === null) return false;
    var a1 = Math.atan2(n.oy - n.y, n.ox - n.x), a2 = Math.atan2(n.y - n.iy, n.x - n.ix);
    return Math.abs(Math.atan2(Math.sin(a1 - a2), Math.cos(a1 - a2))) < 0.03;
  }
  function nodeMove(p, e) {
    var d = S.drag; var inv = G.inv(d.o.m);
    var a = G.apply(inv, d.x0, d.y0), b = G.apply(inv, p.x, p.y);
    var dx = b.x - a.x, dy = b.y - a.y;
    if (S.snap && d.origs.length) { var f = d.origs[0]; dx = snapV(f.x + dx) - f.x; dy = snapV(f.y + dy) - f.y; }
    d.origs.forEach(function (it) {
      it.n.x = it.x + dx; it.n.y = it.y + dy;
      if (it.ix !== null) { it.n.ix = it.ix + dx; it.n.iy = it.iy + dy; }
      if (it.ox !== null) { it.n.ox = it.ox + dx; it.n.oy = it.oy + dy; }
    });
    render();
  }
  function handleMove(p, e) {
    var d = S.drag, n = d.o.subs[d.s].pts[d.i], lp = G.apply(G.inv(d.o.m), p.x, p.y);
    var k = d.which === 'in' ? ['ix', 'iy', 'ox', 'oy'] : ['ox', 'oy', 'ix', 'iy'];
    var oldOpp = n[k[2]] !== null ? Math.hypot(n[k[2]] - n.x, n[k[3]] - n.y) : null;
    n[k[0]] = lp.x; n[k[1]] = lp.y;
    if ((d.smooth || e.shiftKey) && oldOpp !== null) {
      var L = Math.hypot(lp.x - n.x, lp.y - n.y) || 1;
      n[k[2]] = n.x - (lp.x - n.x) / L * oldOpp; n[k[3]] = n.y - (lp.y - n.y) / L * oldOpp;
    }
    render();
  }
  function toggleSmooth(o, s, i) {
    var sub = o.subs[s], n = sub.pts[i], N = sub.pts.length;
    if (n.ix !== null || n.ox !== null) { n.ix = n.iy = n.ox = n.oy = null; n.smooth = false; return; }
    var pv = sub.pts[(i - 1 + N) % N], nx = sub.pts[(i + 1) % N];
    if (!sub.closed && i === 0) pv = n; if (!sub.closed && i === N - 1) nx = n;
    var dx = nx.x - pv.x, dy = nx.y - pv.y, L = Math.hypot(dx, dy) || 1;
    var l1 = Math.hypot(n.x - pv.x, n.y - pv.y) / 3, l2 = Math.hypot(nx.x - n.x, nx.y - n.y) / 3;
    if (!(sub.closed || i > 0)) l1 = 0; if (!(sub.closed || i < N - 1)) l2 = 0;
    if (l1) { n.ix = n.x - dx / L * l1; n.iy = n.y - dy / L * l1; }
    if (l2) { n.ox = n.x + dx / L * l2; n.oy = n.y + dy / L * l2; }
    n.smooth = true;
  }
  var NODEOPS = {
    del: function (o) {
      var by = {}; S.nodeSel.forEach(function (q) { (by[q.s] = by[q.s] || []).push(q.i); });
      Object.keys(by).forEach(function (s) { var set = by[s]; o.subs[s].pts = o.subs[s].pts.filter(function (_, i) { return set.indexOf(i) < 0; }); });
      o.subs = o.subs.filter(function (s) { return s.pts.length > 1; });
      S.nodeSel = [];
      if (!o.subs.length) { removeObj(o.id); S.sel = []; }
    },
    insert: function (o) {
      var arr = S.nodeSel.slice().sort(function (a, b) { return a.s - b.s || b.i - a.i; }), added = [];
      arr.forEach(function (q) {
        var sub = o.subs[q.s], N = sub.pts.length;
        if (q.i < N - 1 || sub.closed) { G.splitSegment(sub, q.i, 0.5); }
      });
      S.nodeSel = [];
    },
    line: function (o) { S.nodeSel.forEach(function (q) { var sub = o.subs[q.s], N = sub.pts.length, a = sub.pts[q.i], b = sub.pts[(q.i + 1) % N]; if (q.i < N - 1 || sub.closed) { a.ox = a.oy = null; b.ix = b.iy = null; } }); },
    curve: function (o) {
      S.nodeSel.forEach(function (q) {
        var sub = o.subs[q.s], N = sub.pts.length, a = sub.pts[q.i], b = sub.pts[(q.i + 1) % N];
        if (q.i < N - 1 || sub.closed) { a.ox = a.x + (b.x - a.x) / 3; a.oy = a.y + (b.y - a.y) / 3; b.ix = a.x + 2 * (b.x - a.x) / 3; b.iy = a.y + 2 * (b.y - a.y) / 3; }
      });
    },
    smooth: function (o) { S.nodeSel.forEach(function (q) { var n = o.subs[q.s].pts[q.i]; n.ix = n.iy = n.ox = n.oy = null; toggleSmooth(o, q.s, q.i); }); },
    cusp: function (o) { S.nodeSel.forEach(function (q) { var n = o.subs[q.s].pts[q.i]; n.ix = n.iy = n.ox = n.oy = null; n.smooth = false; }); },
    close: function (o) { var s = S.nodeSel.length ? S.nodeSel[0].s : 0; o.subs[s].closed = !o.subs[s].closed; if (o.subs[s].closed && !o.fill) o.fill = clone(S.style.fill); },
    breakAt: function (o) {
      var q = S.nodeSel[0]; if (!q) return; var sub = o.subs[q.s], N = sub.pts.length;
      if (sub.closed) {
        var pts = sub.pts.slice(q.i).concat(sub.pts.slice(0, q.i)); var cp = JSON.parse(JSON.stringify(pts[0]));
        pts[0].ix = pts[0].iy = null; cp.ox = cp.oy = null; pts.push(cp); sub.pts = pts; sub.closed = false;
      } else if (q.i > 0 && q.i < N - 1) {
        var a = sub.pts.slice(0, q.i + 1), b = sub.pts.slice(q.i).map(function (x) { return JSON.parse(JSON.stringify(x)); });
        a[a.length - 1].ox = a[a.length - 1].oy = null; b[0].ix = b[0].iy = null;
        sub.pts = a; o.subs.splice(q.s + 1, 0, { closed: false, pts: b });
      }
      S.nodeSel = [];
    }
  };
  function nodeOp(name) {
    var o = nodeTarget(); if (!o) return;
    if (name !== 'close' && !S.nodeSel.length) { toast('حدد عقدة أولاً'); return; }
    NODEOPS[name](o); commit();
  }

  // ---------- text editing ----------
  var txted = $('txted');
  function openTextEditor(o, isNew) {
    var ed = txted; o._edit = true; render();
    var pos = G.apply(o.m, o.x, o.y);
    ed.value = o.text; ed.dataset.id = o.id; ed.dataset.isnew = isNew ? '1' : '';
    ed.style.display = 'block';
    var sx = pos.x * S.zoom + S.px, sy = pos.y * S.zoom + S.py;
    ed.style.fontFamily = o.font + ', Tahoma, sans-serif'; ed.style.fontSize = (o.size * S.zoom) + 'px';
    ed.style.fontWeight = o.bold ? 700 : 400; ed.style.fontStyle = o.italic ? 'italic' : 'normal';
    ed.style.width = Math.max(120, 360) + 'px'; ed.style.height = Math.max(40, o.size * S.zoom * 1.4 * 3) + 'px';
    ed.style.top = (sy - o.size * S.zoom * 0.95) + 'px';
    var rtl = M.textDir(o) === 'rtl'; ed.dir = 'auto';
    ed.style.left = (rtl ? sx - 360 : sx) + 'px'; ed.style.textAlign = rtl ? 'right' : 'left';
    ed.style.color = o.fill && o.fill.color ? o.fill.color : '#000';
    setTimeout(function () { ed.focus(); ed.select(); }, 0);
  }
  txted.addEventListener('input', function () {
    var o = M.findObj(S.doc, +txted.dataset.id); if (o) { o.text = txted.value; }
    var rtl = M.textDir(o) === 'rtl'; txted.style.textAlign = rtl ? 'right' : 'left';
  });
  txted.addEventListener('keydown', function (e) { if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); txted.blur(); } e.stopPropagation(); });
  txted.addEventListener('blur', function () {
    if (txted.style.display !== 'block') return;
    txted.style.display = 'none';
    var o = M.findObj(S.doc, +txted.dataset.id); if (!o) return;
    delete o._edit; o.text = txted.value;
    if (!o.text.trim()) { removeObj(o.id); S.sel = []; if (!txted.dataset.isnew) { /* deleted existing */ } }
    commit();
  });

  // ---------- property application ----------
  function applyToSel(fn, live) {
    selObjs().forEach(function (o) { eachLeaf(o, fn); });
    if (live) render(); else commit();
  }
  function setFillSel(fill, live) {
    S.style.fill = clone(fill || M.solid('#000000')); if (!fill) S.style.fill = null;
    applyToSel(function (o) { if (o.type === 'path' || o.type === 'text') o.fill = fill ? clone(fill) : null; }, live);
  }

  // ---------- panels ----------
  function esc(s) { return M.esc(s); }
  function curFill() { var o = selObjs()[0]; if (!o) return null; var l = o; while (l && l.type === 'group') l = l.children[0]; return l ? l.fill : null; }
  function curStroke() { var o = selObjs()[0]; if (!o) return null; var l = o; while (l && l.type === 'group') l = l.children[0]; return l ? l.stroke : null; }
  function selLeafKinds() {
    var k = {}; selObjs().forEach(function (o) { eachLeaf(o, function (l) { k[l.type] = (k[l.type] || 0) + 1; }); }); return k;
  }
  function row(label, html) { return '<div class="row"><label>' + label + '</label>' + html + '</div>'; }
  function hexToCmyk(hex) {
    var r = parseInt(hex.substr(1, 2), 16) / 255, g = parseInt(hex.substr(3, 2), 16) / 255, b = parseInt(hex.substr(5, 2), 16) / 255, k = 1 - Math.max(r, g, b);
    if (k >= 1) return [0, 0, 0, 100];
    return [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k].map(function (x) { return Math.round(x * 100); });
  }
  function cmykToHex(c, m, y, k) {
    function h(v) { v = Math.round(255 * v); return (v < 16 ? '0' : '') + v.toString(16); }
    return '#' + h((1 - c) * (1 - k)) + h((1 - m) * (1 - k)) + h((1 - y) * (1 - k));
  }
  VX.cmyk = { toHex: cmykToHex, fromHex: hexToCmyk };
  function buildProps() {
    var P = $('props'), objs = selObjs();
    var h = '';
    if (!objs.length) {
      var pg = S.doc.page;
      h += '<h4>الصفحة</h4>' +
        row('الحجم', '<select id="pg-preset"><option value="">مخصص</option><option value="794x1123">A4 (794×1123)</option><option value="1123x1587">A3</option><option value="559x794">A5</option><option value="816x1056">Letter</option><option value="1920x1080">1920×1080</option><option value="mm:841x1189">A0 (841×1189 مم)</option><option value="mm:594x841">A1</option><option value="mm:420x594">A2</option><option value="mm:297x420">A3</option><option value="mm:210x297">A4</option><option value="mm:148x210">A5</option><option value="mm:90x55">بطاقة 90×55 مم</option><option value="1080x1080">1080×1080</option></select>') +
        row('الوحدة', '<select id="pg-unit">' + ['px', 'mm', 'cm', 'in'].map(function (u) { return '<option' + (S.unit === u ? ' selected' : '') + '>' + u + '</option>'; }).join('') + '</select>') +
        row('العرض', '<input type="number" id="pg-w" step="any" value="' + G.num(pg.w / UF[S.unit]) + '" min="0.1"> <label>الارتفاع</label><input type="number" id="pg-h" step="any" value="' + G.num(pg.h / UF[S.unit]) + '" min="0.1">') +
        row('اتجاه', '<button id="pg-swap">⟳ تبديل طولي/عرضي</button>') +
        row('الخلفية', '<input type="color" id="pg-bg" value="' + (pg.bg || '#ffffff') + '"> <label><input type="checkbox" id="pg-nobg" ' + (pg.bg ? '' : 'checked') + '> شفافة (للتصدير)</label>') +
        row('الشبكة', '<input type="number" id="grid-size" value="' + S.gridSize + '" min="1">');
      h += '<div style="color:var(--mut);margin-top:6px;font-size:11px">الوحدة: بكسل. اختر أداة من الشريط الأيمن وارسم على الصفحة.</div>';
      P.innerHTML = h; wireProps(); return;
    }
    var b = selBBox(), kinds = selLeafKinds();
    h += '<h4>الموضع والحجم</h4><div class="row"><label>X</label><input type="number" id="p-x" step="0.1" value="' + G.num(b.x) + '"><label>Y</label><input type="number" id="p-y" step="0.1" value="' + G.num(b.y) + '"></div>' +
      '<div class="row"><label>W</label><input type="number" id="p-w" step="0.1" value="' + G.num(b.w) + '"><label>H</label><input type="number" id="p-h" step="0.1" value="' + G.num(b.h) + '"> <label title="قفل النسبة"><input type="checkbox" id="p-lock" ' + (S.lockRatio ? 'checked' : '') + '>🔒</label></div>';
    if (kinds.path || kinds.text) {
      var f = curFill() || { type: 'none' }, ft = f ? (f.type || 'none') : 'none';
      h += '<h4 style="margin-top:8px">التعبئة</h4>' +
        row('النوع', '<select id="f-type"><option value="none"' + (ft === 'none' ? ' selected' : '') + '>بلا</option><option value="solid"' + (ft === 'solid' ? ' selected' : '') + '>لون</option><option value="linear"' + (ft === 'linear' ? ' selected' : '') + '>تدرج خطي</option><option value="radial"' + (ft === 'radial' ? ' selected' : '') + '>تدرج شعاعي</option></select>');
      if (ft === 'solid') {
        var ck = hexToCmyk(f.color);
        h += row('اللون', '<input type="color" id="f-color" value="' + f.color + '"> <input type="text" id="f-hex" value="' + f.color + '" style="width:70px;direction:ltr"> <label>الشفافية</label><input type="range" id="f-op" min="0" max="1" step="0.01" value="' + (f.opacity === undefined ? 1 : f.opacity) + '" style="width:60px">') +
          row('CMYK', ['c', 'm', 'y', 'k'].map(function (n, i) { return '<label style="min-width:10px">' + n.toUpperCase() + '</label><input type="number" min="0" max="100" data-cmyk="' + i + '" value="' + ck[i] + '" style="width:46px">'; }).join(''));
      }
      if (ft === 'linear' || ft === 'radial') {
        if (ft === 'linear') h += row('الزاوية', '<input type="range" id="f-ang" min="-180" max="180" value="' + (f.angle || 0) + '" style="width:120px"> <span id="f-angv">' + Math.round(f.angle || 0) + '°</span>');
        h += '<div id="stops">' + f.stops.map(function (s, i) {
          return '<div class="gst"><input type="number" data-st="o" data-i="' + i + '" min="0" max="1" step="0.05" value="' + G.num(s.o) + '"><input type="color" data-st="c" data-i="' + i + '" value="' + s.color + '"><input type="number" data-st="a" data-i="' + i + '" min="0" max="1" step="0.1" value="' + (s.a === undefined ? 1 : s.a) + '" title="شفافية"><button data-stdel="' + i + '">✕</button></div>';
        }).join('') + '</div><div class="btns"><button id="st-add">＋ نقطة لونية</button><button id="st-rev">⇄ عكس</button></div>';
      }
      var s = curStroke();
      h += '<h4 style="margin-top:8px">الحدود</h4>' +
        row('الحدود', '<label><input type="checkbox" id="s-on" ' + (s ? 'checked' : '') + '> تفعيل</label>');
      if (s) h += row('اللون', '<input type="color" id="s-color" value="' + s.color + '"> <label>السماكة</label><input type="number" id="s-w" min="0" step="0.5" value="' + s.width + '">') +
        row('نمط', '<select id="s-dash"><option value=""' + (!s.dash ? ' selected' : '') + '>متصل</option><option value="6 4"' + (s.dash === '6 4' ? ' selected' : '') + '>متقطع</option><option value="1 4"' + (s.dash === '1 4' ? ' selected' : '') + '>منقط</option><option value="12 4 2 4"' + (s.dash === '12 4 2 4' ? ' selected' : '') + '>شرطة ونقطة</option></select> <select id="s-cap"><option value="butt"' + (s.cap === 'butt' ? ' selected' : '') + '>نهاية حادة</option><option value="round"' + (s.cap === 'round' ? ' selected' : '') + '>دائرية</option><option value="square"' + (s.cap === 'square' ? ' selected' : '') + '>مربعة</option></select> <select id="s-join"><option value="miter"' + (s.join === 'miter' ? ' selected' : '') + '>زاوية حادة</option><option value="round"' + (s.join === 'round' ? ' selected' : '') + '>مستديرة</option><option value="bevel"' + (s.join === 'bevel' ? ' selected' : '') + '>مشطوفة</option></select>');
    }
    var o0 = objs[0];
    if (objs.length === 1 && o0.type === 'path' && o0.shape) {
      var sh = o0.shape;
      h += '<h4 style="margin-top:8px">الشكل</h4>';
      if (sh.kind === 'rect') h += row('استدارة الزوايا', '<input type="number" id="sh-r" min="0" value="' + G.num(sh.r || 0) + '">');
      if (sh.kind === 'polygon') h += row('الأضلاع', '<input type="number" id="sh-n" min="3" max="60" value="' + sh.n + '">');
      if (sh.kind === 'star') h += row('الرؤوس', '<input type="number" id="sh-n" min="3" max="60" value="' + sh.n + '"> <label>العمق</label><input type="range" id="sh-ratio" min="0.1" max="0.95" step="0.01" value="' + sh.ratio + '" style="width:70px">');
    }
    if (kinds.text && objs.length === 1 && o0.type === 'text') {
      h += '<h4 style="margin-top:8px">النص</h4>' +
        '<textarea id="t-text" dir="auto" rows="3" style="width:100%">' + esc(o0.text) + '</textarea>' +
        row('الخط', '<select id="t-font" style="max-width:160px">' + M.FONTS.map(function (f) { return '<option value="' + f.id + '"' + (f.id === o0.font ? ' selected' : '') + '>' + f.label + '</option>'; }).join('') + '</select>') +
        row('الحجم', '<input type="number" id="t-size" min="1" value="' + o0.size + '"> <button id="t-b" class="' + (o0.bold ? 'on' : '') + '"><b>B</b></button><button id="t-i" class="' + (o0.italic ? 'on' : '') + '"><i>I</i></button><button id="t-u" class="' + (o0.underline ? 'on' : '') + '"><u>U</u></button>') +
        row('المحاذاة', '<div class="btns"><button data-al="right" class="' + ((o0.align || (M.textDir(o0) === 'rtl' ? 'right' : 'left')) === 'right' ? 'on' : '') + '">يمين</button><button data-al="center" class="' + (o0.align === 'center' ? 'on' : '') + '">وسط</button><button data-al="left" class="' + ((o0.align || (M.textDir(o0) === 'rtl' ? 'right' : 'left')) === 'left' ? 'on' : '') + '">يسار</button></div>') +
        row('الاتجاه', '<select id="t-dir"><option value="auto"' + (!o0.dir || o0.dir === 'auto' ? ' selected' : '') + '>تلقائي</option><option value="rtl"' + (o0.dir === 'rtl' ? ' selected' : '') + '>من اليمين لليسار</option><option value="ltr"' + (o0.dir === 'ltr' ? ' selected' : '') + '>من اليسار لليمين</option></select>') +
        row('تباعد', '<label>الأسطر</label><input type="number" id="t-lh" step="0.1" min="0.5" value="' + (o0.lineHeight || 1.3) + '"> <label>الحروف</label><input type="number" id="t-sp" step="0.5" value="' + (o0.spacing || 0) + '">');
      if (o0.pathRef) h += row('على المسار', '<label>الإزاحة %</label><input type="range" id="t-off" min="0" max="100" value="' + (o0.offset || 0) + '" style="width:90px"> <label><input type="checkbox" id="t-rev" ' + (o0.reverse ? 'checked' : '') + '>عكس</label>') + '<div class="btns"><button data-act="detachText">فصل عن المسار</button></div>';
    }
    h += '<h4 style="margin-top:8px">عام</h4>' + row('الشفافية', '<input type="range" id="o-op" min="0" max="1" step="0.01" value="' + (o0.opacity === undefined ? 1 : o0.opacity) + '" style="width:130px">') +
      row('المزج', '<select id="o-bm">' + [['normal', 'عادي'], ['multiply', 'ضرب'], ['screen', 'تفتيح (Screen)'], ['overlay', 'تراكب'], ['darken', 'أغمق'], ['lighten', 'أفتح'], ['difference', 'فرق']].map(function (q) { return '<option value="' + q[0] + '"' + ((o0.blend || 'normal') === q[0] ? ' selected' : '') + '>' + q[1] + '</option>'; }).join('') + '</select>') +
      row('تمويه', '<input type="range" id="fx-blur" min="0" max="30" step="0.5" value="' + ((o0.fx && o0.fx.blur) || 0) + '" style="width:130px">') +
      row('ظل', '<label><input type="checkbox" id="fx-sh" ' + (o0.fx && o0.fx.shadow ? 'checked' : '') + '> تفعيل</label> <input type="color" id="fx-shc" value="' + ((o0.fx && o0.fx.shadow && o0.fx.shadow.color) || '#000000') + '">') +
      (o0.fx && o0.fx.shadow ? row('إزاحة/تمويه', '<input type="number" id="fx-dx" value="' + o0.fx.shadow.dx + '" style="width:48px"> <input type="number" id="fx-dy" value="' + o0.fx.shadow.dy + '" style="width:48px"> <input type="number" id="fx-sb" min="0" value="' + o0.fx.shadow.blur + '" style="width:48px">') : '');
    P.innerHTML = h; wireProps();
  }

  function wireProps() {
    var P = $('props');
    function on(id, ev, fn) { var e = $(id); if (e) e.addEventListener(ev, fn); }
    function live(id, fn) { on(id, 'input', function (e) { fn(e.target); render(); }); on(id, 'change', function () { commit(); }); }
    // page
    on('pg-preset', 'change', function (e) { var v = e.target.value; if (!v) return; var mmFlag = v.indexOf('mm:') === 0; if (mmFlag) v = v.slice(3); var a = v.split('x'); if (mmFlag) a = a.map(function (x) { return x * 96 / 25.4; }); S.doc.page.w = +a[0]; S.doc.page.h = +a[1]; commit(); zoomFit(); });
    on('pg-unit', 'change', function (e) { S.unit = e.target.value; buildProps(); });
    on('pg-swap', 'click', function () { var p = S.doc.page, t = p.w; p.w = p.h; p.h = t; commit(); zoomFit(); });
    on('pg-w', 'change', function (e) { S.doc.page.w = Math.max(1, +e.target.value * UF[S.unit]); commit(); });
    on('pg-h', 'change', function (e) { S.doc.page.h = Math.max(1, +e.target.value * UF[S.unit]); commit(); });
    on('pg-bg', 'input', function (e) { S.doc.page.bg = e.target.value; applyView(); });
    on('pg-bg', 'change', function () { commit(); });
    on('pg-nobg', 'change', function (e) { S.doc.page.bg = e.target.checked ? '' : ($('pg-bg').value || '#ffffff'); commit(); });
    on('grid-size', 'change', function (e) { S.gridSize = Math.max(1, +e.target.value); applyView(); });
    // position
    function posApply(which) {
      var b = selBBox(), nx = +$('p-x').value, ny = +$('p-y').value, nw = +$('p-w').value, nh = +$('p-h').value;
      if (which === 'w' && S.lockRatio && b.w) nh = b.h * nw / b.w; if (which === 'h' && S.lockRatio && b.h) nw = b.w * nh / b.h;
      var sx = b.w ? nw / b.w : 1, sy = b.h ? nh / b.h : 1;
      var m = G.mul(G.translate(nx, ny), G.mul(G.scale(sx, sy), G.translate(-b.x, -b.y)));
      selObjs().forEach(function (o) { o.m = G.mul(m, o.m); });
      commit();
    }
    ['x', 'y', 'w', 'h'].forEach(function (k) { on('p-' + k, 'change', function () { posApply(k); }); });
    on('p-lock', 'change', function (e) { S.lockRatio = e.target.checked; });
    // fill
    on('f-type', 'change', function (e) {
      var t = e.target.value, cur = curFill(), base = (cur && cur.color) || (cur && cur.stops && cur.stops[0].color) || '#4f8cff';
      var nf = null;
      if (t === 'solid') nf = M.solid(base);
      if (t === 'linear') nf = { type: 'linear', angle: 0, opacity: 1, stops: [{ o: 0, color: base, a: 1 }, { o: 1, color: '#ffffff', a: 1 }] };
      if (t === 'radial') nf = { type: 'radial', opacity: 1, stops: [{ o: 0, color: '#ffffff', a: 1 }, { o: 1, color: base, a: 1 }] };
      setFillSel(nf); 
    });
    on('f-hex', 'change', function (e) { var v = e.target.value.trim(); if (/^#?[0-9a-fA-F]{6}$/.test(v)) { v = v.charAt(0) === '#' ? v : '#' + v; setFillSel(M.solid(v.toLowerCase(), +($('f-op') || { value: 1 }).value)); buildProps(); } });
    P.querySelectorAll('[data-cmyk]').forEach(function (el) { el.addEventListener('change', function () {
      var v = Array.prototype.map.call(P.querySelectorAll('[data-cmyk]'), function (x) { return Math.max(0, Math.min(100, +x.value)) / 100; });
      var hex = cmykToHex(v[0], v[1], v[2], v[3]); setFillSel(M.solid(hex, +($('f-op') || { value: 1 }).value)); buildProps();
    }); });
    on('f-color', 'input', function (e) { var f = M.solid(e.target.value, +($('f-op') || { value: 1 }).value); setFillSel(f, true); });
    on('f-color', 'change', function () { commit(); });
    on('f-op', 'input', function (e) { var f = M.solid($('f-color').value, +e.target.value); setFillSel(f, true); });
    on('f-op', 'change', function () { commit(); });
    function editGrad(fn, rebuild) {
      applyToSel(function (o) { if (o.fill && o.fill.stops) fn(o.fill); }, true);
      var cf = curFill(); if (cf && cf.stops) S.style.fill = clone(cf);
      if (rebuild) { commit(); }
    }
    on('f-ang', 'input', function (e) { editGrad(function (f) { f.angle = +e.target.value; }); $('f-angv').textContent = e.target.value + '°'; });
    on('f-ang', 'change', function () { commit(); });
    P.querySelectorAll('[data-st]').forEach(function (el) {
      el.addEventListener('input', function () {
        var i = +el.dataset.i, k = el.dataset.st;
        editGrad(function (f) { var s = f.stops[i]; if (!s) return; if (k === 'o') s.o = Math.max(0, Math.min(1, +el.value)); else if (k === 'a') s.a = Math.max(0, Math.min(1, +el.value)); else s.color = el.value; });
      });
      el.addEventListener('change', function () { commit(); });
    });
    P.querySelectorAll('[data-stdel]').forEach(function (el) {
      el.addEventListener('click', function () { var i = +el.dataset.stdel; editGrad(function (f) { if (f.stops.length > 2) f.stops.splice(i, 1); }, true); });
    });
    on('st-add', 'click', function () { editGrad(function (f) { var st = f.stops; st.push({ o: 0.5, color: '#ff8800', a: 1 }); st.sort(function (a, b) { return a.o - b.o; }); }, true); });
    on('st-rev', 'click', function () { editGrad(function (f) { f.stops.reverse().forEach(function (s) { s.o = 1 - s.o; }); }, true); });
    // stroke
    on('s-on', 'change', function (e) {
      var st = e.target.checked ? { color: '#000000', opacity: 1, width: 2, dash: '', cap: 'butt', join: 'miter' } : null;
      S.style.stroke = st ? clone(st) : null;
      applyToSel(function (o) { if (o.type === 'path' || o.type === 'text') o.stroke = st ? clone(st) : null; });
    });
    function strokeSet(k, conv) { return function (e) { applyToSel(function (o) { if (o.stroke) o.stroke[k] = conv ? conv(e.target.value) : e.target.value; }, true); var cs = curStroke(); if (cs) S.style.stroke = clone(cs); }; }
    on('s-color', 'input', strokeSet('color')); on('s-color', 'change', function () { commit(); });
    on('s-w', 'input', strokeSet('width', parseFloat)); on('s-w', 'change', function () { commit(); });
    ['dash', 'cap', 'join'].forEach(function (k) { on('s-' + k, 'change', function (e) { strokeSet(k)(e); commit(); }); });
    // shape params
    var o0 = selObjs()[0];
    function shapeSet(k, conv) { return function (e) { if (!o0 || !o0.shape) return; o0.shape[k] = conv(e.target.value); M.regen(o0); render(); }; }
    on('sh-r', 'input', function (e) { shapeSet('r', parseFloat)(e); S.rectR = o0.shape.r; }); on('sh-r', 'change', function () { commit(); });
    on('sh-n', 'input', function (e) { shapeSet('n', function (v) { return Math.max(3, Math.round(+v)); })(e); if (o0.shape.kind === 'polygon') S.polyN = o0.shape.n; else S.starN = o0.shape.n; }); on('sh-n', 'change', function () { commit(); });
    on('sh-ratio', 'input', function (e) { shapeSet('ratio', parseFloat)(e); S.starRatio = o0.shape.ratio; }); on('sh-ratio', 'change', function () { commit(); });
    // text
    function tset(k, conv) { return function (e) { if (o0) { o0[k] = conv ? conv(e.target) : e.target.value; render(); } }; }
    on('t-text', 'input', function (e) { o0.text = e.target.value; render(); }); on('t-text', 'change', function () { commit(); buildProps(); });
    on('t-font', 'change', function (e) { o0.font = e.target.value; commit(); });
    on('t-size', 'input', tset('size', function (t) { return Math.max(1, +t.value); })); on('t-size', 'change', function () { commit(); });
    ['b:bold', 'i:italic', 'u:underline'].forEach(function (s) { var a = s.split(':'); on('t-' + a[0], 'click', function () { o0[a[1]] = !o0[a[1]]; commit(); }); });
    P.querySelectorAll('[data-al]').forEach(function (b) { b.addEventListener('click', function () { o0.align = b.dataset.al; commit(); }); });
    on('t-dir', 'change', function (e) { o0.dir = e.target.value; o0.align = null; commit(); });
    on('t-lh', 'input', tset('lineHeight', function (t) { return +t.value; })); on('t-lh', 'change', function () { commit(); });
    on('t-sp', 'input', tset('spacing', function (t) { return +t.value; })); on('t-sp', 'change', function () { commit(); });
    on('t-off', 'input', tset('offset', function (t) { return +t.value; })); on('t-off', 'change', function () { commit(); });
    on('t-rev', 'change', function (e) { o0.reverse = e.target.checked; commit(); });
    function fxOf(o) { if (!o.fx) o.fx = {}; return o.fx; }
    on('o-bm', 'change', function (e) { selObjs().forEach(function (o) { o.blend = e.target.value === 'normal' ? undefined : e.target.value; }); commit(); });
    on('fx-blur', 'input', function (e) { selObjs().forEach(function (o) { fxOf(o).blur = +e.target.value; }); render(); }); on('fx-blur', 'change', function () { commit(); });
    on('fx-sh', 'change', function (e) { selObjs().forEach(function (o) { var fx = fxOf(o); if (e.target.checked) fx.shadow = fx.shadow || { dx: 6, dy: 6, blur: 4, color: $('fx-shc').value, opacity: 0.5 }; else delete fx.shadow; }); commit(); });
    on('fx-shc', 'change', function (e) { selObjs().forEach(function (o) { if (o.fx && o.fx.shadow) o.fx.shadow.color = e.target.value; }); commit(); });
    ['fx-dx:dx', 'fx-dy:dy', 'fx-sb:blur'].forEach(function (q) { var a = q.split(':'); on(a[0], 'change', function (e) { selObjs().forEach(function (o) { if (o.fx && o.fx.shadow) o.fx.shadow[a[1]] = +e.target.value; }); commit(); }); });
    on('o-op', 'input', function (e) { selObjs().forEach(function (o) { o.opacity = +e.target.value; }); render(); }); on('o-op', 'change', function () { commit(); });
  }

  // ---------- align panel ----------
  function buildAlign() {
    var h = '<h4>المحاذاة والتوزيع</h4><div class="row"><label>بالنسبة إلى</label><select id="al-to"><option value="sel"' + (S.alignTo === 'sel' ? ' selected' : '') + '>المحدد</option><option value="page"' + (S.alignTo === 'page' ? ' selected' : '') + '>الصفحة</option></select></div>' +
      '<div class="btns">' + [['L', 'يسار ⇤'], ['CH', 'وسط أفقي'], ['R', '⇥ يمين'], ['T', 'أعلى'], ['CV', 'وسط عمودي'], ['Bo', 'أسفل']].map(function (a) { return '<button data-al2="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>' +
      '<div class="btns" style="margin-top:4px">' + [['DHC', 'توزيع أفقي (مراكز)'], ['DVC', 'توزيع عمودي (مراكز)'], ['DHG', 'مسافات أفقية متساوية'], ['DVG', 'مسافات عمودية متساوية']].map(function (a) { return '<button data-al2="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>';
    $('alignp').innerHTML = h;
    $('al-to').addEventListener('change', function (e) { S.alignTo = e.target.value; });
    $('alignp').querySelectorAll('[data-al2]').forEach(function (b) { b.addEventListener('click', function () { alignOp(b.dataset.al2); }); });
  }
  function alignOp(k) {
    var objs = selObjs(); if (!objs.length) return toast('حدد عناصر أولاً');
    var items = objs.map(function (o) { return { o: o, b: bboxOf(o) }; }).filter(function (i) { return i.b; });
    var ref = S.alignTo === 'page' ? { x: 0, y: 0, w: S.doc.page.w, h: S.doc.page.h } : selBBox();
    function mv(it, dx, dy) { it.o.m = G.mul(G.translate(dx, dy), it.o.m); }
    if (k.charAt(0) !== 'D') {
      if (S.alignTo === 'sel' && items.length < 2) return toast('حدد عنصرين على الأقل أو اختر «الصفحة»');
      items.forEach(function (it) {
        var b = it.b;
        if (k === 'L') mv(it, ref.x - b.x, 0); if (k === 'R') mv(it, ref.x + ref.w - (b.x + b.w), 0); if (k === 'CH') mv(it, ref.x + ref.w / 2 - (b.x + b.w / 2), 0);
        if (k === 'T') mv(it, 0, ref.y - b.y); if (k === 'Bo') mv(it, 0, ref.y + ref.h - (b.y + b.h)); if (k === 'CV') mv(it, 0, ref.y + ref.h / 2 - (b.y + b.h / 2));
      });
    } else {
      if (items.length < 3) return toast('التوزيع يحتاج 3 عناصر على الأقل');
      var H = k[1] === 'H';
      var pos = function (it) { return H ? it.b.x : it.b.y; }, size = function (it) { return H ? it.b.w : it.b.h; };
      items.sort(function (a, b) { return (pos(a) + size(a) / 2) - (pos(b) + size(b) / 2); });
      var first = items[0], last = items[items.length - 1];
      if (k[2] === 'C') {
        var c0 = pos(first) + size(first) / 2, c1 = pos(last) + size(last) / 2, step = (c1 - c0) / (items.length - 1);
        items.forEach(function (it, i) { var d = c0 + step * i - (pos(it) + size(it) / 2); H ? mv(it, d, 0) : mv(it, 0, d); });
      } else {
        var total = (pos(last) + size(last)) - pos(first), sum = 0; items.forEach(function (it) { sum += size(it); });
        var gap = (total - sum) / (items.length - 1), cur = pos(first);
        items.forEach(function (it) { var d = cur - pos(it); H ? mv(it, d, 0) : mv(it, 0, d); cur += size(it) + gap; });
      }
    }
    commit();
  }

  function askText(title, val, cb) {
    $('mbox').innerHTML = '<h3>' + esc(title) + '</h3><div class="row"><input type="text" id="ask-v" style="width:100%"></div><div class="btns" style="justify-content:flex-end;margin-top:8px"><button id="ask-ok" class="on">موافق</button><button id="ask-no">إلغاء</button></div>';
    $('modal').style.display = 'flex'; var i = $('ask-v'); i.value = val; setTimeout(function () { i.focus(); i.select(); }, 0);
    function done(ok) { $('modal').style.display = 'none'; if (ok) cb(i.value.trim()); }
    $('ask-ok').onclick = function () { done(true); }; $('ask-no').onclick = function () { done(false); };
    i.onkeydown = function (e) { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
  }
  // ---------- layers panel ----------
  function buildLayers() {
    var h = '', al = activeLayer();
    S.doc.layers.slice().reverse().forEach(function (l) {
      h += '<div class="lay' + (l.id === al.id ? ' act' : '') + '"><div class="lh" data-lid="' + l.id + '">' +
        '<button data-lact="eye" title="إظهار/إخفاء">' + (l.visible ? '👁' : '·') + '</button><button data-lact="lock" title="قفل">' + (l.locked ? '🔒' : '🔓') + '</button>' +
        '<span class="nm" data-lact="pick" title="انقر للتفعيل، نقرتان لإعادة التسمية">' + esc(l.name) + '</span><small style="color:var(--mut)">' + l.objs.length + '</small></div>';
      l.objs.slice().reverse().forEach(function (o) {
        h += '<div class="ob' + (S.sel.indexOf(o.id) >= 0 ? ' sel' : '') + '" data-lid="' + l.id + '" data-oid="' + o.id + '"><button data-lact="oeye" style="color:inherit">' + (o.hidden ? '·' : '👁') + '</button><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(typeName(o)) + '</span></div>';
      });
      h += '</div>';
    });
    $('layers').innerHTML = h;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-lact]'); if (!b) return;
    var act = b.dataset.lact, host = b.closest('[data-lid]'), lid = host ? +host.dataset.lid : null, oid = host && host.dataset.oid ? +host.dataset.oid : null;
    var L = lid !== null ? S.doc.layers.filter(function (x) { return x.id === lid; })[0] : null;
    if (act === 'addLayer') { var nl = M.addLayer(S.doc); S.layer = nl.id; return commit(); }
    if (act === 'delLayer') { if (S.doc.layers.length < 2) return toast('لا يمكن حذف الطبقة الوحيدة'); if (!confirm('حذف الطبقة «' + activeLayer().name + '» مع محتوياتها؟')) return; var id = activeLayer().id; S.doc.layers = S.doc.layers.filter(function (x) { return x.id !== id; }); S.layer = null; S.sel = S.sel.filter(function (i) { return M.locate(S.doc, i); }); return commit(); }
    if (act === 'upLayer' || act === 'downLayer') { var al = activeLayer(), i = S.doc.layers.indexOf(al), j = act === 'upLayer' ? i + 1 : i - 1; if (j < 0 || j >= S.doc.layers.length) return; S.doc.layers.splice(i, 1); S.doc.layers.splice(j, 0, al); return commit(); }
    if (!L) return;
    if (act === 'eye') { L.visible = !L.visible; return commit(); }
    if (act === 'lock') { L.locked = !L.locked; S.sel = S.sel.filter(function (i) { var l = M.locate(S.doc, i); return l && !l.layer.locked; }); return commit(); }
    if (act === 'pick') { S.layer = L.id; return refreshAll(); }
    if (act === 'oeye') { var o = M.findObj(S.doc, oid); if (o) { o.hidden = !o.hidden; commit(); } e.stopPropagation(); return; }
  });
  $('layers').addEventListener('click', function (e) {
    var ob = e.target.closest('.ob'); if (!ob || e.target.closest('[data-lact]')) return;
    var oid = +ob.dataset.oid, l = S.doc.layers.filter(function (x) { return x.id === +ob.dataset.lid; })[0];
    if (l && l.locked) return; S.layer = l.id;
    if (e.shiftKey) { if (S.sel.indexOf(oid) < 0) S.sel.push(oid); } else S.sel = [oid];
    if (S.tool === 'node') enterNode();
    refreshAll();
  });
  $('layers').addEventListener('dblclick', function (e) {
    var nm = e.target.closest('.nm'); if (!nm) return;
    var lid = +nm.closest('[data-lid]').dataset.lid, L = S.doc.layers.filter(function (x) { return x.id === lid; })[0];
    askText('اسم الطبقة', L.name, function (v) { if (v) { L.name = v; commit(); } });
  });

  // ---------- tools bar ----------
  var ICONS = {
    select: '<path d="M5 3l12 8-5 1.5L9.5 18z"/>', node: '<path d="M4 18C6 8 12 4 19 6"/><rect x="2.5" y="16" width="3.5" height="3.5"/><circle cx="19" cy="6" r="2"/>',
    rect: '<rect x="3" y="5" width="16" height="12" rx="1"/>', ellipse: '<ellipse cx="11" cy="11" rx="8" ry="6"/>', polygon: '<path d="M11 3l7 5-3 9H7L4 8z"/>',
    star: '<path d="M11 2l2.7 6 6.3.6-4.8 4.3 1.4 6.3L11 15.8 5.4 19.2l1.4-6.3L2 8.6 8.3 8z"/>', line: '<path d="M4 18L18 4"/>',
    pen: '<path d="M3 19l3-1 11-11-2-2L4 16z"/><path d="M13 5l2 2"/>', pencil: '<path d="M3 15c3-6 5 4 8-2s5 0 8-4"/>',
    knife: '<path d="M3 19L17 3l2 2L9 19z"/><path d="M5 17l4 1"/>', eyedrop: '<path d="M14 3l5 5-3 3-5-5z"/><path d="M12 8L4 16v3h3l8-8"/>',
    text: '<path d="M5 5h12M11 5v13M8 18h6"/>', hand: '<path d="M7 11V5.5a1.2 1.2 0 012.4 0V10m0-5a1.2 1.2 0 012.4 0v5m0-4a1.2 1.2 0 012.4 0v6c0 4-2 7-5.500 7C7 19 5 17 4 14l-.5-2c-.3-1 .8-1.600 1.500-.8L7 13"/>', zoom: '<circle cx="9" cy="9" r="5.500"/><path d="M13 13l6 6M9 6.500v5M6.500 9h5"/>'
  };
  var TOOLS = [['select', 'تحديد (V)', 'v'], ['node', 'تحرير العقد (N)', 'n'], ['rect', 'مستطيل (R)', 'r'], ['ellipse', 'قطع/دائرة (E)', 'e'], ['polygon', 'مضلع (Y)', 'y'], ['star', 'نجمة (S)', 's'], ['line', 'خط مستقيم (L)', 'l'], ['pen', 'قلم بيزييه (B)', 'b'], ['pencil', 'قلم حر (F)', 'f'], ['knife', 'سكين: قص الأشكال (K)', 'k'], ['eyedrop', 'القطّارة: أخذ لون (I)', 'i'], ['text', 'نص (T)', 't'], ['hand', 'تحريك (H)', 'h'], ['zoom', 'تكبير (Z)', 'z']];
  function buildTools() {
    $('tools').innerHTML = TOOLS.map(function (t) { return '<button data-tool="' + t[0] + '" title="' + t[1] + '"><svg viewBox="0 0 22 22">' + ICONS[t[0]] + '</svg></button>'; }).join('');
  }
  $('tools').addEventListener('click', function (e) { var b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
  function setTool(t) {
    if (S.pen) penFinish(false);
    S.tool = t; S.nodeSel = [];
    if (t === 'node') enterNode();
    $('tools').querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.dataset.tool === t); });
    cv.style.cursor = ({ select: 'default', node: 'default', hand: 'grab', zoom: 'zoom-in', text: 'text' })[t] || 'crosshair';
    refreshAll();
  }
  function buildTbar() {
    var t = S.tool, h = '';
    if (t === 'rect') h = '<label>استدارة الزوايا</label><input type="number" id="tb-r" min="0" value="' + S.rectR + '">';
    if (t === 'polygon') h = '<label>عدد الأضلاع</label><input type="number" id="tb-n" min="3" max="60" value="' + S.polyN + '">';
    if (t === 'star') h = '<label>عدد الرؤوس</label><input type="number" id="tb-sn" min="3" max="60" value="' + S.starN + '"><label>العمق</label><input type="range" id="tb-sr" min="0.1" max="0.95" step="0.01" value="' + S.starRatio + '">';
    if (t === 'pen') h = '<span>انقر لإضافة عقدة، اسحب لإنشاء منحنى، انقر العقدة الأولى للإغلاق، Enter أو نقرتان أو زر يمين للإنهاء</span>';
    if (t === 'select') h = '<span style="color:var(--mut)">اسحب للتحريك • المقابض للتحجيم (Shift للنسبة) • الدائرة العلوية للتدوير • نقرتان على مسار لتحرير عقده</span>';
    if (t === 'node') h = [['del', 'حذف'], ['insert', 'إدراج عقدة'], ['line', 'إلى خط'], ['curve', 'إلى منحنى'], ['smooth', 'ناعمة'], ['cusp', 'حادة'], ['breakAt', 'قطع'], ['close', 'إغلاق/فتح']].map(function (a) { return '<button data-nop="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '<span style="color:var(--mut)">نقرتان على الخط تضيف عقدة • نقرتان على عقدة تبدّل ناعم/حاد</span>';
    if (t === 'text') h = '<span>انقر على الصفحة واكتب. النص العربي يتجه تلقائياً من اليمين لليسار.</span>';
    if (t === 'pencil') h = '<span>ارسم بحرية؛ يتم تنعيم الخط تلقائياً إلى منحنيات بيزييه</span>';
    $('tbar').innerHTML = h;
    var q = function (id, ev, fn) { var e = $(id); if (e) e.addEventListener(ev, fn); };
    q('tb-r', 'input', function (e) { S.rectR = +e.target.value; }); q('tb-n', 'input', function (e) { S.polyN = Math.max(3, +e.target.value); });
    q('tb-sn', 'input', function (e) { S.starN = Math.max(3, +e.target.value); }); q('tb-sr', 'input', function (e) { S.starRatio = +e.target.value; });
    $('tbar').querySelectorAll('[data-nop]').forEach(function (b) { b.addEventListener('click', function () { nodeOp(b.dataset.nop); }); });
  }

  // ---------- palette ----------
  var PAL = ['#000000', '#262626', '#4d4d4d', '#737373', '#999999', '#bfbfbf', '#e6e6e6', '#ffffff', '#7f0000', '#cc0000', '#ff0000', '#ff4d4d', '#ff8000', '#ffa500', '#ffcc00', '#ffff00', '#cccc00', '#99cc00', '#66cc00', '#00cc00', '#007f00', '#006644', '#00cc99', '#00ffff', '#00b3cc', '#0080ff', '#0000ff', '#0000a0', '#4b0082', '#7f00ff', '#cc00cc', '#ff00ff', '#ff66b2', '#ffc0cb', '#8b4513', '#c68642', '#e0b080', '#f5deb3', '#2fb8a6', '#4f8cff'];
  function buildPalette() {
    $('pal').innerHTML = '<i data-c="none" title="بلا لون" style="background:#fff;position:relative"><span style="position:absolute;inset:0;background:linear-gradient(135deg,transparent 45%,#e00 46%,#e00 54%,transparent 55%)"></span></i>' +
      PAL.map(function (c) { return '<i data-c="' + c + '" title="' + c + '" style="background:' + c + '"></i>'; }).join('');
  }
  $('pal').addEventListener('mousedown', function (e) {
    var i = e.target.closest('i'); if (!i) return; e.preventDefault();
    var c = i.dataset.c, stroke = e.shiftKey || e.button === 2 || S.palStroke;
    if (!S.sel.length) { if (stroke) S.style.stroke = c === 'none' ? null : { color: c, opacity: 1, width: 2, dash: '', cap: 'butt', join: 'miter' }; else S.style.fill = c === 'none' ? null : M.solid(c); toast('اللون الافتراضي للأشكال الجديدة'); return; }
    if (stroke) {
      if (c === 'none') { S.style.stroke = null; applyToSel(function (o) { if (o.type === 'path' || o.type === 'text') o.stroke = null; }); }
      else { applyToSel(function (o) { if (o.type === 'path' || o.type === 'text') { o.stroke = o.stroke || { color: c, opacity: 1, width: 2, dash: '', cap: 'butt', join: 'miter' }; o.stroke.color = c; delete o.stroke.type; } }); var cs = curStroke(); if (cs) S.style.stroke = clone(cs); }
    } else setFillSel(c === 'none' ? null : M.solid(c));
  });
  $('pal').addEventListener('contextmenu', function (e) { e.preventDefault(); var i = e.target.closest('i'); if (i) $('pal').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });

  // ---------- object operations ----------
  function topList(o) { var l = M.locate(S.doc, o.id); return l; }
  function reorder(kind) {
    var objs = selObjs(); if (!objs.length) return;
    objs.slice().sort(function (a, b) { var A = topList(a), B = topList(b); return kind === 'front' || kind === 'fwd' ? B.index - A.index : A.index - B.index; }).forEach(function (o) {
      var l = topList(o), L = l.list, i = l.index;
      if (kind === 'front') { L.splice(i, 1); L.push(o); }
      else if (kind === 'back') { L.splice(i, 1); L.unshift(o); }
      else if (kind === 'fwd' && i < L.length - 1) { L[i] = L[i + 1]; L[i + 1] = o; }
      else if (kind === 'bwd' && i > 0) { L[i] = L[i - 1]; L[i - 1] = o; }
    });
    commit();
  }
  function deleteSel() { selObjs().forEach(function (o) { removeObj(o.id); }); S.sel = []; commit(); }
  function copySel() { var o = selObjs(); if (!o.length) return false; S.clip = JSON.stringify(o); return true; }
  function pasteClip() {
    if (!S.clip) return; var arr = JSON.parse(S.clip), ids = [];
    arr.forEach(function (o) { (function re(x) { x.id = M.uid(S.doc); if (x.children) x.children.forEach(re); })(o); translateObj(o, 12, 12); addToLayer(o); ids.push(o.id); });
    S.clip = JSON.stringify(arr); S.sel = ids; commit();
  }
  function dupSel() { if (!copySel()) return; pasteClip(); }
  function groupSel() {
    var objs = selObjs(); if (objs.length < 2) return toast('حدد عنصرين على الأقل');
    var first = topList(objs[0]), layer = first.layer, idxs = [];
    objs.sort(function (a, b) { return topList(a).index - topList(b).index; });
    var kids = objs.filter(function (o) { return topList(o).list === layer.objs; });
    var at = Math.max.apply(null, kids.map(function (o) { return topList(o).index; }));
    var g = M.newObj(S.doc, 'group', { children: kids, fill: null });
    kids.forEach(function (o) { layer.objs.splice(layer.objs.indexOf(o), 1); });
    layer.objs.splice(Math.min(at - kids.length + 1, layer.objs.length), 0, g);
    S.sel = [g.id]; commit();
  }
  function ungroupSel() {
    var out = [];
    selObjs().forEach(function (o) {
      if (o.type !== 'group') { out.push(o.id); return; }
      var l = topList(o); o.children.forEach(function (c) { c.m = G.mul(o.m, c.m); if (o.opacity < 1 && c.opacity === 1) c.opacity = o.opacity; });
      l.list.splice.apply(l.list, [l.index, 1].concat(o.children)); o.children.forEach(function (c) { out.push(c.id); });
    });
    S.sel = out; commit();
  }
  function powerClip() {
    var objs = selObjs(); if (objs.length < 2) return toast('حدد المحتوى ثم الحاوية (أعلى مسار) معاً');
    objs.sort(function (a, b) { return topList(a).index - topList(b).index; });
    var cont = objs[objs.length - 1]; if (cont.type !== 'path') return toast('العنصر الأعلى يجب أن يكون مساراً (الحاوية)');
    var lc = topList(cont), kids = objs.slice(0, -1).filter(function (o) { return topList(o).list === lc.list; });
    if (!kids.length || lc.list !== lc.layer.objs) return toast('PowerClip يعمل على عناصر في مستوى الطبقة (فك التجميع أولاً)');
    var clipSubs = M.worldSubs(cont);
    var g = M.newObj(S.doc, 'group', { children: kids, fill: null, clip: clipSubs, name: 'PowerClip' });
    var at = lc.index; kids.forEach(function (o) { var i = lc.list.indexOf(o); lc.list.splice(i, 1); if (i < at) at--; });
    lc.list.splice(lc.list.indexOf(cont), 1, g); S.sel = [g.id]; commit(); toast('تم وضع المحتوى داخل الحاوية (PowerClip). فك التجميع لاستخراجه');
  }
  function hex2(c) { return '#' + c.map(function (v) { return ('0' + Math.max(0, Math.min(255, v)).toString(16)).slice(-2); }).join(''); }
  function traceDialog() {
    var im = selObjs().filter(function (o) { return o.type === 'image'; })[0]; if (!im) return toast('حدد صورة نقطية (Bitmap) أولاً');
    $('mbox').innerHTML = '<h3>تتبع الصورة إلى متجهات (Trace Bitmap)</h3>' +
      '<div class="row"><label>عدد الألوان</label><select id="tr-k"><option>2</option><option>3</option><option selected>4</option><option>6</option><option>8</option><option>12</option><option>16</option></select></div>' +
      '<div class="row"><label>النعومة</label><select id="tr-s"><option value="0">بدون</option><option value="1">خفيفة</option><option value="2" selected>متوسطة</option><option value="3">عالية</option></select> <label>تجاهل البقع (بكسل)</label><input type="number" id="tr-sp" value="6" min="0" style="width:55px"></div>' +
      '<div class="row"><label><input type="checkbox" id="tr-keep" checked> أبقِ الصورة الأصلية</label></div>' +
      '<div style="color:var(--mut);font-size:11px;margin:6px 0">يعمل جيداً مع الشعارات والرسوم ذات الألوان القليلة. الصور الفوتوغرافية تعطي نتائج تقريبية.</div>' +
      '<div class="btns" style="justify-content:flex-end"><button id="tr-ok" class="on">تتبع</button><button id="tr-no">إلغاء</button></div>';
    $('modal').style.display = 'flex';
    $('tr-no').onclick = function () { $('modal').style.display = 'none'; };
    $('tr-ok').onclick = function () {
      var k = +$('tr-k').value, sm = +$('tr-s').value, minA = +$('tr-sp').value, keep = $('tr-keep').checked; $('modal').style.display = 'none';
      toast('جارٍ التتبع…');
      var img = new Image();
      img.onload = function () {
        var mx = 700, sc = Math.min(1, mx / Math.max(img.naturalWidth, img.naturalHeight)), W = Math.max(1, Math.round(img.naturalWidth * sc)), H = Math.max(1, Math.round(img.naturalHeight * sc));
        var c = document.createElement('canvas'); c.width = W; c.height = H; var cx = c.getContext('2d'); cx.drawImage(img, 0, 0, W, H);
        var px = cx.getImageData(0, 0, W, H).data, q = VX.trace.quantize(px, W, H, k), cnt = q.palette.map(function () { return 0; });
        for (var i = 0; i < q.labels.length; i++) if (q.labels[i] !== 255) cnt[q.labels[i]]++;
        var order = q.palette.map(function (_, i) { return i; }).sort(function (a, b) { return cnt[b] - cnt[a]; }), kids = [], fx = im.w / W, fy = im.h / H;
        order.forEach(function (ci, rank) {
          var mask = new Uint8Array(W * H); for (var j = 0; j < mask.length; j++) mask[j] = (rank === 0 ? q.labels[j] !== 255 : q.labels[j] === ci) ? 1 : 0;
          var loops = VX.trace.maskLoops(mask, W, H).filter(function (l) { return Math.abs(VX.trace.area(l)) >= minA; });
          if (!loops.length) return;
          var subs = loops.map(function (l) {
            var sl = VX.trace.smooth(l, sm).map(function (p) { return [im.x + p[0] * fx, im.y + p[1] * fy]; });
            return G.refitLoop(sl, 0.35 * Math.max(fx, fy) + 0.1);
          });
          var n = M.newObj(S.doc, 'path', { subs: subs, m: clone(im.m), fill: M.solid(hex2(q.palette[ci])), stroke: null, fillRule: 'evenodd', name: 'تتبع ' + (rank + 1) }); kids.push(n);
        });
        if (!kids.length) return toast('لم يتم العثور على أشكال');
        var g = M.newObj(S.doc, 'group', { children: kids, fill: null, name: 'نتيجة التتبع (' + kids.length + ' لون)' });
        var l = topList(im); l.list.splice(l.index + 1, 0, g); if (!keep) removeObj(im.id); S.sel = [g.id]; commit(); toast('تم التتبع: ' + kids.length + ' طبقات لونية');
      };
      img.onerror = function () { toast('تعذّر قراءة الصورة'); }; img.src = im.href;
    };
  }
  function stepRepeat() {
    var objs = selObjs(); if (!objs.length) return toast('حدد عنصراً أولاً');
    var u = S.unit;
    $('mbox').innerHTML = '<h3>تكرار وتحويل (Step & Repeat)</h3>' +
      '<div class="row"><label>عدد النسخ</label><input type="number" id="sr-n" value="5" min="1" max="500" style="width:60px"> <label>الصفوف</label><input type="number" id="sr-rows" value="1" min="1" max="100" style="width:50px"></div>' +
      '<div class="row"><label>الإزاحة أفقياً (' + u + ')</label><input type="number" id="sr-dx" value="10" step="any" style="width:70px"> <label>عمودياً</label><input type="number" id="sr-dy" value="0" step="any" style="width:70px"></div>' +
      '<div class="row"><label>تدوير لكل نسخة °</label><input type="number" id="sr-rot" value="0" step="any" style="width:60px"> <label>تكبير لكل نسخة ×</label><input type="number" id="sr-sc" value="1" step="0.01" style="width:60px"></div>' +
      '<div class="btns" style="justify-content:flex-end"><button id="sr-ok" class="on">تطبيق</button><button id="sr-no">إلغاء</button></div>';
    $('modal').style.display = 'flex'; $('sr-no').onclick = function () { $('modal').style.display = 'none'; };
    $('sr-ok').onclick = function () {
      var n = Math.min(500, +$('sr-n').value || 1), rows = Math.max(1, +$('sr-rows').value || 1), dx = (+$('sr-dx').value || 0) * UF[u], dy = (+$('sr-dy').value || 0) * UF[u], rot = +$('sr-rot').value || 0, sc = +$('sr-sc').value || 1;
      $('modal').style.display = 'none';
      var b = selBBox(), cx = b.x + b.w / 2, cy = b.y + b.h / 2, out = [];
      for (var r = 0; r < rows; r++) for (var i = 0; i < n; i++) {
        if (!r && !i) continue;
        var k = i, t = G.mul(G.translate(dx * i, dy * r + (rows === 1 ? dy * i : 0)), G.mul(G.translate(cx, cy), G.mul(G.rotate(rot * k), G.mul(G.scale(Math.pow(sc, k), Math.pow(sc, k)), G.translate(-cx, -cy)))));
        objs.forEach(function (o) { var c = M.cloneObj(S.doc, o); c.m = G.mul(t, c.m); var l = topList(o); l.list.splice(l.list.indexOf(o) + 1, 0, c); out.push(c.id); });
      }
      S.sel = out.concat(S.sel); commit(); toast('تم إنشاء ' + out.length / objs.length + ' نسخة');
    };
  }
  function knifeCut(a, b) {
    var targets = S.sel.length ? selObjs().filter(function (o) { return o.type === 'path'; }) : M.allObjs(S.doc).filter(function (o) { return o.type === 'path' && !o.hidden; });
    var dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = -dy / L * 0.01, ny = dx / L * 0.01, ex = dx / L * 0.001, ey = dy / L * 0.001;
    var quad = [[a[0] - ex + nx, a[1] - ey + ny], [b[0] + ex + nx, b[1] + ey + ny], [b[0] + ex - nx, b[1] + ey - ny], [a[0] - ex - nx, a[1] - ey - ny]];
    var out = [], cut = 0;
    targets.forEach(function (o) {
      if (o.subs.some(function (s) { return !s.closed; })) return;
      var polys = pathPolysWorld(o); if (!polys.length) return;
      var res = B.boolOp(polys, [quad], 'subtract');
      if (!res.length || res.length === polys.length) return;
      // group loops into pieces: a loop at even containment depth is an outline, odd depth a hole of its smallest container
      var depth = res.map(function (l, i) { var d = 0; res.forEach(function (m, j) { if (i !== j && B.inside([m], l[0][0], l[0][1]) && Math.abs(B.area(m)) > Math.abs(B.area(l))) d++; }); return d; });
      var pieces = [];
      res.forEach(function (l, i) { if (depth[i] % 2 === 0) pieces.push({ outer: l, holes: [] }); });
      res.forEach(function (l, i) { if (depth[i] % 2 === 1) { var best = null; pieces.forEach(function (pc) { if (B.inside([pc.outer], l[0][0], l[0][1]) && (!best || Math.abs(B.area(pc.outer)) < Math.abs(B.area(best.outer)))) best = pc; }); if (best) best.holes.push(l); } });
      if (pieces.length < 2) return;
      var l = topList(o), objs = pieces.map(function (pc) {
        return M.newObj(S.doc, 'path', { subs: [pc.outer].concat(pc.holes).map(function (q) { return G.refitLoop(q, 0.3); }), fill: clone(o.fill), stroke: clone(o.stroke), fillRule: 'evenodd', opacity: o.opacity });
      });
      l.list.splice.apply(l.list, [l.index, 1].concat(objs)); objs.forEach(function (x) { out.push(x.id); }); cut++;
    });
    if (!cut) { toast('السكين: لم يقطع الخط أي شكل مغلق'); refreshAll(); return; }
    S.sel = out; commit(); toast('تم القص إلى ' + out.length + ' قطعة');
  }
  function lerpColor(a, b, t) {
    var A = M.parseColor(a) || { color: '#000000' }, Bc = M.parseColor(b) || { color: '#000000' };
    function c(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
    var x = c(A.color), y = c(Bc.color); return hex2([0, 1, 2].map(function (i) { return Math.round(x[i] + (y[i] - x[i]) * t); }));
  }
  function resample(sub, n) {
    var pts = G.flatten([sub], 0.2)[0].pts.slice(); if (sub.closed) pts.push(pts[0]);
    var cum = [0], i; for (i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    var tot = cum[cum.length - 1] || 1, out = [], j = 1, cnt = sub.closed ? n : n; 
    for (i = 0; i < cnt; i++) { var d = tot * i / (sub.closed ? n : n - 1); while (j < cum.length - 1 && cum[j] < d) j++; var u = (d - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1); out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * u, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * u]); }
    return out;
  }
  function blendDialog() {
    var ps = paths(); if (ps.length !== 2) return toast('حدد مسارين بالضبط (البداية والنهاية)');
    $('mbox').innerHTML = '<h3>تمازج (Blend) بين شكلين</h3><div class="row"><label>عدد الخطوات</label><input type="number" id="bl-n" value="6" min="1" max="100" style="width:60px"></div><div class="btns" style="justify-content:flex-end"><button id="bl-ok" class="on">تطبيق</button><button id="bl-no">إلغاء</button></div>';
    $('modal').style.display = 'flex'; $('bl-no').onclick = function () { $('modal').style.display = 'none'; };
    $('bl-ok').onclick = function () {
      var n = Math.min(100, Math.max(1, +$('bl-n').value || 1)); $('modal').style.display = 'none';
      ps.sort(function (a, b) { return topList(a).index - topList(b).index; });
      var A = ps[0], Bo = ps[1], sa = M.worldSubs(A)[0], sb = M.worldSubs(Bo)[0], closed = sa.closed && sb.closed, N = 96;
      var ra = resample(sa, N), rb = resample(sb, N), kids = [];
      var ca = A.fill && A.fill.type === 'solid' ? A.fill.color : null, cb = Bo.fill && Bo.fill.type === 'solid' ? Bo.fill.color : null;
      for (var i = 1; i <= n; i++) {
        var t = i / (n + 1), pts = ra.map(function (q, k) { return [q[0] + (rb[k][0] - q[0]) * t, q[1] + (rb[k][1] - q[1]) * t]; });
        var sub = closed ? G.refitLoop(pts, 0.4) : G.smoothSubpath(pts, false);
        var o = M.newObj(S.doc, 'path', { subs: [sub], fill: ca && cb ? M.solid(lerpColor(ca, cb, t), (A.fill.opacity === undefined ? 1 : A.fill.opacity) * (1 - t) + (Bo.fill.opacity === undefined ? 1 : Bo.fill.opacity) * t) : clone(A.fill), stroke: A.stroke && Bo.stroke ? { color: lerpColor(A.stroke.color, Bo.stroke.color, t), opacity: 1, width: A.stroke.width + (Bo.stroke.width - A.stroke.width) * t, dash: '', cap: 'butt', join: 'miter' } : clone(A.stroke), fillRule: 'evenodd' });
        kids.push(o);
      }
      var la = topList(A), g = M.newObj(S.doc, 'group', { children: kids, fill: null, name: 'تمازج (' + n + ')' });
      la.list.splice(la.index + 1, 0, g); S.sel = [A.id, g.id, Bo.id]; commit(); toast('تم إنشاء ' + n + ' خطوات تمازج (قابلة للفك بـ فك التجميع)');
    };
  }
  function paths() { return selObjs().filter(function (o) { return o.type === 'path'; }); }
  function combineSel() {
    var ps = paths(); if (ps.length < 2) return toast('حدد مسارين على الأقل');
    ps.sort(function (a, b) { return topList(a).index - topList(b).index; });
    var base = ps[0], subs = [];
    ps.forEach(function (o) { subs = subs.concat(M.worldSubs(o)); });
    var l = topList(base), n = M.newObj(S.doc, 'path', { subs: subs, fill: clone(base.fill), stroke: clone(base.stroke), fillRule: 'evenodd', opacity: base.opacity });
    ps.forEach(function (o) { removeObj(o.id); }); var l2 = M.locate(S.doc, base.id);
    l.layer.objs.splice(Math.min(l.index, l.layer.objs.length), 0, n); S.sel = [n.id]; commit();
  }
  function breakApart() {
    var out = [];
    paths().forEach(function (o) {
      var l = topList(o), subs = M.worldSubs(o); if (subs.length < 2) { out.push(o.id); return; }
      var objs = subs.map(function (s) { return M.newObj(S.doc, 'path', { subs: [s], fill: clone(o.fill), stroke: clone(o.stroke), opacity: o.opacity }); });
      l.list.splice.apply(l.list, [l.index, 1].concat(objs)); objs.forEach(function (x) { out.push(x.id); });
    });
    S.sel = out; commit();
  }
  function pathPolysWorld(o, tol) { return G.flatten(M.worldSubs(o), tol || 0.15).filter(function (s) { return s.pts.length > 2; }).map(function (s) { return s.pts; }); }
  function offsetDialog() {
    var ps = paths(); if (!ps.length) return toast('حدد مساراً (حوّل النص والأشكال إلى منحنيات أولاً)');
    var u = S.unit;
    $('mbox').innerHTML = '<h3>إزاحة المسار (توسيع / تقليص)</h3><div class="row"><label>المسافة (' + u + ')، موجب = توسيع، سالب = تقليص</label><input type="number" id="of-d" value="2" step="any" style="width:80px"></div>' +
      '<div class="row"><label>الزوايا</label><select id="of-j"><option value="round">مستديرة</option><option value="miter">حادة (Miter)</option><option value="bevel">مشطوفة</option></select> <label><input type="checkbox" id="of-keep" checked> أبقِ الأصل</label></div>' +
      '<div class="btns" style="justify-content:flex-end"><button id="of-ok" class="on">تطبيق</button><button id="of-no">إلغاء</button></div>';
    $('modal').style.display = 'flex';
    $('of-no').onclick = function () { $('modal').style.display = 'none'; };
    $('of-ok').onclick = function () {
      var d = (+$('of-d').value || 0) * UF[u], j = $('of-j').value, keep = $('of-keep').checked; $('modal').style.display = 'none';
      if (!d) return; var out = [];
      ps.forEach(function (o) {
        var res = VX.offset.offset(pathPolysWorld(o), d, { join: j });
        if (!res.length) return;
        var n = M.newObj(S.doc, 'path', { subs: res.map(function (l) { return G.refitLoop(l, 0.3); }), fill: clone(o.fill), stroke: clone(o.stroke), fillRule: 'evenodd', opacity: o.opacity });
        var l = topList(o); l.list.splice(l.index + 1, 0, n); out.push(n.id);
        if (!keep) removeObj(o.id);
      });
      S.sel = out; if (!out.length) toast('النتيجة فارغة'); commit();
    };
  }
  function strokeToPath() {
    var ps = paths().filter(function (o) { return o.stroke && o.stroke.width > 0; }); if (!ps.length) return toast('حدد مساراً له حد (Stroke)');
    var out = [];
    ps.forEach(function (o) {
      var m = o.m, sc = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1, st = o.stroke, w = st.width * sc;
      var lines = G.flatten(M.worldSubs(o), 0.15).filter(function (s) { return s.pts.length > 1; });
      var pat = String(st.dash || '').split(/[\s,]+/).map(Number).filter(function (v) { return v > 0; }).map(function (v) { return v * sc; });
      if (pat.length) { if (pat.length % 2) pat = pat.concat(pat); var dl = []; lines.forEach(function (s) { VX.offset.dashPolyline(s.pts, s.closed, pat).forEach(function (q) { dl.push({ pts: q, closed: false }); }); }); lines = dl; }
      var res = VX.offset.strokeOutline(lines, w, { join: st.join || 'miter', cap: st.cap || 'butt' });
      if (!res.length) return;
      var f = st.color ? M.solid(st.color, st.opacity) : M.solid('#000000');
      var n = M.newObj(S.doc, 'path', { subs: res.map(function (l) { return G.refitLoop(l, 0.3); }), fill: f, stroke: null, fillRule: 'evenodd', opacity: o.opacity });
      var l = topList(o);
      if (o.fill && o.fill.type !== 'none') { o.stroke = null; l.list.splice(l.index + 1, 0, n); } else { l.list.splice(l.index, 1, n); }
      out.push(n.id);
    });
    S.sel = out; commit(); toast('تم تحويل الحد إلى مسار');
  }
  function toPolys(o) { return G.flatten(M.worldSubs(o), 0.15).filter(function (s) { return s.pts.length > 2; }).map(function (s) { return s.pts; }); }
  function boolean(op) {
    var ps = paths(); if (ps.length < 2) return toast('حدد مسارين (أو أكثر) لعملية المسار');
    if (selObjs().length !== ps.length) toast('المجموعات والنصوص تُتجاهل: فك التجميع أو حوّل إلى منحنيات أولاً');
    ps.sort(function (a, b) { return topList(a).index - topList(b).index; });
    var res = toPolys(ps[0]);
    for (var i = 1; i < ps.length; i++) res = B.boolOp(res, toPolys(ps[i]), op);
    var base = ps[0], l = topList(base);
    if (!res.length) { ps.forEach(function (o) { removeObj(o.id); }); S.sel = []; toast('النتيجة فارغة'); return commit(); }
    var n = M.newObj(S.doc, 'path', { subs: res.map(function (l) { return G.refitLoop(l, 0.3); }), fill: clone(base.fill), stroke: clone(base.stroke), fillRule: 'evenodd', opacity: base.opacity });
    ps.forEach(function (o) { removeObj(o.id); });
    l.layer.objs.splice(Math.min(l.index, l.layer.objs.length), 0, n); S.sel = [n.id]; commit();
  }
  async function textObjToPath(doc, o, keepId) {
    var pr = o.pathRef ? M.findObj(doc, o.pathRef) : null, ws = null;
    if (pr && pr.type === 'path') { ws = M.worldSubs(pr); if (o.reverse) ws = M.reverseSubs(ws); }
    var subs = await VX.TextPath.textToSubs(o, ws);
    var n = M.newObj(doc, 'path', { subs: subs, m: clone(o.m), fill: clone(o.fill), stroke: clone(o.stroke), opacity: o.opacity, name: 'نص: ' + String(o.text).slice(0, 14), fillRule: 'nonzero' });
    if (o.hidden) n.hidden = true;
    if (keepId) n.id = o.id;
    return n;
  }
  // replace text objects by outline paths; pred(o, inSelectedGroup) decides; returns count
  async function textsToPaths(doc, pred, keepId) {
    var n = 0, map = {};
    async function walk(list, ins) {
      for (var i = 0; i < list.length; i++) {
        var o = list[i], sel = ins || (pred.set ? pred.set[o.id] : true);
        if (o.type === 'text' && sel) { var np = await textObjToPath(doc, o, keepId); map[o.id] = np.id; list[i] = np; n++; }
        else if (o.children) await walk(o.children, sel);
      }
    }
    for (var k = 0; k < doc.layers.length; k++) await walk(doc.layers[k].objs, false);
    return { n: n, map: map };
  }
  async function toCurves() {
    var n = 0; selObjs().forEach(function (o) { eachLeaf(o, function (l) { if (l.type === 'path') { delete l.shape; n++; } }); });
    var set = {}; S.sel.forEach(function (id) { set[id] = true; });
    var hasText = selObjs().some(function (o) { var f = false; eachLeaf(o, function (l) { if (l.type === 'text') f = true; }); return f; });
    if (hasText) {
      toast('جارٍ تحويل النص إلى منحنيات…');
      try {
        var r = await textsToPaths(S.doc, { set: set }, false);
        S.sel = S.sel.map(function (id) { return r.map[id] || id; }); n += r.n;
      } catch (e) { toast('تعذّر تحويل النص: ' + e.message, 5000); return; }
    }
    if (!n) toast('لا شيء لتحويله'); else { commit(); toast('تم التحويل إلى منحنيات'); }
  }
  function transformSel(m) {
    var b = selBBox(); if (!b) return; var cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    var t = G.mul(G.translate(cx, cy), G.mul(m, G.translate(-cx, -cy)));
    selObjs().forEach(function (o) { o.m = G.mul(t, o.m); }); commit();
  }
  function attachText() {
    var o = selObjs(), t = o.filter(function (x) { return x.type === 'text'; })[0], p = o.filter(function (x) { return x.type === 'path'; })[0];
    if (!t || !p) return toast('حدد نصاً ومساراً معاً');
    t.pathRef = p.id; t.m = G.ID(); t.offset = 0; t.align = 'left'; commit();
  }
  function detachText() { selObjs().forEach(function (o) { if (o.type === 'text') { delete o.pathRef; } }); commit(); }

  // ---------- file operations ----------
  function download(name, blob) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function pickFile(accept, cb, asText) {
    var fi = $('filein'); fi.accept = accept; fi.value = '';
    fi.onchange = function () { var f = fi.files[0]; if (!f) return; var r = new FileReader(); r.onload = function () { cb(r.result, f); }; asText ? r.readAsText(f) : r.readAsDataURL(f); };
    fi.click();
  }
  function newDoc() {
    if (S.doc.layers.some(function (l) { return l.objs.length; }) && !confirm('إنشاء مستند جديد؟ سيتم تجاهل التغييرات غير المحفوظة.')) return;
    S.doc = M.newDoc(); S.sel = []; S.layer = null; S.undo = []; S.redo = []; commit(); zoomFit();
  }
  function saveProject() { download('vectra-project.vectra', new Blob([JSON.stringify(S.doc)], { type: 'application/json' })); toast('تم حفظ المشروع'); }
  function openProject() {
    pickFile('.vectra,.json,application/json', function (txt) {
      try {
        var d = JSON.parse(txt); if (!d.layers || !d.page) throw new Error('bad');
        S.doc = d; S.sel = []; S.layer = null; S.undo = []; S.redo = []; commit(); zoomFit(); toast('تم فتح المشروع');
      } catch (e) { toast('ملف مشروع غير صالح'); }
    }, true);
  }
  function importSvg() {
    pickFile('.svg,image/svg+xml', function (txt) {
      try {
        var empty = !S.doc.layers.some(function (l) { return l.objs.length; });
        var r = IO.importSVG(S.doc, txt);
        if (empty) { S.doc.page.w = r.page.w; S.doc.page.h = r.page.h; }
        var ids = []; r.objs.forEach(function (o) { addToLayer(o); ids.push(o.id); });
        S.sel = ids; commit(); if (empty) zoomFit();
        toast('تم استيراد ' + r.objs.length + ' عنصر' + (r.warnings.length ? ' (غير مدعوم وتم تجاهله: ' + r.warnings.join('، ') + ')' : ''), 5000);
      } catch (e) { toast('تعذر قراءة ملف SVG'); }
    }, true);
  }
  function importImg() {
    pickFile('image/png,image/jpeg,image/webp,image/gif', function (url) {
      var im = new Image(); im.onload = function () {
        var s = Math.min(1, (S.doc.page.w * 0.8) / im.width, (S.doc.page.h * 0.8) / im.height);
        var o = M.newObj(S.doc, 'image', { x: 20, y: 20, w: im.width * s, h: im.height * s, href: url, fill: null });
        addToLayer(o); S.sel = [o.id]; commit();
      }; im.src = url;
    }, false);
  }
  function svgToImage(svg, w, h, cb) {
    var im = new Image();
    im.onload = function () { cb(im); };
    im.onerror = function () { toast('فشل التصدير'); };
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function rasterize(scale, transparent, cb) {
    var p = S.doc.page, svg = M.exportSVG(S.doc, { noBg: transparent });
    svgToImage(svg, p.w, p.h, function (im) {
      var c = document.createElement('canvas'); c.width = Math.round(p.w * scale); c.height = Math.round(p.h * scale);
      var ctx = c.getContext('2d');
      if (!transparent) { ctx.fillStyle = S.doc.page.bg || '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
      // fonts may be decoded lazily: draw twice
      ctx.drawImage(im, 0, 0, c.width, c.height);
      setTimeout(function () { ctx.clearRect(0, 0, c.width, c.height); if (!transparent) { ctx.fillStyle = S.doc.page.bg || '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); } ctx.drawImage(im, 0, 0, c.width, c.height); cb(c); }, 120);
    });
  }
  VX.rasterize = rasterize;

  // ---------- vector PDF: paths are vector, text and images are embedded as high-res bitmaps with alpha ----------
  function deflate(u8) {
    var cs = new CompressionStream('deflate'), w = cs.writable.getWriter(); w.write(u8); w.close();
    return new Response(cs.readable).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function rasterObject(id, scale, cb) {
    var p = S.doc.page, svg = M.exportSVG(S.doc, { noBg: true, only: id });
    svgToImage(svg, p.w, p.h, function (im) {
      var sc = Math.min(scale, 8000 / Math.max(p.w, p.h)), c = document.createElement('canvas'); c.width = Math.round(p.w * sc); c.height = Math.round(p.h * sc);
      var ctx = c.getContext('2d');
      setTimeout(function () {
        ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(im, 0, 0, c.width, c.height);
        var d = ctx.getImageData(0, 0, c.width, c.height).data, x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
        for (var y = 0; y < c.height; y++) for (var x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 < 0) return cb(null);
        var w = x1 - x0 + 1, h = y1 - y0 + 1, rgbA = new Uint8Array(w * h * 3), al = new Uint8Array(w * h);
        for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) { var i = ((y0 + yy) * c.width + x0 + xx) * 4, j = yy * w + xx; rgbA[j * 3] = d[i]; rgbA[j * 3 + 1] = d[i + 1]; rgbA[j * 3 + 2] = d[i + 2]; al[j] = d[i + 3]; }
        deflate(rgbA).then(function (rz) { return deflate(al).then(function (az) { cb({ x: x0 / sc, y: y0 / sc, w: w / sc, h: h / sc, pw: w, ph: h, rgbZ: rz, alphaZ: az }); }); });
      }, 80);
    });
  }
  function buildVectorPDF(cb, opts) {
    opts = opts || {};
    var doc = S.doc;
    var hasT = M.allObjs(S.doc).some(function (o) { var f = false; eachLeaf(o, function (l) { if (l.type === 'text') f = true; }); return f; });
    if (!hasT) return buildVectorPDF2(cb, opts, doc);
    var d2 = clone(S.doc);
    textsToPaths(d2, {}, true).then(function () { buildVectorPDF2(cb, opts, d2); }, function () { buildVectorPDF2(cb, opts, doc); });
  }
  function buildVectorPDF2(cb, opts, doc) {
    var ids = [];
    (function walk(list) { list.forEach(function (o) { if (o.hidden) return; if (o.type === 'text' || o.type === 'image' || (o.fx && (o.fx.blur || o.fx.shadow))) ids.push(o.id); else if (o.children) walk(o.children); }); })(doc.layers.filter(function (l) { return l.visible; }).reduce(function (a, l) { return a.concat(l.objs); }, []));
    var rasters = {}, i = 0;
    (function next() {
      if (i >= ids.length) return cb(IO.buildPDF(doc, { rasters: rasters, bleed: opts.bleed || 0, marks: !!opts.marks }));
      var id = ids[i++]; rasterObject(id, 3, function (r) { if (r) rasters[id] = r; next(); });
    })();
  }
  VX.buildVectorPDF = buildVectorPDF;

  // ---------- printing (system print dialog) ----------
  var PAPERS = { page: null, A5: [148, 210], A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189], Letter: [215.9, 279.4], Legal: [215.9, 355.6], Tabloid: [279.4, 431.8] };
  function printPrepare(o) {
    var mm = 96 / 25.4, p = S.doc.page, bl = Math.max(0, o.bleed || 0) * mm, MG = o.marks ? bl + 10 * mm : bl;
    var aw = p.w + 2 * MG, ah = p.h + 2 * MG, sw, sh, paper = PAPERS[o.paper];
    if (!paper) { sw = aw; sh = ah; } else { sw = paper[0] * mm; sh = paper[1] * mm; }
    var land = o.orient === 'landscape' || (o.orient === 'auto' && paper && aw > ah);
    if (paper && land !== (sw > sh)) { var t = sw; sw = sh; sh = t; }
    var sc = o.scale === 'fit' ? Math.min(sw / aw, sh / ah) : (o.scale === '100' ? 1 : (+o.pct || 100) / 100);
    var r = M.renderContent(S.doc), css = '', W = p.w, H = p.h;
    var bgr = p.bg ? '<rect x="' + -bl + '" y="' + -bl + '" width="' + (W + 2 * bl) + '" height="' + (H + 2 * bl) + '" fill="' + p.bg + '"/>' : '';
    var marks = '';
    if (o.marks) {
      var gap = bl + 2 * mm, len = 5 * mm;
      [0, W].forEach(function (x) { [0, H].forEach(function (y) { var sx = x === 0 ? -1 : 1, sy = y === 0 ? -1 : 1;
        marks += '<path d="M' + (x + sx * gap) + ' ' + y + 'H' + (x + sx * (gap + len)) + 'M' + x + ' ' + (y + sy * gap) + 'V' + (y + sy * (gap + len)) + '" stroke="#000" stroke-width="0.35" fill="none"/>'; }); });
    }
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (aw * sc) + '" height="' + (ah * sc) + '" viewBox="' + -MG + ' ' + -MG + ' ' + aw + ' ' + ah + '"><defs>' + r.defs + '<clipPath id="pclip"><rect x="' + -bl + '" y="' + -bl + '" width="' + (W + 2 * bl) + '" height="' + (H + 2 * bl) + '"/></clipPath></defs>' + '<g clip-path="url(#pclip)">' + bgr + r.body + '</g>' + marks + '</svg>';
    var root = $('printroot'); if (!root) { root = document.createElement('div'); root.id = 'printroot'; document.body.appendChild(root); }
    var tilesN = 1;
    if (o.tile && paper) {
      var ov = Math.max(0, +o.overlap || 0) * mm, tsc = o.scale === 'fit' ? 1 : sc, tw = aw * tsc, th = ah * tsc, stx = Math.max(10, sw - ov), sty = Math.max(10, sh - ov);
      var nc = Math.max(1, Math.ceil((tw - ov) / stx - 1e-6)), nr = Math.max(1, Math.ceil((th - ov) / sty - 1e-6)), pages = '';
      for (var ry = 0; ry < nr; ry++) for (var cx = 0; cx < nc; cx++) {
        var vx = -MG + cx * stx / tsc, vy = -MG + ry * sty / tsc;
        pages += '<div class="pg"><svg xmlns="http://www.w3.org/2000/svg" width="' + sw + '" height="' + sh + '" viewBox="' + vx + ' ' + vy + ' ' + (sw / tsc) + ' ' + (sh / tsc) + '"><defs>' + r.defs + '<clipPath id="pclip"><rect x="' + -bl + '" y="' + -bl + '" width="' + (W + 2 * bl) + '" height="' + (H + 2 * bl) + '"/></clipPath></defs><g clip-path="url(#pclip)">' + bgr + r.body + '</g>' + marks +
          '<g font-family="Cairo, Arial" font-size="' + (9 / tsc) + '" fill="#000"><text x="' + (vx + 4 / tsc) + '" y="' + (vy + 11 / tsc) + '">' + (ry + 1) + '-' + (cx + 1) + ' / ' + nr + '×' + nc + '</text></g></svg></div>';
      }
      root.innerHTML = pages; tilesN = nr * nc; sc = tsc;
      var ps2 = $('pagestyle'); if (!ps2) { ps2 = document.createElement('style'); ps2.id = 'pagestyle'; document.head.appendChild(ps2); }
      ps2.textContent = '@page{size:' + (sw / mm).toFixed(2) + 'mm ' + (sh / mm).toFixed(2) + 'mm;margin:0}';
      return { sheetMM: [sw / mm, sh / mm], scale: sc, tiles: tilesN, cols: nc, rows: nr };
    }
    root.innerHTML = svg;
    var ps = $('pagestyle'); if (!ps) { ps = document.createElement('style'); ps.id = 'pagestyle'; document.head.appendChild(ps); }
    ps.textContent = '@page{size:' + (sw / mm).toFixed(2) + 'mm ' + (sh / mm).toFixed(2) + 'mm;margin:0}';
    return { sheetMM: [sw / mm, sh / mm], scale: sc };
  }
  VX.printPrepare = printPrepare;
  function printDialog() {
    var mb = $('mbox');
    mb.innerHTML = '<h3>طباعة</h3>' +
      '<div class="row"><label>الورق</label><select id="pr-paper"><option value="page">حجم الصفحة نفسه (' + Math.round(S.doc.page.w * 25.4 / 96) + '×' + Math.round(S.doc.page.h * 25.4 / 96) + ' مم)</option>' + Object.keys(PAPERS).filter(function (k) { return k !== 'page'; }).map(function (k) { return '<option value="' + k + '"' + (k === 'A4' ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select> <select id="pr-or"><option value="auto">تلقائي</option><option value="portrait">طولي</option><option value="landscape">عرضي</option></select></div>' +
      '<div class="row"><label>المقياس</label><select id="pr-sc"><option value="fit">ملاءمة الورقة</option><option value="100">100% (الحجم الحقيقي)</option><option value="pct">نسبة مخصصة</option></select> <input type="number" id="pr-pct" value="100" min="1" max="1000" style="width:60px">%</div>' +
      '<div class="row"><label>للمطبعة</label><label>Bleed مم</label><input type="number" id="pr-bleed" value="0" min="0" max="20" step="0.5"> <label><input type="checkbox" id="pr-marks"> علامات القص</label></div>' +
      '<div class="row"><label>ملصق كبير</label><label><input type="checkbox" id="pr-tile"> قسّم إلى صفحات (Poster tiling)</label> <label>تداخل مم</label><input type="number" id="pr-ov" value="10" min="0" max="50" style="width:55px"> <small>(المقياس: 100% أو نسبة مخصصة)</small></div>' +
      '<div style="color:var(--mut);font-size:11px;margin:6px 0">تُفتح نافذة الطباعة الخاصة بالنظام: اختر الطابعة، واجعل الهوامش «بدون» والمقياس 100% في نافذة النظام. للوحات الكبيرة والبلوتر استخدم تصدير PDF بحجم الصفحة الحقيقي.</div>' +
      '<div class="btns" style="justify-content:flex-end"><button id="pr-go" class="on">طباعة</button><button id="pr-cancel">إلغاء</button></div>';
    $('modal').style.display = 'flex';
    $('pr-cancel').onclick = function () { $('modal').style.display = 'none'; };
    $('pr-go').onclick = function () {
      var o = { paper: $('pr-paper').value, orient: $('pr-or').value, scale: $('pr-sc').value === 'pct' ? 'pct' : $('pr-sc').value, pct: $('pr-pct').value, bleed: +$('pr-bleed').value, marks: $('pr-marks').checked, tile: $('pr-tile').checked, overlap: $('pr-ov').value };
      $('modal').style.display = 'none'; printPrepare(o);
      var clean = function () { var r = $('printroot'); if (r) r.innerHTML = ''; window.removeEventListener('afterprint', clean); };
      window.addEventListener('afterprint', clean); setTimeout(function () { window.print(); }, 150);
    };
  }
  function exportDialog() {
    var mb = $('mbox');
    mb.innerHTML = '<h3>تصدير</h3>' +
      '<div class="row"><label>الصيغة</label><select id="ex-fmt"><option value="svg">SVG (متجه، الخطوط مضمّنة)</option><option value="png">PNG</option><option value="pdf">PDF (متجه، جاهز للمطبعة)</option><option value="dxf">DXF للقص (AutoCAD / ماكينات القص)</option><option value="hpgl">HPGL للقص (Plotter)</option><option value="cutsvg">SVG خطوط قص (حمراء بسماكة 0.1مم)</option></select></div>' +
      '<div class="row" id="ex-sc"><label>الدقة</label><select id="ex-scale"><option value="1">×1</option><option value="2" selected>×2</option><option value="3">×3</option><option value="4">×4</option></select> <label><input type="checkbox" id="ex-tr"> خلفية شفافة (PNG)</label></div>' +
      '<div class="row" id="ex-pr"><label>للطباعة</label><label>الهامش (Bleed) مم</label><input type="number" id="ex-bleed" min="0" max="20" step="0.5" value="0"> <label><input type="checkbox" id="ex-marks"> علامات القص (PDF)</label></div>' +
      '<div style="color:var(--mut);font-size:11px;margin:6px 0">حجم الصفحة: ' + S.doc.page.w + '×' + S.doc.page.h + ' بكسل. PDF: الأشكال والتدرجات والنصوص متجهة (النص يُحوَّل إلى منحنيات)؛ الصور فقط تُضمَّن كصور.</div>' +
      '<div class="btns" style="justify-content:flex-end"><button id="ex-go" class="on">تصدير</button><button id="ex-cancel">إلغاء</button></div>';
    $('modal').style.display = 'flex';
    $('ex-cancel').onclick = function () { $('modal').style.display = 'none'; };
    $('ex-go').onclick = function () {
      var fmt = $('ex-fmt').value, sc = +$('ex-scale').value, tr = $('ex-tr').checked;
      $('modal').style.display = 'none';
      if (fmt === 'dxf' || fmt === 'hpgl' || fmt === 'cutsvg') {
        var cd = clone(S.doc), cp = textsToPaths(cd, {}, true).catch(function () { return null; });
        cp.then(function () {
        var objs = S.sel.length ? S.sel.map(function (id) { return M.findObj(cd, id); }).filter(Boolean) : null, r = fmt === 'dxf' ? VX.cut.dxf(cd, objs) : (fmt === 'hpgl' ? VX.cut.hpgl(cd, objs) : VX.cut.cutSVG(cd, objs));
        if (!r.count) return toast('لا توجد مسارات للتصدير');
        download('vectra-cut.' + (fmt === 'cutsvg' ? 'svg' : fmt === 'hpgl' ? 'plt' : 'dxf'), new Blob([r.text], { type: 'text/plain' }));
        toast('تم تصدير ' + r.count + ' مسار' + (r.skipped.text || r.skipped.image ? ' (تم تجاهل ' + r.skipped.text + ' نص و' + r.skipped.image + ' صورة)' : ''), 6000); });
        return;
      }
      if (fmt === 'svg') { download('vectra-drawing.svg', new Blob([M.exportSVG(S.doc)], { type: 'image/svg+xml' })); toast('تم تصدير SVG'); }
      else if (fmt === 'png') rasterize(sc, tr, function (c) { c.toBlob(function (b) { download('vectra-drawing.png', b); toast('تم تصدير PNG'); }, 'image/png'); });
      else buildVectorPDF(function (pdf) { download('vectra-drawing.pdf', new Blob([pdf], { type: 'application/pdf' })); toast('تم تصدير PDF متجه'); }, { bleed: (+($('ex-bleed') || { value: 0 }).value) * 96 / 25.4, marks: !!($('ex-marks') || {}).checked });
    };
  }
  $('modal').addEventListener('mousedown', function (e) { if (e.target === $('modal')) $('modal').style.display = 'none'; });
  function about() {
    $('mbox').innerHTML = '<h3>فيكترا Vectra v1.3.1</h3><p>برنامج رسم متجهي مجاني بالعربية، كتبه فاتح رزيق (كود أصلي، رخصة MIT). يستخدم HarfBuzz (MIT) لتشكيل النص وخطوطاً بترخيص OFL.</p>' +
      '<div style="font-size:12px;line-height:1.9;direction:rtl"><b>اختصارات:</b> V تحديد • N عقد • R مستطيل • E قطع • Y مضلع • S نجمة • L خط • B قلم • F حر • K سكين • I قطّارة • T نص • H يد • Z تكبير<br>' +
      'Ctrl+Z/Y تراجع/إعادة • Ctrl+C/X/V/D نسخ/قص/لصق/تكرار • Ctrl+G تجميع • Ctrl+L دمج • Ctrl+K تفكيك • <b>Ctrl+Q تحويل إلى منحنيات (النص أيضاً)</b> • Ctrl+P طباعة • Ctrl+E تصدير • Ctrl+S حفظ • F4 ملاءمة الصفحة • اسحب من المسطرة لإنشاء دليل (Guide)</div>' +
      '<p style="color:var(--mut);font-size:11px">حدود: لم يُختبر على طابعات/بلوتر/ماكينات قص حقيقية؛ CMYK تقريبي بدون ICC؛ لا صفحات متعددة ولا Mesh/Envelope؛ الصور والتأثيرات (ظل/تمويه) تُدمج كصور في PDF.</p>' +
      '<div class="btns" style="justify-content:flex-end"><button id="ab-ok" class="on">إغلاق</button></div>';
    $('modal').style.display = 'flex'; $('ab-ok').onclick = function () { $('modal').style.display = 'none'; };
  }

  // ---------- actions ----------
  var ACT = {
    print: printDialog, new: newDoc, open: openProject, save: saveProject, importSvg: importSvg, importImg: importImg, export: exportDialog,
    undo: undo, redo: redo, cut: function () { if (copySel()) deleteSel(); }, copy: copySel, paste: pasteClip, dup: dupSel, del: deleteSel,
    selAll: function () { S.sel = []; S.doc.layers.forEach(function (l) { if (l.visible && !l.locked) l.objs.forEach(function (o) { if (!o.hidden) S.sel.push(o.id); }); }); refreshAll(); },
    front: function () { reorder('front'); }, back: function () { reorder('back'); }, fwd: function () { reorder('fwd'); }, bwd: function () { reorder('bwd'); },
    group: groupSel, ungroup: ungroupSel, combine: combineSel, breakApart: breakApart,
    union: function () { boolean('union'); }, intersect: function () { boolean('intersect'); }, subtract: function () { boolean('subtract'); }, xor: function () { boolean('xor'); },
    toCurves: function () { toCurves(); }, blend: blendDialog, stepRepeat: stepRepeat, trace: traceDialog, powerClip: powerClip, offset: offsetDialog, strokeToPath: strokeToPath, attachText: attachText, detachText: detachText,
    flipH: function () { transformSel([-1, 0, 0, 1, 0, 0]); }, flipV: function () { transformSel([1, 0, 0, -1, 0, 0]); },
    rotL: function () { transformSel(G.rotate(-90)); }, rotR: function () { transformSel(G.rotate(90)); },
    zoomFit: zoomFit, zoom100: function () { var r = cv.getBoundingClientRect(); S.zoom = 1; S.px = (r.width - S.doc.page.w) / 2; S.py = (r.height - S.doc.page.h) / 2; render(); },
    zoomIn: function () { zoomAt(1.25); }, zoomOut: function () { zoomAt(0.8); },
    grid: function () { S.grid = !S.grid; applyView(); toast(S.grid ? 'الشبكة ظاهرة' : 'الشبكة مخفية'); },
    clearGuides: function () { S.doc.guides = []; commit(); },
    smart: function () { S.smart = !S.smart; toast(S.smart ? 'الدلائل الذكية مفعّلة' : 'الدلائل الذكية معطّلة'); },
    snap: function () { S.snap = !S.snap; toast(S.snap ? 'الالتقاط بالشبكة مفعّل' : 'الالتقاط معطّل'); }, about: about
  };
  ACT.toggleSide = function () { $('side').classList.toggle('open'); };
  ACT.toggleShift = function () { S.stickyShift = !S.stickyShift; document.querySelectorAll('[data-act=toggleShift]').forEach(function (b) { b.classList.toggle('on', S.stickyShift); }); toast(S.stickyShift ? 'Shift مفعّل (قيد النسبة/الإضافة للتحديد)' : 'Shift معطّل'); };
  ACT.togglePalStroke = function () { S.palStroke = !S.palStroke; document.querySelectorAll('[data-act=togglePalStroke]').forEach(function (b) { b.classList.toggle('on', S.palStroke); }); toast(S.palStroke ? 'الألوان تُطبَّق على الحد' : 'الألوان تُطبَّق على التعبئة'); };
  ACT.keyEnter = function () { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); };
  ACT.keyEsc = function () { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); };
  VX.ACT = ACT;

  // ---------- command palette (Ctrl+K) ----------
  function openPalette() {
    if (document.getElementById('cmdk')) return;
    var items = [].slice.call(document.querySelectorAll('.menu .dd button[data-act]')).map(function (b) {
      return { t: (b.textContent || '').replace(/\s+/g, ' ').trim(), a: b.getAttribute('data-act'), b: b };
    }).filter(function (x) { return x.t; });
    var w = document.createElement('div'); w.id = 'cmdk';
    w.innerHTML = '<div class="cmdbox"><input id="cmdq" placeholder="ابحث عن أمر… / Search commands" autocomplete="off"><div id="cmdl"></div></div>';
    document.body.appendChild(w);
    var q = w.querySelector('#cmdq'), l = w.querySelector('#cmdl'), sel = 0, cur = [];
    function close() { w.remove(); }
    function run(i) { var it = cur[i]; close(); if (it) it.b.click(); }
    function draw() {
      var t = q.value.trim().toLowerCase();
      cur = items.filter(function (x) { return !t || x.t.toLowerCase().indexOf(t) >= 0 || x.a.toLowerCase().indexOf(t) >= 0; }).slice(0, 30);
      if (sel >= cur.length) sel = 0;
      l.innerHTML = '';
      cur.forEach(function (x, i) { var d = document.createElement('div'); d.className = 'cmdi' + (i === sel ? ' on' : ''); d.textContent = x.t; d.onclick = function () { run(i); }; l.appendChild(d); });
    }
    q.oninput = function () { sel = 0; draw(); };
    q.onkeydown = function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      else if (e.key === 'Enter') run(sel);
      else if (e.key === 'ArrowDown') { sel = Math.min(cur.length - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    };
    w.onclick = function (e) { if (e.target === w) close(); };
    draw(); q.focus();
  }
  ACT.palette = openPalette;
  document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); } });
  // tap-to-open menus (touch has no hover)
  document.addEventListener('click', function (e) {
    var mb = e.target.closest && e.target.closest('.menu>button');
    document.querySelectorAll('.menu.open').forEach(function (m) { if (!mb || m !== mb.parentNode) m.classList.remove('open'); });
    if (mb) mb.parentNode.classList.toggle('open'); else if (e.target.closest && e.target.closest('.dd button')) document.querySelectorAll('.menu.open').forEach(function (m) { m.classList.remove('open'); });
  }, true);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-act]'); if (!b) return;
    var f = ACT[b.dataset.act]; if (f) { f(); if (document.activeElement) document.activeElement.blur(); }
  });

  // ---------- keyboard ----------
  document.addEventListener('keydown', function (e) {
    var tg = e.target.tagName;
    if (tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT') return;
    var k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === ' ') { S.space = true; e.preventDefault(); return; }
    if (ctrl) {
      var K = k.toLowerCase(), done = true;
      if (K === 'z') (e.shiftKey ? redo : undo)(); else if (K === 'y') redo(); else if (K === 'c') copySel(); else if (K === 'x') ACT.cut(); else if (K === 'v') pasteClip();
      else if (K === 'd') dupSel(); else if (K === 'a') ACT.selAll(); else if (K === 'g') (e.shiftKey ? ungroupSel : groupSel)(); else if (K === 'l') combineSel(); else if (K === 'k') breakApart();
      else if (K === 's') saveProject(); else if (K === 'o') openProject(); else if (K === 'e') exportDialog(); else if (K === 'p') printDialog(); else if (K === 'n') newDoc(); else if (K === 'q') toCurves();
      else if (K === '1') ACT.zoom100(); else if (k === "'") ACT.grid(); else done = false;
      if (done) e.preventDefault(); return;
    }
    if (k === 'Delete' || k === 'Backspace') { if (S.tool === 'node' && S.nodeSel.length) nodeOp('del'); else deleteSel(); e.preventDefault(); return; }
    if (k === 'Escape') { if (S.pen) penFinish(false); else { S.sel = []; S.nodeSel = []; refreshAll(); } return; }
    if (k === 'Enter') { if (S.pen) penFinish(false); return; }
    if (k === 'Home') return reorder('front'); if (k === 'End') return reorder('back'); if (k === 'PageUp') return reorder('fwd'); if (k === 'PageDown') return reorder('bwd');
    if (k === 'F4') { e.preventDefault(); return zoomFit(); }
    if (k === '+' || k === '=') return zoomAt(1.25); if (k === '-') return zoomAt(0.8);
    if (k.indexOf('Arrow') === 0 && S.sel.length) {
      var st = e.shiftKey ? 10 : 1, dx = k === 'ArrowLeft' ? -st : k === 'ArrowRight' ? st : 0, dy = k === 'ArrowUp' ? -st : k === 'ArrowDown' ? st : 0;
      selObjs().forEach(function (o) { translateObj(o, dx, dy); }); commit(); e.preventDefault(); return;
    }
    var t = TOOLS.filter(function (x) { return x[2] === k.toLowerCase(); })[0]; if (t) setTool(t[0]);
  });
  document.addEventListener('keyup', function (e) { if (e.key === ' ') S.space = false; });
  window.addEventListener('resize', function () { render(); });

  // ---------- init ----------
  function init() {
    if (VX.fontCSS) { var st = document.createElement('style'); st.textContent = VX.fontCSS(M.FONTS.filter(function (f) { return f.embedded; }).map(function (f) { return f.id; })); document.head.appendChild(st); }
    buildTools(); buildPalette();
    try { var sv = localStorage.getItem('vectra.autosave'); if (sv) { var d = JSON.parse(sv); if (d && d.layers && d.page) S.doc = d; } } catch (e) { /* ignore */ }
    S.undo = [snapshot()];
    setTool('select'); zoomFit();
  }
  VX.app = { setTool: setTool, commit: commit, refresh: refreshAll, zoomFit: zoomFit };
  init();
})();
