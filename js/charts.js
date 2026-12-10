/* WebForge — 2D canvas charts. */
'use strict';

FS.charts = (function () {
  const U = FS.util;

  function prep(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(220, canvas.parentElement.clientWidth);
    const h = Math.round(w * 0.62);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function niceRange(min, max) {
    if (!isFinite(min) || !isFinite(max) || max - min < 1e-12) { min = 0; max = 1; }
    const span = max - min;
    const step0 = Math.pow(10, Math.floor(Math.log10(span / 4)));
    let step = step0;
    const err = (span / 4) / step0;
    if (err >= 5) step *= 5; else if (err >= 2) step *= 2;
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step * 0.5; v += step) ticks.push(v);
    return { lo, hi, ticks };
  }

  function drawAxes(ctx, w, h, pad, xr, yr, xLabel, yLabel, opts) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0a111a';
    ctx.fillRect(0, 0, w, h);

    const X = (x) => pad.l + (x - xr.lo) / (xr.hi - xr.lo || 1) * (w - pad.l - pad.r);
    const Y = (y) => h - pad.b - (y - yr.lo) / (yr.hi - yr.lo || 1) * (h - pad.t - pad.b);

    ctx.font = '10px -apple-system, "Segoe UI", sans-serif';
    ctx.strokeStyle = '#1b2a3c';
    ctx.fillStyle = '#71869b';
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xDigits = Math.abs(xr.hi - xr.lo) <= 2 ? 1 : 0;
    xr.ticks.forEach((t) => {
      const x = X(t);
      ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
      ctx.fillText(U.fmt(t, xDigits), x, h - pad.b + 5);
    });
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    yr.ticks.forEach((t) => {
      const y = Y(t);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.fillText(U.fmt(t, Math.abs(yr.hi - yr.lo) < 1 ? 2 : 0), pad.l - 5, y);
    });

    ctx.strokeStyle = '#32485f';
    ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, h - pad.b); ctx.lineTo(w - pad.r, h - pad.b); ctx.stroke();

    ctx.fillStyle = '#8ea2b6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    if (xLabel) ctx.fillText(xLabel, (pad.l + w - pad.r) / 2, h - 3);
    ctx.save();
    ctx.translate(10, (pad.t + h - pad.b) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    if (yLabel) ctx.fillText(yLabel, 0, 0);
    ctx.restore();
    if (opts && opts.title) {
      ctx.fillStyle = '#b7c9da'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = '600 11px -apple-system, "Segoe UI", sans-serif';
      ctx.fillText(opts.title, pad.l + 2, 4);
    }
    return { X, Y };
  }

  function drawLine(canvas, chart, markerIndex) {
    if (!chart || !chart.x || !chart.y) return;
    const { ctx, w, h } = prep(canvas);
    const pad = { l: 46, r: 18, t: 22, b: 30 };
    const xr = niceRange(Math.min.apply(null, chart.x), Math.max.apply(null, chart.x));
    const yr = niceRange(Math.min.apply(null, chart.y), Math.max.apply(null, chart.y));
    const { X, Y } = drawAxes(ctx, w, h, pad, xr, yr, chart.xLabel, chart.yLabel, chart);

    const y2 = chart.y2;
    let Y2 = null;
    if (y2) {
      const r2 = niceRange(Math.min.apply(null, y2), Math.max.apply(null, y2));
      Y2 = (v) => h - pad.b - (v - r2.lo) / (r2.hi - r2.lo || 1) * (h - pad.t - pad.b);
      ctx.strokeStyle = 'rgba(76,194,255,.45)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let i = 0; i < y2.length; i++) {
        const px = X(chart.x[i]), py = Y2(y2[i]);
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(120,200,255,.8)';
      ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.font = '9px sans-serif';
      ctx.fillText(chart.y2Label || '', w - pad.r - 2, pad.t + 2);
    }

    // area + line
    const grad = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
    grad.addColorStop(0, 'rgba(255,159,28,.28)');
    grad.addColorStop(1, 'rgba(255,159,28,0)');
    ctx.beginPath();
    for (let i = 0; i < chart.x.length; i++) { const px = X(chart.x[i]), py = Y(chart.y[i]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.lineTo(X(chart.x[chart.x.length - 1]), h - pad.b);
    ctx.lineTo(X(chart.x[0]), h - pad.b);
    ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();

    ctx.strokeStyle = '#ff9f1c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < chart.x.length; i++) { const px = X(chart.x[i]), py = Y(chart.y[i]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.stroke();

    if (markerIndex != null && markerIndex >= 0 && markerIndex < chart.x.length) {
      const px = X(chart.x[markerIndex]), py = Y(chart.y[markerIndex]);
      ctx.strokeStyle = 'rgba(255,255,255,.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(px, pad.t); ctx.lineTo(px, h - pad.b); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawFLD(canvas, fld) {
    if (!fld) return;
    const { ctx, w, h } = prep(canvas);
    const pad = { l: 46, r: 16, t: 20, b: 30 };
    const xr = { lo: -0.7, hi: 0.5, ticks: [-0.6, -0.4, -0.2, 0, 0.2, 0.4] };
    let maxY = 0.2;
    fld.curve.forEach((p) => { maxY = Math.max(maxY, p[1]); });
    fld.points.forEach((p) => { maxY = Math.max(maxY, p[1]); });
    const yr = { lo: 0, hi: Math.ceil(maxY * 10) / 10 + 0.05, ticks: [] };
    for (let v = 0; v <= yr.hi + 1e-9; v += 0.1) yr.ticks.push(v);

    const { X, Y } = drawAxes(ctx, w, h, pad, xr, yr, 'Minor true strain ε₂', 'Major true strain ε₁', { title: 'Forming-limit diagram (approximate)' });

    // FLC
    ctx.strokeStyle = '#ff5a5f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    fld.curve.forEach((p, i) => { const px = X(p[0]), py = Y(p[1]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke();

    // safe side shading
    ctx.fillStyle = 'rgba(61,220,132,.05)';
    ctx.fillRect(pad.l, pad.t, w - pad.l - pad.r, Y(0) - pad.t);

    // points
    fld.points.forEach((p) => {
      const px = X(p[0]), py = Y(p[1]);
      const lim = fld.flc0 + (p[0] < 0 ? 0.55 * (-p[0]) : -0.22 * p[0]);
      ctx.fillStyle = p[1] > lim ? '#ff5a5f' : '#3ddc84';
      ctx.beginPath(); ctx.arc(px, py, 2.6, 0, Math.PI * 2); ctx.fill();
    });

    ctx.fillStyle = '#7f93a9';
    ctx.font = '9px sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText('● strain path   — FLC', pad.l + 4, h - 4);
  }

  return { drawLine, drawFLD };
})();
