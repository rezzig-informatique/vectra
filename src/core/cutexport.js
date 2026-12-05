/* Vectra - cutting-plotter / CAD exports: DXF (R12 ASCII), HPGL, cut-line SVG. Original code, MIT licence. */
(function (root) {
  'use strict';
  var G = root.VX.geom, M = root.VX.model;
  var MM = 25.4 / 96; // px -> mm

  // Collect closed/open polylines in page px (y down). Returns {lines:[{closed,pts}], skipped:{text,image}}
  function collect(doc, objs, tol) {
    var lines = [], skipped = { text: 0, image: 0 };
    function walk(o, mat) {
      if (o.hidden) return;
      var m = G.mul(mat, o.m || G.ID());
      if (o.type === 'group') { o.children.forEach(function (c) { walk(c, m); }); return; }
      if (o.type === 'text') { skipped.text++; return; }
      if (o.type === 'image') { skipped.image++; return; }
      if (o.type !== 'path') return;
      var subs = G.transformSubs(G.cloneSubs(o.subs), m);
      G.flatten(subs, tol || 0.1).forEach(function (s) { if (s.pts.length > 1) lines.push({ closed: s.closed, pts: s.pts }); });
    }
    (objs || M.allObjs(doc).filter(function (o) { return true; })).forEach(function (o) { walk(o, G.ID()); });
    return { lines: lines, skipped: skipped };
  }

  function dxf(doc, objs, opts) {
    opts = opts || {}; var c = collect(doc, objs, opts.tol), H = doc.page.h * MM, out = [];
    function g(code, val) { out.push(String(code)); out.push(String(val)); }
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 4); g(9, '$MEASUREMENT'); g(70, 1); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LAYER'); g(70, 1); g(0, 'LAYER'); g(2, 'CUT'); g(70, 0); g(62, 1); g(6, 'CONTINUOUS'); g(0, 'ENDTAB'); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    c.lines.forEach(function (l) {
      g(0, 'POLYLINE'); g(8, 'CUT'); g(66, 1); g(70, l.closed ? 1 : 0);
      l.pts.forEach(function (p) { g(0, 'VERTEX'); g(8, 'CUT'); g(10, (p[0] * MM).toFixed(4)); g(20, (H - p[1] * MM).toFixed(4)); g(30, 0); });
      g(0, 'SEQEND'); g(8, 'CUT');
    });
    g(0, 'ENDSEC'); g(0, 'EOF');
    return { text: out.join('\r\n') + '\r\n', count: c.lines.length, skipped: c.skipped };
  }

  // HPGL: 40 plotter units per mm, origin bottom-left of the page
  function hpgl(doc, objs, opts) {
    opts = opts || {}; var c = collect(doc, objs, opts.tol), H = doc.page.h * MM, U = 40, out = ['IN;', 'SP1;'];
    if (opts.speed) out.push('VS' + Math.round(opts.speed) + ';');
    if (opts.force) out.push('FS' + Math.round(opts.force) + ';');
    function xy(p) { return Math.round(p[0] * MM * U) + ',' + Math.round((H - p[1] * MM) * U); }
    c.lines.forEach(function (l) {
      var pts = l.pts.slice(); if (l.closed) pts.push(pts[0]);
      out.push('PU' + xy(pts[0]) + ';'); out.push('PD' + pts.slice(1).map(xy).join(',') + ';');
    });
    out.push('PU;', 'SP0;', 'IN;');
    return { text: out.join('\n') + '\n', count: c.lines.length, skipped: c.skipped };
  }

  // Cut-line SVG: stroke only, hairline red, no fill, mm units, ready for vinyl cutter software
  function cutSVG(doc, objs, opts) {
    opts = opts || {}; var c = collect(doc, objs, opts.tol), W = doc.page.w * MM, H = doc.page.h * MM;
    var d = c.lines.map(function (l) {
      return 'M' + l.pts.map(function (p) { return (p[0] * MM).toFixed(3) + ' ' + (p[1] * MM).toFixed(3); }).join('L') + (l.closed ? 'Z' : '');
    }).join('');
    var svg = '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="' + W.toFixed(3) + 'mm" height="' + H.toFixed(3) + 'mm" viewBox="0 0 ' + W.toFixed(3) + ' ' + H.toFixed(3) + '">' +
      '<path d="' + d + '" fill="none" stroke="#ff0000" stroke-width="0.1"/></svg>';
    return { text: svg, count: c.lines.length, skipped: c.skipped };
  }

  var api = { collect: collect, dxf: dxf, hpgl: hpgl, cutSVG: cutSVG, MM: MM };
  root.VX.cut = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
