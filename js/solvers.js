/* WebForge — process definitions and solvers.
 *
 * Methods (all in-house, no third-party solver code):
 *  - Upsetting: slab-method die pressure with constant friction factor, volume-
 *    preserving kinematics + barrelling approximation, finite-strain mapping.
 *  - Forward extrusion: conical-die slab/upper-bound pressure, incompressible
 *    axial velocity field  v_z = -v0 A0/A(z),  v_r = -(r/2) dv_z/dz,
 *    particle tracking with analytic strain-rate integration.
 *  - Deep drawing: geometric process design (blank, draw ratio, punch force,
 *    thickness estimate) + Keeler–Brazier FLD check.
 */
'use strict';

FS.processes = (function () {
  const U = FS.util;
  const MAT = FS.materials;
  const SQ3 = Math.sqrt(3);

  /* =====================================================================
   *  Upsetting / compression
   * ===================================================================== */
  const upsetParams = [
    { group: 'Workpiece', key: 'd0', label: 'Billet diameter', type: 'number', unit: 'mm', min: 2, max: 600, step: 1, def: 40 },
    { key: 'h0', label: 'Billet height', type: 'number', unit: 'mm', min: 2, max: 800, step: 1, def: 60 },
    { key: 'reduction', label: 'Height reduction', type: 'number', unit: '%', min: 1, max: 85, step: 1, def: 50 },
    { group: 'Process', key: 'temp', label: 'Workpiece temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 20 },
    { key: 'speed', label: 'Ram speed', type: 'number', unit: 'mm/s', min: 0.1, max: 1000, step: 1, def: 10 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.15 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 50, def: 5000 },
    { group: 'Mesh / output', key: 'nr', label: 'Radial nodes', type: 'number', unit: '', min: 5, max: 31, step: 2, def: 15 },
    { key: 'nz', label: 'Axial nodes', type: 'number', unit: '', min: 5, max: 41, step: 2, def: 21 },
    { key: 'frames', label: 'Frames', type: 'number', unit: '', min: 10, max: 120, step: 1, def: 48 },
  ];

  function runUpset(p, mat) {
    const d0 = +p.d0, h0 = +p.h0, red = U.clamp(+p.reduction, 1, 85) / 100;
    const m = U.clamp(+p.friction, 0, 1), v = Math.max(0.01, +p.speed), T = +p.temp;
    const nr = Math.max(5, Math.round(+p.nr)), nz = Math.max(5, Math.round(+p.nz));
    const N = Math.max(10, Math.round(+p.frames));
    const R0 = d0 / 2, H0 = h0, H1 = Math.max(0.02 * H0, H0 * (1 - red));
    const rho = mat.rho, cp = mat.cp, eta = 0.9;

    const nodes = { nr, nz, r: new Float64Array(nr * nz), z: new Float64Array(nr * nz) };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nr; i++) {
      nodes.r[j * nr + i] = R0 * i / (nr - 1);
      nodes.z[j * nr + i] = H0 * j / (nz - 1);
    }

    const frames = [];
    let dTemp = 0, energy = 0, maxLoad = 0, maxStrain = 0;

    for (let k = 0; k <= N; k++) {
      const f = k / N;
      const h = H0 * Math.pow(H1 / H0, f);
      const R = R0 * Math.sqrt(H0 / h);
      const epsH = Math.log(H0 / h);
      const epsDot = v / h;
      const sigMean = MAT.meanFlow(mat, epsH, epsDot, T);
      const sigInst = MAT.flow(mat, epsH, epsDot, T);
      const pAvg = sigMean * (1 + 2 * m * R / (3 * SQ3 * h));
      const F = pAvg * Math.PI * R * R; // N
      const dEps = k === 0 ? 0 : epsH - Math.log(H0 / (H0 * Math.pow(H1 / H0, (k - 1) / N)));
      dTemp += eta * sigInst * 1e6 * Math.max(0, dEps) / (rho * cp);

      const stroke = H0 - h;
      if (k > 0) {
        const prev = frames[frames.length - 1];
        energy += 0.5 * (prev.load + F / 1000) * 1000 * (stroke - prev.stroke) / 1000; // J
      }
      maxLoad = Math.max(maxLoad, F / 1000);

      const barAmp = U.clamp(0.16 * m * Math.sqrt((2 * R) / h), 0.0, 0.28) * U.smoothstep(0, 0.22, epsH);
      const norm = 1 / Math.sqrt(1 + (4 / 3) * barAmp + (8 / 15) * barAmp * barAmp);
      const Rr = R / R0, hh = h / H0;

      const rr = new Float32Array(nr * nz), zz = new Float32Array(nr * nz);
      const strain = new Float32Array(nr * nz), temp = new Float32Array(nr * nz);
      let localMax = 0;

      for (let j = 0; j < nz; j++) {
        const z0 = H0 * j / (nz - 1);
        const zn = z0 / H0;
        const x = 2 * zn - 1;
        const b = barAmp * (1 - x * x);
        const dbdz = -4 * barAmp * x / H0;
        for (let i = 0; i < nr; i++) {
          const r = R0 * i / (nr - 1);
          const rn = r * Rr * (1 + b) * norm;
          const zn2 = z0 * hh;
          rr[j * nr + i] = rn; zz[j * nr + i] = zn2;

          const a = Rr * (1 + b) * norm;
          const c = r * Rr * norm * dbdz;
          const d = hh;
          const A = a * a + c * c + d * d;
          const disc = Math.max(0, A * A - 4 * a * a * d * d);
          const l1 = (A + Math.sqrt(disc)) / 2, l2 = (A - Math.sqrt(disc)) / 2;
          const e1 = 0.5 * Math.log(Math.max(l1, 1e-9));
          const e2 = 0.5 * Math.log(Math.max(l2, 1e-9));
          const e3 = r > 1e-9 ? Math.log(Math.max(rn / r, 1e-9)) : Math.log(Math.max(a, 1e-9));
          const eff = Math.sqrt((2 / 3) * (e1 * e1 + e2 * e2 + e3 * e3));
          strain[j * nr + i] = eff;
          localMax = Math.max(localMax, eff);
          temp[j * nr + i] = T + (epsH > 1e-9 ? dTemp * (eff / epsH) : 0);
        }
      }
      maxStrain = Math.max(maxStrain, localMax);
      frames.push({
        stroke, load: F / 1000, pressure: pAvg, strainMax: localMax, tempMax: T + dTemp,
        r: rr, z: zz, fields: { strain, temp },
      });
    }

    const maxStrainFinal = frames[frames.length - 1].strainMax;
    const epsF = mat.ductility || 1;
    const warnings = [];
    if (maxLoad > p.press) warnings.push({ level: 'bad', text: `Peak load ${U.fmt(maxLoad, 0)} kN exceeds press capacity ${U.fmt(p.press, 0)} kN.` });
    if (red * 100 > 70 && T < 400) warnings.push({ level: 'warn', text: 'Cold reduction above 70% is likely to crack or fold. Consider an intermediate anneal or a hot process.' });
    if (T > mat.Tmax) warnings.push({ level: 'warn', text: `Temperature ${T} °C is above the indicative range for ${mat.name} (${mat.Tmax} °C).` });
    if (maxStrainFinal > epsF) warnings.push({ level: 'warn', text: `Effective strain ${U.fmt(maxStrainFinal, 2)} exceeds the indicative ductility ${epsF}. Check for cracking/folding.` });
    if (dTemp > 150) warnings.push({ level: 'warn', text: `Adiabatic heating estimate is ${U.fmt(dTemp, 0)} K. Real temperature rise will be lower — this model has no die chilling or conduction.` });
    if (!warnings.length) warnings.push({ level: 'ok', text: 'Load and strain are within the indicative limits used by this model.' });

    const Rf = R0 * Math.sqrt(H0 / H1);
    const summary = [
      { k: 'Initial billet', v: `Ø${U.fmt(d0, 1)} × ${U.fmt(h0, 1)} mm` },
      { k: 'Final height', v: `${U.fmt(H1, 1)} mm` },
      { k: 'Final diameter (mean)', v: `Ø${U.fmt(2 * Rf, 1)} mm` },
      { k: 'Reduction', v: `${U.fmt(red * 100, 0)} %` },
      { k: 'Peak ram load', v: `${U.fmt(maxLoad, 0)} kN`, cls: maxLoad > p.press ? 'bad' : 'good' },
      { k: 'Final load', v: `${U.fmt(frames[frames.length - 1].load, 0)} kN` },
      { k: 'Mean contact pressure', v: `${U.fmt(frames[frames.length - 1].pressure, 0)} MPa` },
      { k: 'Forming energy', v: `${U.fmt(energy / 1000, 1)} kJ` },
      { k: 'Max effective strain', v: U.fmt(maxStrainFinal, 2) },
      { k: 'Adiabatic ΔT', v: `${U.fmt(dTemp, 1)} K` },
      { k: 'Final temperature', v: `${U.fmt(T + dTemp, 0)} °C` },
      { k: 'Material', v: mat.name },
    ];

    return {
      kind: 'upset',
      title: 'Upsetting',
      nr, nz,
      frames, fieldDefs: [
        { key: 'strain', label: 'Effective strain', unit: '', digits: 2 },
        { key: 'temp', label: 'Temperature', unit: '°C', digits: 0 },
      ],
      summary, warnings,
      chart: {
        title: 'Ram load vs stroke', xLabel: 'Stroke (mm)', yLabel: 'Ram load (kN)',
        x: frames.map((f) => f.stroke), y: frames.map((f) => f.load), y2: frames.map((f) => f.pressure), y2Label: 'Contact pressure (MPa)',
      },
      dieSpec: { type: 'upset', Rf: Rf, H1: H1 },
      cameraHint: { maxR: Math.max(R0, Rf), maxZ: H0 },
      meta: { process: 'Upset', machine: 'Press', unit: 'kN' },
    };
  }

  /* =====================================================================
   *  Forward extrusion (conical die)
   * ===================================================================== */
  const extrudeParams = [
    { group: 'Tooling', key: 'd0', label: 'Container bore', type: 'number', unit: 'mm', min: 4, max: 600, step: 1, def: 40 },
    { key: 'd1', label: 'Die exit diameter', type: 'number', unit: 'mm', min: 1, max: 590, step: 0.5, def: 16 },
    { key: 'angle', label: 'Die half-angle', type: 'number', unit: '°', min: 2, max: 80, step: 1, def: 45 },
    { group: 'Billet', key: 'billet', label: 'Billet length', type: 'number', unit: 'mm', min: 5, max: 1200, step: 1, def: 80 },
    { key: 'temp', label: 'Billet temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 20 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.08 },
    { group: 'Process', key: 'speed', label: 'Ram speed', type: 'number', unit: 'mm/s', min: 0.1, max: 1000, step: 1, def: 10 },
    { key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 50, def: 5000 },
    { group: 'Mesh / output', key: 'nr', label: 'Radial nodes', type: 'number', unit: '', min: 5, max: 31, step: 2, def: 15 },
    { key: 'nz', label: 'Axial nodes', type: 'number', unit: '', min: 5, max: 61, step: 2, def: 25 },
    { key: 'frames', label: 'Frames', type: 'number', unit: '', min: 10, max: 120, step: 1, def: 48 },
  ];

  function runExtrude(p, mat) {
    let d0 = +p.d0, d1 = +p.d1;
    if (d1 >= d0) d1 = d0 * 0.5;
    const R0 = d0 / 2, R1 = d1 / 2;
    const alpha = U.clamp(+p.angle, 2, 80) * Math.PI / 180;
    const Ld = Math.max(1e-3, (R0 - R1) / Math.tan(alpha));
    const Lb = Math.max(5, +p.billet);
    const v = Math.max(0.01, +p.speed), m = U.clamp(+p.friction, 0, 1), T = +p.temp;
    const nr = Math.max(5, Math.round(+p.nr)), nz = Math.max(5, Math.round(+p.nz));
    const N = Math.max(10, Math.round(+p.frames));
    const A0 = Math.PI * R0 * R0, A1 = Math.PI * R1 * R1, Rr = A0 / A1;
    const v1 = v * Rr;
    const rho = mat.rho, cp = mat.cp, eta = 0.9;

    const r = new Float64Array(nr * nz), z = new Float64Array(nr * nz);
    let idx = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nr; i++) {
      r[idx] = R0 * i / (nr - 1);
      z[idx] = Ld + Lb * j / (nz - 1);
      idx++;
    }

    // velocity field (mm/s); positive z is up, flow is downward (negative w)
    function vel(rr, zz) {
      if (zz >= Ld) return [0, -v];
      if (zz > 0) {
        const Rz = R1 + (R0 - R1) * (zz / Ld);
        const A = Math.PI * Rz * Rz;
        const w = -v * A0 / A;
        const dwdz = v * A0 * (2 * Math.PI * Rz * (R0 - R1) / Ld) / (A * A);
        return [-(rr / 2) * dwdz, w];
      }
      return [0, -v1];
    }
    function rate(rr, zz) {
      if (zz >= Ld || zz <= 0) return 0;
      const Rz = R1 + (R0 - R1) * (zz / Ld);
      const A = Math.PI * Rz * Rz;
      const Rp = (R0 - R1) / Ld;
      const Ap = 2 * Math.PI * Rz * Rp;
      const App = 2 * Math.PI * Rp * Rp;
      const dwdz = v * A0 * Ap / (A * A);
      const dw2 = v * A0 * (App / (A * A) - 2 * Ap * Ap / (A * A * A));
      const ezz = dwdz, err = -dwdz / 2, eth = -dwdz / 2;
      const erz = -(rr / 4) * dw2;
      return Math.sqrt((2 / 3) * (ezz * ezz + err * err + eth * eth + 2 * erz * erz));
    }

    const strain = new Float32Array(nr * nz), temp = new Float32Array(nr * nz);
    const strokeTotal = 0.85 * Lb;
    const tTotal = strokeTotal / v;
    const dt = tTotal / N, nsub = 10;
    const frames = [];
    let energy = 0, maxLoad = 0, edotRef = Math.max(0.01, v / Math.max(1, Ld));

    const ideal = Math.log(Rr);
    const cot = 1 / Math.tan(alpha);
    const redundant = Math.max(0, (2 / SQ3) * (alpha / (Math.sin(alpha) * Math.sin(alpha)) - cot));
    const fricTerm = (2 / SQ3) * m * cot * ideal;

    for (let k = 0; k <= N; k++) {
      if (k > 0) {
        for (let s = 0; s < nsub; s++) {
          for (let i = 0; i < nr * nz; i++) {
            const rr = r[i], zz = z[i];
            const [u1, w1] = vel(rr, zz);
            const rm = Math.max(0, rr + 0.5 * u1 * dt / nsub);
            const zm = zz + 0.5 * w1 * dt / nsub;
            const [u2, w2] = vel(rm, zm);
            const dr = u2 * dt / nsub, dz = w2 * dt / nsub;
            r[i] = Math.max(0, rr + dr);
            z[i] = zz + dz;
            if (z[i] > 0 && z[i] < Ld) {
              const Rz = R1 + (R0 - R1) * (z[i] / Ld);
              if (r[i] > Rz) r[i] = Rz;
            } else if (z[i] <= 0 && r[i] > R1) {
              r[i] = R1;
            }
            const er = rate(Math.max(1e-6, rm), zm);
            const de = er * dt / nsub;
            strain[i] += de;
            const sig = MAT.flow(mat, strain[i], Math.max(edotRef, er), T + temp[i]);
            temp[i] += eta * sig * 1e6 * de / (rho * cp);
          }
        }
      }
      let meanStrain = 0;
      for (let i = 0; i < nr * nz; i++) meanStrain += strain[i];
      meanStrain /= nr * nz;
      const epsWork = Math.max(ideal * 0.25, meanStrain);
      const sig = MAT.meanFlow(mat, epsWork, edotRef, T);
      const pAvg = sig * (ideal + redundant + fricTerm);
      const stroke = (k / N) * strokeTotal;
      const ramp = U.smoothstep(0, 0.12, stroke / Math.max(1, Lb));
      const F = pAvg * A0 * (0.35 + 0.65 * ramp);
      if (k > 0) {
        const prev = frames[frames.length - 1];
        energy += 0.5 * (prev.load + F / 1000) * 1000 * (stroke - prev.stroke) / 1000;
      }
      maxLoad = Math.max(maxLoad, F / 1000);

      const rr = new Float32Array(nr * nz), zz = new Float32Array(nr * nz);
      const st = new Float32Array(nr * nz), tp = new Float32Array(nr * nz);
      for (let i = 0; i < nr * nz; i++) {
        rr[i] = r[i]; zz[i] = z[i]; st[i] = strain[i]; tp[i] = T + temp[i];
      }
      frames.push({ stroke, load: F / 1000, pressure: pAvg, r: rr, z: zz, fields: { strain: st, temp: tp } });
    }

    const last = frames[frames.length - 1];
    const maxTemp = Math.max(...frames.map((f) => Math.max.apply(null, Array.from(f.fields.temp))));
    const maxStrain = Math.max(...frames.map((f) => Math.max.apply(null, Array.from(f.fields.strain))));

    const warnings = [];
    const redPct = (1 - A1 / A0) * 100;
    if (Rr > 16) warnings.push({ level: 'warn', text: `Extrusion ratio ${U.fmt(Rr, 1)}:1 is very high. Multi-stage extrusion is usually required above ~10:1 (steel).` });
    if (p.angle < 10) warnings.push({ level: 'warn', text: 'A die half-angle below 10° makes the die very long and friction-dominated.' });
    if (p.angle > 70) warnings.push({ level: 'warn', text: 'A die half-angle above 70° gives a poor (non-conical) flow pattern; the estimate is less reliable.' });
    if (maxLoad > p.press) warnings.push({ level: 'bad', text: `Peak load ${U.fmt(maxLoad, 0)} kN exceeds press capacity ${U.fmt(p.press, 0)} kN.` });
    if (T > mat.Tmax) warnings.push({ level: 'warn', text: `Temperature ${T} °C is above the indicative range for ${mat.name} (${mat.Tmax} °C).` });
    if (maxTemp - T > 150) warnings.push({ level: 'warn', text: `Adiabatic heating estimate reaches ${U.fmt(maxTemp, 0)} °C. Real temperature will be lower — this model ignores heat conduction and die chilling.` });
    if (!warnings.length) warnings.push({ level: 'ok', text: 'Extrusion pressure is within the indicative limits used by this model.' });

    const summary = [
      { k: 'Container bore', v: `Ø${U.fmt(d0, 1)} mm` },
      { k: 'Die exit', v: `Ø${U.fmt(d1, 1)} mm` },
      { k: 'Extrusion ratio', v: `${U.fmt(Rr, 2)} : 1` },
      { k: 'Reduction in area', v: `${U.fmt(redPct, 0)} %` },
      { k: 'Die half-angle', v: `${U.fmt(+p.angle, 0)}°` },
      { k: 'Die length', v: `${U.fmt(Ld, 1)} mm` },
      { k: 'Mean extrusion pressure', v: `${U.fmt(last.pressure, 0)} MPa` },
      { k: 'Peak ram load', v: `${U.fmt(maxLoad, 0)} kN`, cls: maxLoad > p.press ? 'bad' : 'good' },
      { k: 'Forming energy', v: `${U.fmt(energy / 1000, 1)} kJ` },
      { k: 'Max effective strain', v: U.fmt(maxStrain, 2) },
      { k: 'Max temperature', v: `${U.fmt(maxTemp, 0)} °C` },
      { k: 'Material', v: mat.name },
    ];

    return {
      kind: 'extrude',
      title: 'Forward extrusion',
      nr, nz,
      frames, fieldDefs: [
        { key: 'strain', label: 'Effective strain', unit: '', digits: 2 },
        { key: 'temp', label: 'Temperature', unit: '°C', digits: 0 },
      ],
      summary, warnings,
      chart: {
        title: 'Ram load vs stroke', xLabel: 'Stroke (mm)', yLabel: 'Ram load (kN)',
        x: frames.map((f) => f.stroke), y: frames.map((f) => f.load), y2: frames.map((f) => f.pressure), y2Label: 'Pressure (MPa)',
      },
      dieSpec: { type: 'extrude', R0, R1, Ld, Lb, top: Ld + Lb },
      cameraHint: { maxR: Math.max(R0, R1) * 1.4, maxZ: Ld + Lb, minZ: -1.4 * Lb },
      meta: { process: 'Extrusion', machine: 'Press', unit: 'kN' },
    };
  }

  /* =====================================================================
   *  Sheet: cylindrical cup deep drawing (process design + FLD)
   * ===================================================================== */
  const drawParams = [
    { group: 'Part — cylindrical cup', key: 'cupD', label: 'Cup outside diameter', type: 'number', unit: 'mm', min: 5, max: 1000, step: 1, def: 60 },
    { key: 'cupH', label: 'Cup height', type: 'number', unit: 'mm', min: 2, max: 800, step: 1, def: 40 },
    { key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 8, step: 0.05, def: 1.2 },
    { key: 'cornerR', label: 'Punch corner radius', type: 'number', unit: 'mm', min: 0.5, max: 80, step: 0.5, def: 6 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1100, step: 5, def: 20 },
    { key: 'friction', label: 'Friction coeff. μ', type: 'number', unit: '', min: 0, max: 0.6, step: 0.01, def: 0.12 },
    { key: 'bhf', label: 'Blank holder force', type: 'number', unit: 'kN (0 = auto)', min: 0, max: 5000, step: 1, def: 0 },
    { key: 'trim', label: 'Trimming allowance', type: 'number', unit: 'mm', min: 0, max: 30, step: 0.5, def: 2 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 10, def: 2500 },
  ];

  function runDraw(p, mat) {
    const D = Math.max(5, +p.cupD), H = Math.max(+p.t0, +p.cupH), t0 = Math.max(0.1, +p.t0);
    const md = Math.max(0, +p.friction), T = +p.temp;
    const trim = Math.max(0, +p.trim);
    const rm = D / 2 - t0 / 2;
    const rc = Math.max(0.3, Math.min(+p.cornerR - t0 / 2, rm - 1e-3, H - t0 / 2));
    const zTop = H - t0 / 2;

    // mid-surface profile: (r,z), z up, starting at bottom centre
    const prof = [];
    const nBot = 5, nArc = 7, nWall = 10;
    for (let i = 0; i <= nBot; i++) prof.push([(rm - rc) * i / nBot, 0]);
    for (let i = 1; i <= nArc; i++) {
      const th = -Math.PI / 2 + (Math.PI / 2) * i / nArc;
      prof.push([rm - rc + rc * Math.cos(th), rc + rc * Math.sin(th)]);
    }
    for (let i = 1; i <= nWall; i++) prof.push([rm, rc + (zTop - rc) * i / nWall]);

    // arc length and area → blank radius (area-preserving flattening)
    const n = prof.length;
    const s = new Float64Array(n), r0 = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      const dr = prof[i][0] - prof[i - 1][0], dz = prof[i][1] - prof[i - 1][1];
      s[i] = s[i - 1] + Math.hypot(dr, dz);
    }
    const sTot = s[n - 1];
    let area = 0;
    for (let i = 1; i < n; i++) {
      const rA = prof[i - 1][0], rB = prof[i][0], ds = s[i] - s[i - 1];
      area += Math.PI * (rA + rB) * ds;
      r0[i] = Math.sqrt(r0[i - 1] * r0[i - 1] + 2 * ((rA + rB) / 2) * ds);
    }
    const Rb = Math.sqrt(area / Math.PI) + trim / 2;
    const Dblank = 2 * Rb;
    const beta = Dblank / D;

    // empirical wall thickness distribution (indicative)
    function thickRatio(u) {
      return 1 - 0.14 * Math.exp(-Math.pow((u - 0.46) / 0.13, 2))
        - 0.05 * Math.exp(-Math.pow((u - 0.66) / 0.16, 2))
        + 0.12 * U.smoothstep(0.8, 1, u);
    }

    const rf = new Float32Array(n), zf = new Float32Array(n);
    const fThick = new Float32Array(n), fEth = new Float32Array(n), fEr = new Float32Array(n);
    const fE1 = new Float32Array(n), fE2 = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      rf[i] = prof[i][0]; zf[i] = prof[i][1];
      const u = sTot > 0 ? s[i] / sTot : 0;
      const ratio = thickRatio(u);
      fThick[i] = ratio;
      const eth = r0[i] > 1e-9 ? Math.log(Math.max(prof[i][0], 1e-9) / r0[i]) : 0;
      const et = Math.log(ratio);
      const er = -(eth + et);
      fEth[i] = eth; fEr[i] = er;
      // FLD axes: major / minor true strain in the sheet plane
      if (Math.abs(eth) >= Math.abs(er)) { fE1[i] = eth; fE2[i] = er; }
      else { fE1[i] = er; fE2[i] = eth; }
    }

    // flow stress & punch force (Siebel-type)
    const sigWall = MAT.meanFlow(mat, Math.log(Math.max(1.01, beta)) * 1.1, 1, T);
    const flangeArea = Math.PI / 4 * (Dblank * Dblank - D * D); // mm²
    const bhfN = (+p.bhf > 0) ? +p.bhf * 1000 : 2.5 * flangeArea; // N
    const Fdraw = Math.PI * D * t0 * (1.1 * sigWall * Math.log(beta)) + 2 * md * bhfN;
    const Fmax = Fdraw / 1000; // kN

    // FLD (Keeler–Brazier approximation, true strains)
    const tt = Math.min(t0, 2.5);
    const flc0Eng = (23.3 + 14.13 * tt) * (mat.n / 0.21) / 100;
    const flc0 = Math.log(1 + Math.max(0.01, flc0Eng));
    const flcPts = [];
    for (let e2 = -0.65; e2 <= 0.45; e2 += 0.025) {
      const e1 = e2 < 0 ? flc0 + 0.55 * (-e2) : flc0 - 0.22 * e2;
      flcPts.push([e2, e1]);
    }
    function flcAt(e2) {
      return e2 < 0 ? flc0 + 0.55 * (-e2) : flc0 - 0.22 * e2;
    }
    let exceed = 0, worst = 0;
    const fldPoints = [];
    for (let i = 1; i < n; i += 1) {
      const e2 = fE2[i], e1 = fE1[i];
      const lim = flcAt(e2);
      const margin = e1 - lim;
      if (margin > worst) worst = margin;
      if (margin > 0) exceed++;
      if (i % 2 === 0) fldPoints.push([e2, e1]);
    }

    const tMin = Math.min.apply(null, Array.from(fThick)) * t0;
    const tMax = Math.max.apply(null, Array.from(fThick)) * t0;
    const drawLimit = mat.drawLimit || 2.0;
    const nDraws = Math.max(1, Math.ceil(Math.log(Math.max(beta, 1.0001)) / Math.log(drawLimit)));
    const sigmaDraw = Fdraw / (Math.PI * D * t0); // MPa
    const util = Fmax / Math.max(1, +p.press);

    // Multi-stage draw schedule: equal logarithmic strain per stage.
    const stageTable = { title: 'Draw schedule', cols: ['Stage', 'Ø after (mm)', 'Draw ratio', 'Reduction (%)', 'Punch force (kN)'], rows: [] };
    let dPrev = Dblank;
    for (let i = 1; i <= nDraws; i++) {
      const dNext = Dblank / Math.pow(Math.max(1.0001, beta), i / nDraws);
      const ratio = dPrev / Math.max(1e-9, dNext);
      const redPct = (1 - 1 / Math.max(1e-9, ratio)) * 100;
      const sigStage = MAT.meanFlow(mat, Math.log(Math.max(1.01, ratio)) * 1.1, 1, T);
      const Fs = Math.PI * dNext * t0 * (1.1 * sigStage * Math.log(ratio)) + 2 * md * bhfN;
      stageTable.rows.push([`#${i}`, U.fmt(dNext, 1), U.fmt(ratio, 2), U.fmt(redPct, 0), U.fmt(Fs / 1000, 0)]);
      dPrev = dNext;
    }
    if (nDraws > 1) {
      stageTable.note = 'Anneal between stages where the accumulated strain exceeds the material ductility.';
    }

    const warnings = [];
    if (beta > drawLimit) warnings.push({ level: 'bad', text: `Draw ratio β = ${U.fmt(beta, 2)} exceeds the indicative single-draw limit ${U.fmt(drawLimit, 2)} for ${mat.name}. About ${nDraws} draws are required.` });
    if (exceed > 0) warnings.push({ level: 'bad', text: `${exceed} point(s) on the estimated strain path are above the forming-limit curve — risk of splitting.` });
    if (util > 1) warnings.push({ level: 'bad', text: `Punch force ${U.fmt(Fmax, 0)} kN exceeds press capacity ${U.fmt(p.press, 0)} kN.` });
    if (tMin / t0 < 0.8) warnings.push({ level: 'warn', text: `Estimated minimum wall thickness is ${U.fmt(100 * tMin / t0, 0)}% of the sheet — watch for thinning near the punch corner.` });
    if (T > mat.Tmax) warnings.push({ level: 'warn', text: `Temperature ${T} °C is above the indicative range for ${mat.name}.` });
    if (!warnings.length) warnings.push({ level: 'ok', text: 'Draw ratio, strain path and punch load look feasible for a single draw.' });

    const summary = [
      { k: 'Blank diameter', v: `Ø${U.fmt(Dblank, 1)} mm (incl. ${U.fmt(trim, 1)} mm trim)` },
      { k: 'Blank area', v: `${U.fmt(area / 100, 0)} cm²` },
      { k: 'Draw ratio β', v: U.fmt(beta, 2), cls: beta > drawLimit ? 'bad' : 'good' },
      { k: 'Single-draw limit', v: U.fmt(drawLimit, 2) },
      { k: 'Draws required', v: String(nDraws) },
      { k: 'Wall thickness range', v: `${U.fmt(tMin, 2)} – ${U.fmt(tMax, 2)} mm` },
      { k: 'Min thinning', v: `${U.fmt(100 * (1 - tMin / t0), 0)} %` },
      { k: 'Drawing stress', v: `${U.fmt(sigmaDraw, 0)} MPa` },
      { k: 'Punch force', v: `${U.fmt(Fmax, 0)} kN`, cls: util > 1 ? 'bad' : 'good' },
      { k: 'Press utilisation', v: `${U.fmt(util * 100, 0)} %` },
      { k: 'Blank holder force', v: `${U.fmt(bhfN / 1000, 1)} kN` },
      { k: 'FLC₀ (true strain)', v: U.fmt(flc0, 2) },
      { k: 'Material', v: mat.name },
    ];

    const chart = {
      title: 'Estimated wall thickness', xLabel: 'Distance along profile (mm)', yLabel: 't / t₀',
      x: Array.from(s), y: Array.from(fThick), y2: null,
    };

    return {
      kind: 'draw', family: 'sheet',
      title: 'Deep drawing — cylindrical cup',
      profile: { r: rf, z: zf, fields: { thick: fThick, eth: fEth, e1: fE1, e2: fE2 }, s: Array.from(s) },
      fieldDefs: [
        { key: 'thick', label: 'Thickness ratio t/t₀', unit: '', digits: 3 },
        { key: 'eth', label: 'Hoop strain εθ', unit: '', digits: 3 },
        { key: 'e1', label: 'Major surface strain ε₁', unit: '', digits: 3 },
      ],
      frames: null,
      summary, warnings, chart,
      table: nDraws > 1 ? stageTable : null,
      fld: { curve: flcPts, points: fldPoints, flc0 },
      dieSpec: { type: 'draw', Rb, D, H, t0 },
      cameraHint: { maxR: Math.max(Rb, rm) * 1.15, maxZ: Math.max(zTop, 2 * t0) * 1.2 },
      meta: { process: 'Sheet drawing', machine: 'Press', unit: 'kN' },
      chartNote: 'Empirical thickness distribution along the cup profile (bottom → rim).',
      note: 'Blank and thickness figures are estimates from a geometric drawing model; verify with a try-out.',
    };
  }

  /* =====================================================================
   *  Backward extrusion (hollow cup by impact extrusion)
   * ===================================================================== */
  const backwardParams = [
    { group: 'Tooling', key: 'd0', label: 'Container bore', type: 'number', unit: 'mm', min: 6, max: 600, step: 1, def: 40 },
    { key: 'dp', label: 'Punch diameter', type: 'number', unit: 'mm', min: 2, max: 580, step: 0.5, def: 20 },
    { group: 'Billet', key: 'billet', label: 'Billet height', type: 'number', unit: 'mm', min: 5, max: 600, step: 1, def: 40 },
    { key: 'penetration', label: 'Punch penetration', type: 'number', unit: '% of height', min: 10, max: 80, step: 1, def: 55 },
    { key: 'temp', label: 'Billet temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 20 },
    { group: 'Process', key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.10 },
    { key: 'speed', label: 'Punch speed', type: 'number', unit: 'mm/s', min: 0.1, max: 1000, step: 1, def: 15 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 50, def: 5000 },
    { group: 'Mesh / output', key: 'nr', label: 'Radial nodes', type: 'number', unit: '', min: 5, max: 31, step: 2, def: 13 },
    { key: 'nz', label: 'Axial nodes', type: 'number', unit: '', min: 5, max: 41, step: 2, def: 17 },
    { key: 'frames', label: 'Frames', type: 'number', unit: '', min: 10, max: 120, step: 1, def: 44 },
  ];

  function runBackward(p, mat) {
    let d0 = +p.d0, dp = +p.dp;
    if (!(d0 > 0)) d0 = 40;
    if (!(dp > 0) || dp >= d0) dp = d0 * 0.5;
    const R0 = d0 / 2, Rp = dp / 2, H = Math.max(5, +p.billet);
    const penFrac = U.clamp(+p.penetration, 10, 80) / 100;
    const v = Math.max(0.01, +p.speed), m = U.clamp(+p.friction, 0, 1), T = +p.temp;
    const nr = Math.max(5, Math.round(+p.nr)), nz = Math.max(5, Math.round(+p.nz));
    const N = Math.max(10, Math.round(+p.frames));
    const rho = mat.rho, cp = mat.cp, eta = 0.9;

    const A0 = Math.PI * R0 * R0;
    const Aann = Math.PI * (R0 * R0 - Rp * Rp);
    const epsWall = Math.log(A0 / Math.max(1e-9, Aann));
    const edot = 2 * v / Math.max(1, dp);
    const sigMean = MAT.meanFlow(mat, epsWall, edot, T);
    const epsRed = 0.8 * epsWall;
    const frictionTerm = 2 * m * (penFrac * H) / Math.max(1, dp);
    const pFull = sigMean * (epsWall + epsRed + frictionTerm);
    const punchArea = Math.PI * Rp * Rp;
    const sMax = penFrac * H;

    const frames = [];
    let energy = 0, maxLoad = 0, maxStrain = 0, maxTemp = T;

    for (let k = 0; k <= N; k++) {
      const f = k / N;
      const s = sMax * f;
      const b = Math.max(0.03 * H, H - s);
      const Htot = Math.max(b + 1e-3, (R0 * R0 * H - b * Rp * Rp) / Math.max(1e-9, (R0 * R0 - Rp * Rp)));
      const wallH = Math.max(0, Htot - b);
      const ramp = U.smoothstep(0, 0.18, f);
      const pAvg = pFull * (0.25 + 0.75 * ramp);
      const F = pAvg * punchArea;
      const stroke = s;
      if (k > 0) {
        const prev = frames[frames.length - 1];
        energy += 0.5 * (prev.load + F / 1000) * 1000 * (stroke - prev.stroke) / 1000;
      }
      maxLoad = Math.max(maxLoad, F / 1000);

      const epsNow = epsWall * f;
      const dTemp = eta * sigMean * 1e6 * Math.max(0, epsNow) / (rho * cp);
      maxTemp = Math.max(maxTemp, T + dTemp);

      const rr = new Float32Array(nr * nz), zz = new Float32Array(nr * nz);
      const st = new Float32Array(nr * nz), tp = new Float32Array(nr * nz);
      for (let j = 0; j < nz; j++) {
        const z = H * j / (nz - 1);
        for (let i = 0; i < nr; i++) {
          const r = R0 * i / (nr - 1);
          const id = j * nr + i;
          let rp, zp, eps;
          if (z <= b) {
            rp = r; zp = z; eps = epsNow * 0.2;
          } else {
            const tt = (z - b) / Math.max(1e-9, H - b);
            zp = b + tt * wallH;
            rp = Rp + (r / Math.max(1e-9, R0)) * (R0 - Rp);
            eps = epsNow * (0.35 + 0.65 * tt);
          }
          rr[id] = rp; zz[id] = zp; st[id] = eps;
          tp[id] = T + dTemp * (eps / Math.max(1e-9, epsWall));
          if (eps > maxStrain) maxStrain = eps;
        }
      }

      frames.push({
        stroke, load: F / 1000, pressure: pAvg, b, Htot, wallH, eps: epsNow,
        temp0: T, dtemp: dTemp, epsWall,
        r: rr, z: zz, fields: { strain: st, temp: tp },
      });
    }

    const last = frames[frames.length - 1];
    const wallThk = R0 - Rp;
    const warnings = [];
    if (maxLoad > p.press) warnings.push({ level: 'bad', text: `Peak punch load ${U.fmt(maxLoad, 0)} kN exceeds press capacity ${U.fmt(p.press, 0)} kN.` });
    if (wallThk < 0.12 * d0) warnings.push({ level: 'warn', text: `Wall thickness ${U.fmt(wallThk, 1)} mm is thin for a Ø${U.fmt(d0, 0)} container; buckling or punch deflection is likely.` });
    if (epsWall > 2.0) warnings.push({ level: 'warn', text: `Extrusion strain ${U.fmt(epsWall, 2)} is very high. Use a larger punch or multiple stages.` });
    if (T > mat.Tmax) warnings.push({ level: 'warn', text: `Temperature ${T} °C is above the indicative range for ${mat.name} (${mat.Tmax} °C).` });
    if (maxTemp - T > 150) warnings.push({ level: 'warn', text: `Adiabatic heating estimate reaches ${U.fmt(maxTemp, 0)} °C. Real temperature will be lower (no die chilling).` });
    if (!warnings.length) warnings.push({ level: 'ok', text: 'Punch load and wall thickness are within the indicative limits used by this model.' });

    const summary = [
      { k: 'Container bore', v: `Ø${U.fmt(d0, 1)} mm` },
      { k: 'Punch diameter', v: `Ø${U.fmt(dp, 1)} mm` },
      { k: 'Cup wall thickness', v: `${U.fmt(wallThk, 1)} mm` },
      { k: 'Billet', v: `Ø${U.fmt(d0, 1)} × ${U.fmt(H, 1)} mm` },
      { k: 'Punch penetration', v: `${U.fmt(sMax, 1)} mm (${U.fmt(penFrac * 100, 0)} %)` },
      { k: 'Final cup height', v: `${U.fmt(last.Htot, 1)} mm` },
      { k: 'Base thickness', v: `${U.fmt(last.b, 1)} mm` },
      { k: 'Extrusion strain', v: U.fmt(epsWall, 2) },
      { k: 'Mean punch pressure', v: `${U.fmt(last.pressure, 0)} MPa` },
      { k: 'Peak punch load', v: `${U.fmt(maxLoad, 0)} kN`, cls: maxLoad > p.press ? 'bad' : 'good' },
      { k: 'Forming energy', v: `${U.fmt(energy / 1000, 1)} kJ` },
      { k: 'Max effective strain', v: U.fmt(maxStrain, 2) },
      { k: 'Max temperature', v: `${U.fmt(maxTemp, 0)} °C` },
      { k: 'Material', v: mat.name },
    ];

    // profile length expected by the viewer (see frameProfile)
    const nB = 6, nW = 8;
    const profileLen = 3 * nB + 4 + 2 * nW;

    return {
      kind: 'backward', family: 'bulk',
      title: 'Backward extrusion',
      nr, nz, profileLen,
      frames, fieldDefs: [
        { key: 'strain', label: 'Effective strain', unit: '', digits: 2 },
        { key: 'temp', label: 'Temperature', unit: '°C', digits: 0 },
      ],
      summary, warnings,
      chart: {
        title: 'Punch load vs stroke', xLabel: 'Stroke (mm)', yLabel: 'Punch load (kN)',
        x: frames.map((f) => f.stroke), y: frames.map((f) => f.load), y2: frames.map((f) => f.pressure), y2Label: 'Punch pressure (MPa)',
      },
      dieSpec: { type: 'backward', R0, Rp, H, pen: sMax },
      cameraHint: { maxR: R0 * 1.25, maxZ: Math.max(H, last.Htot) * 1.12, minZ: -H * 0.06 },
      meta: { process: 'Backward extrusion', machine: 'Press', unit: 'kN' },
      chartNote: 'Orange = punch load; dashed blue = mean punch pressure.',
    };
  }

  /* =====================================================================
   *  Closed-die forging (impression die with flash)
   * ===================================================================== */
  const closedieParams = [
    { group: 'Billet', key: 'd0', label: 'Billet diameter', type: 'number', unit: 'mm', min: 4, max: 600, step: 1, def: 44 },
    { key: 'h0', label: 'Billet height', type: 'number', unit: 'mm', min: 4, max: 800, step: 1, def: 60 },
    { group: 'Die cavity', key: 'dd', label: 'Cavity diameter (parting line)', type: 'number', unit: 'mm', min: 6, max: 800, step: 1, def: 70 },
    { key: 'hf', label: 'Cavity height (final)', type: 'number', unit: 'mm', min: 2, max: 600, step: 0.5, def: 22 },
    { key: 'land', label: 'Flash land width', type: 'number', unit: 'mm', min: 0.5, max: 80, step: 0.5, def: 8 },
    { key: 'flash', label: 'Flash thickness', type: 'number', unit: 'mm', min: 0.3, max: 20, step: 0.1, def: 1.4 },
    { group: 'Process', key: 'temp', label: 'Billet temperature', type: 'number', unit: '°C', min: 0, max: 1300, step: 5, def: 20 },
    { key: 'friction', label: 'Friction factor m', type: 'number', unit: '0…1', min: 0, max: 1, step: 0.01, def: 0.25 },
    { key: 'speed', label: 'Ram speed', type: 'number', unit: 'mm/s', min: 0.1, max: 1000, step: 1, def: 10 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 50, def: 8000 },
    { group: 'Mesh / output', key: 'nr', label: 'Radial nodes', type: 'number', unit: '', min: 5, max: 31, step: 2, def: 15 },
    { key: 'nz', label: 'Axial nodes', type: 'number', unit: '', min: 5, max: 41, step: 2, def: 21 },
    { key: 'frames', label: 'Frames', type: 'number', unit: '', min: 10, max: 120, step: 1, def: 48 },
  ];

  function runClosedie(p, mat) {
    let d0 = +p.d0, h0 = +p.h0;
    if (!(d0 > 0)) d0 = 44;
    if (!(h0 > 0)) h0 = 60;
    const R0 = d0 / 2;
    let Rd = +p.dd / 2;
    if (!(Rd > 0)) Rd = R0 * 1.5;
    const Hf = Math.max(1, +p.hf);
    const bLand = Math.max(0.5, +p.land), tf = Math.max(0.3, +p.flash);
    const v = Math.max(0.01, +p.speed), m = U.clamp(+p.friction, 0, 1), T = +p.temp;
    const nr = Math.max(5, Math.round(+p.nr)), nz = Math.max(5, Math.round(+p.nz));
    const N = Math.max(10, Math.round(+p.frames));
    const rho = mat.rho, cp = mat.cp, eta = 0.9;

    const V0 = Math.PI * R0 * R0 * h0;
    const Rf = Math.sqrt(V0 / (Math.PI * Hf));
    const epsF = Math.log(Math.max(1.0001, h0 / Hf));
    const edot = 2 * v / Math.max(1, h0);
    const fill = U.clamp((Rf * Rf) / (Rd * Rd), 0, 1);
    const flashVol = Math.max(0, V0 - Math.PI * Rd * Rd * Hf);

    const frames = [];
    let energy = 0, maxLoad = 0, maxTemp = T;

    for (let k = 0; k <= N; k++) {
      const f = k / N;
      const h = h0 * Math.pow(Math.max(1e-6, Hf / h0), f);
      const Rv = Math.min(Math.sqrt(V0 / (Math.PI * Math.max(1e-6, h))), Rd * 1.02);
      const sig = MAT.meanFlow(mat, epsF * f, edot, T);
      const pC = sig * (1 + 2 * m * Rv / (3 * SQ3 * Math.max(1, h)));
      const fillFrac = U.clamp(Rv / Math.max(1e-9, Rd), 0, 1);
      const flashFactor = U.smoothstep(0.82, 1.0, fillFrac);
      const pFlash = sig * (1 + 0.5 * bLand / tf);
      const Aflash = 2 * Math.PI * Rd * bLand;
      const ramp = U.smoothstep(0, 0.14, f);
      const F = (pC * Math.PI * Rd * Rd + pFlash * Aflash * flashFactor) * (0.35 + 0.65 * ramp);
      const stroke = h0 - h;
      if (k > 0) {
        const prev = frames[frames.length - 1];
        energy += 0.5 * (prev.load + F / 1000) * 1000 * (stroke - prev.stroke) / 1000;
      }
      maxLoad = Math.max(maxLoad, F / 1000);

      const epsNow = epsF * f;
      const dTemp = eta * sig * 1e6 * Math.max(0, epsNow) / (rho * cp);
      maxTemp = Math.max(maxTemp, T + dTemp);

      const rr = new Float32Array(nr * nz), zz = new Float32Array(nr * nz);
      const st = new Float32Array(nr * nz), tp = new Float32Array(nr * nz);
      const scaleR = Rv / Math.max(1e-9, R0);
      const scaleZ = h / Math.max(1e-9, h0);
      for (let j = 0; j < nz; j++) {
        const z = h0 * j / (nz - 1);
        for (let i = 0; i < nr; i++) {
          const r = R0 * i / (nr - 1);
          const id = j * nr + i;
          rr[id] = r * scaleR; zz[id] = z * scaleZ;
          st[id] = epsNow * (0.85 + 0.3 * (r / Math.max(1e-9, R0)));
          tp[id] = T + dTemp * (0.85 + 0.3 * (r / Math.max(1e-9, R0)));
        }
      }

      frames.push({ stroke, load: F / 1000, pressure: pC, r: rr, z: zz, fields: { strain: st, temp: tp } });
    }

    const last = frames[frames.length - 1];
    const warnings = [];
    if (fill < 0.985) warnings.push({ level: 'bad', text: `Die fill is only ${U.fmt(fill * 100, 0)} %. Add billet volume or reduce the cavity height — the die will not fill completely.` });
    if (flashVol > 0.22 * V0) warnings.push({ level: 'warn', text: `Estimated flash volume is ${U.fmt(flashVol / 1000, 1)} cm³ (${U.fmt(100 * flashVol / V0, 0)} % of the billet). Reduce billet volume to save material.` });
    if (maxLoad > p.press) warnings.push({ level: 'bad', text: `Peak forging load ${U.fmt(maxLoad, 0)} kN exceeds press capacity ${U.fmt(p.press, 0)} kN.` });
    if (T > mat.Tmax) warnings.push({ level: 'warn', text: `Temperature ${T} °C is above the indicative range for ${mat.name} (${mat.Tmax} °C).` });
    if (!warnings.length) warnings.push({ level: 'ok', text: 'Die fill, flash and peak load look reasonable for a single blow.' });

    const summary = [
      { k: 'Billet', v: `Ø${U.fmt(d0, 1)} × ${U.fmt(h0, 1)} mm` },
      { k: 'Billet volume', v: `${U.fmt(V0 / 1000, 1)} cm³` },
      { k: 'Cavity diameter', v: `Ø${U.fmt(2 * Rd, 1)} mm` },
      { k: 'Cavity height', v: `${U.fmt(Hf, 1)} mm` },
      { k: 'Die fill', v: `${U.fmt(fill * 100, 0)} %`, cls: fill < 0.985 ? 'bad' : 'good' },
      { k: 'Flash land / thickness', v: `${U.fmt(bLand, 1)} / ${U.fmt(tf, 1)} mm` },
      { k: 'Flash volume', v: `${U.fmt(flashVol / 1000, 1)} cm³` },
      { k: 'True strain', v: U.fmt(epsF, 2) },
      { k: 'Mean die pressure', v: `${U.fmt(last.pressure, 0)} MPa` },
      { k: 'Peak forging load', v: `${U.fmt(maxLoad, 0)} kN`, cls: maxLoad > p.press ? 'bad' : 'good' },
      { k: 'Forming energy', v: `${U.fmt(energy / 1000, 1)} kJ` },
      { k: 'Max temperature', v: `${U.fmt(maxTemp, 0)} °C` },
      { k: 'Material', v: mat.name },
    ];

    return {
      kind: 'closedie', family: 'bulk',
      title: 'Closed-die forging',
      nr, nz,
      frames, fieldDefs: [
        { key: 'strain', label: 'Effective strain', unit: '', digits: 2 },
        { key: 'temp', label: 'Temperature', unit: '°C', digits: 0 },
      ],
      summary, warnings,
      chart: {
        title: 'Forging load vs stroke', xLabel: 'Stroke (mm)', yLabel: 'Ram load (kN)',
        x: frames.map((f) => f.stroke), y: frames.map((f) => f.load), y2: frames.map((f) => f.pressure), y2Label: 'Die pressure (MPa)',
      },
      dieSpec: { type: 'closedie', R: Rd, R0, H: Hf },
      cameraHint: { maxR: Math.max(Rd, Rf) * 1.25, maxZ: h0 * 1.05, minZ: 0 },
      meta: { process: 'Closed-die forging', machine: 'Press', unit: 'kN' },
      chartNote: 'Orange = ram load; dashed blue = mean die pressure.',
    };
  }

  /* =====================================================================
   *  Sheet: V-bending / air bending with springback
   * ===================================================================== */
  const bendParams = [
    { group: 'Sheet', key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 8, step: 0.05, def: 2 },
    { key: 'width', label: 'Bend length (width)', type: 'number', unit: 'mm', min: 5, max: 3000, step: 5, def: 120 },
    { key: 'angle', label: 'Bend angle', type: 'number', unit: '°', min: 1, max: 170, step: 1, def: 90 },
    { key: 'ri', label: 'Inside bend radius', type: 'number', unit: 'mm', min: 0.1, max: 300, step: 0.1, def: 3 },
    { group: 'Tooling', key: 'V', label: 'Die opening V', type: 'number', unit: 'mm', min: 2, max: 500, step: 1, def: 16 },
    { group: 'Process', key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1100, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 10, def: 1000 },
  ];

  function runBend(p, mat) {
    const t0 = Math.max(0.1, +p.t0), w = Math.max(1, +p.width);
    const thDeg = U.clamp(+p.angle, 1, 170), th = U.deg(thDeg);
    const ri = Math.max(0.05, +p.ri), V = Math.max(1, +p.V);
    const T = +p.temp;
    const Rc = ri + t0 / 2;
    const epsBend = Math.log((ri + t0) / Math.max(1e-9, ri + t0 / 2));
    const sigY = MAT.flow(mat, 0.002, 1, T);
    const sigB = MAT.flow(mat, Math.max(0.02, epsBend), 1, T);
    const F = 1.42 * sigB * w * t0 * t0 / V; // N
    const Fmax = F / 1000;

    const spring = thDeg * (sigY / (Math.max(1, mat.E) * 1000)) * (2 * ri / t0 + 1);
    const overbend = thDeg + spring;
    const BA = th * Rc;
    const BD = 2 * (ri + t0) * Math.tan(th / 2) - BA;
    const rMin = t0 * (0.4 + 0.6 / Math.max(0.2, mat.ductility));

    // springback vs R/t curve
    const cx = [], cy = [];
    for (let r = 0.5; r <= 12.01; r += 0.5) {
      cx.push(r);
      cy.push(thDeg * (sigY / (Math.max(1, mat.E) * 1000)) * (2 * r + 1));
    }

    // bent-strip cross-section (centreline) for the 3D view
    const Lf = Math.max(4 * t0, 2 * V);
    const pts = [], vals = [];
    const push = (x, y, v) => { pts.push([x, y]); vals.push(v); };
    push(-Lf, 0, 0);
    push(0, 0, 0);
    const nArc = 24;
    for (let i = 1; i <= nArc; i++) {
      const a = th * i / nArc;
      const v = epsBend * Math.exp(-Math.pow((a - th / 2) / Math.max(1e-6, th / 3), 2));
      push(Rc * Math.sin(a), Rc * (1 - Math.cos(a)), v);
    }
    const endX = Rc * Math.sin(th), endY = Rc * (1 - Math.cos(th));
    push(endX + Lf * Math.cos(th), endY + Lf * Math.sin(th), 0);

    const warnings = [];
    if (ri < rMin) warnings.push({ level: 'bad', text: `Inside radius ${U.fmt(ri, 2)} mm is below the indicative minimum ${U.fmt(rMin, 2)} mm for ${mat.name}. Risk of outer-fibre cracking.` });
    if (V < 2 * t0) warnings.push({ level: 'warn', text: `Die opening V = ${U.fmt(V, 1)} mm is less than 2 × thickness. Air bending needs a wider V.` });
    if (Fmax > p.press) warnings.push({ level: 'bad', text: `Bending force ${U.fmt(Fmax, 0)} kN exceeds press capacity ${U.fmt(p.press, 0)} kN.` });
    if (thDeg > 135) warnings.push({ level: 'warn', text: 'Bend angles above 135° are usually made with a wipe/rotary die, not simple air bending.' });
    if (T > mat.Tmax) warnings.push({ level: 'warn', text: `Temperature ${T} °C is above the indicative range for ${mat.name}.` });
    if (!warnings.length) warnings.push({ level: 'ok', text: 'Bend radius, die opening and bending force look feasible.' });

    const summary = [
      { k: 'Sheet', v: `${U.fmt(t0, 2)} × ${U.fmt(w, 0)} mm` },
      { k: 'Bend angle', v: `${U.fmt(thDeg, 0)}°` },
      { k: 'Inside radius', v: `${U.fmt(ri, 2)} mm` },
      { k: 'Minimum radius', v: `${U.fmt(rMin, 2)} mm`, cls: ri < rMin ? 'bad' : 'good' },
      { k: 'Outer-fibre strain', v: U.fmt(epsBend, 3) },
      { k: 'Bend allowance', v: `${U.fmt(BA, 2)} mm` },
      { k: 'Bend deduction', v: `${U.fmt(BD, 2)} mm` },
      { k: 'Die opening V', v: `${U.fmt(V, 1)} mm` },
      { k: 'Bending force', v: `${U.fmt(Fmax, 0)} kN`, cls: Fmax > p.press ? 'bad' : 'good' },
      { k: 'Springback', v: `${U.fmt(spring, 2)}°` },
      { k: 'Overbend to target', v: `${U.fmt(overbend, 1)}°` },
      { k: 'Material', v: mat.name },
    ];

    return {
      kind: 'bend', family: 'sheet',
      title: 'Sheet bending (air bend)',
      fieldDefs: [{ key: 'strain', label: 'Outer-fibre strain', unit: '', digits: 3 }],
      frames: null,
      diagram: { pts, thick: t0, width: w, fields: { strain: Float32Array.from(vals) } },
      summary, warnings,
      chart: { title: 'Springback vs R/t', xLabel: 'R / t', yLabel: 'Springback (°)', x: cx, y: cy, y2: null },
      dieSpec: { type: 'none' },
      meta: { process: 'Sheet bending', machine: 'Press brake', unit: 'kN' },
      chartNote: 'Springback grows with the radius-to-thickness ratio; overbend by this amount to hit the target angle.',
    };
  }

  /* =====================================================================
   *  Sheet: blanking / piercing
   * ===================================================================== */
  const blankParams = [
    { group: 'Part', key: 'shape', label: 'Blank shape', type: 'select', options: ['circle', 'rectangle'], def: 'circle' },
    { key: 'dia', label: 'Diameter', type: 'number', unit: 'mm', min: 2, max: 3000, step: 1, def: 100 },
    { key: 'w', label: 'Rectangle width', type: 'number', unit: 'mm', min: 2, max: 3000, step: 1, def: 200 },
    { key: 'h', label: 'Rectangle height', type: 'number', unit: 'mm', min: 2, max: 3000, step: 1, def: 120 },
    { group: 'Sheet', key: 't0', label: 'Sheet thickness', type: 'number', unit: 'mm', min: 0.2, max: 12, step: 0.05, def: 2 },
    { group: 'Process', key: 'clearance', label: 'Radial clearance', type: 'number', unit: '% of t', min: 0, max: 30, step: 0.5, def: 6 },
    { key: 'temp', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 1100, step: 5, def: 20 },
    { group: 'Machine', key: 'press', label: 'Press capacity', type: 'number', unit: 'kN', min: 0, max: 200000, step: 10, def: 2500 },
  ];

  function runBlank(p, mat) {
    const shape = p.shape === 'rectangle' ? 'rectangle' : 'circle';
    const t0 = Math.max(0.1, +p.t0), T = +p.temp;
    const w = Math.max(2, +p.w), h = Math.max(2, +p.h), dia = Math.max(2, +p.dia);
    let perim, area;
    if (shape === 'circle') { perim = Math.PI * dia; area = Math.PI * dia * dia / 4; }
    else { perim = 2 * (w + h); area = w * h; }
    const Req = Math.sqrt(area / Math.PI);
    const cpc = U.clamp(+p.clearance, 0, 30) / 100;
    const c = cpc * t0;
    const sig = MAT.flow(mat, 0.15, 1, T);
    const tau = 0.8 * sig;
    const F = perim * t0 * tau; // N
    const Fmax = F / 1000;
    const strip = 0.08 * F;
    const energyJ = F * (0.35 * t0) / 1000;
    const cRec = t0 * (0.04 + 0.00015 * sig);
    const punchSize = shape === 'circle' ? dia - 2 * c : null;

    // force–stroke curve: ramp to peak, then drop at breakthrough
    const cx = [], cy = [];
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const f = u < 0.6 ? Fmax * (u / 0.6) : Fmax * Math.max(0, 1 - (u - 0.6) / 0.4 * 0.95);
      cx.push(u * 100); cy.push(f);
    }

    const warnings = [];
    if (Math.abs(cpc * 100 - cRec / t0 * 100) > Math.max(3, 0.5 * cRec / t0 * 100)) {
      warnings.push({ level: 'warn', text: `Clearance ${U.fmt(cpc * 100, 1)} % differs from the indicative ${U.fmt(100 * cRec / t0, 1)} % for ${mat.name}. Expect a rougher edge or higher tool wear.` });
    }
    if (Fmax > p.press) warnings.push({ level: 'bad', text: `Cutting force ${U.fmt(Fmax, 0)} kN exceeds press capacity ${U.fmt(p.press, 0)} kN.` });
    if (t0 > 0.12 * Req) warnings.push({ level: 'warn', text: 'Thickness is large relative to the blank size; check punch buckling and die strength.' });
    if (T > mat.Tmax) warnings.push({ level: 'warn', text: `Temperature ${T} °C is above the indicative range for ${mat.name}.` });
    if (!warnings.length) warnings.push({ level: 'ok', text: 'Cutting force and clearance are within the indicative limits used by this model.' });

    const summary = [
      { k: 'Blank', v: shape === 'circle' ? `Ø${U.fmt(dia, 1)} mm` : `${U.fmt(w, 0)} × ${U.fmt(h, 0)} mm` },
      { k: 'Blank area', v: `${U.fmt(area / 100, 1)} cm²` },
      { k: 'Cut perimeter', v: `${U.fmt(perim, 0)} mm` },
      { k: 'Sheet thickness', v: `${U.fmt(t0, 2)} mm` },
      { k: 'Shear strength τ', v: `${U.fmt(tau, 0)} MPa` },
      { k: 'Cutting force', v: `${U.fmt(Fmax, 0)} kN`, cls: Fmax > p.press ? 'bad' : 'good' },
      { k: 'Stripping force', v: `${U.fmt(strip / 1000, 1)} kN` },
      { k: 'Cutting energy', v: `${U.fmt(energyJ, 0)} J` },
      { k: 'Radial clearance', v: `${U.fmt(c, 2)} mm (${U.fmt(cpc * 100, 1)} %)` },
      { k: 'Recommended clearance', v: `${U.fmt(cRec, 2)} mm` },
      { k: 'Die opening', v: shape === 'circle' ? `Ø${U.fmt(dia, 2)} mm` : `${U.fmt(w + 2 * c, 2)} × ${U.fmt(h + 2 * c, 2)} mm` },
      { k: 'Punch size', v: punchSize != null ? `Ø${U.fmt(punchSize, 2)} mm` : `${U.fmt(w - 2 * c, 2)} × ${U.fmt(h - 2 * c, 2)} mm` },
      { k: 'Material', v: mat.name },
    ];

    let visual = null;
    if (shape === 'circle') {
      const nB = 10;
      const rr = new Float32Array(2 * nB + 1), zz = new Float32Array(2 * nB + 1), vv = new Float32Array(2 * nB + 1);
      let id = 0;
      for (let i = 0; i <= nB; i++) { const r = Req * i / nB; rr[id] = r; zz[id] = 0; vv[id] = tau * (0.5 + 0.5 * Math.pow(i / nB, 3)); id++; }
      for (let i = nB - 1; i >= 0; i--) { const r = Req * i / nB; rr[id] = r; zz[id] = t0; vv[id] = tau * (0.5 + 0.5 * Math.pow(i / nB, 3)); id++; }
      visual = {
        profile: { r: rr, z: zz, fields: { shear: vv }, closed: true },
        cameraHint: { maxR: Req * 1.2, maxZ: t0 * 2.5, minZ: -t0 },
        dieSpec: { type: 'blank', shape: 'circle', r: Req, holeR: 0 },
      };
    } else {
      const pts = [], vv = [];
      const nP = 12;
      for (let i = 0; i <= nP; i++) { const x = w * i / nP; pts.push([x, 0]); vv.push(tau * (0.5 + 0.5 * Math.sin(Math.PI * i / nP))); }
      visual = {
        diagram: { pts, thick: t0, width: h, fields: { shear: Float32Array.from(vv) } },
        dieSpec: { type: 'blank', shape: 'rect', w, h },
      };
    }

    return Object.assign({
      kind: 'blank', family: 'sheet',
      title: 'Blanking / piercing',
      fieldDefs: [{ key: 'shear', label: 'Shear stress', unit: 'MPa', digits: 0 }],
      frames: null,
      summary, warnings,
      chart: { title: 'Cutting force vs stroke', xLabel: 'Stroke (% of thickness)', yLabel: 'Force (kN)', x: cx, y: cy, y2: null },
      chartNote: 'Force rises to the shear peak and drops at breakthrough. Energy is the area under the curve.',
      meta: { process: 'Blanking', machine: 'Press', unit: 'kN' },
    }, visual);
  }

  return {
    upset: {
      key: 'upset', label: 'Upsetting / compression', short: 'Upsetting', family: 'bulk',
      desc: 'Open-die compression of a cylindrical billet. Gives die load, contact pressure, effective strain and adiabatic heating.',
      params: upsetParams, run: runUpset,
    },
    extrude: {
      key: 'extrude', label: 'Forward extrusion (conical die)', short: 'Extrusion', family: 'bulk',
      desc: 'Rod extrusion through a conical die. Gives ram load, extrusion pressure, strain and temperature via particle tracking.',
      params: extrudeParams, run: runExtrude,
    },
    backward: {
      key: 'backward', label: 'Backward extrusion (hollow cup)', short: 'Backward extrusion', family: 'bulk',
      desc: 'Impact extrusion of a cup: a punch displaces metal up the annular gap. Gives punch load, cup geometry and strain.',
      params: backwardParams, run: runBackward,
    },
    closedie: {
      key: 'closedie', label: 'Closed-die forging (impression die)', short: 'Closed-die forging', family: 'bulk',
      desc: 'Billet pressed into an impression die with a flash land. Gives die fill, flash volume, forging load and die pressure.',
      params: closedieParams, run: runClosedie,
    },
    draw: {
      key: 'draw', label: 'Deep drawing — cylindrical cup', short: 'Deep drawing', family: 'sheet',
      desc: 'Sheet-metal cup drawing design. Gives blank size, draw ratio, multi-stage schedule, punch force, thickness estimate and FLD check.',
      params: drawParams, run: runDraw,
    },
    bend: {
      key: 'bend', label: 'Sheet bending (air bend)', short: 'Bending', family: 'sheet',
      desc: 'V-die air bending. Gives bend allowance, minimum radius, outer-fibre strain, bending force and springback.',
      params: bendParams, run: runBend,
    },
    blank: {
      key: 'blank', label: 'Blanking / piercing', short: 'Blanking', family: 'sheet',
      desc: 'Shear cutting of a blank from sheet. Gives cutting force, stripping force, clearance and punch/die sizes.',
      params: blankParams, run: runBlank,
    },
  };
})();
