/* Vectra - SVG import and minimal PDF writer. Original code, MIT licence. */
(function (root) {
  'use strict';
  var G = root.VX.geom, M = root.VX.model;
  var IO = {};

  function styleOf(el) {
    var st = {}, s = el.getAttribute('style');
    ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'direction'].forEach(function (k) {
      var v = el.getAttribute(k); if (v !== null && v !== '') st[k] = v;
    });
    if (s) s.split(';').forEach(function (kv) {
      var i = kv.indexOf(':'); if (i > 0) st[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
    });
    return st;
  }
  function num(v, d) { var f = parseFloat(v); return isNaN(f) ? (d || 0) : f; }

  // doc: Document, svgText: string. Returns {objs:[], page:{w,h}, warnings:[]}
  IO.importSVG = function (doc, svgText, DOMParserCtor) {
    var P = DOMParserCtor || root.DOMParser;
    var xml = new P().parseFromString(svgText, 'image/svg+xml');
    var svg = xml.documentElement, warnings = [];
    if (!svg || svg.nodeName.toLowerCase() !== 'svg') throw new Error('not svg');
    if (xml.getElementsByTagName('parsererror').length) throw new Error('parse error');
    var grads = {};
    Array.prototype.forEach.call(xml.querySelectorAll('linearGradient,radialGradient'), function (g) { if (g.id) grads[g.id] = g; });
    function gradStops(g, depth) {
      var st = Array.prototype.map.call(g.querySelectorAll('stop'), function (s) {
        var ss = styleOf(s), c = M.parseColor(ss['stop-color'] || '#000') || { color: '#000000', opacity: 1 };
        var off = String(s.getAttribute('offset') || '0'); off = off.indexOf('%') > 0 ? parseFloat(off) / 100 : parseFloat(off);
        return { o: Math.max(0, Math.min(1, off || 0)), color: c.color, a: ss['stop-opacity'] !== undefined ? parseFloat(ss['stop-opacity']) : c.opacity };
      });
      if (!st.length && depth < 5) {
        var ref = (g.getAttribute('href') || g.getAttribute('xlink:href') || '').replace('#', '');
        if (ref && grads[ref]) return gradStops(grads[ref], depth + 1);
      }
      return st;
    }
    function paint(val, opacity) {
      if (!val) return undefined;
      var m = /url\(#([^)]+)\)/.exec(val);
      if (m) {
        var g = grads[m[1]]; if (!g) return M.solid('#000000');
        var stops = gradStops(g, 0); if (stops.length < 2) { return M.solid(stops[0] ? stops[0].color : '#000000'); }
        if (g.nodeName === 'radialGradient') return { type: 'radial', stops: stops, opacity: opacity };
        var x1 = num(g.getAttribute('x1'), 0), y1 = num(g.getAttribute('y1'), 0), x2 = g.getAttribute('x2') === null ? 1 : num(g.getAttribute('x2')), y2 = num(g.getAttribute('y2'), 0);
        if (/%/.test(g.getAttribute('x2') || '')) { x2 /= 100; x1 /= 100; }
        return { type: 'linear', stops: stops, angle: Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI, opacity: opacity };
      }
      var c = M.parseColor(val); if (!c) return null;
      return { type: 'solid', color: c.color, opacity: c.opacity * opacity };
    }
    function applyStyle(o, st, inh) {
      var s = {}; for (var k in inh) s[k] = inh[k]; for (k in st) s[k] = st[k];
      var fo = s['fill-opacity'] !== undefined ? parseFloat(s['fill-opacity']) : 1;
      var so = s['stroke-opacity'] !== undefined ? parseFloat(s['stroke-opacity']) : 1;
      var f = s.fill === undefined ? M.solid('#000000') : paint(s.fill, fo);
      o.fill = f === undefined ? M.solid('#000000') : f;
      var sk = s.stroke === undefined ? null : paint(s.stroke, so);
      if (sk) {
        o.stroke = { color: sk.color || '#000000', opacity: sk.opacity === undefined ? 1 : sk.opacity, width: num(s['stroke-width'], 1), dash: s['stroke-dasharray'] && s['stroke-dasharray'] !== 'none' ? s['stroke-dasharray'] : '', cap: s['stroke-linecap'] || 'butt', join: s['stroke-linejoin'] || 'miter' };
      } else o.stroke = null;
      o.fillRule = s['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero';
      if (s.opacity !== undefined) o.opacity = parseFloat(s.opacity);
      return s;
    }
    function inheritable(st, inh) {
      var out = {}; for (var k in inh) out[k] = inh[k];
      ['fill', 'stroke', 'stroke-width', 'fill-opacity', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'direction'].forEach(function (k) { if (st[k] !== undefined) out[k] = st[k]; });
      return out;
    }

    function convert(el, inh) {
      var tag = el.nodeName.replace(/^.*:/, '').toLowerCase();
      if (['defs', 'title', 'desc', 'metadata', 'style', 'lineargradient', 'radialgradient', 'clippath', 'mask', 'filter', 'symbol', 'marker', 'pattern', 'script'].indexOf(tag) >= 0) {
        if (['clippath', 'mask', 'filter', 'pattern', 'symbol'].indexOf(tag) >= 0) warnings.push(tag);
        return null;
      }
      if (el.getAttribute('id') === 'vx-page-bg') return null;
      var st = styleOf(el);
      if (st.display === 'none') return null;
      var o = null, m = G.parseTransform(el.getAttribute('transform'));
      if (tag === 'g' || tag === 'a') {
        var childInh = inheritable(st, inh), kids = [];
        Array.prototype.forEach.call(el.children, function (c) { var r = convert(c, childInh); if (r) kids.push(r); });
        if (!kids.length) return null;
        o = M.newObj(doc, 'group', { children: kids, fill: null }); o.m = m;
        if (st.opacity !== undefined) o.opacity = parseFloat(st.opacity);
        return o;
      }
      var subs = null, shape = null;
      if (tag === 'path') subs = G.parsePath(el.getAttribute('d'));
      else if (tag === 'rect') {
        var x = num(el.getAttribute('x')), y = num(el.getAttribute('y')), w = num(el.getAttribute('width')), h = num(el.getAttribute('height'));
        var rx = el.getAttribute('rx') !== null ? num(el.getAttribute('rx')) : num(el.getAttribute('ry'));
        shape = { kind: 'rect', x: x, y: y, w: w, h: h, r: rx }; subs = G.rectSubs(x, y, w, h, rx);
      } else if (tag === 'circle') {
        var r = num(el.getAttribute('r')); shape = { kind: 'ellipse', cx: num(el.getAttribute('cx')), cy: num(el.getAttribute('cy')), rx: r, ry: r };
        subs = G.ellipseSubs(shape.cx, shape.cy, r, r);
      } else if (tag === 'ellipse') {
        shape = { kind: 'ellipse', cx: num(el.getAttribute('cx')), cy: num(el.getAttribute('cy')), rx: num(el.getAttribute('rx')), ry: num(el.getAttribute('ry')) };
        subs = G.ellipseSubs(shape.cx, shape.cy, shape.rx, shape.ry);
      } else if (tag === 'line') {
        subs = [{ closed: false, pts: [G.pt(num(el.getAttribute('x1')), num(el.getAttribute('y1'))), G.pt(num(el.getAttribute('x2')), num(el.getAttribute('y2')))] }];
      } else if (tag === 'polyline' || tag === 'polygon') {
        var nums = (el.getAttribute('points') || '').split(/[\s,]+/).filter(Boolean).map(parseFloat), pts = [];
        for (var i = 0; i + 1 < nums.length; i += 2) pts.push(G.pt(nums[i], nums[i + 1]));
        subs = [{ closed: tag === 'polygon', pts: pts }];
      } else if (tag === 'image') {
        var href = el.getAttribute('href') || el.getAttribute('xlink:href');
        if (!href) return null;
        o = M.newObj(doc, 'image', { x: num(el.getAttribute('x')), y: num(el.getAttribute('y')), w: num(el.getAttribute('width')), h: num(el.getAttribute('height')), href: href, fill: null });
        o.m = m; return o;
      } else if (tag === 'text') {
        var s2 = inheritable(st, inh);
        var txt = Array.prototype.map.call(el.childNodes, function (n) { return n.textContent; }).join('').replace(/\s+/g, ' ').trim();
        var tx = num((el.getAttribute('x') || '0').split(/[\s,]+/)[0]), ty = num((el.getAttribute('y') || '0').split(/[\s,]+/)[0]);
        var ts = el.querySelector('tspan');
        if (ts && ts.getAttribute('x') !== null && el.getAttribute('x') === null) { tx = num(ts.getAttribute('x')); ty = num(ts.getAttribute('y')); }
        o = M.newObj(doc, 'text', { x: tx, y: ty, text: txt, font: (s2['font-family'] || 'Tahoma').split(',')[0].replace(/["']/g, '').trim(), size: num(s2['font-size'], 16), bold: /bold|[6-9]00/.test(s2['font-weight'] || ''), italic: s2['font-style'] === 'italic' });
        applyStyle(o, st, inh); o.m = m;
        var ta = s2['text-anchor']; var rtl = M.textDir(o) === 'rtl';
        o.align = ta === 'middle' ? 'center' : (ta === 'end' ? (rtl ? 'left' : 'right') : (rtl ? 'right' : 'left'));
        if (o.fill === null) o.fill = M.solid('#000000');
        return o;
      } else { warnings.push(tag); return null; }
      if (!subs || !subs.length) return null;
      o = M.newObj(doc, 'path', { subs: subs });
      if (shape) o.shape = shape;
      applyStyle(o, st, inh);
      o.m = m;
      return o;
    }

    var vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(parseFloat);
    var w = num(svg.getAttribute('width'), vb.length === 4 ? vb[2] : 800), h = num(svg.getAttribute('height'), vb.length === 4 ? vb[3] : 600);
    var base = G.ID();
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      var sx = w / vb[2], sy = h / vb[3]; base = G.mul(G.scale(sx, sy), G.translate(-vb[0], -vb[1]));
    }
    var objs = [], rootInh = inheritable(styleOf(svg), {});
    Array.prototype.forEach.call(svg.children, function (c) { var r = convert(c, rootInh); if (r) { if (!G.isIdentity(base)) r.m = G.mul(base, r.m); objs.push(r); } });
    var uniq = {}; warnings.forEach(function (x) { uniq[x] = 1; });
    return { objs: objs, page: { w: w, h: h }, warnings: Object.keys(uniq) };
  };

  // ---------- PDF writer ----------
  function strBytes(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }
  function concat(parts) {
    var n = 0; parts.forEach(function (b) { n += b.length; });
    var out = new Uint8Array(n), p = 0; parts.forEach(function (b) { out.set(b, p); p += b.length; }); return out;
  }
  function f(v) { return G.num(v); }
  function rgb(hex) { var h = (hex || '#000000').replace('#', ''); return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255].map(function (v) { return Math.round(v * 1000) / 1000; }).join(' '); }
  function ops(subs) {
    var o = [];
    subs.forEach(function (s) {
      var n = s.pts.length; if (!n) return;
      o.push(f(s.pts[0].x) + ' ' + f(s.pts[0].y) + ' m');
      function seg(a, b) {
        if (a.ox === null && b.ix === null) o.push(f(b.x) + ' ' + f(b.y) + ' l');
        else o.push(f(a.ox !== null ? a.ox : a.x) + ' ' + f(a.oy !== null ? a.oy : a.y) + ' ' + f(b.ix !== null ? b.ix : b.x) + ' ' + f(b.iy !== null ? b.iy : b.y) + ' ' + f(b.x) + ' ' + f(b.y) + ' c');
      }
      for (var i = 1; i < n; i++) seg(s.pts[i - 1], s.pts[i]);
      if (s.closed) { if (n > 1) seg(s.pts[n - 1], s.pts[0]); o.push('h'); }
    });
    return o.join('\n');
  }
  function stitchFn(stops) {
    var st = stops.slice().sort(function (a, b) { return a.o - b.o; });
    if (st[0].o > 0) st.unshift({ o: 0, color: st[0].color });
    if (st[st.length - 1].o < 1) st.push({ o: 1, color: st[st.length - 1].color });
    var fns = [], bounds = [], enc = [];
    for (var i = 0; i < st.length - 1; i++) {
      fns.push('<< /FunctionType 2 /Domain [0 1] /C0 [' + rgb(st[i].color) + '] /C1 [' + rgb(st[i + 1].color) + '] /N 1 >>');
      if (i > 0) bounds.push(f(st[i].o)); enc.push('0 1');
    }
    if (fns.length === 1) return fns[0];
    return '<< /FunctionType 3 /Domain [0 1] /Functions [' + fns.join(' ') + '] /Bounds [' + bounds.join(' ') + '] /Encode [' + enc.join(' ') + '] >>';
  }

  /**
   * Build a vector PDF. ext = { rasters: { objId: {x,y,w,h, rgbZ, alphaZ, pw, ph} } }
   * rasters hold pre-compressed (Flate) RGB + alpha for text and images (page px coords x,y,w,h).
   */
  IO.buildPDF = function (doc, ext) {
    ext = ext || {}; var rasters = ext.rasters || {};
    var objs = [], xo = {}, gsMap = {}, shMap = {}, gsN = 0, shN = 0, imN = 0, enc = [];
    function add(dict, stream) { objs.push({ dict: dict, stream: stream || null }); return objs.length; }
    add(null); add(null); add(null); add(null); // 1 catalog, 2 pages, 3 page, 4 content
    var BMS = { multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'ColorDodge', 'color-burn': 'ColorBurn', 'hard-light': 'HardLight', 'soft-light': 'SoftLight', difference: 'Difference', exclusion: 'Exclusion' };
    function gs(ca, CA, bm) {
      var k = f(ca) + '_' + f(CA) + (bm ? '_' + bm : ''); if (!gsMap[k]) { gsMap[k] = 'GS' + (++gsN); gsMap['d' + gsMap[k]] = '<< /ca ' + f(ca) + ' /CA ' + f(CA) + (bm && BMS[bm] ? ' /BM /' + BMS[bm] : '') + ' >>'; } return gsMap[k];
    }
    function shading(p) {
      var name = 'Sh' + (++shN), fn = stitchFn(p.stops);
      var dict;
      if (p.type === 'linear') {
        var a = (p.angle || 0) * Math.PI / 180, dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
        dict = '<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [' + [0.5 - dx, 0.5 - dy, 0.5 + dx, 0.5 + dy].map(f).join(' ') + '] /Function ' + fn + ' /Extend [true true] >>';
      } else {
        var cx = p.cx === undefined ? 0.5 : p.cx, cy = p.cy === undefined ? 0.5 : p.cy, r = p.r === undefined ? 0.5 : p.r;
        dict = '<< /ShadingType 3 /ColorSpace /DeviceRGB /Coords [' + [cx, cy, 0, cx, cy, r].map(f).join(' ') + '] /Function ' + fn + ' /Extend [true true] >>';
      }
      shMap[name] = dict; return name;
    }
    function mm(m) { return m.map(f).join(' ') + ' cm'; }
    function rasterOut(id, o, out, acc) {
      var r = rasters[id]; if (!r) return;
      if (acc && !G.isIdentity(acc)) out.push('q ' + mm(G.inv(acc)));
      var n = 'Im' + (++imN);
      var sm = add('<< /Type /XObject /Subtype /Image /Width ' + r.pw + ' /Height ' + r.ph + ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ' + r.alphaZ.length + ' >>', r.alphaZ);
      var im = add('<< /Type /XObject /Subtype /Image /Width ' + r.pw + ' /Height ' + r.ph + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ' + sm + ' 0 R /Filter /FlateDecode /Length ' + r.rgbZ.length + ' >>', r.rgbZ);
      xo[n] = im;
      var m = r.m || G.ID();
      out.push('q ' + mm(m) + ' ' + f(r.w) + ' 0 0 ' + f(-r.h) + ' ' + f(r.x) + ' ' + f(r.y + r.h) + ' cm /' + n + ' Do Q');
      if (acc && !G.isIdentity(acc)) out.push('Q');
    }
    function emit(o, out, acc) {
      if (o.hidden) return;
      acc = acc || G.ID();
      if (o.fx && (o.fx.blur || o.fx.shadow)) { rasterOut(o.id, o, out, acc); return; } // effects are rasterised
      if (o.type === 'group') {
        out.push('q'); if (!G.isIdentity(o.m)) out.push(mm(o.m));
        var gop = o.opacity !== undefined && o.opacity < 1 ? gs(o.opacity, o.opacity) : null; if (gop) out.push('/' + gop + ' gs');
        if (o.clip) out.push(ops(o.clip) + ' W n');
        var acc2 = G.mul(acc, o.m);
        o.children.forEach(function (c) { emit(c, out, acc2); }); out.push('Q'); return;
      }
      if (o.type === 'text' || o.type === 'image') { rasterOut(o.id, o, out, acc); return; }
      if (o.type !== 'path') return;
      var fill = o.fill, stroke = o.stroke, oo = o.opacity === undefined ? 1 : o.opacity;
      out.push('q'); if (!G.isIdentity(o.m)) out.push(mm(o.m));
      var pth = ops(o.subs), eo = o.fillRule === 'evenodd';
      if (fill && (fill.type === 'linear' || fill.type === 'radial') && fill.stops && fill.stops.length > 1) {
        var bb = G.subsBBox(o.subs);
        if (bb && bb.w > 0 && bb.h > 0) {
          out.push('q'); var fo = oo * (fill.opacity === undefined ? 1 : fill.opacity); if (fo < 1) out.push('/' + gs(fo, 1) + ' gs');
          out.push(pth); out.push(eo ? 'W* n' : 'W n');
          out.push(f(bb.w) + ' 0 0 ' + f(bb.h) + ' ' + f(bb.x) + ' ' + f(bb.y) + ' cm');
          out.push('/' + shading(fill) + ' sh'); out.push('Q');
        }
        fill = null;
      }
      var hasF = fill && fill.type === 'solid', hasS = !!stroke;
      if (hasF || hasS) {
        var fo2 = hasF ? oo * (fill.opacity === undefined ? 1 : fill.opacity) : 1, so = hasS ? oo * (stroke.opacity === undefined ? 1 : stroke.opacity) : 1;
        if (fo2 < 1 || so < 1 || o.blend) out.push('/' + gs(fo2, so, o.blend) + ' gs');
        if (hasF) out.push(rgb(fill.color) + ' rg');
        if (hasS) {
          out.push(rgb(stroke.color) + ' RG ' + f(stroke.width) + ' w ' + ({ butt: 0, round: 1, square: 2 })[stroke.cap || 'butt'] + ' J ' + ({ miter: 0, round: 1, bevel: 2 })[stroke.join || 'miter'] + ' j');
          if (stroke.dash) out.push('[' + String(stroke.dash).split(/[\s,]+/).filter(Boolean).join(' ') + '] 0 d');
        }
        out.push(pth); out.push(hasF && hasS ? (eo ? 'B*' : 'B') : (hasF ? (eo ? 'f*' : 'f') : 'S'));
      }
      out.push('Q');
    }
    var W = doc.page.w, Hh = doc.page.h, bl = Math.max(0, ext.bleed || 0), mk = !!ext.marks, MG = mk ? bl + 10 * 96 / 25.4 : bl;
    var pw = (W + 2 * MG) * 0.75, ph = (Hh + 2 * MG) * 0.75, out = [];
    out.push('0.75 0 0 -0.75 0 ' + f(ph) + ' cm'); out.push('1 0 0 1 ' + f(MG) + ' ' + f(MG) + ' cm');
    out.push('q ' + f(-bl) + ' ' + f(-bl) + ' ' + f(W + 2 * bl) + ' ' + f(Hh + 2 * bl) + ' re W n');
    if (doc.page.bg) out.push(rgb(doc.page.bg) + ' rg ' + f(-bl) + ' ' + f(-bl) + ' ' + f(W + 2 * bl) + ' ' + f(Hh + 2 * bl) + ' re f');
    doc.layers.forEach(function (l) { if (!l.visible) return; out.push('q'); if (l.opacity !== undefined && l.opacity < 1) out.push('/' + gs(l.opacity, l.opacity) + ' gs'); l.objs.forEach(function (o) { emit(o, out); }); out.push('Q'); });
    out.push('Q');
    if (mk) {
      var gap = bl + 2 * 96 / 25.4, len = 5 * 96 / 25.4; out.push('0 0 0 1 K 0.35 w');
      [0, W].forEach(function (x) { [0, Hh].forEach(function (y) {
        var sx = x === 0 ? -1 : 1, sy = y === 0 ? -1 : 1;
        out.push(f(x + sx * gap) + ' ' + f(y) + ' m ' + f(x + sx * (gap + len)) + ' ' + f(y) + ' l S');
        out.push(f(x) + ' ' + f(y + sy * gap) + ' m ' + f(x) + ' ' + f(y + sy * (gap + len)) + ' l S');
      }); });
    }
    var content = strBytes(out.join('\n'));
    var xs = Object.keys(xo).map(function (k) { return '/' + k + ' ' + xo[k] + ' 0 R'; }).join(' ');
    var gss = Object.keys(gsMap).filter(function (k) { return k.charAt(0) !== 'd'; }).map(function (k) { return '/' + gsMap[k] + ' ' + gsMap['d' + gsMap[k]]; }).join(' ');
    var shs = Object.keys(shMap).map(function (k) { return '/' + k + ' ' + shMap[k]; }).join(' ');
    objs[0] = { dict: '<< /Type /Catalog /Pages 2 0 R >>' };
    objs[1] = { dict: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' };
    objs[2] = { dict: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + f(pw) + ' ' + f(ph) + '] /TrimBox [' + [MG * 0.75, MG * 0.75, (MG + W) * 0.75, (MG + Hh) * 0.75].map(f).join(' ') + '] /BleedBox [' + [(MG - bl) * 0.75, (MG - bl) * 0.75, (MG + W + bl) * 0.75, (MG + Hh + bl) * 0.75].map(f).join(' ') + '] /Resources << /XObject << ' + xs + ' >> /ExtGState << ' + gss + ' >> /Shading << ' + shs + ' >> >> /Contents 4 0 R >>' };
    objs[3] = { dict: '<< /Length ' + content.length + ' >>', stream: content };
    var parts = [strBytes('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n')], len = parts[0].length, offs = [];
    objs.forEach(function (o, i) {
      offs[i] = len;
      var head = strBytes((i + 1) + ' 0 obj\n' + o.dict + '\n'), pieces = [head];
      if (o.stream) { pieces.push(strBytes('stream\n'), o.stream, strBytes('\nendstream\n')); }
      pieces.push(strBytes('endobj\n'));
      pieces.forEach(function (p) { parts.push(p); len += p.length; });
    });
    var xr = 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offs.forEach(function (o) { xr += ('0000000000' + o).slice(-10) + ' 00000 n \n'; });
    parts.push(strBytes(xr + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + len + '\n%%EOF'));
    return concat(parts);
  };

  // legacy raster-only PDF (kept for tests/fallback)
  IO.pdfFromJPEG = function (jpeg, pxW, pxH, ptW, ptH) {
    var parts = [], offsets = [], len = 0;
    function push(x) { var b = typeof x === 'string' ? strBytes(x) : x; parts.push(b); len += b.length; }
    function obj(n, body) { offsets[n] = len; push(n + ' 0 obj\n'); push(body); push('\nendobj\n'); }
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + G.num(ptW) + ' ' + G.num(ptH) + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4] = len; push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + pxW + ' /Height ' + pxH + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n'); push(jpeg); push('\nendstream\nendobj\n');
    var content = 'q ' + G.num(ptW) + ' 0 0 ' + G.num(ptH) + ' 0 0 cm /Im0 Do Q';
    obj(5, '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
    var xref = len, x = 'xref\n0 6\n0000000000 65535 f \n';
    for (var i = 1; i <= 5; i++) x += ('0000000000' + offsets[i]).slice(-10) + ' 00000 n \n';
    push(x + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return concat(parts);
  };

  root.VX.io = IO;
  if (typeof module !== 'undefined') module.exports = IO;
})(typeof globalThis !== 'undefined' ? globalThis : this);
