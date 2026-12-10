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
    const nDraws = Math.ceil(Math.log(Math.max(beta, 1.0001)) / Math.log(drawLimit));
    const sigmaDraw = Fdraw / (Math.PI * D * t0); // MPa
    const util = Fmax / Math.max(1, +p.press);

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
      kind: 'draw',
      title: 'Deep drawing — cylindrical cup',
      profile: { r: rf, z: zf, fields: { thick: fThick, eth: fEth, e1: fE1, e2: fE2 }, s: Array.from(s) },
      fieldDefs: [
        { key: 'thick', label: 'Thickness ratio t/t₀', unit: '', digits: 3 },
        { key: 'eth', label: 'Hoop strain εθ', unit: '', digits: 3 },
        { key: 'e1', label: 'Major surface strain ε₁', unit: '', digits: 3 },
      ],
      frames: null,
      summary, warnings, chart,
      fld: { curve: flcPts, points: fldPoints, flc0 },
      dieSpec: { type: 'draw', Rb, D, H, t0 },
      cameraHint: { maxR: Math.max(Rb, rm) * 1.15, maxZ: Math.max(zTop, 2 * t0) * 1.2 },
      meta: { process: 'Sheet drawing', machine: 'Press', unit: 'kN' },
    };
  }

  return {
    upset: {
      key: 'upset', label: 'Upsetting / compression', short: 'Upsetting',
      desc: 'Open-die compression of a cylindrical billet. Gives die load, contact pressure, effective strain and adiabatic heating.',
      params: upsetParams, run: runUpset,
    },
    extrude: {
      key: 'extrude', label: 'Forward extrusion (conical die)', short: 'Extrusion',
      desc: 'Rod extrusion through a conical die. Gives ram load, extrusion pressure, strain and temperature via particle tracking.',
      params: extrudeParams, run: runExtrude,
    },
    draw: {
      key: 'draw', label: 'Deep drawing — cylindrical cup', short: 'Deep drawing',
      desc: 'Sheet-metal cup drawing design. Gives blank size, draw ratio, punch force, thickness estimate and FLD check.',
      params: drawParams, run: runDraw,
    },
  };
})();
