/* WebForge — small utilities (MIT). No dependencies. */
'use strict';

window.FS = window.FS || {};

FS.util = (function () {
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const deg = (d) => d * Math.PI / 180;
  const rad = (r) => r * 180 / Math.PI;
  const sum = (arr) => arr.reduce((a, b) => a + b, 0);

  function fmt(x, digits) {
    if (x == null || !isFinite(x)) return '—';
    if (digits == null) digits = Math.abs(x) >= 100 ? 0 : Math.abs(x) >= 10 ? 1 : Math.abs(x) >= 0.1 ? 2 : 3;
    const s = Number(x).toFixed(digits);
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, '');
  }
  function fmtSI(x, unit, digits) {
    if (x == null || !isFinite(x)) return '—';
    const a = Math.abs(x);
    if (a >= 1e6) return (x / 1e6).toFixed(digits == null ? 2 : digits) + ' M' + unit;
    if (a >= 1e3) return (x / 1e3).toFixed(digits == null ? 1 : digits) + ' k' + unit;
    return fmt(x, digits) + ' ' + unit;
  }

  // Perceptually ordered map: dark blue → cyan → green → yellow → red
  const STOPS = [
    [0.00, [10, 18, 42]],
    [0.15, [24, 62, 140]],
    [0.35, [20, 150, 190]],
    [0.55, [40, 190, 120]],
    [0.72, [220, 210, 70]],
    [0.87, [245, 130, 40]],
    [1.00, [220, 40, 45]],
  ];
  function colormap(t) {
    t = clamp(t, 0, 1);
    for (let i = 1; i < STOPS.length; i++) {
      if (t <= STOPS[i][0]) {
        const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i];
        const f = (t - t0) / (t1 - t0 || 1);
        return [Math.round(lerp(c0[0], c1[0], f)), Math.round(lerp(c0[1], c1[1], f)), Math.round(lerp(c0[2], c1[2], f))];
      }
    }
    return STOPS[STOPS.length - 1][1].slice();
  }
  function cssGradient(dir) {
    const pts = STOPS.map(([t, c]) => `rgb(${c[0]},${c[1]},${c[2]}) ${(t * 100).toFixed(0)}%`);
    return `linear-gradient(${dir || 'to top'}, ${pts.join(',')})`;
  }

  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime || 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function pearson(xs, ys) {
    const n = xs.length;
    if (n < 2) return 0;
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
    mx /= n; my /= n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
    return sxy / Math.sqrt(sxx * syy || 1);
  }

  // Bilinear sample of a scalar field defined on an (nr × nz) node grid.
  function sampleGrid(field, nr, nz, R, H, r, z) {
    const fr = clamp(r / (R || 1), 0, 1) * (nr - 1);
    const fz = clamp(z / (H || 1), 0, 1) * (nz - 1);
    const i0 = Math.floor(fr), j0 = Math.floor(fz);
    const i1 = Math.min(i0 + 1, nr - 1), j1 = Math.min(j0 + 1, nz - 1);
    const tr = fr - i0, tz = fz - j0;
    const at = (i, j) => field[j * nr + i];
    return lerp(lerp(at(i0, j0), at(i1, j0), tr), lerp(at(i0, j1), at(i1, j1), tr), tz);
  }

  return { clamp, lerp, smoothstep, deg, rad, sum, fmt, fmtSI, colormap, cssGradient, download, pearson, sampleGrid };
})();
