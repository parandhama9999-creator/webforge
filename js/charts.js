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

  function drawHistogram(canvas, stats, def) {
    if (!canvas || !stats || !stats.bins) return;
    const { ctx, w, h } = prep(canvas);
    const pad = { l: 44, r: 16, t: 22, b: 30 };
    const maxCnt = Math.max(1, Math.max.apply(null, stats.bins));
    const xr = { lo: stats.min, hi: stats.max === stats.min ? stats.min + 1 : stats.max, ticks: [stats.min, (stats.min + stats.max) / 2, stats.max] };
    const yr = niceRange(0, maxCnt);
    const label = def ? def.label + (def.unit ? ' [' + def.unit + ']' : '') : 'Value';
    const { X, Y } = drawAxes(ctx, w, h, pad, xr, yr, label, 'Count', { title: 'Field distribution histogram' });

    const n = stats.bins.length;
    const bw = (w - pad.l - pad.r) / n;
    for (let i = 0; i < n; i++) {
      const cnt = stats.bins[i];
      const x0 = pad.l + i * bw + 1;
      const y0 = Y(cnt);
      const bh = Math.max(0, h - pad.b - y0);
      const c = U.colormap((i + 0.5) / n);
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.85)`;
      ctx.fillRect(x0, y0, Math.max(1, bw - 2), bh);
    }
    // Mean marker
    const mx = X(stats.mean);
    ctx.strokeStyle = '#ffffff';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(mx, pad.t); ctx.lineTo(mx, h - pad.b); ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawFlowCurve(canvas, mat, T, epsDot) {
    if (!canvas || !mat) return;
    const { ctx, w, h } = prep(canvas);
    const pad = { l: 48, r: 18, t: 24, b: 30 };
    const temps = [T != null ? T : mat.T0];
    if (mat.Tmax && mat.Tmax > 350) {
      const base = temps[0];
      temps.push(Math.max(20, base - 150), Math.min(mat.Tmax, base + 100));
    } else {
      temps.push(temps[0] + 100);
    }
    const maxEps = Math.min(2.0, Math.max(0.5, mat.ductility || 1.0));
    let maxSig = 10;
    const series = temps.map((tp) => {
      const pts = [];
      for (let i = 0; i <= 30; i++) {
        const ep = maxEps * (i / 30);
        const sg = FS.materials.flow(mat, ep, epsDot || 1, tp);
        maxSig = Math.max(maxSig, sg);
        pts.push([ep, sg]);
      }
      return { tp, pts };
    });
    const xr = { lo: 0, hi: maxEps, ticks: [0, maxEps * 0.25, maxEps * 0.5, maxEps * 0.75, maxEps] };
    const yr = niceRange(0, maxSig * 1.08);
    const { X, Y } = drawAxes(ctx, w, h, pad, xr, yr, 'True strain ε', 'Flow stress σ (MPa)', { title: `Flow curves — ${mat.name} (ε̇ = ${epsDot || 1} s⁻¹)` });
    const cols = ['#ff9f1c', '#4cc2ff', '#3ddc84'];
    series.forEach((s, idx) => {
      ctx.strokeStyle = cols[idx % cols.length];
      ctx.lineWidth = idx === 0 ? 2.2 : 1.5;
      ctx.beginPath();
      s.pts.forEach((p, j) => { const px = X(p[0]), py = Y(p[1]); j ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
      ctx.stroke();
      ctx.fillStyle = cols[idx % cols.length];
      ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.font = '10px sans-serif';
      ctx.fillText(`${Math.round(s.tp)} °C`, w - pad.r - 4, pad.t + 4 + idx * 13);
    });
  }

  function drawAnisotropy(canvas, mat, mode) {
    if (!canvas || !mat) return;
    const { ctx, w, h } = prep(canvas);
    const pad = { l: 48, r: 18, t: 24, b: 30 };
    if (mode === 'locus') {
      const pts = FS.materials.yieldLocus(mat, 96);
      const xr = { lo: -1.4, hi: 1.4, ticks: [-1.0, -0.5, 0, 0.5, 1.0] };
      const yr = { lo: -1.4, hi: 1.4, ticks: [-1.0, -0.5, 0, 0.5, 1.0] };
      const { X, Y } = drawAxes(ctx, w, h, pad, xr, yr, 'σ₁ / σ₀', 'σ₂ / σ₀', {
        title: `Yield locus (${mat.anisoModel === 'barlat91' ? 'Barlat Yld91' : 'Hill 1948'}) — ${mat.name}`
      });
      // Von Mises isotropic reference
      ctx.strokeStyle = 'rgba(127,147,169,0.5)';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        const r = 1 / Math.sqrt(Math.cos(a) ** 2 - Math.cos(a) * Math.sin(a) + Math.sin(a) ** 2);
        const px = X(r * Math.cos(a)), py = Y(r * Math.sin(a));
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#4cc2ff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      pts.forEach((p, i) => { const px = X(p[0]), py = Y(p[1]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
      ctx.stroke();
      return;
    }

    const xs = [], ysR = [], ysS = [];
    for (let a = 0; a <= 90; a += 5) {
      xs.push(a);
      ysR.push(FS.materials.directionalR(mat, a));
      ysS.push(FS.materials.directionalYield(mat, a));
    }
    const maxY = Math.max(1.4, Math.max.apply(null, ysR) * 1.15);
    const xr = { lo: 0, hi: 90, ticks: [0, 15, 30, 45, 60, 75, 90] };
    const yr = niceRange(0, maxY);
    const { X, Y } = drawAxes(ctx, w, h, pad, xr, yr, 'Angle to rolling direction θ (°)', 'r(θ)  /  σ(θ)/σ₀', { title: `Directional anisotropy — ${mat.name}` });
    ctx.strokeStyle = '#ff9f1c'; ctx.lineWidth = 2;
    ctx.beginPath();
    xs.forEach((a, i) => { const px = X(a), py = Y(ysR[i]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke();
    ctx.strokeStyle = '#4cc2ff'; ctx.lineWidth = 1.8; ctx.setLineDash([4, 3]);
    ctx.beginPath();
    xs.forEach((a, i) => { const px = X(a), py = Y(ysS[i]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff9f1c'; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.font = '10px sans-serif';
    ctx.fillText('— r(θ)', w - pad.r - 4, pad.t + 4);
    ctx.fillStyle = '#4cc2ff';
    ctx.fillText('--- σ(θ)/σ₀', w - pad.r - 4, pad.t + 17);
  }

  function drawSweep(canvas, sweep) {
    if (!canvas || !sweep || !sweep.rows || !sweep.rows.length) return;
    const xs = sweep.rows.map((r) => r.paramVal);
    const ys = sweep.rows.map((r) => r.peakLoad);
    drawLine(canvas, {
      title: `DoE Sweep: ${sweep.yLabel || 'Peak Load'} vs ${sweep.paramLabel}`,
      xLabel: sweep.paramLabel + (sweep.paramUnit ? ` (${sweep.paramUnit})` : ''),
      yLabel: sweep.yLabel || 'Peak Load (kN)',
      x: xs, y: ys,
    }, null);
  }

  return { drawLine, drawFLD, drawHistogram, drawFlowCurve, drawAnisotropy, drawSweep };
})();
