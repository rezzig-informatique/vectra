/* Vectra - geometry core. Original code, MIT licence. */
(function (root) {
  'use strict';
  var G = {};

  // ---------- matrices [a,b,c,d,e,f] ----------
  G.ID = function () { return [1, 0, 0, 1, 0, 0]; };
  G.mul = function (m, n) { // m * n (apply n first, then m)
    return [
      m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
    ];
  };
  G.inv = function (m) {
    var det = m[0] * m[3] - m[1] * m[2];
    if (!det) return G.ID();
    return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
      (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
  };
  G.apply = function (m, x, y) { return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }; };
  G.translate = function (x, y) { return [1, 0, 0, 1, x, y]; };
  G.scale = function (sx, sy, cx, cy) {
    cx = cx || 0; cy = cy || 0;
    return [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
  };
  G.rotate = function (deg, cx, cy) {
    var r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    cx = cx || 0; cy = cy || 0;
    return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
  };
  G.isIdentity = function (m) { return !m || (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0); };
  G.parseTransform = function (str) {
    var m = G.ID();
    if (!str) return m;
    var re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g, t;
    while ((t = re.exec(str))) {
      var a = t[2].split(/[\s,]+/).filter(function (s) { return s !== ''; }).map(parseFloat), n;
      switch (t[1]) {
        case 'matrix': n = a.length === 6 ? a : G.ID(); break;
        case 'translate': n = G.translate(a[0] || 0, a.length > 1 ? a[1] : 0); break;
        case 'scale': n = G.scale(a[0], a.length > 1 ? a[1] : a[0]); break;
        case 'rotate': n = G.rotate(a[0] || 0, a[1] || 0, a[2] || 0); break;
        case 'skewX': n = [1, 0, Math.tan((a[0] || 0) * Math.PI / 180), 1, 0, 0]; break;
        default: n = [1, Math.tan((a[0] || 0) * Math.PI / 180), 0, 1, 0, 0];
      }
      m = G.mul(m, n);
    }
    return m;
  };

  // ---------- number formatting ----------
  G.num = function (v) { var r = Math.round(v * 1000) / 1000; return String(r === 0 ? 0 : r); };

  // ---------- path model ----------
  // subpath = { closed:bool, pts:[ {x,y, ix,iy, ox,oy} ] }   (ix/iy = in handle, ox/oy = out handle, absolute; null if none)
  function P(x, y) { return { x: x, y: y, ix: null, iy: null, ox: null, oy: null }; }
  G.pt = P;

  function arcToCubics(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
    var out = [];
    if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]];
    rx = Math.abs(rx); ry = Math.abs(ry);
    var r = phi * Math.PI / 180, cp = Math.cos(r), sp = Math.sin(r);
    var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
    var x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    var lam = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry);
    if (lam > 1) { var s = Math.sqrt(lam); rx *= s; ry *= s; }
    var num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    var den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    var co = Math.sqrt(Math.max(0, num / den)) * (fa === fs ? -1 : 1);
    var cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    var cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
    function ang(ux, uy, vx, vy) {
      var a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a;
    }
    var th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    var dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dth > 0) dth -= 2 * Math.PI;
    if (fs && dth < 0) dth += 2 * Math.PI;
    var segs = Math.max(1, Math.ceil(Math.abs(dth) / (Math.PI / 2) - 1e-9));
    var d = dth / segs, t = 4 / 3 * Math.tan(d / 4);
    for (var i = 0; i < segs; i++) {
      var a1 = th1 + i * d, a2 = a1 + d;
      var c1 = Math.cos(a1), s1 = Math.sin(a1), c2 = Math.cos(a2), s2 = Math.sin(a2);
      var p = [[c1 - t * s1, s1 + t * c1], [c2 + t * s2, s2 - t * c2], [c2, s2]];
      var q = p.map(function (u) {
        var X = u[0] * rx, Y = u[1] * ry;
        return [cp * X - sp * Y + cx, sp * X + cp * Y + cy];
      });
      out.push([q[0][0], q[0][1], q[1][0], q[1][1], q[2][0], q[2][1]]);
    }
    return out;
  }

  // Parse an SVG path "d" string into subpaths.
  G.parsePath = function (d) {
    var tokens = (d || '').match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
    var i = 0, subs = [], cur = null, cx = 0, cy = 0, sx = 0, sy = 0, cmd = '', lastC = null, lastQ = null;
    function nx() { return parseFloat(tokens[i++]); }
    function isNum() { return i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]); }
    function start(x, y) { cur = { closed: false, pts: [P(x, y)] }; subs.push(cur); }
    function line(x, y) { if (!cur) start(cx, cy); cur.pts.push(P(x, y)); }
    function cubic(x1, y1, x2, y2, x, y) {
      if (!cur) start(cx, cy);
      var last = cur.pts[cur.pts.length - 1];
      last.ox = x1; last.oy = y1;
      var p = P(x, y); p.ix = x2; p.iy = y2; cur.pts.push(p);
    }
    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i])) cmd = tokens[i++];
      else if (!cmd) break;
      var rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? cx : 0, oy = rel ? cy : 0;
      if (C === 'Z') {
        if (cur) { cur.closed = true; cx = sx; cy = sy; cur = null; }
        lastC = lastQ = null; continue;
      }
      if (!isNum()) { if (C !== 'Z') { i++; } continue; }
      var x, y, x1, y1, x2, y2;
      switch (C) {
        case 'M': x = nx() + ox; y = nx() + oy; start(x, y); cx = sx = x; cy = sy = y; cmd = rel ? 'l' : 'L'; lastC = lastQ = null; break;
        case 'L': x = nx() + ox; y = nx() + oy; line(x, y); cx = x; cy = y; lastC = lastQ = null; break;
        case 'H': x = nx() + ox; line(x, cy); cx = x; lastC = lastQ = null; break;
        case 'V': y = nx() + oy; line(cx, y); cy = y; lastC = lastQ = null; break;
        case 'C': x1 = nx() + ox; y1 = nx() + oy; x2 = nx() + ox; y2 = nx() + oy; x = nx() + ox; y = nx() + oy;
          cubic(x1, y1, x2, y2, x, y); lastC = [x2, y2]; lastQ = null; cx = x; cy = y; break;
        case 'S': x2 = nx() + ox; y2 = nx() + oy; x = nx() + ox; y = nx() + oy;
          x1 = lastC ? 2 * cx - lastC[0] : cx; y1 = lastC ? 2 * cy - lastC[1] : cy;
          cubic(x1, y1, x2, y2, x, y); lastC = [x2, y2]; lastQ = null; cx = x; cy = y; break;
        case 'Q': x1 = nx() + ox; y1 = nx() + oy; x = nx() + ox; y = nx() + oy;
          cubic(cx + 2 / 3 * (x1 - cx), cy + 2 / 3 * (y1 - cy), x + 2 / 3 * (x1 - x), y + 2 / 3 * (y1 - y), x, y);
          lastQ = [x1, y1]; lastC = null; cx = x; cy = y; break;
        case 'T': x = nx() + ox; y = nx() + oy;
          x1 = lastQ ? 2 * cx - lastQ[0] : cx; y1 = lastQ ? 2 * cy - lastQ[1] : cy;
          cubic(cx + 2 / 3 * (x1 - cx), cy + 2 / 3 * (y1 - cy), x + 2 / 3 * (x1 - x), y + 2 / 3 * (y1 - y), x, y);
          lastQ = [x1, y1]; lastC = null; cx = x; cy = y; break;
        case 'A': var rx = nx(), ry = nx(), ph = nx(), fa = nx(), fs = nx(); x = nx() + ox; y = nx() + oy;
          arcToCubics(cx, cy, rx, ry, ph, fa ? 1 : 0, fs ? 1 : 0, x, y).forEach(function (c) { cubic(c[0], c[1], c[2], c[3], c[4], c[5]); });
          cx = x; cy = y; lastC = lastQ = null; break;
        default: i++;
      }
    }
    return subs.filter(function (s) { return s.pts.length > 0; });
  };

  // Serialize subpaths into an SVG path "d".
  G.pathToD = function (subs) {
    var out = [];
    subs.forEach(function (s) {
      var n = s.pts.length; if (!n) return;
      out.push('M' + G.num(s.pts[0].x) + ' ' + G.num(s.pts[0].y));
      function seg(a, b) {
        if (a.ox === null && b.ix === null) out.push('L' + G.num(b.x) + ' ' + G.num(b.y));
        else out.push('C' + G.num(a.ox !== null ? a.ox : a.x) + ' ' + G.num(a.oy !== null ? a.oy : a.y) + ' ' +
          G.num(b.ix !== null ? b.ix : b.x) + ' ' + G.num(b.iy !== null ? b.iy : b.y) + ' ' + G.num(b.x) + ' ' + G.num(b.y));
      }
      for (var i = 1; i < n; i++) seg(s.pts[i - 1], s.pts[i]);
      if (s.closed) { if (n > 1) seg(s.pts[n - 1], s.pts[0]); out.push('Z'); }
    });
    return out.join('');
  };

  G.cloneSubs = function (subs) { return JSON.parse(JSON.stringify(subs)); };

  G.transformSubs = function (subs, m) {
    subs.forEach(function (s) {
      s.pts.forEach(function (p) {
        var a = G.apply(m, p.x, p.y); p.x = a.x; p.y = a.y;
        if (p.ix !== null) { a = G.apply(m, p.ix, p.iy); p.ix = a.x; p.iy = a.y; }
        if (p.ox !== null) { a = G.apply(m, p.ox, p.oy); p.ox = a.x; p.oy = a.y; }
      });
    });
    return subs;
  };

  // ---------- bezier helpers ----------
  function cubicAt(p0, p1, p2, p3, t) {
    var u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
  }
  G.cubicPoint = function (a, b, c, d, t) { return { x: cubicAt(a.x, b.x, c.x, d.x, t), y: cubicAt(a.y, b.y, c.y, d.y, t) }; };

  // Flatten subpaths to polylines: [{closed, pts:[[x,y],..]}]
  G.flatten = function (subs, tol) {
    tol = tol || 0.25;
    return subs.map(function (s) {
      var out = [], n = s.pts.length;
      if (!n) return { closed: s.closed, pts: out };
      out.push([s.pts[0].x, s.pts[0].y]);
      function seg(a, b) {
        if (a.ox === null && b.ix === null) { out.push([b.x, b.y]); return; }
        var c1 = { x: a.ox !== null ? a.ox : a.x, y: a.oy !== null ? a.oy : a.y };
        var c2 = { x: b.ix !== null ? b.ix : b.x, y: b.iy !== null ? b.iy : b.y };
        var len = Math.hypot(c1.x - a.x, c1.y - a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(b.x - c2.x, b.y - c2.y);
        var steps = Math.max(4, Math.min(80, Math.ceil(Math.sqrt(len / tol) * 1.2)));
        for (var k = 1; k <= steps; k++) { var q = G.cubicPoint(a, c1, c2, b, k / steps); out.push([q.x, q.y]); }
      }
      for (var i = 1; i < n; i++) seg(s.pts[i - 1], s.pts[i]);
      if (s.closed && n > 1) { seg(s.pts[n - 1], s.pts[0]); }
      if (s.closed && out.length > 1) {
        var f = out[0], l = out[out.length - 1];
        if (Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) out.pop();
      }
      return { closed: s.closed, pts: out };
    });
  };

  G.polysToSubs = function (polys) {
    return polys.filter(function (p) { return p.length > 2; }).map(function (p) {
      return { closed: true, pts: p.map(function (q) { return P(q[0], q[1]); }) };
    });
  };

  // bounding box of subpaths (curves sampled), optional matrix
  G.subsBBox = function (subs, m) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    G.flatten(subs, 0.5).forEach(function (s) {
      s.pts.forEach(function (p) {
        var q = m ? G.apply(m, p[0], p[1]) : { x: p[0], y: p[1] };
        if (q.x < x0) x0 = q.x; if (q.y < y0) y0 = q.y; if (q.x > x1) x1 = q.x; if (q.y > y1) y1 = q.y;
      });
    });
    if (x0 === Infinity) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };

  // ---------- primitive shapes -> subpaths ----------
  var K = 0.5522847498307936;
  G.rectSubs = function (x, y, w, h, r) {
    r = Math.max(0, Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2));
    if (!r) return [{ closed: true, pts: [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)] }];
    // simple explicit construction: straight edges + corner curves
    var s = { closed: true, pts: [] };
    function node(px, py, ix, iy, ox, oy) { var t = P(px, py); t.ix = ix; t.iy = iy; t.ox = ox; t.oy = oy; s.pts.push(t); }
    node(x + r, y, null, null, null, null);
    node(x + w - r, y, null, null, x + w - r + r * K, y);
    node(x + w, y + r, x + w, y + r - r * K, null, null);
    node(x + w, y + h - r, null, null, x + w, y + h - r + r * K);
    node(x + w - r, y + h, x + w - r + r * K, y + h, null, null);
    node(x + r, y + h, null, null, x + r - r * K, y + h);
    node(x, y + h - r, x, y + h - r + r * K, null, null);
    node(x, y + r, null, null, x, y + r - r * K);
    // last->first closing curve uses first.ix
    s.pts[0].ix = x + r - r * K; s.pts[0].iy = y;
    return [s];
  };
  G.ellipseSubs = function (cx, cy, rx, ry) {
    var kx = rx * K, ky = ry * K;
    function n(x, y, ix, iy, ox, oy) { var t = P(x, y); t.ix = ix; t.iy = iy; t.ox = ox; t.oy = oy; return t; }
    return [{
      closed: true, pts: [
        n(cx, cy - ry, cx - kx, cy - ry, cx + kx, cy - ry),
        n(cx + rx, cy, cx + rx, cy - ky, cx + rx, cy + ky),
        n(cx, cy + ry, cx + kx, cy + ry, cx - kx, cy + ry),
        n(cx - rx, cy, cx - rx, cy + ky, cx - rx, cy - ky)
      ]
    }];
  };
  G.polygonSubs = function (cx, cy, rx, ry, n, rot) {
    var pts = []; rot = rot === undefined ? -Math.PI / 2 : rot;
    for (var i = 0; i < n; i++) { var a = rot + i * 2 * Math.PI / n; pts.push(P(cx + rx * Math.cos(a), cy + ry * Math.sin(a))); }
    return [{ closed: true, pts: pts }];
  };
  G.starSubs = function (cx, cy, rx, ry, n, ratio, rot) {
    var pts = []; rot = rot === undefined ? -Math.PI / 2 : rot;
    for (var i = 0; i < n * 2; i++) {
      var a = rot + i * Math.PI / n, k = i % 2 ? ratio : 1;
      pts.push(P(cx + rx * k * Math.cos(a), cy + ry * k * Math.sin(a)));
    }
    return [{ closed: true, pts: pts }];
  };

  // ---------- smoothing freehand points (Schneider-style fit, own implementation) ----------
  G.simplifyPoints = function (pts, tol) {
    if (pts.length < 3) return pts.slice();
    var keep = new Array(pts.length).fill(false); keep[0] = keep[pts.length - 1] = true;
    (function rdp(a, b) {
      var maxd = 0, idx = -1, A = pts[a], B = pts[b], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1e-9;
      for (var i = a + 1; i < b; i++) {
        var d = Math.abs((pts[i][0] - A[0]) * dy - (pts[i][1] - A[1]) * dx) / L;
        if (d > maxd) { maxd = d; idx = i; }
      }
      if (maxd > tol && idx > 0) { keep[idx] = true; rdp(a, idx); rdp(idx, b); }
    })(0, pts.length - 1);
    return pts.filter(function (_, i) { return keep[i]; });
  };
  // turn polyline into smooth Catmull-Rom -> Bezier subpath
  G.smoothSubpath = function (pts, closed) {
    var n = pts.length, out = pts.map(function (p) { return P(p[0], p[1]); });
    if (n < 3) return { closed: closed, pts: out };
    for (var i = 0; i < n; i++) {
      var p0 = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], p1 = pts[i], p2 = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      var t = 1 / 6, dx = (p2[0] - p0[0]) * t, dy = (p2[1] - p0[1]) * t;
      if (closed || i > 0) { out[i].ix = p1[0] - dx; out[i].iy = p1[1] - dy; }
      if (closed || i < n - 1) { out[i].ox = p1[0] + dx; out[i].oy = p1[1] + dy; }
    }
    return { closed: closed, pts: out };
  };

  // distance from point to segment
  G.distSeg = function (px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };

  // split a segment of a subpath at parameter t (inserting a node)
  G.splitSegment = function (sub, i, t) {
    var a = sub.pts[i], b = sub.pts[(i + 1) % sub.pts.length];
    var c1 = { x: a.ox !== null ? a.ox : a.x, y: a.oy !== null ? a.oy : a.y };
    var c2 = { x: b.ix !== null ? b.ix : b.x, y: b.iy !== null ? b.iy : b.y };
    function L(p, q) { return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }; }
    var ab = L(a, c1), bc = L(c1, c2), cd = L(c2, b), abc = L(ab, bc), bcd = L(bc, cd), m = L(abc, bcd);
    var straight = a.ox === null && b.ix === null;
    var np = P(m.x, m.y);
    if (!straight) { np.ix = abc.x; np.iy = abc.y; np.ox = bcd.x; np.oy = bcd.y; a.ox = ab.x; a.oy = ab.y; b.ix = cd.x; b.iy = cd.y; }
    sub.pts.splice(i + 1, 0, np);
    return np;
  };

  // nearest point on subpath (flatten-based): returns {seg, t, dist}
  G.nearestOnSub = function (sub, x, y) {
    var best = { seg: -1, t: 0, dist: Infinity }, n = sub.pts.length, cnt = sub.closed ? n : n - 1;
    for (var i = 0; i < cnt; i++) {
      var a = sub.pts[i], b = sub.pts[(i + 1) % n];
      var c1 = { x: a.ox !== null ? a.ox : a.x, y: a.oy !== null ? a.oy : a.y };
      var c2 = { x: b.ix !== null ? b.ix : b.x, y: b.iy !== null ? b.iy : b.y };
      var prev = { x: a.x, y: a.y }, N = 24;
      for (var k = 1; k <= N; k++) {
        var q = G.cubicPoint(a, c1, c2, b, k / N);
        var d = G.distSeg(x, y, prev.x, prev.y, q.x, q.y);
        if (d < best.dist) {
          var dx = q.x - prev.x, dy = q.y - prev.y, l2 = dx * dx + dy * dy;
          var u = l2 ? Math.max(0, Math.min(1, ((x - prev.x) * dx + (y - prev.y) * dy) / l2)) : 0;
          best = { seg: i, t: (k - 1 + u) / N, dist: d };
        }
        prev = q;
      }
    }
    return best;
  };


  // ---------- curve fitting (own implementation of least-squares cubic Bezier fitting) ----------
  function v(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1]; }
  function norm(a) { var l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; }
  function bez(c, t) {
    var u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t;
    return [a * c[0][0] + b * c[1][0] + d * c[2][0] + e * c[3][0], a * c[0][1] + b * c[1][1] + d * c[2][1] + e * c[3][1]];
  }
  function bezD1(c, t) {
    var u = 1 - t;
    return [3 * u * u * (c[1][0] - c[0][0]) + 6 * u * t * (c[2][0] - c[1][0]) + 3 * t * t * (c[3][0] - c[2][0]), 3 * u * u * (c[1][1] - c[0][1]) + 6 * u * t * (c[2][1] - c[1][1]) + 3 * t * t * (c[3][1] - c[2][1])];
  }
  function bezD2(c, t) {
    var u = 1 - t;
    return [6 * u * (c[2][0] - 2 * c[1][0] + c[0][0]) + 6 * t * (c[3][0] - 2 * c[2][0] + c[1][0]), 6 * u * (c[2][1] - 2 * c[1][1] + c[0][1]) + 6 * t * (c[3][1] - 2 * c[2][1] + c[1][1])];
  }
  function chordParam(P) {
    var u = [0]; for (var i = 1; i < P.length; i++) u.push(u[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    var L = u[u.length - 1] || 1; return u.map(function (x) { return x / L; });
  }
  function genBezier(P, u, t1, t2) {
    var n = P.length, p0 = P[0], p3 = P[n - 1], C00 = 0, C01 = 0, C11 = 0, X0 = 0, X1 = 0;
    for (var i = 0; i < n; i++) {
      var t = u[i], m = 1 - t, b0 = m * m * m, b1 = 3 * m * m * t, b2 = 3 * m * t * t, b3 = t * t * t;
      var A1 = [t1[0] * b1, t1[1] * b1], A2 = [t2[0] * b2, t2[1] * b2];
      C00 += dot(A1, A1); C01 += dot(A1, A2); C11 += dot(A2, A2);
      var tmp = [P[i][0] - (p0[0] * (b0 + b1) + p3[0] * (b2 + b3)), P[i][1] - (p0[1] * (b0 + b1) + p3[1] * (b2 + b3))];
      X0 += dot(A1, tmp); X1 += dot(A2, tmp);
    }
    var det = C00 * C11 - C01 * C01, a1 = 0, a2 = 0;
    if (Math.abs(det) > 1e-12) { a1 = (X0 * C11 - X1 * C01) / det; a2 = (C00 * X1 - C01 * X0) / det; }
    var seg = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]), eps = 1e-6 * seg;
    if (a1 < eps || a2 < eps) { a1 = a2 = seg / 3; }
    return [p0, [p0[0] + t1[0] * a1, p0[1] + t1[1] * a1], [p3[0] + t2[0] * a2, p3[1] + t2[1] * a2], p3];
  }
  function maxErr(P, c, u) {
    var m = 0, idx = Math.floor(P.length / 2);
    for (var i = 1; i < P.length - 1; i++) { var q = bez(c, u[i]), d = (q[0] - P[i][0]) * (q[0] - P[i][0]) + (q[1] - P[i][1]) * (q[1] - P[i][1]); if (d >= m) { m = d; idx = i; } }
    return { err: m, idx: idx };
  }
  function reparam(P, u, c) {
    return u.map(function (t, i) {
      var q = bez(c, t), d1 = bezD1(c, t), d2 = bezD2(c, t), num = (q[0] - P[i][0]) * d1[0] + (q[1] - P[i][1]) * d1[1];
      var den = d1[0] * d1[0] + d1[1] * d1[1] + (q[0] - P[i][0]) * d2[0] + (q[1] - P[i][1]) * d2[1];
      return Math.abs(den) < 1e-12 ? t : Math.max(0, Math.min(1, t - num / den));
    });
  }
  function fitRec(P, t1, t2, err, out, depth) {
    if (P.length === 2) { var d = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) / 3; out.push([P[0], [P[0][0] + t1[0] * d, P[0][1] + t1[1] * d], [P[1][0] + t2[0] * d, P[1][1] + t2[1] * d], P[1]]); return; }
    var u = chordParam(P), c = genBezier(P, u, t1, t2), me = maxErr(P, c, u);
    if (me.err < err * err) { out.push(c); return; }
    if (me.err < err * err * 16) {
      for (var k = 0; k < 4; k++) { u = reparam(P, u, c); c = genBezier(P, u, t1, t2); me = maxErr(P, c, u); if (me.err < err * err) { out.push(c); return; } }
    }
    if (depth > 12) { out.push(c); return; }
    var mid = Math.max(1, Math.min(P.length - 2, me.idx)), tc = norm(v(P[mid - 1], P[mid + 1]));
    fitRec(P.slice(0, mid + 1), t1, tc, err, out, depth + 1);
    fitRec(P.slice(mid), [-tc[0], -tc[1]], t2, err, out, depth + 1);
  }
  // fit an open run of points; returns array of [p0,c1,c2,p3]
  G.fitRun = function (P, err) {
    var out = [];
    if (P.length < 2) return out;
    var A = P[0], Bp = P[P.length - 1], maxd = 0;
    for (var i = 1; i < P.length - 1; i++) maxd = Math.max(maxd, G.distSeg(P[i][0], P[i][1], A[0], A[1], Bp[0], Bp[1]));
    if (maxd < err * 0.25) return [[A, null, null, Bp]]; // straight line
    var k = Math.min(3, P.length - 1);
    fitRec(P, norm(v(P[k], P[0])), norm(v(P[P.length - 1 - k], P[P.length - 1])), err, out, 0);
    return out;
  };
  // turn a dense closed polyline into a subpath of beziers + straight edges, keeping corners sharp
  G.refitLoop = function (loop, err) {
    err = err || 0.35;
    // densify long straight edges so corner detection looks at real local direction
    var dl = [], seg = Math.max(1.5, err * 5);
    for (var di = 0; di < loop.length; di++) {
      var da = loop[di], db = loop[(di + 1) % loop.length], dd = Math.hypot(db[0] - da[0], db[1] - da[1]), dn = Math.max(1, Math.ceil(dd / seg));
      for (var dk = 0; dk < dn; dk++) dl.push([da[0] + (db[0] - da[0]) * dk / dn, da[1] + (db[1] - da[1]) * dk / dn]);
    }
    loop = dl;
    var n = loop.length; if (n < 5) return { closed: true, pts: loop.map(function (p) { return P(p[0], p[1]); }) };
    var corners = [], k = Math.min(3, Math.floor(n / 6) || 1);
    for (var i = 0; i < n; i++) {
      var a = loop[(i - k + n) % n], b = loop[i], c = loop[(i + k) % n];
      var d1 = norm(v(b, a)), d2 = norm(v(c, b)), ang = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2)))) * 180 / Math.PI;
      if (ang > 38) corners.push({ i: i, ang: ang });
    }
    // keep local maxima of corner angle
    var cs = corners.filter(function (c, j) {
      for (var q = 1; q <= k; q++) { var l = corners.filter(function (x) { return x.i === (c.i - q + n) % n || x.i === (c.i + q) % n; }); if (l.some(function (x) { return x.ang > c.ang; })) return false; }
      return true;
    }).map(function (c) { return c.i; });
    if (cs.length === 0) cs = [0, Math.floor(n / 2)];
    cs.sort(function (a, b) { return a - b; });
    var smoothJoin = corners.length === 0, sub = { closed: true, pts: [] }, segsAll = [];
    for (var s = 0; s < cs.length; s++) {
      var i0 = cs[s], i1 = cs[(s + 1) % cs.length], run = [], j = i0;
      for (;;) { run.push(loop[j]); if (j === i1 && run.length > 1) break; j = (j + 1) % n; if (run.length > n + 1) break; }
      if (cs.length === 1) run.push(loop[i0]);
      var fitted = G.fitRun(run, err);
      segsAll.push(fitted);
    }
    segsAll.forEach(function (segs) {
      segs.forEach(function (c) {
        var p = P(c[0][0], c[0][1]); p.ox = c[1] ? c[1][0] : null; p.oy = c[1] ? c[1][1] : null; p._in = c[2];
        sub.pts.push(p);
      });
    });
    // assign incoming handles from previous segment
    var N = sub.pts.length;
    for (var q = 0; q < N; q++) {
      var prev = sub.pts[(q - 1 + N) % N];
      if (prev._in) { sub.pts[q].ix = prev._in[0]; sub.pts[q].iy = prev._in[1]; }
    }
    sub.pts.forEach(function (p) { delete p._in; });
    return sub;
  };

  root.VX = root.VX || {}; root.VX.geom = G;
  if (typeof module !== 'undefined') module.exports = G;
})(typeof globalThis !== 'undefined' ? globalThis : this);
