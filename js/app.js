/* WebForge — application wiring. */
'use strict';

FS.app = (function () {
  const U = FS.util;
  const LIB = FS.libraries;
  let project = null;
  let result = null;
  let playing = false;
  let playTimer = null;
  const $ = (id) => document.getElementById(id);
  const TAURI = (typeof window !== 'undefined' && window.__TAURI__) ? window.__TAURI__ : null;
  const invoke = TAURI && TAURI.core && TAURI.core.invoke ? TAURI.core.invoke.bind(TAURI.core) : null;
  const isDesktop = !!invoke;

  function boot() {
    FS.view.init();

    FS.ui.init({
      onProcessChange: () => { stopPlay(); FS.ui.setStatus('Process changed — press Run.'); },
      onMaterialChange: () => { stopPlay(); FS.ui.setStatus('Material changed — press Run.'); },
      onExportCSV: exportCSV,
      onExportUNV: exportUNV,
      onExportReport: exportReport,
      onSnapshot: snapshot,
      onRunRequest: run,
      onOpenRequest: openProject,
      onSaveRequest: save,
      onStopPlay: stopPlay,
    });

    FS.ui.onRun(run);
    FS.ui.onFrameSlider((i) => { stopPlay(); showFrame(i); });
    FS.ui.onFieldChange((key) => { FS.view.setField(key); FS.ui.updateFrame(FS.view.getCurrentFrame()); });

    FS.ui.onSave(save);
    FS.ui.onOpen(openProject);
    $('fileInput').addEventListener('change', openFile);
    if ($('cadInput')) $('cadInput').addEventListener('change', openCADFile);

    // Drop a .forge.json on the window to open it (desktop shell only).
    if (isDesktop && TAURI.event && TAURI.event.listen) {
      try {
        TAURI.event.listen('tauri://drag-drop', (e) => {
          const paths = e && e.payload && e.payload.paths;
          if (!paths || !paths.length) return;
          const file = paths.find((p) => /\.json$/i.test(p));
          if (!file) return;
          invoke('read_text', { path: file })
            .then(loadProjectText)
            .catch((err) => FS.ui.toast('Could not read project: ' + err));
        });
      } catch (err) { /* drag-drop is optional */ }
    }

    $('viewTools').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b && b.dataset.view) FS.view.setView(b.dataset.view);
    });

    $('btnPlay').addEventListener('click', togglePlay);
    if ($('btnStepFirst')) $('btnStepFirst').addEventListener('click', () => { stopPlay(); showFrame(0); });
    if ($('btnStepPrev')) $('btnStepPrev').addEventListener('click', () => { stopPlay(); showFrame(Math.max(0, FS.view.getCurrentFrame() - 1)); });
    if ($('btnStepNext')) $('btnStepNext').addEventListener('click', () => {
      stopPlay();
      const max = Math.max(0, FS.view.getFrameCount() - 1);
      showFrame(Math.min(max, FS.view.getCurrentFrame() + 1));
    });

    window.addEventListener('resize', () => {
      const t = $('tab-chart');
      if (t && !t.classList.contains('hidden') && result && result.chart) {
        FS.charts.drawLine($('chartCanvas'), result.chart, FS.view.getCurrentFrame());
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); openProject(); return; }
      if (e.key === 'F5') { e.preventDefault(); run(); return; }
      if (e.key === 'F7') {
        e.preventDefault();
        const p = FS.ui.readParams();
        const ex = FS.ui.getProjectExtras();
        FS.ui.renderModelCheck(LIB.runModelCheck(p.process, p.params, p.material, ex.contactTable, ex.springs));
        return;
      }
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    });

    renderRecentList();
    FS.ui.setStatus('Ready. Choose a process and press Run.');
    setTimeout(run, 120);
  }

  function run() {
    const p = FS.ui.readParams();
    const extras = FS.ui.getProjectExtras();
    const chk = LIB.runModelCheck(p.process, p.params, p.material, extras.contactTable, extras.springs);
    FS.ui.renderModelCheck(chk);

    stopPlay();
    FS.ui.setBusy(true);
    FS.ui.setStatus('Solving ' + FS.processes[p.process].short + '…');
    FS.ui.log('info', `Starting ${FS.processes[p.process].label} (${p.material.name})…`);
    setTimeout(() => {
      try {
        const t0 = performance.now();
        const res = FS.processes[p.process].run(p.params, p.material);
        const ms = performance.now() - t0;
        result = res;
        project = {
          format: 'webforge-project', version: 2,
          name: FS.ui.getProjectName(),
          process: p.process, params: p.params,
          materialKey: p.materialKey, material: p.material,
          contactTable: extras.contactTable,
          springs: extras.springs,
          stageChain: extras.stageChain,
        };
        FS.view.setResult(res);
        FS.ui.showResult(res);
        const msg = `Solved in ${U.fmt(ms, 0)} ms · ${res.frames ? res.frames.length + ' frames' : 'static result'} · field: ${res.fieldDefs[0].label}`;
        FS.ui.setStatus(msg);
        FS.ui.log('ok', msg);
        $('hudTitle').textContent = res.title;
        $('hudSub').textContent = p.material.name + ' · ' + (res.family || 'bulk');
        FS.ui.toast('Simulation complete');
        if (res.frames && res.frames.length) { showFrame(0); startPlay(); }
      } catch (err) {
        console.error(err);
        FS.ui.log('err', 'Solve failed: ' + err.message);
        FS.ui.toast('Run failed: ' + err.message);
        FS.ui.setStatus('Run failed: ' + err.message);
      } finally {
        FS.ui.setBusy(false);
      }
    }, 40);
  }

  function showFrame(i) {
    FS.view.showFrame(i);
    FS.ui.updateFrame(i);
  }

  function startPlay() {
    if (!result || !result.frames || playing) return;
    if (FS.view.getCurrentFrame() >= result.frames.length - 1) FS.view.showFrame(0);
    playing = true;
    $('btnPlay').textContent = '⏸';
    playTimer = setInterval(() => {
      const i = FS.view.getCurrentFrame() + 1;
      if (i >= result.frames.length) { stopPlay(); return; }
      showFrame(i);
    }, 55);
  }

  function stopPlay() {
    playing = false;
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
    $('btnPlay').textContent = '▶';
  }

  function togglePlay() {
    if (!result || !result.frames) return;
    if (playing) stopPlay(); else startPlay();
  }

  /* ---------------- recent projects ---------------- */
  function recordRecent(name) {
    try {
      const raw = localStorage.getItem('wf_recent_projects');
      const list = raw ? JSON.parse(raw) : [];
      const next = [name].concat(list.filter((x) => x !== name)).slice(0, 5);
      localStorage.setItem('wf_recent_projects', JSON.stringify(next));
      renderRecentList();
    } catch (e) { /* ignore */ }
  }

  function renderRecentList() {
    const host = $('recentList');
    if (!host) return;
    try {
      const raw = localStorage.getItem('wf_recent_projects');
      const list = raw ? JSON.parse(raw) : [];
      host.innerHTML = list.length
        ? list.map((n) => `<button type="button" disabled>${String(n).replace(/</g, '&lt;')}</button>`).join('')
        : '<button type="button" disabled>(No recent files)</button>';
    } catch (e) {
      host.innerHTML = '<button type="button" disabled>(No recent files)</button>';
    }
  }

  /* ---------------- save / open / export ---------------- */
  function slug(s) {
    return String(s || 'webforge').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'webforge';
  }

  function dialogSave(defaultPath, filters) {
    return invoke('plugin:dialog|save', { options: { defaultPath, filters } });
  }
  function dialogOpen(filters) {
    return invoke('plugin:dialog|open', { options: { multiple: false, directory: false, filters } });
  }

  function desktopSave(defaultName, contents, filters, binary) {
    return dialogSave(defaultName, filters).then((path) => {
      if (!path) return false;
      return binary
        ? invoke('save_png', { path, dataBase64: contents })
        : invoke('save_text', { path, contents });
    }).then((r) => r !== false);
  }

  function save() {
    if (!project) { FS.ui.toast('Run a simulation first'); return; }
    project.name = FS.ui.getProjectName();
    const extras = FS.ui.getProjectExtras();
    project.contactTable = extras.contactTable;
    project.springs = extras.springs;
    project.stageChain = extras.stageChain;
    const text = JSON.stringify(project, null, 2);
    const fileName = slug(project.name) + '.forge.json';
    recordRecent(fileName);
    if (isDesktop) {
      desktopSave(fileName, text, [{ name: 'WebForge project', extensions: ['json'] }])
        .then((ok) => { if (ok) FS.ui.toast('Project saved'); })
        .catch((err) => FS.ui.toast('Save failed: ' + err));
    } else {
      U.download(fileName, text);
      FS.ui.toast('Project saved');
    }
  }

  function loadProjectText(text) {
    try {
      const p = JSON.parse(text);
      FS.ui.applyProject(p);
      recordRecent(p.name || 'Loaded project');
      FS.ui.setStatus('Project loaded — running…');
      run();
      return true;
    } catch (err) {
      FS.ui.toast('Could not read project: ' + err.message);
      return false;
    }
  }

  function openProject() {
    if (!isDesktop) { $('fileInput').click(); return; }
    dialogOpen([{ name: 'WebForge project', extensions: ['json'] }])
      .then((path) => (path ? invoke('read_text', { path }) : null))
      .then((text) => { if (text != null) loadProjectText(text); })
      .catch((err) => FS.ui.toast('Could not read project: ' + err));
  }

  function openFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => { loadProjectText(reader.result); e.target.value = ''; };
    reader.readAsText(f);
  }

  function openCADFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const cad = LIB.parseCAD(f.name, reader.result);
        FS.view.setImportedCAD(cad);
        FS.ui.setImportedCAD(cad);
        FS.ui.toast(`Imported ${f.name} (${cad.triangles} triangles)`);
      } catch (err) {
        FS.ui.toast('CAD import failed: ' + err.message);
      }
      e.target.value = '';
    };
    reader.readAsArrayBuffer(f);
  }

  function saveTextExport(fileName, text, filterName, ext, mime, toastMsg) {
    if (isDesktop) {
      desktopSave(fileName, text, [{ name: filterName, extensions: [ext] }])
        .then((ok) => { if (ok) FS.ui.toast(toastMsg); })
        .catch((err) => FS.ui.toast('Export failed: ' + err));
    } else {
      U.download(fileName, text, mime);
      FS.ui.toast(toastMsg);
    }
  }

  function exportCSV(res) {
    const name = slug(FS.ui.getProjectName());
    let text = '';
    let fileName = name + '-export.csv';
    if (res.frames && res.chart) {
      text = 'stroke_mm,load_kN,pressure_MPa\n';
      res.frames.forEach((f) => { text += `${f.stroke.toFixed(4)},${f.load.toFixed(4)},${f.pressure.toFixed(4)}\n`; });
      fileName = name + '-load-stroke.csv';
    } else if (res.profile) {
      const pr = res.profile;
      const keys = Object.keys(pr.fields);
      const head = 'r_mm,z_mm' + (pr.s ? ',arc_length_mm' : '') + keys.map((k) => ',' + k).join('');
      for (let i = 0; i < pr.r.length; i++) {
        let row = `${pr.r[i].toFixed(4)},${pr.z[i].toFixed(4)}`;
        if (pr.s) row += `,${pr.s[i].toFixed(4)}`;
        keys.forEach((k) => { row += `,${(pr.fields[k][i] || 0).toFixed(6)}`; });
        text += row + '\n';
      }
      text = head + '\n' + text;
      fileName = name + '-profile.csv';
    } else if (res.diagram) {
      const dg = res.diagram;
      const keys = Object.keys(dg.fields);
      const head = 'x_mm,y_mm' + keys.map((k) => ',' + k).join('');
      for (let i = 0; i < dg.pts.length; i++) {
        let row = `${dg.pts[i][0].toFixed(4)},${dg.pts[i][1].toFixed(4)}`;
        keys.forEach((k) => { row += `,${(dg.fields[k][i] || 0).toFixed(6)}`; });
        text += row + '\n';
      }
      text = head + '\n' + text;
      fileName = name + '-outline.csv';
    } else if (res.summary) {
      text = 'quantity,value\n' + res.summary.map((r) => `"${r.k}","${String(r.v).replace(/"/g, '')}"`).join('\n');
      fileName = name + '-summary.csv';
    }
    saveTextExport(fileName, text, 'CSV', 'csv', 'text/csv', 'CSV exported');
  }

  function exportUNV(res) {
    const name = slug(FS.ui.getProjectName());
    const text = LIB.exportUNV(res, FS.view.getCurrentField(), FS.ui.getProjectName());
    saveTextExport(name + '-results.unv', text, 'Universal File (UNV)', 'unv', 'text/plain', 'UNV exported');
  }

  function exportReport(res) {
    const name = slug(FS.ui.getProjectName());
    const p = FS.ui.readParams();
    const ex = FS.ui.getProjectExtras();
    const chk = LIB.runModelCheck(p.process, p.params, p.material, ex.contactTable, ex.springs);
    const html = LIB.exportReportHTML(project || { name: FS.ui.getProjectName(), params: p.params, material: p.material }, res, chk);
    saveTextExport(name + '-report.html', html, 'HTML Report', 'html', 'text/html', 'HTML Report exported');
  }

  function snapshot() {
    try {
      const data = FS.view.screenshot();
      const fileName = slug(FS.ui.getProjectName()) + '.png';
      if (isDesktop) {
        const b64 = String(data).split(',')[1] || '';
        desktopSave(fileName, b64, [{ name: 'PNG image', extensions: ['png'] }], true)
          .then((ok) => { if (ok) FS.ui.toast('Snapshot saved'); })
          .catch((err) => FS.ui.toast('Snapshot failed: ' + err));
      } else {
        const a = document.createElement('a');
        a.href = data;
        a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
        FS.ui.toast('Snapshot saved');
      }
    } catch (err) {
      FS.ui.toast('Snapshot failed: ' + err.message);
    }
  }

  window.addEventListener('DOMContentLoaded', boot);

  return { run };
})();
