/* The Clean Field Contract: map story, charts and controls. Needs d3 7.9, topojson-client 3.1, geo.js and data.js. */
(function () {
  'use strict';
  var D = window.CFC_DATA, G = window.CFC_GEO, d3 = window.d3, topojson = window.topojson;
  if (!D || !G || !d3 || !topojson) return;

  var root = document.documentElement;
  root.classList.add('js');
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var splitMQ = window.matchMedia('(max-width: 899px) and (orientation: portrait)');   // upright phones and tablets: map above, text below
  var smallMQ = window.matchMedia('(max-width: 899px)');                                // small screens: lighter images, shorter flights
  var C = Math.cos(30 * Math.PI / 180);           // projection: x = lon * cos(30 deg), y = -lat
  var KM_PER_DEG = 111.2;
  var SEASON_DAYS = 77;                            // 15 September to 30 November
  var REF_SEASON = 2021;                           // the season the text compares with
  var fmt = d3.format(',');
  var inr = function (v) { return '\u20b9' + Math.round(v).toLocaleString('en-IN'); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var tok = function (n) { return getComputedStyle(root).getPropertyValue(n).trim(); };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  function seasonDate(season, day) { return new Date(Date.UTC(season, 8, 15 + day)); }
  function isoDate(s) { return new Date(s + 'T00:00:00Z'); }
  function longDate(dt) { return dt.getUTCDate() + ' ' + MONTHS[dt.getUTCMonth()] + ' ' + dt.getUTCFullYear(); }
  function shortDate(dt) { return dt.getUTCDate() + ' ' + MONTHS[dt.getUTCMonth()].slice(0, 3); }
  function roundAbout(v) { return v >= 10000 ? Math.round(v / 100) * 100 : Math.round(v / 10) * 10; }

  /* ------------------------------------------------------------ geometry */
  var IN = window.CFC_INDIA || null;
  var districtsObj = G.objects.districts, statesObj = G.objects.states;
  var F = {
    districts: topojson.feature(G, districtsObj).features,
    states: topojson.feature(G, statesObj).features,
    land: topojson.feature(G, G.objects.land),
    rivers: topojson.feature(G, G.objects.rivers).features.filter(function (f) {
      return ['Sutlej', 'Beas', 'Ravi', 'Yamuna', 'Ganges', 'Chenab', 'Jhelum', 'Indus'].indexOf(f.properties.name) >= 0;
    })
  };
  var stateNamed = function (n) { return F.states.filter(function (f) { return f.properties.name === n; })[0]; };
  var punjab = stateNamed('PUNJAB');
  var stateMesh = topojson.mesh(G, statesObj, function (a, b) { return a !== b; });
  var districtMesh = topojson.mesh(G, districtsObj, function (a, b) { return a !== b; });
  var sixFeatures = { type: 'FeatureCollection', features: F.districts.filter(function (f) { return f.properties.six; }) };
  var sixOutline = topojson.mesh(G, districtsObj, function (a, b) {
    return (a === b && a.properties.six) || (a !== b && a.properties.six !== b.properties.six);
  });
  var india = IN ? IN.outline : null, indiaStates = IN ? IN.states : null;
  var riversFC = { type: 'FeatureCollection', features: F.rivers };
  var FIELD = (D.field && D.field.bounds) || [75.35, 29.95, 76.35, 30.55];
  var put = function (k, v) { document.querySelectorAll('[data-live="' + k + '"]').forEach(function (el) { el.textContent = v; }); };

  /* ------------------------------------------------------------ stage: drawn in screen pixels; during a flight one picture moves, then all is redrawn */
  var stageEl = document.getElementById('stage');
  var mapOK = !!stageEl;
  var W = 0, H = 0, dpr = 1, cam = null, base = null, flight = null, flying = false, active = -1, focus = null;
  var svgBase, gSatImgs, dimRect, canvas, ctx, scarCanvas, sctx, windCanvas, wctx, svgTop, gGrat, gLabels, gFocus, gScale, gInset, hud, credit, photo;
  var layers = {};
  var assets = { sat: [], photo: null, field: null };
  var fires = { A: null, B: null, meta: null };
  var wind = { lines: [], widths: [], measured: false, on: false, raf: 0, dash: 0, t: 0 };
  var scars = { img: null, rec: null, bitmap: null, colour: '', on: false };
  var burntData = null;
  var fireState = { key: null, dayMax: SEASON_DAYS - 1 };
  var fireDrawn = { key: '', day: -1 };
  var hudHTML = '';
  var stepEls = Array.prototype.slice.call(document.querySelectorAll('.step'));
  var cssFly = smallMQ.matches || window.matchMedia('(pointer: coarse)').matches;   // phones move one picture during a flight

  var screenT = d3.geoTransform({ point: function (lon, lat) { this.stream.point(cam.tx + cam.k * lon * C, cam.ty - cam.k * lat); } });
  var spath = d3.geoPath(screenT);
  if (spath.digits) spath.digits(1);
  var P = function (lon, lat) { return [cam.tx + cam.k * lon * C, cam.ty - cam.k * lat]; };

  var BOUNDS = {
    wide: [[66.0, 6.5], [99.0, 37.6]],
    north: [[68.5, 22.5], [89.5, 35.6]],
    plain: [[72.3, 27.4], [79.7, 33.1]],
    punjab: [[73.8, 29.5], [77.0, 32.55]],
    six: [[74.75, 29.8], [76.85, 31.2]]
  };
  var WIDE_LINES = ['indiaStates', 'indiaLine'];
  var PB_LAYERS = ['land', 'indiaFill', 'pbBase', 'rivers', 'states', 'districts', 'punjabLine', 'indiaLine'];
  var STEPS = [
    { view: 'wide', sat: ['bm', 'viirs'], layers: ['land', 'indiaFill', 'punjabFill'].concat(WIDE_LINES), labels: 'wide' },
    { view: 'north', sat: ['bm', 'viirs'], layers: ['land', 'indiaFill', 'punjabFill', 'rivers'].concat(WIDE_LINES), labels: 'north' },
    { view: 'plain', sat: ['viirs'], layers: ['land', 'indiaFill', 'rivers', 'punjabLine'].concat(WIDE_LINES), labels: 'plain', wind: true },
    { view: 'plain', sat: ['viirs'], layers: ['land', 'indiaFill', 'rivers', 'punjabFill', 'punjabLine'].concat(WIDE_LINES), labels: 'plain' },
    { view: 'punjab', sat: ['detail', 'modis'], dim: true, layers: PB_LAYERS, labels: 'punjab', fires: 'A', scrub: true, grat: 1 },
    { view: 'punjab', sat: ['detail', 'modis'], dim: true, layers: PB_LAYERS, labels: 'punjab', fires: 'B', scrub: true, grat: 1 },
    { view: 'punjab', sat: ['detail', 'modis'], dim: true, layers: PB_LAYERS, labels: 'punjab', fires: 'B', scars: true, grat: 1 },
    { view: 'six', sat: ['detail', 'modis'], dim: true, layers: ['land', 'indiaFill', 'pbBase', 'six', 'states', 'districts', 'sixLine', 'punjabLine', 'indiaLine'], labels: 'six', fires: 'B', grat: 0.5, inset: true },
    { view: 'field', sat: ['hls'], layers: ['land', 'pbBase', 'districts'], labels: 'none', fires: 'B', grat: 0.1, focus: true, inset: true },
    { view: 'field', sat: ['hls'], layers: ['land', 'pbBase', 'districts'], labels: 'none', fires: 'B', grat: 0.1, focus: true, inset: true, photo: true }
  ];
  var LAYER_DEFS = [
    ['land', F.land, 'base', 'm-land'],
    ['indiaFill', india, 'base', 'm-india'],
    ['pbBase', punjab, 'base', 'm-pbbase'],
    ['punjabFill', punjab, 'over', 'm-pbfill'],
    ['six', sixFeatures, 'over', 'm-six'],
    ['rivers', riversFC, 'lines', 'm-rivers'],
    ['indiaStates', indiaStates, 'lines', 'm-instates'],
    ['states', stateMesh, 'lines', 'm-states'],
    ['districts', districtMesh, 'lines', 'm-districts'],
    ['sixLine', sixOutline, 'lines', 'm-sixline'],
    ['punjabLine', punjab, 'lines', 'm-pbline'],
    ['indiaLine', india, 'lines', 'm-inline']
  ];
  var COVERED_BY_SAT = { land: 1, indiaFill: 1, pbBase: 1 };
  var UNDER = { hls: ['bm', 'detail', 'modis'], detail: ['bm'], modis: ['bm'], viirs: ['bm'], bm: [] };

  function addCanvas(cls) { var c = document.createElement('canvas'); c.className = cls; stageEl.appendChild(c); return c; }
  function buildStage() {
    svgBase = d3.select(stageEl).append('svg').attr('class', 'map');
    var gBase = svgBase.append('g'), gSat = svgBase.append('g');
    gSatImgs = gSat.append('g');
    dimRect = gSat.append('rect').attr('class', 'm-dim').attr('x', 0).attr('y', 0).style('opacity', 0);
    var groups = { base: gBase, over: svgBase.append('g'), lines: svgBase.append('g') };
    LAYER_DEFS.forEach(function (d) {
      if (!d[1]) return;
      layers[d[0]] = { el: groups[d[2]].append('path').attr('class', d[3]).style('opacity', 0), datum: d[1], target: 0, vis: false };
    });
    scarCanvas = addCanvas('scars'); sctx = scarCanvas.getContext('2d');
    windCanvas = addCanvas('wind'); wctx = windCanvas.getContext('2d');
    canvas = addCanvas('fires'); ctx = canvas.getContext('2d');
    svgTop = d3.select(stageEl).append('svg').attr('class', 'top');
    gGrat = svgTop.append('g');
    gLabels = svgTop.append('g');
    gFocus = svgTop.append('g');
    gScale = svgTop.append('g');
    gInset = svgTop.append('g').attr('class', 'inset');
    photo = document.createElement('img');
    photo.className = 'photo';
    photo.alt = 'Rice residue burning in a harvested paddy field in south-east Punjab, 2011.';
    stageEl.appendChild(photo);
    hud = document.createElement('div'); hud.className = 'hud'; stageEl.appendChild(hud);
    credit = document.createElement('p'); credit.className = 'credit'; stageEl.appendChild(credit);
    resizeStage(true);
  }

  function atBase(fn) {                    // draw at the camera of the picture that is moving during a phone flight
    if (!(flying && cssFly && base)) { fn(); return; }
    var c = cam;
    cam = { k: base.k, tx: base.tx, ty: base.ty, v: c.v };
    try { fn(); } finally { cam = c; }
  }
  function setLayer(name, on) {
    var L = layers[name];
    if (!L || L.target === (on ? 1 : 0)) return;
    L.target = on ? 1 : 0;
    if (on) { L.vis = true; if (cam) atBase(function () { L.el.attr('d', spath(L.datum)); }); }
    L.el.interrupt().transition().duration(reduceMotion ? 0 : 420).style('opacity', on ? 1 : 0)
      .on('end', function () { if (!L.target) L.vis = false; });
  }
  function fade(sel, on, ms) { sel.interrupt().transition().duration(reduceMotion ? 0 : (ms || 500)).style('opacity', on ? 1 : 0); }

  function resizeStage(force) {
    var w = stageEl.clientWidth, h = stageEl.clientHeight;
    if (!force && w === W && h === H) return;          // phones fire resize when the address bar moves
    W = w; H = h; dpr = Math.min(window.devicePixelRatio || 1, 2);
    [canvas, scarCanvas, windCanvas].forEach(function (c) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); });
    [svgBase, svgTop].forEach(function (s) { s.attr('width', W).attr('height', H).attr('viewBox', '0 0 ' + W + ' ' + H); });
    dimRect.attr('width', W).attr('height', H);
    fireDrawn.key = '';
    if (flight) { flight.stop(); flight = null; flying = false; }
    applyView(active >= 0 ? viewFor(active) : viewForBounds(BOUNDS.wide));
  }
  function viewForBounds(b) {
    var split = splitMQ.matches;
    var pl = W * 0.06, pr = W * 0.06, pt = H * (split ? 0.11 : 0.08), pb = H * (split ? 0.07 : 0.08);
    var x0 = b[0][0] * C, x1 = b[1][0] * C, y0 = -b[1][1], y1 = -b[0][1];
    var k = Math.min((W - pl - pr) / (x1 - x0), (H - pt - pb) / (y1 - y0));
    var sx = pl + (W - pl - pr) / 2, sy = pt + (H - pt - pb) / 2;
    var tx = sx - k * (x0 + x1) / 2, ty = sy - k * (y0 + y1) / 2;
    return [(W / 2 - tx) / k, (H / 2 - ty) / k, W / k];
  }
  function viewFor(i) {
    var s = STEPS[i];
    if (s.view === 'field' && s.photo && assets.photo) {
      var fz = focusPoint();
      return viewForBounds([[fz.lon - 0.035, fz.lat - 0.022], [fz.lon + 0.035, fz.lat + 0.022]]);
    }
    if (s.view === 'field') {
      var split = splitMQ.matches, hwF = split ? 0.12 : 0.17, hhF = split ? 0.09 : 0.105;
      var f = focusPoint(), v = viewForBounds([[f.lon - hwF, f.lat - hhF], [f.lon + hwF, f.lat + hhF]]);
      if (assets.field) {                       // keep the whole view inside the 30 m image
        var b = assets.field.bounds, k = W / v[2], hw = v[2] / 2, hh = H / k / 2;
        var xs = [b[0] * C + hw, b[2] * C - hw], ys = [-b[3] + hh, -b[1] - hh];
        v[0] = xs[0] <= xs[1] ? clamp(v[0], xs[0], xs[1]) : (b[0] + b[2]) / 2 * C;
        v[1] = ys[0] <= ys[1] ? clamp(v[1], ys[0], ys[1]) : -(b[1] + b[3]) / 2;
      }
      return v;
    }
    return viewForBounds(BOUNDS[s.view]);
  }

  function applyView(v) {
    var k = W / v[2];
    cam = { k: k, tx: W / 2 - k * v[0], ty: H / 2 - k * v[1], v: v };
    renderMap();
  }
  function matrixFrom(b) {
    var sc = cam.k / b.k;
    return 'matrix(' + sc + ',0,0,' + sc + ',' + (cam.tx - sc * b.tx).toFixed(2) + ',' + (cam.ty - sc * b.ty).toFixed(2) + ')';
  }
  function setPictureTransform(m, withMap) {
    canvas.style.transform = m; scarCanvas.style.transform = m; windCanvas.style.transform = m;
    svgBase.node().style.transform = withMap ? m : '';
  }
  function renderVector() {
    Object.keys(layers).forEach(function (n) { var L = layers[n]; if (L.vis) L.el.attr('d', spath(L.datum)); });
    renderSat();
  }
  function renderMap() {                     // everything, at the current camera
    if (!cam) return;
    base = { k: cam.k, tx: cam.tx, ty: cam.ty };
    setPictureTransform('', false);
    stageEl.classList.remove('flying');
    renderVector(); drawOverlay(); drawInset(); drawScars(); drawWind(); drawFires();
  }
  function flightFrame() {                    // phones move one picture; larger screens redraw lines and labels, and move the rest
    var m = matrixFrom(base);
    if (cssFly) { setPictureTransform(m, true); stageEl.classList.add('flying'); }
    else { setPictureTransform(m, false); renderVector(); drawOverlay(); drawInset(); }
  }
  function sameView(a, b) { return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9 && Math.abs(a[2] - b[2]) < 1e-9; }
  function flyTo(v) {
    if (flight) { flight.stop(); flight = null; }      // a new target continues from where the last flight is, without a redraw
    if (reduceMotion || !cam || (!flying && sameView(cam.v, v))) { flying = false; applyView(v); return; }
    var i = d3.interpolateZoom(cam.v, v), small = smallMQ.matches;
    var ms = clamp(i.duration * (small ? 0.6 : 0.7), small ? 500 : 600, small ? 1000 : 1400);
    flying = true;
    flight = d3.timer(function (el) {
      var t = Math.min(1, el / ms), vv = i(d3.easeCubicInOut(t)), k = W / vv[2];
      cam = { k: k, tx: W / 2 - k * vv[0], ty: H / 2 - k * vv[1], v: vv };
      if (t < 1) { flightFrame(); return; }
      flight.stop(); flight = null; flying = false;
      renderMap();
    });
  }

  /* ------------------------------------------------------------ satellite images (NASA GIBS), placed in screen pixels */
  function addSatImage(meta) {
    meta.group = meta.group || 'viirs';
    var el = gSatImgs.append('image').attr('href', smallMQ.matches && meta.file_m ? meta.file_m : meta.file).attr('preserveAspectRatio', 'none').style('opacity', 0);
    assets.sat.push({ meta: meta, el: el, on: false });
    if (meta.group === 'hls') assets.field = meta;
  }
  function satAvailable(group) { return assets.sat.some(function (s) { return s.meta.group === group; }); }
  function pickSat(prefs) { return (prefs || []).filter(satAvailable)[0] || null; }
  function placeSat(s) {
    var b = s.meta.bounds, p0 = P(b[0], b[3]), p1 = P(b[2], b[1]);
    s.el.attr('x', p0[0]).attr('y', p0[1]).attr('width', Math.max(0, p1[0] - p0[0])).attr('height', Math.max(0, p1[1] - p0[1]));
  }
  function renderSat() { assets.sat.forEach(function (s) { if (s.on || +s.el.style('opacity') > 0) placeSat(s); }); }

  /* ------------------------------------------------------------ wind: evenly spaced streamlines of the mean flow */
  function gridField(w) {
    var lons = w.lons, lats = w.lats, U = w.u, V = w.v;
    function idx(arr, x) {
      if (x <= arr[0]) return [0, 0, 0];
      if (x >= arr[arr.length - 1]) return [arr.length - 1, arr.length - 1, 0];
      var j = d3.bisectRight(arr, x) - 1;
      return [j, j + 1, (x - arr[j]) / (arr[j + 1] - arr[j])];
    }
    return function (lon, lat) {
      var a = idx(lats, lat), b = idx(lons, lon), out = [0, 0], wsum = 0;
      [[a[0], b[0], (1 - a[2]) * (1 - b[2])], [a[0], b[1], (1 - a[2]) * b[2]], [a[1], b[0], a[2] * (1 - b[2])], [a[1], b[1], a[2] * b[2]]].forEach(function (c) {
        var u = U[c[0]] && U[c[0]][c[1]], v = V[c[0]] && V[c[0]][c[1]];
        if (u == null || v == null || !isFinite(u) || !isFinite(v)) return;
        out[0] += u * c[2]; out[1] += v * c[2]; wsum += c[2];
      });
      return wsum > 0.3 ? [out[0] / wsum, out[1] / wsum] : null;
    };
  }
  function schematicField() {
    var dir = 135 * Math.PI / 180;            // a north-westerly wind blows towards 135 degrees
    return function () { return [2 * Math.sin(dir), 2 * Math.cos(dir)]; };
  }
  function computeStreamlines(field) {
    var x0 = 70.6 * C, x1 = 81.0 * C, y0 = 26.0, y1 = 34.4;   // projected x, latitude
    var dsep = 0.46, dtest = 0.23, h = 0.045, maxSteps = 320, cell = dtest;
    var hash = {}, lines = [];
    var key = function (x, y) { return Math.floor(x / cell) + ':' + Math.floor(y / cell); };
    function near(x, y, d, own) {
      var cx = Math.floor(x / cell), cy = Math.floor(y / cell), r = Math.ceil(d / cell);
      for (var i = -r; i <= r; i++) for (var j = -r; j <= r; j++) {
        var b = hash[(cx + i) + ':' + (cy + j)];
        if (!b) continue;
        for (var k = 0; k < b.length; k++) {
          if (own && b[k][2] === own) continue;
          var dx = b[k][0] - x, dy = b[k][1] - y;
          if (dx * dx + dy * dy < d * d) return true;
        }
      }
      return false;
    }
    function dirAt(x, y) {
      var w = field(x / C, y);
      if (!w) return null;
      var s = Math.sqrt(w[0] * w[0] + w[1] * w[1]);
      return s < 0.15 ? null : [w[0] / s, w[1] / s, s];
    }
    function trace(sx, sy, sign, id) {
      var pts = [], x = sx, y = sy;
      for (var n = 0; n < maxSteps; n++) {
        var a = dirAt(x, y); if (!a) break;
        var mx = x + sign * a[0] * h / 2, my = y + sign * a[1] * h / 2, b = dirAt(mx, my); if (!b) break;
        x += sign * b[0] * h; y += sign * b[1] * h;
        if (x < x0 || x > x1 || y < y0 || y > y1) break;
        if (near(x, y, dtest, id)) break;
        pts.push([x, y, b[2]]);
      }
      return pts;
    }
    var id = 0;
    for (var gy = y0 + dsep / 2; gy < y1; gy += dsep) {
      for (var gx = x0 + dsep / 2; gx < x1; gx += dsep) {
        var jx = gx + (Math.sin(gx * 12.9898 + gy * 78.233) * 0.5) * dsep * 0.6, jy = gy + (Math.cos(gx * 39.346 + gy * 11.135) * 0.5) * dsep * 0.6;
        if (near(jx, jy, dsep, null) || !dirAt(jx, jy)) continue;
        id += 1;
        var back = trace(jx, jy, -1, id).reverse(), fwd = trace(jx, jy, 1, id);
        var pts = back.concat([[jx, jy, (dirAt(jx, jy) || [0, 0, 0])[2]]], fwd);
        if (pts.length < 14) continue;
        pts.forEach(function (p) { var kk = key(p[0], p[1]); (hash[kk] = hash[kk] || []).push([p[0], p[1], id]); });
        lines.push(pts.map(function (p) { return [p[0] / C, p[1], p[2]]; }));
      }
    }
    return lines;
  }
  function setWind(field, measured) {
    wind.lines = computeStreamlines(field);
    wind.widths = wind.lines.map(function (l) { return measured ? 0.9 + 0.35 * clamp(d3.mean(l, function (p) { return p[2]; }), 0, 4) : 1.2; });
    wind.measured = measured;
    root.classList.toggle('wind-ready', measured);
    atBase(drawWind);
  }
  function drawWind() {                      // on its own canvas, so the moving dashes never repaint the map underneath
    if (!wctx || !cam) return;
    wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    wctx.clearRect(0, 0, W, H);
    if (!wind.on || !wind.lines.length) return;
    var onSat = stageEl.classList.contains('on-sat'), lines = wind.lines;
    var path = function (l) { for (var i = 0; i < l.length; i += 2) { var p = P(l[i][0], l[i][1]); if (i) wctx.lineTo(p[0], p[1]); else wctx.moveTo(p[0], p[1]); } };
    wctx.lineCap = 'round'; wctx.lineJoin = 'round';
    wctx.setLineDash([]);
    wctx.globalAlpha = 0.6; wctx.lineWidth = 3.6; wctx.strokeStyle = onSat ? 'rgba(6, 10, 12, 0.5)' : tok('--halo');
    wctx.beginPath(); lines.forEach(path); wctx.stroke();
    wctx.globalAlpha = 0.85; wctx.strokeStyle = onSat ? '#eaf4f9' : tok('--wind');
    if (!reduceMotion) { wctx.setLineDash([7, 11]); wctx.lineDashOffset = -wind.dash; }
    lines.forEach(function (l, j) { wctx.lineWidth = wind.widths[j]; wctx.beginPath(); path(l); wctx.stroke(); });
    wctx.setLineDash([]); wctx.globalAlpha = 0.9; wctx.lineWidth = 1.3;
    wctx.beginPath();
    lines.forEach(function (l) {
      var a = P(l[l.length - 3][0], l[l.length - 3][1]), b = P(l[l.length - 1][0], l[l.length - 1][1]);
      var ang = Math.atan2(b[1] - a[1], b[0] - a[0]), r = 6;
      wctx.moveTo(b[0] - r * Math.cos(ang - 0.45), b[1] - r * Math.sin(ang - 0.45));
      wctx.lineTo(b[0], b[1]);
      wctx.lineTo(b[0] - r * Math.cos(ang + 0.45), b[1] - r * Math.sin(ang + 0.45));
    });
    wctx.stroke();
    wctx.globalAlpha = 1;
  }
  function windTick(ts) {
    wind.raf = 0;
    if (!wind.on || reduceMotion) return;
    if (!flying && ts - wind.t >= (smallMQ.matches ? 33 : 16)) { wind.t = ts; wind.dash = (ts / 1500 * 18) % 18; drawWind(); }
    wind.raf = window.requestAnimationFrame(windTick);
  }
  function setWindOn(on) {
    if (wind.on === on) return;
    wind.on = on;
    windCanvas.style.opacity = on ? 1 : 0;
    if (on) {
      atBase(drawWind);
      if (!wind.raf && !reduceMotion) wind.raf = window.requestAnimationFrame(windTick);
    } else {
      if (wind.raf) window.cancelAnimationFrame(wind.raf);
      wind.raf = 0;
    }
  }

  /* ------------------------------------------------------------ labels, graticule, focus, scale, locator */
  function riverAnchor(name, lon, lat) {
    var f = F.rivers.filter(function (r) { return r.properties.name === name; })[0];
    if (!f) return null;
    var best = null, bd = Infinity, lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    lines.forEach(function (ln) { ln.forEach(function (c) { var d = (c[0] - lon) * (c[0] - lon) + (c[1] - lat) * (c[1] - lat); if (d < bd) { bd = d; best = c; } }); });
    return best;
  }
  var RIVERS = [['Sutlej', 75.75, 31.0], ['Beas', 75.35, 31.55], ['Ravi', 75.25, 32.15], ['Yamuna', 77.25, 29.6], ['Chenab', 74.1, 32.35]]
    .map(function (r) { var a = riverAnchor(r[0], r[1], r[2]); return a ? { name: r[0], lon: a[0], lat: a[1] } : null; }).filter(Boolean);
  function labelsFor(kind) {
    var cityL = function (n, dx, dy, anchor) {
      var c = D.cities.filter(function (x) { return x.name === n; })[0];
      return c ? { id: 'c-' + n, lon: c.lon, lat: c.lat, text: n, cls: 'map-label city', dot: true, dx: dx === undefined ? 6 : dx, dy: dy === undefined ? -6 : dy, anchor: anchor || 'start' } : null;
    };
    var area = function (id, text, lon, lat, cls) { return { id: id, lon: lon, lat: lat, text: text, cls: 'map-label ' + cls, dx: 0, dy: 0, anchor: 'middle' }; };
    var riverL = function (names) {
      return RIVERS.filter(function (r) { return names.indexOf(r.name) >= 0; })
        .map(function (r) { return { id: 'r-' + r.name, lon: r.lon, lat: r.lat, text: r.name, cls: 'map-label river', dx: 5, dy: -5, anchor: 'start' }; });
    };
    var out = [];
    if (kind === 'wide') out = [area('a-in', 'India', 78.6, 21.8, 'country'), area('a-pk', 'Pakistan', 68.9, 27.4, 'country-minor'), area('a-np', 'Nepal', 84.3, 28.1, 'country-minor'),
      area('a-as', 'Arabian Sea', 67.6, 15.0, 'water'), area('a-bb', 'Bay of Bengal', 88.8, 16.0, 'water'), cityL('Delhi', 7, 4), area('a-pb', 'Punjab', 72.6, 31.4, 'state-key')];
    else if (kind === 'north') out = [area('a-in', 'India', 80.5, 24.6, 'country'), area('a-pk', 'Pakistan', 69.6, 28.6, 'country-minor'), area('a-np', 'Nepal', 84.3, 28.1, 'country-minor'),
      cityL('Delhi', 7, 4), area('a-pb', 'Punjab', 72.7, 31.4, 'state-key')];
    else if (kind === 'plain') out = [cityL('Delhi', 7, 4), cityL('Chandigarh', 7, -5), cityL('Lahore', -7, -5, 'end'), area('a-pk', 'Pakistan', 72.9, 29.7, 'country-minor'),
      area('s-pb', 'Punjab', 74.75, 30.45, 'state'), area('s-hr', 'Haryana', 76.25, 29.25, 'state-minor'), area('s-hp', 'Himachal Pradesh', 77.35, 31.85, 'state-minor'),
      area('s-rj', 'Rajasthan', 74.0, 28.0, 'state-minor')].concat(riverL(['Sutlej', 'Beas', 'Ravi', 'Yamuna', 'Chenab']));
    else if (kind === 'punjab') out = [cityL('Amritsar'), cityL('Jalandhar'), cityL('Ludhiana'), cityL('Bathinda', 6, 14), cityL('Patiala', 6, 12), cityL('Chandigarh', 6, -6),
      area('a-pk', 'Pakistan', 74.25, 30.75, 'country-minor')].concat(riverL(['Sutlej', 'Beas', 'Ravi']));
    else if (kind === 'six') {
      var nudge = { 'Ludhiana': [0, -4], 'Moga': [-4, 0], 'Barnala': [-2, 2], 'Sangrur': [0, 8], 'Patiala': [6, 10], 'Fatehgarh Sahib': [4, -8] };
      out = F.districts.map(function (f) {
        var c = d3.geoCentroid(f), n = f.properties.name, d = nudge[n] || [0, 0];
        return { id: 'd-' + n, lon: c[0], lat: c[1], text: n, cls: 'map-label district' + (f.properties.six ? ' six' : ''), dx: d[0], dy: d[1], anchor: 'middle' };
      });
    }
    return out.filter(Boolean);
  }

  function drawOverlay() {
    if (!cam || active < 0) return;
    var s = STEPS[active], split = splitMQ.matches, items = labelsFor(s.labels).filter(function (d) {
      var p = P(d.lon, d.lat); return p[0] > -40 && p[0] < W + 40 && p[1] > -20 && p[1] < H + 20;
    });
    var sel = gLabels.selectAll('g.lab').data(items, function (d) { return d.id; });
    sel.exit().remove();
    var en = sel.enter().append('g').attr('class', 'lab');
    en.append('circle').attr('r', 3);
    en.append('text');
    sel.merge(en)
      .attr('transform', function (d) { var p = P(d.lon, d.lat); return 'translate(' + p[0].toFixed(1) + ',' + p[1].toFixed(1) + ')'; })
      .each(function (d) {
        var g = d3.select(this);
        g.select('circle').style('display', d.dot ? null : 'none').attr('class', 'map-dot');
        g.select('text').attr('class', d.cls).attr('x', d.dx).attr('y', d.dy).attr('dy', '0.32em').attr('text-anchor', d.anchor).text(d.text);
      });

    var gl = [];                              // graticule: elements are kept between frames and moved
    if (s.grat) {
      var step = s.grat, lon0 = (-cam.tx / cam.k) / C, lon1 = ((W - cam.tx) / cam.k) / C, latTop = cam.ty / cam.k, latBot = (cam.ty - H) / cam.k;
      var dec = step < 1 ? 1 : 0;
      for (var lo = Math.ceil(lon0 / step) * step; lo <= lon1; lo += step) gl.push({ id: 'x' + lo.toFixed(2), x: P(lo, 0)[0], text: lo.toFixed(dec) + '\u00b0 E' });
      for (var la = Math.ceil(latBot / step) * step; la <= latTop; la += step) gl.push({ id: 'y' + la.toFixed(2), y: P(0, la)[1], text: la.toFixed(dec) + '\u00b0 N' });
    }
    var gs = gGrat.selectAll('g.gr').data(gl, function (d) { return d.id; });
    gs.exit().remove();
    var ge = gs.enter().append('g').attr('class', 'gr');
    ge.append('line').attr('class', 'grat');
    ge.append('text').attr('class', 'map-label small');
    gs.merge(ge).each(function (d) {
      var g = d3.select(this), isX = d.x !== undefined;
      g.select('line').attr('x1', isX ? d.x : 0).attr('x2', isX ? d.x : W).attr('y1', isX ? 0 : d.y).attr('y2', isX ? H : d.y);
      g.select('text').style('display', split ? 'none' : null).attr('x', isX ? d.x + 4 : 6).attr('y', isX ? 16 : d.y - 5).text(d.text);
    });

    gFocus.selectAll('*').remove();
    if (s.focus && !(s.photo && assets.photo)) {
      var f = focusPoint(), fp = P(f.lon, f.lat);
      [[fp[0], 0, fp[0], H], [0, fp[1], W, fp[1]]].forEach(function (l) {
        gFocus.append('line').attr('class', 'crosshair').attr('x1', l[0]).attr('y1', l[1]).attr('x2', l[2]).attr('y2', l[3]);
      });
      gFocus.append('circle').attr('class', 'target').attr('cx', fp[0]).attr('cy', fp[1]).attr('r', 9);
      var below = W < 560, left = !below && fp[0] + 250 > W;          // small stages: the readout goes under the point
      var tx = below ? clamp(fp[0], 124, W - 124) : left ? fp[0] - 14 : fp[0] + 14;
      var t = gFocus.append('text').attr('class', 'map-label readout').attr('text-anchor', below ? 'middle' : left ? 'end' : 'start').attr('x', tx)
        .attr('y', below ? fp[1] + 30 : fp[1] - 12 - (f.lines.length - 1) * 16);
      f.lines.forEach(function (l, i) { t.append('tspan').attr('x', tx).attr('dy', i ? 16 : 0).style('font-weight', i ? null : 600).text(l); });
    }

    gScale.selectAll('*').remove();
    var pxPerKm = cam.k / KM_PER_DEG, nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000], km = nice[0];
    nice.forEach(function (n) { if (n * pxPerKm <= (split ? 80 : 110)) km = n; });
    var bw = km * pxPerKm, bx = W - bw - (split ? 12 : 20), by = H - (split ? 18 : 26);
    gScale.append('rect').attr('class', 'scalebar').attr('x', bx).attr('y', by).attr('width', bw).attr('height', 3);
    gScale.append('text').attr('class', 'map-label small').attr('x', bx + bw).attr('y', by - 7).attr('text-anchor', 'end').text(km + ' km');
  }

  var insetCache = {};
  function drawInset() {
    gInset.selectAll('*').remove();
    if (!cam || active < 0 || !STEPS[active].inset) return;
    var split = splitMQ.matches, size = split ? 70 : 116, pad = 7;
    var b = BOUNDS.punjab, bx0 = b[0][0] * C, bx1 = b[1][0] * C, by0 = -b[1][1], by1 = -b[0][1];
    var k = Math.min((size - 2 * pad) / (bx1 - bx0), (size - 2 * pad) / (by1 - by0));
    var ox = (size - k * (bx1 - bx0)) / 2, oy = (size - k * (by1 - by0)) / 2;
    var proj = function (lon, lat) { return [ox + k * (lon * C - bx0), oy + k * (-lat - by0)]; };
    var insetPath = insetCache[size] || (insetCache[size] = d3.geoPath(d3.geoTransform({ point: function (lon, lat) { var p = proj(lon, lat); this.stream.point(p[0], p[1]); } })));
    var x = split ? W - size - 10 : 20, y = split ? 10 : H - size - 44;
    var g = gInset.attr('transform', 'translate(' + x + ',' + y + ')');
    g.append('rect').attr('class', 'inset-bg').attr('width', size).attr('height', size);
    g.append('path').attr('class', 'inset-pb').attr('d', insetPath(punjab));
    g.append('path').attr('class', 'inset-six').attr('d', insetPath(sixFeatures));
    var lonL = (-cam.tx / cam.k) / C, lonR = ((W - cam.tx) / cam.k) / C, latT = cam.ty / cam.k, latB = (cam.ty - H) / cam.k;
    var a = proj(lonL, latT), c = proj(lonR, latB);
    var rx = clamp(a[0], 0, size), ry = clamp(a[1], 0, size), rw = clamp(c[0], 0, size) - rx, rh = clamp(c[1], 0, size) - ry;
    g.append('rect').attr('class', 'inset-view').attr('x', rx).attr('y', ry).attr('width', Math.max(2, rw)).attr('height', Math.max(2, rh));
    if (!split) g.append('text').attr('class', 'map-label small').attr('x', 4).attr('y', size + 14).text('Punjab');
  }

  function focusPoint() {
    var b = fires.B, inField = function (p) { return p.lon >= FIELD[0] && p.lon <= FIELD[2] && p.lat >= FIELD[1] && p.lat <= FIELD[3]; };
    if (b && b.pts.length) {
      var pool = b.pts.filter(inField);
      if (!pool.length) pool = b.pts.filter(function (p) { return p.district === 'Sangrur'; });
      if (!pool.length) pool = b.pts;
      var best = pool.reduce(function (m, p) { return p.frp > m.frp ? p : m; }, pool[0]);
      var key = b.season + ':' + best.lon + ':' + best.lat;
      if (!focus || focus.key !== key) {
        var dt = seasonDate(b.season, best.day), hh = Math.floor(best.min / 60), mm = best.min % 60;
        focus = { key: key, lon: best.lon, lat: best.lat, lines: [
          best.lat.toFixed(4) + '\u00b0 N, ' + best.lon.toFixed(4) + '\u00b0 E',
          longDate(dt) + ', ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm + ' India time',
          'VIIRS on NOAA-20' + (best.frp ? ', fire power ' + best.frp.toFixed(1) + ' MW' : '')] };
      }
      return focus;
    }
    var lon = (FIELD[0] + FIELD[2]) / 2, lat = (FIELD[1] + FIELD[3]) / 2;
    return { lon: lon, lat: lat, lines: ['Sangrur district', lat.toFixed(2) + '\u00b0 N, ' + lon.toFixed(2) + '\u00b0 E'] };
  }

  /* ------------------------------------------------------------ fire detections: new days are drawn on top, nothing is redrawn while scrolling forward */
  function drawFires(force) {
    if (!ctx || !cam || flying) return;
    var onSat = stageEl.classList.contains('on-sat'), onScars = active >= 0 && !!STEPS[active].scars;
    var key = [fireState.key, cam.k.toFixed(3), cam.tx.toFixed(1), cam.ty.toFixed(1), W, H, dpr, onSat, onScars, tok('--intro')].join('|');
    var dmax = fireState.dayMax, full = force || key !== fireDrawn.key || dmax < fireDrawn.day;
    if (!full && dmax === fireDrawn.day) return;
    var from = full ? -1 : fireDrawn.day;
    fireDrawn = { key: key, day: dmax };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (full) ctx.clearRect(0, 0, W, H);
    var set = fireState.key ? fires[fireState.key] : null;
    if (!set) return;
    var pts = set.pts, k = cam.k, tx = cam.tx, ty = cam.ty, i0 = set.dayStart[from + 1], i1 = set.dayStart[Math.min(dmax, SEASON_DAYS - 1) + 1];
    var dense = pts.length > 30000 ? 0.62 : pts.length > 8000 ? 0.8 : 1, r = clamp(k / 300, 1.2, 4.5) * dense, i, p, x, y;
    if (onScars) {                             // small dots with a thin halo, so the scars stay the main picture
      r = clamp(k / 380, 0.45, 1.4);
      ctx.fillStyle = onSat ? 'rgba(10, 13, 15, 0.75)' : tok('--clear'); ctx.beginPath();
      for (i = i0; i < i1; i++) {
        p = pts[i]; x = tx + k * p.wx; y = ty + k * p.wy;
        if (x < -5 || y < -5 || x > W + 5 || y > H + 5) continue;
        ctx.moveTo(x + r + 0.5, y); ctx.arc(x, y, r + 0.5, 0, 6.2832);
      }
      ctx.fill();
    }
    ctx.fillStyle = tok(onSat ? '--fire-map' : '--intro');
    ctx.beginPath();
    for (i = i0; i < i1; i++) {
      p = pts[i]; x = tx + k * p.wx; y = ty + k * p.wy;
      if (x < -5 || y < -5 || x > W + 5 || y > H + 5) continue;
      if (r < 1.8 && !onScars) ctx.rect(x - r, y - r, 2 * r, 2 * r); else { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832); }
    }
    ctx.fill();
  }

  /* ------------------------------------------------------------ Sentinel-2 burn scars: one value per 250 m pixel, coloured once */
  function hexRGB(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h.replace(/(.)/g, '$1$1');
    var n = parseInt(h, 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function scarBitmap() {
    var colour = tok(stageEl.classList.contains('on-sat') ? '--ash' : '--scar');
    if (scars.bitmap && scars.colour === colour) return scars.bitmap;
    var img = scars.img, c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    var x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    var data = x.getImageData(0, 0, c.width, c.height), px = data.data, rgb = hexRGB(colour);
    for (var i = 0; i < px.length; i += 4) {
      if (px[i] >= 2) { px[i] = rgb[0]; px[i + 1] = rgb[1]; px[i + 2] = rgb[2]; px[i + 3] = 255; } else px[i + 3] = 0;
    }
    x.putImageData(data, 0, 0);
    scars.bitmap = c; scars.colour = colour;
    return c;
  }
  var cpath = null;
  function drawScars() {
    if (!sctx || !cam || flying) return;
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.clearRect(0, 0, W, H);
    if (!scars.on || !scars.img || !burntData) return;
    var b = burntData.bounds, p0 = P(b[0], b[3]), p1 = P(b[2], b[1]);
    sctx.globalAlpha = 0.82;
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(scarBitmap(), p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]);
    sctx.globalAlpha = 1;
    cpath = cpath || d3.geoPath(screenT, sctx);
    var onSat = stageEl.classList.contains('on-sat');
    sctx.beginPath(); cpath(districtMesh); sctx.lineWidth = 0.6; sctx.strokeStyle = onSat ? 'rgba(243, 246, 245, 0.5)' : tok('--scar-line'); sctx.stroke();
    sctx.beginPath(); cpath(punjab); sctx.lineWidth = 1.3; sctx.strokeStyle = onSat ? '#f3f6f5' : tok('--ink'); sctx.stroke();
  }

  function updateHud() {
    var s = active >= 0 ? STEPS[active] : null, set = s && s.fires && fires[s.fires], sc = s && s.scars && scars.img;
    var html = '';
    if (s && !s.focus && (set || sc)) {
      var season = sc ? scars.rec.season : set.season;
      var until = sc ? isoDate(scars.rec.to) : seasonDate(set.season, Math.min(fireState.dayMax, set.lastDay));
      html = '<b>' + season + ' season</b>, 15 Sep to ' + shortDate(until);
      if (sc) html += '<br><span class="hud-key scar"></span>land with a burn scar, Sentinel-2';
      if (set) html += '<br><span class="hud-key fire"></span>' + fmt(set.dayStart[Math.min(fireState.dayMax, SEASON_DAYS - 1) + 1]) + ' fire detections, VIIRS';
    }
    if (html === hudHTML) return;
    hudHTML = html;
    if (html) hud.innerHTML = html;
    hud.classList.toggle('on', !!html);
  }

  /* ------------------------------------------------------------ steps */
  function creditFor(s, satGroup) {
    if (s.photo && assets.photo) return assets.photo.credit;
    var parts = [];
    if (satGroup) {
      var shown = assets.sat.filter(function (x) { return x.meta.group === satGroup; }).map(function (x) { return x.meta; }), m = shown[shown.length - 1];
      var when = m.date ? ', ' + longDate(isoDate(m.date)) : '';
      var sensors = shown.map(function (x) { return (x.layer || '').indexOf('MODIS') === 0 ? 'MODIS on Terra' : 'VIIRS on Suomi NPP'; })
        .filter(function (v, k, arr) { return arr.indexOf(v) === k; }).join(' and ');
      parts.push(m.group === 'hls' ? 'Image: NASA HLS, ' + (m.sensor || '') + when + ', via NASA GIBS. Contains modified Copernicus Sentinel data.'
        : m.group === 'bm' ? 'Image: NASA Blue Marble Next Generation (MODIS composite), via NASA GIBS.'
        : 'Image: NASA GIBS, ' + sensors + when + '.');
    }
    if (s.scars && scars.img) parts.push('Burn scars: our classification of Copernicus Sentinel-2 images (CDSE).');
    if (s.wind) parts.push(wind.measured ? 'Wind: NASA POWER, MERRA-2.' : 'Wind lines are schematic.');
    if (s.fires && fires[s.fires]) parts.push('Fires: NASA FIRMS, VIIRS on NOAA-20.');
    parts.push('Boundaries: INDIAN-SHAPEFILES (datta07), Natural Earth.');
    return parts.join(' ');
  }
  function setStep(i) {
    if (i === active || !STEPS[i]) return;
    active = i;
    stepEls.forEach(function (el) { el.classList.toggle('is-active', +el.getAttribute('data-step') === i); });
    var s = STEPS[i], satGroup = pickSat(s.sat), satOn = !!satGroup;
    stageEl.classList.toggle('on-sat', satOn);
    var want = {};
    s.layers.forEach(function (n) { if (!(satOn && COVERED_BY_SAT[n])) want[n] = 1; });
    Object.keys(layers).forEach(function (n) { setLayer(n, !!want[n]); });
    assets.sat.forEach(function (sat) {
      var on = satOn && (sat.meta.group === satGroup || (UNDER[satGroup] || []).indexOf(sat.meta.group) >= 0);
      if (on !== sat.on) { sat.on = on; if (on && cam) atBase(function () { placeSat(sat); }); fade(sat.el, on, 650); }
    });
    fade(dimRect, satOn && s.dim, 500);
    setWindOn(!!s.wind);
    scars.on = !!(s.scars && scars.img);
    scarCanvas.style.opacity = scars.on ? 1 : 0;
    fireState.key = s.fires && fires[s.fires] ? s.fires : null;
    if (!s.scrub) fireState.dayMax = SEASON_DAYS - 1;
    canvas.style.opacity = fireState.key ? 1 : 0;
    var showPhoto = !!(s.photo && assets.photo);
    photo.classList.toggle('on', showPhoto);
    credit.classList.toggle('on-photo', showPhoto);
    credit.textContent = creditFor(s, satGroup);
    flyTo(viewFor(i));
    updateScrub();
  }
  var stepInfo = stepEls.map(function (el) { return { el: el, panel: el.querySelector('.panel') || el, i: +el.getAttribute('data-step') }; });
  function readingLine() { return window.innerHeight * (splitMQ.matches ? 0.8 : 0.62); }
  function pickStep() {                       // the step whose text last crossed the reading line
    if (!mapOK) return;
    var line = readingLine(), best = null;
    for (var k = 0; k < stepInfo.length; k++) {
      var st = stepInfo[k];
      if (st.el.offsetParent === null) continue;          // a step waiting for its data
      if (st.panel.getBoundingClientRect().top <= line) best = st; else break;
    }
    best = best || stepInfo[0];
    if (best.i !== active) setStep(best.i);
  }
  function updateScrub() {                    // the season plays forward while its text moves from the reading line to the top
    if (active < 0) return;
    var s = STEPS[active];
    if (s.scrub && fireState.key) {
      var st = stepInfo.filter(function (x) { return x.i === active; })[0];
      var prog = clamp((readingLine() - st.panel.getBoundingClientRect().top) / (window.innerHeight * 0.45), 0, 1);
      fireState.dayMax = reduceMotion ? SEASON_DAYS - 1 : Math.round(prog * (SEASON_DAYS - 1));
      drawFires();
    }
    updateHud();
  }
  function refreshStep() { if (active >= 0) { var i = active; active = -1; setStep(i); } }
  function initStage() {
    buildStage();
    setWind(schematicField(), false);
    setStep(0);
    pickStep();
    var relayout = function () { resizeStage(true); pickStep(); };
    if (splitMQ.addEventListener) splitMQ.addEventListener('change', relayout);
    else if (splitMQ.addListener) splitMQ.addListener(relayout);
  }

  /* ------------------------------------------------------------ data written by the pipeline (all optional) */
  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });
  }
  function setCover(list) {                   // upright phones open on the smoke of 11 November 2021
    var cover = document.querySelector('.cover'), s = list.filter(function (x) { return x.group === 'viirs'; })[0];
    if (!cover || !s) return;
    var b = s.bounds, win = [72.0, 27.4, 80.5, 32.85], ww = win[2] - win[0], wh = win[3] - win[1], bw = b[2] - b[0], bh = b[3] - b[1];
    cover.style.backgroundImage = 'url("' + (s.file_m || s.file) + '")';
    cover.style.backgroundSize = (bw / ww * 100).toFixed(2) + '% auto';
    cover.style.backgroundPosition = ((win[0] - b[0]) / (bw - ww) * 100).toFixed(2) + '% ' + ((b[3] - win[3]) / (bh - wh) * 100).toFixed(2) + '%';
    root.classList.add('cover-ready');
  }
  function loadAssets() {
    return getJSON('data/assets.json').then(function (a) {
      (a.sat || []).forEach(addSatImage);
      setCover(a.sat || []);
      if (assets.field) {
        root.classList.add('hls-ready');
        put('hlsDate', longDate(isoDate(assets.field.date)));
        put('hlsSensor', assets.field.sensor || 'Sentinel-2');
      }
      if (a.photo && a.photo.file) {
        photo.onload = function () { assets.photo = a.photo; refreshStep(); };
        photo.src = smallMQ.matches && a.photo.file_m ? a.photo.file_m : a.photo.file;
      }
      if (assets.sat.length) { focus = null; refreshStep(); }
    }).catch(function () { /* without imagery the vector map stands on its own */ });
  }
  function loadWindField() {
    return getJSON('data/windfield.json').then(function (w) {
      if (!w || w.status !== 'ok' || !w.u || !w.v) throw new Error('no wind field');
      setWind(gridField(w), true);
      refreshStep();
    }).catch(function () { /* the schematic flow stays, and the page says so */ });
  }

  function s2Seasons() {                      // seasons computed with the current method, oldest first
    if (!burntData) return [];
    return Object.keys(burntData.seasons).sort().map(function (k) { var r = burntData.seasons[k]; r.season = +k; return r; })
      .filter(function (r) { return r.weekly && r.weekly.length && r.km2 != null; });
  }
  function s2Pair() {
    var list = s2Seasons(), cur = list[list.length - 1];
    var prev = cur ? list.filter(function (r) { return r.season === cur.season - 1; })[0] : null;
    return cur && prev ? [cur, prev] : null;
  }
  function countFor(season) { var c = D.counts.filter(function (x) { return x.season === season; })[0]; return c && !c.partial ? c.fires : null; }
  function pctPair(a, b) {                     // one decimal when both round to the same whole number
    var same = b != null && Math.round(a * 100) === Math.round(b * 100);
    var f = function (v) { return (same ? (v * 100).toFixed(1) : Math.round(v * 100)) + '%'; };
    return [f(a), b != null ? f(b) : ''];
  }
  function lakh(km2) { return (km2 / 1000).toFixed(1); }
  function scarsSentence(cur) {
    var ref = burntData.seasons[String(REF_SEASON)], useRef = !!(ref && ref.weekly && cur.season !== REF_SEASON);
    var pp = pctPair(cur.share, useRef ? ref.share : null);
    var s = 'Between 15 September and ' + longDate(isoDate(cur.to)) + ', they show a burn scar on about ' + pp[0] +
      ' of Punjab\u2019s land, some ' + lakh(cur.km2) + ' lakh hectares.';
    if (useRef) {
      var ca = countFor(REF_SEASON), cb = countFor(cur.season), n = ca && cb && cur.final ? Math.round(ca / cb) : 0;
      s += ' In ' + REF_SEASON + (n >= 2 ? ', when the official count was ' + (n <= 10 ? NUM[n] : n) + ' times as high,' : ',') + ' the share was about ' + pp[1] + '.';
    }
    return s;
  }
  function trendSentence(list) {           // three-season averages at each end, so that no single season decides the comparison
    var fin = list.filter(function (r) { return r.final && countFor(r.season); });
    for (var i = 1; i < fin.length; i++) if (fin[i].season !== fin[i - 1].season + 1) return '';   // only an unbroken series
    if (fin.length < 6) return '';
    var a = fin.slice(0, 3), b = fin.slice(-3);
    var ka = d3.mean(a, function (r) { return r.km2; }), kb = d3.mean(b, function (r) { return r.km2; });
    var ca = d3.mean(a, function (r) { return countFor(r.season); }), cb = d3.mean(b, function (r) { return countFor(r.season); });
    var d = (kb - ka) / ka, span = function (xs) { return xs[0].season + '\u2013' + xs[2].season; };
    var change = Math.abs(d) < 0.03 ? 'about the same' : Math.round(Math.abs(d) * 100) + '% ' + (d < 0 ? 'less' : 'more');
    return 'Our own estimate, made from Sentinel-2 images in the same way for every season since ' + a[0].season + ', averages ' +
      lakh(ka) + ' lakh hectares of land with a burn scar a year in ' + span(a) + ' and ' + lakh(kb) + ' lakh hectares in ' + span(b) +
      ', ' + change + ', while the official count fell by ' + Math.round((1 - cb / ca) * 100) + '% between the same periods (Figure 1).';
  }
  function loadBurnt() {
    return getJSON('data/burnt.json').then(function (b) {
      if (!b || b.version !== 2 || b.status !== 'ok' || !b.seasons || !b.bounds) return;
      burntData = b;
      var list = s2Seasons();
      if (!list.length) return;
      root.classList.add('s2-ready');
      var cur = list[list.length - 1];
      if (mapOK && cur.raster && cur.raster.file) {
        var img = new Image();
        img.onload = function () {
          scars.img = img; scars.rec = cur; scars.bitmap = null;
          put('scarsLine', scarsSentence(cur));
          root.classList.add('scars-ready');
          refreshStep();
          pickStep();
        };
        img.src = smallMQ.matches && cur.raster.file_m ? cur.raster.file_m : cur.raster.file;
      }
      var trend = trendSentence(list), tp = document.getElementById('s2-trend');
      if (tp && trend) { put('s2Trend', trend); tp.hidden = false; }
      document.querySelectorAll('.s2-data').forEach(function (n) { n.hidden = false; });
      var fc = document.querySelector('[data-chart="counts"]');
      if (fc) {
        fc.setAttribute('aria-label', (fc.getAttribute('aria-label') || '').replace(/ Our Sentinel-2 estimate.*$/, '') + ' Our Sentinel-2 estimate, in lakh hectares: ' +
          list.map(function (r) { return lakh(r.km2) + ' in ' + r.season + (r.final ? '' : ' (to ' + shortDate(isoDate(r.to)) + ')'); }).join(', ') + '.');
        renderChart(fc);
      }
      showLive();
    }).catch(function () { /* the Sentinel-2 parts stay hidden until the estimate exists */ });
  }
  function prepSeason(js, names) {
    var ix = {};
    js.cols.forEach(function (c, i) { ix[c] = i; });
    var pts = js.rows.map(function (r) {
      return { lon: r[ix.lon], lat: r[ix.lat], day: r[ix.day], min: r[ix.min], frp: r[ix.frp] || 0, district: names[r[ix.dist]] || null, wx: r[ix.lon] * C, wy: -r[ix.lat] };
    }).sort(function (a, b) { return a.day - b.day; });
    var dayStart = new Array(SEASON_DAYS + 1), j = 0;
    for (var d = 0; d <= SEASON_DAYS; d++) { while (j < pts.length && pts[j].day < d) j++; dayStart[d] = j; }
    return { season: js.season, pts: pts, dayStart: dayStart, lastDay: js.last_day, through: js.through, total: js.count };
  }
  function loadFires() {
    return getJSON('data/live.json').then(function (live) {
      if (!live || live.status !== 'ok' || !live.map) throw new Error('no live data');
      fires.meta = live;
      return Promise.all([getJSON(live.map.A), getJSON(live.map.B)]).then(function (pair) {
        fires.A = prepSeason(pair[0], live.districts || []);
        fires.B = prepSeason(pair[1], live.districts || []);
        root.classList.add('live-ready');
        put('countA', fmt(fires.A.total)); put('seasonB', fires.B.season); put('countB', fmt(fires.B.total));
        put('throughB', fires.B.through ? ' to ' + longDate(isoDate(fires.B.through)) : '');
        if (live.updated) put('updatedLine', '; the last update ran on ' + longDate(new Date(live.updated)));
        focus = null;
        refreshStep();
        showLive();
      });
    }).catch(function () { /* the page keeps the official figures */ });
  }
  function liveLede(hasF, pair) {
    var out = [];
    if (hasF) {
      var c = fires.meta.cumulative, a = c.current.total_shown, b = c.compare.toDate, ch = b ? (a - b) / b : 0, p = Math.round(Math.abs(ch) * 100);
      var through = fires.B && fires.B.through ? isoDate(fires.B.through) : seasonDate(c.current.season, c.current.values.length - 1);
      out.push('From 15 September to ' + longDate(through) + ', the satellite recorded ' + fmt(a) + ' fire detections in Punjab, ' +
        (p < 3 ? 'about as many as' : p + '% ' + (ch > 0 ? 'more' : 'fewer') + ' than') + ' by the same date in ' + c.compare.season + '.');
    }
    if (pair) {
      var cur = pair[0], prev = pair[1], wk = cur.weekly.length - 1, pp = pctPair(cur.weekly[wk], prev.weekly[Math.min(wk, prev.weekly.length - 1)]);
      out.push('Sentinel-2 showed a burn scar on ' + pp[0] + ' of Punjab\u2019s land, against ' + pp[1] + (cur.final ? ' in ' + prev.season : ' by the same week of ' + prev.season) + '.');
    }
    return out.join(' ');
  }
  function showLive() {
    var sec = document.getElementById('live');
    if (!sec) return;
    var hasF = !!(fires.meta && fires.meta.cumulative), pair = s2Pair();
    if (!hasF && !pair) return;
    sec.hidden = false;
    sec.classList.toggle('two', !!(hasF && pair));
    [['live-fires', hasF], ['live-burnt', !!pair]].forEach(function (q) {
      var el = document.getElementById(q[0]);
      if (!el) return;
      el.hidden = !q[1];
      if (q[1]) renderChart(el.querySelector('[data-chart]'));
    });
    sec.querySelectorAll('.note-fires').forEach(function (n) { n.hidden = !hasF; });
    sec.querySelectorAll('.note-burnt').forEach(function (n) { n.hidden = !pair; });
    var lede = document.getElementById('live-lede');
    if (lede) lede.textContent = liveLede(hasF, pair);
  }

  /* ------------------------------------------------------------ charts: greys, with one colour for burning */
  function frame(el, h) {
    el.innerHTML = '';
    var w = Math.max(260, el.clientWidth);
    var svg = d3.select(el).append('svg').attr('width', w).attr('height', h).attr('viewBox', '0 0 ' + w + ' ' + h);
    return { svg: svg, w: w, h: h };
  }
  function txt(g, x, y, s, cls, anchor) {
    return g.append('text').attr('x', x).attr('y', y).attr('class', cls || null).attr('text-anchor', anchor || 'start').text(s);
  }
  function hline(g, x1, x2, y, cls) { return g.append('line').attr('x1', x1).attr('x2', x2).attr('y1', y).attr('y2', y).attr('class', cls); }
  function vline(g, x, y1, y2, cls) { return g.append('line').attr('x1', x).attr('x2', x).attr('y1', y1).attr('y2', y2).attr('class', cls); }
  function spread(items, gap) {
    items.sort(function (a, b) { return a.y - b.y; });
    for (var i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < gap) items[i].y = items[i - 1].y + gap;
    return items;
  }
  var minus = function (v, dp) { return (v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(dp); };
  function marker(g, kind, x, y) {
    if (kind === 's2') {
      hline(g, x - 7, x + 7, y, 'line-accent');
      return g.append('circle').attr('cx', x).attr('cy', y).attr('r', 3.2).attr('class', 'dot-accent');
    }
    if (kind === 'prsc') return g.append('circle').attr('cx', x).attr('cy', y).attr('r', 3.4).attr('class', 'mk-fill');
    return g.append('rect').attr('x', x - 3.3).attr('y', y - 3.3).attr('width', 6.6).attr('height', 6.6).attr('class', 'mk-open');
  }
  function legend(g, items, maxW, y0) {     // left to right, wrapping when needed; returns the last row's y
    var x = 0, y = y0;
    items.forEach(function (it) {
      var t = txt(g, 0, 0, it.label, 't-sub'), w = 19 + t.node().getComputedTextLength();
      if (x > 0 && x + w > maxW) { x = 0; y += 17; }
      t.attr('x', x + 19).attr('y', y);
      marker(g, it.kind, x + 7, y - 4);
      x += w + 16;
    });
    return y;
  }
  function smallMultiple(el, series, yFmt) {   // one measure through the season: this season against the last
    var w = Math.max(260, el.clientWidth), h = 212, m = { l: 0, r: 86, t: 14, b: 24 }, g = frame(el, h).svg;
    var ymax = d3.max(series, function (s) { return d3.max(s.pts, function (p) { return p[1]; }); }) || 1;
    var y = d3.scaleLinear().domain([0, ymax]).nice(4).range([h - m.b, m.t]);
    var x = d3.scaleLinear().domain([0, SEASON_DAYS - 1]).range([m.l, w - m.r]);
    y.ticks(4).forEach(function (t) { hline(g, m.l, w - m.r, y(t), t ? 'grid' : 'base'); if (t) txt(g, m.l, y(t) - 4, yFmt(t)); });
    (w - m.r - m.l < 300 ? [0, 47, 76] : [0, 16, 47, 76]).forEach(function (d) {
      txt(g, x(d), h - 6, shortDate(seasonDate(2001, d)), null, d ? (d === 76 ? 'end' : 'middle') : 'start');
    });
    var line = d3.line().x(function (p) { return x(p[0]); }).y(function (p) { return y(p[1]); });
    var labels = [];
    series.forEach(function (s) {
      g.append('path').attr('d', line(s.pts)).attr('class', 'line-' + s.cls);
      var lp = s.pts[s.pts.length - 1];
      labels.push({ x: x(lp[0]) + 6, y: y(lp[1]) + 4, text: s.label, cls: 't-' + s.cls });
    });
    spread(labels, 15).forEach(function (l) { txt(g, l.x, l.y, l.text, l.cls); });
  }

  var charts = {
    counts: function (el) {
      var w = Math.max(260, el.clientWidth), narrow = w < 640, gap = 48;
      var pw = narrow ? w : (w - gap) / 2, ph = 272, h = narrow ? ph * 2 + 40 : ph;
      var f = frame(el, h), s2 = s2Seasons();
      var all = D.counts.map(function (c) { return c.season; }).concat(s2.map(function (r) { return r.season; }));
      var seasons = d3.range(d3.min(all), d3.max(all) + 1);
      var A = f.svg.append('g'), B = f.svg.append('g').attr('transform', narrow ? 'translate(0,' + (ph + 40) + ')' : 'translate(' + (pw + gap) + ',0)');
      var xa = d3.scaleBand().domain(seasons).range([0, pw]).paddingInner(0.34).paddingOuter(0.06), bw = xa.bandwidth();
      var xc = function (s) { return xa(s) + bw / 2; }, bot = ph - 24;
      txt(A, 0, 13, 'Official fire count', 't-title');
      var ya = d3.scaleLinear().domain([0, 90000]).range([bot, 50]);
      D.counts.forEach(function (c) {
        A.append('rect').attr('x', xa(c.season)).attr('width', bw).attr('y', ya(c.fires)).attr('height', ya(0) - ya(c.fires)).attr('class', 'bar');
        txt(A, xc(c.season), ya(c.fires) - 6, fmt(c.fires), 't-val', 'middle');
      });
      hline(A, 0, pw, ya(0), 'base');
      seasons.forEach(function (s) { txt(A, xc(s), ph - 6, s, null, 'middle'); });
      txt(B, 0, 13, 'Burnt area, lakh hectares', 't-title');
      var xcb = function (s) { return 24 + xc(s) * (pw - 24) / pw; };
      var items = [];
      if (s2.length) items.push({ kind: 's2', label: 'Sentinel-2, our estimate' });
      items.push({ kind: 'prsc', label: 'Punjab Remote Sensing Centre' }, { kind: 'iforest', label: 'iFOREST' });
      var ly = legend(B, items, pw, 34);
      var yb = d3.scaleLinear().domain([0, 35]).range([bot, ly + 24]);
      [10, 20, 30].forEach(function (t) { hline(B, 0, pw, yb(t), 'grid'); txt(B, 0, yb(t) - 4, t); });
      hline(B, 0, pw, yb(0), 'base');
      seasons.forEach(function (s) { txt(B, xcb(s), ph - 6, s, null, 'middle'); });
      ['PRSC', 'iFOREST'].forEach(function (mth) {
        var ps = D.burnt.filter(function (b) { return b.method === mth; });
        B.append('path').attr('d', d3.line().x(function (b) { return xcb(b.season); }).y(function (b) { return yb(b.lakhHa); })(ps)).attr('class', 'line-ext');
      });
      D.burnt.forEach(function (b) { marker(B, b.method === 'PRSC' ? 'prsc' : 'iforest', xcb(b.season), yb(b.lakhHa)); });
      if (s2.length) {
        var pts = s2.map(function (r) { return { s: r.season, v: r.km2 / 1000, open: !r.final }; }), runs = [], run = [];
        pts.forEach(function (p, i) { if (i && p.s !== pts[i - 1].s + 1) { runs.push(run); run = []; } run.push(p); });
        runs.push(run);
        var line = d3.line().x(function (p) { return xcb(p.s); }).y(function (p) { return yb(p.v); });
        runs.forEach(function (r) { if (r.length > 1) B.append('path').attr('d', line(r)).attr('class', 'line-accent'); });
        pts.forEach(function (p) { B.append('circle').attr('cx', xcb(p.s)).attr('cy', yb(p.v)).attr('r', 3.6).attr('class', p.open ? 'dot-accent-open' : 'dot-accent'); });
        (pts.length > 1 ? [pts[0], pts[pts.length - 1]] : pts).forEach(function (p) { txt(B, xcb(p.s), yb(p.v) - 10, p.v.toFixed(1), 't-accent halo', 'middle'); });
      }
    },

    clock: function (el) {
      var K = D.clock, w = Math.max(260, el.clientWidth), narrow = w < 560;
      var padL = narrow ? 2 : 128, padR = 12, x = d3.scaleLinear().domain([6, 21]).range([padL, w - padR]);
      var shadeTop = narrow ? 44 : 60, axisY = shadeTop + 66, bTitle = axisY + 64, rowGap = narrow ? 58 : 46;
      var bRow = function (i) { return bTitle + 24 + i * rowGap + (narrow ? 16 : 0); };
      var h = bRow(K.shares.length - 1) + 26, g = frame(el, h).svg;
      txt(g, 0, 14, 'When large fires burn', 't-title');
      g.append('rect').attr('x', x(15)).attr('width', x(21) - x(15)).attr('y', shadeTop).attr('height', axisY - shadeTop).attr('class', 'band');
      txt(g, x(21) - 6, shadeTop + 16, narrow ? 'after 15:00' : 'after 15:00: no counting satellite overhead', null, 'end');
      K.passes.forEach(function (p) {
        vline(g, x(p.t), shadeTop - 6, axisY, 'pass');
        txt(g, x(p.t), narrow ? shadeTop - 12 : shadeTop - 26, p.time + (narrow ? '' : ' pass'), 't-strong', 'middle');
        if (!narrow) txt(g, x(p.t), shadeTop - 12, p.sats, null, 'middle');
      });
      hline(g, x(6), x(21), axisY, 'base');
      [6, 9, 12, 15, 18, 21].forEach(function (t) {
        vline(g, x(t), axisY, axisY + 4, 'base');
        txt(g, x(t), axisY + 18, (t < 10 ? '0' : '') + t + ':00', null, t === 6 ? 'start' : t === 21 ? 'end' : 'middle');
      });
      var p0 = K.peaks[0], p1 = K.peaks[1], ay = axisY - 22;
      g.append('path').attr('d', 'M' + (x(p0.t) + 9) + ',' + ay + 'L' + (x(p1.t) - 10) + ',' + ay).attr('class', 'arrow');
      g.append('path').attr('d', 'M' + (x(p1.t) - 16) + ',' + (ay - 4.5) + 'L' + (x(p1.t) - 9) + ',' + ay + 'L' + (x(p1.t) - 16) + ',' + (ay + 4.5)).attr('class', 'arrow');
      K.peaks.forEach(function (pk, k) {
        g.append('circle').attr('cx', x(pk.t)).attr('cy', ay).attr('r', 5.5).attr('class', k ? 'dot-accent' : 'dot-open');
        txt(g, x(pk.t) + (k ? 11 : -11), ay - 10, narrow ? pk.year + ' peak' : pk.year + ' peak, ' + pk.label, (k ? 't-accent' : 't-strong') + ' halo', k ? 'start' : 'end');
      });
      txt(g, 0, bTitle, 'Share of large fires that burned after 15:00', 't-title');
      K.shares.forEach(function (r, i) {
        var y = bRow(i), xa = x(6) + (x(21) - x(6)) * (1 - r.after / 100), barH = 20;
        if (narrow) txt(g, 0, y - 6, r.label, 't-strong'); else txt(g, 0, y + barH / 2 + 4, r.label, 't-strong');
        g.append('rect').attr('x', x(6)).attr('width', Math.max(0, xa - x(6) - 1)).attr('y', y).attr('height', barH).attr('class', 'shade');
        g.append('rect').attr('x', xa).attr('width', x(21) - xa).attr('y', y).attr('height', barH).attr('class', 'fill-accent');
        var lab = (r.more ? 'more than ' : '') + r.after + '% after 15:00';
        if (r.after >= 50) txt(g, xa + 8, y + barH / 2 + 4.5, lab, 't-on-accent', 'start');
        else txt(g, xa - 8, y + barH / 2 + 4.5, lab, 't-accent', 'end');
      });
    },

    costs: function (el) {
      var w = Math.max(260, el.clientWidth), narrow = w < 560, m = { l: narrow ? 8 : 168, r: 78 }, rowH = narrow ? 58 : 44, top = 36;
      var h = top + D.costs.length * rowH + 30, g = frame(el, h).svg;
      var x = d3.scaleLinear().domain([0, 3000]).range([m.l, w - m.r]);
      [0, 1000, 2000, 3000].forEach(function (t) { vline(g, x(t), top - 6, h - 24, t ? 'grid' : 'base'); txt(g, x(t), h - 8, inr(t), null, 'middle'); });
      vline(g, x(2500), top - 12, h - 24, 'ref');
      txt(g, x(2500), top - 18, 'Contract: \u20b92,500 an acre', 't-deep', 'middle');
      D.costs.forEach(function (c, i) {
        var y = top + i * rowH + rowH / 2 + (narrow ? 8 : 0), lx = x(Math.max(c.p75, 2500)) + 8;
        if (narrow) txt(g, m.l, y - 15, c.route + ', ' + c.detail, 't-strong');
        else { txt(g, 0, y - 2, c.route, 't-strong'); txt(g, 0, y + 13, c.detail); }
        hline(g, x(c.p25), x(c.p75), y, 'range');
        g.append('circle').attr('cx', x(c.med)).attr('cy', y).attr('r', 4.5).attr('class', 'dot-ink');
        txt(g, lx, y + 4, inr(c.med), 't-strong');
        txt(g, lx, y + 18, 'n = ' + c.n);
      });
    },

    trial: function (el) {
      var w = Math.max(260, el.clientWidth), narrow = w < 560, m = { l: narrow ? 14 : 184, r: 16 }, rowH = 30, groupGap = 30, top = 22;
      var rows = D.trial, h = top + rows.length * rowH + 2 * groupGap + 40, g = frame(el, h).svg;
      var x = d3.scaleLinear().domain([-10, 22]).range([m.l, w - m.r]);
      var y = 0, last = null, titles = [];
      rows.forEach(function (r) {
        if (r.measure !== last) { y += last ? groupGap : 0; last = r.measure; titles.push({ title: r.measure, y: top + y }); y += 20; }
        r._y = top + y + rowH / 2; y += rowH;
      });
      [-10, -5, 0, 5, 10, 15, 20].forEach(function (t) {
        vline(g, x(t), top - 4, h - 26, t === 0 ? 'zero' : 'grid');
        txt(g, x(t), h - 8, (t > 0 ? '+' : '') + minus(t, 0), null, 'middle');
      });
      titles.forEach(function (p) { txt(g, narrow ? m.l : 0, p.y + 12, p.title, 't-title'); });
      rows.forEach(function (r) {
        var lo = r.est - 1.96 * r.se, hi = r.est + 1.96 * r.se, adv = r.arm.indexOf('up front') >= 0, k = adv ? 'accent' : 'mute';
        if (!narrow) txt(g, 0, r._y + 4, r.arm, adv ? 't-ink' : null);
        hline(g, x(lo), x(hi), r._y, 'ci-' + k);
        g.append('circle').attr('cx', x(r.est)).attr('cy', r._y).attr('r', 5).attr('class', 'dot-' + k);
        var lab = (narrow ? r.arm + ': ' : '') + (r.est > 0 ? '+' : '') + minus(r.est, 1) + ' (' + minus(lo, 1) + ' to ' + minus(hi, 1) + ')';
        var tx = x(hi) + 8, anchor = 'start';
        if (tx > w - 150) { tx = x(lo) - 8; anchor = 'end'; }
        if (narrow) { tx = m.l; anchor = 'start'; }
        txt(g, tx, narrow ? r._y - 9 : r._y + 4, lab, adv ? 't-accent' : null, anchor);
      });
    },

    calc: function (el) {
      var input = document.getElementById('acres'), out = document.getElementById('acres-out'), box = document.getElementById('calc-out');
      if (!input) return;
      var K = D.contract;
      var draw = function () {
        var a = +input.value, paid = Math.min(a, K.fullAcres) + 0.5 * Math.min(Math.max(a - K.fullAcres, 0), K.halfToAcres - K.fullAcres);
        var adv = K.advance * paid, fin = K.final * paid;
        out.textContent = (a % 1 ? a.toFixed(1) : a) + (a === 1 ? ' acre' : ' acres');
        box.innerHTML = '<div><div class="k">At enrolment</div><div class="v">' + inr(adv) + '</div></div>' +
          '<div><div class="k">After a clean season</div><div class="v">' + inr(fin) + '</div></div>' +
          '<div><div class="k">In total</div><div class="v">' + inr(adv + fin) + '</div></div>';
        var f = frame(el, 44), g = f.svg, x = d3.scaleLinear().domain([0, 43750]).range([0, f.w]);
        g.append('rect').attr('x', 0).attr('width', f.w).attr('y', 8).attr('height', 14).attr('class', 'shade');
        g.append('rect').attr('x', 0).attr('width', x(adv)).attr('y', 8).attr('height', 14).attr('class', 'fill-mid');
        g.append('rect').attr('x', x(adv)).attr('width', x(adv + fin) - x(adv)).attr('y', 8).attr('height', 14).attr('class', 'fill-deep');
        txt(g, f.w, 40, 'most a farmer can receive: \u20b943,750', null, 'end');
      };
      if (!input._wired) { input.addEventListener('input', draw); input._wired = true; }
      draw();
    },

    pay: function (el) {
      var w = Math.max(260, el.clientWidth), narrow = w < 560, labelW = narrow ? 0 : 176, barH = 34;
      var rows = [
        { label: ['2027 season'], segs: [{ who: 'Punjab', v: 500 }, { who: 'Punjab', v: 2000 }] },
        { label: ['From 2028,', 'after the evaluation'], segs: [{ who: 'Punjab', v: 500 }, { who: 'Centre', v: 1500 }, { who: 'Delhi', v: 500 }] }
      ];
      var cls = { Punjab: 'seg-a', Centre: 'seg-b', Delhi: 'seg-c' };
      var rowH = (narrow ? 22 : 0) + 22 + barH + 28, h = rows.length * rowH + 22;
      var g = frame(el, h).svg, x = d3.scaleLinear().domain([0, 2500]).range([labelW, w - 2]);
      rows.forEach(function (r, i) {
        var top = i * rowH, y = top + (narrow ? 22 : 0) + 22;
        if (narrow) txt(g, 0, top + 13, r.label.join(' '), 't-strong');
        else r.label.forEach(function (ln, k) { txt(g, 0, y + barH / 2 + 4 + (k - (r.label.length - 1) / 2) * 16, ln, 't-strong'); });
        [[0, 500, 'at enrolment'], [500, 2500, 'after a clean season']].forEach(function (n) {
          var a = x(n[0]) + 1, b = x(n[1]) - 3;
          g.append('path').attr('d', 'M' + a + ',' + (y - 5) + 'V' + (y - 9) + 'H' + b + 'V' + (y - 5)).attr('class', 'bracket');
          var t = txt(g, (a + b) / 2, y - 13, n[2], null, 'middle');
          if (t.node().getComputedTextLength() > b - a + 8) t.text(n[1] === 500 ? 'advance' : 'final');
          var half = t.node().getComputedTextLength() / 2;
          t.attr('x', clamp((a + b) / 2, half + 1, w - half - 1));
        });
        var acc = 0;
        r.segs.forEach(function (sg) {
          var x0 = x(acc), x1 = x(acc + sg.v) - 2;
          g.append('rect').attr('x', x0).attr('width', Math.max(0, x1 - x0)).attr('y', y).attr('height', barH).attr('class', cls[sg.who]);
          var t = txt(g, (x0 + x1) / 2, y + barH / 2 + 4.5, sg.who + ' ' + inr(sg.v), cls[sg.who] + '-t', 'middle');
          var tw = t.node().getComputedTextLength();
          if (tw > x1 - x0 - 12) t.attr('y', y + barH + 15).attr('class', 't-strong').attr('x', clamp((x0 + x1) / 2, tw / 2 + 1, w - tw / 2 - 1));
          acc += sg.v;
        });
      });
      txt(g, w - 2, h - 2, '\u20b92,500 an acre in total', null, 'end');
    },

    explorer: function (el) {
      var input = document.getElementById('effect-input'), res = document.getElementById('effect-res'), scaleEl = document.getElementById('effect-scale');
      if (!input || !res) return;
      var M = D.model, perPoint = M.deathsPerAcre * M.enrolledLakhAcres * 1e5 / 100;
      var deaths = function (e) { return perPoint * e; };
      var pub = function (e) { return M.publicFixedCrore + M.publicPerPointCrore * e; };
      var perDeath = function (e) { return pub(e) * 100 / deaths(e); };                  // rupees lakh per death averted
      var lo = +input.min, hi = +input.max;
      var pos = function (v) { return 'calc(9px + (100% - 18px) * ' + ((v - lo) / (hi - lo)).toFixed(4) + ')'; };
      if (scaleEl && !scaleEl.childNodes.length) {
        var band = document.createElement('span');
        band.className = 'band'; band.style.left = pos(M.trialLow);
        band.style.width = 'calc((100% - 18px) * ' + ((M.trialHigh - M.trialLow) / (hi - lo)).toFixed(4) + ')';
        scaleEl.appendChild(band);
        [[1, '1', ''], [M.passMark, String(M.passMark), 'pass mark'], [M.assumed, String(M.assumed), 'our assumption'], [10, '10', ''], [15, '15', ''], [20, '20', '']].forEach(function (t) {
          var sp = document.createElement('span');
          sp.className = 'tick' + (t[0] === M.assumed ? ' tick-low' : ''); sp.style.left = pos(t[0]);
          sp.innerHTML = '<b>' + t[1] + '</b>' + (t[2] ? '<span class="lab">' + t[2] + '</span>' : '');
          scaleEl.appendChild(sp);
        });
      }
      var draw = function () {
        var e = +input.value, et = (e % 1 ? e.toFixed(1) : e) + (e === 1 ? ' point' : ' points');
        res.innerHTML = 'At an effect of <b>' + et + '</b>, about <b>' + fmt(roundAbout(deaths(e))) + ' early deaths</b> are averted a year and ' +
          (M.enrolledLakhAcres * e / 100).toFixed(1) + ' lakh fewer acres burn. Public money comes to ' + inr(pub(e)) +
          ' crore a year, or about <b>' + inr(perDeath(e)) + ' lakh per death averted</b>.';
        var w = Math.max(260, el.clientWidth), narrow = w < 600, gap = 44, pw = narrow ? w : (w - gap) / 2, ph = 252;
        var h = narrow ? ph * 2 + 36 : ph, g = frame(el, h).svg;
        var panel = function (p, title, fn, dom, fmtY, ref) {
          var m = { l: 52, r: 12, t: 34, b: 46 };
          var x = d3.scaleLinear().domain([0, 20]).range([m.l, pw - m.r]);
          var y = d3.scaleLinear().domain(dom).nice(4).range([ph - m.b, m.t]);
          txt(p, 0, 14, title, 't-title');
          p.append('rect').attr('x', x(M.trialLow)).attr('width', x(M.trialHigh) - x(M.trialLow)).attr('y', m.t).attr('height', ph - m.b - m.t).attr('class', 'band');
          y.ticks(4).forEach(function (t) { hline(p, m.l, pw - m.r, y(t), t ? 'grid' : 'base'); txt(p, m.l - 8, y(t) + 4, fmtY(t), null, 'end'); });
          [0, 5, 10, 15, 20].forEach(function (t) { txt(p, x(t), ph - m.b + 17, t, null, 'middle'); });
          txt(p, pw - m.r, ph - 4, 'effect on burning, percentage points', null, 'end');
          vline(p, x(M.passMark), m.t, ph - m.b, 'pass');
          if (ref) {
            hline(p, m.l, pw - m.r, y(ref), 'ref-dash');
            txt(p, pw - m.r, y(ref) - 7, 'value of a statistical life, Indian case', 't-strong halo', 'end');
          }
          var pts = d3.range(0.5, 20.0001, 0.25).map(function (v) { return [x(v), y(Math.min(fn(v), y.domain()[1]))]; });
          p.append('path').attr('d', d3.line()(pts)).attr('class', 'line-accent');
          var cx = x(e), cy = y(Math.min(fn(e), y.domain()[1]));
          vline(p, cx, m.t, ph - m.b, 'cur');
          p.append('circle').attr('cx', cx).attr('cy', cy).attr('r', 5.5).attr('class', 'dot-cur');
        };
        panel(g.append('g'), 'Early deaths averted a year', deaths, [0, deaths(20)], function (v) { return fmt(v); });
        panel(g.append('g').attr('transform', narrow ? 'translate(0,' + (ph + 36) + ')' : 'translate(' + (pw + gap) + ',0)'),
          'Public money per death averted, \u20b9 lakh', perDeath, [0, perDeath(0.5)], function (v) { return fmt(v); }, M.vslLakh);
      };
      if (!input._wired) { input.addEventListener('input', draw); input._wired = true; }
      draw();
    },

    live: function (el) {
      var live = fires.meta;
      if (!live || !live.cumulative) return;
      var cur = live.cumulative.current, cmp = live.cumulative.compare;
      var pts = function (v) { return v.map(function (y, i) { return [i, y]; }); };
      smallMultiple(el, [
        { pts: pts(cmp.values), label: cmp.season + ': ' + fmt(cmp.values[cmp.values.length - 1]), cls: 'mute' },
        { pts: pts(cur.values), label: cur.season + ': ' + fmt(cur.values[cur.values.length - 1]), cls: 'accent' }
      ], fmt);
    },

    burnt: function (el) {
      var pair = s2Pair();
      if (!pair) return;
      var cur = pair[0], prev = pair[1], pp = pctPair(cur.weekly[cur.weekly.length - 1], prev.weekly[prev.weekly.length - 1]);
      var pts = function (r) { return [[0, 0]].concat(r.weekly.map(function (v, k) { return [Math.min(7 * k + 6, r.days - 1), v * 100]; })); };
      smallMultiple(el, [
        { pts: pts(prev), label: prev.season + ': ' + pp[1], cls: 'mute' },
        { pts: pts(cur), label: cur.season + ': ' + pp[0], cls: 'accent' }
      ], function (t) { return t + '%'; });
    }
  };

  function renderChart(el) {
    if (!el) return;
    var fn = charts[el.getAttribute('data-chart')];
    if (fn) { try { fn(el); } catch (e) { if (window.console) console.error(e); } }
  }
  function renderAll() { document.querySelectorAll('[data-chart]').forEach(function (el) { if (!el.closest('[hidden]')) renderChart(el); }); }
  function labelTables() {
    document.querySelectorAll('table.stack').forEach(function (tb) {
      var heads = Array.prototype.map.call(tb.querySelectorAll('thead th'), function (th) { return th.textContent.trim(); });
      tb.querySelectorAll('tbody tr').forEach(function (tr) {
        Array.prototype.forEach.call(tr.children, function (td, i) { if (heads[i]) td.setAttribute('data-label', heads[i]); });
      });
    });
  }

  /* ------------------------------------------------------------ sharing */
  function wireShare() {
    var url = window.location.href.split('#')[0];
    var line = 'A proposal to pay Punjab\u2019s farmers \u20b92,500 an acre for a paddy field left unburnt, \u20b9500 of it at enrolment, checked by satellite.';
    var wa = document.getElementById('share-wa'), mail = document.getElementById('share-mail');
    if (wa) wa.href = 'https://wa.me/?text=' + encodeURIComponent(line + ' ' + url);
    if (mail) mail.href = 'mailto:?subject=' + encodeURIComponent('The Clean Field Contract') + '&body=' + encodeURIComponent(line + '\n\n' + url);
    var copy = document.getElementById('share-copy');
    if (copy) copy.addEventListener('click', function () {
      var done = function () { copy.textContent = 'Link copied'; setTimeout(function () { copy.textContent = 'Copy the link'; }, 2200); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { window.prompt('Copy this link', url); });
      else window.prompt('Copy this link', url);
    });
    var pr = document.getElementById('share-print');
    if (pr) pr.addEventListener('click', function () { window.print(); });
  }

  /* ------------------------------------------------------------ the page clears as the argument turns */
  var evidenceEl = document.getElementById('evidence'), contractEl = document.getElementById('contract');
  function updateAir() {
    if (!evidenceEl || !contractEl) return;
    var vh = window.innerHeight, a = evidenceEl.getBoundingClientRect().top, b = contractEl.getBoundingClientRect().top;
    var t = clamp((vh * 0.6 - a) / Math.max(1, b - a), 0, 1);
    root.style.setProperty('--page', d3.interpolateRgb(tok('--haze'), tok('--clear'))(t));
  }

  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () { ticking = false; pickStep(); updateScrub(); });
  }, { passive: true });
  var lastW = window.innerWidth;
  window.addEventListener('resize', function () {
    if (mapOK) resizeStage();
    if (Math.abs(window.innerWidth - lastW) > 4) { lastW = window.innerWidth; renderAll(); }
  });
  var schemeMQ = window.matchMedia('(prefers-color-scheme: dark)');
  var onScheme = function () { root.style.removeProperty('--page'); scars.bitmap = null; fireDrawn.key = ''; if (mapOK) renderMap(); renderAll(); };
  if (schemeMQ.addEventListener) schemeMQ.addEventListener('change', onScheme);

  labelTables();
  if (mapOK) initStage();
  renderAll();
  wireShare();
  updateAir();
  if (mapOK) { loadAssets(); loadWindField(); loadFires(); }
  loadBurnt();
})();
