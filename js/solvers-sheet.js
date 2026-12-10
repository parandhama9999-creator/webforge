/* WebForge — additional sheet-forming and joining solvers. */
'use strict';

(function () {
  const K = FS._kit;
  const U = K.U;
  const MAT = K.MAT;
  const f = K.f;
  const fm = K.fm;
  const add = K.add;
  const finish = K.finish;
  const profViz = K.profViz;
  const diagViz = K.diagViz;
  const chart = K.chart;
  const stepTable = K.stepTable;
  const loadWarn = K.loadWarn;
  const tempWarn = K.tempWarn;

  function E(mod) { return Math.max(1, mod.E) * 1000; } // GPa → MPa

  /* =====================================================================
   *  Roll forming
   * ===================================================================== */
  const rollParams = [
    { group: 'Strip', key: 'b', label: 'Strip width', type: 'number', unit: 'mm', min: 5, max: 3000, step: 5, def: 400 },
    { key: 't0', label: 'Thickness', type: 'number', unit: 'mm', min: 0.2, max: 12, step: 0.05, def: 1.5 },
    { key: 'angle', label: 'Total bend angle', type: 'number', unit: '°', min: 5, max: 170, step: 1, def: 90 },
    { key: 'R', label: 'Bend radius', type: 'number', unit: 'mm', min: 0.2, max: 100, step: 0.1, def: 3 },
    { group: 'Line', key: 'stations', label: 'Number of stations', type: 'number', unit: '', min: 2, max: 30, step: 1, def: 8 },
    { key: 'speed', label: 'Line speed', type: 'number', unit: 'm/min', min: 1, max: 300, step: 1, def: 30 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1100, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Station force capacity', type: 'number', unit: 'kN', min: 0, max: 50000, step: 1, def: 100 },
  ];

  function runRollForm(p, mat) {
    const b = Math.max(5, +p.b), t0 = Math.max(0.2, +p.t0);
    const total = U.clamp(+p.angle, 5, 170);
    const R = Math.max(0.2, +p.R), N = Math.max(2, Math.round(+p.stations));
    const v = Math.max(1, +p.speed), T = +p.temp, press = +p.press;

    const dth = total / N;
    const eps = Math.log(1 + t0 / (2 * R));
    const sigY = f(mat, 0.002, 1, T);
    const M = sigY * b * t0 * t0 / 6; // N·mm
    const F = M / R;                  // N per station
    const spring = dth * (sigY / E(mat)) * (2 * R / t0 + 1);
    const over = dth + spring;
    const power = F * (v / 60) / 1000; // kW per station

    const rows = [];
    const xs = [], ys = [];
    for (let i = 1; i <= N; i++) {
      const a = dth * i;
      rows.push([`#${i}`, U.fmt(a, 1), U.fmt(spring, 2), U.fmt(a + spring, 1), U.fmt(F / 1000, 2)]);
      xs.push(a); ys.push(F / 1000);
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Station force');
    add(warnings, dth > 15, 'warn', 'Bend increment above 15° per station causes edge wave and poor longitudinal bow.');
    add(warnings, R < t0, 'warn', 'Bend radius below sheet thickness; outer-fibre strain is high and cracking is likely.');
    add(warnings, spring > 0.35 * dth, 'warn', 'Springback is a large fraction of the per-station angle; compensate each roll pass.');
    add(warnings, total > 120, 'warn', 'More than 120° of total bend usually needs a dedicated flower design and several forming passes.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Strip', v: `${U.fmt(b, 0)} × ${U.fmt(t0, 2)} mm` },
      { k: 'Total bend', v: `${U.fmt(total, 0)}°` },
      { k: 'Stations', v: `${N} × ${U.fmt(dth, 1)}°` },
      { k: 'Bend radius', v: `${U.fmt(R, 2)} mm` },
      { k: 'Outer-fibre strain', v: U.fmt(eps, 3) },
      { k: 'Station force', v: `${U.fmt(F / 1000, 2)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Springback / station', v: `${U.fmt(spring, 2)}°` },
      { k: 'Compensated angle', v: `${U.fmt(over, 1)}°` },
      { k: 'Drive power / station', v: `${U.fmt(power, 2)} kW` },
      { k: 'Material', v: mat.name },
    ];

    const a = U.deg(total), leg = b / 2;
    const pts = [
      [-leg * Math.cos(a / 2), -leg * Math.sin(a / 2)],
      [0, 0],
      [leg * Math.cos(a / 2), leg * Math.sin(a / 2)],
    ];
    const vals = [eps * 0.4, eps, eps * 0.4];
    return finish({
      kind: 'rollform', family: 'sheet', title: 'Roll forming',
      fieldDefs: [{ key: 'strain', label: 'Outer-fibre strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Station angle schedule', 'Bend angle (deg)', 'Station force (kN)', xs, ys, null, ''),
      table: stepTable('Flower schedule', ['Station', 'Target angle (°)', 'Springback (°)', 'Roll angle (°)', 'Force (kN)'], rows,
        'Each stand adds a small bend increment; springback is compensated by overbending the rolls.'),
      chartNote: 'Force is per stand and scales with strip width and thickness squared.',
      ...diagViz({ key: 'strain' }, pts, vals, t0, b),
      meta: { process: 'Roll forming', machine: 'Roll former', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Tube hydroforming
   * ===================================================================== */
  const tubeParams = [
    { group: 'Tube', key: 'D0', label: 'Initial outside diameter', type: 'number', unit: 'mm', min: 10, max: 1000, step: 1, def: 60 },
    { key: 't0', label: 'Wall thickness', type: 'number', unit: 'mm', min: 0.3, max: 30, step: 0.1, def: 2 },
    { key: 'exp', label: 'Diameter expansion', type: 'number', unit: '%', min: 0, max: 60, step: 1, def: 20 },
    { key: 'L', label: 'Formed length', type: 'number', unit: 'mm', min: 10, max: 6000, step: 5, def: 300 },
    { group: 'Process', key: 'feed', label: 'Axial feed', type: 'number', unit: '% of length', min: 0, max: 30, step: 1, def: 8 },
    { key: 'pressure', label: 'Internal pressure (0 = auto)', type: 'number', unit: 'MPa', min: 0, max: 500, step: 1, def: 0 },
    { key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1100, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Axial force capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 10, def: 2500 },
  ];

  function runTubeHydro(p, mat) {
    const D0 = Math.max(10, +p.D0);
    const t0 = U.clamp(+p.t0, 0.3, D0 / 2 - 0.5);
    const expPct = U.clamp(+p.exp, 0, 60);
    const D1 = D0 * (1 + expPct / 100);
    const L = Math.max(10, +p.L);
    const feedPct = U.clamp(+p.feed, 0, 30);
    const T = +p.temp, press = +p.press;

    const epsT = Math.log(D1 / D0);
    const t1 = Math.max(0.1, t0 * D0 / D1);
    const r1 = D1 / 2;
    const sigH = f(mat, Math.max(1e-4, epsT), 1, T);
    const pReq = sigH * t1 / r1;
    const pUse = +p.pressure > 0 ? +p.pressure : 1.15 * pReq;
    const endF = pUse * Math.PI / 4 * D1 * D1;        // N, pressure on the end caps
    const feedF = f(mat, Math.max(1e-4, epsT * 0.5), 1, T) * 2 * Math.PI * r1 * t1;
    const axialF = endF + 0.4 * feedF;
    const thinning = 100 * (1 - t1 / t0);

    const xs = [], ys = [];
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      xs.push(u * 100);
      ys.push(pUse * Math.pow(u, 0.7));
    }

    const warnings = [];
    loadWarn(warnings, axialF / 1000, press, 'Axial ram force');
    add(warnings, expPct > 30, 'warn', 'Expansion above about 30 % is beyond the usual as-received tube limit; check the FLD and weld line.');
    add(warnings, +p.pressure > 0 && +p.pressure < pReq, 'bad', `Applied pressure ${U.fmt(p.pressure, 0)} MPa is below the estimated forming pressure ${U.fmt(pReq, 0)} MPa.`);
    add(warnings, t1 / t0 < 0.75, 'warn', `Wall thins by ${U.fmt(thinning, 0)} %; bursting is likely near the transition radius.`);
    add(warnings, feedPct > 15, 'warn', 'Large axial feed can wrinkle the tube before the pressure builds.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Tube', v: `Ø${U.fmt(D0, 1)} × ${U.fmt(t0, 2)} mm` },
      { k: 'Formed diameter', v: `Ø${U.fmt(D1, 1)} mm (${U.fmt(expPct, 0)} %)` },
      { k: 'Formed length', v: `${U.fmt(L, 0)} mm` },
      { k: 'Final wall (mid-span)', v: `${U.fmt(t1, 2)} mm` },
      { k: 'Wall thinning', v: `${U.fmt(thinning, 0)} %` },
      { k: 'Hoop strain', v: U.fmt(epsT, 3) },
      { k: 'Forming pressure', v: `${U.fmt(pUse, 1)} MPa`, cls: +p.pressure > 0 && +p.pressure < pReq ? 'bad' : 'good' },
      { k: 'Required pressure', v: `${U.fmt(pReq, 1)} MPa` },
      { k: 'Axial ram force', v: `${U.fmt(axialF / 1000, 0)} kN`, cls: axialF / 1000 > press ? 'bad' : 'good' },
      { k: 'Axial feed', v: `${U.fmt(feedPct, 0)} % (${U.fmt(L * feedPct / 100, 1)} mm)` },
      { k: 'Material', v: mat.name },
    ];

    const ro = D1 / 2, ri = Math.max(0.1, ro - t1), R0 = D0 / 2;
    const nS = 20, bulge = Math.max(0, D1 - D0) / 2;
    const outer = [], inner = [];
    for (let i = 0; i <= nS; i++) {
      const z = L * i / nS;
      const r = R0 + bulge * Math.sin(Math.PI * i / nS);
      outer.push([r, z]);
      inner.push([Math.max(0.1, r - t1), z]);
    }
    const pts = outer.concat(inner.slice().reverse());
    const vals = pts.map((q) => epsT * (q[0] - ri) / Math.max(0.1, ro - ri));
    return finish({
      kind: 'tubehydro', family: 'sheet', title: 'Tube hydroforming',
      fieldDefs: [{ key: 'strain', label: 'Hoop strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Pressure build-up', 'Process time (%)', 'Internal pressure (MPa)', xs, ys, null, ''),
      chartNote: 'Pressure is raised while the axial rams feed material into the expansion zone.',
      ...profViz({ key: 'strain' }, pts, vals, true, ro * 1.3, L * 1.02, -10),
      meta: { process: 'Tube hydroforming', machine: 'Hydro press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Sheet hydroforming (fluid cell / diaphragm)
   * ===================================================================== */
  const sheetHydroParams = [
    { group: 'Part', key: 'blankD', label: 'Blank diameter', type: 'number', unit: 'mm', min: 10, max: 3000, step: 1, def: 120 },
    { key: 'cupD', label: 'Cup diameter', type: 'number', unit: 'mm', min: 5, max: 2000, step: 1, def: 70 },
    { key: 'depth', label: 'Draw depth', type: 'number', unit: 'mm', min: 1, max: 1500, step: 1, def: 55 },
    { key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 8, step: 0.05, def: 1.2 },
    { group: 'Process', key: 'pressure', label: 'Fluid pressure (0 = auto)', type: 'number', unit: 'MPa', min: 0, max: 300, step: 1, def: 0 },
    { key: 'bhf', label: 'Blank-holder force (0 = auto)', type: 'number', unit: 'kN', min: 0, max: 5000, step: 1, def: 0 },
    { key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1100, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 10, def: 2500 },
  ];

  function runSheetHydro(p, mat) {
    const blankD = Math.max(10, +p.blankD);
    const cupD = U.clamp(+p.cupD, 5, blankD - 1);
    const depth = Math.max(1, +p.depth);
    const t0 = Math.max(0.2, +p.t0);
    const T = +p.temp, press = +p.press;

    const beta = blankD / cupD;
    const LDR = (mat.drawLimit || 2.0) * 1.18;
    const eps = Math.log(beta);
    const sig = fm(mat, eps, 1, T);
    const pReq = 4 * sig * t0 / blankD;
    const pUse = +p.pressure > 0 ? +p.pressure : 1.1 * pReq;
    const F = Math.PI * cupD * t0 * sig * Math.max(0.1, beta - 0.7) * 0.85;
    const bhf = +p.bhf > 0 ? +p.bhf : 0.012 * F;
    const depthRatio = depth / cupD;

    const xs = [], ys = [];
    for (let i = 0; i <= 16; i++) { const u = i / 16; xs.push(u * 100); ys.push(F / 1000 * Math.pow(u, 0.65)); }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Punch force');
    add(warnings, beta > LDR, 'bad', `Draw ratio ${U.fmt(beta, 2)} exceeds the hydroformed-cup limit ${U.fmt(LDR, 2)}. Use a larger blank reduction or a second draw.`);
    add(warnings, depthRatio > 1.5, 'warn', 'Depth above 1.5 × diameter is deep for a single hydroformed draw.');
    add(warnings, +p.pressure > 0 && +p.pressure < pReq, 'warn', `Fluid pressure ${U.fmt(p.pressure, 1)} MPa is below the estimated ${U.fmt(pReq, 1)} MPa needed to pre-bulge the blank.`);
    add(warnings, bhf > 0.35 * F / 1000, 'warn', 'Blank-holder force is high relative to the punch force; check for tearing at the die radius.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Blank', v: `Ø${U.fmt(blankD, 1)} mm` },
      { k: 'Cup', v: `Ø${U.fmt(cupD, 1)} × ${U.fmt(depth, 1)} mm` },
      { k: 'Sheet thickness', v: `${U.fmt(t0, 2)} mm` },
      { k: 'Draw ratio β', v: U.fmt(beta, 2), cls: beta > LDR ? 'bad' : 'good' },
      { k: 'Hydroformed limit', v: U.fmt(LDR, 2) },
      { k: 'Punch force', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Fluid pressure', v: `${U.fmt(pUse, 1)} MPa` },
      { k: 'Required pressure', v: `${U.fmt(pReq, 1)} MPa` },
      { k: 'Blank-holder force', v: `${U.fmt(bhf, 0)} kN` },
      { k: 'Material', v: mat.name },
    ];

    const R = cupD / 2, pts = [[0, 0], [R, 0], [R, depth]];
    const vals = [eps * 0.25, eps * 0.7, eps];
    return finish({
      kind: 'sheethydro', family: 'sheet', title: 'Sheet hydroforming',
      fieldDefs: [{ key: 'strain', label: 'Hoop strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Punch force vs stroke', 'Stroke (%)', 'Punch force (kN)', xs, ys, null, ''),
      chartNote: 'Fluid support delays local necking, so the achievable draw ratio is higher than in conventional drawing.',
      ...diagViz({ key: 'strain' }, pts, vals, t0, cupD),
      meta: { process: 'Sheet hydroforming', machine: 'Hydro press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Stretch forming
   * ===================================================================== */
  const stretchParams = [
    { group: 'Sheet', key: 'L0', label: 'Sheet length', type: 'number', unit: 'mm', min: 10, max: 6000, step: 5, def: 600 },
    { key: 'b', label: 'Sheet width', type: 'number', unit: 'mm', min: 5, max: 3000, step: 5, def: 400 },
    { key: 't0', label: 'Thickness', type: 'number', unit: 'mm', min: 0.2, max: 10, step: 0.05, def: 1.5 },
    { key: 'stretch', label: 'Stretch', type: 'number', unit: '%', min: 0.2, max: 25, step: 0.1, def: 3 },
    { key: 'R', label: 'Form-block radius', type: 'number', unit: 'mm', min: 2, max: 3000, step: 5, def: 250 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1100, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 10, def: 2500 },
  ];

  function runStretch(p, mat) {
    const L0 = Math.max(10, +p.L0), b = Math.max(5, +p.b), t0 = Math.max(0.2, +p.t0);
    const s = U.clamp(+p.stretch, 0.2, 25) / 100;
    const R = Math.max(2, +p.R), T = +p.temp, press = +p.press;

    const eps = Math.log(1 + s);
    const sig = f(mat, eps, 1, T);
    const F = sig * b * t0;             // N per edge
    const t1 = t0 / (1 + s);
    const blankL = L0 * (1 + s) + 2 * 40; // add grip allowance
    const wrap = Math.min(Math.PI * 1.2, L0 / R);

    const xs = [], ys = [];
    for (let i = 0; i <= 16; i++) { const u = i / 16; xs.push(u * 100); ys.push(F / 1000 * u); }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Stretch force per edge');
    add(warnings, s > 0.8 * mat.ductility, 'bad', `Stretch ${U.fmt(s * 100, 1)} % approaches the indicative ductility of ${mat.name}; splitting is likely.`);
    add(warnings, R < 3 * t0, 'warn', 'Form radius below 3 × thickness concentrates strain at the radius.');
    add(warnings, wrap > Math.PI, 'warn', 'Wrap angle above 180° needs a segmented or re-entrant form block.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Sheet', v: `${U.fmt(L0, 0)} × ${U.fmt(b, 0)} × ${U.fmt(t0, 2)} mm` },
      { k: 'Stretch', v: `${U.fmt(s * 100, 1)} %` },
      { k: 'True strain', v: U.fmt(eps, 3) },
      { k: 'Final thickness', v: `${U.fmt(t1, 3)} mm` },
      { k: 'Blank length (incl. grips)', v: `${U.fmt(blankL, 0)} mm` },
      { k: 'Force per edge', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Form-block radius', v: `${U.fmt(R, 0)} mm` },
      { k: 'Wrap angle', v: `${U.fmt(U.rad(wrap), 0)}°` },
      { k: 'Material', v: mat.name },
    ];

    const pts = [], vals = [];
    const a0 = -wrap / 2, nS = 24;
    for (let i = 0; i <= nS; i++) {
      const a = a0 + wrap * i / nS;
      pts.push([R * Math.sin(a), R * (1 - Math.cos(a))]);
      vals.push(eps * (0.85 + 0.15 * Math.cos(a * 2)));
    }
    return finish({
      kind: 'stretch', family: 'sheet', title: 'Stretch forming',
      fieldDefs: [{ key: 'strain', label: 'Membrane strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Stretch force vs stroke', 'Stroke (%)', 'Force per edge (kN)', xs, ys, null, ''),
      chartNote: 'Two grips pull the blank over a form block; the sheet must yield before it can wrap.',
      ...diagViz({ key: 'strain' }, pts, vals, t0, b),
      meta: { process: 'Stretch forming', machine: 'Stretch press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Hemming
   * ===================================================================== */
  const hemParams = [
    { group: 'Flange', key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 4, step: 0.05, def: 0.8 },
    { key: 'flange', label: 'Flange length', type: 'number', unit: 'mm', min: 2, max: 200, step: 0.5, def: 15 },
    { key: 'b', label: 'Hem length (width)', type: 'number', unit: 'mm', min: 5, max: 3000, step: 5, def: 300 },
    { key: 'type', label: 'Hem type', type: 'select', options: ['flat', 'rope', 'teardrop'], def: 'flat' },
    { key: 'preR', label: 'Pre-hem radius', type: 'number', unit: 'mm', min: 0.1, max: 20, step: 0.05, def: 0.8 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 600, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 20000, step: 1, def: 300 },
  ];

  function runHem(p, mat) {
    const t0 = U.clamp(+p.t0, 0.2, 4), flange = Math.max(2, +p.flange), b = Math.max(5, +p.b);
    const preR = Math.max(0.1, +p.preR), T = +p.temp, press = +p.press;
    const type = p.type || 'flat';

    const gap = type === 'flat' ? 0.05 : 0;
    const hemT = type === 'flat' ? 2 * t0 + gap : type === 'rope' ? 3 * t0 : 2.5 * t0;
    const factor = type === 'flat' ? 1 : type === 'rope' ? 1.35 : 1.18;
    const sigY = f(mat, 0.002, 1, T);
    const F = factor * 1.1 * sigY * b * t0 * t0 / (2 * preR);
    const allow = flange + Math.PI * (preR + t0 / 2) / 2 + hemT;
    const eps = Math.log(1 + t0 / (2 * preR));

    const xs = [], ys = [];
    for (let i = 0; i <= 12; i++) { const u = i / 12; xs.push(u * 100); ys.push(F / 1000 * Math.pow(u, 1.3)); }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Hemming force');
    add(warnings, t0 < 0.5, 'warn', 'Sheet thinner than 0.5 mm wrinkles easily during hemming; use a larger pre-hem radius.');
    add(warnings, preR < t0, 'warn', 'Pre-hem radius below sheet thickness causes outer-fibre cracking.');
    add(warnings, type === 'flat' && t0 > 1.5, 'warn', 'Flat hemming of thick sheet needs very high flattening force; a rope hem is more forgiving.');
    add(warnings, allow > 2.5 * flange, 'warn', 'Hem allowance is large relative to the flange; the hem may pull the flange edge.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Sheet', v: `${U.fmt(t0, 2)} × ${U.fmt(b, 0)} mm` },
      { k: 'Hem type', v: type },
      { k: 'Flange length', v: `${U.fmt(flange, 1)} mm` },
      { k: 'Hem thickness', v: `${U.fmt(hemT, 2)} mm` },
      { k: 'Hem allowance', v: `${U.fmt(allow, 1)} mm` },
      { k: 'Outer-fibre strain', v: U.fmt(eps, 3) },
      { k: 'Hemming force', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Material', v: mat.name },
    ];

    const r = Math.max(0.2, (hemT - t0) / 2);
    const L = Math.max(flange, 4 * r + 2);
    const pts = [[-L, 0], [-2 * r, 0]];
    const nS = 14;
    for (let i = 1; i <= nS; i++) {
      const a = Math.PI / 2 + Math.PI * i / nS;
      pts.push([-2 * r + r * Math.cos(a), -r + r * Math.sin(a)]);
    }
    pts.push([-L, -2 * r]);
    const vals = pts.map((q, i) => (i <= 1 || i >= pts.length - 1 ? 0.35 * eps : eps));
    return finish({
      kind: 'hem', family: 'sheet', title: 'Hemming',
      fieldDefs: [{ key: 'strain', label: 'Bend strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Hemming force vs stroke', 'Stroke (%)', 'Force (kN)', xs, ys, null, ''),
      chartNote: 'Pre-hem folds the flange, then a flat (or rope) die closes it.',
      ...diagViz({ key: 'strain' }, pts, vals, t0, b),
      meta: { process: 'Hemming', machine: 'Hemming press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Flanging (hole / stretch flange)
   * ===================================================================== */
  const flangeParams = [
    { group: 'Hole', key: 'd0', label: 'Hole diameter', type: 'number', unit: 'mm', min: 2, max: 500, step: 0.5, def: 30 },
    { key: 'd1', label: 'Flange diameter', type: 'number', unit: 'mm', min: 3, max: 1000, step: 0.5, def: 48 },
    { key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 10, step: 0.05, def: 2 },
    { group: 'Process', key: 'type', label: 'Flange type', type: 'select', options: ['hole', 'stretch'], def: 'hole' },
    { key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1100, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 50000, step: 1, def: 800 },
  ];

  function runFlange(p, mat) {
    const d0 = Math.max(2, +p.d0), d1 = Math.max(d0 + 1, +p.d1), t0 = Math.max(0.2, +p.t0);
    const T = +p.temp, press = +p.press, type = p.type || 'hole';
    const K = d1 / d0;
    const Kmax = 1 + 0.55 * (mat.ductility || 1);
    const eps = Math.log(K);
    const sig = f(mat, eps, 1, T);
    const F = Math.PI * d0 * t0 * sig * (type === 'stretch' ? 0.75 : 0.9);
    const h = (d1 - d0) / 2;

    const xs = [], ys = [];
    for (let i = 0; i <= 16; i++) { const u = i / 16; xs.push(u * 100); ys.push(F / 1000 * Math.pow(u, 0.8)); }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Flanging force');
    add(warnings, K > Kmax, 'bad', `Flange ratio K = ${U.fmt(K, 2)} exceeds the indicative limit ${U.fmt(Kmax, 2)} for ${mat.name}; the edge will crack.`);
    add(warnings, K <= Kmax && K > 0.9 * Kmax, 'warn', `Flange ratio K = ${U.fmt(K, 2)} is close to the limit ${U.fmt(Kmax, 2)}. Use a prepared hole or a larger radius.`);
    add(warnings, t0 > 0.2 * d0, 'warn', 'Thickness is large relative to the hole; the edge stretches unevenly.');
    add(warnings, type === 'hole' && K > 1.8, 'warn', 'Hole flanging above K = 1.8 usually needs a chamfered or laser-cut hole edge.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Hole', v: `Ø${U.fmt(d0, 1)} mm` },
      { k: 'Flange', v: `Ø${U.fmt(d1, 1)} mm` },
      { k: 'Flange height', v: `${U.fmt(h, 1)} mm` },
      { k: 'Thickness', v: `${U.fmt(t0, 2)} mm` },
      { k: 'Flange ratio K', v: U.fmt(K, 2), cls: K > Kmax ? 'bad' : 'good' },
      { k: 'Indicative K limit', v: U.fmt(Kmax, 2) },
      { k: 'Hoop strain', v: U.fmt(eps, 3) },
      { k: 'Flanging force', v: `${U.fmt(F / 1000, 0)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Material', v: mat.name },
    ];

    const r0 = d0 / 2, r1 = d1 / 2, L = Math.max(4 * h, 3 * d0);
    const pts = [[-L, 0], [-r0, 0], [-r1, h]];
    const vals = [0.15 * eps, 0.35 * eps, eps];
    return finish({
      kind: 'flange', family: 'sheet', title: 'Flanging',
      fieldDefs: [{ key: 'strain', label: 'Hoop strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Flanging force vs stroke', 'Stroke (%)', 'Force (kN)', xs, ys, null, ''),
      chartNote: 'Hoop strain grows linearly with the flange ratio; the edge is the critical zone.',
      ...diagViz({ key: 'strain' }, pts, vals, t0, d1),
      meta: { process: 'Flanging', machine: 'Press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Incremental sheet forming (single-point)
   * ===================================================================== */
  const incrParams = [
    { group: 'Part', key: 'R', label: 'Part radius', type: 'number', unit: 'mm', min: 5, max: 1000, step: 1, def: 80 },
    { key: 'height', label: 'Part height', type: 'number', unit: 'mm', min: 1, max: 500, step: 1, def: 50 },
    { key: 'angle', label: 'Wall angle', type: 'number', unit: '°', min: 5, max: 85, step: 1, def: 50 },
    { key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 6, step: 0.05, def: 1 },
    { group: 'Tool', key: 'toolD', label: 'Tool diameter', type: 'number', unit: 'mm', min: 2, max: 40, step: 0.5, def: 10 },
    { key: 'step', label: 'Step down', type: 'number', unit: 'mm', min: 0.05, max: 5, step: 0.05, def: 0.5 },
    { key: 'feed', label: 'Feed rate', type: 'number', unit: 'mm/min', min: 50, max: 20000, step: 50, def: 2000 },
    { key: 'rpm', label: 'Spindle speed', type: 'number', unit: 'rpm', min: 0, max: 10000, step: 100, def: 0 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 900, step: 5, def: 20 },
  ];

  function runIncr(p, mat) {
    const R = Math.max(5, +p.R), H = Math.max(1, +p.height);
    const ang = U.deg(U.clamp(+p.angle, 5, 85));
    const t0 = Math.max(0.2, +p.t0), toolD = Math.max(2, +p.toolD);
    const step = U.clamp(+p.step, 0.05, 5), feed = Math.max(50, +p.feed), rpm = Math.max(0, +p.rpm);
    const T = +p.temp;

    const tmin = t0 * Math.cos(ang);
    const eps = Math.log(t0 / Math.max(1e-4, tmin));
    const sig = f(mat, eps, 1, T);
    const F = 0.8 * sig * t0 * Math.sqrt(toolD * t0); // N
    const thetaMax = U.rad(Math.acos(U.clamp(1 / (1 + (mat.ductility || 1)), 0.01, 0.999)));
    const levels = Math.max(1, Math.ceil(H / step));
    const pathPerLevel = 2 * Math.PI * R;
    const time = levels * pathPerLevel / feed; // min
    const rBase = R + H / Math.tan(ang);

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) { const u = i / 20; xs.push(u * 100); ys.push(F / 1000 * (0.5 + 0.5 * u)); }

    const warnings = [];
    add(warnings, U.rad(ang) > thetaMax, 'bad', `Wall angle ${U.fmt(U.rad(ang), 0)}° exceeds the estimated formability limit ${U.fmt(thetaMax, 0)}°. The sheet will tear.`);
    add(warnings, step > t0, 'warn', 'Step down is larger than the sheet thickness; tool marks and local thinning increase.');
    add(warnings, toolD < 3 * t0, 'warn', 'Small tool diameter concentrates strain and can pierce the sheet.');
    add(warnings, time > 600, 'warn', 'Estimated cycle time is long; consider a multi-stage or two-point setup.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Part', v: `Ø${U.fmt(2 * R, 0)} × ${U.fmt(H, 0)} mm` },
      { k: 'Wall angle', v: `${U.fmt(U.rad(ang), 0)}°`, cls: U.rad(ang) > thetaMax ? 'bad' : 'good' },
      { k: 'Formability limit', v: `${U.fmt(thetaMax, 0)}°` },
      { k: 'Thickness at wall', v: `${U.fmt(tmin, 3)} mm (cosine law)` },
      { k: 'Thinning', v: `${U.fmt(100 * (1 - tmin / t0), 0)} %` },
      { k: 'Tool force', v: `${U.fmt(F / 1000, 2)} kN` },
      { k: 'Levels', v: `${levels} × ${U.fmt(step, 2)} mm` },
      { k: 'Cycle time', v: `${U.fmt(time, 0)} min` },
      { k: 'Material', v: mat.name },
    ];

    const pts = [[0, 0], [rBase, 0], [R, H]];
    const vals = [eps * 0.3, eps * 0.6, eps];
    return finish({
      kind: 'incrform', family: 'sheet', title: 'Incremental sheet forming (SPIF)',
      fieldDefs: [{ key: 'strain', label: 'Thickness strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Tool force vs depth', 'Depth (%)', 'Tool force (kN)', xs, ys, null, ''),
      chartNote: 'The cosine law gives wall thinning; the wall-angle limit is the main failure criterion in SPIF.',
      ...diagViz({ key: 'strain' }, pts, vals, t0, 2 * R),
      meta: { process: 'Incremental forming', machine: 'CNC mill', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Fine blanking
   * ===================================================================== */
  const fineParams = [
    { group: 'Part', key: 'shape', label: 'Shape', type: 'select', options: ['circle', 'rectangle'], def: 'circle' },
    { key: 'dia', label: 'Diameter', type: 'number', unit: 'mm', min: 2, max: 2000, step: 1, def: 80 },
    { key: 'w', label: 'Rectangle width', type: 'number', unit: 'mm', min: 2, max: 3000, step: 1, def: 160 },
    { key: 'h', label: 'Rectangle height', type: 'number', unit: 'mm', min: 2, max: 3000, step: 1, def: 100 },
    { key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.3, max: 20, step: 0.1, def: 3 },
    { group: 'Tooling', key: 'Vring', label: 'V-ring height', type: 'number', unit: 'mm', min: 0.1, max: 5, step: 0.05, def: 0.8 },
    { key: 'clearance', label: 'Radial clearance', type: 'number', unit: '% of t', min: 0, max: 2, step: 0.05, def: 0.5 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 900, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 100000, step: 5, def: 6000 },
  ];

  function runFine(p, mat) {
    const round = p.shape !== 'rectangle';
    const t0 = Math.max(0.3, +p.t0), T = +p.temp, press = +p.press;
    const Vring = U.clamp(+p.Vring, 0.1, 5);
    const cpc = U.clamp(+p.clearance, 0, 2) / 100;
    const dia = Math.max(2, +p.dia), w = Math.max(2, +p.w), h = Math.max(2, +p.h);
    const perim = round ? Math.PI * dia : 2 * (w + h);
    const area = round ? Math.PI * dia * dia / 4 : w * h;

    const sig = f(mat, 0.2, 1, T);
    const tau = 0.9 * sig;                     // constrained shear
    const Fcut = perim * t0 * tau;
    const Fring = perim * Vring * sig * 0.35;  // V-ring indentation
    const Ftot = 1.12 * (Fcut + Fring);
    const c = cpc * t0;
    const smooth = Math.min(t0, 0.85 * t0);
    const energy = Ftot * 0.4 * t0 / 1000;

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      xs.push(u * 100);
      ys.push(Ftot / 1000 * (u < 0.45 ? u / 0.45 : Math.max(0.1, 1 - 0.15 * (u - 0.45) / 0.55)));
    }

    const warnings = [];
    loadWarn(warnings, Ftot / 1000, press, 'Fine-blanking force');
    add(warnings, cpc > 0.01, 'warn', 'Fine blanking normally uses 0.5–1 % of thickness clearance; a larger value gives a torn edge.');
    add(warnings, Vring > t0, 'warn', 'V-ring height is larger than the sheet thickness.');
    add(warnings, t0 > 0.25 * Math.min(round ? dia : Math.min(w, h), 1000), 'warn', 'Thickness is large relative to the part; the V-ring cannot clamp the whole edge.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Part', v: round ? `Ø${U.fmt(dia, 1)} mm` : `${U.fmt(w, 0)} × ${U.fmt(h, 0)} mm` },
      { k: 'Sheet thickness', v: `${U.fmt(t0, 2)} mm` },
      { k: 'Cut perimeter', v: `${U.fmt(perim, 0)} mm` },
      { k: 'Shear strength (constrained)', v: `${U.fmt(tau, 0)} MPa` },
      { k: 'Cutting force', v: `${U.fmt(Fcut / 1000, 0)} kN` },
      { k: 'V-ring force', v: `${U.fmt(Fring / 1000, 0)} kN` },
      { k: 'Total force', v: `${U.fmt(Ftot / 1000, 0)} kN`, cls: Ftot / 1000 > press ? 'bad' : 'good' },
      { k: 'Clearance', v: `${U.fmt(c, 3)} mm (${U.fmt(cpc * 100, 2)} %)` },
      { k: 'Smooth edge height', v: `${U.fmt(smooth, 2)} mm` },
      { k: 'Cutting energy', v: `${U.fmt(energy, 0)} J` },
      { k: 'Material', v: mat.name },
    ];

    let viz;
    if (round) {
      const R = dia / 2;
      const pts = [[0, 0], [R, 0], [R, t0], [0, t0]];
      const vals = [0.3 * tau, tau, tau, 0.3 * tau];
      viz = profViz({ key: 'strain' }, pts, vals, true, R * 1.25, t0 * 3);
    } else {
      const pts = [];
      const vals = [];
      const nP = 12;
      for (let i = 0; i <= nP; i++) { pts.push([w * i / nP, 0]); vals.push(tau * (0.6 + 0.4 * Math.sin(Math.PI * i / nP))); }
      viz = diagViz({ key: 'strain' }, pts, vals, t0, h);
    }

    return finish({
      kind: 'fineblank', family: 'sheet', title: 'Fine blanking',
      fieldDefs: [{ key: 'strain', label: 'Shear stress', unit: 'MPa', digits: 0 }],
      frames: null, summary, warnings,
      chart: chart('Fine-blanking force vs stroke', 'Stroke (%)', 'Force (kN)', xs, ys, null, ''),
      chartNote: 'The V-ring clamps the edge and the counter-punch builds hydrostatic pressure, giving a smooth cut face.',
      ...viz,
      meta: { process: 'Fine blanking', machine: 'Fine-blanking press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Constrained springback (elastic recovery under clamping constraints)
   * ===================================================================== */
  const springbackParams = [
    { group: 'Formed sheet', key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 12, step: 0.05, def: 1.5 },
    { key: 'span', label: 'Part span / flange length', type: 'number', unit: 'mm', min: 10, max: 2000, step: 5, def: 140 },
    { key: 'width', label: 'Part width', type: 'number', unit: 'mm', min: 5, max: 3000, step: 5, def: 100 },
    { key: 'angle', label: 'Formed bend angle', type: 'number', unit: '°', min: 5, max: 165, step: 1, def: 90 },
    { key: 'R', label: 'Inner bend radius', type: 'number', unit: 'mm', min: 0.2, max: 300, step: 0.2, def: 5 },
    { group: 'State & constraints', key: 'epsPre', label: 'Prior plastic strain', type: 'number', unit: '', min: 0.002, max: 1.5, step: 0.01, def: 0.12 },
    { key: 'constraint', label: 'Constraint method', type: 'select', options: ['3-point clamp', 'Line clamp', 'Free release'], def: '3-point clamp' },
    { key: 'temp', label: 'Release temperature', type: 'number', unit: '°C', min: 0, max: 900, step: 5, def: 20 },
  ];

  function runSpringback(p, mat) {
    const t0 = Math.max(0.2, +p.t0);
    const span = Math.max(10, +p.span);
    const width = Math.max(5, +p.width);
    const theta0 = U.clamp(+p.angle, 5, 165);
    const R = Math.max(0.2, +p.R);
    const epsPre = Math.max(0.002, +p.epsPre);
    const mode = p.constraint || '3-point clamp';
    const T = +p.temp;

    const Emod = E(mat); // MPa
    const sigF = f(mat, epsPre, 1, T);
    const ratio = (sigF / Emod) * (2 * R / t0 + 1);
    const freeSpring = theta0 * U.clamp(ratio * 1.45, 0.002, 0.45);
    const factor = mode === '3-point clamp' ? 0.62 : mode === 'Line clamp' ? 0.78 : 1.0;
    const dTheta = freeSpring * factor;
    const finalAngle = Math.max(0, theta0 - dTheta);
    const dispTip = span * Math.sin(U.deg(dTheta));
    const Mres = sigF * width * t0 * t0 / 4; // N·mm plastic moment

    const nP = 32;
    const pts = [];
    const dispArr = [];
    const xs = [], ys = [];
    const leg = span * 0.55;
    const radM = R + t0 / 2;
    const arcAng = U.deg(finalAngle);
    for (let i = 0; i < nP; i++) {
      const u = i / (nP - 1);
      let px, py;
      if (u < 0.35) {
        const s = u / 0.35;
        px = -leg * (1 - s); py = 0;
      } else if (u < 0.65) {
        const s = (u - 0.35) / 0.3;
        const a = -Math.PI / 2 + s * arcAng;
        px = radM * Math.cos(a);
        py = radM + radM * Math.sin(a);
      } else {
        const s = (u - 0.65) / 0.35;
        const a = -Math.PI / 2 + arcAng;
        const ex = radM * Math.cos(a), ey = radM + radM * Math.sin(a);
        const tx = -Math.sin(a), ty = Math.cos(a);
        px = ex + tx * s * leg;
        py = ey + ty * s * leg;
      }
      pts.push([px, py]);
      const d = u < 0.35 ? (mode === 'Free release' ? dispTip * 0.15 * (1 - u / 0.35) : 0) : dispTip * Math.pow((u - 0.35) / 0.65, 1.3);
      dispArr.push(d);
      xs.push(u * 100);
      ys.push(d);
    }

    const warnings = [];
    add(warnings, dTheta > 5, 'warn', `Springback angle ${U.fmt(dTheta, 2)}° exceeds 5°; apply die overbend to ${U.fmt(theta0 + dTheta, 1)}°.`);
    add(warnings, dispTip > 2.0, 'warn', `Tip total displacement ${U.fmt(dispTip, 2)} mm is significant for assembly tolerances.`);
    add(warnings, mode === '3-point clamp', 'ok', '3-point constraint suppresses rigid-body rotation and translation during springback.');
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Sheet / span', v: `${U.fmt(t0, 2)} × ${U.fmt(span, 0)} mm` },
      { k: 'Constraint method', v: mode },
      { k: 'Formed angle', v: `${U.fmt(theta0, 1)}°` },
      { k: 'Springback Δθ', v: `${U.fmt(dTheta, 2)}°`, cls: dTheta > 5 ? 'bad' : 'good' },
      { k: 'Final angle', v: `${U.fmt(finalAngle, 2)}°` },
      { k: 'Max total displacement', v: `${U.fmt(dispTip, 2)} mm`, cls: dispTip > 2 ? 'bad' : 'good' },
      { k: 'Compensated overbend', v: `${U.fmt(theta0 + dTheta, 1)}°` },
      { k: 'Flow stress σ_f', v: `${U.fmt(sigF, 0)} MPa` },
      { k: 'Residual moment', v: `${U.fmt(Mres / 1000, 2)} N·m` },
      { k: 'Material', v: mat.name },
    ];

    const viz = diagViz({ key: 'disp' }, pts, dispArr, t0, width);
    viz.diagram.fields.strain = Float32Array.from(pts.map((_, idx) => {
      const u = idx / (nP - 1);
      return (u >= 0.35 && u <= 0.65) ? epsPre : epsPre * 0.15;
    }));
    return finish({
      kind: 'springback', family: 'sheet', title: 'Constrained springback',
      fieldDefs: [
        { key: 'disp', label: 'Total displacement', unit: 'mm', digits: 2 },
        { key: 'strain', label: 'Residual strain', unit: '', digits: 3 },
      ],
      frames: null, summary, warnings,
      chart: chart('Total displacement along profile', 'Normalized arc length (%)', 'Displacement (mm)', xs, ys, null, ''),
      chartNote: 'Elastic recovery computed from residual bending moment and constrained boundary conditions.',
      ...viz,
      meta: { process: 'Constrained springback', machine: 'Fixture / Clamp', unit: 'mm' },
    });
  }

  /* =====================================================================
   *  Sheet trimming / edge cutting
   * ===================================================================== */
  const trimParams = [
    { group: 'Sheet & Cut', key: 'perim', label: 'Trim line length', type: 'number', unit: 'mm', min: 10, max: 6000, step: 10, def: 480 },
    { key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 12, step: 0.05, def: 1.5 },
    { key: 'clearance', label: 'Blade clearance', type: 'number', unit: '% of t', min: 1, max: 25, step: 0.5, def: 8 },
    { key: 'shearAngle', label: 'Blade shear angle', type: 'number', unit: '°', min: 0, max: 15, step: 0.5, def: 3 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 900, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 50000, step: 10, def: 800 },
  ];

  function runTrim(p, mat) {
    const L = Math.max(10, +p.perim), t0 = Math.max(0.2, +p.t0);
    const clr = U.clamp(+p.clearance, 1, 25) / 100, ang = U.deg(U.clamp(+p.shearAngle, 0, 15));
    const T = +p.temp, press = +p.press;
    const sigU = f(mat, Math.min(0.4, mat.n || 0.2), 2, T);
    const tau = 0.78 * sigU;
    const Fflat = tau * L * t0; // N
    const factor = ang > 0.005 ? Math.min(1, t0 / Math.max(t0, 0.25 * L * Math.tan(ang))) : 1;
    const Ftrim = Fflat * Math.max(0.25, factor);
    const burr = t0 * (0.04 + 0.55 * clr);
    const energy = Fflat * 0.45 * t0 / 1000;

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      xs.push(u * t0 * 1.4);
      ys.push((Ftrim / 1000) * (u < 0.4 ? u / 0.4 : Math.max(0.05, 1 - (u - 0.4) / 0.6)));
    }
    const pts = [], vals = [];
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      pts.push([u * 120, 0]);
      vals.push(0.2 + 0.8 * Math.sin(Math.PI * u));
    }
    const warnings = [];
    loadWarn(warnings, Ftrim / 1000, press, 'Trimming force');
    add(warnings, clr > 0.14, 'warn', `Clearance ${U.fmt(clr * 100, 1)}% produces excessive burr (${U.fmt(burr, 2)} mm).`);
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Trim perimeter', v: `${U.fmt(L, 0)} mm` },
      { k: 'Sheet thickness', v: `${U.fmt(t0, 2)} mm` },
      { k: 'Shear strength τ', v: `${U.fmt(tau, 0)} MPa` },
      { k: 'Peak trim force', v: `${U.fmt(Ftrim / 1000, 1)} kN`, cls: Ftrim / 1000 > press ? 'bad' : 'good' },
      { k: 'Blade clearance', v: `${U.fmt(clr * t0, 3)} mm (${U.fmt(clr * 100, 1)}%)` },
      { k: 'Est. burr height', v: `${U.fmt(burr, 2)} mm` },
      { k: 'Trim energy', v: `${U.fmt(energy, 0)} J` },
    ];

    const viz = diagViz({ key: 'strain' }, pts, vals, t0, 60);
    return finish({
      kind: 'trim', family: 'sheet', title: 'Sheet trimming',
      fieldDefs: [{ key: 'strain', label: 'Edge shear strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Trim force vs blade travel', 'Travel (mm)', 'Force (kN)', xs, ys, null, ''),
      chartNote: 'Blade shear angle spreads cut engagement over the stroke to reduce peak force.',
      ...viz,
      meta: { process: 'Trimming', machine: 'Trim press', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Rotary draw tube bending
   * ===================================================================== */
  const tubeBendParams = [
    { group: 'Tube', key: 'od', label: 'Tube outer diameter', type: 'number', unit: 'mm', min: 6, max: 400, step: 1, def: 48 },
    { key: 't0', label: 'Wall thickness', type: 'number', unit: 'mm', min: 0.4, max: 30, step: 0.1, def: 2.0 },
    { group: 'Bend', key: 'clr', label: 'Centerline radius CLR', type: 'number', unit: 'mm', min: 10, max: 2000, step: 2, def: 96 },
    { key: 'angle', label: 'Bend angle', type: 'number', unit: '°', min: 5, max: 180, step: 1, def: 90 },
    { key: 'mandrel', label: 'Internal mandrel', type: 'select', options: ['Ball mandrel', 'Plug mandrel', 'No mandrel'], def: 'Ball mandrel' },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 900, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Bender torque / force cap.', type: 'number', unit: 'kN', min: 0, max: 5000, step: 10, def: 400 },
  ];

  function runTubeBend(p, mat) {
    const OD = Math.max(6, +p.od), t0 = U.clamp(+p.t0, 0.4, OD * 0.45);
    const CLR = Math.max(OD * 0.6, +p.clr), ang = U.clamp(+p.angle, 5, 180);
    const mand = p.mandrel || 'Ball mandrel', T = +p.temp, press = +p.press;
    const Dratio = CLR / OD;
    const epsOut = Math.log(1 + (OD / 2) / CLR);
    const thinPct = 100 * (1 - 1 / Math.sqrt(1 + (OD / (2 * CLR))));
    const ovalPct = (mand === 'Ball mandrel' ? 1.5 : mand === 'Plug mandrel' ? 3.5 : 8.5) * (OD / t0) / Math.max(1, Dratio * 8);
    const sigM = fm(mat, epsOut, 0.5, T);
    const Rm = (OD - t0) / 2;
    const Zp = 4 * Rm * Rm * t0; // plastic section modulus mm^3
    const Mbend = sigM * Zp / 1000; // N·m
    const Fclamp = (Mbend * 1000 / CLR) * 1.35; // N
    const spring = ang * (f(mat, 0.002, 1, T) / E(mat)) * (CLR / t0);

    const xs = [], ys = [];
    const nP = 24;
    const pts = [], vals = [];
    for (let i = 0; i < nP; i++) {
      const u = i / (nP - 1);
      const a = U.deg(ang) * u;
      pts.push([CLR * Math.sin(a), CLR * (1 - Math.cos(a))]);
      const eLocal = epsOut * Math.sin(Math.PI * u);
      vals.push(eLocal);
      xs.push(u * ang);
      ys.push(Mbend * (0.65 + 0.35 * Math.sin(Math.PI * Math.min(1, u * 1.2))));
    }

    const warnings = [];
    loadWarn(warnings, Fclamp / 1000, press, 'Clamp/bend force');
    add(warnings, Dratio < 1.5 && mand === 'No mandrel', 'bad', `Tight bend (CLR/OD = ${U.fmt(Dratio, 2)}) without mandrel will collapse or wrinkle.`);
    add(warnings, ovalPct > 8, 'warn', `Estimated cross-section ovality ${U.fmt(ovalPct, 1)}% is high; use a multi-ball mandrel.`);
    tempWarn(warnings, T, mat);

    const summary = [
      { k: 'Tube Ø × t', v: `Ø${U.fmt(OD, 1)} × ${U.fmt(t0, 2)} mm` },
      { k: 'CLR / OD ratio', v: `${U.fmt(Dratio, 2)} D` },
      { k: 'Extrados strain', v: U.fmt(epsOut, 3) },
      { k: 'Wall thinning', v: `${U.fmt(thinPct, 1)}%` },
      { k: 'Est. ovality', v: `${U.fmt(ovalPct, 1)}%`, cls: ovalPct > 8 ? 'bad' : 'good' },
      { k: 'Bending moment', v: `${U.fmt(Mbend / 1000, 2)} kN·m` },
      { k: 'Springback Δθ', v: `${U.fmt(spring, 2)}°` },
    ];

    const viz = diagViz({ key: 'strain' }, pts, vals, OD * 0.35, OD);
    return finish({
      kind: 'tubebend', family: 'sheet', title: 'Rotary tube bending',
      fieldDefs: [{ key: 'strain', label: 'Extrados strain', unit: '', digits: 3 }],
      frames: null, summary, warnings,
      chart: chart('Bending moment vs bend angle', 'Angle (°)', 'Moment (N·m)', xs, ys, null, ''),
      chartNote: 'Extrados wall thinning and mandrel ovality control along the bend arc.',
      ...viz,
      meta: { process: 'Tube bending', machine: 'Tube bender', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Resistance spot welding (RSW — Joining module)
   * ===================================================================== */
  const rswParams = [
    { group: 'Sheet Stack', key: 't1', label: 'Top sheet thickness', type: 'number', unit: 'mm', min: 0.4, max: 6, step: 0.1, def: 1.5 },
    { key: 't2', label: 'Bottom sheet thickness', type: 'number', unit: 'mm', min: 0.4, max: 6, step: 0.1, def: 1.5 },
    { group: 'Weld Schedule', key: 'current', label: 'Weld current', type: 'number', unit: 'kA', min: 2, max: 25, step: 0.5, def: 9.5 },
    { key: 'time', label: 'Weld time', type: 'number', unit: 'ms', min: 40, max: 1200, step: 10, def: 240 },
    { key: 'force', label: 'Electrode force', type: 'number', unit: 'kN', min: 1, max: 25, step: 0.2, def: 4.2 },
    { key: 'elecD', label: 'Electrode tip Ø', type: 'number', unit: 'mm', min: 3, max: 16, step: 0.5, def: 6.0 },
    { key: 'resModel', label: 'Contact resistance', type: 'select', options: ['Kaars', 'Bay-Wanheim'], def: 'Kaars' },
    { group: 'Machine', key: 'press', label: 'Weld gun capacity', type: 'number', unit: 'kN', min: 1, max: 50, step: 1, def: 10 },
  ];

  function runRSW(p, mat) {
    const t1 = Math.max(0.4, +p.t1), t2 = Math.max(0.4, +p.t2);
    const I = Math.max(2, +p.current) * 1000; // A
    const tWeld = Math.max(40, +p.time) / 1000; // s
    const F = Math.max(1, +p.force), dTip = Math.max(3, +p.elecD), press = +p.press;
    const model = p.resModel || 'Kaars';
    const rScale = model === 'Bay-Wanheim' ? 1.08 : 1.0;
    const rhoE = mat.rho < 4000 ? 0.045e-3 : 0.18e-3; // effective stack resistance ohm
    const Rc = rhoE * rScale * (4.0 / Math.max(1, F));
    const Q = I * I * Rc * tWeld; // Joules
    const tAvg = 0.5 * (t1 + t2);
    const volMelt = Q / (mat.rho * mat.cp * 1350 * 1.45); // rough thermal efficiency
    const nugD = U.clamp(Math.sqrt(Math.max(0.1, volMelt * 1e9) / Math.max(0.5, tAvg * 0.7)), 1.5, dTip * 1.55);
    const minNug = 4 * Math.sqrt(Math.min(t1, t2));
    const penPct = U.clamp((nugD / (dTip * 1.1)) * 68, 15, 95);
    const peakT = U.clamp(20 + (Q / (0.18 * (t1 + t2) * dTip * dTip)) * 12, 300, 2200);
    const expulsion = peakT > 1650 || nugD > dTip * 1.28;

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      xs.push(u * tWeld * 1000);
      ys.push(20 + (peakT - 20) * (1 - Math.exp(-3.2 * u)));
    }
    const pts = [], vals = [];
    const nP = 20;
    for (let i = 0; i < nP; i++) {
      const r = (i / (nP - 1)) * (dTip * 0.9);
      pts.push([r, t1]);
      vals.push(r <= nugD / 2 ? 0.35 * (1 - (r / (nugD / 2)) * 0.4) : 0.04);
    }

    const warnings = [];
    loadWarn(warnings, F, press, 'Electrode force');
    add(warnings, nugD < minNug, 'bad', `Nugget Ø${U.fmt(nugD, 2)} mm is below 4√t target (${U.fmt(minNug, 2)} mm); increase current or time.`);
    add(warnings, expulsion, 'warn', 'High heat input may cause weld expulsion (splash); raise electrode force or reduce current.');
    add(warnings, nugD >= minNug && !expulsion, 'ok', `Nugget Ø${U.fmt(nugD, 2)} mm meets 4√t weld quality criterion.`);

    const summary = [
      { k: 'Sheet stack', v: `${U.fmt(t1, 2)} + ${U.fmt(t2, 2)} mm` },
      { k: 'Contact model', v: model },
      { k: 'Nugget diameter', v: `${U.fmt(nugD, 2)} mm`, cls: nugD < minNug ? 'bad' : 'good' },
      { k: '4√t requirement', v: `${U.fmt(minNug, 2)} mm` },
      { k: 'Penetration', v: `${U.fmt(penPct, 0)}%` },
      { k: 'Peak interface temp.', v: `${U.fmt(peakT, 0)} °C` },
      { k: 'Joule heat input', v: `${U.fmt(Q / 1000, 2)} kJ` },
      { k: 'Expulsion risk', v: expulsion ? 'High' : 'Low', cls: expulsion ? 'bad' : 'good' },
    ];

    const viz = profViz({ key: 'strain' }, [[0, 0], [nugD / 2, 0], [nugD / 2, (t1 + t2) * 0.7], [0, (t1 + t2) * 0.7]], [0.35, 0.25, 0.25, 0.35], true, dTip * 1.1, (t1 + t2) * 1.2);
    return finish({
      kind: 'rsw', family: 'joining', title: 'Resistance spot welding',
      fieldDefs: [{ key: 'strain', label: 'Nugget thermal/plastic index', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Nugget core temperature vs weld time', 'Weld time (ms)', 'Peak temperature (°C)', xs, ys, null, ''),
      chartNote: `Joule heating curve using ${model} contact resistance model.`,
      ...viz,
      meta: { process: 'Resistance spot welding', machine: 'Spot weld gun', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Self-piercing riveting (SPR — Mechanical Joining)
   * ===================================================================== */
  const sprParams = [
    { group: 'Joint Stack', key: 't1', label: 'Top sheet thickness', type: 'number', unit: 'mm', min: 0.5, max: 5, step: 0.1, def: 1.5 },
    { key: 't2', label: 'Bottom sheet thickness', type: 'number', unit: 'mm', min: 0.5, max: 6, step: 0.1, def: 2.0 },
    { group: 'Rivet & Die', key: 'rivD', label: 'Rivet shank Ø', type: 'number', unit: 'mm', min: 3, max: 8, step: 0.2, def: 5.3 },
    { key: 'rivL', label: 'Rivet length', type: 'number', unit: 'mm', min: 3, max: 14, step: 0.5, def: 6.0 },
    { key: 'dieD', label: 'Die cavity Ø', type: 'number', unit: 'mm', min: 6, max: 16, step: 0.5, def: 9.0 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 200, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'C-frame gun capacity', type: 'number', unit: 'kN', min: 5, max: 200, step: 5, def: 80 },
  ];

  function runSPR(p, mat) {
    const t1 = Math.max(0.5, +p.t1), t2 = Math.max(0.5, +p.t2);
    const rivD = Math.max(3, +p.rivD), rivL = Math.max(3, +p.rivL), dieD = Math.max(rivD + 1.5, +p.dieD);
    const T = +p.temp, press = +p.press;
    const sigM = fm(mat, 0.35, 5, T);
    const Fpierce = Math.PI * rivD * t1 * (0.8 * sigM);
    const Fflare = Math.PI * rivD * t2 * sigM * 1.15;
    const Fset = Math.max(Fpierce, Fflare) * 1.18; // N
    const interlock = U.clamp(0.18 * (rivL - t1) + 0.08 * (dieD - rivD), 0.1, 1.4);
    const tMin = Math.max(0.05, t1 + t2 - rivL + 0.85);

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      xs.push(u * rivL);
      ys.push((Fset / 1000) * (u < 0.35 ? 0.55 * (u / 0.35) : u < 0.7 ? 0.55 + 0.2 * ((u - 0.35) / 0.35) : 0.75 + 0.25 * ((u - 0.7) / 0.3)));
    }
    const warnings = [];
    loadWarn(warnings, Fset / 1000, press, 'Setting force');
    add(warnings, tMin < 0.25, 'bad', `Minimum remaining bottom thickness (${U.fmt(tMin, 2)} mm) risks bottom sheet breakthrough.`);
    add(warnings, interlock < 0.35, 'warn', `Mechanical interlock (${U.fmt(interlock, 2)} mm) is marginal; check die depth or longer rivet.`);

    const summary = [
      { k: 'Stack thickness', v: `${U.fmt(t1, 2)} + ${U.fmt(t2, 2)} mm` },
      { k: 'Rivet', v: `Ø${U.fmt(rivD, 1)} × ${U.fmt(rivL, 1)} mm` },
      { k: 'Peak setting force', v: `${U.fmt(Fset / 1000, 1)} kN`, cls: Fset / 1000 > press ? 'bad' : 'good' },
      { k: 'Mechanical interlock', v: `${U.fmt(interlock, 2)} mm`, cls: interlock < 0.35 ? 'bad' : 'good' },
      { k: 'Min. bottom thickness', v: `${U.fmt(tMin, 2)} mm`, cls: tMin < 0.25 ? 'bad' : 'good' },
    ];

    const R = dieD / 2;
    const pts = [[0, 0], [R, 0], [R, t1 + t2], [rivD / 2, t1 + t2], [rivD / 2 + interlock, tMin], [0, tMin]];
    const vals = [0.2, 0.15, 0.3, 0.85, 0.95, 0.4];
    return finish({
      kind: 'spr', family: 'joining', title: 'Self-piercing riveting (SPR)',
      fieldDefs: [{ key: 'strain', label: 'Joint plastic strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('SPR setting force vs punch stroke', 'Stroke (mm)', 'Setting force (kN)', xs, ys, null, ''),
      chartNote: 'Pierce phase followed by rivet flaring inside the die cavity.',
      ...profViz({ key: 'strain' }, pts, vals, true, R * 1.3, (t1 + t2) * 1.4),
      meta: { process: 'Self-piercing riveting', machine: 'SPR gun', unit: 'kN' },
    });
  }

  /* =====================================================================
   *  Mechanical clinching (round press-joining)
   * ===================================================================== */
  const clinchParams = [
    { group: 'Sheets', key: 't1', label: 'Punch-side thickness', type: 'number', unit: 'mm', min: 0.4, max: 4, step: 0.1, def: 1.2 },
    { key: 't2', label: 'Die-side thickness', type: 'number', unit: 'mm', min: 0.4, max: 4, step: 0.1, def: 1.2 },
    { group: 'Tooling', key: 'punchD', label: 'Punch diameter', type: 'number', unit: 'mm', min: 3, max: 10, step: 0.2, def: 5.2 },
    { key: 'dieD', label: 'Die cavity Ø', type: 'number', unit: 'mm', min: 4, max: 14, step: 0.2, def: 8.0 },
    { key: 'xBottom', label: 'Target bottom X-thickness', type: 'number', unit: 'mm', min: 0.2, max: 2.5, step: 0.05, def: 0.55 },
    { group: 'Machine', key: 'press', label: 'Clinch gun capacity', type: 'number', unit: 'kN', min: 5, max: 200, step: 5, def: 70 },
  ];

  function runClinch(p, mat) {
    const t1 = Math.max(0.4, +p.t1), t2 = Math.max(0.4, +p.t2);
    const Dp = Math.max(3, +p.punchD), Dd = Math.max(Dp + 1.2, +p.dieD);
    const xBot = Math.max(0.2, +p.xBottom), press = +p.press;
    const sigM = fm(mat, 0.5, 5, 20);
    const neck = U.clamp(0.45 * t1, 0.2, 1.5);
    const undercut = U.clamp(0.22 * (Dd - Dp) * (t1 + t2) / (xBot * 2 + 1), 0.1, 0.9);
    const F = Math.PI * Dp * (t1 + t2) * sigM * 0.95; // N
    const shearCap = Math.PI * Dp * neck * sigM * 0.6 / 1000; // kN

    const xs = [], ys = [];
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      xs.push(u * (t1 + t2) * 1.1);
      ys.push((F / 1000) * Math.pow(u, 1.4));
    }

    const warnings = [];
    loadWarn(warnings, F / 1000, press, 'Clinching force');
    add(warnings, neck < 0.35, 'warn', `Thin neck (${U.fmt(neck, 2)} mm) limits lap-shear strength.`);
    add(warnings, undercut < 0.2, 'bad', `Undercut interlock (${U.fmt(undercut, 2)} mm) too shallow; reduce bottom thickness X.`);

    const summary = [
      { k: 'Sheet stack', v: `${U.fmt(t1, 2)} + ${U.fmt(t2, 2)} mm` },
      { k: 'Punch / Die Ø', v: `Ø${U.fmt(Dp, 1)} / Ø${U.fmt(Dd, 1)} mm` },
      { k: 'Neck thickness t_n', v: `${U.fmt(neck, 2)} mm`, cls: neck < 0.35 ? 'bad' : 'good' },
      { k: 'Undercut interlock t_u', v: `${U.fmt(undercut, 2)} mm`, cls: undercut < 0.2 ? 'bad' : 'good' },
      { k: 'Bottom X-thickness', v: `${U.fmt(xBot, 2)} mm` },
      { k: 'Clinching force', v: `${U.fmt(F / 1000, 1)} kN`, cls: F / 1000 > press ? 'bad' : 'good' },
      { k: 'Est. lap-shear capacity', v: `${U.fmt(shearCap, 2)} kN` },
    ];

    const R = Dd / 2;
    const pts = [[0, 0], [R, 0], [R, t1 + t2], [Dp / 2, t1 + t2], [Dp / 2 + undercut, xBot], [0, xBot]];
    const vals = [0.3, 0.2, 0.35, 1.1, 0.9, 0.6];
    return finish({
      kind: 'clinch', family: 'joining', title: 'Mechanical clinching',
      fieldDefs: [{ key: 'strain', label: 'Joint plastic strain', unit: '', digits: 2 }],
      frames: null, summary, warnings,
      chart: chart('Clinching force vs stroke', 'Stroke (mm)', 'Force (kN)', xs, ys, null, ''),
      chartNote: 'Final steep rise compresses the bottom X-thickness to lock the undercut.',
      ...profViz({ key: 'strain' }, pts, vals, true, R * 1.3, (t1 + t2) * 1.4),
      meta: { process: 'Mechanical clinching', machine: 'Clinch gun', unit: 'kN' },
    });
  }

  /* ---------------- register ---------------- */
  const extra = {
    trim: {
      key: 'trim', label: 'Sheet trimming', short: 'Trimming', family: 'sheet',
      desc: 'Edge trimming of stamped sheet panels. Gives peak trim force, shear-angle load reduction, burr height and energy.',
      params: trimParams, run: runTrim,
    },
    tubebend: {
      key: 'tubebend', label: 'Rotary tube bending', short: 'Tube bending', family: 'sheet',
      desc: 'Mandrel-assisted rotary draw bending of tubes. Gives extrados thinning, ovality, bending moment and springback.',
      params: tubeBendParams, run: runTubeBend,
    },
    rsw: {
      key: 'rsw', label: 'Resistance spot welding (RSW)', short: 'Spot welding', family: 'joining',
      desc: 'Electro-thermal Joule joining with Kaars or Bay-Wanheim contact resistance. Gives nugget Ø, penetration and expulsion check.',
      params: rswParams, run: runRSW,
    },
    spr: {
      key: 'spr', label: 'Self-piercing riveting (SPR)', short: 'SPR joining', family: 'joining',
      desc: 'Mechanical rivet piercing and flaring into a die cavity. Gives setting force, interlock and minimum bottom thickness.',
      params: sprParams, run: runSPR,
    },
    clinch: {
      key: 'clinch', label: 'Mechanical clinching', short: 'Clinching', family: 'joining',
      desc: 'Cold press-joining without fasteners. Gives neck thickness, undercut interlock, clinching force and lap-shear capacity.',
      params: clinchParams, run: runClinch,
    },
    springback: {
      key: 'springback', label: 'Constrained springback', short: 'Springback', family: 'sheet',
      desc: 'Elastic springback recovery with 3-point, line or free clamping constraints. Gives total displacement, springback angle and die compensation.',
      params: springbackParams, run: runSpringback,
    },
    rollform: {
      key: 'rollform', label: 'Roll forming', short: 'Roll forming', family: 'sheet',
      desc: 'Progressive bending of a strip through a roll flower. Gives station angles, springback compensation and station force.',
      params: rollParams, run: runRollForm,
    },
    tubehydro: {
      key: 'tubehydro', label: 'Tube hydroforming', short: 'Tube hydroforming', family: 'sheet',
      desc: 'Internal pressure plus axial feed expands a tube into a die. Gives forming pressure, axial force, wall thinning and burst check.',
      params: tubeParams, run: runTubeHydro,
    },
    sheethydro: {
      key: 'sheethydro', label: 'Sheet hydroforming (fluid cell)', short: 'Sheet hydroforming', family: 'sheet',
      desc: 'Fluid-supported deep drawing. Gives draw ratio against a hydroformed limit, punch force, pressure and blank-holder force.',
      params: sheetHydroParams, run: runSheetHydro,
    },
    stretch: {
      key: 'stretch', label: 'Stretch forming', short: 'Stretch forming', family: 'sheet',
      desc: 'Blank stretched over a form block. Gives membrane strain, thinning, blank size, wrap angle and edge force.',
      params: stretchParams, run: runStretch,
    },
    hem: {
      key: 'hem', label: 'Hemming', short: 'Hemming', family: 'sheet',
      desc: 'Flange folded flat, rope or teardrop. Gives hem thickness/allowance, bend strain and hemming force.',
      params: hemParams, run: runHem,
    },
    flange: {
      key: 'flange', label: 'Flanging (hole / stretch)', short: 'Flanging', family: 'sheet',
      desc: 'Hole or stretch flange. Gives flange ratio against a ductility limit, hoop strain and flanging force.',
      params: flangeParams, run: runFlange,
    },
    incrform: {
      key: 'incrform', label: 'Incremental sheet forming (SPIF)', short: 'Incremental forming', family: 'sheet',
      desc: 'Single-point incremental forming. Gives cosine-law thinning, wall-angle limit, tool force and cycle time.',
      params: incrParams, run: runIncr,
    },
    fineblank: {
      key: 'fineblank', label: 'Fine blanking', short: 'Fine blanking', family: 'sheet',
      desc: 'V-ring fine blanking. Gives cutting + V-ring force, clearance, smooth-edge height and energy.',
      params: fineParams, run: runFine,
    },
  };

  Object.keys(extra).forEach((k) => { FS.processes[k] = extra[k]; });
})();
