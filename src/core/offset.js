/* Vectra - stroke outlining and path offset (inset/outset). Own implementation: the outline is the
   boolean union of one quad per segment + join/cap pieces. Original code, MIT licence. */
(function (root) {
  'use strict';
  var B = root.VX.bool, O = {};
  function circle(cx, cy, r, n) {
    var out = [], i; n = n || Math.max(12, Math.min(48, Math.ceil(Math.sqrt(r) * 8)));
    for (i = 0; i < n; i++) { var a = i / n * Math.PI * 2; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return out;
  }
  function ccw(p) { return B.area(p) < 0 ? p.slice().reverse() : p; }
  // dash a polyline: pattern array of lengths; returns open polylines
  O.dashPolyline = function (pts, closed, pat) {
    var P = pts.slice(); if (closed) P.push(pts[0]);
    var out = [], cur = null, i = 0, on = true, rem = pat[0], k;
    for (k = 1; k < P.length; k++) {
      var a = P[k - 1], b = P[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]), pos = 0;
      if (!L) continue;
      if (on && !cur) cur = [a];
      while (L - pos > rem) {
        pos += rem; var q = [a[0] + (b[0] - a[0]) * pos / L, a[1] + (b[1] - a[1]) * pos / L];
        if (on) { cur.push(q); out.push(cur); cur = null; } else cur = [q];
        on = !on; i = (i + 1) % pat.length; rem = pat[i];
      }
      rem -= L - pos; if (on && cur) cur.push(b);
    }
    if (on && cur && cur.length > 1) out.push(cur);
    return out;
  };
  function unionAll(list) {
    while (list.length > 1) {
      var next = [];
      for (var i = 0; i < list.length; i += 2) next.push(i + 1 < list.length ? B.boolOp(list[i], list[i + 1], 'union') : list[i]);
      list = next;
    }
    return list[0] || [];
  }
  // lines: [{pts, closed}], w: width. opts: join 'round'|'miter'|'bevel', cap 'butt'|'round'|'square'
  O.strokeOutline = function (lines, w, opts) {
    opts = opts || {}; var h = w / 2, pieces = [], join = opts.join || 'round', cap = opts.cap || 'butt';
    lines.forEach(function (ln) {
      var pts = ln.pts.filter(function (p, i, a) { return i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-9; });
      var n = pts.length; if (n < 2) { if (n === 1 && cap === 'round') pieces.push([circle(pts[0][0], pts[0][1], h)]); return; }
      var segs = n - 1 + (ln.closed ? 1 : 0), i;
      for (i = 0; i < segs; i++) {
        var a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (!L) continue;
        var ux = dx / L, uy = dy / L, nx = -uy * h, ny = ux * h, ax = a[0], ay = a[1], bx = b[0], by = b[1];
        if (!ln.closed && cap === 'square') { if (i === 0) { ax -= ux * h; ay -= uy * h; } if (i === segs - 1) { bx += ux * h; by += uy * h; } }
        pieces.push([ccw([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]])]);
      }
      for (i = 0; i < n; i++) {
        var isEnd = !ln.closed && (i === 0 || i === n - 1);
        if (isEnd) { if (cap === 'round') pieces.push([circle(pts[i][0], pts[i][1], h)]); continue; }
        var p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
        if (join === 'round') pieces.push([circle(p1[0], p1[1], h)]);
        else {
          var d1 = [p1[0] - p0[0], p1[1] - p0[1]], d2 = [p2[0] - p1[0], p2[1] - p1[1]], l1 = Math.hypot(d1[0], d1[1]) || 1, l2 = Math.hypot(d2[0], d2[1]) || 1;
          d1 = [d1[0] / l1, d1[1] / l1]; d2 = [d2[0] / l2, d2[1] / l2];
          var cr = d1[0] * d2[1] - d1[1] * d2[0], side = cr > 0 ? -1 : 1; // outer side
          var n1 = [-d1[1] * h * side, d1[0] * h * side], n2 = [-d2[1] * h * side, d2[0] * h * side];
          var A = [p1[0] + n1[0], p1[1] + n1[1]], Bp = [p1[0] + n2[0], p1[1] + n2[1]], poly = [[p1[0], p1[1]], A];
          var dot = d1[0] * d2[0] + d1[1] * d2[1];
          if (join === 'miter' && dot > -0.9) { // miter limit ~ 4
            var mx = n1[0] + n2[0], my = n1[1] + n2[1], k = 1 / (1 + (n1[0] * n2[0] + n1[1] * n2[1]) / (h * h));
            var tip = [p1[0] + mx * k * 1, p1[1] + my * k * 1];
            if (Math.hypot(tip[0] - p1[0], tip[1] - p1[1]) / h < 4) poly.push(tip);
          }
          poly.push(Bp);
          if (Math.abs(cr) > 1e-9 || dot < 0) pieces.push([ccw(poly)]);
        }
      }
    });
    return unionAll(pieces);
  };
  // closed polygon loops (evenodd set) offset by d (px). d>0 grows, d<0 shrinks.
  O.offset = function (loops, d, opts) {
    var ring = loops.map(function (p) { return { pts: p, closed: true }; });
    var st = O.strokeOutline(ring, Math.abs(d) * 2, opts);
    if (d > 0) return B.boolOp(loops, st, 'union');
    return B.boolOp(loops, st, 'subtract');
  };
  root.VX.offset = O;
  if (typeof module !== 'undefined') module.exports = O;
})(typeof globalThis !== 'undefined' ? globalThis : this);
