/* WebForge — additional process solvers (bulk, sheet and analysis).
 *
 * Every model here is an in-house slab / upper-bound / kinematics estimate.
 * None of it is FEM: fields are trend indicators, not mesh-converged results.
 */
'use strict';

(function () {
  const U = FS.util;
  const MAT = FS.materials;
  const SQ3 = Math.sqrt(3);
  const ETA = 0.9;

  /* ---------------- shared helpers ---------------- */
  const f = (mat, e, ed, T) => MAT.flow(mat, e, ed, T);
  const fm = (mat, e, ed, T) => MAT.meanFlow(mat, e, ed, T);

  function heat(mat, sig, eps) {
    return ETA * sig * 1e6 * Math.max(0, eps) / (mat.rho * mat.cp);
  }

  function add(list, cond, level, text) {
    if (cond) list.push({ level: level, text: text });
  }

  function finish(o) {
    if (!o.family) o.family = 'bulk';
    if (!o.fieldDefs) o.fieldDefs = [{ key: 'strain', label: 'Effective strain', unit: '', digits: 2 }];
    if (!o.warnings || !o.warnings.length) {
      o.warnings = [{ level: 'ok', text: 'Inputs are within the indicative limits used by this model.' }];
    }
    if (!o.meta) o.meta = { process: o.title, machine: 'Press', unit: 'kN' };
    o.chartNote = o.chartNote || '';
    return o;
  }

  // Revolved (axisymmetric) profile preview.
  function profViz(field, pts, vals, closed, maxR, maxZ, minZ) {
    const r = new Float32Array(pts.length);
    const z = new Float32Array(pts.length);
    for (let i = 0; i < pts.length; i++) { r[i] = pts[i][0]; z[i] = pts[i][1]; }
    const fields = {};
    fields[field.key] = Float32Array.from(vals);
    return {
      profile: { r, z, fields, closed: !!closed },
      cameraHint: { maxR: maxR, maxZ: maxZ, minZ: minZ == null ? 0 : minZ },
      dieSpec: { type: 'none' },
    };
  }

  // Planar (2D section) diagram preview.
  function diagViz(field, pts, vals, thick, width) {
    const fields = {};
    fields[field.key] = Float32Array.from(vals);
    return {
      diagram: { pts, thick, width, fields },
      dieSpec: { type: 'none' },
    };
  }

  function chart(title, xl, yl, x, y, y2, y2l) {
    return { title, xLabel: xl, yLabel: yl, x, y, y2: y2 || null, y2Label: y2l || '' };
  }

  function stepTable(title, cols, rows, note) {
    return { title, cols, rows, note: note || '' };
  }

  function loadWarn(list, F, press, label) {
    add(list, F > press, 'bad', `${label} ${U.fmt(F, 0)} kN exceeds press capacity ${U.fmt(press, 0)} kN.`);
  }

  function tempWarn(list, T, mat) {
    add(list, T > mat.Tmax, 'warn', `Temperature ${T} °C is above the indicative range for ${mat.name} (${mat.Tmax} °C).`);
  }

  /* =====================================================================
   *  Open-die forging / cogging
   * ===================================================================== */
  const opendieParams = [
    { group: 'Billet', key: 'w0', label: 'Billet width', type: 'number', unit: 'mm', min: 5, max: 2000, step: 1, def: 120 },
    { key: 'h0', label: 'Billet height', type: 'number', unit: 'mm', min: 5, max: 1500, step: 1, def: 120 },
    { key: 'L0', label: 'Billet length', type: 'number', unit: 'mm', min: 10, max: 6000, step: 5, def: 400 },
    { group: 'Pass schedule', key: 'red', label: 'Reduction per pass', type: 'number', unit: '%', min: 2, max: 45, step: 1, def: 15 },
    { key: 'passes', label: 'Number of passes', type: 'number', unit: '', min: 1, max: 16, step: 1, def: 4 },
    { key: 'feed', label: 'Feed (bite) per pass', type: 'number', unit: 'mm', min: 1, max: 800, step: 1, def: 80 },
    { group: 'Process', key: 'temp', label: 'Workpiece temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 1150 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.2 },
    { key: 'speed', label: 'Ram speed', type: 'number', unit: 'mm/s', min: 0.1, max: 500, step: 1, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 50, def: 8000 },
  ];

  function runOpendie(p, mat) {
    const w0 = Math.max(5, +p.w0), h0 = Math.max(5, +p.h0), L0 = Math.max(10, +p.L0);
    const red = U.clamp(+p.red, 2, 45) / 100, N = Math.max(1, Math.round(+p.passes));
    const feed = Math.max(1, +p.feed), m = U.clamp(+p.friction, 0, 1);
    const v = Math.max(0.1, +p.speed), T = +p.temp, press = +p.press;

    let w = w0, h = h0, L = L0, stroke = 0, epsAcc = 0, dTemp = 0, energy = 0, maxF = 0;
    const xs = [], ys = [], rows = [];
    const vol = w0 * h0 * L0;

    for (let i = 1; i <= N; i++) {
      const h1 = Math.max(0.02 * h0, h * (1 - red));
      const dh = h - h1;
      const e = Math.log(h / h1);
      epsAcc += e;
      const hAvg = (h + h1) / 2;
      const Ld = Math.max(0.5 * feed, Math.sqrt(Math.max(0.01, feed * dh)));
      const sig = fm(mat, epsAcc, v / hAvg, T);
      const pAvg = sig * (1 + m * Ld / (3 * SQ3 * hAvg));
      // empirical spread, then length from volume constancy
      const w1 = w + 0.35 * w * (dh / h);
      const L1 = vol / (w1 * h1);
      const F = pAvg * w1 * Ld;
      dTemp += heat(mat, f(mat, epsAcc, v / hAvg, T), e);
      stroke += dh;
      maxF = Math.max(maxF, F / 1000);
      energy += 0.6 * (F / 1000) * dh;
      rows.push([`#${i}`, U.fmt(h1, 1), U.fmt(w1, 1), U.fmt(e, 2), U.fmt(pAvg, 0), U.fmt(F / 1000, 0)]);
      xs.push(stroke); ys.push(F / 1000);
      w = w1; h = h1; L = L1;
    }

    const warnings = [];
    loadWarn(warnings, maxF, press, 'Peak forging load');
    const lastLd = Math.sqrt(Math.max(0.01, feed * (h0 - h)));
    add(warnings, lastLd / Math.max(1, h) < 0.35, 'warn', 'Bite is small relative to the current height; shallow bites cause surface laps and poor core consolidation.');
    add(warnings, red > 0.25, 'warn', 'Reduction above 25 % per pass on flat dies needs a large press and careful bite control.');
    add(warnings, epsAcc > mat.ductility, 'warn', `Accumulated strain ${U.fmt(epsAcc, 2)} exceeds the indicative ductility ${mat.ductility}.`);
    add(warnings, dTemp > 120, 'warn', `Adiabatic heating is ${U.fmt(dTemp, 0)} K; real heating is lower (no die chilling).`);
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Billet', v: `${U.fmt(w0, 0)} × ${U.fmt(h0, 0)} × ${U.fmt(L0, 0)} mm` },
      { k: 'Final height', v: `${U.fmt(h, 1)} mm` },
      { k: 'Final width / length', v: `${U.fmt(w, 1)} / ${U.fmt(L, 0)} mm` },
      { k: 'Passes', v: `${N} × ${U.fmt(red * 100, 0)} %` },
      { k: 'Accumulated strain', v: U.fmt(epsAcc, 2) },
      { k: 'Peak forging load', v: `${U.fmt(maxF, 0)} kN`, cls: maxF > press ? 'bad' : 'good' },
      { k: 'Mean die pressure', v: `${U.fmt(fm(mat, epsAcc, 1, T), 0)} MPa` },
      { k: 'Forming energy', v: `${U.fmt(energy, 0)} kJ` },
      { k: 'Adiabatic ΔT', v: `${U.fmt(dTemp, 0)} K` },
      { k: 'Final temperature', v: `${U.fmt(T + dTemp, 0)} °C` },
      { k: 'Material', v: mat.name },
    ];

    // side view: bar height vs width, with a barrelled side profile
    const pts = [], vals = [];
    const bulge = 0.06 + 0.12 * m;
    const nS = 14;
    for (let i = 0; i <= nS; i++) {
      const y = h * i / nS;
      pts.push([0, y]);
      vals.push(epsAcc * (0.55 + 0.45 * Math.sin(Math.PI * i / nS)));
    }
    pts.push([0, h]);
    vals.push(epsAcc * 0.55);

    return finish({
      kind: 'opendie', family: 'bulk', title: 'Open-die forging (cogging)',
      fieldDefs: [{ key: 'strain', label: 'Accumulated strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Pass load schedule', 'Cumulative stroke (mm)', 'Forging load (kN)', xs, ys, null, ''),
      table: stepTable('Pass schedule', ['Pass', 'Height (mm)', 'Width (mm)', 'Strain', 'Pressure (MPa)', 'Load (kN)'], rows,
        'Each pass is a flat-die compression along the billet height; rotate the billet 90° between passes in practice.'),
      chartNote: 'Load rises as the billet gets shorter and the contact area grows.',
      cameraHint: { box: { x0: -w / 2, x1: w / 2, y0: 0, y1: h, z0: -L / 2, z1: L / 2 } },
      ...diagViz({ key: 'strain' }, pts, vals, w, L),
      dieSpec: { type: 'none' },
      meta: { process: 'Open-die forging', machine: 'Press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Ring rolling (radial-axial)
   * ===================================================================== */
  const ringParams = [
    { group: 'Ring', key: 'D0', label: 'Outer diameter', type: 'number', unit: 'mm', min: 20, max: 6000, step: 1, def: 200 },
    { key: 'd0', label: 'Inner diameter', type: 'number', unit: 'mm', min: 5, max: 5900, step: 1, def: 130 },
    { key: 'H', label: 'Ring height', type: 'number', unit: 'mm', min: 2, max: 1000, step: 1, def: 40 },
    { key: 'red', label: 'Wall reduction', type: 'number', unit: '%', min: 3, max: 60, step: 1, def: 30 },
    { group: 'Tooling', key: 'mainD', label: 'Main roll diameter', type: 'number', unit: 'mm', min: 50, max: 4000, step: 10, def: 500 },
    { key: 'mandD', label: 'Mandrel diameter', type: 'number', unit: 'mm', min: 10, max: 2000, step: 5, def: 120 },
    { key: 'feed', label: 'Radial feed per rev', type: 'number', unit: 'mm/rev', min: 0.05, max: 10, step: 0.05, def: 0.6 },
    { key: 'rpm', label: 'Main roll speed', type: 'number', unit: 'rpm', min: 1, max: 300, step: 1, def: 40 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 1150 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.3 },
    { group: 'Machine', key: 'press', label: 'Radial force capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 50, def: 4000 },
  ];

  function runRing(p, mat) {
    const D0 = Math.max(20, +p.D0), d0 = U.clamp(+p.d0, 1, D0 - 2), H = Math.max(2, +p.H);
    const red = U.clamp(+p.red, 3, 60) / 100;
    const mainD = Math.max(50, +p.mainD), feed = U.clamp(+p.feed, 0.05, 10);
    const rpm = Math.max(1, +p.rpm), T = +p.temp, m = U.clamp(+p.friction, 0, 1), press = +p.press;

    const w0 = Math.max(0.5, (D0 - d0) / 2), wt = Math.max(0.2, w0 * (1 - red));
    const nRev = Math.max(1, Math.ceil((w0 - wt) / feed));
    const areaConst = D0 * D0 - d0 * d0;
    const omega = 2 * Math.PI * rpm / 60;

    let w = w0, D = D0, d = d0, eps = 0, maxF = 0, energy = 0, torqueMax = 0;
    const xs = [], ys = [], rows = [];
    const every = Math.max(1, Math.round(nRev / 10));

    for (let i = 1; i <= nRev; i++) {
      w = Math.max(wt, w0 - i * feed);
      const sumD = areaConst / (2 * w);
      D = (sumD + 2 * w) / 2;
      d = D - 2 * w;
      eps = Math.log(w0 / w);
      const Rm = (D + d) / 4;
      const Ld = Math.sqrt(Math.max(0.01, (mainD / 2) * feed));
      const sig = fm(mat, eps, omega * Rm / Math.max(1, w), T);
      const pAvg = sig * (1 + m * Ld / (2 * w));
      const F = pAvg * Ld * H;
      const torque = F * Ld / 2 / 1000; // N·m
      maxF = Math.max(maxF, F / 1000);
      torqueMax = Math.max(torqueMax, torque);
      energy += torque * omega * (2 * Math.PI / Math.max(1e-6, omega)) / 1000; // J per rev
      xs.push(i); ys.push(F / 1000);
      if (i === 1 || i === nRev || i % every === 0) {
        rows.push([`#${i}`, U.fmt(D, 1), U.fmt(d, 1), U.fmt(w, 2), U.fmt(eps, 2), U.fmt(F / 1000, 0)]);
      }
    }

    const warnings = [];
    loadWarn(warnings, maxF, press, 'Radial roll force');
    add(warnings, feed / Math.max(0.5, w) > 0.12, 'warn', 'Radial feed per revolution is high relative to the wall; risk of ring ovality and surface cracking.');
    add(warnings, w / H < 0.15, 'warn', 'Wall is thin relative to ring height; axial-roll control and guide rolls are essential.');
    add(warnings, eps > mat.ductility, 'warn', `Wall strain ${U.fmt(eps, 2)} exceeds the indicative ductility ${mat.ductility}.`);
    add(warnings, eps > 1.2, 'warn', 'Large wall reduction in one ring-rolling pass usually needs an intermediate reheat.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Ring', v: `Ø${U.fmt(D0, 0)} / Ø${U.fmt(d0, 0)} × ${U.fmt(H, 0)} mm` },
      { k: 'Initial wall', v: `${U.fmt(w0, 2)} mm` },
      { k: 'Final wall', v: `${U.fmt(w, 2)} mm` },
      { k: 'Final outer / inner', v: `Ø${U.fmt(D, 1)} / Ø${U.fmt(d, 1)} mm` },
      { k: 'Revolutions', v: `${nRev}` },
      { k: 'Wall strain', v: U.fmt(eps, 2) },
      { k: 'Peak radial force', v: `${U.fmt(maxF, 0)} kN`, cls: maxF > press ? 'bad' : 'good' },
      { k: 'Peak torque', v: `${U.fmt(torqueMax, 0)} N·m` },
      { k: 'Roll power', v: `${U.fmt(torqueMax * omega / 1000, 0)} kW` },
      { k: 'Forming energy', v: `${U.fmt(energy / 1000, 1)} kJ` },
      { k: 'Material', v: mat.name },
    ];

    const ri = Math.max(0.1, d / 2), ro = Math.max(ri + 0.1, D / 2);
    const pts = [[ri, 0], [ro, 0], [ro, H], [ri, H]];
    const vals = [eps * 1.15, eps * 0.85, eps * 0.9, eps * 1.1];
    return finish({
      kind: 'ringroll', family: 'bulk', title: 'Ring rolling',
      fieldDefs: [{ key: 'strain', label: 'Wall strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Radial force vs revolution', 'Revolution', 'Radial force (kN)', xs, ys, null, ''),
      table: stepTable('Rolling schedule', ['Rev', 'Outer Ø (mm)', 'Inner Ø (mm)', 'Wall (mm)', 'Strain', 'Force (kN)'], rows,
        'A control schedule; the mandrel feed and axial rolls must be coordinated to keep the ring round.'),
      chartNote: 'Force grows as the wall thins and the contact length increases.',
      ...profViz({ key: 'strain' }, pts, vals, true, ro * 1.25, H * 1.1),
      meta: { process: 'Ring rolling', machine: 'Ring mill', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Cross-wedge rolling
   * ===================================================================== */
  const cwParams = [
    { group: 'Billet', key: 'd0', label: 'Billet diameter', type: 'number', unit: 'mm', min: 10, max: 600, step: 1, def: 60 },
    { key: 'd1', label: 'Rolled diameter', type: 'number', unit: 'mm', min: 5, max: 590, step: 1, def: 40 },
    { key: 'L0', label: 'Billet length', type: 'number', unit: 'mm', min: 10, max: 3000, step: 5, def: 300 },
    { group: 'Wedge tool', key: 'alpha', label: 'Forming angle α', type: 'number', unit: '°', min: 10, max: 60, step: 1, def: 30 },
    { key: 'beta', label: 'Wedge angle β', type: 'number', unit: '°', min: 2, max: 40, step: 1, def: 8 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 1150 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.4 },
    { key: 'rpm', label: 'Roll speed', type: 'number', unit: 'rpm', min: 1, max: 200, step: 1, def: 25 },
    { group: 'Machine', key: 'press', label: 'Roll force capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 50, def: 5000 },
  ];

  function runCrossWedge(p, mat) {
    const d0 = Math.max(10, +p.d0);
    const d1 = U.clamp(+p.d1, 5, d0 - 1);
    const L0 = Math.max(10, +p.L0);
    const alpha = U.deg(U.clamp(+p.alpha, 10, 60));
    const beta = U.deg(U.clamp(+p.beta, 2, 40));
    const T = +p.temp, m = U.clamp(+p.friction, 0, 1), rpm = Math.max(1, +p.rpm), press = +p.press;

    const eps = 2 * Math.log(d0 / d1);
    const Lw = (d0 - d1) / (2 * Math.tan(alpha));
    const dAvg = (d0 + d1) / 2;
    const A = 0.5 * dAvg * Lw;
    const sig = fm(mat, eps, 2, T);
    const pAvg = sig * (1 + 0.5 * m * Lw / Math.max(1, dAvg));
    const F = pAvg * A;
    const torque = F * (d0 / 4) / 1000;
    const omega = 2 * Math.PI * rpm / 60;
    const power = torque * omega / 1000;
    const spread = 0.35 * (d0 - d1);

    const rows = [];
    const nStage = 5;
    const xs = [], ys = [];
    for (let i = 0; i <= nStage; i++) {
      const u = i / nStage;
      const dd = d0 - (d0 - d1) * u;
      const e = 2 * Math.log(d0 / dd);
      const ff = F * Math.pow(e / Math.max(1e-6, eps), 1.4);
      rows.push([`#${i}`, U.fmt(dd, 1), U.fmt(e, 2), U.fmt(ff / 1000, 0)]);
      xs.push(u); ys.push(ff / 1000);
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Roll force');
    add(warnings, beta > 2 * alpha, 'bad', `Wedge angle β = ${U.fmt(U.rad(beta), 0)}° exceeds 2α; the billet can slip instead of being drawn in.`);
    add(warnings, (d0 - d1) / d0 > 0.5, 'warn', 'Diameter reduction above 50 % in one CWR pass risks internal voids (Mannesmann effect).');
    add(warnings, Lw > L0, 'bad', 'Wedge length exceeds the billet length; choose a smaller diameter reduction or a longer billet.');
    add(warnings, spread > 0.9 * d1, 'warn', 'Predicted lateral spread is large; check the wedge shoulder and guide arrangement.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Billet', v: `Ø${U.fmt(d0, 1)} × ${U.fmt(L0, 0)} mm` },
      { k: 'Rolled diameter', v: `Ø${U.fmt(d1, 1)} mm` },
      { k: 'Reduction', v: `${U.fmt(100 * (1 - d1 / d0), 1)} %` },
      { k: 'Effective strain', v: U.fmt(eps, 2) },
      { k: 'Wedge length', v: `${U.fmt(Lw, 1)} mm` },
      { k: 'Lateral spread', v: `${U.fmt(spread, 1)} mm` },
      { k: 'Mean roll pressure', v: `${U.fmt(pAvg, 0)} MPa` },
      { k: 'Roll force', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Roll torque', v: `${U.fmt(torque, 0)} N·m` },
      { k: 'Roll power', v: `${U.fmt(power, 0)} kW` },
      { k: 'Material', v: mat.name },
    ];

    const r0 = Math.max(0.1, d0 / 2), r1 = Math.max(0.1, d1 / 2);
    const zA = 0.2 * L0, zB = Math.min(L0, 0.55 * L0);
    const pts = [[0, 0], [r0, 0], [r0, zA], [r1, zB], [r1, L0], [0, L0]];
    const vals = [0.35 * eps, 0.35 * eps, 0.6 * eps, eps, eps, 0.5 * eps];
    return finish({
      kind: 'crosswedge', family: 'bulk', title: 'Cross-wedge rolling',
      fieldDefs: [{ key: 'strain', label: 'Effective strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Roll force vs wedge engagement', 'Wedge engagement (0…1)', 'Roll force (kN)', xs, ys, null, ''),
      table: stepTable('Forming steps', ['Step', 'Diameter (mm)', 'Strain', 'Force (kN)'], rows,
        'A stepped shaft made with two wedges; the schedule is indicative, not a tool-path design.'),
      chartNote: 'Force rises steeply once the wedge shoulder engages the full diameter.',
      ...profViz({ key: 'strain' }, pts, vals, false, r0 * 1.3, L0 * 1.05),
      meta: { process: 'Cross-wedge rolling', machine: 'Rolling mill', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Rotary / orbital forging
   * ===================================================================== */
  const rotaryParams = [
    { group: 'Billet', key: 'd0', label: 'Billet diameter', type: 'number', unit: 'mm', min: 5, max: 1000, step: 1, def: 80 },
    { key: 'h0', label: 'Initial height', type: 'number', unit: 'mm', min: 2, max: 500, step: 1, def: 35 },
    { key: 'red', label: 'Height reduction', type: 'number', unit: '%', min: 5, max: 70, step: 1, def: 40 },
    { group: 'Tooling', key: 'gamma', label: 'Orbit (rocking) angle', type: 'number', unit: '°', min: 1, max: 20, step: 0.5, def: 4 },
    { key: 'toolR', label: 'Tool radius', type: 'number', unit: 'mm', min: 10, max: 2000, step: 5, def: 150 },
    { key: 'rpm', label: 'Orbit speed', type: 'number', unit: 'rpm', min: 1, max: 300, step: 1, def: 40 },
    { key: 'feed', label: 'Axial feed per orbit', type: 'number', unit: 'mm/orbit', min: 0.01, max: 5, step: 0.01, def: 0.3 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 1150 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.2 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 50, def: 4000 },
  ];

  function runRotary(p, mat) {
    const d0 = Math.max(5, +p.d0), h0 = Math.max(2, +p.h0);
    const red = U.clamp(+p.red, 5, 70) / 100;
    const gamma = U.deg(U.clamp(+p.gamma, 1, 20));
    const toolR = Math.max(10, +p.toolR), rpm = Math.max(1, +p.rpm);
    const feed = U.clamp(+p.feed, 0.01, 5);
    const T = +p.temp, m = U.clamp(+p.friction, 0, 1), press = +p.press;

    const h1 = Math.max(0.02 * h0, h0 * (1 - red));
    const dh = h0 - h1, eps = Math.log(h0 / h1);
    const sig = fm(mat, eps, 1, T);
    let a = Math.sqrt(Math.max(0.01, 2 * toolR * dh * Math.tan(gamma)));
    a = Math.min(a, d0 / 2);
    const A = Math.PI * a * a;
    const pAvg = sig * (1 + 0.6 * m * a / Math.max(1, (h0 + h1) / 2));
    const F = pAvg * A;
    const orbits = Math.ceil(dh / Math.max(0.01, feed));
    const time = orbits / (rpm / 60);
    const contactRatio = A / (Math.PI * (d0 / 2) * (d0 / 2));

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      xs.push(u * 100);
      ys.push(F / 1000 * Math.pow(u, 1.6));
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Orbital forging load');
    add(warnings, U.rad(gamma) < 1.5, 'warn', 'Orbit angle below about 1.5° gives a very small contact patch and slow production.');
    add(warnings, U.rad(gamma) > 12, 'warn', 'Large orbit angle concentrates load and can imprint a spiral on the part.');
    add(warnings, feed > 0.9 * dh, 'warn', 'Feed per orbit is comparable to the total stroke; expect an unstable, impact-like process.');
    add(warnings, eps > mat.ductility, 'warn', `Strain ${U.fmt(eps, 2)} exceeds the indicative ductility ${mat.ductility}.`);
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Billet', v: `Ø${U.fmt(d0, 1)} × ${U.fmt(h0, 1)} mm` },
      { k: 'Final height', v: `${U.fmt(h1, 1)} mm` },
      { k: 'Height reduction', v: `${U.fmt(red * 100, 0)} %` },
      { k: 'Effective strain', v: U.fmt(eps, 2) },
      { k: 'Contact radius', v: `${U.fmt(a, 1)} mm` },
      { k: 'Contact area ratio', v: `${U.fmt(contactRatio * 100, 1)} % of face` },
      { k: 'Mean pressure', v: `${U.fmt(pAvg, 0)} MPa` },
      { k: 'Peak load', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Orbits', v: `${orbits}` },
      { k: 'Cycle time', v: `${U.fmt(time, 1)} s` },
      { k: 'Material', v: mat.name },
    ];

    const pts = [[0, 0], [d0 / 2, 0], [d0 / 2, h1 * 0.88], [0.62 * d0 / 2, h1], [0, h1]];
    const vals = [0.4 * eps, 0.5 * eps, 0.9 * eps, eps, 0.8 * eps];
    return finish({
      kind: 'rotary', family: 'bulk', title: 'Rotary / orbital forging',
      fieldDefs: [{ key: 'strain', label: 'Effective strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Load build-up', 'Stroke (%)', 'Load (kN)', xs, ys, null, ''),
      chartNote: 'Only a small contact patch is loaded at any instant, so the press force is far below a conventional press forging.',
      ...profViz({ key: 'strain' }, pts, vals, false, d0 * 0.65, h1 * 1.25),
      meta: { process: 'Orbital forging', machine: 'Orbital press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Rotary swaging
   * ===================================================================== */
  const swageParams = [
    { group: 'Workpiece', key: 'd0', label: 'Initial diameter', type: 'number', unit: 'mm', min: 2, max: 300, step: 0.5, def: 30 },
    { key: 'd1', label: 'Final diameter', type: 'number', unit: 'mm', min: 1, max: 290, step: 0.5, def: 20 },
    { key: 'wall', label: 'Wall thickness (0 = solid)', type: 'number', unit: 'mm', min: 0, max: 50, step: 0.1, def: 0 },
    { group: 'Tooling', key: 'R', label: 'Die (hammer) radius', type: 'number', unit: 'mm', min: 5, max: 1000, step: 5, def: 120 },
    { key: 'hammers', label: 'Hammers', type: 'number', unit: '', min: 2, max: 6, step: 1, def: 3 },
    { group: 'Process', key: 'feed', label: 'Axial feed rate', type: 'number', unit: 'mm/s', min: 0.1, max: 500, step: 0.5, def: 20 },
    { key: 'blows', label: 'Blows per minute', type: 'number', unit: '1/min', min: 100, max: 6000, step: 50, def: 1500 },
    { key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Radial force capacity', type: 'number', unit: 'kN', min: 0, max: 50000, step: 10, def: 800 },
  ];

  function runSwage(p, mat) {
    const d0 = Math.max(2, +p.d0);
    const d1 = U.clamp(+p.d1, 1, d0 - 0.5);
    const wall = Math.max(0, +p.wall);
    const R = Math.max(5, +p.R);
    const nH = Math.round(U.clamp(+p.hammers, 2, 6));
    const feed = Math.max(0.1, +p.feed), bpm = Math.max(100, +p.blows);
    const T = +p.temp, press = +p.press;

    const tube = wall > 0.05 && wall < d0 / 2;
    const t0 = tube ? wall : 0;
    const t1 = tube ? Math.max(0.1, t0 * Math.pow(d1 / d0, 0.5)) : 0;
    const eps = tube ? Math.log(t0 / t1) : 2 * Math.log(d0 / d1);
    const Lc = Math.sqrt(Math.max(0.01, R * (d0 - d1) / 2));
    const arcShare = Math.PI * (d0 + d1) / 2 / nH;
    const Acontact = Lc * arcShare;
    const sig = fm(mat, eps, 2, T);
    const F = 1.15 * sig * Acontact;
    const redPct = 100 * (1 - d1 / d0);

    const xs = [], ys = [];
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      xs.push(u * 100); ys.push(F / 1000 * Math.min(1, 0.3 + 0.7 * u));
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Radial hammer force');
    add(warnings, redPct > 25, 'warn', 'Diameter reduction above about 25 % per pass needs several passes or a smaller feed.');
    add(warnings, feed > 0.02 * bpm * 0.1, 'warn', 'Feed rate is high for the blow rate; the hammer marks will overlap poorly.');
    add(warnings, tube && t1 / t0 < 0.8, 'warn', 'Tube wall thins noticeably; a mandrel is needed to control the bore.');
    add(warnings, d1 < 0.35 * d0, 'warn', 'Very large reduction in one pass can cause central cracking or mandrel breakage.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Workpiece', v: tube ? `Tube Ø${U.fmt(d0, 1)} × ${U.fmt(t0, 2)} mm` : `Rod Ø${U.fmt(d0, 1)} mm` },
      { k: 'Final diameter', v: `Ø${U.fmt(d1, 1)} mm` },
      { k: 'Reduction', v: `${U.fmt(redPct, 0)} %` },
      { k: 'Final wall', v: tube ? `${U.fmt(t1, 2)} mm` : 'solid' },
      { k: 'Effective strain', v: U.fmt(eps, 2) },
      { k: 'Contact length', v: `${U.fmt(Lc, 2)} mm` },
      { k: 'Hammer force', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Feed / blow', v: `${U.fmt(feed / (bpm / 60), 2)} mm` },
      { k: 'Material', v: mat.name },
    ];

    const r0 = d0 / 2, r1 = d1 / 2, Lz = 3 * d0;
    const pts = [[0, 0], [r0, 0], [r0, 0.35 * Lz], [r1, 0.6 * Lz], [r1, Lz], [0, Lz]];
    const vals = [0.3 * eps, 0.3 * eps, 0.6 * eps, eps, eps, 0.6 * eps];
    return finish({
      kind: 'swage', family: 'bulk', title: 'Rotary swaging',
      fieldDefs: [{ key: 'strain', label: 'Effective strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Hammer force vs pass', 'Pass progress (%)', 'Force (kN)', xs, ys, null, ''),
      chartNote: 'Radial hammers strike a short contact zone; the force is per hammer set, not the whole circumference.',
      ...profViz({ key: 'strain' }, pts, vals, false, r0 * 1.3, Lz * 1.05),
      meta: { process: 'Rotary swaging', machine: 'Swaging machine', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Pilger rolling (tube)
   * ===================================================================== */
  const pilgerParams = [
    { group: 'Tube', key: 'D0', label: 'Tube outside diameter', type: 'number', unit: 'mm', min: 10, max: 1200, step: 1, def: 80 },
    { key: 't0', label: 'Wall thickness', type: 'number', unit: 'mm', min: 0.5, max: 60, step: 0.1, def: 6 },
    { key: 't1', label: 'Final wall', type: 'number', unit: 'mm', min: 0.3, max: 59, step: 0.1, def: 4 },
    { group: 'Tooling', key: 'Dr', label: 'Roll diameter', type: 'number', unit: 'mm', min: 50, max: 3000, step: 10, def: 400 },
    { key: 'feed', label: 'Feed per stroke', type: 'number', unit: 'mm', min: 0.1, max: 30, step: 0.1, def: 4 },
    { key: 'spm', label: 'Strokes per minute', type: 'number', unit: '1/min', min: 10, max: 300, step: 5, def: 80 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 1150 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.25 },
    { group: 'Machine', key: 'press', label: 'Roll force capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 50, def: 6000 },
  ];

  function runPilger(p, mat) {
    const D0 = Math.max(10, +p.D0);
    const t0 = U.clamp(+p.t0, 0.5, D0 / 2 - 1);
    const t1 = U.clamp(+p.t1, 0.3, t0 - 0.05);
    const Dr = Math.max(50, +p.Dr), feed = U.clamp(+p.feed, 0.1, 30);
    const spm = Math.max(10, +p.spm), T = +p.temp, m = U.clamp(+p.friction, 0, 1), press = +p.press;

    const eps = Math.log(t0 / t1);
    const Dm = D0 - t0;
    const Lc = Math.sqrt(Math.max(0.01, Dr * (t0 - t1))) + 2;
    const sig = fm(mat, eps, 2, T);
    const pAvg = sig * (1 + 0.5 * m * Lc / Math.max(0.5, t0));
    const F = pAvg * Lc * Math.PI * Dm;
    const mandrelF = 0.55 * F;
    const outSpeed = feed * spm / 1000; // m/min
    const area = Math.PI / 4 * (D0 * D0 - (D0 - 2 * t0) * (D0 - 2 * t0));

    const xs = [], ys = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      xs.push(u); ys.push(F / 1000 * (0.75 + 0.25 * u));
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Roll force');
    add(warnings, t1 / t0 < 0.45, 'warn', 'Wall reduction above about 55 % in one pilger pass is severe; use an intermediate pass.');
    add(warnings, t1 / t0 > 0.95, 'warn', 'Very small wall reduction; the pass may just polish the tube.');
    add(warnings, Lc > 4 * t0, 'warn', 'Contact length is long relative to wall thickness; mandrel friction and sticking are likely.');
    add(warnings, mandrelF / 1000 > press, 'bad', 'Mandrel load exceeds the machine capacity.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Tube', v: `Ø${U.fmt(D0, 1)} × ${U.fmt(t0, 2)} mm` },
      { k: 'Final wall', v: `${U.fmt(t1, 2)} mm` },
      { k: 'Wall reduction', v: `${U.fmt(100 * (1 - t1 / t0), 1)} %` },
      { k: 'Effective strain', v: U.fmt(eps, 2) },
      { k: 'Contact length', v: `${U.fmt(Lc, 1)} mm` },
      { k: 'Mean roll pressure', v: `${U.fmt(pAvg, 0)} MPa` },
      { k: 'Roll force', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Mandrel force', v: `${U.fmt(mandrelF / 1000, 0)} kN`, cls: mandrelF / 1000 > press ? 'bad' : 'good' },
      { k: 'Exit speed', v: `${U.fmt(outSpeed, 1)} m/min` },
      { k: 'Material', v: mat.name },
    ];

    const ro = D0 / 2, ri = ro - t0;
    const ro1 = ro, ri1 = ro - t1;
    const Lz = 6 * D0;
    const pts = [[ri, 0], [ro, 0], [ro, Lz], [ri1, Lz], [ri1, Lz * 0.7], [ri, Lz * 0.7]];
    const vals = [eps, eps, eps, eps, 0.6 * eps, 0.6 * eps];
    return finish({
      kind: 'pilger', family: 'bulk', title: 'Pilger rolling (tube)',
      fieldDefs: [{ key: 'strain', label: 'Effective strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Roll force over the pass', 'Pass progress', 'Roll force (kN)', xs, ys, null, ''),
      chartNote: 'A pilger pass is periodic: the groove closes over the tube in steps, so force fluctuates each stroke.',
      ...profViz({ key: 'strain' }, pts, vals, true, ro * 1.25, Lz * 1.02),
      meta: { process: 'Pilger rolling', machine: 'Pilger mill', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Bar / billet shearing
   * ===================================================================== */
  const shearParams = [
    { group: 'Bar', key: 'shape', label: 'Section', type: 'select', options: ['round', 'square'], def: 'round' },
    { key: 'size', label: 'Diameter / side', type: 'number', unit: 'mm', min: 3, max: 500, step: 1, def: 40 },
    { group: 'Tooling', key: 'blade', label: 'Blade type', type: 'select', options: ['flat', 'V'], def: 'flat' },
    { key: 'clearance', label: 'Clearance', type: 'number', unit: '% of size', min: 0, max: 10, step: 0.1, def: 1 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 10, def: 2500 },
  ];

  function runShear(p, mat) {
    const round = p.shape !== 'square';
    const size = Math.max(3, +p.size), T = +p.temp, press = +p.press;
    const cpc = U.clamp(+p.clearance, 0, 10) / 100;
    const A = round ? Math.PI * size * size / 4 : size * size;
    const perim = round ? Math.PI * size : 4 * size;
    const sig = f(mat, 0.1, 1, T);
    const tau = 0.8 * sig;
    const vBlade = p.blade === 'V' ? 1.3 : 1;
    const F = A * tau * vBlade;
    const stroke = 0.35 * size;
    const energy = F * stroke / 1000;
    const c = cpc * size;

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      xs.push(u * 100);
      ys.push(F / 1000 * (u < 0.55 ? u / 0.55 : Math.max(0, 1 - (u - 0.55) / 0.45)));
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Shearing force');
    add(warnings, cpc > 0.03, 'warn', 'Clearance above 3 % of the section gives a rough, torn fracture face.');
    add(warnings, p.blade === 'V' && size > 120, 'warn', 'V-blades on large sections need strong guidance; the bar can rotate during the cut.');
    add(warnings, size < 6, 'warn', 'Small sections bend easily; use a clamp or a closed die.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Section', v: round ? `Ø${U.fmt(size, 1)} mm` : `${U.fmt(size, 0)} × ${U.fmt(size, 0)} mm` },
      { k: 'Shear area', v: `${U.fmt(A, 0)} mm²` },
      { k: 'Perimeter', v: `${U.fmt(perim, 0)} mm` },
      { k: 'Shear strength τ', v: `${U.fmt(tau, 0)} MPa` },
      { k: 'Blade', v: p.blade === 'V' ? 'V-blade' : 'Flat blade' },
      { k: 'Shearing force', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Cutting energy', v: `${U.fmt(energy, 0)} J` },
      { k: 'Clearance', v: `${U.fmt(c, 2)} mm (${U.fmt(cpc * 100, 1)} %)` },
      { k: 'Material', v: mat.name },
    ];

    const r = size / 2, Lz = 1.4 * size;
    const pts = [[0, 0], [r, 0], [r, Lz], [0, Lz]];
    const vals = [tau, tau, tau * 0.9, tau * 0.9];
    return finish({
      kind: 'barshear', family: 'bulk', title: 'Bar / billet shearing',
      fieldDefs: [{ key: 'strain', label: 'Shear stress (MPa)', unit: 'MPa', digits: 0 }],
      frames: null, summary, warnings,
      chart: chart('Shearing force vs blade stroke', 'Stroke (%)', 'Force (kN)', xs, ys, null, ''),
      chartNote: 'Force peaks at about half the section depth and drops at breakthrough.',
      ...profViz({ key: 'strain' }, pts, vals, false, r * 1.6, Lz * 1.08),
      meta: { process: 'Bar shearing', machine: 'Shear press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Die stress (Lamé thick cylinder + shrink ring)
   * ===================================================================== */
  const dieStressParams = [
    { group: 'Die insert', key: 'ri', label: 'Bore radius', type: 'number', unit: 'mm', min: 1, max: 600, step: 0.5, def: 30 },
    { key: 'ro', label: 'Outer radius', type: 'number', unit: 'mm', min: 2, max: 900, step: 0.5, def: 60 },
    { key: 'H', label: 'Die height', type: 'number', unit: 'mm', min: 5, max: 1000, step: 1, def: 80 },
    { group: 'Shrink ring', key: 'r2', label: 'Ring outer radius', type: 'number', unit: 'mm', min: 0, max: 1200, step: 0.5, def: 100 },
    { key: 'delta', label: 'Radial interference', type: 'number', unit: 'mm', min: 0, max: 5, step: 0.01, def: 0.15 },
    { group: 'Load', key: 'pCav', label: 'Cavity pressure', type: 'number', unit: 'MPa', min: 0, max: 4000, step: 10, def: 800 },
    { group: 'Material', key: 'yield', label: 'Die yield strength', type: 'number', unit: 'MPa', min: 100, max: 4000, step: 10, def: 1800 },
    { key: 'E1', label: 'Die modulus E', type: 'number', unit: 'GPa', min: 10, max: 700, step: 1, def: 210 },
    { key: 'E2', label: 'Ring modulus E', type: 'number', unit: 'GPa', min: 10, max: 700, step: 1, def: 210 },
  ];

  function runDieStress(p, mat) {
    const ri = Math.max(1, +p.ri);
    const ro = Math.max(ri + 0.5, +p.ro);
    const r2 = Math.max(0, +p.r2);
    const delta = Math.max(0, +p.delta);
    const pCav = Math.max(0, +p.pCav);
    const yieldS = Math.max(100, +p.yield);
    const E1 = Math.max(10, +p.E1) * 1000; // MPa
    const E2 = Math.max(10, +p.E2) * 1000;

    const a2 = ri * ri, b2 = ro * ro, c2 = Math.max(b2 + 1, r2 * r2);
    const shrink = r2 > ro + 0.01 && delta > 0;

    // Interference pressure of a shrink ring on the insert (thick-cylinder fit).
    let pc = 0;
    if (shrink) {
      pc = delta / (ro * ((c2 + b2) / (E2 * (c2 - b2)) + (b2 + a2) / (E1 * (b2 - a2))));
      if (!isFinite(pc) || pc < 0) pc = 0;
    }

    const boreHoop = pCav * (b2 + a2) / (b2 - a2) - (shrink ? 2 * pc * b2 / (b2 - a2) : 0);
    const boreRad = -pCav;
    const boreAxial = 0; // open die, plane stress
    const vmBore = Math.sqrt(boreHoop * boreHoop + boreRad * boreRad - boreHoop * boreRad);
    const outerHoop = 2 * pCav * a2 / (b2 - a2) - (shrink ? pc * (c2 + b2) / (c2 - b2) : 0);
    const sfBore = vmBore < 1e-3 ? Infinity : yieldS / vmBore;
    const sfOuter = Math.abs(outerHoop) < 1e-3 ? Infinity : yieldS / Math.abs(outerHoop);
    const sf = Math.min(sfBore, sfOuter);

    const warnings = [];
    add(warnings, sf < 1.0, 'bad', `Von Mises stress at the bore exceeds the die yield strength (SF = ${U.fmt(sf, 2)}). The insert will yield.`);
    add(warnings, sf >= 1.0 && sf < 1.3, 'warn', `Die safety factor is only ${U.fmt(sf, 2)}; use a tougher insert or more shrink.`);
    add(warnings, boreHoop > 0 && !shrink, 'warn', 'The bore is in tension. A shrink ring normally puts the bore into compression and extends die life.');
    add(warnings, shrink && pc > 0.6 * yieldS, 'warn', `Shrink-fit interface pressure ${U.fmt(pc, 0)} MPa is high relative to the die yield strength.`);
    add(warnings, shrink && delta / ro > 0.01, 'warn', 'Interference above about 1 % of the outer radius is difficult to assemble.');
    add(warnings, !shrink, 'warn', 'No effective shrink ring: set ring outer radius > insert outer radius and a positive interference.');

    const summary = [
      { k: 'Insert', v: `Ø${U.fmt(2 * ri, 1)} / Ø${U.fmt(2 * ro, 1)} × ${U.fmt(p.H, 0)} mm` },
      { k: 'Shrink ring', v: shrink ? `outer Ø${U.fmt(2 * r2, 1)} mm, δ = ${U.fmt(delta, 2)} mm` : 'none' },
      { k: 'Cavity pressure', v: `${U.fmt(pCav, 0)} MPa` },
      { k: 'Interface pressure', v: `${U.fmt(pc, 0)} MPa` },
      { k: 'Bore hoop stress', v: `${U.fmt(boreHoop, 0)} MPa`, cls: boreHoop > 0 ? 'bad' : 'good' },
      { k: 'Bore radial stress', v: `${U.fmt(boreRad, 0)} MPa` },
      { k: 'Bore von Mises', v: `${U.fmt(vmBore, 0)} MPa` },
      { k: 'Outer hoop stress', v: `${U.fmt(outerHoop, 0)} MPa` },
      { k: 'Die safety factor', v: isFinite(sf) ? U.fmt(sf, 2) : '∞ (no load)', cls: sf < 1.3 ? 'bad' : 'good' },
      { k: 'Material', v: mat.name },
    ];

    // hoop-stress distribution across the wall
    const xs = [], ys = [];
    const rOut = shrink ? r2 : ro;
    for (let i = 0; i <= 20; i++) {
      const r = ri + (rOut - ri) * i / 20;
      let hoop;
      if (r <= ro) {
        hoop = pCav * a2 / (b2 - a2) * (1 + b2 / (r * r)) - (shrink ? pc * b2 / (b2 - a2) * (1 + a2 / (r * r)) : 0);
      } else {
        hoop = -pc * c2 / (c2 - b2) * (1 + b2 / (r * r));
      }
      xs.push(r); ys.push(hoop);
    }

    const pts = [[ri, 0], [ro, 0], [ro, p.H], [ri, p.H]];
    const vals = [vmBore, Math.abs(outerHoop), Math.abs(outerHoop), vmBore];
    return finish({
      kind: 'diestress', family: 'analysis', title: 'Die stress / shrink fit',
      fieldDefs: [{ key: 'strain', label: 'Von Mises at bore (MPa)', unit: 'MPa', digits: 0 }],
      frames: null, summary, warnings,
      chart: chart('Hoop stress across the die wall', 'Radius (mm)', 'Hoop stress (MPa)', xs, ys, null, ''),
      table: stepTable('Lamé check', ['Quantity', 'Value'], [
        ['Bore hoop', `${U.fmt(boreHoop, 0)} MPa`],
        ['Bore radial', `${U.fmt(boreRad, 0)} MPa`],
        ['Bore von Mises', `${U.fmt(vmBore, 0)} MPa`],
        ['Interface pressure', `${U.fmt(pc, 0)} MPa`],
        ['Safety factor', isFinite(sf) ? U.fmt(sf, 2) : '∞'],
      ], 'Plane-stress Lamé solution with a shrink ring; ignores die insert geometry, stress concentrations and thermal stress.'),
      chartNote: 'Negative hoop stress is compression — the shrink ring should keep the bore in compression.',
      ...profViz({ key: 'strain' }, pts, vals, true, rOut * 1.15, p.H * 1.1),
      meta: { process: 'Die stress', machine: 'Tooling', unit: 'MPa' },
    });
  }

  /* =====================================================================
   *  Flat rolling (cold / hot strip & slab rolling)
   * ===================================================================== */
  const flatRollParams = [
    { group: 'Strip / Slab', key: 'h0', label: 'Entry thickness h₀', type: 'number', unit: 'mm', min: 0.5, max: 300, step: 0.5, def: 10 },
    { key: 'h1', label: 'Exit thickness h₁', type: 'number', unit: 'mm', min: 0.2, max: 250, step: 0.5, def: 6.5 },
    { key: 'w', label: 'Strip width', type: 'number', unit: 'mm', min: 10, max: 3000, step: 10, def: 400 },
    { group: 'Rolls', key: 'rollD', label: 'Work roll diameter', type: 'number', unit: 'mm', min: 50, max: 1500, step: 10, def: 320 },
    { key: 'rpm', label: 'Roll speed', type: 'number', unit: 'rpm', min: 1, max: 800, step: 5, def: 80 },
    { group: 'Process', key: 'temp', label: 'Workpiece temperature', type: 'number', unit: '°C', min: 0, max: 1250, step: 5, def: 20 },
    { key: 'mu', label: 'Friction coeff. μ', type: 'number', unit: '0…0.6', min: 0.01, max: 0.6, step: 0.01, def: 0.12 },
    { group: 'Machine', key: 'press', label: 'Mill separating capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 100, def: 12000 },
  ];

  function runFlatRoll(p, mat) {
    const h0 = Math.max(0.5, +p.h0);
    const h1 = U.clamp(+p.h1, 0.2, h0 * 0.99);
    const w = Math.max(10, +p.w);
    const R = Math.max(25, +p.rollD / 2);
    const rpm = Math.max(1, +p.rpm);
    const T = +p.temp, mu = U.clamp(+p.mu, 0.01, 0.6), press = +p.press;

    const dh = h0 - h1;
    const red = dh / h0;
    const eps = Math.log(h0 / h1);
    const L = Math.sqrt(R * dh); // projected arc of contact
    const alpha = Math.sqrt(dh / R); // bite angle rad
    const vRoll = (Math.PI * 2 * R * rpm / 60); // mm/s
    const epsDot = vRoll * eps / Math.max(1, L);
    const sigM = fm(mat, eps, epsDot, T);
    const hAvg = 0.5 * (h0 + h1);
    const Q = 1 + mu * L / (2 * hAvg); // friction hill multiplier
    const pAvg = 1.15 * sigM * Q; // plane-strain MPa
    const F = pAvg * w * L; // N
    const torque = F * (L * 0.48) / 1000; // N·m (both rolls = 2 * lever * F/2 -> F*arm)
    const omega = 2 * Math.PI * rpm / 60;
    const power = torque * omega / 1000; // kW
    const dT = heat(mat, sigM, eps);
    const maxRedMu = mu * mu * R / h0;

    const nP = 24;
    const pts = [], vals = [], xs = [], ys = [];
    for (let i = 0; i < nP; i++) {
      const u = i / (nP - 1);
      const x = -L + u * (1.4 * L);
      const hx = u <= 0.7 ? h1 + dh * Math.pow(1 - u / 0.7, 2) : h1;
      pts.push([x, hx / 2]);
      const eLocal = Math.log(h0 / hx);
      vals.push(eLocal);
      xs.push(x);
      ys.push(1.15 * fm(mat, Math.max(0.01, eLocal), epsDot, T) * (1 + mu * L / Math.max(1, hx) * Math.sin(Math.PI * Math.min(1, u / 0.7))));
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Separating force');
    add(warnings, alpha > Math.atan(mu), 'bad', `Bite angle ${U.fmt(U.rad(alpha), 1)}° exceeds friction angle ${U.fmt(U.rad(Math.atan(mu)), 1)}°; strip will slip instead of biting.`);
    add(warnings, red > 0.55, 'warn', `Single-pass reduction ${U.fmt(red * 100, 0)}% is severe; consider splitting into multiple rolling passes.`);
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Pass gauge', v: `${U.fmt(h0, 2)} → ${U.fmt(h1, 2)} mm (${U.fmt(red * 100, 1)}%)` },
      { k: 'Contact arc L', v: `${U.fmt(L, 1)} mm` },
      { k: 'Bite angle α', v: `${U.fmt(U.rad(alpha), 2)}°` },
      { k: 'Plane-strain ε', v: U.fmt(eps, 3) },
      { k: 'Mean roll pressure', v: `${U.fmt(pAvg, 0)} MPa` },
      { k: 'Separating force', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Roll torque (total)', v: `${U.fmt(torque / 1000, 2)} kN·m` },
      { k: 'Drive power', v: `${U.fmt(power, 1)} kW` },
      { k: 'Max bite reduction', v: `${U.fmt(Math.min(100, maxRedMu * 100), 1)}%` },
      { k: 'Adiabatic ΔT', v: `${U.fmt(dT, 0)} °C` },
    ];

    const viz = diagViz({ key: 'strain' }, pts, vals, hAvg * 0.4, w);
    return finish({
      kind: 'flatroll', family: 'bulk', title: 'Flat rolling',
      fieldDefs: [{ key: 'strain', label: 'Rolling strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Roll pressure distribution along bite', 'Position x (mm)', 'Roll pressure (MPa)', xs, ys, null, ''),
      chartNote: 'Friction-hill pressure profile across the roll-bite arc; peak occurs near the neutral point.',
      ...viz,
      meta: { process: 'Flat rolling', machine: 'Rolling mill', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Wire / rod drawing
   * ===================================================================== */
  const wireDrawParams = [
    { group: 'Wire / Rod', key: 'd0', label: 'Entry diameter d₀', type: 'number', unit: 'mm', min: 0.5, max: 100, step: 0.5, def: 12 },
    { key: 'd1', label: 'Exit diameter d₁', type: 'number', unit: 'mm', min: 0.3, max: 95, step: 0.5, def: 9.6 },
    { group: 'Die', key: 'alpha', label: 'Die half-angle α', type: 'number', unit: '°', min: 2, max: 25, step: 0.5, def: 8 },
    { key: 'mu', label: 'Friction coeff. μ', type: 'number', unit: '0…0.3', min: 0.01, max: 0.3, step: 0.005, def: 0.06 },
    { group: 'Process', key: 'speed', label: 'Exit drawing speed', type: 'number', unit: 'm/s', min: 0.1, max: 50, step: 0.5, def: 4 },
    { key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 600, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Capstan / draw bench capacity', type: 'number', unit: 'kN', min: 0, max: 5000, step: 5, def: 150 },
  ];

  function runWireDraw(p, mat) {
    const d0 = Math.max(0.5, +p.d0), d1 = U.clamp(+p.d1, 0.2, d0 * 0.99);
    const al = U.deg(U.clamp(+p.alpha, 2, 25));
    const mu = U.clamp(+p.mu, 0.01, 0.3), v = Math.max(0.1, +p.speed), T = +p.temp, press = +p.press;
    const A0 = Math.PI * d0 * d0 / 4, A1 = Math.PI * d1 * d1 / 4;
    const red = 1 - A1 / A0;
    const eps = Math.log(A0 / A1);
    const Ld = Math.max(0.5, (d0 - d1) / (2 * Math.tan(al)));
    const epsDot = (v * 1000) * eps / Ld;
    const sigM = fm(mat, eps, epsDot, T);
    const sigExit = f(mat, eps, epsDot, T);
    const B = mu / Math.tan(al);
    const phiRed = 0.88 + 0.12 * (d0 + d1) / Math.max(0.2, d0 - d1) * Math.sin(al);
    const sigDraw = sigM * (((1 + B) / Math.max(1e-4, B)) * (1 - Math.pow(A1 / A0, B))) + 0.3 * sigM * Math.tan(al);
    const F = sigDraw * A1; // N
    const power = F * v / 1000; // kW
    const drawRatio = sigDraw / sigExit;
    const delta = (al / Math.max(0.01, red)) * (1 + Math.sqrt(1 - red)) ** 2; // central burst indicator

    const xs = [], ys = [];
    for (let i = 1; i <= 16; i++) {
      const a = 3 + i * 1.2;
      const alr = U.deg(a);
      const Bi = mu / Math.tan(alr);
      const sd = sigM * (((1 + Bi) / Math.max(1e-4, Bi)) * (1 - Math.pow(A1 / A0, Bi))) + 0.35 * sigM * Math.tan(alr);
      xs.push(a); ys.push(sd);
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Drawing force');
    add(warnings, drawRatio > 0.92, 'bad', `Draw stress (${U.fmt(sigDraw, 0)} MPa) approaches exit wire yield (${U.fmt(sigExit, 0)} MPa); wire break risk.`);
    add(warnings, delta > 3.0, 'warn', `Die geometry factor Δ = ${U.fmt(delta, 2)} > 3.0; central chevron burst risk at high die angle / light reduction.`);
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Diameter reduction', v: `Ø${U.fmt(d0, 2)} → Ø${U.fmt(d1, 2)} mm (${U.fmt(red * 100, 1)}%)` },
      { k: 'True strain ε', v: U.fmt(eps, 3) },
      { k: 'Draw stress σ_d', v: `${U.fmt(sigDraw, 0)} MPa` },
      { k: 'Safety vs wire break', v: `${U.fmt(1 / Math.max(0.05, drawRatio), 2)}×`, cls: drawRatio > 0.92 ? 'bad' : 'good' },
      { k: 'Drawing force', v: `${U.fmt(F / 1000, 1)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Motor power', v: `${U.fmt(power, 1)} kW` },
      { k: 'Redundant factor Φ', v: U.fmt(phiRed, 2) },
      { k: 'Chevron factor Δ', v: U.fmt(delta, 2) },
    ];

    const pts = [[0, 0], [d1 / 2, 0], [d1 / 2, Ld * 0.4], [d0 / 2, Ld * 1.4], [d0 / 2, Ld * 2.1], [0, Ld * 2.1]];
    const vals = [eps, eps, eps * 0.95, 0.05, 0, 0];
    return finish({
      kind: 'wiredraw', family: 'bulk', title: 'Wire / rod drawing',
      fieldDefs: [{ key: 'strain', label: 'Effective strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Draw stress vs die half-angle', 'Die half-angle α (°)', 'Draw stress (MPa)', xs, ys, null, ''),
      chartNote: 'Shows optimal die angle balancing friction (low α) against redundant shear work (high α).',
      ...profViz({ key: 'strain' }, pts, vals, true, d0 * 0.8, Ld * 2.2),
      meta: { process: 'Wire drawing', machine: 'Draw bench', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Cold impact extrusion (high-speed slug backward can)
   * ===================================================================== */
  const impactParams = [
    { group: 'Slug', key: 'd0', label: 'Slug diameter', type: 'number', unit: 'mm', min: 5, max: 200, step: 1, def: 32 },
    { key: 'h0', label: 'Slug height', type: 'number', unit: 'mm', min: 4, max: 200, step: 1, def: 18 },
    { group: 'Can', key: 'wall', label: 'Can wall thickness', type: 'number', unit: 'mm', min: 0.3, max: 30, step: 0.1, def: 1.5 },
    { key: 'base', label: 'Can base thickness', type: 'number', unit: 'mm', min: 0.5, max: 40, step: 0.2, def: 2.5 },
    { group: 'Process', key: 'speed', label: 'Impact speed', type: 'number', unit: 'mm/s', min: 50, max: 2000, step: 25, def: 450 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…0.5', min: 0.02, max: 0.5, step: 0.01, def: 0.08 },
    { key: 'temp', label: 'Initial slug temp.', type: 'number', unit: '°C', min: 0, max: 400, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Impact press capacity', type: 'number', unit: 'kN', min: 0, max: 50000, step: 50, def: 2500 },
  ];

  function runImpact(p, mat) {
    const D0 = Math.max(5, +p.d0), h0 = Math.max(4, +p.h0);
    const t = U.clamp(+p.wall, 0.3, D0 * 0.45), b = U.clamp(+p.base, 0.5, h0 * 0.9);
    const Dp = D0 - 2 * t;
    const v = Math.max(50, +p.speed), m = U.clamp(+p.friction, 0.02, 0.5), T = +p.temp, press = +p.press;
    const A0 = Math.PI * D0 * D0 / 4, Ap = Math.PI * Dp * Dp / 4, Aann = Math.max(1, A0 - Ap);
    const red = 1 - Aann / A0;
    const eps = Math.log(A0 / Aann);
    const epsDot = v / Math.max(1, h0);
    const sigM = fm(mat, eps, epsDot, T);
    const pPunch = sigM * (1.2 + 1.5 * eps + 2 * m * D0 / Math.max(1, b));
    const F = pPunch * Ap; // N
    const vol = A0 * h0, Hcan = b + (vol - A0 * b) / Aann;
    const stroke = Math.max(0.5, h0 - b);
    const energy = F * stroke / 1000 * 0.85; // J
    const dT = heat(mat, sigM, eps);

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      xs.push(u * stroke);
      ys.push((F / 1000) * (u < 0.15 ? u / 0.15 : (0.88 + 0.12 * Math.exp(-3 * (u - 0.15)))));
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Impact punch load');
    add(warnings, pPunch > 2200, 'bad', `Punch stress ${U.fmt(pPunch, 0)} MPa exceeds carbide/HSS limit (2200 MPa).`);
    add(warnings, red > 0.94, 'warn', `Area reduction ${U.fmt(red * 100, 1)}% is extreme; verify punch buckling & lubrication.`);
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Can dimensions', v: `Ø${U.fmt(D0, 1)} × ${U.fmt(Hcan, 1)} mm` },
      { k: 'Punch diameter', v: `Ø${U.fmt(Dp, 1)} mm` },
      { k: 'Extrusion strain', v: U.fmt(eps, 2) },
      { k: 'Peak punch stress', v: `${U.fmt(pPunch, 0)} MPa`, cls: pPunch > 2200 ? 'bad' : 'good' },
      { k: 'Impact punch load', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Impact energy', v: `${U.fmt(energy, 0)} J` },
      { k: 'Adiabatic ΔT', v: `${U.fmt(dT, 0)} °C` },
    ];

    const R0 = D0 / 2, Rp = Dp / 2;
    const pts = [[0, 0], [R0, 0], [R0, Hcan], [Rp, Hcan], [Rp, b], [0, b]];
    const vals = [eps * 0.25, eps * 0.9, eps, eps, eps * 0.3, eps * 0.2];
    return finish({
      kind: 'impact', family: 'bulk', title: 'Cold impact extrusion',
      fieldDefs: [{ key: 'strain', label: 'Effective strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Impact load vs punch stroke', 'Stroke (mm)', 'Force (kN)', xs, ys, null, ''),
      chartNote: 'High-speed mechanical/toggle impact extrusion load plateau with bottom-end pressure rise.',
      ...profViz({ key: 'strain' }, pts, vals, true, R0 * 1.25, Hcan * 1.15),
      meta: { process: 'Impact extrusion', machine: 'Impact press', unit: 'kN' },
    });
  }

  /* ---------------- shared kit for the sheet solver file ---------------- */
  FS._kit = { U, MAT, f, fm, heat, add, finish, profViz, diagViz, chart, stepTable, loadWarn, tempWarn, SQ3 };

  /* ---------------- register ---------------- */
  const extra = {
    opendie: {
      key: 'opendie', label: 'Open-die forging (cogging)', short: 'Open-die forging', family: 'bulk',
      desc: 'Multi-pass flat-die cogging of a rectangular billet. Gives pass schedule, spread, strain, die pressure and peak load.',
      params: opendieParams, run: runOpendie,
    },
    ringroll: {
      key: 'ringroll', label: 'Ring rolling (radial-axial)', short: 'Ring rolling', family: 'bulk',
      desc: 'Ring wall reduction between a main roll and a mandrel. Gives ring growth, wall strain, radial force, torque and power.',
      params: ringParams, run: runRing,
    },
    crosswedge: {
      key: 'crosswedge', label: 'Cross-wedge rolling', short: 'Cross-wedge rolling', family: 'bulk',
      desc: 'Stepped shaft from two wedge tools. Gives diameter reduction, spread, roll force, torque and a forming-step table.',
      params: cwParams, run: runCrossWedge,
    },
    rotary: {
      key: 'rotary', label: 'Rotary / orbital forging', short: 'Orbital forging', family: 'bulk',
      desc: 'Incremental local compression with a rocking tool. Gives contact patch, peak load, orbit count and cycle time.',
      params: rotaryParams, run: runRotary,
    },
    swage: {
      key: 'swage', label: 'Rotary swaging', short: 'Rotary swaging', family: 'bulk',
      desc: 'Radial hammer reduction of rods and tubes. Gives hammer force, contact length, wall change and feed per blow.',
      params: swageParams, run: runSwage,
    },
    pilger: {
      key: 'pilger', label: 'Pilger rolling (tube)', short: 'Pilger rolling', family: 'bulk',
      desc: 'Periodic tube wall reduction on a pilger mill. Gives roll and mandrel forces, exit speed and wall strain.',
      params: pilgerParams, run: runPilger,
    },
    barshear: {
      key: 'barshear', label: 'Bar / billet shearing', short: 'Bar shearing', family: 'bulk',
      desc: 'Flat or V-blade shearing of a round or square bar. Gives shear force, energy, clearance and a force-stroke curve.',
      params: shearParams, run: runShear,
    },
    diestress: {
      key: 'diestress', label: 'Die stress / shrink fit', short: 'Die stress', family: 'analysis',
      desc: 'Lamé thick-cylinder check of a die insert with an optional shrink ring. Gives bore stress, interface pressure and safety factor.',
      params: dieStressParams, run: runDieStress,
    },
    flatroll: {
      key: 'flatroll', label: 'Flat rolling (strip / slab)', short: 'Flat rolling', family: 'bulk',
      desc: 'Plane-strain cold or hot rolling pass. Gives bite angle check, roll pressure hill, separating force, torque and power.',
      params: flatRollParams, run: runFlatRoll,
    },
    wiredraw: {
      key: 'wiredraw', label: 'Wire / rod drawing', short: 'Wire drawing', family: 'bulk',
      desc: 'Conical-die drawing of wire or rod. Gives draw stress, pull force, wire-break safety, power and central-burst factor.',
      params: wireDrawParams, run: runWireDraw,
    },
    impact: {
      key: 'impact', label: 'Cold impact extrusion', short: 'Impact extrusion', family: 'bulk',
      desc: 'High-speed backward impact extrusion of thin-walled cans. Gives punch stress, impact force, energy and can height.',
      params: impactParams, run: runImpact,
    },
  };

  Object.keys(extra).forEach((k) => { FS.processes[k] = extra[k]; });
})();
