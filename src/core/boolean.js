/* Vectra - boolean path operations (own implementation: split at intersections, classify, stitch). MIT licence. */
(function (root) {
  'use strict';
  var EPS = 1e-9;

  function segIntersect(a, b, c, d) {
    var r0 = b[0] - a[0], r1 = b[1] - a[1], s0 = d[0] - c[0], s1 = d[1] - c[1];
    var den = r0 * s1 - r1 * s0;
    if (Math.abs(den) < EPS) return null;
    var t = ((c[0] - a[0]) * s1 - (c[1] - a[1]) * s0) / den;
    var u = ((c[0] - a[0]) * r1 - (c[1] - a[1]) * r0) / den;
    if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
    return { t: Math.min(1, Math.max(0, t)), u: Math.min(1, Math.max(0, u)) };
  }

  function edgesOf(polys) {
    var out = [];
    polys.forEach(function (p) {
      for (var i = 0; i < p.length; i++) out.push([p[i], p[(i + 1) % p.length]]);
    });
    return out;
  }

  // even-odd containment across all polygons
  function inside(polys, x, y) {
    var c = false;
    for (var k = 0; k < polys.length; k++) {
      var p = polys[k];
      for (var i = 0, j = p.length - 1; i < p.length; j = i++) {
        var yi = p[i][1], yj = p[j][1];
        if ((yi > y) !== (yj > y) && x < (p[j][0] - p[i][0]) * (y - yi) / (yj - yi) + p[i][0]) c = !c;
      }
    }
    return c;
  }

  function onBoundary(edges, x, y, tol) {
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i], dx = e[1][0] - e[0][0], dy = e[1][1] - e[0][1], l2 = dx * dx + dy * dy;
      var t = l2 ? ((x - e[0][0]) * dx + (y - e[0][1]) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      if (Math.hypot(x - (e[0][0] + t * dx), y - (e[0][1] + t * dy)) < tol) return true;
    }
    return false;
  }

  function splitAll(edges, others) {
    var out = [];
    edges.forEach(function (e) {
      var ts = [0, 1];
      for (var i = 0; i < others.length; i++) {
        var o = others[i];
        if (Math.max(e[0][0], e[1][0]) < Math.min(o[0][0], o[1][0]) - 1e-9 || Math.min(e[0][0], e[1][0]) > Math.max(o[0][0], o[1][0]) + 1e-9 ||
          Math.max(e[0][1], e[1][1]) < Math.min(o[0][1], o[1][1]) - 1e-9 || Math.min(e[0][1], e[1][1]) > Math.max(o[0][1], o[1][1]) + 1e-9) continue;
        var h = segIntersect(e[0], e[1], o[0], o[1]);
        if (h) ts.push(h.t);
      }
      ts.sort(function (a, b) { return a - b; });
      var prev = e[0];
      for (var k = 1; k < ts.length; k++) {
        if (ts[k] - ts[k - 1] < 1e-9) continue;
        var q = [e[0][0] + (e[1][0] - e[0][0]) * ts[k], e[0][1] + (e[1][1] - e[0][1]) * ts[k]];
        if (ts[k] === 1) q = e[1];
        out.push([prev, q]); prev = q;
      }
    });
    return out;
  }

  function key(p) { return Math.round(p[0] * 1000) + ',' + Math.round(p[1] * 1000); }

  function stitch(segs) {
    var adj = {}, pts = {};
    segs.forEach(function (s, i) {
      var a = key(s[0]), b = key(s[1]);
      if (a === b) return;
      pts[a] = s[0]; pts[b] = s[1];
      (adj[a] = adj[a] || []).push({ to: b, id: i });
      (adj[b] = adj[b] || []).push({ to: a, id: i });
    });
    var used = {}, loops = [];
    Object.keys(adj).forEach(function (start) {
      for (;;) {
        var first = null;
        for (var q = 0; q < adj[start].length; q++) if (!used[adj[start][q].id]) { first = adj[start][q]; break; }
        if (!first) break;
        var loop = [pts[start]], cur = start, e = first, ok = true;
        for (;;) {
          used[e.id] = true; cur = e.to;
          if (cur === start) break;
          loop.push(pts[cur]);
          var nxt = null, list = adj[cur];
          for (var z = 0; z < list.length; z++) if (!used[list[z].id]) { nxt = list[z]; break; }
          if (!nxt) { ok = false; break; }
          e = nxt;
        }
        if (ok && loop.length > 2) loops.push(loop);
      }
    });
    return loops;
  }

  function simplifyLoop(loop) {
    var out = [];
    for (var i = 0; i < loop.length; i++) {
      var a = loop[(i - 1 + loop.length) % loop.length], b = loop[i], c = loop[(i + 1) % loop.length];
      var cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cr) > 1e-7) out.push(b);
    }
    return out;
  }

  function area(l) { var s = 0; for (var i = 0; i < l.length; i++) { var j = (i + 1) % l.length; s += l[i][0] * l[j][1] - l[j][0] * l[i][1]; } return s / 2; }

  /**
   * op: 'union' | 'intersect' | 'subtract' (A minus B) | 'xor'
   * A, B: arrays of closed polylines (arrays of [x,y]).  Result: array of polylines, fill with even-odd.
   */
  function boolOp(A, B, op) {
    A = A.filter(function (p) { return p.length > 2; }); B = B.filter(function (p) { return p.length > 2; });
    if (!A.length || !B.length) {
      if (op === 'union' || op === 'xor') return A.concat(B).map(function (p) { return p.slice(); });
      if (op === 'subtract') return A.map(function (p) { return p.slice(); });
      return [];
    }
    var eA = edgesOf(A), eB = edgesOf(B);
    var sA = splitAll(eA, eB), sB = splitAll(eB, eA);
    var keep = [];
    var tol = 1e-6;
    function test(s, mine, other, otherEdges, isA) {
      var mx = (s[0][0] + s[1][0]) / 2, my = (s[0][1] + s[1][1]) / 2;
      if (onBoundary(otherEdges, mx, my, tol)) {
        if (!isA) return false; // coincident: decide using A's copy only
        var dx = s[1][0] - s[0][0], dy = s[1][1] - s[0][1], L = Math.hypot(dx, dy) || 1, nx = -dy / L * 1e-4, ny = dx / L * 1e-4;
        var ia = inside(A, mx + nx, my + ny), ib = inside(B, mx + nx, my + ny);
        var ia2 = inside(A, mx - nx, my - ny), ib2 = inside(B, mx - nx, my - ny);
        var same = (ia === ib) && (ia2 === ib2);
        if (op === 'union' || op === 'intersect') return same;
        if (op === 'subtract') return !same;
        return false;
      }
      var inO = inside(other, mx, my);
      if (op === 'union') return !inO;
      if (op === 'intersect') return inO;
      if (op === 'subtract') return isA ? !inO : inO;
      return true; // xor: keep everything, even-odd cancels
    }
    sA.forEach(function (s) { if (test(s, A, B, eB, true)) keep.push(s); });
    sB.forEach(function (s) { if (test(s, B, A, eA, false)) keep.push(s); });
    return stitch(keep).map(simplifyLoop).filter(function (l) { return l.length > 2 && Math.abs(area(l)) > 1e-6; });
  }

  var api = { boolOp: boolOp, inside: inside, area: area, segIntersect: segIntersect };
  root.VX = root.VX || {}; root.VX.bool = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
