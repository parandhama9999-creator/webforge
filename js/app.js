/* WebForge — application wiring. */
'use strict';

FS.app = (function () {
  const U = FS.util;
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
      onSnapshot: snapshot,
    });

    FS.ui.onRun(run);
    FS.ui.onFrameSlider((i) => { stopPlay(); showFrame(i); });
    FS.ui.onFieldChange((key) => { FS.view.setField(key); FS.ui.updateFrame(FS.view.getCurrentFrame()); });

    FS.ui.onSave(save);
    FS.ui.onOpen(openProject);
    $('fileInput').addEventListener('change', openFile);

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
      if (b) FS.view.setView(b.dataset.view);
    });

    $('btnPlay').addEventListener('click', togglePlay);

    window.addEventListener('resize', () => {
      const t = $('tab-chart');
      if (t && !t.classList.contains('hidden') && result && result.chart) FS.charts.drawLine($('chartCanvas'), result.chart, FS.view.getCurrentFrame());
    });

    document.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    });

    FS.ui.setStatus('Ready. Choose a process and press Run.');
    setTimeout(run, 120);
  }

  function run() {
    const p = FS.ui.readParams();
    stopPlay();
    FS.ui.setBusy(true);
    FS.ui.setStatus('Solving ' + FS.processes[p.process].short + '…');
    setTimeout(() => {
      try {
        const t0 = performance.now();
        const res = FS.processes[p.process].run(p.params, p.material);
        const ms = performance.now() - t0;
        result = res;
        project = {
          format: 'webforge-project', version: 1,
          name: FS.ui.getProjectName(),
          process: p.process, params: p.params,
          materialKey: p.materialKey, material: p.material,
        };
        FS.view.setResult(res);
        FS.ui.showResult(res);
        FS.ui.setStatus(`Solved in ${U.fmt(ms, 0)} ms · ${res.frames ? res.frames.length + ' frames' : 'static result'} · field: ${res.fieldDefs[0].label}`);
        $('hudTitle').textContent = res.title;
        $('hudSub').textContent = p.material.name + ' · ' + (res.family === 'sheet' ? 'sheet' : 'bulk') + ' forming';
        FS.ui.toast('Simulation complete');
        if (res.frames && res.frames.length) { showFrame(0); startPlay(); }
      } catch (err) {
        console.error(err);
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

  /* ---------------- save / open / export ---------------- */
  function slug(s) {
    return String(s || 'webforge').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'webforge';
  }

  // Native save dialog + Rust file write when running inside the Tauri shell.
  // Dialog commands are called through IPC so no plugin JS bundle is needed.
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
    const text = JSON.stringify(project, null, 2);
    const fileName = slug(project.name) + '.forge.json';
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

  function saveCSV(fileName, text) {
    if (isDesktop) {
      desktopSave(fileName, text, [{ name: 'CSV', extensions: ['csv'] }])
        .then((ok) => { if (ok) FS.ui.toast('CSV exported'); })
        .catch((err) => FS.ui.toast('CSV export failed: ' + err));
    } else {
      U.download(fileName, text, 'text/csv');
      FS.ui.toast('CSV exported');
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
    saveCSV(fileName, text);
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
