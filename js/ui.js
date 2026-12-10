/* WebForge — panels, forms and result tabs. */
'use strict';

FS.ui = (function () {
  const U = FS.util;
  let procKey = 'upset';
  let materialKey = 'aisi1015';
  let result = null;
  let opts = {};
  const $ = (id) => document.getElementById(id);

  function init(o) {
    opts = o || {};
    buildProcessSelect();
    bindTabs();
    bindMobile();
    bindAbout();
    loadProcess(procKey);
  }

  /* ---------------- process form ---------------- */
  function buildProcessSelect() {
    const sel = $('processSel');
    sel.innerHTML = '';
    const groups = { bulk: 'Bulk forming (forging)', sheet: 'Sheet forming' };
    Object.keys(groups).forEach((fam) => {
      const keys = Object.keys(FS.processes).filter((k) => (FS.processes[k].family || 'bulk') === fam);
      if (!keys.length) return;
      const og = document.createElement('optgroup');
      og.label = groups[fam];
      keys.forEach((k) => {
        const o = document.createElement('option');
        o.value = k; o.textContent = FS.processes[k].label;
        og.appendChild(o);
      });
      sel.appendChild(og);
    });
    sel.addEventListener('change', () => { loadProcess(sel.value); if (opts.onProcessChange) opts.onProcessChange(sel.value); });
  }

  function materialOptions(selected) {
    const groups = {};
    FS.materials.list.forEach((m) => {
      const g = m.group || 'Materials';
      (groups[g] = groups[g] || []).push(m);
    });
    return Object.keys(groups).map((g) =>
      `<optgroup label="${g}">` + groups[g].map((m) => `<option value="${m.key}" ${m.key === selected ? 'selected' : ''}>${m.name}</option>`).join('') + '</optgroup>'
    ).join('');
  }

  function fieldHTML(p, val) {
    const unit = p.unit ? ` <span class="unit">${p.unit}</span>` : '';
    if (p.type === 'select') {
      return `<label class="field"><span class="flabel">${p.label}${unit}</span><select id="p_${p.key}">${(p.options || []).map((o) => `<option value="${o}" ${o === val ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
    }
    return `<label class="field"><span class="flabel">${p.label}${unit}</span><input id="p_${p.key}" type="number" inputmode="decimal" value="${val}" ${p.min != null ? `min="${p.min}"` : ''} ${p.max != null ? `max="${p.max}"` : ''} step="${p.step || 'any'}"></label>`;
  }

  function customMaterialHTML(mat) {
    const f = (key, label, unit, step, min, max) => `<label class="field"><span class="flabel">${label}${unit ? ' <span class="unit">' + unit + '</span>' : ''}</span><input id="m_${key}" type="number" inputmode="decimal" value="${mat[key]}" step="${step}" ${min != null ? 'min="' + min + '"' : ''} ${max != null ? 'max="' + max + '"' : ''}></label>`;
    return `<div class="group" id="customMat"><div class="grouptitle">Custom material data</div>
      <div class="inline2">
      ${f('K', 'Strength coefficient K', 'MPa', 1, 1, 100000)}
      ${f('n', 'Strain hardening n', '', 0.01, 0, 1)}
      ${f('m', 'Rate sensitivity m', '', 0.01, 0, 1)}
      ${f('eps0', 'Pre-strain ε₀', '', 0.001, 0, 1)}
      ${f('Tref', 'Reference temp.', '°C', 1, -50, 1400)}
      ${f('beta', 'Thermal softening β', '1/°C', 0.0001, 0, 0.01)}
      ${f('T0', 'Default temperature', '°C', 1, -50, 1400)}
      ${f('rho', 'Density ρ', 'kg/m³', 1, 100, 25000)}
      ${f('cp', 'Specific heat cp', 'J/kg·K', 1, 100, 5000)}
      ${f('E', 'Young\'s modulus E', 'GPa', 1, 1, 600)}
      ${f('r', 'Lankford r', '', 0.01, 0, 3)}
      ${f('drawLimit', 'Draw limit β', '', 0.01, 1, 3)}
      ${f('ductility', 'Ductility (strain)', '', 0.05, 0.05, 20)}
      </div>
    </div>`;
  }

  function loadProcess(key) {
    procKey = key;
    const proc = FS.processes[key];
    $('processDesc').textContent = proc.desc;
    const mat = FS.materials.get(materialKey);
    let html = `<div class="group"><div class="grouptitle">Material</div>
      <label class="field"><span class="flabel">Material</span><select id="p_material">${materialOptions(materialKey)}</select></label>`;
    html += `</div>`;
    const groups = {};
    const order = [];
    proc.params.forEach((p) => {
      const g = p.group || 'Parameters';
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(p);
    });
    order.forEach((g) => {
      html += `<div class="group"><div class="grouptitle">${g}</div>`;
      groups[g].forEach((p) => {
        let val = p.def;
        if (p.key === 'temp') val = mat.T0;
        html += fieldHTML(p, val);
      });
      html += '</div>';
    });
    if (mat.custom) {
      html += customMaterialHTML(mat);
    }
    $('paramHost').innerHTML = html;

    const ms = $('p_material');
    ms.addEventListener('change', () => {
      materialKey = ms.value;
      const m = FS.materials.get(materialKey);
      loadProcess(procKey);
      const t = $('p_temp');
      if (t) t.value = m.T0;
      if (m.custom) {
        const cm = $('m_K');
        if (cm) cm.focus();
      }
      if (opts.onMaterialChange) opts.onMaterialChange(materialKey);
    });
  }

  function readCustomMaterial(base) {
    const m = Object.assign({}, base);
    ['K', 'n', 'm', 'eps0', 'Tref', 'beta', 'T0', 'rho', 'cp', 'E', 'r', 'drawLimit', 'ductility'].forEach((k) => {
      const el = $('m_' + k);
      if (el) m[k] = parseFloat(el.value);
    });
    m.name = m.name || 'Custom material';
    return m;
  }

  function readParams() {
    const proc = FS.processes[procKey];
    const params = {};
    proc.params.forEach((p) => {
      const el = $('p_' + p.key);
      if (!el) { params[p.key] = p.def; return; }
      let v = el.value;
      if (p.type === 'number') {
        v = parseFloat(v);
        if (!isFinite(v)) v = p.def;
        if (p.min != null) v = Math.max(p.min, v);
        if (p.max != null) v = Math.min(p.max, v);
      }
      params[p.key] = v;
    });
    const base = FS.materials.get(materialKey);
    const material = base.custom ? readCustomMaterial(base) : Object.assign({}, base);
    return { process: procKey, params, material, materialKey };
  }

  function applyProject(proj) {
    if (!proj) return;
    materialKey = proj.materialKey || (proj.material && proj.material.key) || 'aisi1015';
    const proc = proj.process && FS.processes[proj.process] ? proj.process : 'upset';
    $('processSel').value = proc;
    loadProcess(proc);
    const p = proj.params || {};
    Object.keys(p).forEach((k) => {
      const el = $('p_' + k);
      if (el) el.value = p[k];
    });
    if (proj.material && proj.material.custom) {
      Object.keys(proj.material).forEach((k) => {
        const el = $('m_' + k);
        if (el) el.value = proj.material[k];
      });
    }
    if (proj.name) $('projName').value = proj.name;
  }

  /* ---------------- results ---------------- */
  function warningHTML(list) {
    return list.map((w) => `<div class="warnitem ${w.level === 'bad' ? 'bad' : w.level === 'ok' ? 'ok' : ''}">${w.text}</div>`).join('');
  }

  function tableHTML(t) {
    if (!t || !t.rows || !t.rows.length) return '';
    const head = t.cols.map((c) => `<th>${c}</th>`).join('');
    const body = t.rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
    return `<div class="sectiontitle">${t.title || 'Table'}</div>
      <div class="tablewrap"><table class="restable"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
      ${t.note ? `<p class="mini">${t.note}</p>` : ''}`;
  }

  function summaryHTML(res) {
    const rows = res.summary.map((r) => `<div class="k">${r.k}</div><div class="v ${r.cls || ''}">${r.v}</div>`).join('');
    const note = res.note || (res.family === 'sheet'
      ? 'Blank and thickness figures are estimates from a geometric model; verify with a try-out.'
      : 'Loads come from slab/upper-bound pressure with particle-tracked strain. Treat results as engineering estimates.');
    return `<div class="sectiontitle">${res.title}</div>
      <div class="sumgrid">${rows}</div>
      <p class="note">${note}</p>
      ${tableHTML(res.table)}
      <div class="sectiontitle">Export</div>
      <div class="exportrow">
        <button class="btn" id="btnCsv">CSV</button>
        <button class="btn" id="btnPng">Snapshot PNG</button>
      </div>`;
  }

  function showResult(res) {
    result = res;
    $('warnHost').innerHTML = warningHTML(res.warnings || []);

    const fs = $('fieldSel');
    fs.innerHTML = res.fieldDefs.map((d) => `<option value="${d.key}">${d.label}</option>`).join('');
    fs.value = res.fieldDefs[0].key;

    const hasChart = !!res.chart;
    const hasFLD = !!res.fld;
    const tabs = $('tabs');
    tabs.querySelector('[data-tab="chart"]').style.display = hasChart ? '' : 'none';
    tabs.querySelector('[data-tab="fld"]').style.display = hasFLD ? '' : 'none';

    const body = $('tabBody');
    body.innerHTML = `<div id="tab-summary">${summaryHTML(res)}</div>
      <div id="tab-chart" class="hidden"><div class="chartwrap"><canvas id="chartCanvas"></canvas></div><p class="mini" id="chartNote"></p></div>
      <div id="tab-fld" class="hidden"><div class="chartwrap"><canvas id="fldCanvas"></canvas></div>
      <p class="mini">Points on or above the red curve are predicted to split. Left of ε₂ = 0 is drawing/compression, right is stretching.</p></div>`;

    $('btnCsv').addEventListener('click', () => opts.onExportCSV && opts.onExportCSV(res));
    $('btnPng').addEventListener('click', () => opts.onSnapshot && opts.onSnapshot());

    const slider = $('frameSlider');
    const nFrames = res.frames ? res.frames.length : 0;
    const isStatic = !nFrames;
    slider.max = Math.max(0, nFrames - 1);
    slider.value = 0;
    slider.disabled = !nFrames;
    slider.style.display = isStatic ? 'none' : '';
    $('btnPlay').disabled = !nFrames;
    $('btnPlay').style.display = isStatic ? 'none' : '';
    $('frameInfo').style.display = isStatic ? 'none' : '';
    $('playbar').style.display = '';

    $('chartNote').textContent = res.chartNote || 'Orange = load; dashed blue = pressure.';

    switchTab('summary');
    updateFrame(0);
  }

  function switchTab(name) {
    ['summary', 'chart', 'fld'].forEach((t) => {
      const el = $('tab-' + t);
      if (!el) return;
      el.classList.toggle('hidden', t !== name);
    });
    $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    if (!result) return;
    if (name === 'chart' && result.chart) {
      const c = $('chartCanvas');
      FS.charts.drawLine(c, result.chart, result.frames ? FS.view.getCurrentFrame() : null);
    }
    if (name === 'fld' && result.fld) {
      FS.charts.drawFLD($('fldCanvas'), result.fld);
    }
  }

  function updateFrame(i) {
    if (!result) return;
    const slider = $('frameSlider');
    slider.value = i;
    if (result.frames) {
      const f = result.frames[i] || result.frames[0];
      $('frameInfo').textContent = `#${i + 1}/${result.frames.length} · ${U.fmt(f.stroke, 1)} mm · ${U.fmt(f.load, 0)} kN`;
      if (result.chart && !$('tab-chart').classList.contains('hidden')) {
        FS.charts.drawLine($('chartCanvas'), result.chart, i);
      }
    } else {
      $('frameInfo').textContent = 'static result';
    }
  }

  /* ---------------- chrome ---------------- */
  function bindTabs() {
    $('tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) switchTab(b.dataset.tab);
    });
  }

  function bindMobile() {
    const open = (cls, on) => document.body.classList.toggle(cls, on);
    $('btnLeft').addEventListener('click', () => open('show-left', true));
    $('btnRight').addEventListener('click', () => open('show-right', true));
    $('btnLeftClose').addEventListener('click', () => open('show-left', false));
    $('btnRightClose').addEventListener('click', () => open('show-right', false));
  }

  function bindAbout() {
    $('btnAbout').addEventListener('click', () => $('aboutModal').classList.remove('hidden'));
    $('btnAboutClose').addEventListener('click', () => $('aboutModal').classList.add('hidden'));
    $('aboutModal').querySelector('.modalbg').addEventListener('click', () => $('aboutModal').classList.add('hidden'));
  }

  function setStatus(text) { $('status').textContent = text; }
  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.add('hidden'), 2200);
  }
  function setBusy(on) { $('busy').classList.toggle('hidden', !on); }

  function setProjectName(name) { $('projName').value = name; }
  function getProjectName() { return $('projName').value || 'Untitled project'; }

  function onFrameSlider(cb) { $('frameSlider').addEventListener('input', (e) => cb(parseInt(e.target.value, 10))); }
  function onFieldChange(cb) { $('fieldSel').addEventListener('change', (e) => cb(e.target.value)); }
  function onRun(cb) { $('btnRun').addEventListener('click', cb); $('btnRun2').addEventListener('click', cb); }
  function onSave(cb) { $('btnSave').addEventListener('click', cb); }
  function onOpen(cb) { $('btnOpen').addEventListener('click', cb); }

  return {
    init, loadProcess, readParams, applyProject, showResult, switchTab, updateFrame,
    setStatus, toast, setBusy, getProjectName, setProjectName,
    onFrameSlider, onFieldChange, onRun, onSave, onOpen,
  };
})();
