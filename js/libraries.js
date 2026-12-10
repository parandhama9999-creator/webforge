/* WebForge — Engineering libraries, contact table, die springs, model check,
 * safe formula evaluator, stage-chain transfer, and UNV/HTML exporters.
 */
'use strict';

FS.libraries = (function () {
  const U = FS.util;

  /* ---------------- Machine / Press Catalog ---------------- */
  const machines = [
    { key: 'hyd_2500', name: 'Hydraulic Press 2500 kN', type: 'Hydraulic', capacity: 2500, speed: 12, energy: 120, desc: 'Precision hydraulic forging/drawing press' },
    { key: 'hyd_8000', name: 'Hydraulic Press 8000 kN', type: 'Hydraulic', capacity: 8000, speed: 20, energy: 450, desc: 'Heavy-duty hydraulic forging press' },
    { key: 'hyd_25000', name: 'Hydraulic Press 25000 kN', type: 'Hydraulic', capacity: 25000, speed: 15, energy: 1400, desc: 'Large closed-die / open-die hydraulic press' },
    { key: 'mech_1600', name: 'Crank Press 1600 kN', type: 'Mechanical', capacity: 1600, speed: 65, energy: 85, desc: 'High-rate mechanical crank press' },
    { key: 'mech_6300', name: 'Crank Press 6300 kN', type: 'Mechanical', capacity: 6300, speed: 90, energy: 320, desc: 'Hot forging mechanical press' },
    { key: 'screw_10000', name: 'Screw Press 10000 kN', type: 'Screw', capacity: 10000, speed: 140, energy: 220, desc: 'Energy-controlled friction/servo screw press' },
    { key: 'ring_4000', name: 'Radial-Axial Ring Mill 4000 kN', type: 'Ring Mill', capacity: 4000, speed: 35, energy: 300, desc: 'Radial-axial ring rolling machine' },
    { key: 'hydro_15000', name: 'Hydroforming Press 15000 kN', type: 'Hydroform', capacity: 15000, speed: 18, energy: 600, desc: 'High-pressure tube/sheet hydroforming press' },
    { key: 'fine_4000', name: 'Fine-Blanking Press 4000 kN', type: 'Triple-Action', capacity: 4000, speed: 25, energy: 160, desc: 'Triple-action V-ring & counter-punch press' },
    { key: 'brake_1250', name: 'Servo Press Brake 1250 kN', type: 'Press Brake', capacity: 1250, speed: 15, energy: 60, desc: 'CNC sheet air-bending brake' },
  ];

  /* ---------------- Lubricant / Friction Presets ---------------- */
  const frictionPresets = [
    { key: 'cold_phos', name: 'Phosphate + Soap (Cold Steel)', m: 0.08, mu: 0.05, tempRange: '20–150 °C', desc: 'Low-friction conversion coat for cold extrusion/forging' },
    { key: 'hot_graphite', name: 'Graphite-Water (Hot Forging)', m: 0.22, mu: 0.14, tempRange: '850–1250 °C', desc: 'Standard water-graphite die spray' },
    { key: 'warm_mos2', name: 'MoS₂ Suspension (Warm)', m: 0.15, mu: 0.09, tempRange: '200–750 °C', desc: 'Molybdenum disulfide warm-forming lubricant' },
    { key: 'sheet_oil', name: 'Mineral Drawing Oil (Sheet)', m: 0.10, mu: 0.06, tempRange: '20–100 °C', desc: 'Deep drawing & stamping mineral oil' },
    { key: 'al_emulsion', name: 'Synthetic Emulsion (Al)', m: 0.12, mu: 0.07, tempRange: '20–200 °C', desc: 'Non-staining emulsion for aluminium forming' },
    { key: 'dry', name: 'Dry / Unlubricated', m: 0.45, mu: 0.30, tempRange: 'All', desc: 'High friction / dry contact baseline' },
  ];

  /* ---------------- Die Springs Catalog ---------------- */
  const dieSprings = [
    { key: 'iso_green', name: 'ISO Light (Green)', type: 'Preloaded', stiffness: 45, preload: 1.5, displacement: 0, maxStroke: 28, dir: '-Z', relativeTo: 'Ground' },
    { key: 'iso_blue', name: 'ISO Medium (Blue)', type: 'Preloaded', stiffness: 95, preload: 3.0, displacement: 0, maxStroke: 24, dir: '-Z', relativeTo: 'Ground' },
    { key: 'iso_red', name: 'ISO Heavy (Red)', type: 'Preloaded', stiffness: 185, preload: 6.0, displacement: 0, maxStroke: 20, dir: '-Z', relativeTo: 'Ground' },
    { key: 'iso_yellow', name: 'ISO Extra-Heavy (Yellow)', type: 'Released', stiffness: 320, preload: 10.0, displacement: 2.0, maxStroke: 16, dir: '-Z', relativeTo: 'LowerDie' },
    { key: 'gas_15', name: 'Nitrogen Gas Spring 15 kN', type: 'Nitrogen Gas', stiffness: 120, preload: 15.0, displacement: 0, maxStroke: 50, dir: '-Z', relativeTo: 'Ground' },
    { key: 'gas_50', name: 'Nitrogen Gas Spring 50 kN', type: 'Nitrogen Gas', stiffness: 280, preload: 50.0, displacement: 0, maxStroke: 63, dir: '-Z', relativeTo: 'Ground' },
    { key: 'gas_100', name: 'Nitrogen Gas Spring 100 kN', type: 'Nitrogen Gas', stiffness: 460, preload: 100.0, displacement: 0, maxStroke: 80, dir: '-Z', relativeTo: 'Ground' },
  ];

  /* ---------------- Electromagnetic Catalog (RSW / Induction) ---------------- */
  const electromagnetics = [
    { key: 'rsw_std', name: 'RSW Constant 9.5 kA', application: 'Resistance welding', mode: 'Constant', current: 9.5, efficiency: 0.92, table: [[0, 9.5], [240, 9.5]] },
    { key: 'rsw_pulse', name: 'RSW Two-Pulse Schedule', application: 'Resistance welding', mode: 'Table', current: 11.0, efficiency: 0.90, table: [[0, 7.5], [80, 11.0], [180, 11.0], [260, 6.0]] },
    { key: 'rsw_al', name: 'RSW High-Current Al 18 kA', application: 'Resistance welding', mode: 'Table', current: 18.0, efficiency: 0.88, table: [[0, 14.0], [40, 18.0], [160, 18.0]] },
  ];

  /* ---------------- Initial Conditions & Thermal Presets ---------------- */
  const initialConditions = [
    { key: 'ic_annealed', name: 'Annealed (ε₀=0, ρ=1.00)', preStrain: 0.0, relDensity: 1.0, desc: 'Stress-free wrought billet or blank' },
    { key: 'ic_preworked', name: 'Cold Pre-Worked (ε₀=0.25)', preStrain: 0.25, relDensity: 1.0, desc: 'Pre-strained billet / prior pass state' },
    { key: 'ic_sinter', name: 'Powder Preform (ρ=0.86)', preStrain: 0.05, relDensity: 0.86, desc: 'Porous sintered preform for powder forging' },
  ];

  const thermalPresets = [
    { key: 'tw_20', kind: 'tempWp', name: 'Workpiece Cold (20 °C)', temp: 20 },
    { key: 'tw_650', kind: 'tempWp', name: 'Workpiece Warm (650 °C)', temp: 650 },
    { key: 'tw_1150', kind: 'tempWp', name: 'Workpiece Hot Steel (1150 °C)', temp: 1150 },
    { key: 'td_20', kind: 'tempDie', name: 'Die Ambient (20 °C)', temp: 20 },
    { key: 'td_250', kind: 'tempDie', name: 'Die Preheated (250 °C)', temp: 250 },
  ];

  const geometryPresets = [
    { key: 'geo_billet_40x60', name: 'Cylinder Billet Ø40 × 60 mm', d0: 40, h0: 60 },
    { key: 'geo_billet_80x120', name: 'Heavy Billet Ø80 × 120 mm', d0: 80, h0: 120 },
    { key: 'geo_sheet_2', name: 'Sheet Blank Ø120 × 2.0 mm', dia: 120, t0: 2.0 },
    { key: 'geo_sheet_1', name: 'Thin Sheet Ø100 × 1.0 mm', dia: 100, t0: 1.0 },
  ];

  /* ---------------- Contact Table ---------------- */
  function defaultContactTable(procKey, params) {
    const p = params || {};
    const muVal = p.mu != null ? +p.mu : (p.friction != null ? +p.friction : 0.15);
    const proc = FS.processes[procKey];
    const fam = proc ? proc.family : 'bulk';
    if (fam === 'joining') {
      return [
        { id: 'c1', pair: 'Top Sheet ↔ Bottom Sheet', activated: true, type: 'Hybrid', direction: 'Automatic', bias: 0.95, tolerance: 0.02, friction: muVal },
        { id: 'c2', pair: 'Sheets ↔ Electrode / Punch', activated: true, type: 'Touching', direction: 'FirstToSecond', bias: 0.9, tolerance: 0.03, friction: muVal },
        { id: 'c3', pair: 'Bottom Sheet ↔ Die / Anvil', activated: true, type: 'Touching', direction: 'FirstToSecond', bias: 0.9, tolerance: 0.03, friction: muVal },
      ];
    }
    if (fam === 'sheet') {
      return [
        { id: 'c1', pair: 'Workpiece ↔ Punch / Upper Tool', activated: true, type: 'Touching', direction: 'Automatic', bias: 0.9, tolerance: 0.05, friction: muVal },
        { id: 'c2', pair: 'Workpiece ↔ Die / Lower Tool', activated: true, type: 'Touching', direction: 'FirstToSecond', bias: 0.9, tolerance: 0.05, friction: muVal },
        { id: 'c3', pair: 'Workpiece ↔ Blankholder / Pad', activated: procKey === 'draw' || procKey === 'sheethydro' || procKey === 'fineblank', type: 'Hybrid', direction: 'Automatic', bias: 0.95, tolerance: 0.02, friction: muVal * 0.85 },
      ];
    }
    return [
      { id: 'c1', pair: 'Workpiece ↔ Upper Die / Ram', activated: true, type: 'Touching', direction: 'FirstToSecond', bias: 0.9, tolerance: 0.05, friction: muVal },
      { id: 'c2', pair: 'Workpiece ↔ Lower Die / Container', activated: true, type: 'Touching', direction: 'FirstToSecond', bias: 0.9, tolerance: 0.05, friction: muVal },
      { id: 'c3', pair: 'Workpiece Self-Contact', activated: procKey === 'closedie' || procKey === 'crosswedge', type: 'Hybrid', direction: 'Automatic', bias: 0.95, tolerance: 0.02, friction: muVal },
    ];
  }

  /* ---------------- Model Check ---------------- */
  function runModelCheck(procKey, params, mat, contactTable, activeSprings) {
    const errors = [];
    const warnings = [];
    const infos = [];
    const proc = FS.processes[procKey];
    if (!proc) {
      errors.push('Unknown process selected.');
      return { errors, warnings, infos, ok: false };
    }
    if (!mat) errors.push('No material assigned to Workpiece.');

    proc.params.forEach((pd) => {
      const v = params[pd.key];
      if (pd.type === 'number') {
        if (!isFinite(+v)) errors.push(`Parameter "${pd.label}" is not a valid number.`);
        else if (pd.min != null && +v < pd.min) warnings.push(`${pd.label} (${v}) is below recommended minimum (${pd.min}).`);
        else if (pd.max != null && +v > pd.max) warnings.push(`${pd.label} (${v}) exceeds recommended maximum (${pd.max}).`);
      }
    });

    if (params.temp != null && mat && mat.Tmax != null && +params.temp > mat.Tmax) {
      warnings.push(`Initial workpiece temperature (${params.temp} °C) exceeds ${mat.name} range (${mat.Tmax} °C).`);
    }
    if (params.press != null && +params.press <= 0) {
      errors.push('Machine / press capacity must be positive.');
    }
    if (procKey === 'extrude' && +params.d1 >= +params.d0) {
      errors.push('Extrusion exit diameter d1 must be smaller than billet diameter d0.');
    }
    if (procKey === 'backward' && +params.dp >= +params.d0) {
      errors.push('Punch diameter must be smaller than container diameter.');
    }
    if (procKey === 'ringroll' && +params.d0 >= +params.D0) {
      errors.push('Ring inner diameter must be smaller than outer diameter.');
    }

    const activeContacts = (contactTable || []).filter((c) => c.activated);
    if (!activeContacts.length) {
      warnings.push('No active contact pairs in Contact Table; tooling interaction will be unconstrained.');
    } else {
      infos.push(`${activeContacts.length} contact pair(s) active (${activeContacts.map((c) => c.type).join(', ')}).`);
    }

    if (activeSprings && activeSprings.length) {
      const totalPreload = activeSprings.reduce((s, sp) => s + (+sp.preload || 0) * (+sp.count || 1), 0);
      infos.push(`${activeSprings.length} die spring set(s) configured (total preload ${U.fmt(totalPreload, 1)} kN).`);
    }

    if (mat && mat.anisoModel) {
      infos.push(`Anisotropy model: ${mat.anisoModel === 'barlat91' ? 'Barlat Yld91' : 'Hill 1948'}.`);
    }
    if (!errors.length && !warnings.length) {
      infos.push('Model check passed with 0 errors and 0 warnings.');
    }
    return { errors, warnings, infos, ok: errors.length === 0 };
  }

  /* ---------------- Safe Arithmetic Expression Parser ---------------- */
  // Evaluates expressions like "strain * 100 + 20" or "sqrt(temp) * K / 1000" without eval().
  function evalFormula(expr, vars) {
    const src = String(expr || '').trim();
    if (!src) throw new Error('Empty formula');
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9.]/.test(ch)) {
        let j = i;
        while (j < src.length && /[0-9.eE+-]/.test(src[j])) {
          if ((src[j] === '+' || src[j] === '-') && j > i && src[j - 1] !== 'e' && src[j - 1] !== 'E') break;
          j++;
        }
        const num = Number(src.slice(i, j));
        if (!isFinite(num)) throw new Error('Invalid number: ' + src.slice(i, j));
        tokens.push({ t: 'num', v: num });
        i = j;
        continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        let j = i;
        while (j < src.length && /[a-zA-Z0-9_]/.test(src[j])) j++;
        tokens.push({ t: 'id', v: src.slice(i, j) });
        i = j;
        continue;
      }
      if ('+-*/^(),'.indexOf(ch) >= 0) {
        tokens.push({ t: ch, v: ch });
        i++;
        continue;
      }
      throw new Error('Unexpected character: ' + ch);
    }

    const FNS = {
      abs: Math.abs, sqrt: (x) => Math.sqrt(Math.max(0, x)),
      sin: Math.sin, cos: Math.cos, tan: Math.tan,
      log: (x) => Math.log(Math.max(1e-12, x)), exp: Math.exp,
      min: Math.min, max: Math.max, pow: Math.pow,
    };
    const CONSTS = { pi: Math.PI, PI: Math.PI, e: Math.E, E: Math.E };

    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    function parseExpr() {
      let left = parseTerm();
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        const op = next().t;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseTerm() {
      let left = parsePow();
      while (peek() && (peek().t === '*' || peek().t === '/')) {
        const op = next().t;
        const right = parsePow();
        left = op === '*' ? left * right : (Math.abs(right) < 1e-15 ? 0 : left / right);
      }
      return left;
    }

    function parsePow() {
      const left = parseUnary();
      if (peek() && peek().t === '^') {
        next();
        return Math.pow(left, parsePow());
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().t === '-') { next(); return -parseUnary(); }
      if (peek() && peek().t === '+') { next(); return parseUnary(); }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of formula');
      if (tok.t === 'num') { next(); return tok.v; }
      if (tok.t === '(') {
        next();
        const v = parseExpr();
        if (!peek() || peek().t !== ')') throw new Error('Missing closing )');
        next();
        return v;
      }
      if (tok.t === 'id') {
        next();
        if (peek() && peek().t === '(') {
          next();
          const args = [];
          if (!peek() || peek().t !== ')') {
            args.push(parseExpr());
            while (peek() && peek().t === ',') { next(); args.push(parseExpr()); }
          }
          if (!peek() || peek().t !== ')') throw new Error('Missing ) in function call');
          next();
          const fn = FNS[tok.v];
          if (!fn) throw new Error('Unknown function: ' + tok.v);
          return fn.apply(null, args);
        }
        if (Object.prototype.hasOwnProperty.call(vars, tok.v)) return +vars[tok.v] || 0;
        if (Object.prototype.hasOwnProperty.call(CONSTS, tok.v)) return CONSTS[tok.v];
        throw new Error('Unknown variable: ' + tok.v);
      }
      throw new Error('Unexpected token: ' + tok.v);
    }

    const res = parseExpr();
    if (pos < tokens.length) throw new Error('Unexpected trailing token: ' + tokens[pos].v);
    return isFinite(res) ? res : 0;
  }

  /* ---------------- Stage Chain / Result Transfer ---------------- */
  function transferStageState(prevRes, prevParams, nextKey, nextParams) {
    const out = Object.assign({}, nextParams);
    if (!prevRes || !prevParams) return out;
    // Extract final strain & temperature from previous stage if available.
    let finalTemp = prevParams.temp != null ? +prevParams.temp : 20;
    let finalStrain = 0.1;
    if (prevRes.frames && prevRes.frames.length) {
      const last = prevRes.frames[prevRes.frames.length - 1];
      if (last.fields && last.fields.temp) {
        const arr = last.fields.temp;
        let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i];
        finalTemp = s / arr.length;
      }
      if (last.fields && last.fields.strain) {
        const arr = last.fields.strain;
        let mx = 0; for (let i = 0; i < arr.length; i++) mx = Math.max(mx, arr[i]);
        finalStrain = mx;
      }
    }
    if (out.temp != null) out.temp = Math.round(finalTemp);
    if (out.epsPre != null) out.epsPre = +finalStrain.toFixed(3);
    if (prevParams.t0 != null && out.t0 != null) out.t0 = prevParams.t0;
    if (prevParams.angle != null && out.angle != null) out.angle = prevParams.angle;
    if (prevParams.ri != null && out.R != null) out.R = prevParams.ri;
    if (prevParams.R != null && out.R != null) out.R = prevParams.R;
    if (prevParams.width != null && out.width != null) out.width = prevParams.width;
    if (prevParams.d0 != null && out.d0 != null && prevParams.reduction != null && prevParams.h0 != null) {
      const h1 = prevParams.h0 * (1 - prevParams.reduction / 100);
      const d1 = prevParams.d0 * Math.sqrt(prevParams.h0 / Math.max(0.1, h1));
      if (nextKey === 'closedie' || nextKey === 'extrude' || nextKey === 'upset') {
        out.d0 = +d1.toFixed(1);
        if (out.h0 != null) out.h0 = +h1.toFixed(1);
        if (out.billet != null) out.billet = +h1.toFixed(1);
      }
    }
    return out;
  }

  /* ---------------- UNV (Universal File Format) Export ---------------- */
  function exportUNV(res, fieldKey, projName) {
    const def = (res.fieldDefs || []).find((d) => d.key === fieldKey) || (res.fieldDefs && res.fieldDefs[0]) || { key: 'strain', label: 'Value' };
    const key = def.key;
    let pts = [];
    let vals = [];
    if (res.frames && res.frames.length) {
      const last = res.frames[res.frames.length - 1];
      const fvals = last.fields[key] || [];
      for (let i = 0; i < last.r.length; i++) {
        pts.push([last.r[i], last.z[i], 0]);
        vals.push(fvals[i] || 0);
      }
    } else if (res.profile) {
      const fvals = res.profile.fields[key] || [];
      for (let i = 0; i < res.profile.r.length; i++) {
        pts.push([res.profile.r[i], res.profile.z[i], 0]);
        vals.push(fvals[i] || 0);
      }
    } else if (res.diagram) {
      const fvals = res.diagram.fields[key] || [];
      for (let i = 0; i < res.diagram.pts.length; i++) {
        pts.push([res.diagram.pts[i][0], res.diagram.pts[i][1], 0]);
        vals.push(fvals[i] || 0);
      }
    }

    const fmtF = (v) => (isFinite(v) ? v.toExponential(5).padStart(13) : '  0.00000e+00');
    const lines = [];
    // Dataset 2411: Nodes
    lines.push('    -1', '  2411');
    pts.forEach((p, idx) => {
      lines.push(`${String(idx + 1).padStart(10)}         1         1        11`);
      lines.push(` ${fmtF(p[0])} ${fmtF(p[1])} ${fmtF(p[2])}`);
    });
    lines.push('    -1');
    // Dataset 55: Data at Nodes
    lines.push('    -1', '    55');
    lines.push(`WebForge Export: ${projName || 'Project'}`);
    lines.push(`${res.title} — ${def.label}`);
    lines.push('NONE');
    lines.push('         1         1         1         0         2         1');
    lines.push('         2         1         0         1');
    lines.push(`  0.00000e+00`);
    vals.forEach((v, idx) => {
      lines.push(`${String(idx + 1).padStart(10)}`);
      lines.push(` ${fmtF(v)}`);
    });
    lines.push('    -1');
    return lines.join('\n') + '\n';
  }

  /* ---------------- HTML Engineering Report Export ---------------- */
  function exportReportHTML(proj, res, modelCheck) {
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const sumRows = (res.summary || []).map((r) => `<tr><td>${esc(r.k)}</td><td><b>${esc(r.v)}</b></td></tr>`).join('');
    const warnRows = (res.warnings || []).map((w) => `<li class="${esc(w.level || 'warn')}">${esc(w.text)}</li>`).join('');
    const paramRows = Object.entries((proj && proj.params) || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
    const tbl = res.table && res.table.rows && res.table.rows.length
      ? `<h3>${esc(res.table.title || 'Stage / Pass Table')}</h3><table><thead><tr>${res.table.cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${res.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : '';
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(proj.name || 'WebForge')} — Report</title>
<style>body{font-family:Segoe UI,Arial,sans-serif;max-width:920px;margin:24px auto;color:#1a222d;line-height:1.45}
h1{border-bottom:2px solid #d97706;padding-bottom:6px;margin-bottom:8px}h2{color:#1f3a56;margin-top:22px}
table{border-collapse:collapse;width:100%;margin:10px 0}th,td{border:1px solid #cbd5e1;padding:6px 10px;text-align:left;font-size:13px}
th{background:#f1f5f9}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
li.bad{color:#b91c1c}li.warn{color:#b45309}li.ok{color:#15803d}.meta{color:#475569;font-size:12px}</style></head>
<body>
<h1>WebForge Forming Report — ${esc(proj.name || 'Untitled')}</h1>
<p class="meta">Process: <b>${esc(res.title)}</b> · Material: <b>${esc(proj.material && proj.material.name)}</b> · Generated: ${new Date().toISOString()}</p>
<div class="grid">
  <div><h2>Results Summary</h2><table>${sumRows}</table></div>
  <div><h2>Process Parameters</h2><table>${paramRows}</table></div>
</div>
${tbl}
<h2>Engineering Checks &amp; Warnings</h2><ul>${warnRows}</ul>
${modelCheck ? `<p class="meta">Model check: ${modelCheck.errors.length} error(s), ${modelCheck.warnings.length} warning(s).</p>` : ''}
<p class="meta">Note: Results are slab / upper-bound / kinematic engineering estimates. Verify tooling and press capacity before production.</p>
</body></html>`;
  }

  /* ---------------- STL / OBJ CAD Geometry Importer ---------------- */
  function parseCAD(fileName, buffer) {
    const ext = String(fileName || '').split('.').pop().toLowerCase();
    let positions = [];
    if (ext === 'obj') {
      const text = typeof buffer === 'string' ? buffer : new TextDecoder().decode(buffer);
      const verts = [];
      text.split(/\r?\n/).forEach((line) => {
        const s = line.trim();
        if (s.startsWith('v ')) {
          const p = s.slice(2).trim().split(/\s+/).map(Number);
          if (p.length >= 3 && p.every(isFinite)) verts.push(p[0], p[1], p[2]);
        } else if (s.startsWith('f ')) {
          const toks = s.slice(2).trim().split(/\s+/).map((t) => parseInt(t.split('/')[0], 10) - 1);
          for (let i = 1; i + 1 < toks.length; i++) {
            [toks[0], toks[i], toks[i + 1]].forEach((vi) => {
              if (vi >= 0 && vi * 3 + 2 < verts.length) {
                positions.push(verts[vi * 3], verts[vi * 3 + 1], verts[vi * 3 + 2]);
              }
            });
          }
        }
      });
    } else {
      // STL (binary or ASCII)
      const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(Buffer.from(buffer));
      let isAscii = false;
      if (bytes.length >= 84) {
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const triCount = dv.getUint32(80, true);
        if (84 + triCount * 50 !== bytes.length) isAscii = true;
      } else {
        isAscii = true;
      }
      if (isAscii) {
        const text = typeof buffer === 'string' ? buffer : new TextDecoder().decode(bytes);
        const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
        let m;
        while ((m = re.exec(text)) !== null) {
          positions.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
        }
      } else {
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const n = dv.getUint32(80, true);
        for (let i = 0; i < n; i++) {
          const off = 84 + i * 50 + 12;
          for (let k = 0; k < 9; k++) positions.push(dv.getFloat32(off + k * 4, true));
        }
      }
    }
    if (positions.length < 9) throw new Error('No triangles found in CAD file.');
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i], y = positions[i + 1], z = positions[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    return {
      name: fileName,
      triangles: Math.floor(positions.length / 9),
      positions: Float32Array.from(positions),
      bounds: { x0, x1, y0, y1, z0, z1, dx: x1 - x0, dy: y1 - y0, dz: z1 - z0 },
    };
  }

  function exportSolverDeck(projName, procKey, params, mat, contactTable, springs, extraState) {
    const comp = FS.materials.composition ? FS.materials.composition(mat) : {};
    const lines = [
      `$ WebForge Solver Input Deck — ${projName || 'Untitled'}`,
      `$ Process: ${procKey} | Date: ${new Date().toISOString()}`,
      `PROCESS ${procKey}`,
      `MATERIAL "${mat.name}" K=${mat.K} n=${mat.n} m=${mat.m} T0=${mat.T0} ANISO=${mat.anisoModel || 'hill48'}`,
      `COMPOSITION ${Object.entries(comp).map(([k, v]) => `${k}=${v}`).join(' ')}`,
      `INITIAL_CONDITIONS PRE_STRAIN=${(extraState && extraState.preStrain) || 0} REL_DENSITY=${(extraState && extraState.relDensity) || 1} DIE_TEMP=${(extraState && extraState.dieTemp) || 20}`,
      `MESH METHOD=${(extraState && extraState.mesher) || 'AdvancingFrontQuad'} EDGE_ANGLE=${(extraState && extraState.edgeAngle) || 40} REFINE_BOX=${(extraState && extraState.refineBox) || 'None'}`,
    ];
    Object.entries(params || {}).forEach(([k, v]) => lines.push(`PARAM ${k} = ${v}`));
    (contactTable || []).forEach((c) => lines.push(`CONTACT "${c.pair}" ON=${c.activated} TYPE=${c.type} FRIC=${c.friction} TOL=${c.tolerance}`));
    (springs || []).forEach((s) => lines.push(`DIE_SPRING "${s.name}" QTY=${s.count || 1} TYPE=${s.type} DIR=${s.dir} PRELOAD=${s.preload} STIFF=${s.stiffness} REL=${s.relativeTo || 'Ground'}`));
    lines.push('ENDDATA');
    return lines.join('\n') + '\n';
  }

  return {
    machines, frictionPresets, dieSprings, electromagnetics,
    initialConditions, thermalPresets, geometryPresets,
    defaultContactTable, runModelCheck, evalFormula,
    transferStageState, exportUNV, exportReportHTML, exportSolverDeck, parseCAD,
  };
})();
