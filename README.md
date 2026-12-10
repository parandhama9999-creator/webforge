# WebForge

Independent metal-forming process estimator, packaged as a **native desktop
application** (Rust + Tauri 2). Standalone: it does not load or depend on WebCAD
and includes no third-party solver code — only three.js (MIT) for rendering.

Version: **0.3.1** — 32 bulk-forming, sheet-forming, assembly/joining and tooling analysis modules in a light desktop CAE workspace (menu bar, ribbon, process tree with context menu & drag-drop, object catalog, stage control chain, Hill48 4-mode / Barlat91 anisotropy, STL/OBJ CAD import, DoE sweeps, UNV & HTML report export).

## Desktop app

Everything runs offline in a native window; projects, CSV files and PNG snapshots
use the operating system's save/open dialogs. A `.forge.json` project can also be
dropped straight onto the window to open it.

### Install a prebuilt build

Download the installer for your platform from the
[**v0.3.1 release**](https://github.com/parandhama9999-creator/webforge/releases/tag/v0.3.1)
(or the per-platform **Actions** artifacts):

| Platform | File |
| --- | --- |
| Windows | `WebForge_0.3.1_x64-setup.exe` (NSIS) |
| macOS (Apple Silicon) | `WebForge_0.3.1_aarch64.dmg` |
| Linux | `WebForge_0.3.1_amd64.deb`, `WebForge_0.3.1_amd64.AppImage` |

The builds are not code-signed. On Windows, SmartScreen may ask for
**More info → Run anyway**. On macOS, right-click the app → **Open** the first
time (or `xattr -dr com.apple.quarantine /Applications/WebForge.app`). On Linux,
`chmod +x WebForge_0.3.1_amd64.AppImage` before running it.

### Build from source

Requirements: Rust (stable, 1.77+), Node 20+, and the Tauri system
dependencies for your OS
(<https://tauri.app/start/prerequisites/>).

```sh
npm install
npm run dev      # development window with hot reload
npm run build    # release installers in src-tauri/target/release/bundle/
```

`src-tauri/build.rs` stages `index.html`, `css/`, `js/`, `vendor/` and the icon
into `dist-web/`, which is the window's asset root — no bundler or dev server is
used for the renderer. Installers are produced automatically by
`.github/workflows/build-desktop.yml` on every `v*` tag (and on manual dispatch).

The renderer still opens in a plain browser for quick testing
(`index.html` or `python3 -m http.server`), where save/open falls back to the
browser download/file picker.

## Modules

### Bulk forming (forging)

| Process | Model |
| --- | --- |
| Upsetting / compression | Slab-method die pressure `p = σ̄ (1 + 2mR / (3√3 h))`, volume-preserving kinematics with an empirical barrelling term, finite-strain mapping, adiabatic heating. |
| Forward extrusion (conical die) | Incompressible axial velocity field `v_z = −v₀ A₀/A(z)`, `v_r = −(r/2) dv_z/dz`; particle tracking with strain-rate integration; Avitzur-type upper-bound pressure (ideal + redundant + friction work). |
| Backward extrusion (hollow cup) | Punch displaces metal up the annular gap; ideal strain `ln(A₀/A_annulus)`, redundant-work and friction terms, volume-conserving cup geometry (wall height, base thickness) and punch load. |
| Closed-die forging | Impression die with flash land: die-fill ratio from billet/cavity volumes, slab cavity pressure plus flash-land pressure, peak load and flash volume. |

Outputs: ram/punch load–stroke curve, pressure, effective strain and temperature
fields, peak load vs press capacity, forming energy, warnings.

### Sheet forming

| Process | Output |
| --- | --- |
| Deep drawing — cylindrical cup | Blank diameter from area-preserving flattening, draw ratio vs limit, **multi-stage draw schedule**, Siebel punch force, wall-thickness estimate, Keeler–Brazier FLD check. |
| Bending (air bend) | Bend allowance/deduction, minimum radius, outer-fibre strain, bending force, springback and overbend angle. |
| Blanking / piercing | Cut perimeter, shear strength, cutting and stripping force, recommended clearance, punch/die sizes, force–stroke curve. |

The 3D view is a process-design preview (the sheet module is not a forming
simulation).

## Flow stress

All processes use one law:

```
σ = K (ε₀ + ε)ⁿ · (ε̇/ε̇ref)^m · exp(−β (T − Tref))
```

with a small built-in material library and a fully editable **Custom material**.
The values are handbook-level starting points, not certified data.

## Files

```
index.html
css/style.css
js/util.js        helpers, colour map, CSV/PNG download
js/materials.js   material library + flow-stress law
js/solvers.js     process definitions and solvers
js/view3d.js      three.js scene, playback, orbit/pinch controls
js/charts.js      load–stroke and FLD canvas charts
js/ui.js          parameter forms, result tabs, export
js/app.js         wiring, playback, save/open project, native dialogs
vendor/three.min.js, vendor/three.LICENSE   (three.js r147, MIT)
icon.svg
package.json              Tauri CLI scripts
scripts/make-icons.py     generates the PNG/ICO/ICNS icon set
src-tauri/                Rust shell (window, IPC, bundle config)
  src/lib.rs              save_text / read_text / save_png commands
  build.rs                stages the renderer into dist-web/
  tauri.conf.json         window, CSP, bundle targets
  capabilities/           IPC permissions
.github/workflows/build-desktop.yml   Windows / macOS / Linux installers
```

A project file is a small JSON document (`*.forge.json`) containing the process,
parameters and material; results are recomputed on open.

## Limits and assumptions (read before using results)

* Slab / upper-bound estimates, **not** a general-purpose FEM solver: no die
  stress, no contact iteration, no full thermal solution. Springback is only
  estimated for the bending process.
* Friction is a constant friction factor `m` (bulk) or Coulomb `μ` (sheet).
* Temperature uses adiabatic heating only — no conduction, no die chilling.
  Real temperatures are lower, especially in cold massive forming.
* Strain is tracked on a coarse structured particle grid (≈10²–10³ particles);
  it is a trend indicator, not a mesh-converged field.
* Sheet thickness distribution and the FLD are empirical fits, valid near
  room-temperature steel/aluminium practice.
* Extrusion is single-stage, round-to-round, conical die, no mandrel; backward
  extrusion is an idealised cup with no punch corner detail.
* Closed-die forging uses equivalent-volume kinematics — it does not resolve a
  complex multi-rib cavity.
* Bending uses an air-bend force fit and a pure-bending springback estimate.
* Blanking uses a constant shear strength (`τ ≈ 0.8 σ̄`) and an idealised
  force–stroke curve.

**Results are engineering estimates.** Verify die loads, stresses, temperatures
and tooling with hand calculations and physical trials before production use.

## Trademarks

WebForge is an independent project. It is not affiliated with, sponsored by or
endorsed by Hexagon, MSC, Autodesk or Simufact. Product and company names are
trademarks of their respective owners. No code or data from any commercial
forming package is included; the feature set was researched from public
documentation to build an original implementation.

## Licence

MIT — see `LICENSE`. Bundled three.js is also MIT (see `vendor/three.LICENSE`).
