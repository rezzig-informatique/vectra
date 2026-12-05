/* Text to curves: HarfBuzz shaping (Arabic joining, marks, ligatures) + glyph outlines.
   Original code, MIT. Needs VX.hbWasm (base64) and VX.fontWoff (key -> base64 WOFF). */
(function (root) {
  var VX = root.VX = root.VX || {}, TP = VX.TextPath = {}, G = VX.geom;
  var HB = null, ready = null, fontCache = {};
  function b64u8(b) { var s = atob(b), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  async function inflate(u8) {
    var ds = new DecompressionStream('deflate'), w = ds.writable.getWriter(); w.write(u8); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  async function woffToSfnt(w) {
    var dv = new DataView(w.buffer, w.byteOffset, w.byteLength);
    if (dv.getUint32(0) !== 0x774F4646) return w; // not WOFF: assume sfnt
    var flavor = dv.getUint32(4), n = dv.getUint16(12), tabs = [], i, total = 12 + 16 * n;
    for (i = 0; i < n; i++) { var p = 44 + i * 20; tabs.push({ tag: dv.getUint32(p), off: dv.getUint32(p + 4), cl: dv.getUint32(p + 8), ol: dv.getUint32(p + 12), cs: dv.getUint32(p + 16) }); }
    tabs.forEach(function (t) { t.pad = (t.ol + 3) & ~3; });
    var out = new Uint8Array(total + tabs.reduce(function (a, t) { return a + t.pad; }, 0)), od = new DataView(out.buffer);
    od.setUint32(0, flavor); od.setUint16(4, n);
    var es = 1, lg = 0; while (es * 2 <= n) { es *= 2; lg++; }
    od.setUint16(6, es * 16); od.setUint16(8, lg); od.setUint16(10, n * 16 - es * 16);
    var pos = total;
    for (i = 0; i < n; i++) {
      var t = tabs[i], raw = w.subarray(t.off, t.off + t.cl), data = t.cl < t.ol ? await inflate(raw) : raw;
      od.setUint32(12 + i * 16, t.tag); od.setUint32(16 + i * 16, t.cs); od.setUint32(20 + i * 16, pos); od.setUint32(24 + i * 16, t.ol);
      out.set(data.subarray(0, t.ol), pos); pos += t.pad;
    }
    return out;
  }
  TP.init = function () {
    if (!ready) ready = (async function () {
      if (!root.HBM || !VX.hbWasm) throw new Error('HarfBuzz غير متوفر');
      await root.HBM.load(b64u8(VX.hbWasm)); HB = root.HBM;
    })();
    return ready;
  };
  var SLUG = { 'Cairo': 'cairo', 'Tajawal': 'tajawal', 'Amiri': 'amiri', 'Noto Naskh Arabic': 'noto-naskh-arabic' };
  async function getFont(family, bold, script) {
    var slug = SLUG[family] || 'cairo', key = slug + '-' + script + '-' + (bold ? 700 : 400) + '-normal';
    if (!fontCache[key]) fontCache[key] = (async function () {
      var b = VX.fontWoff[key]; if (!b) throw new Error('خط غير موجود ' + key);
      var sf = await woffToSfnt(b64u8(b)), face = new HB.Face(new HB.Blob(sf), 0), font = new HB.Font(face);
      return { font: font, upem: face.upem };
    })();
    return fontCache[key];
  }
  var RE_AR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/, RE_LT = /[A-Za-z0-9\u00C0-\u024F\u0660-\u0669]/;
  // split a logical line into runs {text, rtl}; neutrals follow the previous strong run
  function runs(line, baseRtl) {
    var out = [], cur = null, i, ch, rtl;
    for (i = 0; i < line.length; i++) {
      ch = line[i];
      if (RE_AR.test(ch)) rtl = true; else if (RE_LT.test(ch)) rtl = false; else rtl = cur ? cur.rtl : baseRtl;
      if (/[\u064B-\u065F\u0670]/.test(ch)) rtl = true;
      if (cur && cur.rtl === rtl) cur.text += ch; else { cur = { text: ch, rtl: rtl }; out.push(cur); }
    }
    return out;
  }
  async function layoutLine(line, o, baseRtl) {
    var rs = runs(line, baseRtl), items = [], sc = o.size, k;
    for (k = 0; k < rs.length; k++) {
      var r = rs[k], F = await getFont(o.font, o.bold, r.rtl ? 'arabic' : 'latin'), upem = F.upem;
      var buf = new HB.Buffer(); buf.addText(r.text); buf.setDirection(r.rtl ? HB.Direction.RTL : HB.Direction.LTR);
      buf.setScript(r.rtl ? 'Arab' : 'Latn'); buf.setLanguage(r.rtl ? 'ar' : 'en');
      HB.shape(F.font, buf);
      var gl = buf.getGlyphInfosAndPositions(), glyphs = [], w = 0;
      gl.forEach(function (g) {
        var d = F.font.glyphToPath(g.codepoint), f = sc / upem;
        glyphs.push({ d: d, f: f, x: w + g.xOffset * f, y: -g.yOffset * f, adv: g.xAdvance * f });
        w += g.xAdvance * f + (r.rtl ? 0 : (o.spacing || 0));
      });
      items.push({ glyphs: glyphs, w: w, rtl: r.rtl });
    }
    if (baseRtl) items.reverse();
    var x = 0, all = [];
    items.forEach(function (it) { it.glyphs.forEach(function (g) { g.x += x; all.push(g); }); x += it.w; });
    return { glyphs: all, w: x };
  }
  function glyphSubs(g, ox, oy, rot, italic) {
    if (!g.d) return [];
    var subs = G.parsePath(g.d), f = g.f, c = Math.cos(rot || 0), s = Math.sin(rot || 0), sk = italic ? 0.2 : 0;
    function T(x, y) {
      var X = x * f, Y = -y * f; X += -Y * sk * -1; // skew relative to baseline
      return { x: ox + X * c - Y * s, y: oy + X * s + Y * c };
    }
    subs.forEach(function (sub) {
      sub.pts.forEach(function (p) {
        var a = T(p.x, p.y); p.x = a.x; p.y = a.y;
        if (p.ix !== null) { var b = T(p.ix, p.iy); p.ix = b.x; p.iy = b.y; }
        if (p.ox !== null) { var d = T(p.ox, p.oy); p.ox = d.x; p.oy = d.y; }
      });
    });
    return subs;
  }
  function pathSampler(subs) {
    var pts = G.flatten(subs, 0.2)[0].pts, cum = [0], i;
    for (i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return {
      len: cum[cum.length - 1],
      at: function (t) {
        t = Math.max(0, Math.min(cum[cum.length - 1], t));
        var j = 1; while (j < cum.length - 1 && cum[j] < t) j++;
        var a = pts[j - 1], b = pts[j], seg = (cum[j] - cum[j - 1]) || 1, u = (t - cum[j - 1]) / seg;
        return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) };
      }
    };
  }
  /* returns subs (in the object's local space, or world space when on a path) */
  TP.textToSubs = async function (o, pathWorldSubs) {
    await TP.init();
    var rtl = (o.dir === 'rtl' || o.dir === 'ltr') ? o.dir === 'rtl' : /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(o.text || '');
    var lines = String(o.text).split('\n'), lh = (o.lineHeight || 1.3) * o.size, res = [], i;
    var al = o.align || (rtl ? 'right' : 'left');
    if (pathWorldSubs && pathWorldSubs.length) {
      var L = await layoutLine(lines.join(' '), o, rtl), sm = pathSampler(pathWorldSubs);
      var start = (o.offset || 0) / 100 * sm.len;
      var x0 = al === 'center' ? start - L.w / 2 : (al === 'right' ? start - L.w : start);
      L.glyphs.forEach(function (g) {
        var mid = x0 + g.x + g.adv / 2, p = sm.at(mid), cx = Math.cos(p.ang), sx = Math.sin(p.ang);
        // glyph origin = mid point minus half advance along the tangent
        var ox = p.x - cx * g.adv / 2, oy = p.y - sx * g.adv / 2;
        res = res.concat(glyphSubs(g, ox, oy, p.ang, o.italic));
      });
      return res;
    }
    for (i = 0; i < lines.length; i++) {
      var Ln = await layoutLine(lines[i], o, rtl), x0b = al === 'center' ? o.x - Ln.w / 2 : (al === 'right' ? o.x - Ln.w : o.x), y = o.y + i * lh;
      Ln.glyphs.forEach(function (g) { res = res.concat(glyphSubs(g, x0b + g.x, y + g.y, 0, o.italic)); });
      if (o.underline && Ln.w > 0) {
        var th = Math.max(0.5, o.size / 16), uy = y + o.size * 0.12;
        res.push({ closed: true, pts: [[x0b, uy], [x0b + Ln.w, uy], [x0b + Ln.w, uy + th], [x0b, uy + th]].map(function (q) { return { x: q[0], y: q[1], ix: null, iy: null, ox: null, oy: null }; }) });
      }
    }
    return res;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
