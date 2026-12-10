/* WebForge — application wiring. */
'use strict';

FS.app = (function () {
  const U = FS.util;
  let project = null;
  let result = null;
  let playing = false;
  let playTimer = null;
  const $ = (id) => document.getElementById(id);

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
    FS.ui.onOpen(() => $('fileInput').click());
    $('fileInput').addEventListener('change', openFile);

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

  function save() {
    if (!project) { FS.ui.toast('Run a simulation first'); return; }
    project.name = FS.ui.getProjectName();
    U.download(slug(project.name) + '.forge.json', JSON.stringify(project, null, 2));
    FS.ui.toast('Project saved');
  }

  function openFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const p = JSON.parse(reader.result);
        FS.ui.applyProject(p);
        FS.ui.setStatus('Project loaded — running…');
        run();
      } catch (err) {
        FS.ui.toast('Could not read project: ' + err.message);
      }
      e.target.value = '';
    };
    reader.readAsText(f);
  }

  function exportCSV(res) {
    const name = slug(FS.ui.getProjectName());
    let text = '';
    if (res.frames && res.chart) {
      text = 'stroke_mm,load_kN,pressure_MPa\n';
      res.frames.forEach((f) => { text += `${f.stroke.toFixed(4)},${f.load.toFixed(4)},${f.pressure.toFixed(4)}\n`; });
      U.download(name + '-load-stroke.csv', text, 'text/csv');
    } else if (res.profile) {
      const pr = res.profile;
      const keys = Object.keys(pr.fields);
      let head = 'r_mm,z_mm' + (pr.s ? ',arc_length_mm' : '') + keys.map((k) => ',' + k).join('');
      for (let i = 0; i < pr.r.length; i++) {
        let row = `${pr.r[i].toFixed(4)},${pr.z[i].toFixed(4)}`;
        if (pr.s) row += `,${pr.s[i].toFixed(4)}`;
        keys.forEach((k) => { row += `,${(pr.fields[k][i] || 0).toFixed(6)}`; });
        text += row + '\n';
      }
      U.download(name + '-profile.csv', head + '\n' + text, 'text/csv');
    } else if (res.diagram) {
      const dg = res.diagram;
      const keys = Object.keys(dg.fields);
      let head = 'x_mm,y_mm' + keys.map((k) => ',' + k).join('');
      for (let i = 0; i < dg.pts.length; i++) {
        let row = `${dg.pts[i][0].toFixed(4)},${dg.pts[i][1].toFixed(4)}`;
        keys.forEach((k) => { row += `,${(dg.fields[k][i] || 0).toFixed(6)}`; });
        text += row + '\n';
      }
      U.download(name + '-outline.csv', head + '\n' + text, 'text/csv');
    } else if (res.summary) {
      text = 'quantity,value\n' + res.summary.map((r) => `"${r.k}","${String(r.v).replace(/"/g, '')}"`).join('\n');
      U.download(name + '-summary.csv', text, 'text/csv');
    }
    FS.ui.toast('CSV exported');
  }

  function snapshot() {
    try {
      const data = FS.view.screenshot();
      const a = document.createElement('a');
      a.href = data;
      a.download = slug(FS.ui.getProjectName()) + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      FS.ui.toast('Snapshot saved');
    } catch (err) {
      FS.ui.toast('Snapshot failed: ' + err.message);
    }
  }

  window.addEventListener('DOMContentLoaded', boot);

  // Installable offline PWA (skipped on file:// where service workers are unavailable).
  if (typeof navigator !== 'undefined' && typeof location !== 'undefined' && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  return { run };
})();
