/* WebForge — 3D result view (three.js r147). */
'use strict';

FS.view = (function () {
  const U = FS.util;
  let renderer, scene, camera, canvas, host;
  let mesh = null, meshGeo = null, meshMat = null;
  let diesGroup = null, extraGroup = null, gridHelper = null;
  let result = null, currentFrame = 0, fieldKey = null;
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
    return { r, z, values: vals };
  }

  /* ---------------- geometry ---------------- */
  function makeProfileGeometry(n) {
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
    }

    if (gridHelper) { scene.remove(gridHelper); gridHelper.geometry.dispose(); gridHelper.material.dispose(); }
    const hint = (result && result.cameraHint) ? result.cameraHint : { maxR: 50, maxZ: 100, minZ: 0 };
    const size = Math.max(hint.maxR * 4, 80);
    const yFloor = (hint.minZ != null ? hint.minZ : 0) - Math.max(2, (hint.maxZ - (hint.minZ || 0)) * 0.04);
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
  }

  /* ---------------- public ---------------- */
  function setResult(res) {
    result = res;
    currentFrame = 0;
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

    const n = res.frames ? res.nz + 2 : (res.profile ? res.profile.r.length : 0);
    if (n > 1) {
      meshGeo = makeProfileGeometry(n);
      mesh = new THREE.Mesh(meshGeo, meshMat);
      scene.add(mesh);
    }

    buildDies(res.dieSpec || {});

    if (res.frames && res.frames.length) {
      fieldKey = res.fieldDefs[0].key;
      showFrame(0);
      setField(fieldKey);
    } else if (res.profile) {
      fieldKey = res.fieldDefs[0].key;
      currentProfile = { r: res.profile.r, z: res.profile.z, values: res.profile.fields[fieldKey] };
      updateProfilePositions(currentProfile, meshGeo);
      updateProfileColors(currentProfile, meshGeo, fieldKey);
      updateDies(null);
      setField(fieldKey);
    }

    fitCamera();
    document.getElementById('legend').style.display = n > 1 ? '' : 'none';
    document.querySelector('#legend .bar').style.background = U.cssGradient('to top');
    requestRender();
  }

  function showFrame(i) {
    if (!result || !result.frames) return;
    const idx = U.clamp(i, 0, result.frames.length - 1);
    const f = result.frames[idx];
    currentFrame = idx;
    currentProfile = frameProfile(f, result.nr, result.nz, fieldKey);
    updateProfilePositions(currentProfile, meshGeo);
    updateProfileColors(currentProfile, meshGeo, fieldKey);
    updateDies(currentProfile);
    requestRender();
  }

  function setField(key) {
    fieldKey = key;
    const def = result.fieldDefs.find((d) => d.key === key) || result.fieldDefs[0];
    const r = fieldRanges[key] || { min: 0, max: 1 };
    document.getElementById('legendName').textContent = def.label + (def.unit ? ' [' + def.unit + ']' : '');
    document.getElementById('legendMax').textContent = U.fmt(r.max, def.digits);
    document.getElementById('legendMin').textContent = U.fmt(r.min, def.digits);
    if (result.frames) {
      currentProfile = frameProfile(result.frames[currentFrame], result.nr, result.nz, fieldKey);
      updateProfileColors(currentProfile, meshGeo, fieldKey);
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
