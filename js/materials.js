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

  // Ensure directional Lankford coefficients r0, r45, r90 are populated.
  function anisotropyCoeffs(mat) {
    const r = Math.max(0.1, mat.r != null ? +mat.r : 1.0);
    const r0 = Math.max(0.1, mat.r0 != null ? +mat.r0 : r * 0.94);
    const r45 = Math.max(0.1, mat.r45 != null ? +mat.r45 : r * 0.88);
    const r90 = Math.max(0.1, mat.r90 != null ? +mat.r90 : r * 1.12);
    const rBar = (r0 + 2 * r45 + r90) / 4;
    const dr = (r0 - 2 * r45 + r90) / 2;
    return { r0, r45, r90, rBar, dr };
  }

  // Hill48 quadratic plane-stress parameters (normalized so sigma_0 = 1).
  // Supports 4 input modes: 'r-values', 'stress', 'mixed', 'parameters'.
  function hill48Params(mat) {
    const mode = mat.anisoInputMode || 'r-values';
    const { r0, r45, r90 } = anisotropyCoeffs(mat);
    let F, G, H, N;
    if (mode === 'parameters' && mat.hillF != null && mat.hillG != null && mat.hillH != null && mat.hillN != null) {
      F = Math.max(0.05, +mat.hillF); G = Math.max(0.05, +mat.hillG);
      H = Math.max(0.05, +mat.hillH); N = Math.max(0.05, +mat.hillN);
    } else if (mode === 'stress') {
      const s0 = Math.max(0.2, mat.sig0Ratio != null ? +mat.sig0Ratio : 1.0);
      const s45 = Math.max(0.2, mat.sig45Ratio != null ? +mat.sig45Ratio : 1.02);
      const s90 = Math.max(0.2, mat.sig90Ratio != null ? +mat.sig90Ratio : 1.04);
      const sb = Math.max(0.2, mat.sigBRatio != null ? +mat.sigBRatio : 1.08);
      const a0 = 1 / (s0 * s0), a90 = 1 / (s90 * s90), ab = 1 / (sb * sb), a45 = 1 / (s45 * s45);
      F = 0.5 * (a90 + ab - a0);
      G = 0.5 * (a0 + ab - a90);
      H = 0.5 * (a0 + a90 - ab);
      N = 0.5 * (4 * a45 - ab);
      F = Math.max(0.05, F); G = Math.max(0.05, G); H = Math.max(0.05, H); N = Math.max(0.05, N);
    } else if (mode === 'mixed') {
      const s45 = Math.max(0.2, mat.sig45Ratio != null ? +mat.sig45Ratio : 1.02);
      H = r0 / (1 + r0);
      G = 1 / (1 + r0);
      F = r0 / (r90 * (1 + r0));
      N = 0.5 * (4 / (s45 * s45) - (F + G));
      N = Math.max(0.05, N);
    } else {
      H = r0 / (1 + r0);
      G = 1 / (1 + r0);
      F = r0 / (r90 * (1 + r0));
      N = (r0 + r90) * (1 + 2 * r45) / (2 * r90 * (1 + r0));
    }
    return { F, G, H, N, r0, r45, r90 };
  }

  // Directional r(theta) from Hill48 (theta in degrees from rolling direction).
  function directionalR(mat, thetaDeg) {
    const { F, G, H, N } = hill48Params(mat);
    const th = thetaDeg * Math.PI / 180;
    const c = Math.cos(th), s = Math.sin(th);
    const c2 = c * c, s2 = s * s;
    const num = H + (2 * N - F - G - 4 * H) * s2 * c2;
    const den = F * s2 + G * c2;
    return Math.max(0.05, num / Math.max(1e-6, den));
  }

  // Directional normalized yield stress sigma(theta) / sigma_0 for Hill48 or Barlat-like exponent.
  function directionalYield(mat, thetaDeg) {
    const { F, G, H, N } = hill48Params(mat);
    const th = thetaDeg * Math.PI / 180;
    const c = Math.cos(th), s = Math.sin(th);
    const c2 = c * c, s2 = s * s;
    const q = F * s2 * s2 + G * c2 * c2 + H * (c2 - s2) * (c2 - s2) + 2 * N * s2 * c2;
    const hill = 1 / Math.sqrt(Math.max(1e-6, q));
    if (mat.anisoModel === 'barlat91') {
      // Barlat Yld91-style flattened FCC exponent (m=8) blend for aluminium alloys
      return 1 + 0.72 * (hill - 1);
    }
    return hill;
  }

  // Plane-stress yield locus points [sigma1/sigma0, sigma2/sigma0] in principal stress space.
  function yieldLocus(mat, nPts) {
    const count = nPts || 96;
    const { F, G, H } = hill48Params(mat);
    const isBarlat = mat.anisoModel === 'barlat91';
    const exp = isBarlat ? 8 : 2;
    const pts = [];
    for (let i = 0; i <= count; i++) {
      const a = (i / count) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      let r;
      if (isBarlat) {
        const k1 = Math.pow(Math.abs(c), exp) * (G + H);
        const k2 = Math.pow(Math.abs(s), exp) * (F + H);
        const k3 = Math.pow(Math.abs(c - s), exp) * H;
        const val = (k1 + k2 + k3) / Math.max(1e-6, G + H + H);
        r = Math.pow(Math.max(1e-6, val), -1 / exp);
      } else {
        const q = (G + H) * c * c - 2 * H * c * s + (F + H) * s * s;
        r = 1 / Math.sqrt(Math.max(1e-6, q));
      }
      pts.push([r * c, r * s]);
    }
    return pts;
  }

  // Chemical composition (% wt, indicative handbook ranges) by material key.
  const COMPOSITIONS = {
    aisi1015: { Fe: 99.1, C: 0.15, Mn: 0.45, Si: 0.20 },
    aisi1045: { Fe: 98.5, C: 0.45, Mn: 0.75, Si: 0.25 },
    '42crmo4': { Fe: 97.1, C: 0.42, Cr: 1.05, Mo: 0.22, Mn: 0.75, Si: 0.25 },
    '100cr6': { Fe: 96.8, C: 1.00, Cr: 1.45, Mn: 0.35, Si: 0.25 },
    '20mncr5': { Fe: 97.1, C: 0.20, Mn: 1.25, Cr: 1.15, Si: 0.25 },
    al6061o: { Al: 97.9, Mg: 1.0, Si: 0.6, Cu: 0.28, Cr: 0.2 },
    al6061t6: { Al: 97.9, Mg: 1.0, Si: 0.6, Cu: 0.28, Cr: 0.2 },
    al7075o: { Al: 90.0, Zn: 5.6, Mg: 2.5, Cu: 1.6, Cr: 0.23 },
    cu110: { Cu: 99.9, O: 0.04 },
    ti64hot: { Ti: 90.0, Al: 6.0, V: 4.0 },
    ti64cold: { Ti: 90.0, Al: 6.0, V: 4.0 },
    in718hot: { Ni: 52.5, Cr: 19.0, Fe: 18.5, Nb: 5.1, Mo: 3.0, Ti: 0.9, Al: 0.5 },
    ss304: { Fe: 70.0, Cr: 19.0, Ni: 9.5, Mn: 1.0, Si: 0.4, C: 0.05 },
    ss316l: { Fe: 67.0, Cr: 17.0, Ni: 12.0, Mo: 2.5, Mn: 1.1, C: 0.02 },
  };
  function composition(mat) {
    return (mat && mat.comp) || COMPOSITIONS[mat && mat.key] || { Base: 100 };
  }

  return {
    list: M, byKey, get, flow, meanFlow,
    anisotropyCoeffs, hill48Params, directionalR, directionalYield, yieldLocus, composition,
  };
})();
