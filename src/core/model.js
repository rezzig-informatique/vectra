/* Vectra - document model and SVG rendering. Original code, MIT licence. */
(function (root) {
  'use strict';
  var G = root.VX.geom;
  var M = {};

  M.FONTS = [
    { id: 'Cairo', label: 'Cairo (القاهرة)', embedded: true },
    { id: 'Tajawal', label: 'Tajawal (تجوّل)', embedded: true },
    { id: 'Amiri', label: 'Amiri (أميري)', embedded: true },
    { id: 'Noto Naskh Arabic', label: 'Noto Naskh (نسخ)', embedded: true },
    { id: 'Tahoma', label: 'Tahoma', embedded: false },
    { id: 'Arial', label: 'Arial', embedded: false },
    { id: 'Segoe UI', label: 'Segoe UI', embedded: false },
    { id: 'Times New Roman', label: 'Times New Roman', embedded: false },
    { id: 'Traditional Arabic', label: 'Traditional Arabic', embedded: false },
    { id: 'Simplified Arabic', label: 'Simplified Arabic', embedded: false },
    { id: 'Courier New', label: 'Courier New', embedded: false }
  ];

  M.newDoc = function (w, h) {
    var d = { v: 1, page: { w: w || 794, h: h || 1123, bg: '#ffffff' }, layers: [], nextId: 1 };
    M.addLayer(d, 'طبقة 1');
    return d;
  };
  M.uid = function (d) { return d.nextId++; };
  M.addLayer = function (d, name) {
    var l = { id: M.uid(d), name: name || ('طبقة ' + (d.layers.length + 1)), visible: true, locked: false, objs: [] };
    d.layers.push(l); return l;
  };

  M.solid = function (c, o) { return { type: 'solid', color: c, opacity: o === undefined ? 1 : o }; };
  M.defaultStroke = function () { return { color: '#000000', opacity: 1, width: 1, dash: '', cap: 'butt', join: 'miter' }; };

  M.newObj = function (d, type, props) {
    var o = { id: M.uid(d), type: type, name: '', m: G.ID(), fill: M.solid('#4f8cff'), stroke: null, opacity: 1, fillRule: 'nonzero' };
    for (var k in props) o[k] = props[k];
    return o;
  };

  // regenerate subpaths from parametric shape
  M.regen = function (o) {
    var s = o.shape; if (!s) return;
    switch (s.kind) {
      case 'rect': o.subs = G.rectSubs(s.x, s.y, s.w, s.h, s.r); break;
      case 'ellipse': o.subs = G.ellipseSubs(s.cx, s.cy, s.rx, s.ry); break;
      case 'polygon': o.subs = G.polygonSubs(s.cx, s.cy, s.rx, s.ry, s.n); break;
      case 'star': o.subs = G.starSubs(s.cx, s.cy, s.rx, s.ry, s.n, s.ratio); break;
    }
  };

  M.mkShape = function (d, kind, x0, y0, x1, y1, extra) {
    var x = Math.min(x0, x1), y = Math.min(y0, y1), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    var o = M.newObj(d, 'path', {});
    var cx = x + w / 2, cy = y + h / 2;
    if (kind === 'rect') o.shape = { kind: 'rect', x: x, y: y, w: w, h: h, r: (extra && extra.r) || 0 };
    else if (kind === 'ellipse') o.shape = { kind: 'ellipse', cx: cx, cy: cy, rx: w / 2, ry: h / 2 };
    else if (kind === 'polygon') o.shape = { kind: 'polygon', cx: cx, cy: cy, rx: w / 2, ry: h / 2, n: (extra && extra.n) || 6 };
    else o.shape = { kind: 'star', cx: cx, cy: cy, rx: w / 2, ry: h / 2, n: (extra && extra.n) || 5, ratio: (extra && extra.ratio) || 0.45 };
    M.regen(o);
    return o;
  };

  // ---------- colour helpers ----------
  var NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', brown: '#a52a2a', cyan: '#00ffff', magenta: '#ff00ff', lime: '#00ff00', navy: '#000080', teal: '#008080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', gold: '#ffd700', transparent: 'none' };
  M.parseColor = function (s) {
    if (!s) return null; s = String(s).trim().toLowerCase();
    if (s === 'none' || s === 'transparent') return null;
    var m;
    if ((m = /^#([0-9a-f]{3})$/.exec(s))) return { color: '#' + m[1][0] + m[1][0] + m[1][1] + m[1][1] + m[1][2] + m[1][2], opacity: 1 };
    if ((m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s))) return { color: '#' + m[1], opacity: m[2] ? parseInt(m[2], 16) / 255 : 1 };
    if ((m = /^rgba?\(([^)]+)\)/.exec(s))) {
      var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(function (v, i) { return v.indexOf('%') > 0 ? parseFloat(v) * (i < 3 ? 2.55 : 0.01) : parseFloat(v); });
      var h = function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); };
      return { color: '#' + h(p[0]) + h(p[1]) + h(p[2]), opacity: p.length > 3 ? p[3] : 1 };
    }
    if (NAMED[s]) return NAMED[s] === 'none' ? null : { color: NAMED[s], opacity: 1 };
    return { color: '#000000', opacity: 1 };
  };

  // ---------- text helpers ----------
  M.hasArabic = function (s) { return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(s || ''); };
  M.textDir = function (o) { return o.dir === 'rtl' || o.dir === 'ltr' ? o.dir : (M.hasArabic(o.text) ? 'rtl' : 'ltr'); };
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  M.esc = esc;

  // ---------- rendering ----------
  function mat(m) { return G.isIdentity(m) ? '' : ' transform="matrix(' + m.map(G.num).join(' ') + ')"'; }

  function stopsXml(st) {
    return st.map(function (s) {
      return '<stop offset="' + G.num(s.o) + '" stop-color="' + s.color + '"' + (s.a !== undefined && s.a < 1 ? ' stop-opacity="' + G.num(s.a) + '"' : '') + '/>';
    }).join('');
  }

  function paintAttr(p, gid, name, defs) {
    if (!p) return name + '="none"';
    if (p.type === 'linear' || p.type === 'radial') {
      if (p.type === 'linear') {
        var a = (p.angle || 0) * Math.PI / 180, dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
        defs.push('<linearGradient id="' + gid + '" x1="' + G.num(0.5 - dx) + '" y1="' + G.num(0.5 - dy) + '" x2="' + G.num(0.5 + dx) + '" y2="' + G.num(0.5 + dy) + '">' + stopsXml(p.stops) + '</linearGradient>');
      } else {
        defs.push('<radialGradient id="' + gid + '" cx="' + G.num(p.cx === undefined ? 0.5 : p.cx) + '" cy="' + G.num(p.cy === undefined ? 0.5 : p.cy) + '" r="' + G.num(p.r === undefined ? 0.5 : p.r) + '">' + stopsXml(p.stops) + '</radialGradient>');
      }
      return name + '="url(#' + gid + ')"' + (p.opacity !== undefined && p.opacity < 1 ? ' ' + name + '-opacity="' + G.num(p.opacity) + '"' : '');
    }
    return name + '="' + p.color + '"' + (p.opacity !== undefined && p.opacity < 1 ? ' ' + name + '-opacity="' + G.num(p.opacity) + '"' : '');
  }
  function strokeAttrs(s, o, defs) {
    if (!s) return 'stroke="none"';
    var a = paintAttr(s.type ? s : { type: 'solid', color: s.color, opacity: s.opacity }, 's' + o.id, 'stroke', defs);
    a += ' stroke-width="' + G.num(s.width) + '"';
    if (s.dash) a += ' stroke-dasharray="' + esc(s.dash) + '"';
    if (s.cap && s.cap !== 'butt') a += ' stroke-linecap="' + s.cap + '"';
    if (s.join && s.join !== 'miter') a += ' stroke-linejoin="' + s.join + '"';
    return a;
  }

  M.worldSubs = function (o) { return G.transformSubs(G.cloneSubs(o.subs), o.m); };
  function reverseSubs(subs) {
    return subs.map(function (s) {
      var pts = s.pts.slice().reverse().map(function (p) { return { x: p.x, y: p.y, ix: p.ox, iy: p.oy, ox: p.ix, oy: p.iy }; });
      return { closed: s.closed, pts: pts };
    });
  }

  M.reverseSubs = reverseSubs;
  M.findObj = function (doc, id) {
    var found = null;
    (function walk(list) { list.forEach(function (o) { if (o.id === id) found = o; else if (o.children) walk(o.children); }); })(doc.layers.reduce(function (a, l) { return a.concat(l.objs); }, []));
    return found;
  };

  function renderObj0(o, ctx) {
    if (o.hidden || o._edit) return '';
    if (ctx.only && o.type !== 'group' && o.id !== ctx.only) return '';
    var op = o.opacity !== undefined && o.opacity < 1 ? ' opacity="' + G.num(o.opacity) + '"' : '';
    var dat = ' data-id="' + o.id + '" id="o' + o.id + '"';
    if (o.type === 'group') {
      var gi = '', go = '';
      if (o.clip) { gi = '<clipPath id="cl' + o.id + '"><path d="' + G.pathToD(o.clip) + '"/></clipPath><g clip-path="url(#cl' + o.id + ')">'; go = '</g>'; }
      var savedOnly = ctx.only; if (savedOnly === o.id) ctx.only = null;
      var inner = o.children.map(function (c) { return renderObj(c, ctx); }).join('');
      ctx.only = savedOnly;
      return '<g' + dat + mat(o.m) + op + '>' + gi + inner + go + '</g>';
    }
    if (o.type === 'path') {
      var d = G.pathToD(o.subs);
      return '<path' + dat + mat(o.m) + op + ' d="' + d + '" ' + paintAttr(o.fill, 'f' + o.id, 'fill', ctx.defs) + ' ' + strokeAttrs(o.stroke, o, ctx.defs) + (o.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : '') + '/>';
    }
    if (o.type === 'image') {
      return '<image' + dat + mat(o.m) + op + ' x="' + G.num(o.x) + '" y="' + G.num(o.y) + '" width="' + G.num(o.w) + '" height="' + G.num(o.h) + '" preserveAspectRatio="none" href="' + o.href + '"/>';
    }
    if (o.type === 'text') {
      ctx.fonts[o.font] = true;
      var dir = M.textDir(o), al = o.align || (dir === 'rtl' ? 'right' : 'left');
      var anchor = al === 'center' ? 'middle' : (al === 'right' ? (dir === 'rtl' ? 'start' : 'end') : (dir === 'rtl' ? 'end' : 'start'));
      var style = 'font-family="' + esc(o.font) + ', Tahoma, Arial, sans-serif" font-size="' + G.num(o.size) + '"' +
        (o.bold ? ' font-weight="700"' : '') + (o.italic ? ' font-style="italic"' : '') +
        (o.underline ? ' text-decoration="underline"' : '') +
        (o.spacing && !M.hasArabic(o.text) ? ' letter-spacing="' + G.num(o.spacing) + '"' : '') +
        ' direction="' + dir + '" text-anchor="' + anchor + '" xml:space="preserve"';
      var fillA = paintAttr(o.fill, 'f' + o.id, 'fill', ctx.defs) + ' ' + strokeAttrs(o.stroke, o, ctx.defs);
      var lines = String(o.text).split('\n');
      var pr = o.pathRef && ctx.doc ? M.findObj(ctx.doc, o.pathRef) : null;
      if (pr && pr.type === 'path') {
        var wsub = M.worldSubs(pr); if (o.reverse) wsub = reverseSubs(wsub);
        var pid = 'tp' + o.id;
        ctx.defs.push('<path id="' + pid + '" d="' + G.pathToD(wsub) + '"/>');
        var so = o.offset === undefined ? 0 : o.offset;
        var pal = o.align || 'left';
        var pAnchor = pal === 'center' ? 'middle' : (pal === 'right' ? (dir === 'rtl' ? 'start' : 'end') : (dir === 'rtl' ? 'end' : 'start'));
        style = style.replace('text-anchor="' + anchor + '"', 'text-anchor="' + pAnchor + '"');
        return '<text' + dat + mat(o.m) + op + ' ' + style + ' ' + fillA + '><textPath href="#' + pid + '" startOffset="' + G.num(so) + '%"' + (o.side ? ' side="' + o.side + '"' : '') + '>' + esc(lines.join(' ')) + '</textPath></text>';
      }
      var lh = (o.lineHeight || 1.3) * o.size;
      var tsp = lines.map(function (ln, i) { return '<tspan x="' + G.num(o.x) + '" y="' + G.num(o.y + i * lh) + '">' + (esc(ln) || '&#8203;') + '</tspan>'; }).join('');
      return '<text' + dat + mat(o.m) + op + ' ' + style + ' ' + fillA + '>' + tsp + '</text>';
    }
    return '';
  }
  // effects (blur / drop shadow) and blend mode wrap any object
  M.fxFilter = function (o) {
    var fx = o.fx; if (!fx || (!fx.blur && !fx.shadow)) return '';
    var x = '<filter id="fx' + o.id + '" x="-60%" y="-60%" width="220%" height="220%" color-interpolation-filters="sRGB">';
    if (fx.blur) x += '<feGaussianBlur in="SourceGraphic" stdDeviation="' + G.num(fx.blur) + '" result="b"/>';
    var src = fx.blur ? 'b' : 'SourceGraphic';
    if (fx.shadow) {
      var sh = fx.shadow;
      x += '<feGaussianBlur in="' + src + '" stdDeviation="' + G.num(sh.blur || 0) + '" result="sb"/><feOffset in="sb" dx="' + G.num(sh.dx || 0) + '" dy="' + G.num(sh.dy || 0) + '" result="so"/>' +
        '<feFlood flood-color="' + (sh.color || '#000000') + '" flood-opacity="' + G.num(sh.opacity === undefined ? 0.5 : sh.opacity) + '"/><feComposite in2="so" operator="in" result="sc"/>' +
        '<feMerge><feMergeNode in="sc"/><feMergeNode in="' + src + '"/></feMerge>';
    }
    return x + '</filter>';
  };
  function renderObj(o, ctx) {
    var s = renderObj0(o, ctx); if (!s) return s;
    var fxOn = o.fx && (o.fx.blur || o.fx.shadow), bm = o.blend && o.blend !== 'normal';
    if (!fxOn && !bm) return s;
    if (fxOn) ctx.defs.push(M.fxFilter(o));
    return '<g' + (fxOn ? ' filter="url(#fx' + o.id + ')"' : '') + (bm ? ' style="mix-blend-mode:' + o.blend + '"' : '') + '>' + s + '</g>';
  }
  M.renderObj = renderObj;

  // Render all visible layers to a markup string. returns {body, defs, fonts}
  M.renderContent = function (doc, only) {
    var ctx = { defs: [], fonts: {}, doc: doc, only: only };
    var body = doc.layers.map(function (l) {
      if (!l.visible) return '';
      return '<g data-layer="' + l.id + '"' + (l.opacity !== undefined && l.opacity < 1 ? ' opacity="' + l.opacity + '"' : '') + '>' + l.objs.map(function (o) { return renderObj(o, ctx); }).join('') + '</g>';
    }).join('');
    return { body: body, defs: ctx.defs.join(''), fonts: Object.keys(ctx.fonts) };
  };

  M.exportSVG = function (doc, opts) {
    opts = opts || {};
    var r = M.renderContent(doc, opts.only), css = '';
    if (opts.embedFonts !== false && root.VX.fontCSS) css = root.VX.fontCSS(r.fonts);
    var w = doc.page.w, h = doc.page.h;
    return '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="' + G.num(w) + '" height="' + G.num(h) + '" viewBox="0 0 ' + G.num(w) + ' ' + G.num(h) + '">' +
      '<defs>' + (css ? '<style>' + css + '</style>' : '') + r.defs + '</defs>' +
      (opts.noBg || !doc.page.bg ? '' : '<rect id="vx-page-bg" width="' + G.num(w) + '" height="' + G.num(h) + '" fill="' + doc.page.bg + '"/>') + r.body + '</svg>';
  };

  // ---------- generic helpers over objects ----------
  M.allObjs = function (doc) { return doc.layers.reduce(function (a, l) { return a.concat(l.objs); }, []); };
  M.locate = function (doc, id) { // {list, index, layer}
    var res = null;
    doc.layers.forEach(function (l) {
      (function walk(list) {
        list.forEach(function (o, i) {
          if (o.id === id && !res) res = { list: list, index: i, layer: l };
          else if (o.children) walk(o.children);
        });
      })(l.objs);
    });
    return res;
  };

  // geometric bbox in the parent space (analytic for paths/images; text estimated, app may override)
  M.textBoxEstimate = function (o) {
    var lines = String(o.text).split('\n'), maxc = 0;
    lines.forEach(function (l) { maxc = Math.max(maxc, l.length); });
    var w = maxc * o.size * 0.55, h = lines.length * (o.lineHeight || 1.3) * o.size;
    var dir = M.textDir(o), al = o.align || (dir === 'rtl' ? 'right' : 'left');
    var x = al === 'center' ? o.x - w / 2 : (al === 'right' ? o.x - w : o.x);
    return { x: x, y: o.y - o.size * 0.95, w: w, h: h };
  };
  M.bbox = function (o, measure) {
    var b = null;
    if (o.type === 'path') b = G.subsBBox(o.subs, o.m);
    else if (o.type === 'image') b = G.subsBBox(G.rectSubs(o.x, o.y, o.w, o.h, 0), o.m);
    else if (o.type === 'text') {
      var tb = (measure && measure(o)) || M.textBoxEstimate(o);
      b = G.subsBBox(G.rectSubs(tb.x, tb.y, tb.w, tb.h, 0), o.m);
    } else if (o.type === 'group') {
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      o.children.forEach(function (c) {
        var cb = M.bbox(c, measure); if (!cb) return;
        var bb = G.subsBBox(G.rectSubs(cb.x, cb.y, cb.w, cb.h, 0), o.m);
        x0 = Math.min(x0, bb.x); y0 = Math.min(y0, bb.y); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h);
      });
      if (x0 !== Infinity) b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      if (o.clip) { var cbb = G.subsBBox(o.clip, o.m); if (cbb) b = cbb; }
    }
    return b;
  };

  // apply a transform to an object (post-multiply in parent space)
  M.transformObj = function (o, m) { o.m = G.mul(m, o.m); };

  // bake the transform into path geometry (resets m); drops parametric shape unless transform is translation-only
  M.bake = function (o) {
    if (o.type !== 'path' || G.isIdentity(o.m)) return;
    G.transformSubs(o.subs, o.m); o.m = G.ID(); delete o.shape;
  };

  M.cloneObj = function (doc, o) {
    var c = JSON.parse(JSON.stringify(o));
    (function re(x) { x.id = M.uid(doc); if (x.children) x.children.forEach(re); })(c);
    return c;
  };

  root.VX.model = M;
  if (typeof module !== 'undefined') module.exports = M;
})(typeof globalThis !== 'undefined' ? globalThis : this);
