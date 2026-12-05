/* Vectra - bitmap tracing (raster -> vector paths): colour quantisation (k-means) + crack-following
   contour extraction + smoothing. Own implementation. MIT licence. */
(function (root) {
  'use strict';
  var T = {};
  // pixels: Uint8ClampedArray RGBA, returns {labels:Uint8Array (255 = transparent), palette:[[r,g,b]]}
  T.quantize = function (px, w, h, k) {
    var n = w * h, i, j, pts = [], step = Math.max(1, Math.floor(n / 6000));
    for (i = 0; i < n; i += step) if (px[i * 4 + 3] >= 128) pts.push([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
    var pal = [];
    if (!pts.length) return { labels: new Uint8Array(n).fill(255), palette: [] };
    // deterministic k-means++ style init: farthest point
    pal.push(pts[0].slice());
    while (pal.length < k) {
      var best = -1, bd = -1;
      for (i = 0; i < pts.length; i++) { var md = 1e12; for (j = 0; j < pal.length; j++) { var d = dist(pts[i], pal[j]); if (d < md) md = d; } if (md > bd) { bd = md; best = i; } }
      if (bd < 30) break; pal.push(pts[best].slice());
    }
    for (var it = 0; it < 8; it++) {
      var sum = pal.map(function () { return [0, 0, 0, 0]; });
      for (i = 0; i < pts.length; i++) { var c = nearest(pts[i], pal); sum[c][0] += pts[i][0]; sum[c][1] += pts[i][1]; sum[c][2] += pts[i][2]; sum[c][3]++; }
      for (j = 0; j < pal.length; j++) if (sum[j][3]) pal[j] = [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]];
    }
    var labels = new Uint8Array(n);
    for (i = 0; i < n; i++) labels[i] = px[i * 4 + 3] < 128 ? 255 : nearest([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]], pal);
    return { labels: labels, palette: pal.map(function (c) { return [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])]; }) };
  };
  function dist(a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return x * x + y * y + z * z; }
  function nearest(p, pal) { var b = 0, bd = 1e12; for (var j = 0; j < pal.length; j++) { var d = dist(p, pal[j]); if (d < bd) { bd = d; b = j; } } return b; }

  // mask: Uint8Array w*h (1 = inside). Returns closed loops [[x,y],...] on the pixel-corner grid, outer CCW-ish, holes opposite.
  T.maskLoops = function (mask, w, h) {
    var W1 = w + 1, next = {}, starts = [];
    function at(x, y) { return x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1; }
    function edge(x0, y0, x1, y1) { var k = y0 * W1 + x0; (next[k] = next[k] || []).push([x1, y1]); }
    var x, y;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) if (mask[y * w + x] === 1) {
      // inside on the right-hand side of travel direction (y down): clockwise around the pixel
      if (!at(x, y - 1)) edge(x, y, x + 1, y);
      if (!at(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) edge(x, y + 1, x, y);
    }
    var loops = [], keys = Object.keys(next);
    for (var ki = 0; ki < keys.length; ki++) {
      var sk = +keys[ki];
      while (next[sk] && next[sk].length) {
        var sx = sk % W1, sy = (sk - sx) / W1, loop = [[sx, sy]], cx = sx, cy = sy, dx = 0, dy = 0, guard = 0;
        var e = next[sk].pop(); dx = e[0] - cx; dy = e[1] - cy; cx = e[0]; cy = e[1];
        while (!(cx === sx && cy === sy) && guard++ < 4000000) {
          loop.push([cx, cy]);
          var lst = next[cy * W1 + cx]; if (!lst || !lst.length) break;
          var pick = 0;
          if (lst.length > 1) { // saddle: prefer a right turn (keeps diagonal pixels separate)
            var bestS = -9;
            for (var q = 0; q < lst.length; q++) { var ndx = lst[q][0] - cx, ndy = lst[q][1] - cy, cross = dx * ndy - dy * ndx; if (cross > bestS) { bestS = cross; pick = q; } }
          }
          var ne = lst.splice(pick, 1)[0]; dx = ne[0] - cx; dy = ne[1] - cy; cx = ne[0]; cy = ne[1];
        }
        if (loop.length > 3) loops.push(loop);
      }
    }
    return loops;
  };
  // drop collinear points
  function dropCollinear(l) {
    var out = [], n = l.length;
    for (var i = 0; i < n; i++) { var a = l[(i + n - 1) % n], b = l[i], c = l[(i + 1) % n]; if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0) out.push(b); }
    return out;
  }
  // smooth a closed polyline (Chaikin corner cutting), keeps area close
  T.smooth = function (l, passes) {
    l = dropCollinear(l);
    for (var p = 0; p < passes; p++) {
      var out = [], n = l.length;
      for (var i = 0; i < n; i++) { var a = l[i], b = l[(i + 1) % n]; out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
      l = out;
    }
    return l;
  };
  T.area = function (l) { var a = 0; for (var i = 0; i < l.length; i++) { var p = l[i], q = l[(i + 1) % l.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  root.VX = root.VX || {}; root.VX.trace = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof globalThis !== 'undefined' ? globalThis : this);
