<div align="center">

# <img src="public/brand-mark.svg" width="30" alt=""> OpenJetTwin

**Clean-Room Seven-Domain Multi-Scale Piezo Inkjet Web3D Digital Twin**

*1D Cavity Acoustics · Multi-Pulse (`dpd`) Coalescence · Multi-Nozzle Manifold Hydraulics · Independent Substrate Wetting · `.bmp` Raster Simulation · 3D Standoff Ballistics*

**English** · **[简体中文 (README.zh-CN.md)](README.zh-CN.md)**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Physics: 4-Scale Coupled ODE](https://img.shields.io/badge/Physics-4--Scale%20Coupled%20SI-emerald.svg)](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)
[![Live Workbench](https://img.shields.io/badge/Live_Workbench-Web3D%2060%20FPS-205b6d?style=flat-square)](https://climbhilltmr.github.io/OpenJetTwin/)

**[Live Interactive Workbench (60 FPS Web3D) ↗](https://climbhilltmr.github.io/OpenJetTwin/)** · **[Architecture & Physics Spec](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)** · **[Clean-Room Policy](SECURITY_AND_COMPLIANCE.md)** · **[Sister Tool: InkWave ↗](https://climbhilltmr.github.io/inkwave/)**

</div>

---

### Overview

**`OpenJetTwin`** (`v0.2.0`) is a clean-room open-source, browser-native (`60 FPS` WebGL / `THREE.InstancedMesh`) forward-physics and inverse-metrology digital twin for multi-nozzle piezoelectric inkjet printheads, independent substrate wetting and film formation, and linear-motor motion stages. Organized into a **Seven-Domain Orthogonal Architecture** (`src/contracts/` + `src/domains/{substrate, planner, stage, trigger, printhead, ballistics, metrology}`), it solves a **4-scale coupled SI reduced-order model (ROM)** in **`< 1.5 ms` per step** entirely in client-side memory with zero backend or external CDN dependencies.

In precision material deposition—spanning Inkjet Adaptive Planarization (IAP), UV Nanoimprint Lithography (UV-NIL), OLED / quantum-dot pixel printing, and functional additive electronics—printhead acoustics, manifold hydraulics, substrate wetting, and stage kinematics are tightly coupled yet governed by orthogonal physical actuators. `OpenJetTwin` answers four core engineering questions in real time:

1. **Jetting Window & Grayscale Dynamics**: How do waveform voltage, pulse width ($t_p$ vs. $t_{\text{ac}}$), active meniscus tail braking, and fluid rheology ($\mu, \gamma, P_{\text{men}}$) govern multi-pulse (`1–6 dpd`) coalescence, near-threshold volume jitter, and trailing satellite breakup?
2. **`.bmp` Raster-to-Film Realization**: When an actual `1 / 2 / 4 / 8 / 24 / 32-bit` `.bmp` layout is printed, how do asymmetric nozzle concurrency, 1D Poisson manifold droop, PZT self-heating, bowed-wafer aerodynamics, precursor-film superspreading, and solvent evaporation pinning reshape the landed wet and dry film?
3. **Stage Ramp & Dual-Row Attitude Coupling**: Does the linear-motor acceleration ramp $L_{\text{acc}} = V_{\text{scan}}^2 / (2 a_{\text{stage}})$ clear the perimeter keep-out margin before firing, and how does static mounting yaw ($\theta_{\text{yaw}}$) induce odd/even cross-scan row splitting?
4. **Orthogonal Closed-Loop Calibration**: Given confocal or optical microscopy pitch and comb measurements, how are defects decoupled without cross-axis interference into mechanical stage rotation ($\Delta\theta_z$ in `arcsec`), optical encoder inter-row delay ($\Delta x_{\text{row}}$ in `µm` / ticks), and Row-1 overdrive voltage trim ($\Delta V_{\text{row1}}$ in `V`)?

---

### Seven-Domain Orthogonal Architecture

| Domain & Contract | Core Equations, Physical Mechanisms & Hardware Actuators |
| :--- | :--- |
| **01 · Independent Substrate**<br>[`substrate.contract.ts`](src/contracts/substrate.contract.ts) · [`domains/substrate`](src/domains/substrate/) | **Surface Wetting, Superspreading, Dry-Film Pinning & Wafer Bow**: Strictly decoupled from motion-stage kinematics. Models precursor-film contact-angle relaxation ($0.2^\circ\text{–}75^\circ$), non-volatile solids shrinkage ($\phi_{\text{solid}}$), dense-array vapor shielding, parabolic wafer bow $H(x,y) = H_0 + \Delta H_{\text{bow}}(x,y)$, and 4-side perimeter Edge Guard Band moats with `+` fiducials. |
| **02 · Swath Planner & `.bmp` Input**<br>[`bmp.contract.ts`](src/contracts/bmp.contract.ts) · [`domains/planner`](src/domains/planner/) | **`.bmp` Raster & Multi-Pass Grid Compiler**: Pure-TypeScript `1/2/4/8/24/32-bit` `.bmp` DIB decoder ([`bmpCodec.ts`](src/utils/bmpCodec.ts)), morphological `Fine Multi-Pass / Fast Single-Pass / Hybrid Edge-Lock` feature-edge locking ([`bmpSwathCompiler.ts`](src/domains/planner/bmpSwathCompiler.ts)), Quasi-Periodic Golden-Ratio Anti-Moiré sub-pixel Y-stepping, and `dual_row` (`1×`) vs. `single_row_collinear` (`2×`) pass compilation. |
| **03 · Stage Kinematics**<br>[`stage.contract.ts`](src/contracts/stage.contract.ts) · [`domains/stage`](src/domains/stage/) | **Trapezoidal Velocity Envelope & Rigid-Body Attitude (`θ_yaw`)**: Computes acceleration run-up $L_{\text{acc}} = V_{\text{scan}}^2 / (2 a_{\text{stage}})$ against keep-out clearance, spatial velocity profile $V_x(x)$, and dual-row mounting yaw cross-scan splitting $\Delta y_{\text{yaw}} = L_{\text{row}}\sin\theta_{\text{yaw}}$ (strictly orthogonal to along-scan X-timing). |
| **04 · Trigger & Sync (PSO)**<br>[`trigger.contract.ts`](src/contracts/trigger.contract.ts) · [`domains/trigger`](src/domains/trigger/) | **Position-Synchronized Optical Encoder & TDM Ceiling**: Configurable optical `XDPI` grid step, dynamic multi-segment TDM & `1/2/4 bpp` line-frequency gate $f_{\max}$, inter-row delay $L_{\text{row}}/V_{\text{scan}} + \Delta x_{\text{row}}/V_{\text{scan}}$, cyclic `A → B → C` phase slots, and bidirectional flight-time feedforward. |
| **05 · Printhead Physics**<br>[`printhead.contract.ts`](src/contracts/printhead.contract.ts) · [`domains/printhead`](src/domains/printhead/) | **Scales 1–3 Coupled Piezo, Manifold & Meniscus ROM**: Orifice-diameter ($D=2R$) dimensionless numbers, 1D Bogy–Talke cavity resonance, DAC quantization & active tail braking ([`cavityAcoustics.ts`](src/domains/printhead/cavityAcoustics.ts)), multi-nozzle Thomas tridiagonal Poisson droop + dense PZT self-heating + intra-row $\Delta k = \pm N_{\text{rows}}$ crosstalk ([`manifoldHydraulics.ts`](src/domains/printhead/manifoldHydraulics.ts)), and open-time viscosity relaxation ([`orificeLatency.ts`](src/domains/printhead/orificeLatency.ts)). |
| **06 · Gap Ballistics**<br>[`domains/ballistics`](src/domains/ballistics/) | **Scale 4 3D Aerodynamics & Footprint Synthesis**: Schiller–Naumann nonlinear drag $C_D(\mathrm{Re}_d)$ + Couette shear drift ([`dropletFlightPhysics.ts`](src/domains/ballistics/dropletFlightPhysics.ts)), wet/dry footprint realization ([`aeroSpreadSolver.ts`](src/domains/ballistics/aeroSpreadSolver.ts)), and overdrive splash cluster merging ([`splashClusterMerger.ts`](src/domains/ballistics/splashClusterMerger.ts)). |
| **07 · Metrology Loop**<br>[`metrology.contract.ts`](src/contracts/metrology.contract.ts) · [`domains/metrology`](src/domains/metrology/) | **Derby Capability Ceilings & Confocal Orthogonal Inverter**: Log-log `(Re, We, Z)` jettable phase diagram ([`inverseCalibrator.ts`](src/domains/metrology/inverseCalibrator.ts)) and confocal measured-input inverter ([`confocalInversion.ts`](src/domains/metrology/confocalInversion.ts)) mapping odd/even Y-pitch split $\to \Delta\theta_z$ (`arcsec`), unidirectional X-shift $\to \Delta x_{\text{row}}$ (`µm` & encoder ticks), and reversing X-comb $\to \Delta V_{\text{row1}}$ (`V`). |

```mermaid
flowchart LR
    SUB["01 · Independent Substrate\nsrc/domains/substrate"] --> PLN["02 · Swath & .BMP Planner\nsrc/domains/planner"]
    PLN & SUB --> STG["03 · Stage Kinematics\nL_acc = V^2/(2a), θ_yaw"]
    STG --> TRG["04 · Optical Encoder PSO\nf_max, Δx_row, ABC τ_φ"]
    PLN & TRG --> PHD["05 · Printhead Scales 1–3\nAcoustics · Manifold · Latency"]
    SUB & STG & TRG & PHD --> BAL["06 · 3D Gap Ballistics\nDrag · Couette · Wet/Dry Caps"]
    BAL --> MET["07 · Metrology & Confocal Loop\nΔθ_z · Δx_row · ΔV_row1"]
```

---

### `.bmp` Raster Input & Coupled Multi-Domain Simulation

Select a built-in test bitmap or drop any `.bmp` file directly inside **Stage 2 · Print Plan** ([`Stage2Plan.tsx`](src/components/stages/Stage2Plan.tsx)) to drive all seven domains directly from an input bitmap:

- **Native `1–32 bit` Binary DIB Parsing**: [`bmpCodec.ts`](src/utils/bmpCodec.ts) decodes `1-bit`, `2-bit`, `4-bit`, `8-bit` (palette-indexed or grayscale), `24-bit`, and `32-bit` uncompressed `.bmp` files directly from `ArrayBuffer` in browser RAM—handling `4`-byte row padding, bottom-up/top-down orientation, polarity detection (`Auto`, `Dark = Ink`, `Bright = Ink`, `Direct Palette Index`), `90°` X/Y transposition, and three built-in downloadable synthetic test `.bmp` targets.
- **Full-Physics Coupling**: Per-row ink duty from the `.bmp` projects directly onto the physical nozzle array to deform the 1D Poisson manifold pressure trough asymmetrically; morphological boundary detection locks feature edges to `1 dpd` under `Hybrid Edge-Lock` (`hybrid_edge_lock`) while adaptive peak-preserving pooling maintains `60 FPS` Web3D rendering even on megapixel bitmaps.
- **Dual Spatial Scaling & Reference Underlay**: Map bitmaps either via **`Fit Active Die`** or **`1:1 Encoder × NPI`** physical pitch (automatically flagging perimeter Edge Guard Band DRC spills), and toggle **`BMP Ref`** in Viewport 03 to compare ideal input pixels against realized landed droplets at `1×` overview or `6×` micro-loupe magnification.

---

### Four Interactive Viewports & Six-Panel SI Dock

Every viewport container in [`src/components/`](src/components/) is modularized (`<= 270 LOC`) over dedicated 2D Canvas and 3D WebGL renderers in [`src/components/viewports/`](src/components/viewports/) and domain-split parameter cards in [`src/components/dock/`](src/components/dock/):

- **01 · Cavity Acoustics, Stroboscopic Coalescence & Derby Window ([`Stage1Jetting.tsx`](src/components/stages/Stage1Jetting.tsx))** — Dual-trace oscilloscope for PWL drive voltage $V(t)$ and 1D Bogy–Talke residual cavity pressure $p(t)$ locked to a scrubbable `0–99 µs` micro-stroboscope rendering meniscus retraction, ligament pinch-off, mid-air `dpd` coalescence, and trailing satellites, paired with the Derby `(Re, We, Z)` printability window.
- **02 · 3D Stage Ramp, Dual-Row Hydraulics & Droplet-Rain Web3D ([`Viewport2Web3D.tsx`](src/components/Viewport2Web3D.tsx))** — Native `THREE.InstancedMesh` rendering dual-row (`R0/R1`) / `ABC` / hydraulic-droop color-mapped nozzles, 3D trapezoidal acceleration/constant-velocity gate ribbon, manifold pressure trough, `.bmp`-gated 3D droplet streams, and watermark-free PNG export.
- **03 · Stage Ramp Track, Dual-Row Yaw Split & `6×` Micro-Loupe ([`Viewport3DotMatrix.tsx`](src/components/Viewport3DotMatrix.tsx))** — Top-down micron inspector with synchronized $V_x(x)$ velocity strip, serpentine turnaround trajectory, translucent `.bmp` target underlay, `6×` caliper loupe with dashed dry-film shrinkage rings, interactive droplet hover probe, and Quasi-Periodic Golden-Ratio Anti-Moiré dose uniformity heatmap.
- **04 · Two-Scale Film Leveling Studio, Overview & Engineering Drawer ([`Stage3Leveling.tsx`](src/components/stages/Stage3Leveling.tsx), [`PipelineOverview.tsx`](src/components/stages/PipelineOverview.tsx), [`EngineeringDrawer.tsx`](src/components/drawer/EngineeringDrawer.tsx), [`ConfocalMetrologyModal.tsx`](src/components/ConfocalMetrologyModal.tsx))** — Interactive 2D/1D/Web3D thin-film capillary leveling lab, 3-card causal overview, slide-over auxiliary engineering drawer (`V_x(x)` ramp, Poisson droop, alignment, dot-matrix identifiability, Clean-Room JSON I/O), and interactive 3-axis confocal calibration prescription generator.

---

### Built-in Open-Literature Textbook Presets

All presets in [`presets/`](presets/) conform to [`schemas/printhead_preset.schema.json`](schemas/printhead_preset.schema.json) and are parameterized strictly from peer-reviewed open academic publications:

| Preset ID | Array & Native Pitch | Circulation Topology | Fluid $(\mu,\ \gamma,\ P_{\text{men}})$ | Base Drop $(V_1,\ v_0)$ | Open Academic Reference |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [`generic_400npi_sharedwall_2pl`](presets/generic_400npi_sharedwall_2pl.json) | `512` nozzles (`2` rows)<br>`400 NPI` · 3-phase wall | `through_flow` | `4.5 mPa·s` · `31 mN/m`<br>`-4.5 mbar` · $\theta_c=14^\circ$ | `2.50 pL` · `5.8 m/s`<br>($t_{\text{ac}} = 250\ \text{ns}$) | Wijshoff (2010); Voit et al. (2011); Derby (2010) |
| [`generic_600npi_mems_3pl`](presets/generic_600npi_mems_3pl.json) | `1200` nozzles (`4` rows)<br>`600 NPI` · isolated MEMS | `recirculating_mems` | `7.0 mPa·s` · `30 mN/m`<br>`-4.5 mbar` · $\theta_c=18^\circ$ | `3.20 pL` · `6.5 m/s`<br>($t_{\text{ac}}\approx 292\ \text{ns}$) | Lohse (2022); Derby (2010) |
| [`generic_300npi_functional_8pl`](presets/generic_300npi_functional_8pl.json) | `512` nozzles (`2` rows)<br>`300 NPI` · 2-phase wall | `end_fed_manifold` | `9.5 mPa·s` · `34 mN/m`<br>`-6.0 mbar` · $\theta_c=24^\circ$ | `8.50 pL` · `6.0 m/s`<br>($t_{\text{ac}}\approx 356\ \text{ns}$) | Bogy & Talke (1984); Derby (2010) |

---

### Clean-Room & Safety Boundary

Detailed in [`SECURITY_AND_COMPLIANCE.md`](SECURITY_AND_COMPLIANCE.md) and [`docs/SCHEMA_AND_INTEGRATION_GUIDE.md`](docs/SCHEMA_AND_INTEGRATION_GUIDE.md):

- **100% Vendor-Agnostic & Zero-Equipment-Fingerprint**: MIT licensed, implementing published textbook physical models only. Zero proprietary vendor register bitstreams, encrypted binary waveform files, or private laboratory rig fingerprints are permitted—enforced fail-closed in CI (including post-build `dist/` verification) via the pure hash-only auditor [`scripts/audit_compliance.mjs`](scripts/audit_compliance.mjs) with strict recursive JSON Schema enforcement (offline custom JSONs in [`local_profiles/`](local_profiles/README.md) are git-ignored and processed `100%` in browser RAM).
- **Forward-Physics Scope & Ecosystem Pairing**: `OpenJetTwin` focuses strictly on **multi-nozzle forward physical response and 3D dot-matrix realization** (accepting open [`jetting_job.schema.json`](schemas/jetting_job.schema.json) schedules such as [`examples/sample_hybrid_edge_lock_job.json`](examples/sample_hybrid_edge_lock_job.json)). For single-channel waveform authoring, DRC linting, CSV scope fitting, and vector SVG/PDF/SPICE export, pair with the companion workbench **[InkWave](https://github.com/ClimbHillTmr/inkwave)** ([Live Demo](https://climbhilltmr.github.io/inkwave/)).

---

### Repository Structure

```text
OpenJetTwin/
├── README.md                                 # Primary English documentation
├── README.zh-CN.md                           # Complete Simplified Chinese documentation
├── public/brand-mark.svg                     # Shoreline mountain-wave vector brand mark
├── docs/
│   ├── ARCHITECTURE_AND_PHYSICS_SPEC.md      # Seven-domain architecture, 4-scale SI ROM & inverse metrology spec
│   └── SCHEMA_AND_INTEGRATION_GUIDE.md       # JSON Schema data contracts & 4-step stage calibration loop
├── schemas/                                  # Vendor-neutral printhead preset & stage/pass job JSON Schemas
├── presets/                                  # 3 peer-reviewed open-literature printhead & fluid presets
├── examples/sample_hybrid_edge_lock_job.json # Reference 2-pass Hybrid Edge-Lock jetting job with stage ramp config
├── local_profiles/                           # Git-ignored sandbox folder for offline local JSON inspection
├── src/
│   ├── contracts/                            # Orthogonal TypeScript contracts (printhead, substrate, bmp, stage, trigger, metrology)
│   ├── domains/                              # Seven unidirectional DAG physics domains (< 1.5 ms/step)
│   │   ├── substrate/                        # Independent wetting, superspreading, dry-film pinning & wafer bow
│   │   ├── planner/                          # .bmp raster swath compiler, Fine/Fast/Hybrid edge-locking & golden-ratio anti-Moiré stepping
│   │   ├── stage/                            # Trapezoidal accel ramp trajectory L_acc & 2D yaw attitude
│   │   ├── trigger/                          # Configurable XDPI optical encoder PSO, TDM ceiling, Δx_row & phase-isolated firing slots
│   │   ├── printhead/                        # Scale 1 acoustics, Scale 2 Δk=±rows manifold + PZT heating, Scale 3 latency
│   │   ├── ballistics/                       # Scale 4 3D drag/Couette flight, wet/dry footprints & splash merging
│   │   └── metrology/                        # Derby capability ceilings, 3-strategy iso-dose benchmark & confocal inverter
│   ├── components/                           # Modular viewport shells (<= 270 LOC) & calibration/BMP modals
│   │   ├── dock/                             # 6 domain-accented SI ControlDock panels
│   │   └── viewports/                        # Dedicated 2D Canvas & Three.js Web3D rendering engines
│   ├── presets/                              # Built-in open academic presets & default control factory
│   └── utils/                                # Pure-TS 1..32-bit .bmp codec, Clean-Room JSON firewall & solar theme/i18n
├── tests/                                    # Deterministic 7-domain physics, .bmp simulation, confocal & firewall tests
└── scripts/                                  # Zero-NDA & equipment-fingerprint auditor, metadata sync & publisher
```

---

### Quick Start & Local Verification

Requires `Node.js >= 20` (`Node.js 22 LTS` recommended for native `--experimental-strip-types` test execution):

```bash
# 1. Install lean zero-Babel dependencies
npm install

# 2. Run fail-closed Clean-Room & Zero-Fingerprint audit + all 7-domain & .bmp physics unit tests
npm run audit:compliance && npm test

# 3. Launch local Vite hot-reload workbench or build zero-CDN static production bundle
npm run dev
npm run build
```

---

### References & Citation

1. Bogy D B, Talke F E. *IBM Journal of Research and Development*, 1984, 28(3): 314–321.
2. Eggers J. *Reviews of Modern Physics*, 1997, 69(3): 865–929.
3. Derby B. *Annual Review of Materials Research*, 2010, 40: 395–414.
4. Wijshoff H. *Physics Reports*, 2010, 491(4–5): 77–177.
5. Voit W, et al. *Macromolecular Materials and Engineering*, 2011, 296(3–4): 215–227.
6. Singhal S, Meissl M J, Bonnecaze R T, Sreenivasan S V. *Physics of Fluids*, 2013, 25(9): 092002.
7. Lohse D. *Annual Review of Fluid Mechanics*, 2022, 54: 349–382.

```bibtex
@software{openjettwin2026,
  author       = {{OpenJetTwin Contributors}},
  title        = {{OpenJetTwin: Clean-Room Multi-Scale Web3D Digital Twin for Industrial Piezoelectric Inkjet Printheads}},
  version      = {0.2.0},
  year         = {2026},
  publisher    = {GitHub},
  url          = {https://github.com/ClimbHillTmr/OpenJetTwin}
}
```

---

<div align="center">
  <sub><b>Stay curious. Follow the evidence.</b></sub>
</div>
