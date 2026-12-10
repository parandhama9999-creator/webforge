/* WebForge — material library.
 * Flow stress: Swift-type  σ = K (ε0 + ε)^n · (ε̇/ε̇ref)^m · exp(−β (T − Tref))
 * Values are indicative handbook-level starting points, NOT certified data.
 * Verify against the supplier's flow curves before production use.
 */
'use strict';

FS.materials = (function () {
  const M = [
    {
      key: 'aisi1015', name: 'AISI 1015', group: 'Steel — cold', condition: 'annealed',
      K: 760, n: 0.20, m: 0.010, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0006, T0: 20, Tmax: 300,
      rho: 7870, cp: 486, E: 210, k: 52, r: 1.5, drawLimit: 2.0, ductility: 1.2,
    },
    {
      key: 'aisi1045', name: 'AISI 1045', group: 'Steel — cold', condition: 'normalised',
      K: 1000, n: 0.15, m: 0.012, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0006, T0: 20, Tmax: 300,
      rho: 7850, cp: 486, E: 210, k: 48, r: 1.4, drawLimit: 1.9, ductility: 1.0,
    },
    {
      key: '42crmo4', name: '42CrMo4', group: 'Steel — hot', condition: '1100 °C',
      K: 190, n: 0.18, m: 0.12, eps0: 0.001, epsRef: 1,
      Tref: 1100, beta: 0.0015, T0: 1150, Tmax: 1250,
      rho: 7850, cp: 600, E: 210, k: 38, r: 1.0, drawLimit: 2.0, ductility: 3.5,
    },
    {
      key: '100cr6', name: '100Cr6', group: 'Steel — hot', condition: '1100 °C',
      K: 210, n: 0.16, m: 0.10, eps0: 0.001, epsRef: 1,
      Tref: 1100, beta: 0.0015, T0: 1150, Tmax: 1230,
      rho: 7810, cp: 590, E: 210, k: 40, r: 1.0, drawLimit: 1.9, ductility: 3.0,
    },
    {
      key: '20mncr5', name: '20MnCr5', group: 'Steel — hot', condition: '1150 °C',
      K: 180, n: 0.17, m: 0.11, eps0: 0.001, epsRef: 1,
      Tref: 1150, beta: 0.0015, T0: 1180, Tmax: 1250,
      rho: 7850, cp: 600, E: 210, k: 39, r: 1.0, drawLimit: 2.0, ductility: 3.5,
    },
    {
      key: 'al6061o', name: 'Al 6061-O', group: 'Aluminium', condition: 'annealed',
      K: 210, n: 0.21, m: 0.005, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0010, T0: 20, Tmax: 250,
      rho: 2700, cp: 896, E: 70, k: 167, r: 0.65, drawLimit: 1.9, ductility: 1.6,
    },
    {
      key: 'al6061t6', name: 'Al 6061-T6', group: 'Aluminium', condition: 'aged',
      K: 430, n: 0.07, m: 0.005, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0010, T0: 20, Tmax: 200,
      rho: 2700, cp: 896, E: 70, k: 167, r: 0.65, drawLimit: 1.6, ductility: 0.8,
    },
    {
      key: 'al7075o', name: 'Al 7075-O', group: 'Aluminium', condition: 'annealed',
      K: 300, n: 0.17, m: 0.005, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0010, T0: 20, Tmax: 220,
      rho: 2810, cp: 960, E: 70, k: 130, r: 0.70, drawLimit: 1.8, ductility: 1.4,
    },
    {
      key: 'cu110', name: 'Cu C11000', group: 'Copper', condition: 'annealed',
      K: 450, n: 0.33, m: 0.010, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0008, T0: 20, Tmax: 300,
      rho: 8940, cp: 385, E: 120, k: 391, r: 0.90, drawLimit: 2.1, ductility: 2.0,
    },
    {
      key: 'ti64hot', name: 'Ti-6Al-4V (hot)', group: 'Titanium', condition: '950 °C',
      K: 150, n: 0.13, m: 0.16, eps0: 0.001, epsRef: 1,
      Tref: 950, beta: 0.0020, T0: 950, Tmax: 1050,
      rho: 4430, cp: 560, E: 110, k: 21, r: 1.0, drawLimit: 1.7, ductility: 2.2,
    },
    {
      key: 'ti64cold', name: 'Ti-6Al-4V (cold)', group: 'Titanium', condition: 'annealed',
      K: 1400, n: 0.05, m: 0.010, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0010, T0: 20, Tmax: 300,
      rho: 4430, cp: 560, E: 110, k: 21, r: 1.0, drawLimit: 1.5, ductility: 0.7,
    },
    {
      key: 'in718hot', name: 'Inconel 718 (hot)', group: 'Nickel', condition: '1000 °C',
      K: 300, n: 0.16, m: 0.13, eps0: 0.001, epsRef: 1,
      Tref: 1000, beta: 0.0020, T0: 1000, Tmax: 1120,
      rho: 8190, cp: 435, E: 200, k: 30, r: 1.0, drawLimit: 1.7, ductility: 2.0,
    },
    {
      key: 'ss304', name: 'AISI 304', group: 'Stainless — cold', condition: 'annealed',
      K: 1300, n: 0.30, m: 0.020, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0008, T0: 20, Tmax: 400,
      rho: 8000, cp: 500, E: 200, k: 16, r: 1.0, drawLimit: 1.9, ductility: 1.5,
    },
    {
      key: 'ss316l', name: 'AISI 316L', group: 'Stainless — cold', condition: 'annealed',
      K: 1200, n: 0.28, m: 0.020, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.0008, T0: 20, Tmax: 400,
      rho: 8000, cp: 500, E: 200, k: 16, r: 1.0, drawLimit: 1.9, ductility: 1.6,
    },
    {
      key: 'custom', name: 'Custom material…', group: 'Custom', condition: 'user',
      K: 800, n: 0.18, m: 0.01, eps0: 0.002, epsRef: 1,
      Tref: 20, beta: 0.001, T0: 20, Tmax: 400,
      rho: 7850, cp: 490, E: 210, k: 40, r: 1.0, drawLimit: 2.0, ductility: 1.0,
      custom: true,
    },
  ];

  const byKey = {};
  M.forEach((m) => { byKey[m.key] = m; });

  function get(key) { return byKey[key] || M[0]; }

  // Flow stress in MPa. eps = true strain, epsDot = 1/s, T = °C.
  function flow(mat, eps, epsDot, T) {
    const e = Math.max(0, eps);
    const ed = Math.max(1e-6, epsDot || 1);
    const e0 = mat.eps0 || 0;
    let s = mat.K * Math.pow(e0 + e, mat.n);
    if (mat.m) s *= Math.pow(ed / (mat.epsRef || 1), mat.m);
    if (mat.beta && T != null) s *= Math.exp(-mat.beta * (T - (mat.Tref != null ? mat.Tref : 20)));
    return Math.max(1, s);
  }

  // Mean flow stress over 0..eps (used by load estimates).
  function meanFlow(mat, eps, epsDot, T) {
    if (eps <= 0) return flow(mat, 0, epsDot, T);
    const N = 24;
    let s = 0;
    for (let i = 0; i < N; i++) s += flow(mat, eps * (i + 0.5) / N, epsDot, T);
    return s / N;
  }

  return { list: M, byKey, get, flow, meanFlow };
})();
