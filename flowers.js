(function () {
  'use strict';

  var PI = Math.PI, FPS = 30;
  var CAM_Y = -0.5, CAM_Z = 8.0;       // camera looks at the bouquet from the front
  var DITHER = 0.6;                    // strength of the ordered dither between tones
  var PIV_X = 0, PIV_Y = -1.3;         // the bouquet sways around its tie point

  // ---------- helpers ----------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var rand = mulberry32(11);
  function uniform(a, b) { return a + (b - a) * rand(); }
  function hex(s) {                      // '#rrggbb' -> packed ABGR for a Uint32 pixel buffer
    var n = parseInt(s.slice(1), 16);
    return (0xFF000000 | ((n & 255) << 16) | (n & 0xFF00) | ((n >> 16) & 255)) >>> 0;
  }
  function ramp(list) { return list.map(hex); }

  // ---------- palettes (dark -> light) ----------
  var M = { A: 1, B: 2, C: 3, STAMEN: 4, LEAF: 5, STEM: 6, PAPER: 7, INNER: 8, RIBBON: 9, FILLER: 10, ANTHER: 11 };
  var RAMPS = [null,
    ramp(['#3f1240', '#7c1f62', '#bf3481', '#ee63a4', '#ff9cc4', '#ffd2e3']),   // hot pink lily
    ramp(['#451036', '#8a1f55', '#c93a6c', '#ee6a90', '#ffa0b4', '#ffd5dc']),   // rose lily
    ramp(['#4a1b4c', '#8e3475', '#cf5f9d', '#f290ba', '#ffbcd5', '#ffe4ee']),   // blush lily
    ramp(['#6e3512', '#b4601a', '#e89a28', '#ffcf55', '#fff0a0']),              // stamens
    ramp(['#0b2f2c', '#134a3a', '#1f6b46', '#3a9657', '#6cc374']),              // leaves
    ramp(['#0b2f2c', '#14503a', '#238048', '#4aa65e']),                          // stems
    ramp(['#7a5a58', '#aa8279', '#d6b4a6', '#f1d9c9', '#fff2e4']),              // paper outside
    ramp(['#4b3552', '#6d4d70', '#8f6b8c', '#b290a8']),                          // paper inside
    ramp(['#4f0f33', '#8a1a56', '#c42b7b', '#ee5c9f', '#ff9ac4']),              // ribbon
    ramp(['#c8b8e8', '#e6dcff', '#fff6fb', '#ffffff']),                          // baby's breath
    ramp(['#b8461a', '#ee7a2a', '#ffb347'])                                      // anthers
  ];
  var SKYR = ramp(['#0a0414', '#10061f', '#170a2b', '#1f0e38', '#2a1244', '#3b1752', '#52195f', '#6f2269', '#8f2c73']);
  var MOONR = ramp(['#8d7fa6', '#b6a9cf', '#dcd3ea', '#f7f1f4', '#fffbe8']);
  var STARR = ramp(['#3d3070', '#6f62b0', '#bdb0ee', '#fff2cc']);
  var SPARKR = ramp(['#7a2a6e', '#d65fa0', '#ffb3d4', '#fff3b0', '#ffffff']);
  var DARK = hex('#0a0414');

  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function quant(t, n, x, y, strength) {
    var v = t * (n - 1) + (BAYER[((y & 3) << 2) | (x & 3)] - 7.5) / 16 * strength;
    var l = Math.floor(v + 0.5);
    return l < 0 ? 0 : (l > n - 1 ? n - 1 : l);
  }

  // object ids (outlines are drawn between different ids)
  var ID_STAMEN = 120, ID_SPRIG = 121, ID_FILLER = 122;
  var ID_PAPER = 200, ID_BAND = 201, ID_BOW = 202, ID_INNER = 203, ID_LIP = 204;

  var LIGHT = (function () {
    var x = -0.45, y = 0.55, z = 0.70, l = Math.sqrt(x * x + y * y + z * z);
    return [x / l, y / l, z / l];
  })();

  // ---------- screen state ----------
  var lw = 0, lh = 0, HW = 0, HH = 0, F = 1, PPU = 1;
  var bufZ, bufId, bufMat, bufLvl;
  var bgZ, bgId, bgMat, bgLvl;
  var fgId, fgMat, fgLvl;
  var sky, imageData, out32, fills;
  var stars = [], sparkles = [];
  var swC = 1, swS = 0;

  function alloc() {
    var n = lw * lh;
    bufZ = new Float32Array(n); bufId = new Uint8Array(n); bufMat = new Uint8Array(n); bufLvl = new Uint8Array(n);
    bgZ = new Float32Array(n); bgId = new Uint8Array(n); bgMat = new Uint8Array(n); bgLvl = new Uint8Array(n);
    fgId = new Uint8Array(n); fgMat = new Uint8Array(n); fgLvl = new Uint8Array(n);
    sky = new Uint32Array(n);
    fills = new Int32Array(n * 2);
  }

  // projection of a world point to a pixel (with the bouquet sway)
  var PXI = 0, PYI = 0;
  function project(wx, wy, wz) {
    var dx = wx - PIV_X, dy = wy - PIV_Y;
    var x = PIV_X + swC * dx - swS * dy, y = PIV_Y + swS * dx + swC * dy;
    var depth = CAM_Z - wz; if (depth < 3) depth = 3;
    PXI = Math.round(HW + F * x / depth);
    PYI = Math.round(HH - F * (y - CAM_Y) / depth);
  }
  function putPx(ix, iy, z, id, mat, lvl) {
    if (ix < 0 || ix >= lw || iy < 0 || iy >= lh) return;
    var c = iy * lw + ix;
    if (z <= bufZ[c]) return;
    bufZ[c] = z; bufId[c] = id; bufMat[c] = mat; bufLvl[c] = lvl;
  }
  function plot(wx, wy, wz, id, mat, t) {
    project(wx, wy, wz);
    var ix = PXI, iy = PYI;
    if (ix < 0 || ix >= lw || iy < 0 || iy >= lh) return;
    var c = iy * lw + ix;
    if (wz <= bufZ[c]) return;
    bufZ[c] = wz; bufId[c] = id; bufMat[c] = mat;
    bufLvl[c] = quant(t, RAMPS[mat].length, ix, iy, DITHER);
  }

  // Draw a grid of 3D points as a shaded surface. G holds a base tone per point,
  // kLight how strongly the light changes it, mask marks points drawn in the darkest tone.
  function drawSurface(P, nu, nv, id, mat, G, mask, kLight) {
    for (var i = 0; i < nu; i++) {
      var i0 = i > 0 ? i - 1 : 0, i1 = i < nu - 1 ? i + 1 : nu - 1;
      for (var j = 0; j < nv; j++) {
        var idx = i * nv + j, k = idx * 3, t;
        if (mask && mask[idx]) {
          t = -1;
        } else {
          t = G[idx];
          if (kLight) {
            var j0 = j > 0 ? j - 1 : 0, j1 = j < nv - 1 ? j + 1 : nv - 1;
            var a = (i1 * nv + j) * 3, b = (i0 * nv + j) * 3;
            var dux = P[a] - P[b], duy = P[a + 1] - P[b + 1], duz = P[a + 2] - P[b + 2];
            a = (i * nv + j1) * 3; b = (i * nv + j0) * 3;
            var dvx = P[a] - P[b], dvy = P[a + 1] - P[b + 1], dvz = P[a + 2] - P[b + 2];
            var nx = duy * dvz - duz * dvy, ny = duz * dvx - dux * dvz, nz = dux * dvy - duy * dvx;
            var len = Math.max(Math.sqrt(nx * nx + ny * ny + nz * nz), 1e-9);
            nx /= len; ny /= len; nz /= len;
            if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
            var diff = Math.max(nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2], 0);
            var rim = Math.pow(1 - nz, 2);
            t += kLight * ((0.65 * diff + 0.24 * rim) / 0.89);
          }
        }
        plot(P[k], P[k + 1], P[k + 2], id, mat, t);
      }
    }
  }

  // ---------- lilies ----------
  var NU = 60, NV = 30;
  var STAMEN_N = 40;
  var stamenBuf = new Float32Array(STAMEN_N * 3);

  function makeT(rot, center) {
    return { cx: Math.cos(rot[0]), sx: Math.sin(rot[0]), cy: Math.cos(rot[1]), sy: Math.sin(rot[1]),
             cz: Math.cos(rot[2]), sz: Math.sin(rot[2]), c: center };
  }
  function xform(x, y, z, T, buf, k) {
    var y1 = T.cx * y - T.sx * z, z1 = T.sx * y + T.cx * z;
    var x2 = T.cy * x + T.sy * z1, z2 = -T.sy * x + T.cy * z1;
    buf[k]     = T.cz * x2 - T.sz * y1 + T.c[0];
    buf[k + 1] = T.sz * x2 + T.cz * y1 + T.c[1];
    buf[k + 2] = z2 + T.c[2];
  }
  function frac(v) { return v - Math.floor(v); }

  function Lily(index, center, scale, mat, rot, phase, bloom) {
    this.index = index; this.center = center; this.scale = scale; this.mat = mat;
    this.rot = rot; this.phase = phase; this.bloom = bloom;
    this.us = new Float32Array(NU); this.vs = new Float32Array(NV);
    var i, j, k;
    for (i = 0; i < NU; i++) this.us[i] = 0.008 + (0.995 - 0.008) * i / (NU - 1);
    for (j = 0; j < NV; j++) this.vs[j] = -0.99 + 1.98 * j / (NV - 1);
    this.P = new Float32Array(NU * NV * 3);
    this.G = [new Float32Array(NU * NV), new Float32Array(NU * NV)];
    this.masks = [];
    for (k = 0; k < 3; k++) this.masks.push(new Uint8Array(NU * NV));
    for (i = 0; i < NU; i++) {
      var u = this.us[i];
      for (j = 0; j < NV; j++) {
        var v = this.vs[j], idx = i * NV + j;
        var g = 0.05 + 0.55 * Math.pow(u, 0.85) - 0.08 * Math.exp(-v * v * 40);
        this.G[0][idx] = g;
        this.G[1][idx] = g - 0.05;
        for (k = 0; k < 3; k++) {          // freckles in the throat, in blocks about two pixels wide
          var hi = Math.floor(u * 16), hj = Math.floor((v + 1) * 4);
          var r = frac(Math.sin(hi * 12.9898 + hj * 78.233 + k * 37.7 + index * 5.1) * 43758.5453);
          this.masks[k][idx] = (r < 0.34 && u > 0.10 && u < 0.46 && Math.abs(v) < 0.72) ? 1 : 0;
        }
      }
    }
  }
  Lily.prototype.petal = function (theta, spread, T) {
    var P = this.P, s = this.scale;
    var ct = Math.cos(theta), st = Math.sin(theta);
    for (var i = 0; i < NU; i++) {
      var u = this.us[i], su = Math.sin(PI * u);
      var radial = spread * u;
      var width = 0.31 * Math.pow(su, 0.75) * (1 - 0.60 * u);
      var ridge = 0.105 * su;
      var uc = Math.max(0, u - 0.68);
      var curl = 0.30 * uc * uc * 5;
      var zbase = 0.07 * Math.sin(2 * PI * u);
      var wave = Math.sin(3 * PI * u + theta);
      for (var j = 0; j < NV; j++) {
        var v = this.vs[j], vv = v * v;
        var height = ridge * (1 - vv) - 0.13 * vv * su + curl + 0.035 * wave * v;
        var x = radial * ct - width * v * st;
        var y = radial * st + width * v * ct;
        xform(x * s, y * s, (height + zbase) * s, T, P, (i * NV + j) * 3);
      }
    }
  };
  Lily.prototype.stamens = function (T) {
    var s = this.scale;
    for (var n = 0; n < 6; n++) {
      var ang = 2 * PI * n / 6 + 0.3, ca = Math.cos(ang), sa = Math.sin(ang);
      for (var i = 0; i < STAMEN_N; i++) {
        var u = i / (STAMEN_N - 1);
        var radius = (0.10 + 0.55 * u) * s;
        var height = (0.10 + 0.30 * u + 0.12 * Math.sin(PI * u)) * s;
        xform(radius * ca, radius * sa, height, T, stamenBuf, i * 3);
        plot(stamenBuf[i * 3], stamenBuf[i * 3 + 1], stamenBuf[i * 3 + 2], ID_STAMEN, M.STAMEN, 0.30 + 0.70 * u);
      }
      var k = (STAMEN_N - 1) * 3;
      var tz = stamenBuf[k + 2] + 0.03;
      project(stamenBuf[k], stamenBuf[k + 1], tz);
      var ax = PXI, ay = PYI;
      putPx(ax, ay, tz, ID_STAMEN, M.ANTHER, 2);
      putPx(ax + 1, ay, tz, ID_STAMEN, M.ANTHER, 1);
      putPx(ax, ay + 1, tz, ID_STAMEN, M.ANTHER, 1);
      putPx(ax + 1, ay + 1, tz, ID_STAMEN, M.ANTHER, 0);
    }
  };
  Lily.prototype.render = function (t, rot) {
    var T = makeT(rot, this.center);
    var bl = clamp(this.bloom + 0.10 * Math.sin(t * 0.65 + this.phase), 0.12, 1.12);
    var spread = 0.30 + 1.12 * bl;
    var twist = 0.08 * Math.sin(t * 0.4 + this.phase);
    for (var tier = 0; tier < 2; tier++) {
      for (var i = 0; i < 3; i++) {
        this.petal(2 * PI * i / 3 + tier * PI / 3 + twist, spread, T);
        drawSurface(this.P, NU, NV, 10 + this.index * 8 + tier * 3 + i, this.mat,
                    this.G[tier], tier === 0 ? this.masks[i] : null, 0.40);
      }
    }
    this.stamens(T);
  };

  var lilies = [
    new Lily(0, [0.00, 0.45, 0.35],  0.95, M.A, [-0.12, 0.00, 0.10],  0.0, 1.00),
    new Lily(1, [-1.55, -0.10, 0.05], 0.78, M.C, [-0.05, -0.55, -0.35], 1.7, 0.90),
    new Lily(2, [1.55, -0.05, 0.10],  0.80, M.B, [-0.08, 0.55, 0.30],  3.2, 0.92),
    new Lily(3, [-0.80, 1.55, -0.15], 0.52, M.B, [-0.65, -0.30, 0.40], 4.2, 0.55),
    new Lily(4, [0.90, 1.50, -0.20],  0.55, M.C, [-0.70, 0.35, -0.30], 5.1, 0.60)
  ];

  // ---------- leaves, stems, sprigs, baby's breath (built once) ----------
  var LU = 64, LV = 9;
  var leaves = [];
  (function () {
    var defs = [[165, 2.5, 0.24], [145, 2.7, 0.26], [125, 2.6, 0.24], [105, 2.2, 0.22],
                [75, 2.2, 0.22], [55, 2.6, 0.24], [35, 2.7, 0.26], [15, 2.5, 0.24]];
    defs.forEach(function (d, n) {
      var a = d[0] * PI / 180, dx = Math.cos(a), dy = Math.sin(a), dz = -0.12;
      var dl = Math.sqrt(dx * dx + dy * dy + dz * dz); dx /= dl; dy /= dl; dz /= dl;
      var sl = Math.max(Math.sqrt(dx * dx + dy * dy), 1e-9), sx = dy / sl, sy = -dx / sl;
      var bend = dx < 0 ? -1 : 1;
      var start = [(n - 3.5) * 0.04, -0.95, -0.85];
      var P = new Float32Array(LU * LV * 3), G = new Float32Array(LU * LV);
      for (var i = 0; i < LU; i++) {
        var u = 0.02 + 0.96 * i / (LU - 1);
        var W = d[2] * Math.pow(Math.sin(PI * u), 0.8);
        for (var j = 0; j < LV; j++) {
          var v = -1 + 2 * j / (LV - 1), k = (i * LV + j) * 3;
          var along = u * d[1], off = v * W + bend * u * u * d[1] * 0.35;
          P[k]     = start[0] + dx * along + sx * off;
          P[k + 1] = start[1] + dy * along + sy * off;
          P[k + 2] = start[2] + dz * along + 0.10 * Math.sin(PI * u) * (1 - v * v);
          G[i * LV + j] = 0.20 + 0.32 * u + 0.22 * Math.exp(-v * v * 30);
        }
      }
      leaves.push({ P: P, G: G, id: 60 + n });
    });
  })();

  var SU = 64, SV = 5;
  var stems = [];
  lilies.forEach(function (l, n) {
    var cx = Math.cos(l.rot[0]), sx = Math.sin(l.rot[0]), cy = Math.cos(l.rot[1]), sy = Math.sin(l.rot[1]);
    var fy = -sx, fz1 = cx;                    // facing of the flower after the x tilt
    var fx = sy * fz1, fz = cy * fz1;          // and after the y tilt
    var e = [l.center[0] - fx * 0.15, l.center[1] - fy * 0.15, l.center[2] - fz * 0.15];
    var s = [(n - 2) * 0.05, -1.35, -0.10];
    var bow = 0.14 * (e[0] >= 0 ? 1 : -1) * (Math.abs(e[0]) > 0.2 ? 1 : 0.3);
    var P = new Float32Array(SU * SV * 3), G = new Float32Array(SU * SV);
    for (var i = 0; i < SU; i++) {
      var u = i / (SU - 1);
      for (var j = 0; j < SV; j++) {
        var v = -1 + 2 * j / (SV - 1), k = (i * SV + j) * 3;
        P[k]     = s[0] * (1 - u) + e[0] * u + bow * Math.sin(PI * u) + v * 0.05;
        P[k + 1] = s[1] * (1 - u) + e[1] * u;
        P[k + 2] = s[2] * (1 - u) + e[2] * u;
        G[i * SV + j] = 0.85 - 0.6 * (j / (SV - 1));
      }
    }
    stems.push({ P: P, G: G, id: 80 + n });
  });

  var fillers = [], sprigs = [];
  (function () {
    for (var n = 0; n < 40; n++) {
      var a = uniform(0.06 * PI, 0.94 * PI), rho = uniform(0.82, 1.22);
      var x = Math.cos(a) * 2.8 * rho, y = 0.15 + Math.sin(a) * 2.0 * rho;
      fillers.push({ x: x, y: y, z: uniform(-0.45, -0.15), phase: uniform(0, 2 * PI), speed: uniform(0.8, 1.8) });
    }
    for (var m = 0; m < 14; m++) {
      var f = fillers[m * 2 + 1], pts = [], N = 170;
      var bowx = (f.x > 0 ? 1 : -1) * uniform(0.1, 0.35);
      for (var i = 0; i < N; i++) {
        var u = i / (N - 1);
        pts.push([(0.0) * (1 - u) + f.x * u + bowx * Math.sin(PI * u),
                  -1.35 * (1 - u) + f.y * u,
                  -0.45 * (1 - u) + f.z * u]);
      }
      sprigs.push(pts);
    }
  })();

  // ---------- static layers: night sky, paper cone, ribbon ----------
  function buildSky() {
    var mr = Math.max(7, Math.floor(Math.min(lw, lh) * 0.085));
    var landscape = lw > lh * 1.1;
    var mx = landscape ? Math.floor(lw * 0.15) : Math.floor(lw * 0.78);
    var my = landscape ? Math.floor(lh * 0.22) : Math.floor(lh * 0.10 + mr);
    var gx = HW, gy = HH - 0.4 * PPU, R = Math.min(lw, lh * 1.5) * 0.5;
    var craters = [[-0.35, -0.2, 0.22], [0.25, 0.3, 0.28], [0.3, -0.45, 0.14], [-0.1, 0.55, 0.16]];
    for (var y = 0; y < lh; y++) {
      for (var x = 0; x < lw; x++) {
        var dm = Math.sqrt((x - mx) * (x - mx) + (y - my) * (y - my));
        if (dm <= mr) {
          var nx = (x - mx) / mr, ny = (y - my) / mr, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
          var lum = clamp(-0.5 * nx - 0.5 * ny + 0.7 * nz, 0, 1);
          var t = 0.35 + 0.65 * lum;
          for (var c = 0; c < craters.length; c++) {
            var cdx = nx - craters[c][0], cdy = ny - craters[c][1];
            if (cdx * cdx + cdy * cdy < craters[c][2] * craters[c][2]) t -= 0.24;
          }
          sky[y * lw + x] = MOONR[quant(t, MOONR.length, x, y, 0.5)];
          continue;
        }
        var d = Math.sqrt((x - gx) * (x - gx) + (y - gy) * (y - gy) * 1.15) / R;
        var g = clamp(1 - d, 0, 1); g = g * g;
        var s = 0.10 + 0.26 * (y / lh) + 0.46 * g;
        if (dm < mr * 2.6) { var gm = 1 - dm / (mr * 2.6); s += 0.22 * gm * gm; }
        sky[y * lw + x] = SKYR[quant(s, SKYR.length, x, y, 0.9)];
      }
    }
  }

  function buildStars() {
    stars = []; sparkles = [];
    var count = Math.floor(lw * lh / 420), n;
    for (n = 0; n < count; n++) {
      var r = rand();
      stars.push({ x: Math.floor(uniform(1, lw - 1)), y: Math.floor(uniform(1, lh * 0.92)),
                   kind: r < 0.08 ? 2 : (r < 0.3 ? 1 : 0), ph: uniform(0, 2 * PI), sp: uniform(0.6, 2.0) });
    }
    for (n = 0; n < 9; n++) {
      var a = uniform(0, 2 * PI);
      sparkles.push({ x: Math.floor(clamp(HW + Math.cos(a) * uniform(2.7, 3.5) * PPU, 4, lw - 5)),
                      y: Math.floor(clamp(HH - 0.4 * PPU + Math.sin(a) * uniform(2.2, 2.9) * PPU, 4, lh - 5)),
                      ph: uniform(0, 2 * PI), sp: uniform(0.7, 1.5) });
    }
  }

  function tailTest(wx, wy, ax, ay, bx, by, w0, w1) {
    var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    var s = ((wx - ax) * dx + (wy - ay) * dy) / L2;
    if (s < 0 || s > 1) return null;
    var px = ax + dx * s, py = ay + dy * s;
    var dist = Math.sqrt((wx - px) * (wx - px) + (wy - py) * (wy - py));
    var hw = w0 + (w1 - w0) * s;
    if (dist > hw) return null;
    if (s > 1 - 0.2 * (1 - dist / hw)) return null;       // V-shaped end
    var side = ((wx - ax) * dy - (wy - ay) * dx) / Math.sqrt(L2) / hw;
    return [s, side];
  }

  function buildStatic() {
    bgZ.fill(-Infinity); bgId.fill(0); bgMat.fill(0); bgLvl.fill(0);
    fgId.fill(0); fgMat.fill(0); fgLvl.fill(0);
    var RX = 1.5, YC = -0.8, RY = 0.4, TIPY = -3.15, YR = -1.95, EXPO = 0.85;
    var hwR = RX * Math.pow((YR - TIPY) / (YC - TIPY), EXPO);
    var BCY = YR - 0.15;
    var step = Math.max(6, Math.round(PPU * 0.42));
    var creases = [-0.62, -0.12, 0.42];
    for (var y = 0; y < lh; y++) {
      for (var x = 0; x < lw; x++) {
        var c = y * lw + x;
        var wx = (x - HW) / PPU, wy = CAM_Y - (y - HH) / PPU;
        var ex = wx / RX, ey = (wy - YC) / RY, e2 = ex * ex + ey * ey;
        var lx = wx / (RX + 0.07), ly = (wy - YC) / (RY + 0.10), l2 = lx * lx + ly * ly;
        var t;
        if (e2 <= 1) {                                           // inside of the paper cone
          t = clamp(0.55 - 0.35 * Math.abs(ex) + 0.25 * ey, 0, 1);
          bgZ[c] = -6; bgId[c] = ID_INNER; bgMat[c] = M.INNER;
          bgLvl[c] = quant(t, RAMPS[M.INNER].length, x, y, 0.6);
        } else if (l2 <= 1 && wy >= YC - 0.02) {                 // thickness of the paper's back lip
          bgZ[c] = -6; bgId[c] = ID_LIP; bgMat[c] = M.PAPER;
          bgLvl[c] = quant(0.78, RAMPS[M.PAPER].length, x, y, 0.6);
        }

        var h = (wy - TIPY) / (YC - TIPY);
        var inPaper = false, hw = 0;
        if (h > 0) {
          hw = RX * Math.pow(h, EXPO);
          var rim = YC - RY * Math.sqrt(Math.max(0, 1 - ex * ex));
          if (Math.abs(wx) <= hw && wy <= rim) {
            inPaper = true;
            var s = wx / hw;
            t = 0.74 - 0.33 * s - 0.25 * Math.pow(1 - h, 1.2);
            for (var k = 0; k < creases.length; k++) {
              if (Math.abs(s - creases[k]) * hw * PPU < 0.8) t -= 0.38;
            }
            var rimDist = (rim - wy) * PPU;
            if (rimDist < 2.2) t = 0.98;
            var mat = M.PAPER, lvl = quant(t, RAMPS[M.PAPER].length, x, y, 0.5);
            var row = Math.floor(y / step), ox = (row & 1) * (step >> 1);
            if (rimDist > 5 && (y % step) < 2 && ((x + ox) % step) < 2 && t > 0.35) { mat = M.RIBBON; lvl = 3; }
            fgId[c] = ID_PAPER; fgMat[c] = mat; fgLvl[c] = lvl;
          }
        }
        if (inPaper) {                                           // ribbon band around the cone
          var yb = YR - 0.15 * Math.sqrt(Math.max(0, 1 - (wx / hwR) * (wx / hwR)));
          var d = (wy - yb) / 0.095;
          if (Math.abs(d) <= 1) {
            t = 0.62 - 0.34 * d - 0.18 * Math.abs(wx / hwR);
            fgId[c] = ID_BAND; fgMat[c] = M.RIBBON; fgLvl[c] = quant(t, RAMPS[M.RIBBON].length, x, y, 0.5);
          }
        }

        // bow: two loops, a knot and two tails
        var done = false, q, phi, cx0, cy0, rx, ry, ldx, ldy, lxx, lyy, side;
        for (side = -1; side <= 1 && !done; side += 2) {
          cx0 = side * 0.38; cy0 = BCY + 0.13; rx = 0.36; ry = 0.19; phi = side * 0.45;
          ldx = wx - cx0; ldy = wy - cy0;
          lxx = ldx * Math.cos(phi) + ldy * Math.sin(phi);
          lyy = -ldx * Math.sin(phi) + ldy * Math.cos(phi);
          q = (lxx / rx) * (lxx / rx) + (lyy / ry) * (lyy / ry);
          if (q <= 1 && q >= 0.30) {
            t = 0.55 + 0.35 * (lyy / ry) - (q > 0.8 ? 0.22 : 0);
            fgId[c] = ID_BOW; fgMat[c] = M.RIBBON; fgLvl[c] = quant(t, RAMPS[M.RIBBON].length, x, y, 0.5);
            done = true;
          }
        }
        var tl = tailTest(wx, wy, -0.06, BCY - 0.05, -0.27, BCY - 0.55, 0.09, 0.12);
        var tr = tailTest(wx, wy, 0.06, BCY - 0.05, 0.29, BCY - 0.50, 0.09, 0.12);
        var tail = tl || tr;
        if (tail) {
          t = 0.50 + 0.22 * (1 - tail[0]) + 0.20 * tail[1];
          fgId[c] = ID_BOW; fgMat[c] = M.RIBBON; fgLvl[c] = quant(t, RAMPS[M.RIBBON].length, x, y, 0.5);
        }
        var kdx = wx, kdy = wy - BCY;
        if (kdx * kdx + kdy * kdy <= 0.14 * 0.14) {
          t = 0.62 - 0.4 * (kdy / 0.14) * 0.5 - 0.15 * (kdx / 0.14);
          fgId[c] = ID_BOW; fgMat[c] = M.RIBBON; fgLvl[c] = quant(t, RAMPS[M.RIBBON].length, x, y, 0.5);
        }
      }
    }
  }

  // ---------- per-frame passes ----------
  function closeHoles() {
    var cnt = 0, x, y, c, l, r, u, d;
    function bg(i) { var v = bufId[i]; return v === 0 || v === ID_INNER || v === ID_LIP; }
    function solid(i) { var v = bufId[i]; return v !== 0 && v < 120; }
    for (y = 1; y < lh - 1; y++) {
      for (x = 1; x < lw - 1; x++) {
        c = y * lw + x;
        if (!bg(c)) continue;
        l = c - 1; r = c + 1; u = c - lw; d = c + lw;
        if (solid(l) && solid(r) && bufId[l] === bufId[r]) { fills[cnt++] = c; fills[cnt++] = l; }
        else if (solid(u) && solid(d) && bufId[u] === bufId[d]) { fills[cnt++] = c; fills[cnt++] = u; }
      }
    }
    for (var i = 0; i < cnt; i += 2) {
      var dst = fills[i], src = fills[i + 1];
      bufZ[dst] = bufZ[src]; bufId[dst] = bufId[src]; bufMat[dst] = bufMat[src]; bufLvl[dst] = bufLvl[src];
    }
  }

  function outlines() {
    for (var y = 1; y < lh - 1; y++) {
      for (var x = 1; x < lw - 1; x++) {
        var c = y * lw + x, a = bufId[c];
        if (a === 0 || (a >= 120 && a < 200)) continue;
        var edge = false, behind = false;
        for (var n = 0; n < 4; n++) {
          var o = n === 0 ? c - 1 : (n === 1 ? c + 1 : (n === 2 ? c - lw : c + lw));
          var b = bufId[o];
          if (b === 0) edge = true;
          else if (b !== a && (b < 120 || b >= 200) && bufZ[o] > bufZ[c] + 0.03) behind = true;
        }
        if (edge) bufLvl[c] = 0;
        else if (behind) bufLvl[c] = bufLvl[c] > 2 ? bufLvl[c] - 2 : 0;
      }
    }
  }

  function skyPx(x, y, col) {
    if (x < 0 || x >= lw || y < 0 || y >= lh) return;
    var c = y * lw + x;
    if (bufId[c] === 0) out32[c] = col;
  }

  function resolve(t, fade) {
    var n = lw * lh, c, i;
    for (c = 0; c < n; c++) {
      out32[c] = bufId[c] === 0 ? sky[c] : RAMPS[bufMat[c]][bufLvl[c]];
    }
    for (i = 0; i < stars.length; i++) {
      var s = stars[i], v = 0.5 + 0.5 * Math.sin(t * s.sp + s.ph);
      if (s.kind === 0) {
        skyPx(s.x, s.y, STARR[v > 0.6 ? 1 : 0]);
      } else if (s.kind === 1) {
        skyPx(s.x, s.y, STARR[1 + (v > 0.5 ? 1 : 0) + (v > 0.85 ? 1 : 0)]);
      } else {
        var L = 2 + (v > 0.6 ? 1 : 0), A = L - 1;
        skyPx(s.x, s.y, STARR[L]);
        skyPx(s.x - 1, s.y, STARR[A]); skyPx(s.x + 1, s.y, STARR[A]);
        skyPx(s.x, s.y - 1, STARR[A]); skyPx(s.x, s.y + 1, STARR[A]);
      }
    }
    for (i = 0; i < sparkles.length; i++) {
      var p = sparkles[i], w = Math.sin(t * p.sp + p.ph);
      var lv = Math.floor((w * w) * 5);
      if (lv < 2) continue;
      lv = Math.min(lv, 4);
      skyPx(p.x, p.y, SPARKR[lv]);
      skyPx(p.x - 1, p.y, SPARKR[lv - 1]); skyPx(p.x + 1, p.y, SPARKR[lv - 1]);
      skyPx(p.x, p.y - 1, SPARKR[lv - 1]); skyPx(p.x, p.y + 1, SPARKR[lv - 1]);
      if (lv >= 3) {
        skyPx(p.x - 2, p.y, SPARKR[1]); skyPx(p.x + 2, p.y, SPARKR[1]);
        skyPx(p.x, p.y - 2, SPARKR[1]); skyPx(p.x, p.y + 2, SPARKR[1]);
      }
    }
    if (fade < 1) {                                  // reveal the bouquet in layers: wrap, stems, then blooms
      for (var y = 0; y < lh; y++) {
        for (var x = 0; x < lw; x++) {
          var c = y * lw + x, id = bufId[c], amount;
          if (id >= 200) amount = clamp(fade / 0.30, 0, 1);                    // bouquet wrapping and handle
          else if ((id >= 60 && id < 90) || id === ID_SPRIG) amount = clamp((fade - 0.30) / 0.32, 0, 1); // stems and leaves
          else if ((id >= 10 && id < 60) || id === ID_STAMEN || id === ID_FILLER) amount = clamp((fade - 0.62) / 0.38, 0, 1); // flowers and petals
          else amount = clamp(fade / 0.22, 0, 1);                              // night sky
          if ((BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16 > amount) out32[c] = DARK;
        }
      }
    }
  }

  function renderFrame(t, fade) {
    var ang = 0.045 * Math.sin(t * 0.8) + 0.015 * Math.sin(t * 1.7 + 1);
    swC = Math.cos(ang); swS = Math.sin(ang);
    bufZ.set(bgZ); bufId.set(bgId); bufMat.set(bgMat); bufLvl.set(bgLvl);
    var i, j;
    for (i = 0; i < leaves.length; i++) drawSurface(leaves[i].P, LU, LV, leaves[i].id, M.LEAF, leaves[i].G, null, 0.30);
    for (i = 0; i < stems.length; i++) drawSurface(stems[i].P, SU, SV, stems[i].id, M.STEM, stems[i].G, null, 0);
    for (i = 0; i < sprigs.length; i++) {
      for (j = 0; j < sprigs[i].length; j++) {
        var q = sprigs[i][j];
        plot(q[0], q[1], q[2], ID_SPRIG, M.STEM, 0.55);
      }
    }
    for (i = 0; i < fillers.length; i++) {          // baby's breath
      var f = fillers[i];
      var tw = Math.sin(t * f.speed + f.phase);
      var L = tw > 0.55 ? 3 : (tw > -0.2 ? 2 : 1);
      project(f.x, f.y, f.z);
      var px = PXI, py = PYI;
      putPx(px, py, f.z, ID_FILLER, M.FILLER, L);
      putPx(px - 1, py, f.z, ID_FILLER, M.FILLER, L - 1); putPx(px + 1, py, f.z, ID_FILLER, M.FILLER, L - 1);
      putPx(px, py - 1, f.z, ID_FILLER, M.FILLER, L - 1); putPx(px, py + 1, f.z, ID_FILLER, M.FILLER, L - 1);
    }
    for (i = 0; i < lilies.length; i++) {
      var l = lilies[i];
      l.render(t, [l.rot[0] + 0.03 * Math.sin(t * 0.9 + i),
                   l.rot[1] + 0.04 * Math.sin(t * 0.55 + i * 1.7),
                   l.rot[2] + 0.03 * Math.sin(t * 0.7 + i * 1.3)]);
    }
    var n = lw * lh;
    for (var c = 0; c < n; c++) {                    // paper, ribbon and bow sit in front of everything
      var fid = fgId[c];
      if (fid) { bufZ[c] = 3 + (fid - ID_PAPER) * 0.5; bufId[c] = fid; bufMat[c] = fgMat[c]; bufLvl[c] = fgLvl[c]; }
    }
    closeHoles();
    outlines();
    resolve(t, fade);
    ctx.putImageData(imageData, 0, 0);
  }

  // ---------- canvas, layout and loop ----------
  var wrap = document.getElementById('wrap');
  var canvas = document.getElementById('stage');
  var ctx = canvas.getContext('2d');
  var reduceMotion = false;
  try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  function layout() {
    var rect = wrap.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    var availW = Math.max(60, rect.width * dpr), availH = Math.max(60, rect.height * dpr);
    var ps = clamp(Math.round(Math.min(availW, availH) / 150), 2, 14);   // device pixels per art pixel
    lw = Math.max(60, Math.floor(availW / ps));
    lh = Math.max(60, Math.floor(availH / ps));
    canvas.width = lw; canvas.height = lh;
    canvas.style.width = (lw * ps / dpr) + 'px';
    canvas.style.height = (lh * ps / dpr) + 'px';
    HW = lw / 2; HH = lh / 2;
    PPU = Math.min(lh / 6.4, lw / 6.0);
    F = PPU * 8;
    alloc();
    imageData = ctx.createImageData(lw, lh);
    out32 = new Uint32Array(imageData.data.buffer);
    buildSky(); buildStars(); buildStatic();
  }

  var startTime = 0, lastFrame = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (now - lastFrame < 1000 / FPS - 1) return;
    lastFrame = now;
    var elapsed = Math.max(0, (now - startTime) / 1000);
    var f = clamp(elapsed / 3.6, 0, 1);
    renderFrame(elapsed, f);
  }

  var animationStarted = false;
  function begin() {
    if (animationStarted) return;
    animationStarted = true;
    layout();
    startTime = performance.now();
    if (reduceMotion) renderFrame(3, 1);
    else requestAnimationFrame(frame);
    var onResize = function () { layout(); if (reduceMotion) renderFrame(3, 1); };
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(wrap);
    else window.addEventListener('resize', onResize);
  }
  window.startLilyAnimation = begin;
})();

document.querySelectorAll('.tabs a').forEach((link, index, links) => {
  link.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    links[(index + step + links.length) % links.length].focus();
  });
});

const tabsToggle = document.querySelector('#toggle-tabs');
tabsToggle.addEventListener('click', () => {
  const hidden = document.body.classList.toggle('tabs-hidden');
  tabsToggle.textContent = hidden ? 'Show tabs' : 'Hide tabs';
  tabsToggle.setAttribute('aria-expanded', String(!hidden));
});

(() => {
  const tracks = {
    pahintulot: { title: 'Pahintulot · Shirebound', file: 'audio/Pahintulot.mp3' },
    'ikaw-at-ako': { title: 'Ikaw at Ako · Johnoy Danao', file: 'audio/Ikaw-at-Ako.mp3' },
    panata: { title: 'Panata · Tothapi', file: 'audio/Panata.mp3' },
    celeste: { title: 'Celeste · Tothaphi', file: 'audio/Celeste.mp3' },
    solomon: { title: 'Solomon · Munimuni · Clara Benin', file: 'audio/Solomon.mp3' }
  };
  const player = document.querySelector('#flower-player');
  const audio = document.querySelector('#selected-song');
  const label = document.querySelector('#current-song');
  const toggle = document.querySelector('#toggle-song');
  const showPlayer = document.querySelector('#show-player');
  let selected;

  async function chooseSong(key) {
    selected = key;
    const track = tracks[key];
    audio.pause();
    audio.src = track.file;
    audio.load();
    audio.currentTime = 0;
    label.textContent = `Now playing · ${track.title}`;
    player.hidden = false;
    toggle.hidden = false;
    toggle.textContent = 'Ⅱ Pause';
    toggle.setAttribute('aria-label', `Pause ${track.title}`);
    if (window.startLilyAnimation) window.startLilyAnimation();
    document.body.classList.add('flower-show');
    try { await audio.play(); } catch (_) { label.textContent = `Tap play · ${track.title}`; }
  }

  document.querySelectorAll('[data-song]').forEach((button) => {
    button.addEventListener('click', () => chooseSong(button.dataset.song));
  });
  toggle.addEventListener('click', async () => {
    if (audio.paused) {
      try { await audio.play(); } catch (_) {}
      toggle.textContent = 'Ⅱ Pause';
      toggle.setAttribute('aria-label', `Pause ${tracks[selected].title}`);
    } else {
      audio.pause();
      toggle.textContent = '▶ Play';
      toggle.setAttribute('aria-label', `Play ${tracks[selected].title}`);
    }
  });
  document.querySelector('#change-song').addEventListener('click', () => {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    selected = undefined;
    player.hidden = true;
    document.body.classList.remove('flower-show');
  });

  document.querySelector('#hide-player').addEventListener('click', () => {
    player.hidden = true;
    showPlayer.hidden = false;
  });
  showPlayer.addEventListener('click', () => {
    player.hidden = false;
    showPlayer.hidden = true;
  });
})();
