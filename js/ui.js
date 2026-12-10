/* WebForge — target-app desktop UI shell, tree, catalog, properties,
 * postprocessing tabs (Summary, Chart, FLD, Histogram, DoE), subviews & modals.
 */
'use strict';

FS.ui = (function () {
  const U = FS.util;
  const LIB = FS.libraries;
  let procKey = 'upset';
  let materialKey = 'aisi1015';
  let customAniso = {}; // per-material overrides { r0, r45, r90, anisoModel, coating }
  let result = null;
  let opts = {};
  let activeTreeNode = 'process';
  let filterByNode = false;
  let stageLabel = 'Stage1';
  let importedCAD = null;
  let wpConstraint = 'XYZ-constraint (3-Point)';
  let refineBoxMode = 'None';
  let refineBoxSize = 30;
  let sheetSideMode = false;
  let sheetEdgeAngle = 40;
  let mesherType = 'AdvancingFrontQuad';
  let emState = { mode: 'Constant', current: 9.5, efficiency: 0.92, table: [[0, 9.5], [240, 9.5]] };
  let icState = { preStrain: 0.0, relDensity: 1.0, dieTemp: 20 };
  let tileMode = 'single';
  let contactTable = [];
  let activeSprings = [];
  let savedPresets = [];
  let stageChain = [];
  let baselineSnapshot = null;
  let lastSweep = null;
  let logEntries = [];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function loadStoredState() {
    try {
      const p = localStorage.getItem('wf_view_presets');
      if (p) savedPresets = JSON.parse(p) || [];
    } catch (e) { /* ignore in headless */ }
  }
  function savePresetsStorage() {
    try { localStorage.setItem('wf_view_presets', JSON.stringify(savedPresets.slice(0, 16))); } catch (e) { /* ignore */ }
  }

  function init(o) {
    opts = o || {};
    loadStoredState();
    buildProcessSelect();
    bindTabs();
    bindLeftNav();
    bindCenterTabs();
    bindBottomDock();
    bindMenusAndRibbon();
    bindMobile();
    bindAbout();
    bindModals();
    loadProcess(procKey);
    renderCatalog();
    log('info', 'WebForge desktop session initialized (24 forming modules ready).');
  }

  /* ---------------- logging & model check ---------------- */
  function log(level, msg) {
    const t = new Date().toTimeString().slice(0, 8);
    logEntries.push({ t, level: level || 'info', msg: String(msg) });
    if (logEntries.length > 200) logEntries.shift();
    const host = $('logHost');
    if (host) {
      host.innerHTML = logEntries.map((e) => `<div class="log-row ${esc(e.level)}">[${e.t}] ${esc(e.msg)}</div>`).join('');
      host.scrollTop = host.scrollHeight;
    }
  }

  function renderModelCheck(chk) {
    const host = $('checkHost');
    const badge = $('checkBadge');
    if (badge) {
      if (chk.errors.length) {
        badge.className = 'badge bad';
        badge.textContent = `Check: ${chk.errors.length} err`;
      } else if (chk.warnings.length) {
        badge.className = 'badge warn';
        badge.textContent = `Check: ${chk.warnings.length} warn`;
      } else {
        badge.className = 'badge ok';
        badge.textContent = 'Check: OK';
      }
    }
    if (!host) return;
    const rows = [];
    chk.errors.forEach((m) => rows.push(`<div class="log-row err">[ERROR] ${esc(m)}</div>`));
    chk.warnings.forEach((m) => rows.push(`<div class="log-row warn">[WARN] ${esc(m)}</div>`));
    chk.infos.forEach((m) => rows.push(`<div class="log-row ok">[INFO] ${esc(m)}</div>`));
    host.innerHTML = rows.join('') || '<div class="log-row">No issues found.</div>';
  }

  /* ---------------- process form & tree ---------------- */
  function buildProcessSelect() {
    const sel = $('processSel');
    sel.innerHTML = '';
    const groups = { bulk: 'Bulk forming (forging)', sheet: 'Sheet forming', joining: 'Assembly & joining', analysis: 'Analysis & tooling' };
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
    sel.addEventListener('change', () => {
      loadProcess(sel.value);
      if (opts.onProcessChange) opts.onProcessChange(sel.value);
    });
  }

  function materialOptions(selected) {
    const groups = {};
    FS.materials.list.forEach((m) => {
      const g = m.group || 'Materials';
      (groups[g] = groups[g] || []).push(m);
    });
    return Object.keys(groups).map((g) =>
      `<optgroup label="${esc(g)}">` + groups[g].map((m) => `<option value="${m.key}" ${m.key === selected ? 'selected' : ''}>${esc(m.name)}</option>`).join('') + '</optgroup>'
    ).join('');
  }

  function fieldHTML(p, val) {
    const unit = p.unit ? ` <span class="unit">${esc(p.unit)}</span>` : '';
    if (p.type === 'select') {
      return `<label class="field"><span class="flabel">${esc(p.label)}${unit}</span><select id="p_${p.key}">${(p.options || []).map((o) => `<option value="${esc(o)}" ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    }
    return `<label class="field"><span class="flabel">${esc(p.label)}${unit}</span><input id="p_${p.key}" type="number" inputmode="decimal" value="${val}" ${p.min != null ? `min="${p.min}"` : ''} ${p.max != null ? `max="${p.max}"` : ''} step="${p.step || 'any'}"></label>`;
  }

  function customMaterialHTML(mat) {
    const f = (key, label, unit, step, min, max) => `<label class="field"><span class="flabel">${label}${unit ? ' <span class="unit">' + unit + '</span>' : ''}</span><input id="m_${key}" type="number" inputmode="decimal" value="${mat[key]}" step="${step}" ${min != null ? 'min="' + min + '"' : ''} ${max != null ? 'max="' + max + '"' : ''}></label>`;
    return `<div class="group" id="customMat" data-node="material"><div class="grouptitle">Custom material data</div>
      <div class="inline2">
      ${f('K', 'Strength coeff. K', 'MPa', 1, 1, 100000)}
      ${f('n', 'Hardening n', '', 0.01, 0, 1)}
      ${f('m', 'Rate sens. m', '', 0.01, 0, 1)}
      ${f('eps0', 'Pre-strain ε₀', '', 0.001, 0, 1)}
      ${f('Tref', 'Ref. temp.', '°C', 1, -50, 1400)}
      ${f('beta', 'Softening β', '1/°C', 0.0001, 0, 0.01)}
      ${f('T0', 'Default temp.', '°C', 1, -50, 1400)}
      ${f('rho', 'Density ρ', 'kg/m³', 1, 100, 25000)}
      ${f('cp', 'Spec. heat cp', 'J/kg·K', 1, 100, 5000)}
      ${f('E', 'Modulus E', 'GPa', 1, 1, 600)}
      ${f('r', 'Lankford r', '', 0.01, 0, 3)}
      ${f('drawLimit', 'Draw limit β', '', 0.01, 1, 3)}
      ${f('ductility', 'Ductility', '', 0.05, 0.05, 20)}
      </div>
    </div>`;
  }

  function classifyGroupNode(groupName) {
    const g = String(groupName || '').toLowerCase();
    if (/workpiece|billet|sheet|ring|tube|strip|part|blank|die insert|formed/.test(g)) return 'workpiece';
    if (/tool|die|pass|station|line|roll|setup/.test(g)) return 'tooling';
    if (/machine|press/.test(g)) return 'machine';
    return 'control';
  }

  function getActiveMaterial() {
    const base = Object.assign({}, FS.materials.get(materialKey));
    if (customAniso[materialKey]) Object.assign(base, customAniso[materialKey]);
    return base;
  }

  function loadProcess(key) {
    procKey = FS.processes[key] ? key : 'upset';
    const sel = $('processSel');
    if (sel && sel.value !== procKey) sel.value = procKey;
    const proc = FS.processes[procKey];
    $('processDesc').textContent = proc.desc;
    const mat = getActiveMaterial();
    let html = `<div class="group" data-node="material"><div class="grouptitle">Material</div>
      <label class="field"><span class="flabel">Material</span><select id="p_material">${materialOptions(materialKey)}</select></label>
    </div>`;
    const groups = {};
    const order = [];
    proc.params.forEach((p) => {
      const g = p.group || 'Parameters';
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(p);
    });
    order.forEach((g) => {
      const ntype = classifyGroupNode(g);
      html += `<div class="group" data-node="${ntype}"><div class="grouptitle">${esc(g)}</div>`;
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
      const m = getActiveMaterial();
      loadProcess(procKey);
      const t = $('p_temp');
      if (t) t.value = m.T0;
      if (m.custom) {
        const cm = $('m_K');
        if (cm) cm.focus();
      }
      if (opts.onMaterialChange) opts.onMaterialChange(materialKey);
    });

    // Sync contact table to process
    contactTable = LIB.defaultContactTable(procKey, readParamsRaw());
    applyNodeFilter();
    renderProcessTree();
    renderMaterialSubview();
  }

  function readParamsRaw() {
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
    return params;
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
    const params = readParamsRaw();
    const base = getActiveMaterial();
    const material = base.custom ? readCustomMaterial(base) : Object.assign({}, base);
    return { process: procKey, params, material, materialKey };
  }

  function applyProject(proj) {
    if (!proj) return;
    materialKey = proj.materialKey || (proj.material && proj.material.key) || 'aisi1015';
    if (proj.material && !proj.material.custom) {
      customAniso[materialKey] = {
        r0: proj.material.r0, r45: proj.material.r45, r90: proj.material.r90,
        anisoModel: proj.material.anisoModel, coating: proj.material.coating,
      };
    }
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
    if (Array.isArray(proj.contactTable)) contactTable = proj.contactTable;
    if (Array.isArray(proj.springs)) activeSprings = proj.springs;
    if (Array.isArray(proj.stageChain)) { stageChain = proj.stageChain; renderChainSubview(); }
    if (proj.name) $('projName').value = proj.name;
    renderProcessTree();
  }

  /* ---------------- Process Tree ---------------- */
  function renderProcessTree() {
    const host = $('processTree');
    if (!host) return;
    const proc = FS.processes[procKey];
    const mat = getActiveMaterial();
    const p = readParamsRaw();
    const pressVal = p.press != null ? `${U.fmt(p.press, 0)} kN` : '—';
    const actContacts = contactTable.filter((c) => c.activated).length;
    const resState = result && result.kind === procKey ? 'Solved ✓' : 'Pending';

    const nodes = [
      { id: 'project', lvl: 0, ico: '📁', lbl: getProjectName(), val: 'Project' },
      { id: 'process', lvl: 1, ico: '⚙', lbl: `${stageLabel} — ${proc.short || proc.label}`, val: proc.family },
      { id: 'machine', lvl: 2, ico: '🏭', lbl: 'Machine / Press', val: pressVal },
      { id: 'workpiece', lvl: 2, ico: '⬡', lbl: 'Workpiece', val: importedCAD ? `CAD (${importedCAD.triangles}Δ)` : (p.temp != null ? `${p.temp} °C` : '') },
      { id: 'material', lvl: 2, ico: '🧱', lbl: 'Material', val: mat.name },
      { id: 'constraints', lvl: 2, ico: '📌', lbl: 'Constraints', val: wpConstraint.split(' ')[0] },
      { id: 'tooling', lvl: 2, ico: '⏏', lbl: 'Dies & Die Springs', val: `${activeSprings.length} springs` },
      { id: 'contact', lvl: 2, ico: '⇄', lbl: 'Contact Table', val: `${actContacts} pairs` },
      { id: 'control', lvl: 2, ico: '🎚', lbl: 'Forming Control', val: (p.frames ? `${p.frames} inc` : 'static') + (refineBoxMode !== 'None' ? ' · RefBox' : '') },
      { id: 'results', lvl: 1, ico: '📊', lbl: 'Results', val: resState },
      { id: 'chain', lvl: 1, ico: '⛓', lbl: 'Stage Control Chain', val: `${stageChain.length} stages` },
    ];
    host.innerHTML = nodes.map((n) => `
      <div class="tree-node lvl${n.lvl} ${activeTreeNode === n.id ? 'active' : ''}" data-tnode="${n.id}">
        <span class="tree-ico">${n.ico}</span>
        <span class="tree-lbl">${esc(n.lbl)}</span>
        <span class="tree-val">${esc(n.val)}</span>
      </div>`).join('');
  }

  function selectTreeNode(id) {
    activeTreeNode = id;
    renderProcessTree();
    if (id === 'contact') { openContactModal(); return; }
    if (id === 'constraints') {
      const optsList = ['XYZ-constraint (3-Point)', 'YZ-constraint (Plane)', 'Z-constraint (Clamped)', 'Free release'];
      wpConstraint = optsList[(optsList.indexOf(wpConstraint) + 1) % optsList.length];
      if ($('p_constraint')) {
        $('p_constraint').value = wpConstraint.startsWith('3-Point') || wpConstraint.includes('3-Point') ? '3-point clamp' : (wpConstraint.includes('Free') ? 'Free release' : 'Line clamp');
      }
      renderProcessTree();
      toast('Constraint: ' + wpConstraint);
      return;
    }
    if (id === 'results') { switchCenterTab('3d'); switchTab('summary'); return; }
    if (id === 'chain') { switchCenterTab('chain'); return; }
    if (id === 'material') {
      filterByNode = true;
      applyNodeFilter();
      renderMaterialSubview();
      return;
    }
    if (id === 'process' || id === 'project') {
      filterByNode = false;
      applyNodeFilter();
      return;
    }
    filterByNode = true;
    applyNodeFilter();
  }

  function applyNodeFilter() {
    const btn = $('btnAllParams');
    if (btn) btn.classList.toggle('active', !filterByNode);
    const titles = {
      project: 'Properties — All Parameters',
      process: 'Properties — All Parameters',
      workpiece: 'Properties — Workpiece & Geometry',
      material: 'Properties — Material Assignment',
      tooling: 'Properties — Tooling & Pass Setup',
      machine: 'Properties — Machine & Press',
      control: 'Properties — Forming Control & Mesh',
    };
    const pt = $('propsTitle');
    if (pt) pt.textContent = !filterByNode ? 'Properties — All Parameters' : (titles[activeTreeNode] || 'Properties');
    document.querySelectorAll('#paramHost .group').forEach((g) => {
      if (!filterByNode || activeTreeNode === 'process' || activeTreeNode === 'project') {
        g.classList.remove('node-hidden');
      } else {
        g.classList.toggle('node-hidden', g.dataset.node !== activeTreeNode);
      }
    });
  }

  /* ---------------- Object Catalog ---------------- */
  function renderCatalog() {
    const host = $('objectCatalog');
    if (!host) return;
    const q = ($('catSearch') ? $('catSearch').value : '').trim().toLowerCase();
    const cat = ($('catFilterSel') && $('catFilterSel').value) || 'all';
    const items = [];

    if (cat === 'all' || cat === 'processes') {
      Object.values(FS.processes).forEach((p) => {
        items.push({ kind: 'process', key: p.key, title: p.short || p.label, sub: p.label, tag: p.family });
      });
    }
    if (cat === 'all' || cat === 'materials') {
      FS.materials.list.forEach((m) => {
        items.push({ kind: 'material', key: m.key, title: m.name, sub: `${m.group} · K=${m.K} MPa`, tag: 'Mat' });
      });
    }
    if (cat === 'all' || cat === 'machines') {
      LIB.machines.forEach((mc) => {
        items.push({ kind: 'machine', key: mc.key, title: mc.name, sub: `${mc.type} · ${mc.speed} mm/s`, tag: 'Press' });
      });
    }
    if (cat === 'all' || cat === 'friction') {
      LIB.frictionPresets.forEach((fr) => {
        items.push({ kind: 'friction', key: fr.key, title: fr.name, sub: `m=${fr.m} · μ=${fr.mu} (${fr.tempRange})`, tag: 'Lube' });
      });
    }
    if (cat === 'all' || cat === 'springs') {
      LIB.dieSprings.forEach((sp) => {
        items.push({ kind: 'spring', key: sp.key, title: sp.name, sub: `${sp.preload} kN preload · ${sp.stiffness} N/mm`, tag: 'Spring' });
      });
    }
    if (cat === 'all' || cat === 'em') {
      LIB.electromagnetics.forEach((em) => {
        items.push({ kind: 'em', key: em.key, title: em.name, sub: `${em.mode} · η=${em.efficiency}`, tag: 'EM' });
      });
    }
    if (cat === 'all' || cat === 'ic') {
      LIB.initialConditions.forEach((ic) => {
        items.push({ kind: 'ic', key: ic.key, title: ic.name, sub: ic.desc, tag: 'IC' });
      });
    }
    if (cat === 'all' || cat === 'thermal') {
      LIB.thermalPresets.forEach((th) => {
        items.push({ kind: 'thermal', key: th.key, title: th.name, sub: `${th.temp} °C`, tag: 'Temp' });
      });
    }
    if (cat === 'all' || cat === 'geometry') {
      LIB.geometryPresets.forEach((gp) => {
        items.push({ kind: 'geometry', key: gp.key, title: gp.name, sub: 'Workpiece preset', tag: 'Geom' });
      });
    }
    if (cat === 'all' || cat === 'presets') {
      savedPresets.forEach((pr, i) => {
        items.push({ kind: 'preset', key: String(i), title: pr.name, sub: `${pr.settings.fieldKey || 'field'} · ${pr.settings.colormap}`, tag: 'View' });
      });
    }

    const filtered = q ? items.filter((it) => (it.title + ' ' + it.sub + ' ' + it.tag).toLowerCase().includes(q)) : items;
    host.innerHTML = filtered.slice(0, 100).map((it) => `
      <div class="cat-item" draggable="true" data-ckind="${it.kind}" data-ckey="${esc(it.key)}" title="Click or drag onto Process Tree / Viewport">
        <div><b>${esc(it.title)}</b><small>${esc(it.sub)}</small></div>
        <span class="cat-tag">${esc(it.tag)}</span>
      </div>`).join('') || '<p class="hint">No catalog items match filter.</p>';
  }

  function applyCatalogItem(kind, key) {
    if (kind === 'process') {
      loadProcess(key);
      if (opts.onProcessChange) opts.onProcessChange(key);
      toast('Process: ' + FS.processes[key].short);
    } else if (kind === 'material') {
      materialKey = key;
      const ms = $('p_material');
      if (ms) { ms.value = key; ms.dispatchEvent(new window.Event('change')); }
      else loadProcess(procKey);
      toast('Material: ' + getActiveMaterial().name);
    } else if (kind === 'machine') {
      const mc = LIB.machines.find((x) => x.key === key);
      if (mc) {
        if ($('p_press')) $('p_press').value = mc.capacity;
        if ($('p_speed')) $('p_speed').value = mc.speed;
        renderProcessTree();
        log('info', `Applied machine: ${mc.name} (${mc.capacity} kN, ${mc.speed} mm/s).`);
        toast('Applied ' + mc.name);
      }
    } else if (kind === 'friction') {
      const fr = LIB.frictionPresets.find((x) => x.key === key);
      if (fr) {
        if ($('p_friction')) $('p_friction').value = fr.m;
        if ($('p_mu')) $('p_mu').value = fr.mu;
        contactTable.forEach((c) => { c.friction = $('p_mu') ? fr.mu : fr.m; });
        renderProcessTree();
        log('info', `Applied lubricant: ${fr.name} (m=${fr.m}, μ=${fr.mu}).`);
        toast('Lubricant: ' + fr.name);
      }
    } else if (kind === 'spring') {
      const sp = LIB.dieSprings.find((x) => x.key === key);
      if (sp) {
        activeSprings.push(Object.assign({ count: 2 }, sp));
        renderProcessTree();
        log('info', `Added 2× ${sp.name} to tooling.`);
        toast('Added ' + sp.name);
      }
    } else if (kind === 'em') {
      const em = LIB.electromagnetics.find((x) => x.key === key);
      if (em) {
        emState = Object.assign({}, em);
        if ($('p_current')) $('p_current').value = em.current;
        log('info', `Applied ElectroMagnetic: ${em.name} (η=${em.efficiency}).`);
        toast('ElectroMagnetic: ' + em.name);
      }
    } else if (kind === 'ic') {
      const ic = LIB.initialConditions.find((x) => x.key === key);
      if (ic) {
        icState.preStrain = ic.preStrain;
        icState.relDensity = ic.relDensity;
        if ($('p_epsPre')) $('p_epsPre').value = ic.preStrain;
        log('info', `Applied InitialConditions: ${ic.name}.`);
        toast('Initial conditions: ' + ic.name);
      }
    } else if (kind === 'thermal') {
      const th = LIB.thermalPresets.find((x) => x.key === key);
      if (th) {
        if (th.kind === 'tempDie') icState.dieTemp = th.temp;
        else if ($('p_temp')) $('p_temp').value = th.temp;
        renderProcessTree();
        log('info', `Applied thermal object: ${th.name}.`);
        toast(th.name);
      }
    } else if (kind === 'geometry') {
      const gp = LIB.geometryPresets.find((x) => x.key === key);
      if (gp) {
        if (gp.d0 && $('p_d0')) $('p_d0').value = gp.d0;
        if (gp.h0 && $('p_h0')) $('p_h0').value = gp.h0;
        if (gp.dia && $('p_dia')) $('p_dia').value = gp.dia;
        if (gp.t0 && $('p_t0')) $('p_t0').value = gp.t0;
        renderProcessTree();
        toast('Geometry: ' + gp.name);
      }
    } else if (kind === 'preset') {
      const pr = savedPresets[parseInt(key, 10)];
      if (pr && pr.settings) {
        FS.view.applyViewSettings(pr.settings);
        toast('Applied view preset: ' + pr.name);
      }
    }
  }

  /* ---------------- Results & Postprocessing Tabs ---------------- */
  function warningHTML(list) {
    return list.map((w) => `<div class="warnitem ${w.level === 'bad' ? 'bad' : w.level === 'ok' ? 'ok' : ''}">${esc(w.text)}</div>`).join('');
  }

  function tableHTML(t) {
    if (!t || !t.rows || !t.rows.length) return '';
    const head = t.cols.map((c) => `<th>${esc(c)}</th>`).join('');
    const body = t.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
    return `<div class="sectiontitle">${esc(t.title || 'Table')}</div>
      <div class="tablewrap"><table class="restable"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
      ${t.note ? `<p class="mini">${esc(t.note)}</p>` : ''}`;
  }

  function computePressUtilization(res) {
    const p = readParamsRaw();
    const cap = +p.press;
    if (!cap || cap <= 0) return null;
    let peak = null;
    if (res.frames && res.frames.length) {
      peak = res.frames.reduce((m, f) => Math.max(m, f.load || 0), 0);
    } else if (res.chart && res.chart.y && res.chart.y.length && /load|force/i.test(res.chart.yLabel || '')) {
      peak = Math.max.apply(null, res.chart.y);
    }
    if (peak == null || !isFinite(peak)) return null;
    const springExtra = activeSprings.reduce((s, sp) => s + (+sp.preload || 0) * (+sp.count || 1), 0);
    const total = peak + springExtra;
    const pct = Math.min(140, (total / cap) * 100);
    return { peak, springExtra, total, cap, pct };
  }

  function summaryHTML(res) {
    const rows = res.summary.map((r) => `<div class="k">${esc(r.k)}</div><div class="v ${r.cls || ''}">${esc(r.v)}</div>`).join('');
    const util = computePressUtilization(res);
    const utilHTML = util ? `
      <div class="sectiontitle">Press &amp; Tooling Utilization</div>
      <div class="sumgrid">
        <div class="k">Forming + Springs</div>
        <div class="v ${util.pct > 100 ? 'bad' : 'good'}">${U.fmt(util.total, 0)} / ${U.fmt(util.cap, 0)} kN (${U.fmt(util.pct, 0)}%)</div>
      </div>
      <div class="utilbar"><div class="${util.pct > 100 ? 'bad' : util.pct > 82 ? 'warn' : ''}" style="width:${Math.min(100, util.pct).toFixed(1)}%"></div></div>
    ` : '';
    const note = res.note || (res.family === 'sheet'
      ? 'Blank and thickness figures are estimates from a geometric model; verify with a try-out.'
      : 'Loads come from slab/upper-bound pressure with particle-tracked strain. Treat results as engineering estimates.');
    return `<div class="sectiontitle">${esc(res.title)}</div>
      <div class="sumgrid">${rows}</div>
      ${utilHTML}
      <p class="note">${esc(note)}</p>
      ${tableHTML(res.table)}
      <div class="sectiontitle">Export</div>
      <div class="exportrow">
        <button class="btn compact" id="btnCsv">CSV Data</button>
        <button class="btn compact" id="btnUnv">UNV Mesh</button>
        <button class="btn compact" id="btnPng">Snapshot PNG</button>
        <button class="btn compact" id="btnRpt">HTML Report</button>
      </div>`;
  }

  function histogramHTML() {
    const key = FS.view.getCurrentField();
    const stats = FS.view.getFieldStats(key);
    const def = result && result.fieldDefs && result.fieldDefs.find((d) => d.key === key);
    const d = def ? def.digits : 2;
    const statsRows = stats ? `
      <div class="sumgrid">
        <div class="k">Sampled nodes</div><div class="v">${stats.count}</div>
        <div class="k">Minimum</div><div class="v">${U.fmt(stats.min, d)} ${esc(def && def.unit || '')}</div>
        <div class="k">Maximum</div><div class="v">${U.fmt(stats.max, d)} ${esc(def && def.unit || '')}</div>
        <div class="k">Mean</div><div class="v">${U.fmt(stats.mean, d)} ${esc(def && def.unit || '')}</div>
        <div class="k">Median</div><div class="v">${U.fmt(stats.median, d)} ${esc(def && def.unit || '')}</div>
        <div class="k">Std. deviation</div><div class="v">${U.fmt(stats.std, d)}</div>
      </div>` : '<p class="hint">No spatial field data for this result.</p>';
    return `<div class="chartwrap"><canvas id="histCanvas"></canvas></div>
      <div class="sectiontitle">Field Statistics</div>
      ${statsRows}
      <div class="sectiontitle">User-Defined Formula (ƒx)</div>
      <div class="field"><span class="flabel">Expression (vars: strain, temp, v, r, z, K, n)</span>
        <input id="quickFormulaIn" type="text" value="v * 1.1" placeholder="e.g. strain * 100">
      </div>
      <button class="btn compact wide" id="btnQuickFormula">Evaluate Custom Contour Field</button>`;
  }

  function doeHTML() {
    const proc = FS.processes[procKey];
    const numParams = proc.params.filter((p) => p.type === 'number');
    const pOpts = numParams.map((p, i) => `<option value="${p.key}" ${i === 0 ? 'selected' : ''}>${esc(p.label)} (${esc(p.unit || '-')})</option>`).join('');
    const first = numParams[0] || { def: 10, min: 1, max: 100 };
    const lo = first.min != null ? Math.max(first.min, first.def * 0.6) : first.def * 0.6;
    const hi = first.max != null ? Math.min(first.max, first.def * 1.4) : first.def * 1.4;
    const tableOut = lastSweep ? `
      <div class="chartwrap" style="margin-top:10px"><canvas id="sweepCanvas"></canvas></div>
      ${tableHTML({
        title: 'DoE Variants',
        cols: [lastSweep.paramLabel, lastSweep.yLabel, 'Peak Field'],
        rows: lastSweep.rows.map((r) => [U.fmt(r.paramVal, 2), U.fmt(r.peakLoad, 1), U.fmt(r.peakField, 3)]),
      })}
      <button class="btn compact wide" id="btnExportSweep" style="margin-top:8px">Export DoE CSV</button>` : '<p class="hint">Run a parameter sweep to evaluate sensitivity across operating bounds.</p>';

    return `<div class="sectiontitle">Design of Experiments (Sweep)</div>
      <label class="field"><span class="flabel">Parameter</span><select id="doeParam">${pOpts}</select></label>
      <div class="inline2">
        <label class="field"><span class="flabel">Min</span><input id="doeMin" type="number" value="${U.fmt(lo, 2)}"></label>
        <label class="field"><span class="flabel">Max</span><input id="doeMax" type="number" value="${U.fmt(hi, 2)}"></label>
      </div>
      <label class="field"><span class="flabel">Variants (steps)</span><input id="doeSteps" type="number" min="3" max="20" value="6"></label>
      <button class="btn primary compact wide" id="btnRunDoe">⚡ Run Parameter Sweep</button>
      <div id="doeResults">${tableOut}</div>`;
  }

  function showResult(res) {
    result = res;
    $('warnHost').innerHTML = warningHTML(res.warnings || []);

    const fs = $('fieldSel');
    fs.innerHTML = res.fieldDefs.map((d) => `<option value="${d.key}">${esc(d.label)}</option>`).join('');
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
      <p class="mini">FLC model: Keeler–Brazier (${esc(getActiveMaterial().name)}). Points on/above red curve split.</p></div>
      <div id="tab-histogram" class="hidden">${histogramHTML()}</div>
      <div id="tab-doe" class="hidden">${doeHTML()}</div>`;

    $('btnCsv').addEventListener('click', () => opts.onExportCSV && opts.onExportCSV(res));
    $('btnPng').addEventListener('click', () => opts.onSnapshot && opts.onSnapshot());
    $('btnUnv').addEventListener('click', () => opts.onExportUNV && opts.onExportUNV(res));
    $('btnRpt').addEventListener('click', () => opts.onExportReport && opts.onExportReport(res));

    bindHistogramEvents();
    bindDoeEvents();

    const slider = $('frameSlider');
    const nFrames = res.frames ? res.frames.length : 0;
    const isStatic = !nFrames;
    slider.max = Math.max(0, nFrames - 1);
    slider.value = 0;
    slider.disabled = !nFrames;
    slider.style.display = isStatic ? 'none' : '';
    ['btnPlay', 'btnStepFirst', 'btnStepPrev', 'btnStepNext'].forEach((id) => {
      const b = $(id);
      if (b) { b.disabled = !nFrames; b.style.display = isStatic ? 'none' : ''; }
    });
    $('frameInfo').style.display = isStatic ? 'none' : '';
    $('playbar').style.display = '';

    $('chartNote').textContent = res.chartNote || 'Orange = load; dashed blue = pressure.';

    switchTab('summary');
    updateFrame(0);
    renderProcessTree();
    renderCompareSubview();
    const mm = FS.view.getMinMax();
    const mmBadge = $('minMaxBadge');
    if (mmBadge && mm) {
      const def = res.fieldDefs[0];
      mmBadge.classList.remove('hidden');
      mmBadge.innerHTML = `<span>Min: <b>${U.fmt(mm.min, def.digits)}</b></span><span>Max: <b>${U.fmt(mm.max, def.digits)}</b></span>`;
    } else if (mmBadge) {
      mmBadge.classList.add('hidden');
    }
  }

  function bindHistogramEvents() {
    const b = $('btnQuickFormula');
    if (!b) return;
    b.addEventListener('click', () => {
      const expr = $('quickFormulaIn').value;
      try {
        const mat = getActiveMaterial();
        FS.view.addCustomField('custom_fx', 'Formula: ' + expr, '', expr, mat);
        const fs = $('fieldSel');
        if (result && result.fieldDefs) {
          fs.innerHTML = result.fieldDefs.map((d) => `<option value="${d.key}">${esc(d.label)}</option>`).join('');
          fs.value = 'custom_fx';
        }
        switchTab('histogram');
        toast('Evaluated custom field');
      } catch (err) {
        toast('Formula error: ' + err.message);
      }
    });
  }

  function bindDoeEvents() {
    const sel = $('doeParam');
    if (sel) {
      sel.addEventListener('change', () => {
        const pd = FS.processes[procKey].params.find((p) => p.key === sel.value);
        if (pd) {
          const cur = parseFloat(($('p_' + pd.key) || {}).value) || pd.def;
          $('doeMin').value = U.fmt(pd.min != null ? Math.max(pd.min, cur * 0.6) : cur * 0.6, 2);
          $('doeMax').value = U.fmt(pd.max != null ? Math.min(pd.max, cur * 1.4) : cur * 1.4, 2);
        }
      });
    }
    const btn = $('btnRunDoe');
    if (btn) {
      btn.addEventListener('click', () => {
        const firstNum = FS.processes[procKey].params.find((x) => x.type === 'number');
        const pKey = ($('doeParam') && $('doeParam').value) || (firstNum && firstNum.key);
        const lo = parseFloat($('doeMin').value);
        const hi = parseFloat($('doeMax').value);
        const steps = U.clamp(parseInt($('doeSteps').value, 10) || 6, 3, 20);
        runSweepStudy(pKey, lo, hi, steps);
      });
    }
    const exp = $('btnExportSweep');
    if (exp && lastSweep) {
      exp.addEventListener('click', () => {
        const csv = `${lastSweep.paramLabel},${lastSweep.yLabel},Peak Field\n` +
          lastSweep.rows.map((r) => `${r.paramVal},${r.peakLoad},${r.peakField}`).join('\n');
        U.download('webforge-doe-sweep.csv', csv, 'text/csv');
        toast('DoE CSV exported');
      });
    }
  }

  function runSweepStudy(pKey, lo, hi, steps) {
    const proc = FS.processes[procKey];
    const pd = proc.params.find((x) => x.key === pKey);
    if (!pd) return null;
    const base = readParams();
    const rows = [];
    let yLabel = 'Peak Load (kN)';
    for (let i = 0; i < steps; i++) {
      const val = steps === 1 ? lo : lo + (hi - lo) * (i / (steps - 1));
      const testParams = Object.assign({}, base.params, { [pKey]: val });
      const res = proc.run(testParams, base.material);
      let peakLoad = 0;
      if (res.frames && res.frames.length) peakLoad = res.frames.reduce((m, f) => Math.max(m, f.load || 0), 0);
      else if (res.chart && res.chart.y && res.chart.y.length) {
        peakLoad = Math.max.apply(null, res.chart.y);
        yLabel = res.chart.yLabel || yLabel;
      }
      const fk = res.fieldDefs && res.fieldDefs[0] && res.fieldDefs[0].key;
      let peakField = 0;
      if (fk) {
        if (res.frames && res.frames.length) {
          const arr = res.frames[res.frames.length - 1].fields[fk] || [];
          for (let j = 0; j < arr.length; j++) peakField = Math.max(peakField, arr[j]);
        } else if (res.profile && res.profile.fields[fk]) {
          for (let j = 0; j < res.profile.fields[fk].length; j++) peakField = Math.max(peakField, res.profile.fields[fk][j]);
        } else if (res.diagram && res.diagram.fields[fk]) {
          for (let j = 0; j < res.diagram.fields[fk].length; j++) peakField = Math.max(peakField, res.diagram.fields[fk][j]);
        }
      }
      rows.push({ paramVal: val, peakLoad, peakField });
    }
    lastSweep = { paramKey: pKey, paramLabel: pd.label, paramUnit: pd.unit, yLabel, rows };
    const pane = $('tab-doe');
    if (pane) {
      pane.innerHTML = doeHTML();
      bindDoeEvents();
      const cv = $('sweepCanvas');
      if (cv) FS.charts.drawSweep(cv, lastSweep);
    }
    log('ok', `DoE sweep complete: ${steps} variants of ${pd.label} [${lo}..${hi}].`);
    return lastSweep;
  }

  function switchTab(name) {
    ['summary', 'chart', 'fld', 'histogram', 'doe'].forEach((t) => {
      const el = $('tab-' + t);
      if (!el) return;
      el.classList.toggle('hidden', t !== name);
    });
    $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    if (!result) return;
    if (name === 'chart' && result.chart) {
      FS.charts.drawLine($('chartCanvas'), result.chart, result.frames ? FS.view.getCurrentFrame() : null);
    }
    if (name === 'fld' && result.fld) {
      FS.charts.drawFLD($('fldCanvas'), result.fld);
    }
    if (name === 'histogram') {
      const pane = $('tab-histogram');
      if (pane) { pane.innerHTML = histogramHTML(); bindHistogramEvents(); }
      const key = FS.view.getCurrentField();
      const def = result.fieldDefs.find((d) => d.key === key);
      const stats = FS.view.getFieldStats(key);
      if (stats && $('histCanvas')) FS.charts.drawHistogram($('histCanvas'), stats, def);
    }
    if (name === 'doe') {
      const pane = $('tab-doe');
      if (pane) { pane.innerHTML = doeHTML(); bindDoeEvents(); }
      if (lastSweep && $('sweepCanvas')) FS.charts.drawSweep($('sweepCanvas'), lastSweep);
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
    const mm = FS.view.getMinMax();
    const mmBadge = $('minMaxBadge');
    if (mmBadge && mm && result.fieldDefs) {
      const key = FS.view.getCurrentField();
      const def = result.fieldDefs.find((d) => d.key === key) || result.fieldDefs[0];
      mmBadge.innerHTML = `<span>Min: <b>${U.fmt(mm.min, def.digits)}</b></span><span>Max: <b>${U.fmt(mm.max, def.digits)}</b></span>`;
    }
  }

  /* ---------------- Center Subviews (Material, Stage Chain, Compare) ---------------- */
  function switchCenterTab(name) {
    document.querySelectorAll('#centerTabs button').forEach((b) => b.classList.toggle('active', b.dataset.ctab === name));
    $('viewport').classList.toggle('hidden', name !== '3d');
    $('viewMaterial').classList.toggle('hidden', name !== 'material');
    $('viewChain').classList.toggle('hidden', name !== 'chain');
    $('viewCompare').classList.toggle('hidden', name !== 'compare');
    if (name === '3d') FS.view.resize();
    if (name === 'material') renderMaterialSubview();
    if (name === 'chain') renderChainSubview();
    if (name === 'compare') renderCompareSubview();
  }

  function renderMaterialSubview() {
    const mat = getActiveMaterial();
    const title = $('matViewTitle'), sub = $('matViewSub');
    if (!title) return;
    const an = FS.materials.anisotropyCoeffs(mat);
    title.textContent = `${mat.name} — Flow Curves & Anisotropy`;
    sub.textContent = `Swift law: K=${mat.K} MPa, n=${mat.n}, m=${mat.m}, T₀=${mat.T0} °C · r̄=${U.fmt(an.rBar, 2)}, Δr=${U.fmt(an.dr, 2)}`;
    const sel = $('anisoModelSel');
    if (sel) sel.value = mat.anisoModel || 'hill48';
    const p = readParamsRaw();
    if ($('flowCurveCanvas')) FS.charts.drawFlowCurve($('flowCurveCanvas'), mat, p.temp != null ? p.temp : mat.T0, 1);
    if ($('anisoDirCanvas')) FS.charts.drawAnisotropy($('anisoDirCanvas'), mat, 'dir');
    if ($('yieldLocusCanvas')) FS.charts.drawAnisotropy($('yieldLocusCanvas'), mat, 'locus');
    const card = $('matPropsCard');
    if (card) {
      const h = FS.materials.hill48Params(mat);
      const comp = FS.materials.composition ? FS.materials.composition(mat) : {};
      const compStr = Object.entries(comp).map(([k, v]) => `${k} ${v}%`).join(' · ');
      card.innerHTML = `<div class="sectiontitle">Mechanical, Thermal &amp; Chemical Datasheet</div>
        <div class="sumgrid">
          <div class="k">Density ρ</div><div class="v">${mat.rho} kg/m³</div>
          <div class="k">Specific heat cp</div><div class="v">${mat.cp} J/kg·K</div>
          <div class="k">Thermal cond. k</div><div class="v">${mat.k || 40} W/m·K</div>
          <div class="k">Young's modulus E</div><div class="v">${mat.E} GPa</div>
          <div class="k">r₀ / r₄₅ / r₉₀</div><div class="v">${U.fmt(h.r0, 2)} / ${U.fmt(h.r45, 2)} / ${U.fmt(h.r90, 2)}</div>
          <div class="k">Hill48 F / G / H / N</div><div class="v">${U.fmt(h.F, 2)} / ${U.fmt(h.G, 2)} / ${U.fmt(h.H, 2)} / ${U.fmt(h.N, 2)}</div>
          <div class="k">Coating / Resistance</div><div class="v">${esc(mat.coating || 'Uncoated (Standard)')}</div>
          <div class="k">Composition</div><div class="v">${esc(compStr)}</div>
        </div>`;
    }
  }

  function addCurrentStage() {
    const p = readParams();
    stageChain.push({
      id: 'st_' + Date.now(),
      process: p.process,
      params: p.params,
      materialKey: p.materialKey,
      material: p.material,
      transfer: true,
      lastResult: null,
    });
    renderProcessTree();
    renderChainSubview();
    log('info', `Added stage #${stageChain.length}: ${FS.processes[p.process].short}.`);
    toast('Stage added to chain');
  }

  function renderChainSubview() {
    const body = $('chainBody');
    if (!body) return;
    if (!stageChain.length) {
      body.innerHTML = '<div class="plot-card"><p class="hint">No stages in chain yet. Click <b>+ Add Active Process</b> to build a multi-stage forming sequence (e.g. Upsetting → Closed-Die Forging, or Deep Drawing → Constrained Springback).</p></div>';
      return;
    }
    body.innerHTML = stageChain.map((st, idx) => {
      const proc = FS.processes[st.process];
      const resInfo = st.lastResult && st.lastResult.summary ? st.lastResult.summary.slice(0, 3).map((s) => `${s.k}: ${s.v}`).join(' · ') : 'Not executed yet';
      return `<div class="chain-card">
        <div class="chain-idx">${idx + 1}</div>
        <div>
          <b>${esc(proc.label)}</b> <small class="unit">(${esc(st.material.name)})</small>
          <div class="hint" style="margin:2px 0 0">${esc(resInfo)}</div>
          <label style="font-size:11px;display:inline-flex;align-items:center;gap:5px;margin-top:4px">
            <input type="checkbox" data-ch-xfer="${idx}" ${st.transfer ? 'checked' : ''}> Transfer strain, temp &amp; geometry from previous stage
          </label>
        </div>
        <div style="display:flex;gap:4px">
          <button class="tinybtn" data-ch-load="${idx}">Load</button>
          <button class="tinybtn" data-ch-up="${idx}">↑</button>
          <button class="tinybtn" data-ch-dn="${idx}">↓</button>
          <button class="tinybtn" data-ch-del="${idx}">✕</button>
        </div>
      </div>`;
    }).join('');
  }

  function runStageChain() {
    if (!stageChain.length) { addCurrentStage(); }
    let prevRes = null, prevParams = null;
    stageChain.forEach((st, idx) => {
      const proc = FS.processes[st.process];
      let p = Object.assign({}, st.params);
      if (idx > 0 && st.transfer && prevRes) {
        p = LIB.transferStageState(prevRes, prevParams, st.process, p);
        st.params = p;
      }
      st.lastResult = proc.run(p, st.material);
      prevRes = st.lastResult;
      prevParams = p;
      log('ok', `Stage ${idx + 1} (${proc.short}) solved.`);
    });
    if (prevRes) {
      const lastSt = stageChain[stageChain.length - 1];
      applyProject({ name: getProjectName(), process: lastSt.process, params: lastSt.params, materialKey: lastSt.materialKey, material: lastSt.material });
      FS.view.setResult(prevRes);
      showResult(prevRes);
    }
    renderChainSubview();
    renderProcessTree();
    toast(`Executed ${stageChain.length}-stage process chain`);
  }

  function captureCompare() {
    if (!result) { toast('Run a simulation first'); return; }
    let img = '';
    try { img = FS.view.screenshot(); } catch (e) { img = ''; }
    baselineSnapshot = {
      title: result.title,
      material: getActiveMaterial().name,
      img,
      summary: (result.summary || []).slice(0, 8),
    };
    renderCompareSubview();
    toast('Pinned current run to 2-Up Compare');
  }

  function renderCompareSubview() {
    const body = $('compareBody');
    if (!body) return;
    const renderCard = (label, snap) => {
      if (!snap) return `<div class="compare-card"><h4>${label}</h4><p class="hint">No run captured yet. Click "Pin Current as Baseline".</p></div>`;
      const rows = snap.summary.map((r) => `<div class="k">${esc(r.k)}</div><div class="v">${esc(r.v)}</div>`).join('');
      return `<div class="compare-card">
        <h4>${esc(label)} — ${esc(snap.title)}</h4>
        <p class="hint">${esc(snap.material)}</p>
        ${snap.img ? `<img src="${snap.img}" alt="${esc(label)}">` : ''}
        <div class="sumgrid">${rows}</div>
      </div>`;
    };
    let curSnap = null;
    if (result) {
      let curImg = '';
      try { curImg = FS.view.screenshot(); } catch (e) { curImg = ''; }
      curSnap = { title: result.title, material: getActiveMaterial().name, img: curImg, summary: (result.summary || []).slice(0, 8) };
    }
    body.innerHTML = renderCard('Baseline (Pinned)', baselineSnapshot) + renderCard('Current Run', curSnap);
  }

  /* ---------------- Modals ---------------- */
  function openProcessCatalog() {
    const modal = $('processModal');
    const grid = $('procModalGrid');
    const search = $('procModalSearch');
    const render = () => {
      const q = (search.value || '').trim().toLowerCase();
      grid.innerHTML = Object.values(FS.processes)
        .filter((p) => !q || (p.label + ' ' + p.desc + ' ' + p.family).toLowerCase().includes(q))
        .map((p) => `<button class="proc-card ${p.key === procKey ? 'active' : ''}" data-pkey="${p.key}">
          <div class="pfam">${esc(p.family)}</div>
          <div class="ptitle">${esc(p.label)}</div>
          <div class="pdesc">${esc(p.desc)}</div>
        </button>`).join('');
    };
    render();
    search.oninput = render;
    modal.classList.remove('hidden');
  }

  function openMaterialModal() {
    const mat = getActiveMaterial();
    const an = FS.materials.anisotropyCoeffs(mat);
    const h = FS.materials.hill48Params(mat);
    const imode = mat.anisoInputMode || 'r-values';
    $('matModalBody').innerHTML = `
      <div class="inline2">
        <label class="field"><span class="flabel">Library material</span><select id="mm_sel">${materialOptions(materialKey)}</select></label>
        <label class="field"><span class="flabel">Anisotropy model</span>
          <select id="mm_aniso">
            <option value="hill48" ${mat.anisoModel !== 'barlat91' ? 'selected' : ''}>Hill 1948 (quadratic)</option>
            <option value="barlat91" ${mat.anisoModel === 'barlat91' ? 'selected' : ''}>Barlat Yld91 (Al / FCC)</option>
          </select>
        </label>
      </div>
      <div class="inline2">
        <label class="field"><span class="flabel">Input mode</span>
          <select id="mm_imode">
            <option value="r-values" ${imode === 'r-values' ? 'selected' : ''}>r-values (r₀, r₄₅, r₉₀)</option>
            <option value="stress" ${imode === 'stress' ? 'selected' : ''}>Stress based (σ₀, σ₄₅, σ₉₀, σb)</option>
            <option value="mixed" ${imode === 'mixed' ? 'selected' : ''}>Mixed approach (r₀, r₉₀, σ₄₅)</option>
            <option value="parameters" ${imode === 'parameters' ? 'selected' : ''}>Parameters (F, G, H, N)</option>
          </select>
        </label>
        <label class="field"><span class="flabel">Coating / Contact model</span>
          <select id="mm_coat">
            <option value="Uncoated" ${mat.coating === 'Uncoated' ? 'selected' : ''}>Uncoated</option>
            <option value="Zn-Phosphate (Kaars)" ${mat.coating === 'Zn-Phosphate (Kaars)' ? 'selected' : ''}>Zn-Phosphate (Kaars)</option>
            <option value="Al-Si Coat (Bay-Wanheim)" ${mat.coating === 'Al-Si Coat (Bay-Wanheim)' ? 'selected' : ''}>Al-Si Coat (Bay-Wanheim)</option>
          </select>
        </label>
      </div>
      <div class="inline2" id="mm_r_fields" style="${imode === 'r-values' || imode === 'mixed' ? '' : 'display:none'}">
        <label class="field"><span class="flabel">r₀ (0°)</span><input id="mm_r0" type="number" step="0.05" min="0.1" max="4" value="${U.fmt(an.r0, 2)}"></label>
        <label class="field"><span class="flabel">r₄₅ (45°)</span><input id="mm_r45" type="number" step="0.05" min="0.1" max="4" value="${U.fmt(an.r45, 2)}"></label>
        <label class="field"><span class="flabel">r₉₀ (90°)</span><input id="mm_r90" type="number" step="0.05" min="0.1" max="4" value="${U.fmt(an.r90, 2)}"></label>
      </div>
      <div class="inline2" id="mm_s_fields" style="${imode === 'stress' || imode === 'mixed' ? '' : 'display:none'}">
        <label class="field"><span class="flabel">σ₀ / σ_ref</span><input id="mm_s0" type="number" step="0.01" value="${mat.sig0Ratio != null ? mat.sig0Ratio : 1.0}"></label>
        <label class="field"><span class="flabel">σ₄₅ / σ_ref</span><input id="mm_s45" type="number" step="0.01" value="${mat.sig45Ratio != null ? mat.sig45Ratio : 1.02}"></label>
        <label class="field"><span class="flabel">σ₉₀ / σ_ref</span><input id="mm_s90" type="number" step="0.01" value="${mat.sig90Ratio != null ? mat.sig90Ratio : 1.04}"></label>
        <label class="field"><span class="flabel">σb / σ_ref</span><input id="mm_sb" type="number" step="0.01" value="${mat.sigBRatio != null ? mat.sigBRatio : 1.08}"></label>
      </div>
      <div class="inline2" id="mm_p_fields" style="${imode === 'parameters' ? '' : 'display:none'}">
        <label class="field"><span class="flabel">Hill F</span><input id="mm_F" type="number" step="0.02" value="${U.fmt(h.F, 3)}"></label>
        <label class="field"><span class="flabel">Hill G</span><input id="mm_G" type="number" step="0.02" value="${U.fmt(h.G, 3)}"></label>
        <label class="field"><span class="flabel">Hill H</span><input id="mm_H" type="number" step="0.02" value="${U.fmt(h.H, 3)}"></label>
        <label class="field"><span class="flabel">Hill N</span><input id="mm_N" type="number" step="0.05" value="${U.fmt(h.N, 3)}"></label>
      </div>`;
    $('mm_sel').addEventListener('change', (e) => {
      materialKey = e.target.value;
      openMaterialModal();
    });
    $('mm_imode').addEventListener('change', (e) => {
      const m = e.target.value;
      $('mm_r_fields').style.display = (m === 'r-values' || m === 'mixed') ? '' : 'none';
      $('mm_s_fields').style.display = (m === 'stress' || m === 'mixed') ? '' : 'none';
      $('mm_p_fields').style.display = (m === 'parameters') ? '' : 'none';
    });
    $('materialModal').classList.remove('hidden');
  }

  function openContactModal() {
    const cRows = contactTable.map((c, idx) => `<tr>
      <td><input type="checkbox" data-ci-act="${idx}" ${c.activated ? 'checked' : ''}></td>
      <td>${esc(c.pair)}</td>
      <td><select data-ci-type="${idx}">
        <option ${c.type === 'Touching' ? 'selected' : ''}>Touching</option>
        <option ${c.type === 'Hybrid' ? 'selected' : ''}>Hybrid</option>
        <option ${c.type === 'Glued' ? 'selected' : ''}>Glued</option>
      </select></td>
      <td><input type="number" step="0.01" min="0" max="1" style="width:65px" data-ci-fric="${idx}" value="${c.friction}"></td>
      <td><input type="number" step="0.01" min="0.001" max="2" style="width:65px" data-ci-tol="${idx}" value="${c.tolerance}"></td>
    </tr>`).join('');
    const sRows = activeSprings.map((sp, idx) => `<tr>
      <td>${esc(sp.name)}</td><td>${sp.count || 1}</td><td>${sp.preload} kN</td><td>${sp.stiffness} N/mm</td>
      <td><button class="tinybtn" data-sp-del="${idx}">✕</button></td>
    </tr>`).join('') || '<tr><td colspan="5">No die springs assigned. Add one below.</td></tr>';
    const spOpts = LIB.dieSprings.map((s) => `<option value="${s.key}">${esc(s.name)} (${s.preload} kN)</option>`).join('');
    $('contactModalBody').innerHTML = `
      <div class="sectiontitle">Contact Pairs</div>
      <div class="tablewrap"><table class="restable">
        <thead><tr><th>On</th><th>Pair</th><th>Type</th><th>Friction</th><th>Tol (mm)</th></tr></thead>
        <tbody>${cRows}</tbody>
      </table></div>
      <div class="sectiontitle">Die Springs</div>
      <div class="tablewrap"><table class="restable">
        <thead><tr><th>Spring</th><th>Qty</th><th>Preload</th><th>Stiffness</th><th></th></tr></thead>
        <tbody>${sRows}</tbody>
      </table></div>
      <div style="display:flex;gap:8px;margin-top:8px;align-items:center">
        <select id="addSpringSel" style="flex:1;background:var(--panel2);color:var(--text);border:1px solid var(--line);padding:5px;border-radius:5px">${spOpts}</select>
        <input id="addSpringQty" type="number" value="2" min="1" max="24" style="width:64px;background:var(--panel2);color:var(--text);border:1px solid var(--line);padding:5px;border-radius:5px">
        <button class="btn compact" id="btnAddSpring">+ Add Spring</button>
      </div>`;
    $('btnAddSpring').addEventListener('click', () => {
      const sp = LIB.dieSprings.find((x) => x.key === $('addSpringSel').value);
      const count = Math.max(1, parseInt($('addSpringQty').value, 10) || 1);
      if (sp) { activeSprings.push(Object.assign({ count }, sp)); openContactModal(); }
    });
    $('contactModal').classList.remove('hidden');
  }

  function openLegendModal() {
    const o = FS.view.getOptions();
    const stats = FS.view.getFieldStats(FS.view.getCurrentField());
    const mn0 = o.rangeOverride ? o.rangeOverride.min : (stats ? stats.min : 0);
    const mx0 = o.rangeOverride ? o.rangeOverride.max : (stats ? stats.max : 1);
    const bandCnt = o.discrete || 12;
    const stepRows = [];
    for (let i = Math.min(bandCnt, 12) - 1; i >= 0; i--) {
      const u = (i + 0.5) / Math.min(bandCnt, 12);
      const c = U.colormap(u, o.colormap, o.discrete, o.swapColors);
      const lim = U.lerp(mn0, mx0, i / Math.min(bandCnt, 12));
      stepRows.push(`<tr><td style="background:rgb(${c[0]},${c[1]},${c[2]});width:28px"></td><td>${U.fmt(lim, 2)}</td></tr>`);
    }
    $('legendModalBody').innerHTML = `
      <div class="inline2">
        <label class="field"><span class="flabel">Color legend</span>
          <select id="lm_map">
            <option value="classic" ${o.colormap === 'classic' ? 'selected' : ''}>Default CAE</option>
            <option value="viridis" ${o.colormap === 'viridis' ? 'selected' : ''}>Viridis</option>
            <option value="inferno" ${o.colormap === 'inferno' ? 'selected' : ''}>Inferno</option>
            <option value="coolwarm" ${o.colormap === 'coolwarm' ? 'selected' : ''}>Cool–Warm</option>
          </select>
        </label>
        <label class="field"><span class="flabel">Colors / bands</span>
          <select id="lm_disc">
            <option value="0" ${o.discrete === 0 ? 'selected' : ''}>Continuous</option>
            <option value="8" ${o.discrete === 8 ? 'selected' : ''}>8 Bands</option>
            <option value="12" ${o.discrete === 12 ? 'selected' : ''}>12 Bands (Default)</option>
            <option value="16" ${o.discrete === 16 ? 'selected' : ''}>16 Bands</option>
            <option value="24" ${o.discrete === 24 ? 'selected' : ''}>24 Bands</option>
          </select>
        </label>
      </div>
      <div class="inline2">
        <label class="field"><span class="flabel">Distribution</span>
          <select id="lm_dist">
            <option value="uniform" ${o.distribution !== 'log' ? 'selected' : ''}>Uniform distribution</option>
            <option value="log" ${o.distribution === 'log' ? 'selected' : ''}>Logarithmic scale</option>
          </select>
        </label>
        <label class="field"><span class="flabel">Number appearance</span>
          <select id="lm_fmt">
            <option value="normal" ${o.numFormat !== 'scientific' ? 'selected' : ''}>normal (0.00)</option>
            <option value="scientific" ${o.numFormat === 'scientific' ? 'selected' : ''}>scientific (1.0e+0)</option>
          </select>
        </label>
      </div>
      <div class="inline2">
        <label class="field"><span class="flabel">Limits From (blank=auto)</span><input id="lm_min" type="number" step="any" value="${o.rangeOverride ? o.rangeOverride.min : ''}"></label>
        <label class="field"><span class="flabel">Limits To (blank=auto)</span><input id="lm_max" type="number" step="any" value="${o.rangeOverride ? o.rangeOverride.max : ''}"></label>
      </div>
      <div class="inline2">
        <label class="field"><span class="flabel">Decimal places (blank=auto)</span><input id="lm_dec" type="number" min="0" max="4" value="${o.decimals != null ? o.decimals : ''}"></label>
        <label style="display:flex;align-items:center;gap:8px;margin-top:14px"><input id="lm_swap" type="checkbox" ${o.swapColors ? 'checked' : ''}> Swap color direction</label>
      </div>
      <div class="tablewrap" style="max-height:110px;overflow-y:auto;margin:6px 0"><table class="restable"><thead><tr><th>Color</th><th>Limit</th></tr></thead><tbody>${stepRows.join('')}</tbody></table></div>
      <div class="sectiontitle">User-Defined Result Formula</div>
      <div class="inline2">
        <label class="field"><span class="flabel">Label</span><input id="lm_fx_lbl" type="text" value="Custom Index"></label>
        <label class="field"><span class="flabel">Unit</span><input id="lm_fx_unit" type="text" value=""></label>
      </div>
      <label class="field"><span class="flabel">Formula (e.g. strain * 100, temp - 20)</span><input id="lm_fx_expr" type="text" placeholder="strain * 100"></label>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn primary compact" id="lm_apply">Apply Legend</button>
        <button class="btn compact" id="lm_eval">Compute Formula Field</button>
      </div>`;
    $('lm_apply').addEventListener('click', () => {
      FS.view.setColormap($('lm_map').value);
      FS.view.setDiscrete($('lm_disc').value);
      FS.view.setDistribution($('lm_dist').value);
      FS.view.setNumFormat($('lm_fmt').value);
      FS.view.setDecimals($('lm_dec').value);
      FS.view.setSwapColors($('lm_swap').checked);
      const mn = parseFloat($('lm_min').value), mx = parseFloat($('lm_max').value);
      FS.view.setRangeOverride(isFinite(mn) && isFinite(mx) ? mn : null, isFinite(mn) && isFinite(mx) ? mx : null);
      $('legendModal').classList.add('hidden');
    });
    $('lm_eval').addEventListener('click', () => {
      const expr = $('lm_fx_expr').value.trim();
      if (!expr) return;
      try {
        FS.view.addCustomField('custom_fx', $('lm_fx_lbl').value || 'Custom', $('lm_fx_unit').value || '', expr, getActiveMaterial());
        const fs = $('fieldSel');
        if (result && result.fieldDefs) {
          fs.innerHTML = result.fieldDefs.map((d) => `<option value="${d.key}">${esc(d.label)}</option>`).join('');
          fs.value = 'custom_fx';
        }
        $('legendModal').classList.add('hidden');
        toast('Custom field plotted');
      } catch (err) { toast('Formula error: ' + err.message); }
    });
    $('legendModal').classList.remove('hidden');
  }

  /* ---------------- Command Dispatcher & Bindings ---------------- */
  function dispatchCommand(cmd) {
    if (!cmd) return;
    if (cmd.startsWith('view:')) { FS.view.setView(cmd.slice(5)); return; }
    if (cmd.startsWith('mode:')) { FS.view.setDisplayMode(cmd.slice(5)); return; }
    if (cmd.startsWith('cutaway:')) { FS.view.setCutaway(parseInt(cmd.slice(8), 10)); return; }
    if (cmd.startsWith('tab:')) { switchCenterTab('3d'); switchTab(cmd.slice(4)); return; }
    if (cmd.startsWith('focusTree:')) {
      document.querySelector('[data-ltab="tree"]').click();
      selectTreeNode(cmd.slice(10));
      return;
    }
    if (cmd.startsWith('focusCatalog:')) {
      document.querySelector('[data-ltab="catalog"]').click();
      $('catFilterSel').value = cmd.slice(13);
      renderCatalog();
      return;
    }
    if (cmd.startsWith('script:')) { runBuiltInScript(cmd.slice(7)); return; }

    switch (cmd) {
      case 'newProject':
        $('projName').value = 'Untitled project';
        stageChain = [];
        activeSprings = [];
        loadProcess('upset');
        opts.onRunRequest && opts.onRunRequest();
        break;
      case 'openProject': opts.onOpenRequest && opts.onOpenRequest(); break;
      case 'saveProject': opts.onSaveRequest && opts.onSaveRequest(); break;
      case 'importCAD': $('cadInput') && $('cadInput').click(); break;
      case 'exportCSV': result && opts.onExportCSV && opts.onExportCSV(result); break;
      case 'exportUNV': result && opts.onExportUNV && opts.onExportUNV(result); break;
      case 'exportDeck': {
        const p = readParams();
        const deck = LIB.exportSolverDeck(getProjectName(), p.process, p.params, p.material, contactTable, activeSprings, {
          preStrain: icState.preStrain, relDensity: icState.relDensity, dieTemp: icState.dieTemp,
          mesher: mesherType, edgeAngle: sheetEdgeAngle, refineBox: refineBoxMode,
        });
        U.download(getProjectName().replace(/\s+/g, '-') + '.dat', deck, 'text/plain');
        toast('Exported solver deck (.dat)');
        break;
      }
      case 'exportPNG': opts.onSnapshot && opts.onSnapshot(); break;
      case 'exportReport': result && opts.onExportReport && opts.onExportReport(result); break;
      case 'resetDefaults': loadProcess(procKey); toast('Reset defaults'); break;
      case 'copySummary':
        if (result && result.summary && navigator.clipboard) {
          navigator.clipboard.writeText(result.summary.map((r) => `${r.k}: ${r.v}`).join('\n')).then(() => toast('Summary copied'));
        }
        break;
      case 'toggleTheme': document.body.classList.toggle('theme-dark'); break;
      case 'toggleDies': FS.view.setShowDies(!FS.view.getOptions().showDies); break;
      case 'toggleGrid': FS.view.setShowGrid(!FS.view.getOptions().showGrid); break;
      case 'toggleAxes': FS.view.setShowAxes(!FS.view.getOptions().showAxes); break;
      case 'toggleMinMax': FS.view.setShowMinMax(!FS.view.getOptions().showMinMax); break;
      case 'toggleClipBar': $('clipBar').classList.toggle('hidden'); break;
      case 'openLegendModal':
      case 'openFormulaModal': openLegendModal(); break;
      case 'openProcessCatalog': openProcessCatalog(); break;
      case 'openMaterialLib': openMaterialModal(); break;
      case 'openContactModal': openContactModal(); break;
      case 'openGeomModal': openGeomModal(); break;
      case 'openEmModal': openEmModal(); break;
      case 'tile:single': setTileMode('single'); break;
      case 'tile:split': setTileMode('split'); break;
      case 'tile:grid': setTileMode('grid'); break;
      case 'addStage': addCurrentStage(); switchCenterTab('chain'); break;
      case 'spawnSpringback':
        if (result) {
          const curP = readParamsRaw();
          const nextP = LIB.transferStageState(result, curP, 'springback', {});
          loadProcess('springback');
          Object.keys(nextP).forEach((k) => { if ($('p_' + k)) $('p_' + k).value = nextP[k]; });
          opts.onRunRequest && opts.onRunRequest();
          toast('Chained Constrained Springback');
        }
        break;
      case 'modelCheck': {
        const p = readParams();
        const chk = LIB.runModelCheck(p.process, p.params, p.material, contactTable, activeSprings);
        renderModelCheck(chk);
        openBottomTab('check');
        toast(chk.ok ? 'Model Check passed' : 'Model Check found errors');
        break;
      }
      case 'runSim': opts.onRunRequest && opts.onRunRequest(); break;
      case 'runChain': switchCenterTab('chain'); runStageChain(); break;
      case 'stopPlay': opts.onStopPlay && opts.onStopPlay(); break;
      case 'openDoE': switchCenterTab('3d'); switchTab('doe'); break;
      case 'saveViewPreset': {
        const name = (result ? result.title : procKey) + ' #' + (savedPresets.length + 1);
        savedPresets.unshift({ name, settings: FS.view.getViewSettings() });
        savePresetsStorage();
        renderCatalog();
        toast('Saved view preset to Object Catalog');
        break;
      }
      case 'captureCompare': captureCompare(); switchCenterTab('compare'); break;
      case 'toggleDockLeft': $('main').classList.toggle('hide-left'); FS.view.resize(); break;
      case 'toggleDockRight': $('main').classList.toggle('hide-right'); FS.view.resize(); break;
      case 'toggleDockBottom': toggleBottomDock(); break;
      case 'resetLayout':
        $('main').classList.remove('hide-left', 'hide-right');
        FS.view.resize();
        break;
      case 'openAbout': $('aboutModal').classList.remove('hidden'); break;
      case 'openConsole': openBottomTab('console'); break;
      case 'showShortcuts':
        log('info', 'Shortcuts: F5=Run, F7=Model Check, Space=Play/Pause, Ctrl+O=Open, Ctrl+S=Save');
        openBottomTab('log');
        break;
    }
  }

  function runBuiltInScript(kind) {
    openBottomTab('console');
    if (kind === 'batchAll') {
      const out = $('consoleOut');
      const keys = Object.keys(FS.processes);
      let ok = 0;
      keys.forEach((k) => {
        const res = FS.processes[k].run(FS.processes[k].params.reduce((a, p) => { a[p.key] = p.def; return a; }, {}), getActiveMaterial());
        if (res) ok++;
      });
      if (out) out.innerHTML += `<div>[Script] Batch executed ${ok}/${keys.length} processes cleanly.</div>`;
      log('ok', `Automation batch: ${ok}/${keys.length} processes verified.`);
    } else if (kind === 'frictionSweep') {
      const pKey = $('p_friction') ? 'friction' : ($('p_mu') ? 'mu' : FS.processes[procKey].params.find((x) => x.type === 'number').key);
      runSweepStudy(pKey, 0.05, 0.4, 6);
      switchTab('doe');
    } else if (kind === 'autoReport') {
      if (result && opts.onExportReport) opts.onExportReport(result);
    }
  }

  function execConsoleCommand(line) {
    const out = $('consoleOut');
    const print = (txt) => { if (out) { out.innerHTML += `<div>${esc(txt)}</div>`; out.scrollTop = out.scrollHeight; } };
    print('> ' + line);
    const m = line.trim().match(/^(\w+)\s*\((.*)\)\s*;?$/);
    if (!m) { print('Syntax: fn(args) — e.g. run(), setParam("friction", 0.2), setMaterial("42crmo4"), sweep("reduction", 20, 70, 6)'); return; }
    const fn = m[1];
    const args = m[2].trim() ? m[2].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')) : [];
    if (fn === 'run') { opts.onRunRequest && opts.onRunRequest(); print('Solved.'); }
    else if (fn === 'setParam' && args.length >= 2) {
      const el = $('p_' + args[0]);
      if (el) { el.value = args[1]; print(`Set ${args[0]} = ${args[1]}`); }
      else print('Unknown parameter: ' + args[0]);
    } else if (fn === 'setMaterial' && args[0]) {
      applyCatalogItem('material', args[0]); print('Material set: ' + args[0]);
    } else if (fn === 'sweep' && args.length >= 4) {
      const sw = runSweepStudy(args[0], parseFloat(args[1]), parseFloat(args[2]), parseInt(args[3], 10));
      switchTab('doe');
      print(sw ? `Sweep complete (${sw.rows.length} rows).` : 'Invalid sweep parameter.');
    } else if (fn === 'runChain') { runStageChain(); print('Chain solved.'); }
    else if (fn === 'exportCSV') { result && opts.onExportCSV && opts.onExportCSV(result); print('Exported CSV.'); }
    else if (fn === 'exportUNV') { result && opts.onExportUNV && opts.onExportUNV(result); print('Exported UNV.'); }
    else if (fn === 'exportDeck') { dispatchCommand('exportDeck'); print('Exported .dat solver deck.'); }
    else if (fn === 'postProcessAll') { runStageChain(); dispatchCommand('exportReport'); print('Post-processed all stages.'); }
    else print('Unknown command: ' + fn);
  }

  function setTileMode(mode) {
    tileMode = mode || 'single';
    const mdi = $('mdiContainer');
    if (mdi) {
      mdi.classList.toggle('tile-split', tileMode === 'split');
      mdi.classList.toggle('tile-grid', tileMode === 'grid');
    }
    document.querySelectorAll('#centerTabs [data-tile]').forEach((b) => b.classList.toggle('active', b.dataset.tile === tileMode));
    if (tileMode !== 'single') {
      renderMaterialSubview();
      renderChainSubview();
      renderCompareSubview();
    }
    FS.view.resize();
  }

  function openGeomModal() {
    const o = FS.view.getOptions();
    $('geomModalBody').innerHTML = `
      <div class="inline2">
        <label class="field"><span class="flabel">Meshing algorithm</span>
          <select id="gm_mesher">
            <option value="AdvancingFrontQuad" ${mesherType === 'AdvancingFrontQuad' ? 'selected' : ''}>Advancing Front Quad (2D)</option>
            <option value="Sheetmesher" ${mesherType === 'Sheetmesher' ? 'selected' : ''}>Sheetmesher (Top/Side/Bottom)</option>
            <option value="Hexahedral" ${mesherType === 'Hexahedral' ? 'selected' : ''}>Hexahedral Overlay (3D)</option>
            <option value="Tetrahedral" ${mesherType === 'Tetrahedral' ? 'selected' : ''}>Tetrahedral (3D)</option>
          </select>
        </label>
        <label class="field"><span class="flabel">Expand 3D sector</span>
          <select id="gm_sector">
            <option value="360" ${o.cutawayDeg === 360 ? 'selected' : ''}>360° Full revolution</option>
            <option value="270" ${o.cutawayDeg === 270 ? 'selected' : ''}>270° Cutaway</option>
            <option value="180" ${o.cutawayDeg === 180 ? 'selected' : ''}>180° Half symmetry</option>
          </select>
        </label>
      </div>
      <div class="sectiontitle">Sheetmesher Surface Sides (Top / Side / Bottom)</div>
      <div class="inline2">
        <label class="field"><span class="flabel">Edge angle threshold (°)</span><input id="gm_edge" type="number" min="5" max="85" value="${sheetEdgeAngle}"></label>
        <label style="display:flex;align-items:center;gap:8px;margin-top:14px"><input id="gm_side_on" type="checkbox" ${sheetSideMode ? 'checked' : ''}> Show Top/Side/Bottom side detection</label>
      </div>
      <div class="sectiontitle">Mesh Refinement Box</div>
      <div class="inline2">
        <label class="field"><span class="flabel">Refinement box type</span>
          <select id="gm_ref_type">
            <option value="None" ${refineBoxMode === 'None' ? 'selected' : ''}>None</option>
            <option value="Cartesian" ${refineBoxMode === 'Cartesian' ? 'selected' : ''}>RefinementBoxCartesian</option>
            <option value="Cylindrical" ${refineBoxMode === 'Cylindrical' ? 'selected' : ''}>RefinementBoxCylindrical</option>
          </select>
        </label>
        <label class="field"><span class="flabel">Box size (mm)</span><input id="gm_ref_sz" type="number" min="5" max="500" value="${refineBoxSize}"></label>
      </div>
      <div class="sectiontitle">Scale / Enlarge Active Dimensions</div>
      <label class="field"><span class="flabel">Scale factor (1.0 = unchanged)</span><input id="gm_scale" type="number" step="0.05" min="0.1" max="10" value="1.0"></label>`;
    $('geomModal').classList.remove('hidden');
  }

  function openEmModal() {
    const tblStr = (emState.table || []).map((r) => `${r[0]},${r[1]}`).join('; ');
    $('emModalBody').innerHTML = `
      <div class="sectiontitle">ElectroMagnetic (Resistance Welding)</div>
      <div class="inline2">
        <label class="field"><span class="flabel">Current source mode</span>
          <select id="em_mode">
            <option value="Constant" ${emState.mode === 'Constant' ? 'selected' : ''}>Constant</option>
            <option value="Table" ${emState.mode === 'Table' ? 'selected' : ''}>Table (time–current)</option>
          </select>
        </label>
        <label class="field"><span class="flabel">Process efficiency (0–1)</span><input id="em_eff" type="number" step="0.02" min="0.1" max="1" value="${emState.efficiency}"></label>
      </div>
      <label class="field"><span class="flabel">Constant current (kA)</span><input id="em_cur" type="number" step="0.5" min="1" max="40" value="${emState.current}"></label>
      <label class="field"><span class="flabel">Time–Current table (ms,kA; …)</span><input id="em_tbl" type="text" value="${esc(tblStr)}"></label>
      <div class="sectiontitle">Initial Conditions &amp; Die Thermal</div>
      <div class="inline2">
        <label class="field"><span class="flabel">Initial pre-strain ε₀</span><input id="ic_eps" type="number" step="0.02" min="0" max="2" value="${icState.preStrain}"></label>
        <label class="field"><span class="flabel">Relative density (0.5–1.0)</span><input id="ic_rho" type="number" step="0.02" min="0.5" max="1" value="${icState.relDensity}"></label>
      </div>
      <label class="field"><span class="flabel">Die / tool temperature (°C)</span><input id="ic_tdie" type="number" step="10" min="0" max="800" value="${icState.dieTemp}"></label>`;
    $('emModal').classList.remove('hidden');
  }

  /* ---------------- UI Event Wiring ---------------- */
  function bindTabs() {
    $('tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) switchTab(b.dataset.tab);
    });
  }

  function bindLeftNav() {
    $('leftSubTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      $('leftSubTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
      $('leftTreePane').classList.toggle('hidden', b.dataset.ltab !== 'tree');
      $('leftCatalogPane').classList.toggle('hidden', b.dataset.ltab !== 'catalog');
    });
    $('processTree').addEventListener('click', (e) => {
      const n = e.target.closest('.tree-node');
      if (n) selectTreeNode(n.dataset.tnode);
    });
    // Right-click context menu on Process Tree
    $('processTree').addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const ctx = $('treeContextMenu');
      if (!ctx) return;
      ctx.style.left = Math.min(window.innerWidth - 225, e.clientX) + 'px';
      ctx.style.top = Math.min(window.innerHeight - 260, e.clientY) + 'px';
      ctx.classList.remove('hidden');
    });
    if ($('treeContextMenu')) {
      $('treeContextMenu').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        $('treeContextMenu').classList.add('hidden');
        const c = b.dataset.ctx;
        if (c === 'props') { filterByNode = false; applyNodeFilter(); }
        else if (c === 'rename') {
          const next = typeof prompt === 'function' ? prompt('Stage name:', stageLabel) : stageLabel;
          if (next) { stageLabel = next; renderProcessTree(); }
        } else if (c === 'dup') { dispatchCommand('addStage'); }
        else if (c === 'geom') { openGeomModal(); }
        else if (c === 'em') { openEmModal(); }
        else if (c === 'modelView') { switchCenterTab('3d'); FS.view.setDisplayMode('shaded-wire'); FS.view.setShowDies(true); }
        else if (c === 'resultView') { switchCenterTab('3d'); FS.view.setDisplayMode('shaded'); }
        else if (c === 'report') { dispatchCommand('exportReport'); }
        else if (c === 'check') { dispatchCommand('modelCheck'); }
        else if (c === 'run') { dispatchCommand('runSim'); }
        else if (c === 'springback') { dispatchCommand('spawnSpringback'); }
      });
      document.addEventListener('click', () => $('treeContextMenu').classList.add('hidden'));
    }

    // HTML5 Drag & Drop from Object Catalog onto Process Tree or 3D Viewport
    $('objectCatalog').addEventListener('dragstart', (e) => {
      const it = e.target.closest('.cat-item');
      if (!it || !e.dataTransfer) return;
      e.dataTransfer.setData('text/plain', JSON.stringify({ kind: it.dataset.ckind, key: it.dataset.ckey }));
    });
    [$('processTree'), $('viewport')].forEach((target) => {
      if (!target) return;
      target.addEventListener('dragover', (e) => { e.preventDefault(); target.classList.add('drop-target'); });
      target.addEventListener('dragleave', () => target.classList.remove('drop-target'));
      target.addEventListener('drop', (e) => {
        e.preventDefault();
        target.classList.remove('drop-target');
        try {
          const d = JSON.parse(e.dataTransfer.getData('text/plain'));
          if (d && d.kind && d.key) applyCatalogItem(d.kind, d.key);
        } catch (err) { /* ignore non-catalog drops */ }
      });
    });

    $('objectCatalog').addEventListener('click', (e) => {
      const it = e.target.closest('.cat-item');
      if (it) applyCatalogItem(it.dataset.ckind, it.dataset.ckey);
    });
    $('catSearch').addEventListener('input', renderCatalog);
    $('catFilterSel').addEventListener('change', renderCatalog);
    $('btnAllParams').addEventListener('click', () => {
      filterByNode = !filterByNode;
      applyNodeFilter();
    });
    $('btnProcCatalogInline').addEventListener('click', openProcessCatalog);
  }

  function bindCenterTabs() {
    $('centerTabs').addEventListener('click', (e) => {
      const tb = e.target.closest('[data-tile]');
      if (tb) { setTileMode(tb.dataset.tile); return; }
      const b = e.target.closest('button[data-ctab]');
      if (b) { setTileMode('single'); switchCenterTab(b.dataset.ctab); }
    });
    const am = $('anisoModelSel');
    if (am) am.addEventListener('change', () => {
      customAniso[materialKey] = Object.assign(customAniso[materialKey] || {}, { anisoModel: am.value });
      renderMaterialSubview();
    });
    $('btnOpenMatModal').addEventListener('click', openMaterialModal);
    $('btnChainAdd').addEventListener('click', addCurrentStage);
    $('btnChainRun').addEventListener('click', runStageChain);
    $('chainBody').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.chDel != null) { stageChain.splice(+b.dataset.chDel, 1); renderChainSubview(); renderProcessTree(); }
      if (b.dataset.chUp != null && +b.dataset.chUp > 0) {
        const i = +b.dataset.chUp;
        [stageChain[i - 1], stageChain[i]] = [stageChain[i], stageChain[i - 1]];
        renderChainSubview();
      }
      if (b.dataset.chDn != null && +b.dataset.chDn < stageChain.length - 1) {
        const i = +b.dataset.chDn;
        [stageChain[i], stageChain[i + 1]] = [stageChain[i + 1], stageChain[i]];
        renderChainSubview();
      }
      if (b.dataset.chLoad != null) {
        const st = stageChain[+b.dataset.chLoad];
        if (st) { applyProject({ name: getProjectName(), process: st.process, params: st.params, materialKey: st.materialKey, material: st.material }); opts.onRunRequest && opts.onRunRequest(); }
      }
    });
    $('chainBody').addEventListener('change', (e) => {
      if (e.target.dataset.chXfer != null) stageChain[+e.target.dataset.chXfer].transfer = e.target.checked;
    });
    $('btnPinBaseline').addEventListener('click', captureCompare);
  }

  function toggleBottomDock(forceExpand) {
    const dock = $('bottomDock');
    const col = forceExpand ? false : !dock.classList.contains('collapsed');
    dock.classList.toggle('collapsed', col);
    $('btnToggleBottom').textContent = col ? '▲ Expand' : '▼ Collapse';
    FS.view.resize();
  }

  function openBottomTab(name) {
    toggleBottomDock(true);
    document.querySelectorAll('#bottomTabs button').forEach((b) => b.classList.toggle('active', b.dataset.btab === name));
    ['log', 'check', 'console'].forEach((k) => $('bpane-' + k).classList.toggle('hidden', k !== name));
  }

  function bindBottomDock() {
    $('bottomTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) openBottomTab(b.dataset.btab);
    });
    $('btnToggleBottom').addEventListener('click', () => toggleBottomDock());
    $('btnClearLog').addEventListener('click', () => { logEntries = []; $('logHost').innerHTML = ''; });
    $('btnConsoleRun').addEventListener('click', () => {
      const inp = $('consoleIn');
      if (inp.value.trim()) { execConsoleCommand(inp.value); inp.value = ''; }
    });
    $('consoleIn').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { $('btnConsoleRun').click(); }
    });
  }

  function bindMenusAndRibbon() {
    // Menu dropdowns
    $('menubar').addEventListener('click', (e) => {
      const btn = e.target.closest('.menu-btn');
      if (btn) {
        const item = btn.parentElement;
        const was = item.classList.contains('open');
        document.querySelectorAll('.menu-item.open').forEach((m) => m.classList.remove('open'));
        if (!was) item.classList.add('open');
        e.stopPropagation();
        return;
      }
      const cmdBtn = e.target.closest('[data-cmd]');
      if (cmdBtn) {
        document.querySelectorAll('.menu-item.open').forEach((m) => m.classList.remove('open'));
        dispatchCommand(cmdBtn.dataset.cmd);
      }
    });
    document.addEventListener('click', () => document.querySelectorAll('.menu-item.open').forEach((m) => m.classList.remove('open')));

    // Ribbon tabs & buttons
    $('ribbonTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      $('ribbonTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
      document.querySelectorAll('.ribbon-pane').forEach((p) => p.classList.toggle('active', p.dataset.rp === b.dataset.rtab));
    });
    $('ribbonPanels').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cmd]');
      if (b) dispatchCommand(b.dataset.cmd);
    });

    // Viewport extra tools + legend + clip
    $('viewTools').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.vact === 'wire') {
        const modes = ['shaded', 'shaded-wire', 'wireframe', 'xray'];
        const cur = FS.view.getOptions().displayMode;
        const next = modes[(modes.indexOf(cur) + 1) % modes.length];
        FS.view.setDisplayMode(next);
        b.textContent = next === 'shaded' ? 'Mesh' : next === 'shaded-wire' ? 'Edges' : next === 'wireframe' ? 'Wire' : 'XRay';
      } else if (b.dataset.vact === 'cut') {
        const degs = [360, 270, 180];
        const cur = FS.view.getOptions().cutawayDeg;
        const next = degs[(degs.indexOf(cur) + 1) % degs.length];
        FS.view.setCutaway(next);
        b.textContent = next + '°';
      } else if (b.dataset.vact === 'clip') {
        $('clipBar').classList.toggle('hidden');
      } else if (b.dataset.vact === 'dies') {
        FS.view.setShowDies(!FS.view.getOptions().showDies);
      }
    });
    $('clipAxisSel').addEventListener('change', () => FS.view.setClip($('clipAxisSel').value, $('clipPosSlider').value / 100));
    $('clipPosSlider').addEventListener('input', () => FS.view.setClip($('clipAxisSel').value, $('clipPosSlider').value / 100));
    $('legend').addEventListener('click', openLegendModal);
    $('btnFormulaQuick').addEventListener('click', openLegendModal);
    $('btnCheck').addEventListener('click', () => dispatchCommand('modelCheck'));
  }

  function bindModals() {
    document.querySelectorAll('.modal .modalbg').forEach((bg) => {
      bg.addEventListener('click', () => bg.parentElement.classList.add('hidden'));
    });
    $('btnProcModalClose').addEventListener('click', () => $('processModal').classList.add('hidden'));
    $('procModalGrid').addEventListener('click', (e) => {
      const c = e.target.closest('.proc-card');
      if (!c) return;
      loadProcess(c.dataset.pkey);
      if (opts.onProcessChange) opts.onProcessChange(c.dataset.pkey);
      $('processModal').classList.add('hidden');
      opts.onRunRequest && opts.onRunRequest();
    });

    $('btnMatModalClose').addEventListener('click', () => $('materialModal').classList.add('hidden'));
    $('btnMatModalApply').addEventListener('click', () => {
      customAniso[materialKey] = {
        r0: parseFloat($('mm_r0').value) || 1,
        r45: parseFloat($('mm_r45').value) || 1,
        r90: parseFloat($('mm_r90').value) || 1,
        sig0Ratio: parseFloat($('mm_s0').value) || 1,
        sig45Ratio: parseFloat($('mm_s45').value) || 1.02,
        sig90Ratio: parseFloat($('mm_s90').value) || 1.04,
        sigBRatio: parseFloat($('mm_sb').value) || 1.08,
        hillF: parseFloat($('mm_F').value),
        hillG: parseFloat($('mm_G').value),
        hillH: parseFloat($('mm_H').value),
        hillN: parseFloat($('mm_N').value),
        anisoInputMode: $('mm_imode').value,
        anisoModel: $('mm_aniso').value,
        coating: $('mm_coat').value,
      };
      loadProcess(procKey);
      $('materialModal').classList.add('hidden');
      opts.onRunRequest && opts.onRunRequest();
    });

    $('btnContactModalClose').addEventListener('click', () => $('contactModal').classList.add('hidden'));
    $('contactModalBody').addEventListener('click', (e) => {
      const d = e.target.closest('[data-sp-del]');
      if (d) { activeSprings.splice(+d.dataset.spDel, 1); openContactModal(); }
    });
    $('btnContactModalApply').addEventListener('click', () => {
      contactTable.forEach((c, idx) => {
        const act = document.querySelector(`[data-ci-act="${idx}"]`);
        const typ = document.querySelector(`[data-ci-type="${idx}"]`);
        const fr = document.querySelector(`[data-ci-fric="${idx}"]`);
        const tol = document.querySelector(`[data-ci-tol="${idx}"]`);
        if (act) c.activated = act.checked;
        if (typ) c.type = typ.value;
        if (fr) c.friction = parseFloat(fr.value) || 0;
        if (tol) c.tolerance = parseFloat(tol.value) || 0.05;
      });
      $('contactModal').classList.add('hidden');
      renderProcessTree();
      dispatchCommand('modelCheck');
    });

    $('btnLegendModalClose').addEventListener('click', () => $('legendModal').classList.add('hidden'));

    if ($('btnGeomModalClose')) $('btnGeomModalClose').addEventListener('click', () => $('geomModal').classList.add('hidden'));
    if ($('btnGeomModalApply')) $('btnGeomModalApply').addEventListener('click', () => {
      mesherType = $('gm_mesher').value;
      const sector = parseInt($('gm_sector').value, 10) || 360;
      FS.view.setCutaway(sector);
      sheetEdgeAngle = parseFloat($('gm_edge').value) || 40;
      sheetSideMode = $('gm_side_on').checked;
      FS.view.setSheetmesherPreview(sheetSideMode, sheetEdgeAngle);
      refineBoxMode = $('gm_ref_type').value;
      refineBoxSize = parseFloat($('gm_ref_sz').value) || 30;
      FS.view.setRefinementBox(refineBoxMode, refineBoxSize);
      const scale = parseFloat($('gm_scale').value) || 1;
      if (Math.abs(scale - 1) > 1e-4) {
        ['d0', 'h0', 'd1', 'dia', 'w', 'h', 't0', 'billet', 'cupD', 'cupH'].forEach((k) => {
          const el = $('p_' + k);
          if (el) el.value = U.fmt((parseFloat(el.value) || 0) * scale, 2);
        });
      }
      $('geomModal').classList.add('hidden');
      renderProcessTree();
      toast('Updated geometry & mesh settings');
    });

    if ($('btnEmModalClose')) $('btnEmModalClose').addEventListener('click', () => $('emModal').classList.add('hidden'));
    if ($('btnEmModalApply')) $('btnEmModalApply').addEventListener('click', () => {
      emState.mode = $('em_mode').value;
      emState.efficiency = U.clamp(parseFloat($('em_eff').value) || 0.9, 0.1, 1);
      emState.current = parseFloat($('em_cur').value) || 9.5;
      if ($('p_current')) $('p_current').value = emState.current;
      icState.preStrain = parseFloat($('ic_eps').value) || 0;
      icState.relDensity = U.clamp(parseFloat($('ic_rho').value) || 1, 0.5, 1);
      icState.dieTemp = parseFloat($('ic_tdie').value) || 20;
      if ($('p_epsPre')) $('p_epsPre').value = icState.preStrain;
      $('emModal').classList.add('hidden');
      renderProcessTree();
      toast('Saved ElectroMagnetic & Initial Conditions');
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

  function setProjectName(name) { $('projName').value = name; renderProcessTree(); }
  function getProjectName() { return $('projName').value || 'Untitled project'; }

  function getProjectExtras() {
    return { contactTable, springs: activeSprings, stageChain };
  }

  function onFrameSlider(cb) { $('frameSlider').addEventListener('input', (e) => cb(parseInt(e.target.value, 10))); }
  function onFieldChange(cb) { $('fieldSel').addEventListener('change', (e) => cb(e.target.value)); }
  function onRun(cb) { $('btnRun').addEventListener('click', cb); $('btnRun2').addEventListener('click', cb); }
  function onSave(cb) { $('btnSave').addEventListener('click', cb); }
  function onOpen(cb) { $('btnOpen').addEventListener('click', cb); }

  function setImportedCAD(cad) {
    importedCAD = cad;
    if (cad && cad.bounds) {
      const b = cad.bounds;
      if ($('p_d0')) $('p_d0').value = U.fmt(Math.max(b.dx, b.dz), 1);
      if ($('p_h0')) $('p_h0').value = U.fmt(b.dy, 1);
      if ($('p_w')) $('p_w').value = U.fmt(b.dx, 1);
      if ($('p_h')) $('p_h').value = U.fmt(b.dz, 1);
      log('ok', `Imported CAD "${cad.name}": ${cad.triangles} triangles (${U.fmt(b.dx, 1)} × ${U.fmt(b.dy, 1)} × ${U.fmt(b.dz, 1)} mm).`);
    }
    renderProcessTree();
  }

  return {
    init, loadProcess, readParams, applyProject, showResult, switchTab, updateFrame,
    switchCenterTab, renderModelCheck, log, getProjectExtras, setImportedCAD,
    setStatus, toast, setBusy, getProjectName, setProjectName,
    onFrameSlider, onFieldChange, onRun, onSave, onOpen,
  };
})();
