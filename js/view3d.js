/* WebForge — 3D result view (three.js r147). */
'use strict';

FS.view = (function () {
  const U = FS.util;
  let renderer, scene, camera, canvas, host;
  let mesh = null, meshGeo = null, meshMat = null;
  let diesGroup = null, extraGroup = null, gridHelper = null;
  let result = null, currentFrame = 0, fieldKey = null;
  let currentFrameData = null;
  let fieldRanges = {};
  let currentProfile = null;          // {r,z, values:{key:Float32Array}}
  const NT = 64;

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
    scene.add(diesGroup, extraGroup);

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
    requestRender();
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

  function colorFor(value, range) {
    const t = U.clamp((value - range.min) / (range.max - range.min || 1), 0, 1);
    return U.colormap(t);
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
    for (let t = 0; t < NT; t++) {
      const t2 = (t + 1) % NT;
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
    let p = 0;
    for (let i = 0; i < n; i++) {
      const r = profile.r[i], y = profile.z[i];
      for (let t = 0; t < NT; t++) {
        const th = (t / NT) * Math.PI * 2;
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
    const range = fieldRanges[key] || { min: 0, max: 1 };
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
    const range = fieldRanges[key] || { min: 0, max: 1 };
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
    scene.add(gridHelper);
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

    fitCamera();
    document.getElementById('legend').style.display = n > 1 && defs.length ? '' : 'none';
    document.querySelector('#legend .bar').style.background = U.cssGradient('to top');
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
    requestRender();
  }

  function setField(key) {
    fieldKey = key;
    const defs = result.fieldDefs || [];
    const def = defs.find((d) => d.key === key) || defs[0];
    if (!def) return;
    const r = fieldRanges[key] || { min: 0, max: 1 };
    document.getElementById('legendName').textContent = def.label + (def.unit ? ' [' + def.unit + ']' : '');
    document.getElementById('legendMax').textContent = U.fmt(r.max, def.digits);
    document.getElementById('legendMin').textContent = U.fmt(r.min, def.digits);
    if (result.frames) {
      currentProfile = frameProfile(result.frames[currentFrame], result.nr, result.nz, fieldKey);
      updateProfileColors(currentProfile, meshGeo, fieldKey);
    } else if (result.diagram) {
      updateDiagramColors(result.diagram, meshGeo, fieldKey);
    } else if (result.profile) {
      currentProfile = { r: result.profile.r, z: result.profile.z, values: result.profile.fields[fieldKey] };
      updateProfileColors(currentProfile, meshGeo, fieldKey);
    }
    requestRender();
  }

  function getFrameCount() { return result && result.frames ? result.frames.length : 0; }
  function getCurrentFrame() { return currentFrame; }
  function getResult() { return result; }

  function screenshot() {
    renderer.render(scene, camera);
    return canvas.toDataURL('image/png');
  }

  return { init, setView, setResult, showFrame, setField, getFrameCount, getCurrentFrame, getResult, fitCamera, screenshot, resize };
})();
