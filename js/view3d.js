/* WebForge — 3D result view (three.js r147). */
'use strict';

FS.view = (function () {
  const U = FS.util;
  let renderer, scene, camera, canvas, host;
  let mesh = null, wireMesh = null, meshGeo = null, meshMat = null;
  let diesGroup = null, extraGroup = null, markersGroup = null, gridHelper = null, axesHelper = null;
  let result = null, currentFrame = 0, fieldKey = null;
  let currentFrameData = null;
  let fieldRanges = {};
  let currentProfile = null;          // {r,z, values:{key:Float32Array}}
  const NT = 64;

  // Target-app display & postprocessing options
  const viewOpts = {
    displayMode: 'shaded',   // 'shaded' | 'shaded-wire' | 'wireframe' | 'xray'
    cutawayDeg: 360,         // 360 | 270 | 180
    showDies: true,
    showGrid: true,
    showAxes: true,
    showMinMax: true,
    colormap: 'classic',     // 'classic' | 'viridis' | 'inferno' | 'coolwarm'
    discrete: 12,            // 0 (continuous) | 8 | 12 | 16 | 24
    distribution: 'uniform', // 'uniform' | 'log'
    numFormat: 'normal',     // 'normal' | 'scientific'
    decimals: null,          // null (auto) | 0..4
    swapColors: false,
    rangeOverride: null,     // { min, max } or null
    clipAxis: 'none',        // 'none' | 'x' | 'y' | 'z'
    clipPos: 0.5,            // 0..1
  };
  let clipPlane = null;
  let lastMinMax = null;
  let cadMesh = null;
  let refineMesh = null;
  let sheetSideMode = false;
  let sheetEdgeAngle = 40;

  const cam = { theta: 0.85, phi: 1.05, radius: 200, target: new THREE.Vector3(0, 0, 0) };
  const pointers = new Map();
  let dragMode = null, lastPinch = 0, lastMid = null;

  function init() {
    canvas = document.getElementById('gl');
    host = document.getElementById('viewport');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.localClippingEnabled = true;
    if (THREE.Plane) clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, 1, 0.1, 20000);

    scene.add(new THREE.HemisphereLight(0xdbeaff, 0x141c26, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 1.45);
    key.position.set(0.8, 1.6, 1.1);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x6fb8ff, 0.45);
    fill.position.set(-1.2, 0.7, -0.9);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffd9a0, 0.35);
    rim.position.set(-0.3, 0.5, 1.4);
    scene.add(rim);

    diesGroup = new THREE.Group();
    extraGroup = new THREE.Group();
    markersGroup = new THREE.Group();
    scene.add(diesGroup, extraGroup, markersGroup);

    bindControls();
    new ResizeObserver(resize).observe(host);
    resize();
    requestRender();
  }

  function resize() {
    if (!renderer) return;
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    requestRender();
  }

  function updateCamera() {
    const sp = Math.sin(cam.phi), cp = Math.cos(cam.phi);
    camera.position.set(
      cam.target.x + cam.radius * sp * Math.sin(cam.theta),
      cam.target.y + cam.radius * cp,
      cam.target.z + cam.radius * sp * Math.cos(cam.theta)
    );
    camera.lookAt(cam.target);
    drawTriad();
    requestRender();
  }

  function drawTriad() {
    const cv = document.getElementById('triadCanvas');
    if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d');
    const w = cv.width, h = cv.height, cx = w / 2, cy = h / 2, L = w * 0.34;
    ctx.clearRect(0, 0, w, h);
    const ct = Math.cos(cam.theta), st = Math.sin(cam.theta);
    const cp = Math.cos(cam.phi), sp = Math.sin(cam.phi);
    const proj = (vx, vy, vz) => {
      // Camera basis projection
      const rx = vx * ct - vz * st;
      const ry = vy * sp - (vx * st + vz * ct) * cp;
      return [cx + rx * L, cy - ry * L];
    };
    const axes = [
      { v: [1, 0, 0], c: '#dc2626', lbl: 'X' },
      { v: [0, 1, 0], c: '#16a34a', lbl: 'Z' },
      { v: [0, 0, 1], c: '#2563eb', lbl: 'Y' },
    ];
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    axes.forEach((a) => {
      const [px, py] = proj(a.v[0], a.v[1], a.v[2]);
      ctx.strokeStyle = a.c; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();
      ctx.fillStyle = a.c;
      ctx.fillText(a.lbl, px + (px - cx) * 0.25, py + (py - cy) * 0.25);
    });
  }

  let rafId = null;

  function requestRender() {
    if (rafId != null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (renderer && scene && camera) renderer.render(scene, camera);
    });
  }

  /* ---------------- controls ---------------- */
  function bindControls() {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        lastPinch = Math.hypot(a.x - b.x, a.y - b.y);
        lastMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        dragMode = 'pinch';
      } else {
        dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'rotate';
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (lastPinch > 0) cam.radius = U.clamp(cam.radius * (lastPinch / Math.max(1, dist)), 1, 200000);
        lastPinch = dist;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (lastMid) panBy(mid.x - lastMid.x, mid.y - lastMid.y);
        lastMid = mid;
      } else if (dragMode === 'pan') {
        panBy(dx, dy);
      } else {
        cam.theta -= dx * 0.008;
        cam.phi = U.clamp(cam.phi - dy * 0.008, 0.05, Math.PI - 0.05);
      }
      updateCamera();
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) { dragMode = null; lastPinch = 0; lastMid = null; }
      else if (pointers.size === 1) { dragMode = 'rotate'; lastPinch = 0; lastMid = null; }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      cam.radius = U.clamp(cam.radius * Math.exp(e.deltaY * 0.0012), 1, 200000);
      updateCamera();
    }, { passive: false });
  }

  function panBy(dx, dy) {
    const scale = cam.radius * 0.0016;
    const eye = new THREE.Vector3().subVectors(camera.position, cam.target);
    const right = eye.clone().cross(new THREE.Vector3(0, 1, 0)).normalize();
    const upv = new THREE.Vector3().crossVectors(right, eye).normalize();
    cam.target.addScaledVector(right, -dx * scale).addScaledVector(upv, dy * scale);
  }

  function setView(name) {
    if (name === 'iso') { cam.theta = 0.85; cam.phi = 1.05; }
    else if (name === 'front') { cam.theta = 0; cam.phi = Math.PI / 2; }
    else if (name === 'top') { cam.theta = 0; cam.phi = 0.08; }
    else if (name === 'right') { cam.theta = Math.PI / 2; cam.phi = Math.PI / 2; }
    else if (name === 'left') { cam.theta = -Math.PI / 2; cam.phi = Math.PI / 2; }
    else if (name === 'bottom') { cam.theta = 0; cam.phi = Math.PI - 0.08; }
    if (name === 'fit') fitCamera();
    updateCamera();
  }

  function fitCamera() {
    const hint = (result && result.cameraHint) ? result.cameraHint : { maxR: 50, maxZ: 100, minZ: 0 };
    if (hint.box) { fitBox(hint.box); return; }
    const minZ = hint.minZ != null ? hint.minZ : 0;
    const zSpan = Math.max(1, hint.maxZ - minZ);
    const halfV = Math.tan((camera.fov * Math.PI / 180) / 2);
    const aspect = Math.max(0.2, camera.aspect || 1);
    const needV = (zSpan / 2) / halfV;
    const needH = hint.maxR / (halfV * aspect);
    cam.target.set(0, (minZ + hint.maxZ) / 2, 0);
    cam.radius = U.clamp(Math.max(needV, needH) * 1.15, 1, 200000);
    updateCamera();
  }

  // Fit an axis-aligned box (used by planar diagrams and blank previews).
  function fitBox(box) {
    const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2, cz = (box.z0 + box.z1) / 2;
    const half = 0.5 * Math.hypot(box.x1 - box.x0, box.y1 - box.y0, box.z1 - box.z0);
    const halfV = Math.tan((camera.fov * Math.PI / 180) / 2);
    const aspect = Math.max(0.2, camera.aspect || 1);
    const halfAng = Math.min(Math.atan(halfV), Math.atan(halfV * aspect));
    cam.target.set(cx, cy, cz);
    cam.radius = U.clamp(half / Math.sin(halfAng) * 1.1, 1, 200000);
    updateCamera();
  }

  /* ---------------- field ranges ---------------- */
  function computeRanges(res) {
    const ranges = {};
    res.fieldDefs.forEach((def) => {
      let mn = Infinity, mx = -Infinity;
      const scan = (arr) => {
        for (let i = 0; i < arr.length; i++) { const v = arr[i]; if (isFinite(v)) { if (v < mn) mn = v; if (v > mx) mx = v; } }
      };
      if (res.frames) res.frames.forEach((f) => scan(f.fields[def.key]));
      else if (res.profile) scan(res.profile.fields[def.key]);
      else if (res.diagram) scan(res.diagram.fields[def.key]);
      if (!isFinite(mn)) { mn = 0; mx = 1; }
      if (mx - mn < 1e-9) { mx = mn + 1; }
      ranges[def.key] = { min: mn, max: mx };
    });
    return ranges;
  }

  function activeRange(key) {
    if (viewOpts.rangeOverride && isFinite(viewOpts.rangeOverride.min) && isFinite(viewOpts.rangeOverride.max) && viewOpts.rangeOverride.max > viewOpts.rangeOverride.min) {
      return viewOpts.rangeOverride;
    }
    return fieldRanges[key] || { min: 0, max: 1 };
  }

  function colorFor(value, range) {
    let t = U.clamp((value - range.min) / (range.max - range.min || 1), 0, 1);
    if (viewOpts.distribution === 'log') t = Math.log1p(t * 9) / Math.log(10);
    return U.colormap(t, viewOpts.colormap, viewOpts.discrete, viewOpts.swapColors);
  }

  /* ---------------- boundary profile extraction ---------------- */
  // A solid axisymmetric body is visualised by its boundary curve, revolved:
  // axis → bottom radius → lateral surface → top radius → axis.
  function frameProfile(frame, nr, nz, fieldKey) {
    const n = nz + 2;
    const r = new Float32Array(n), z = new Float32Array(n);
    const vals = new Float32Array(n);
    const data = frame.fields[fieldKey];
    const iEdge = nr - 1;
    r[0] = 0; z[0] = frame.z[0];
    vals[0] = data[iEdge];
    for (let j = 0; j < nz; j++) {
      const idx = j * nr + iEdge;
      r[j + 1] = frame.r[idx];
      z[j + 1] = frame.z[idx];
      vals[j + 1] = data[idx];
    }
    r[n - 1] = 0;
    z[n - 1] = frame.z[(nz - 1) * nr];
    vals[n - 1] = data[(nz - 1) * nr + iEdge];
    // Keep the free surface on the analytical die wall for a clean extrusion profile.
    const spec = result && result.dieSpec;
    if (spec && spec.type === 'extrude') {
      for (let k = 1; k <= nz; k++) {
        const zz = z[k];
        if (zz <= 0) r[k] = spec.R1;
        else if (zz < spec.Ld) r[k] = spec.R1 + (spec.R0 - spec.R1) * (zz / spec.Ld);
      }
    }
    // Backward extrusion: build the hollow cup outline analytically.
    if (spec && spec.type === 'backward') {
      const R0 = spec.R0, Rp = spec.Rp;
      const b = Math.max(0.001, frame.b), Htot = Math.max(b + 0.001, frame.Htot);
      const nB = 6, nW = 8;
      const pr = [], pz = [], pv = [];
      const eps = frame.eps || 0;
      const toTemp = fieldKey === 'temp';
      const conv = (e) => toTemp
        ? (frame.temp0 || 0) + (frame.dtemp || 0) * (e / Math.max(1e-9, frame.epsWall || 1))
        : e;
      const put = (rad, zz, v) => { pr.push(rad); pz.push(zz); pv.push(conv(v)); };
      for (let i = 0; i <= nB; i++) put(R0 * i / nB, 0, eps * 0.2);
      for (let i = 1; i <= nW; i++) put(R0, Htot * i / nW, eps);
      for (let i = 1; i <= nB; i++) put(R0 - (R0 - Rp) * i / nB, Htot, eps);
      for (let i = 1; i <= nW; i++) put(Rp, Htot - (Htot - b) * i / nW, eps);
      for (let i = 1; i <= nB; i++) put(Rp - Rp * i / nB, b, eps * 0.25);
      for (let i = 1; i <= 3; i++) put(0, b - b * i / 3, eps * 0.2);
      return { r: Float32Array.from(pr), z: Float32Array.from(pz), values: Float32Array.from(pv) };
    }
    return { r, z, values: vals };
  }

  /* ---------------- geometry ---------------- */
  function makeProfileGeometry(n, closed) {
    const count = n * NT;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const idx = [];
    const openSector = viewOpts.cutawayDeg < 360;
    const tLimit = openSector ? NT - 1 : NT;
    for (let t = 0; t < tLimit; t++) {
      const t2 = openSector ? (t + 1) : (t + 1) % NT;
      for (let i = 0; i < n - 1; i++) {
        const a = i * NT + t, b = (i + 1) * NT + t;
        const c = (i + 1) * NT + t2, d = i * NT + t2;
        idx.push(a, b, c, a, c, d);
      }
      if (closed && n > 2) {
        const a = (n - 1) * NT + t, b = t;
        const c = t2, d = (n - 1) * NT + t2;
        idx.push(a, b, c, a, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  function updateProfilePositions(profile, geo) {
    const n = profile.r.length;
    const pos = geo.attributes.position.array;
    const maxAngle = U.deg(viewOpts.cutawayDeg || 360);
    const denom = viewOpts.cutawayDeg < 360 ? (NT - 1) : NT;
    let p = 0;
    for (let i = 0; i < n; i++) {
      const r = profile.r[i], y = profile.z[i];
      for (let t = 0; t < NT; t++) {
        const th = (t / denom) * maxAngle;
        pos[p++] = r * Math.cos(th);
        pos[p++] = y;
        pos[p++] = r * Math.sin(th);
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }

  function updateProfileColors(profile, geo, key) {
    const range = activeRange(key);
    const vals = profile.values ? profile.values : profile.fields[key];
    const count = profile.r.length;
    const col = geo.attributes.color.array;
    let ci = 0;
    for (let i = 0; i < count; i++) {
      const c = colorFor(vals ? vals[i] : 0, range);
      for (let t = 0; t < NT; t++) {
        col[ci++] = c[0] / 255; col[ci++] = c[1] / 255; col[ci++] = c[2] / 255;
      }
    }
    geo.attributes.color.needsUpdate = true;
  }

  /* ---------------- planar sheet diagrams ---------------- */
  function diagramBox(dg) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    dg.pts.forEach((p) => {
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    });
    if (!isFinite(x0)) { x0 = -10; x1 = 10; y0 = -10; y1 = 10; }
    const w = (dg.width || 10) / 2;
    const mx = Math.max(1, (x1 - x0) * 0.1), my = Math.max(1, (y1 - y0) * 0.1);
    return { x0: x0 - mx, x1: x1 + mx, y0: y0 - my, y1: y1 + my, z0: -w - mx, z1: w + mx };
  }

  function diagramNormals(pts) {
    const n = pts.length, nx = new Float64Array(n), ny = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let tx = 0, ty = 0;
      if (i > 0) { tx += pts[i][0] - pts[i - 1][0]; ty += pts[i][1] - pts[i - 1][1]; }
      if (i < n - 1) { tx += pts[i + 1][0] - pts[i][0]; ty += pts[i + 1][1] - pts[i][1]; }
      const l = Math.hypot(tx, ty) || 1;
      nx[i] = -ty / l; ny[i] = tx / l;
    }
    return { nx, ny };
  }

  function makeDiagramGeometry(n) {
    const count = n * 4;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const idx = [];
    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        const a = i * 4 + k, b = (i + 1) * 4 + k, c = (i + 1) * 4 + k2, d = i * 4 + k2;
        idx.push(a, b, c, a, c, d);
      }
    }
    if (n > 2) {
      idx.push(0, 1, 2, 0, 2, 3);
      const j = (n - 1) * 4;
      idx.push(j, j + 2, j + 1, j, j + 3, j + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  function updateDiagramPositions(dg, geo) {
    const pts = dg.pts, n = pts.length;
    const t = Math.max(0.05, (dg.thick || 0.5)) / 2;
    const w = Math.max(0.5, (dg.width || 10)) / 2;
    const { nx, ny } = diagramNormals(pts);
    const pos = geo.attributes.position.array;
    let p = 0;
    const put = (x, y, z) => { pos[p++] = x; pos[p++] = y; pos[p++] = z; };
    for (let i = 0; i < n; i++) {
      const ox = pts[i][0] + nx[i] * t, oy = pts[i][1] + ny[i] * t;
      const ix = pts[i][0] - nx[i] * t, iy = pts[i][1] - ny[i] * t;
      put(ox, oy, -w); put(ox, oy, w); put(ix, iy, w); put(ix, iy, -w);
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }

  function updateDiagramColors(dg, geo, key) {
    const range = activeRange(key);
    const vals = dg.fields[key];
    const n = dg.pts.length;
    const col = geo.attributes.color.array;
    let ci = 0;
    for (let i = 0; i < n; i++) {
      const c = colorFor(vals ? vals[i] : 0, range);
      for (let k = 0; k < 4; k++) {
        col[ci++] = c[0] / 255; col[ci++] = c[1] / 255; col[ci++] = c[2] / 255;
      }
    }
    geo.attributes.color.needsUpdate = true;
  }

  /* ---------------- dies ---------------- */
  function clearGroup(g) {
    while (g.children.length) {
      const c = g.children.pop();
      if (c.geometry) c.geometry.dispose();
      if (c.material) { if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose()); else c.material.dispose(); }
    }
  }

  function dieMat(opacity, color) {
    return new THREE.MeshStandardMaterial({
      color: color || 0x8b9cb0, metalness: 0.6, roughness: 0.42,
      transparent: true, opacity: opacity == null ? 0.28 : opacity, side: THREE.DoubleSide,
      depthWrite: false,
    });
  }

  function addCylinder(radius, height, y, material, radialSeg) {
    const g = new THREE.CylinderGeometry(radius, radius, height, radialSeg || 64, 1, true);
    const m = new THREE.Mesh(g, material);
    m.position.y = y;
    diesGroup.add(m);
    return m;
  }

  function buildDies(spec) {
    clearGroup(diesGroup);
    clearGroup(extraGroup);

    if (spec.type === 'upset') {
      const R = spec.Rf * 1.25;
      const th = Math.max(1.5, spec.H1 * 0.03);
      addCylinder(R, th, -th / 2, dieMat(0.38, 0x76889d));
      const top = addCylinder(R, th, spec.H1 + th / 2, dieMat(0.38, 0x9fb2c6));
      top.name = 'topPlaten';
      const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.98, Math.max(0.4, th * 0.12), 10, 64), dieMat(0.5, 0xffb14d));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.2;
      diesGroup.add(ring);
    } else if (spec.type === 'extrude') {
      const top = spec.top;
      addCylinder(spec.R0 * 1.03, Math.max(1, top - spec.Ld), spec.Ld + (top - spec.Ld) / 2, dieMat(0.13, 0x7fa7c9));
      const cone = new THREE.CylinderGeometry(spec.R0 * 1.03, spec.R1 * 1.06, spec.Ld, 64, 1, true);
      const cm = new THREE.Mesh(cone, dieMat(0.20, 0x9fb2c6));
      cm.position.y = spec.Ld / 2;
      diesGroup.add(cm);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(spec.R1 * 1.12, Math.max(0.3, spec.R1 * 0.06), 10, 64), dieMat(0.6, 0xffb14d));
      ring.rotation.x = Math.PI / 2;
      diesGroup.add(ring);
      const ram = new THREE.Mesh(new THREE.CylinderGeometry(spec.R0 * 0.985, spec.R0 * 0.985, Math.max(1.5, spec.Lb * 0.03), 64, 1, false), dieMat(0.45, 0xb7c7d8));
      ram.name = 'ram';
      diesGroup.add(ram);
    } else if (spec.type === 'draw') {
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(spec.Rb * 1.02, 96),
        new THREE.MeshStandardMaterial({ color: 0xffb14d, metalness: 0.2, roughness: 0.7, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = -Math.max(0.5, spec.t0 * 0.6);
      extraGroup.add(disc);
      const rim = new THREE.Mesh(new THREE.RingGeometry(spec.Rb * 0.99, spec.Rb * 1.05, 96), dieMat(0.5, 0xffb14d));
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = -Math.max(0.5, spec.t0 * 0.6) + 0.01;
      extraGroup.add(rim);
    } else if (spec.type === 'backward') {
      const H = spec.H;
      addCylinder(spec.R0 * 1.04, H * 1.5, H * 0.75, dieMat(0.14, 0x7fa7c9));
      const ph = Math.max(5, spec.pen + H * 0.3);
      const punch = new THREE.Mesh(new THREE.CylinderGeometry(spec.Rp * 0.99, spec.Rp * 0.99, ph, 64, 1, false), dieMat(0.5, 0xb7c7d8));
      punch.name = 'backPunch';
      punch.position.y = H - spec.pen + ph / 2;
      diesGroup.add(punch);
      addCylinder(spec.R0 * 1.2, Math.max(1, H * 0.03), -Math.max(1, H * 0.015), dieMat(0.4, 0x76889d));
    } else if (spec.type === 'closedie') {
      const th = Math.max(2, spec.H * 0.08);
      const R = Math.max(spec.R, spec.R0 || 0) * 1.02;
      addCylinder(R, th, spec.H + th / 2, dieMat(0.26, 0x9fb2c6));
      addCylinder(R, th, -th / 2, dieMat(0.38, 0x76889d));
    } else if (spec.type === 'blank') {
      const partMat = new THREE.MeshStandardMaterial({ color: 0xffb14d, metalness: 0.35, roughness: 0.5, side: THREE.DoubleSide });
      if (spec.shape === 'rect') {
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(spec.w * 2.4, spec.h * 2.4), dieMat(0.12, 0x7fa7c9));
        plate.rotation.x = -Math.PI / 2; plate.position.y = -0.4;
        extraGroup.add(plate);
        const blank = new THREE.Mesh(new THREE.PlaneGeometry(spec.w, spec.h), partMat);
        blank.rotation.x = -Math.PI / 2;
        extraGroup.add(blank);
      } else {
        const plate = new THREE.Mesh(new THREE.CircleGeometry(spec.r * 1.8, 96), dieMat(0.12, 0x7fa7c9));
        plate.rotation.x = -Math.PI / 2; plate.position.y = -0.4;
        extraGroup.add(plate);
        const holeR = Math.max(0, spec.holeR || 0);
        const g = holeR > 0.01 ? new THREE.RingGeometry(holeR, spec.r, 96) : new THREE.CircleGeometry(spec.r, 96);
        const blank = new THREE.Mesh(g, partMat);
        blank.rotation.x = -Math.PI / 2;
        extraGroup.add(blank);
        const edge = new THREE.Mesh(new THREE.RingGeometry(spec.r * 0.995, spec.r * 1.01, 96), dieMat(0.6, 0xffb14d));
        edge.rotation.x = -Math.PI / 2; edge.position.y = 0.02;
        extraGroup.add(edge);
      }
    }

    if (gridHelper) { scene.remove(gridHelper); gridHelper.geometry.dispose(); gridHelper.material.dispose(); }
    if (axesHelper) { scene.remove(axesHelper); if (axesHelper.geometry) axesHelper.geometry.dispose(); if (axesHelper.material) axesHelper.material.dispose(); axesHelper = null; }
    const hint = (result && result.cameraHint) ? result.cameraHint : { maxR: 50, maxZ: 100, minZ: 0 };
    let radius = hint.maxR;
    let yFloor;
    if (hint.box) {
      const b = hint.box;
      radius = Math.max(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0) * 0.8;
      yFloor = b.y0 - Math.max(2, (b.y1 - b.y0) * 0.25);
    } else {
      const minZ = hint.minZ != null ? hint.minZ : 0;
      yFloor = minZ - Math.max(2, (hint.maxZ - minZ) * 0.04);
    }
    const size = Math.max((radius || 40) * 4, 80);
    gridHelper = new THREE.GridHelper(size, 20, 0x24425f, 0x17293c);
    gridHelper.position.y = yFloor;
    gridHelper.material.transparent = true;
    gridHelper.material.opacity = 0.5;
    gridHelper.visible = viewOpts.showGrid;
    scene.add(gridHelper);

    if (THREE.AxesHelper) {
      axesHelper = new THREE.AxesHelper(Math.max(15, (radius || 40) * 0.45));
      axesHelper.position.set(0, yFloor + 0.05, 0);
      axesHelper.visible = viewOpts.showAxes;
      scene.add(axesHelper);
    }
    diesGroup.visible = viewOpts.showDies;
    extraGroup.visible = viewOpts.showDies;
  }

  function applyDisplayMode() {
    if (!mesh || !meshMat) return;
    if (wireMesh) {
      scene.remove(wireMesh);
      if (wireMesh.geometry) wireMesh.geometry.dispose();
      if (wireMesh.material) wireMesh.material.dispose();
      wireMesh = null;
    }
    const mode = viewOpts.displayMode;
    meshMat.wireframe = (mode === 'wireframe');
    meshMat.transparent = (mode === 'xray');
    meshMat.opacity = (mode === 'xray') ? 0.52 : 1.0;
    meshMat.needsUpdate = true;

    if (mode === 'shaded-wire' && THREE.WireframeGeometry && THREE.LineSegments && THREE.LineBasicMaterial && meshGeo) {
      wireMesh = new THREE.LineSegments(
        new THREE.WireframeGeometry(meshGeo),
        new THREE.LineBasicMaterial({ color: 0x0b1118, transparent: true, opacity: 0.26 })
      );
      scene.add(wireMesh);
    }
    updateClipPlane();
  }

  function updateClipPlane() {
    if (!clipPlane) return;
    const axis = viewOpts.clipAxis;
    if (axis === 'none' || !result) {
      if (meshMat) { meshMat.clippingPlanes = []; meshMat.needsUpdate = true; }
      return;
    }
    const hint = result.cameraHint || { maxR: 50, maxZ: 100, minZ: 0 };
    let lo = -50, hi = 50;
    if (hint.box) {
      const b = hint.box;
      if (axis === 'x') { lo = b.x0; hi = b.x1; }
      else if (axis === 'y') { lo = b.y0; hi = b.y1; }
      else { lo = b.z0; hi = b.z1; }
    } else {
      if (axis === 'y') { lo = hint.minZ != null ? hint.minZ : 0; hi = hint.maxZ || 100; }
      else { lo = -(hint.maxR || 50); hi = hint.maxR || 50; }
    }
    const pos = U.lerp(lo, hi, U.clamp(viewOpts.clipPos, 0.02, 0.98));
    if (axis === 'x') clipPlane.set(new THREE.Vector3(-1, 0, 0), pos);
    else if (axis === 'y') clipPlane.set(new THREE.Vector3(0, -1, 0), pos);
    else clipPlane.set(new THREE.Vector3(0, 0, -1), pos);
    if (meshMat) { meshMat.clippingPlanes = [clipPlane]; meshMat.needsUpdate = true; }
  }

  function updateMinMaxMarkers() {
    clearGroup(markersGroup);
    lastMinMax = null;
    if (!result || !fieldKey) return;
    const stats = getFieldStats(fieldKey);
    if (!stats || !stats.count) return;
    lastMinMax = { min: stats.min, max: stats.max, mean: stats.mean };
    if (!viewOpts.showMinMax || !THREE.SphereGeometry || !THREE.MeshBasicMaterial) return;
    const hint = result.cameraHint || { maxR: 50, maxZ: 100, minZ: 0 };
    const rad = Math.max(0.8, ((hint.maxR || (hint.box ? (hint.box.x1 - hint.box.x0) * 0.5 : 40)) * 0.03));
    const addPin = (pt, color) => {
      if (!pt) return;
      const m = new THREE.Mesh(new THREE.SphereGeometry(rad, 12, 10), new THREE.MeshBasicMaterial({ color }));
      m.position.set(pt[0], pt[1], pt[2]);
      markersGroup.add(m);
    };
    addPin(stats.minPt, 0x38bdf8);
    addPin(stats.maxPt, 0xff4d4f);
  }

  function updateDies(profile) {
    const top = diesGroup.getObjectByName('topPlaten');
    if (top && profile) {
      let maxZ = -Infinity;
      for (let i = 1; i < profile.z.length - 1; i++) maxZ = Math.max(maxZ, profile.z[i]);
      top.position.y = maxZ + top.geometry.parameters.height / 2 + 0.05;
    }
    const ram = diesGroup.getObjectByName('ram');
    if (ram && profile) {
      let maxZ = -Infinity;
      for (let i = 1; i < profile.z.length - 1; i++) maxZ = Math.max(maxZ, profile.z[i]);
      ram.position.y = maxZ + ram.geometry.parameters.height / 2;
    }
    const bp = diesGroup.getObjectByName('backPunch');
    if (bp && currentFrameData && currentFrameData.b != null) {
      bp.position.y = currentFrameData.b + bp.geometry.parameters.height / 2;
    }
  }

  function rebuildMeshGeometry() {
    if (!result) return;
    if (mesh) {
      scene.remove(mesh);
      if (mesh.geometry) mesh.geometry.dispose();
      mesh = null;
    }
    let n = 0;
    if (result.frames) n = result.profileLen || (result.nz + 2);
    else if (result.profile) n = result.profile.r.length;
    else if (result.diagram) n = result.diagram.pts.length;
    if (n <= 1) return;
    meshGeo = result.diagram ? makeDiagramGeometry(n) : makeProfileGeometry(n, !!(result.profile && result.profile.closed));
    mesh = new THREE.Mesh(meshGeo, meshMat);
    scene.add(mesh);
    if (result.frames && result.frames.length) {
      currentProfile = frameProfile(result.frames[currentFrame], result.nr, result.nz, fieldKey);
      updateProfilePositions(currentProfile, meshGeo);
      updateProfileColors(currentProfile, meshGeo, fieldKey);
    } else if (result.profile) {
      currentProfile = { r: result.profile.r, z: result.profile.z, values: result.profile.fields[fieldKey] };
      updateProfilePositions(currentProfile, meshGeo);
      updateProfileColors(currentProfile, meshGeo, fieldKey);
    } else if (result.diagram) {
      updateDiagramPositions(result.diagram, meshGeo);
      updateDiagramColors(result.diagram, meshGeo, fieldKey);
    }
    applyDisplayMode();
    requestRender();
  }

  function formatLegendVal(val, def) {
    if (!isFinite(val)) return '—';
    const d = viewOpts.decimals != null ? viewOpts.decimals : (def && def.digits != null ? def.digits : 2);
    if (viewOpts.numFormat === 'scientific') return Number(val).toExponential(Math.max(1, d));
    return U.fmt(val, d);
  }

  function refreshLegendUI() {
    if (!result || !fieldKey) return;
    const defs = result.fieldDefs || [];
    const def = defs.find((d) => d.key === fieldKey) || defs[0];
    if (!def) return;
    const r = activeRange(fieldKey);
    const lName = document.getElementById('legendName');
    const lMax = document.getElementById('legendMax');
    const lMin = document.getElementById('legendMin');
    const lBar = document.querySelector('#legend .bar');
    const lTicks = document.getElementById('legendTicks');
    if (lName) lName.textContent = def.label + (def.unit ? ' [' + def.unit + ']' : '');
    if (lMax) lMax.textContent = formatLegendVal(r.max, def);
    if (lMin) lMin.textContent = formatLegendVal(r.min, def);
    if (lBar) lBar.style.background = U.cssGradient('to top', viewOpts.colormap, viewOpts.discrete, viewOpts.swapColors);
    if (lTicks) {
      const steps = 6;
      const html = [];
      for (let i = steps; i >= 0; i--) {
        const u = i / steps;
        const v = viewOpts.distribution === 'log'
          ? r.min + ((Math.pow(10, u) - 1) / 9) * (r.max - r.min)
          : U.lerp(r.min, r.max, u);
        html.push(`<span>${formatLegendVal(v, def)}</span>`);
      }
      lTicks.innerHTML = html.join('');
    }
  }

  function setImportedCAD(cadData) {
    clearImportedCAD();
    if (!cadData || !cadData.positions || !THREE.BufferGeometry) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(cadData.positions, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xb0bec5, metalness: 0.4, roughness: 0.45,
      transparent: true, opacity: 0.42, side: THREE.DoubleSide,
    });
    cadMesh = new THREE.Mesh(geo, mat);
    const b = cadData.bounds;
    cadMesh.position.set(-(b.x0 + b.x1) / 2, -b.y0, -(b.z0 + b.z1) / 2);
    scene.add(cadMesh);
    requestRender();
  }

  function clearImportedCAD() {
    if (cadMesh) {
      scene.remove(cadMesh);
      if (cadMesh.geometry) cadMesh.geometry.dispose();
      if (cadMesh.material) cadMesh.material.dispose();
      cadMesh = null;
      requestRender();
    }
  }

  /* ---------------- public ---------------- */
  function setResult(res) {
    result = res;
    currentFrame = 0;
    currentFrameData = null;
    fieldRanges = computeRanges(res);

    if (mesh) {
      scene.remove(mesh);
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) mesh.material.dispose();
      mesh = null;
    }
    if (wireMesh) {
      scene.remove(wireMesh);
      if (wireMesh.geometry) wireMesh.geometry.dispose();
      if (wireMesh.material) wireMesh.material.dispose();
      wireMesh = null;
    }
    meshMat = new THREE.MeshStandardMaterial({
      vertexColors: true, metalness: 0.28, roughness: 0.52, side: THREE.DoubleSide,
      flatShading: false,
    });

    const defs = res.fieldDefs || [];
    let n = 0;
    if (res.frames) n = res.profileLen || (res.nz + 2);
    else if (res.profile) n = res.profile.r.length;
    else if (res.diagram) n = res.diagram.pts.length;
    if (res.diagram && !res.cameraHint) res.cameraHint = { box: diagramBox(res.diagram) };

    if (n > 1) {
      meshGeo = res.diagram ? makeDiagramGeometry(n) : makeProfileGeometry(n, !!(res.profile && res.profile.closed));
      mesh = new THREE.Mesh(meshGeo, meshMat);
      scene.add(mesh);
    }

    buildDies(res.dieSpec || {});

    if (res.frames && res.frames.length && defs.length) {
      fieldKey = defs[0].key;
      showFrame(0);
      setField(fieldKey);
    } else if (res.profile && defs.length) {
      fieldKey = defs[0].key;
      currentProfile = { r: res.profile.r, z: res.profile.z, values: res.profile.fields[fieldKey] };
      updateProfilePositions(currentProfile, meshGeo);
      updateProfileColors(currentProfile, meshGeo, fieldKey);
      updateDies(null);
      setField(fieldKey);
    } else if (res.diagram && defs.length) {
      fieldKey = defs[0].key;
      updateDiagramPositions(res.diagram, meshGeo);
      updateDiagramColors(res.diagram, meshGeo, fieldKey);
      setField(fieldKey);
    }

    applyDisplayMode();
    fitCamera();
    const leg = document.getElementById('legend');
    if (leg) leg.style.display = n > 1 && defs.length ? '' : 'none';
    refreshLegendUI();
    requestRender();
  }

  function showFrame(i) {
    if (!result || !result.frames) return;
    const idx = U.clamp(i, 0, result.frames.length - 1);
    const f = result.frames[idx];
    currentFrame = idx;
    currentFrameData = f;
    currentProfile = frameProfile(f, result.nr, result.nz, fieldKey);
    updateProfilePositions(currentProfile, meshGeo);
    updateProfileColors(currentProfile, meshGeo, fieldKey);
    updateDies(currentProfile);
    if (wireMesh && THREE.WireframeGeometry && meshGeo) {
      wireMesh.geometry.dispose();
      wireMesh.geometry = new THREE.WireframeGeometry(meshGeo);
    }
    updateMinMaxMarkers();
    requestRender();
  }

  function setField(key) {
    fieldKey = key;
    const defs = result.fieldDefs || [];
    const def = defs.find((d) => d.key === key) || defs[0];
    if (!def) return;
    refreshLegendUI();
    if (result.frames) {
      currentProfile = frameProfile(result.frames[currentFrame], result.nr, result.nz, fieldKey);
      updateProfileColors(currentProfile, meshGeo, fieldKey);
    } else if (result.diagram) {
      updateDiagramColors(result.diagram, meshGeo, fieldKey);
    } else if (result.profile) {
      currentProfile = { r: result.profile.r, z: result.profile.z, values: result.profile.fields[fieldKey] };
      updateProfileColors(currentProfile, meshGeo, fieldKey);
    }
    updateMinMaxMarkers();
    requestRender();
  }

  function getFieldStats(key) {
    if (!result) return null;
    const k = key || fieldKey;
    let arr = null;
    let minPt = null, maxPt = null;
    if (result.frames && result.frames.length) {
      const f = result.frames[currentFrame] || result.frames[0];
      arr = f.fields && f.fields[k];
      if (arr && f.r && f.z) {
        let mn = Infinity, mx = -Infinity, imn = 0, imx = 0;
        for (let i = 0; i < arr.length; i++) {
          if (arr[i] < mn) { mn = arr[i]; imn = i; }
          if (arr[i] > mx) { mx = arr[i]; imx = i; }
        }
        minPt = [f.r[imn] || 0, f.z[imn] || 0, 0];
        maxPt = [f.r[imx] || 0, f.z[imx] || 0, 0];
      }
    } else if (result.profile && result.profile.fields) {
      arr = result.profile.fields[k];
      if (arr) {
        let mn = Infinity, mx = -Infinity, imn = 0, imx = 0;
        for (let i = 0; i < arr.length; i++) {
          if (arr[i] < mn) { mn = arr[i]; imn = i; }
          if (arr[i] > mx) { mx = arr[i]; imx = i; }
        }
        minPt = [result.profile.r[imn] || 0, result.profile.z[imn] || 0, 0];
        maxPt = [result.profile.r[imx] || 0, result.profile.z[imx] || 0, 0];
      }
    } else if (result.diagram && result.diagram.fields) {
      arr = result.diagram.fields[k];
      if (arr) {
        let mn = Infinity, mx = -Infinity, imn = 0, imx = 0;
        for (let i = 0; i < arr.length; i++) {
          if (arr[i] < mn) { mn = arr[i]; imn = i; }
          if (arr[i] > mx) { mx = arr[i]; imx = i; }
        }
        minPt = [result.diagram.pts[imn][0], result.diagram.pts[imn][1], 0];
        maxPt = [result.diagram.pts[imx][0], result.diagram.pts[imx][1], 0];
      }
    }
    if (!arr || !arr.length) return null;
    const sorted = Array.from(arr).filter((v) => isFinite(v)).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const min = sorted[0], max = sorted[sorted.length - 1];
    const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const median = sorted[Math.floor(sorted.length / 2)];
    const variance = sorted.reduce((a, b) => a + (b - mean) * (b - mean), 0) / sorted.length;
    const std = Math.sqrt(variance);
    const nBins = 14;
    const bins = new Array(nBins).fill(0);
    const span = max - min || 1;
    sorted.forEach((v) => {
      const bi = Math.min(nBins - 1, Math.floor(((v - min) / span) * nBins));
      bins[bi]++;
    });
    return { count: sorted.length, min, max, mean, median, std, bins, minPt, maxPt };
  }

  function addCustomField(key, label, unit, expr, mat) {
    if (!result || !FS.libraries) throw new Error('No active result');
    const evalF = FS.libraries.evalFormula;
    const computeOn = (len, getVars) => {
      const out = new Float32Array(len);
      for (let i = 0; i < len; i++) out[i] = evalF(expr, getVars(i));
      return out;
    };
    const baseMat = { K: mat ? mat.K : 800, n: mat ? mat.n : 0.2, T0: mat ? mat.T0 : 20 };
    if (result.frames && result.frames.length) {
      result.frames.forEach((fr) => {
        const fkeys = Object.keys(fr.fields);
        const firstKey = fkeys[0];
        const len = fr.fields[firstKey].length;
        fr.fields[key] = computeOn(len, (i) => {
          const vars = Object.assign({ r: fr.r ? fr.r[i] : 0, z: fr.z ? fr.z[i] : 0, v: fr.fields[firstKey][i] }, baseMat);
          fkeys.forEach((fk) => { vars[fk] = fr.fields[fk][i]; });
          return vars;
        });
      });
    } else if (result.profile && result.profile.fields) {
      const fkeys = Object.keys(result.profile.fields);
      const firstKey = fkeys[0];
      const len = result.profile.fields[firstKey].length;
      result.profile.fields[key] = computeOn(len, (i) => {
        const vars = Object.assign({ r: result.profile.r[i], z: result.profile.z[i], v: result.profile.fields[firstKey][i] }, baseMat);
        fkeys.forEach((fk) => { vars[fk] = result.profile.fields[fk][i]; });
        return vars;
      });
    } else if (result.diagram && result.diagram.fields) {
      const fkeys = Object.keys(result.diagram.fields);
      const firstKey = fkeys[0];
      const len = result.diagram.fields[firstKey].length;
      result.diagram.fields[key] = computeOn(len, (i) => {
        const vars = Object.assign({ x: result.diagram.pts[i][0], y: result.diagram.pts[i][1], v: result.diagram.fields[firstKey][i] }, baseMat);
        fkeys.forEach((fk) => { vars[fk] = result.diagram.fields[fk][i]; });
        return vars;
      });
    }
    const existing = result.fieldDefs.find((d) => d.key === key);
    const def = { key, label: label || key, unit: unit || '', digits: 2, custom: true };
    if (existing) Object.assign(existing, def);
    else result.fieldDefs.push(def);
    fieldRanges = computeRanges(result);
    setField(key);
    return def;
  }

  function setDisplayMode(mode) { viewOpts.displayMode = mode; applyDisplayMode(); requestRender(); }
  function setCutaway(deg) { viewOpts.cutawayDeg = deg; rebuildMeshGeometry(); }
  function setClip(axis, pos) { viewOpts.clipAxis = axis; if (pos != null) viewOpts.clipPos = pos; updateClipPlane(); requestRender(); }
  function setShowDies(on) { viewOpts.showDies = !!on; if (diesGroup) diesGroup.visible = viewOpts.showDies; if (extraGroup) extraGroup.visible = viewOpts.showDies; requestRender(); }
  function setShowGrid(on) { viewOpts.showGrid = !!on; if (gridHelper) gridHelper.visible = viewOpts.showGrid; requestRender(); }
  function setShowAxes(on) { viewOpts.showAxes = !!on; if (axesHelper) axesHelper.visible = viewOpts.showAxes; requestRender(); }
  function setShowMinMax(on) { viewOpts.showMinMax = !!on; updateMinMaxMarkers(); requestRender(); }
  function setColormap(name) { viewOpts.colormap = name || 'classic'; if (fieldKey) setField(fieldKey); }
  function setDiscrete(bands) { viewOpts.discrete = parseInt(bands, 10) || 0; if (fieldKey) setField(fieldKey); }
  function setDistribution(dist) { viewOpts.distribution = dist || 'uniform'; if (fieldKey) setField(fieldKey); }
  function setNumFormat(fmt) { viewOpts.numFormat = fmt || 'normal'; refreshLegendUI(); }
  function setDecimals(dec) { viewOpts.decimals = dec == null || dec === '' ? null : parseInt(dec, 10); refreshLegendUI(); }
  function setSwapColors(on) { viewOpts.swapColors = !!on; if (fieldKey) setField(fieldKey); }
  function setRangeOverride(min, max) {
    viewOpts.rangeOverride = (min != null && max != null && isFinite(min) && isFinite(max) && max > min) ? { min, max } : null;
    if (fieldKey) setField(fieldKey);
  }
  function getViewSettings() {
    return Object.assign({}, viewOpts, {
      fieldKey,
      currentFrame,
      cam: { theta: cam.theta, phi: cam.phi, radius: cam.radius, target: [cam.target.x, cam.target.y, cam.target.z] },
    });
  }
  function applyViewSettings(preset) {
    if (!preset) return;
    if (preset.displayMode) viewOpts.displayMode = preset.displayMode;
    if (preset.cutawayDeg) viewOpts.cutawayDeg = preset.cutawayDeg;
    if (preset.showDies != null) setShowDies(preset.showDies);
    if (preset.showGrid != null) setShowGrid(preset.showGrid);
    if (preset.showAxes != null) setShowAxes(preset.showAxes);
    if (preset.showMinMax != null) viewOpts.showMinMax = preset.showMinMax;
    if (preset.colormap) viewOpts.colormap = preset.colormap;
    if (preset.discrete != null) viewOpts.discrete = preset.discrete;
    if (preset.swapColors != null) viewOpts.swapColors = preset.swapColors;
    viewOpts.rangeOverride = preset.rangeOverride || null;
    if (preset.clipAxis) { viewOpts.clipAxis = preset.clipAxis; viewOpts.clipPos = preset.clipPos != null ? preset.clipPos : 0.5; }
    if (preset.cam) {
      cam.theta = preset.cam.theta; cam.phi = preset.cam.phi; cam.radius = preset.cam.radius;
      if (preset.cam.target) cam.target.set(preset.cam.target[0], preset.cam.target[1], preset.cam.target[2]);
      updateCamera();
    }
    rebuildMeshGeometry();
    if (preset.fieldKey && result && result.fieldDefs.some((d) => d.key === preset.fieldKey)) setField(preset.fieldKey);
    if (preset.currentFrame != null && result && result.frames) showFrame(preset.currentFrame);
  }

  function applySheetSideColors() {
    if (!meshGeo || !meshGeo.attributes || !meshGeo.attributes.normal || !meshGeo.attributes.color) return;
    const norm = meshGeo.attributes.normal.array;
    const col = meshGeo.attributes.color.array;
    const thr = Math.cos(U.deg(90 - U.clamp(sheetEdgeAngle, 5, 85)));
    for (let i = 0; i < norm.length; i += 3) {
      const ny = norm[i + 1];
      if (ny > thr) { col[i] = 0.52; col[i + 1] = 0.66; col[i + 2] = 0.28; }       // Top (olive green)
      else if (ny < -thr) { col[i] = 0.54; col[i + 1] = 0.34; col[i + 2] = 0.65; } // Bottom (purple)
      else { col[i] = 0.42; col[i + 1] = 0.44; col[i + 2] = 0.47; }                // Side (gray)
    }
    meshGeo.attributes.color.needsUpdate = true;
  }

  function setSheetmesherPreview(enabled, edgeAngleDeg) {
    sheetSideMode = !!enabled;
    if (edgeAngleDeg != null) sheetEdgeAngle = +edgeAngleDeg || 40;
    if (sheetSideMode) { applySheetSideColors(); requestRender(); }
    else if (fieldKey) setField(fieldKey);
  }

  function setRefinementBox(mode, size) {
    if (refineMesh) {
      scene.remove(refineMesh);
      if (refineMesh.geometry) refineMesh.geometry.dispose();
      if (refineMesh.material) refineMesh.material.dispose();
      refineMesh = null;
    }
    if (!mode || mode === 'None' || !THREE.LineSegments || !THREE.WireframeGeometry) { requestRender(); return; }
    const s = Math.max(5, +size || 30);
    const baseGeo = mode === 'Cylindrical' && THREE.CylinderGeometry
      ? new THREE.CylinderGeometry(s * 0.6, s * 0.6, s, 24, 1, false)
      : (THREE.BoxGeometry ? new THREE.BoxGeometry(s, s, s) : null);
    if (!baseGeo) return;
    refineMesh = new THREE.LineSegments(
      new THREE.WireframeGeometry(baseGeo),
      new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85 })
    );
    baseGeo.dispose();
    refineMesh.position.y = s * 0.5;
    scene.add(refineMesh);
    requestRender();
  }

  function getFrameCount() { return result && result.frames ? result.frames.length : 0; }
  function getCurrentFrame() { return currentFrame; }
  function getCurrentField() { return fieldKey; }
  function getMinMax() { return lastMinMax; }
  function getResult() { return result; }
  function getOptions() { return Object.assign({}, viewOpts); }

  function screenshot() {
    renderer.render(scene, camera);
    return canvas.toDataURL('image/png');
  }

  return {
    init, setView, setResult, showFrame, setField,
    getFrameCount, getCurrentFrame, getCurrentField, getResult, getMinMax, getOptions,
    getFieldStats, addCustomField,
    setDisplayMode, setCutaway, setClip,
    setShowDies, setShowGrid, setShowAxes, setShowMinMax,
    setColormap, setDiscrete, setDistribution, setNumFormat, setDecimals, setSwapColors, setRangeOverride,
    setImportedCAD, clearImportedCAD, setSheetmesherPreview, setRefinementBox,
    getViewSettings, applyViewSettings,
    fitCamera, screenshot, resize,
  };
})();
