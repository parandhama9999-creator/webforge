# WebForge

Independent metal-forming process estimator that runs entirely in a browser.
It is a **standalone** app (it does not load or depend on WebCAD). No build step,
no server-side code, no third-party solver.

Version: **0.2.0** — three forging processes, three sheet processes, full process design.

## How to run

Open `index.html` directly (`file://` works), or serve this folder:

```sh
python3 -m http.server 8080
# then open http://127.0.0.1:8080/
```

The first simulation runs automatically, then any parameter change is applied
with **Run**.

### Install as an app (offline)

When served over `http://` or `https://`, WebForge is a PWA: open it in the
phone browser and use **Add to Home screen**. It then runs offline from the
cache (`sw.js`). The GitHub Pages build is installable directly.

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
js/app.js         wiring, playback, save/open project
vendor/three.min.js, vendor/three.LICENSE  (three.js r147, MIT)
manifest.webmanifest, icon.svg, sw.js  (installable offline PWA)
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
