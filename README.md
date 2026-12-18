<div align="center">

# <img src="public/brand-mark.svg" width="30" alt=""> OpenJetTwin

**Clean-Room Three-Pillar Causal & Seven-Domain Web3D Inkjet Digital Twin**

*01 Jetting & Standoff Landing · 02 Streamlined Swath Plan (Rect/Hex/BMP) · 03 Spreading & Log-Scale Orchard Thin-Film Leveling*

**English** · **[简体中文 (README.zh-CN.md)](README.zh-CN.md)**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Physics: 7-Domain + Spectral Orchard](https://img.shields.io/badge/Physics-7--Domain%20%2B%20Orchard%20SI-emerald.svg)](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)
[![Live Workbench](https://img.shields.io/badge/Live_Workbench-Web3D%2060%20FPS-205b6d?style=flat-square)](https://climbhilltmr.github.io/OpenJetTwin/)

**[Live Interactive Workbench (60 FPS Web3D) ↗](https://climbhilltmr.github.io/OpenJetTwin/)** · **[Architecture & Physics Spec](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)** · **[Literature Benchmarks](docs/LITERATURE_BENCHMARKS.md)** · **[Contributing](CONTRIBUTING.md)** · **[Clean-Room Policy](SECURITY_AND_COMPLIANCE.md)** · **[Sister Tool: InkWave ↗](https://climbhilltmr.github.io/inkwave/)**

</div>

---

### Overview

**`OpenJetTwin`** (`v0.4.0`) is a clean-room open-source, browser-native (`60 FPS` WebGL / `THREE.InstancedMesh` + `128 × 128` morphing liquid film) forward-physics and inverse-metrology digital twin for multi-nozzle piezoelectric inkjet printheads, independent substrate wetting & capillary leveling, and linear-motor motion stages.

Structured around a **zero-scroll single-screen Three-Pillar Causal Studio** (`100dvh` verified at `1440×900` & `1280×800`) connected by a live clickable **`Upstream Context Chain Bar`** (**`1 Jetting & Landing` → `2 Print Plan` → `3 Spread & Level`**) plus a one-click **`Overview`** strip, discrete **engineering steppers** (`[-]`/`[+]` + preset chips), and a collapsible 5-accordion **`Engineering Drawer`**, the workspace keeps first-screen controls down to **4–5 core stepped parameters per active stage** while executing a **Seven-Domain Orthogonal DAG + 2D Spectral Orchard Leveling Engine** (`src/contracts/` + `src/domains/{substrate, planner, printhead, stage, trigger, ballistics, leveling, metrology}`) entirely in browser RAM (`<= 15 ms` full coupled solve + spectral build; `<= 4 ms` per `0 ms – 600 s` log-scale leveling scrub) with zero backend or external CDN dependencies.

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/screenshots/stage1_jetting_flight.png" alt="Stage 1: 5-Phase Waveform & Standoff Flight Landing"><br><sub><b>01 · 5-Phase Waveform & Standoff H₀ Flight</b></sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/stage2_swath_plan.png" alt="Stage 2: Streamlined Multi-Pass & Hex Swath Plan"><br><sub><b>02 · Pattern, Passes (Rect/Hex), Rows & ABC</b></sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/stage3_thin_film_leveling.png" alt="Stage 3: 2D/1D/Web3D Spectral Orchard Thin-Film Leveling"><br><sub><b>03 · 2D Film, 1D Profile & Log-Scale Orchard Leveling</b></sub></td>
  </tr>
</table>

Across Inkjet Adaptive Planarization (IAP), UV Nanoimprint Lithography (UV-NIL), OLED/QD pixel printing, and functional electronics, `OpenJetTwin` answers four core engineering questions in real time:

1. **Thermal-Acoustic Jetting & Meniscus Stability**: How do PWL drive voltage $V$, pulse width ($t_p$ vs. $t_{\text{ac}}$), active meniscus tail braking, Young–Laplace capillary gates ($P_{\text{men}}$ vs. $\Delta P_{\text{cap}}$), and two-pass Arrhenius self-heating ($\mu_{\text{eff}} = \mu_0 e^{-0.035\Delta T}$) govern `1–6 dpd` coalescence, near-threshold volume jitter, satellite breakup, and Derby `(Re, We, Z)` printability?
2. **`.bmp` Raster & Multi-Row Swath Compilation**: When a `1 / 2 / 4 / 8 / 24 / 32-bit` `.bmp` layout or canonical `JettingJob` is compiled across `dual_row` / `4-row` (`1×`) or `single_row_collinear` (`rows×`) passes, how do per-nozzle duty profiles deform the 1D Poisson manifold droop trough asymmetrically while `Hybrid Edge-Lock` preserves feature boundaries?
3. **Moving-Substrate Ballistics & Thin-Film Capillary Leveling**: Under coupled 2D Schiller–Naumann drag in the moving-substrate Couette frame and local stage-ramp velocity $V_x(x)$, how do landed droplets spread ($\mathrm{We}_{\text{imp}}, \beta_{\max}, K_{\text{imp}}$), coalesce (`isolated_pinned_caps` vs. `partial_coalescence` vs. `continuous_film`), level under 2D reflective Neumann Orchard capillary dynamics ($h(x,y,t)$ over `0–2000 ms`), and pin into dry films ($h_{\text{dry}}$ with optional mass-conserving coffee-ring edge enrichment)?
4. **Genuine Dot-Residual Inversion & Identifiability**: Given only realized landed droplets (or measured confocal pitch/comb values), how are errors orthogonally decoupled into stage rotation $\Delta\theta_z$ (`arcsec`), optical encoder inter-row delay $\Delta x_{\text{row}}$ (`µm` / ticks), and Row-1 velocity/voltage trim $\Delta V_{\text{row1}}$ (`V`), while explicitly flagging `full_bidirectional` vs. `unidirectional_ambiguous` identifiability?

---

### Three-Pillar Causal Studio & Engineering Drawer

- **Pillar 01 · Jetting & Aerodynamic Landing Studio ([`Stage1Jetting.tsx`](src/components/stages/Stage1Jetting.tsx))** — **5 stepped controls** (`Drive Voltage V` ±0.5 V, `Pulse Width t_p` ±10 ns with `t_ac` resonance snap, `1..6 dpd`, `Standoff Height H_0` 0.5–2.5 mm, `Scan Speed V_scan` 60–240 mm/s) + compact `μ / γ` mini-steppers & Fluidics drawer shortcut. Features a complete **5-phase drive waveform** (`1 Pre-Pull → 2 Dwell → 3 Push → 4 Tail Brake → 5 Ringdown`) + cavity pressure `p(t)` oscilloscope synced to the `0–99 µs` meniscus/ligament breakup strobe, a live **Standoff $H_0$ Aerodynamic Flight & Landing Canvas** ([`flightTrajectoryRenderer.ts`](src/components/viewports/flightTrajectoryRenderer.ts)) showing Couette shear arrows, curved main/satellite trajectories, and landing offset $\Delta x$, plus a compact Derby `(Re, We, Z)` window.
- **Pillar 02 · Streamlined Swath Plan Studio ([`Stage2Plan.tsx`](src/components/stages/Stage2Plan.tsx))** — Focused cleanly on **4 universal planning levers**: ① **Pattern** (`Uniform Rect`, `Hexagonal Lattice`, 3 built-in `.bmp` templates, or drag-and-drop `.BMP` dropzone), ② **Passes & Pitch** (`1P / 2P / 4P / 6P` + optional target pitch `a`), ③ **Dual-Row vs. Single-Row Collinear**, and ④ **ABC 3-Phase Channels** (`ABC Compensation`, `Phase-Isolated Firing`, & `A/B/C` nozzle coloring). Pairs the interactive Pass-by-Pass Swath Player with an inherited upstream summary card (`V_drop`, `a`, `Δt_pass`, predicted `h_wet`, `2R vs a` coalescence check) and inline `.bmp` histogram.
- **Pillar 03 · Spreading, Coalescence & Thin-Film Leveling Lab ([`Stage3Leveling.tsx`](src/components/stages/Stage3Leveling.tsx), [`Stage3ControlRail.tsx`](src/components/stages/Stage3ControlRail.tsx), [`Stage3KpiGrid.tsx`](src/components/stages/Stage3KpiGrid.tsx))** — **4 stepped controls** (`Substrate Preset`, `θ_c` 0.5°–32°, `φ_solid` 40%–100%, and **Log-Scale Leveling Timeline** `0ms / 10ms / 100ms / 1s / 10s / 100s / 600s / Dry` with Play/Pause, `0.5 / 0.8 / 1.6 mm` Patch FOV, optional `Sequential Pass μ(φ)` Krieger–Dougherty stepping, `Coffee-Ring`, `Multi-Pass Wet-on-Pinned`, & **Pin Baseline A/B Diff**). Uses a **one-screen 12-column side-by-side layout** across **3 complementary lenses** plus one-click **URL Hash Recipe Sharing** (`#stage=...&r=...`) in `HeaderBar`:
  1. **`2D Film & Profile` (Default)**: Square colorblind-safe Teal–Amber–Ivory `128 × 128` height map $h(x,y,t)$ on the left (`7 cols`) paired side-by-side with the synchronized 1D cross-section profile `h(x)` (with dashed `⋯ Base A` overlay when pinned), 2×3 metrology KPI grid (`2R vs a`, `Coal %`, `Ra`, `PV`, `Planarization %`, `Orchard τ / h_dry` with live $\Delta$ diffs), and impact-spreading / sequential viscosity diagnostics on the right (`5 cols`).
  2. **`Landing 6× Loupe` ([`Viewport3DotMatrix.tsx`](src/components/Viewport3DotMatrix.tsx))**: Sub-micron inspector with $V_x(x)$ stage-ramp velocity strip, `6×` caliper loupe (with dashed dry-film shrinkage rings & `.BMP` underlay), hover probe, and Anti-Moiré heatmap.
  3. **`Web3D Film & Rain`**: Two-scale 3D switcher between **`Micro Film (0.50 / 0.80 / 1.60 mm)`** ([`web3dMicroFilmFactory.ts`](src/components/viewports/web3dMicroFilmFactory.ts))—a live morphing `128 × 128` continuous liquid surface—and **`Macro Wafer & Gantry (10 mm)`** ([`Viewport2Web3D.tsx`](src/components/Viewport2Web3D.tsx)) showing multi-row physical rails (`rows >= 1`), row-balanced falling droplet rain, bowed wafer, glowing ROI frame, and $\theta_c$-scaled landed spherical caps.
- **`Upstream Context Chain Bar` ([`UpstreamContextBar.tsx`](src/components/stages/UpstreamContextBar.tsx)) & `Pipeline Overview` ([`PipelineOverview.tsx`](src/components/stages/PipelineOverview.tsx))** — Always-visible 28 px causal inheritance bar linking Stage 1 → 2 → 3 live metrics (`V_drop`, `H_0`, `Δx`, `Lattice/Passes`, `2R vs a`, `τ`) plus a one-screen 3-column summary overview.
- **`Engineering Drawer` ([`EngineeringDrawer.tsx`](src/components/drawer/EngineeringDrawer.tsx)) & [`ConfocalMetrologyModal.tsx`](src/components/ConfocalMetrologyModal.tsx)** — Closed-by-default `420 px` slide-over drawer with 5 collapsible accordions (`1. Stage Kinematics & Ramp` with `V_x(x)` sparkline; `2. Fluidics Manifold & Thermal` with 1D Poisson droop sparkline; `3. Encoder, Yaw & Alignment`; `4. Dot-Matrix Inverse Metrology` with `identifiability` & Confocal Inverter; `5. Clean-Room & Schema JSON I/O`).

---

### Seven-Domain Orthogonal Architecture + Spectral Leveling Engine

| Domain & Contract | Core Equations, Physical Mechanisms & Hardware Actuators |
| :--- | :--- |
| **01 · Independent Substrate**<br>[`substrate.contract.ts`](src/contracts/substrate.contract.ts) · [`domains/substrate`](src/domains/substrate/) | **Surface Wetting, Superspreading, Dry-Film Pinning & Wafer Bow**: Decoupled from stage kinematics. Models precursor-film contact-angle relaxation ($0.2^\circ\text{–}75^\circ$), non-volatile solids shrinkage ($\phi_{\text{solid}}$), dense-array vapor shielding, parabolic wafer bow $H(x,y) = H_0 + \Delta H_{\text{bow}}(x,y)$, and perimeter Edge Guard Band with `+` fiducials. |
| **02 · Swath Planner & `.bmp` Input**<br>[`bmp.contract.ts`](src/contracts/bmp.contract.ts) · [`domains/planner`](src/domains/planner/) | **`SwathPlanSpec` SSOT, `.bmp` Compiler & `JettingJob` Replay**: Pure-TS `1–32 bit` `.bmp` decoder ([`bmpCodec.ts`](src/utils/bmpCodec.ts)), morphological edge-locking ([`bmpSwathCompiler.ts`](src/domains/planner/bmpSwathCompiler.ts)) with 1:1 `rowNozzleMap` & manifold duty projection, Golden-Ratio Anti-Moiré stepping, generalized `rows >= 1` single-row collinear (`rows×`) passes, and canonical `[column_tick, nozzle_index, level_code]` `JettingJob` replay ([`swathPlanner.ts`](src/domains/planner/swathPlanner.ts)). |
| **03 · Stage Kinematics**<br>[`stage.contract.ts`](src/contracts/stage.contract.ts) · [`domains/stage`](src/domains/stage/) | **Trapezoidal Ramp Coupling & Multi-Row Yaw (`θ_yaw`)**: Computes $L_{\text{acc}} = V_{\text{scan}}^2 / (2 a_{\text{stage}})$, per-column $V_x(x)$ sampled directly into ballistics when ramp intrudes, trapezoidal `fieldCycleTimeS`, adjacent-row yaw split $\Delta y_{\text{yaw}} = L_{\text{row}}\sin\theta_{\text{yaw}}$, and full-array span $(N_{\text{rows}} - 1)L_{\text{row}}|\sin\theta_{\text{yaw}}|$. |
| **04 · Trigger & Sync (PSO)**<br>[`trigger.contract.ts`](src/contracts/trigger.contract.ts) · [`domains/trigger`](src/domains/trigger/) | **Configurable `XDPI` Optical Encoder & TDM Gate**: Metric/imperial `XDPI` step, multi-segment TDM cycle ceiling & `1/2/4 bpp` line-freq limit $f_{\max}$, inter-row delay $L_{\text{row}}/V_{\text{scan}} + \Delta x_{\text{row}}/V_{\text{scan}}$, cyclic `A/B/C` slots, and bidirectional flight-time feedforward. |
| **05 · Printhead Physics**<br>[`printhead.contract.ts`](src/contracts/printhead.contract.ts) · [`domains/printhead`](src/domains/printhead/) | **Two-Pass Thermal-Viscosity Loop & Active Meniscus Gates**: Orifice-diameter ($D=2R$) $\mathrm{Oh}, Z, \mathrm{We}, \mathrm{Re}$ & `computeDerbyMaxWeber` SSOT, 1D Bogy–Talke cavity resonance + DAC quantization + solver-driven strobe breakup ([`cavityAcoustics.ts`](src/domains/printhead/cavityAcoustics.ts)), Thomas 1D Poisson droop + dense PZT self-heating ($\alpha_T = 0.035\ \text{°C}^{-1}$ Arrhenius viscosity pass + `1 + 0.03 ΔT` permittivity shift) + phase-aware $\Delta k = \pm(\text{rows}\cdot\text{phases})$ vs. $\pm\text{rows}$ crosstalk ([`manifoldHydraulics.ts`](src/domains/printhead/manifoldHydraulics.ts)), active `air_ingestion`/`flooding` meniscus gates, and open-time latency ([`orificeLatency.ts`](src/domains/printhead/orificeLatency.ts)). |
| **06 · Gap Ballistics**<br>[`domains/ballistics`](src/domains/ballistics/) | **Moving-Substrate 2D Aero Drag & Consistent Satellites**: Isotropic 2nd-order midpoint Schiller–Naumann drag $C_D(\mathrm{Re})$ in the stationary-head / moving-substrate Couette frame $u_{\text{air}}(z) = V_{\text{scan}}(1 - z/H)$ ([`dropletFlightPhysics.ts`](src/domains/ballistics/dropletFlightPhysics.ts)), net lag $V_{\text{scan}} t_f - x_{\text{air}}(t_f)$, per-column $V_x(x)$ coupling, deterministic threshold-jitter injection, ODE-consistent satellite trajectories, and overdrive splash cluster merging ([`aeroSpreadSolver.ts`](src/domains/ballistics/aeroSpreadSolver.ts), [`splashClusterMerger.ts`](src/domains/ballistics/splashClusterMerger.ts)). |
| **06B · Impact Spreading & Spectral Leveling**<br>[`leveling.contract.ts`](src/contracts/leveling.contract.ts) · [`domains/leveling`](src/domains/leveling/) | **Two-Regime Spreading & Coalescence-Gated Orchard PDE**: Mundo/Derby splash ($K_{\text{imp}} \ge 57.7$) & Pasandideh–Fard $\beta_{\max}$ ([`spreadingKinetics.ts`](src/domains/leveling/spreadingKinetics.ts)); pure-TS iterative Radix-2 2D DCT-II / IDCT-II (`128 × 128`, [`fft2d.ts`](src/domains/leveling/fft2d.ts)); $O(M)$ Union-Find coalescence masking protecting isolated hydrophobic caps from melting while evolving coalesced clusters via zero-flux reflective Neumann spectral Orchard damping $\exp(-B k^4 t_{\text{eff}})$ with per-cluster volume renormalization (`< 0.5%` error) and optional mass-conserving coffee-ring outward flow ([`thinFilmLevelingSolver.ts`](src/domains/leveling/thinFilmLevelingSolver.ts)). |
| **07 · Metrology Loop**<br>[`metrology.contract.ts`](src/contracts/metrology.contract.ts) · [`domains/metrology`](src/domains/metrology/) | **Non-Tautological Dot-Residual Inversion & Identifiability**: Inverts $\Delta\theta_z$, $\Delta x_{\text{row}}$, and $\Delta V_{\text{row1}}$ strictly from realized `scale4.dots` `(dx, dy)` residuals grouped by `(row, direction, dpd)` ([`inverseCalibrator.ts`](src/domains/metrology/inverseCalibrator.ts)) with explicit `full_bidirectional` / `unidirectional_ambiguous` / `insufficient_data` reporting, paired with the confocal prescription inverter ([`confocalInversion.ts`](src/domains/metrology/confocalInversion.ts)). |

```mermaid
flowchart LR
    SUB["01 · Substrate\nsrc/domains/substrate"] --> PLN["02 · Swath & .BMP\nsrc/domains/planner"]
    PLN & SUB --> PHD["05 · Printhead (2-Pass Thermal)\nAcoustics · Manifold · Latency"]
    PHD & SUB --> STG["03 · Stage Kinematics\nV_x(x) Ramp · θ_yaw"]
    STG & PHD --> TRG["04 · Optical Encoder PSO\nXDPI · TDM · Δx_row · FF"]
    SUB & PLN & PHD & STG & TRG --> BAL["06 · Moving-Substrate 2D Ballistics\nSchiller-Naumann · Couette"]
    BAL & SUB --> LEV["06B · Impact Spread & 2D Leveling\nRadix-2 DCT-II Spectral Orchard"]
    BAL & STG & TRG --> MET["07 · Dot-Residual Inversion\nΔθ_z · Δx_row · ΔV_row1"]
```

---

### `.bmp` Raster Input & Coupled Multi-Domain Simulation

Load a built-in test bitmap or drop any `.bmp` file directly inside **Stage 2 · Print Plan** ([`Stage2Plan.tsx`](src/components/stages/Stage2Plan.tsx)) (`1. Pattern Source`) to drive every downstream domain from a physical raster:

- **Native `1–32 bit` Binary DIB Parsing**: [`bmpCodec.ts`](src/utils/bmpCodec.ts) decodes `1 / 2 / 4 / 8 / 24 / 32-bit` uncompressed `.bmp` files directly from `ArrayBuffer` in browser memory—handling `4`-byte row padding, bottom-up/top-down scanlines, four polarity modes (`Auto`, `Dark = Ink`, `Bright = Ink`, `Direct Palette Index`), `90°` X/Y transposition, and 3 built-in downloadable synthetic test `.bmp` targets.
- **1:1 Nozzle Mapping & Morphological Edge Locking**: Per-row ink duty projects directly onto physical printhead nozzles to deform the 1D Poisson manifold trough asymmetrically, while `rowNozzleMap` aligns Scale 4 landed dots 1:1 with Scale 2 defect/hydraulic states. `Hybrid Edge-Lock` locks outer morphological contours to `1 dpd` while peak-preserving downsampling sustains `60 FPS` Web3D rendering on megapixel bitmaps.
- **Dual Spatial Scaling & Reference Underlay**: Switch between **`Fit Active Die`** (`Fit`) and **`1:1 Encoder × NPI`** (`1:1`) physical pitch, inspect Raw vs. Quantized `0..N dpd` histograms right in Stage 2, and toggle **`BMP Ref`** in Stage 3 Lens 2 (`Landing 6× Loupe`) to overlay target pixels against landed droplets.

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

- **100% Vendor-Agnostic & Zero-Equipment-Fingerprint**: MIT licensed, implementing published textbook physical models only. Zero proprietary vendor register bitstreams, encrypted binary waveform files, or private laboratory rig fingerprints are permitted—enforced fail-closed in CI (including post-build `dist/` verification and git commit-message auditing) via the hash-only auditor [`scripts/audit_compliance.mjs`](scripts/audit_compliance.mjs) with strict recursive JSON Schema enforcement (offline custom JSONs in [`local_profiles/`](local_profiles/README.md) are git-ignored and parsed `100%` in browser RAM via Engineering Drawer → Accordion 5).
- **Forward-Physics Scope & Ecosystem Pairing**: `OpenJetTwin` focuses strictly on **multi-nozzle forward physical response, `.bmp`/swath compilation, 3D ballistics, and thin-film capillary leveling** (accepting open [`jetting_job.schema.json`](schemas/jetting_job.schema.json) schedules such as [`examples/sample_hybrid_edge_lock_job.json`](examples/sample_hybrid_edge_lock_job.json)). For single-channel waveform authoring, DRC linting, CSV scope fitting, and vector SVG/PDF/SPICE export, pair with **[InkWave](https://github.com/ClimbHillTmr/inkwave)** ([Live Demo](https://climbhilltmr.github.io/inkwave/)).

---

### Headless Core SDK, Zero-Dependency CLI & Literature Benchmarks

Beyond the browser workbench, `OpenJetTwin` exposes a pure Node/TypeScript headless solver (`src/core/index.ts`, zero React/DOM/Three.js dependencies) for batch DOE sweeps, CI regression checks, and optimization loops:

```ts
import fs from 'node:fs';
import {
  createHeadlessControlsFromPreset,
  solveCoupledTwin,
  evaluateLevelingAtTime,
} from './src/core/index.ts';

const preset = JSON.parse(fs.readFileSync('presets/generic_400npi_sharedwall_2pl.json', 'utf8'));
const controls = createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock');
controls.passDepositionMode = 'sequential';
controls.levelingViscosityModel = 'krieger_dougherty';

const snapshot = solveCoupledTwin(preset, controls);
const frame = evaluateLevelingAtTime(snapshot.levelingField, 1000);
console.log(frame.roughnessRaNm, frame.planarizationRatioPct);
```

Run single evaluations or parameter sweeps directly from the zero-dependency CLI (`scripts/cli.mjs`):

```bash
# Single coupled solve + leveling readout (JSON)
node scripts/cli.mjs run --preset presets/generic_400npi_sharedwall_2pl.json --mode sequential --time-ms 1000

# 1D parameter sweep exported as CSV
node scripts/cli.mjs sweep --preset presets/generic_400npi_sharedwall_2pl.json --param contactAngleDeg --values 2,5,10,18 --format csv
```

Reproducible analytical and semi-analytical benchmarks (`npm run bench:literature`, detailed in [`docs/LITERATURE_BENCHMARKS.md`](docs/LITERATURE_BENCHMARKS.md)):

| Benchmark | Reference | Verified Accuracy |
| :--- | :--- | :--- |
| Printability $Z = 1/\mathrm{Oh}$ across 5 regimes | Derby (2010) | **0.00000%** max relative error |
| 1D cosine-ripple capillary leveling ($0.25\tau$–$2.0\tau$) | Orchard (1962) | **0.1210%** max relative error |
| 1D acoustic cavity optimal pulse width ($L/c$ peak tracking) | Bogy & Talke (1984) | **0.091%** max peak-tracking error |

---

### Repository Structure

```text
OpenJetTwin/
├── README.md                                 # Primary English documentation
├── README.zh-CN.md                           # Complete Simplified Chinese documentation
├── CONTRIBUTING.md                           # Contribution & Clean-Room PR checklist
├── SECURITY_AND_COMPLIANCE.md                # Clean-Room & Zero-Fingerprint policy
├── public/brand-mark.svg                     # Shoreline mountain-wave vector brand mark
├── docs/
│   ├── ARCHITECTURE_AND_PHYSICS_SPEC.md      # Seven-domain architecture, multi-scale SI ROM & spectral Orchard spec
│   ├── LITERATURE_BENCHMARKS.md              # Reproducible Derby / Orchard / Bogy-Talke verification report
│   └── SCHEMA_AND_INTEGRATION_GUIDE.md       # JSON Schema data contracts & 4-step calibration workflow
├── schemas/
│   ├── printhead_preset.schema.json          # Vendor-neutral printhead, acoustics, fluid & TDM schema
│   └── jetting_job.schema.json               # Canonical multi-pass stage & [tick, nozzle, level] job schema
├── presets/                                  # 3 peer-reviewed open-literature printhead & fluid presets
├── examples/sample_hybrid_edge_lock_job.json # Reference 2-pass Hybrid Edge-Lock jetting job
├── local_profiles/                           # Git-ignored sandbox folder for offline local JSON inspection
├── src/
│   ├── App.tsx                               # Causal 3-pillar stage router (#stage=...&r=...) & recipe URL hydration
│   ├── core/index.ts                         # Pure Node/TS headless SDK (zero React/DOM/Three.js dependencies)
│   ├── contracts/                            # Orthogonal TS contracts (printhead, substrate, bmp, stage, trigger, leveling, metrology)
│   ├── domains/                              # Unidirectional DAG solvers (<= 15 ms full solve, <= 4 ms leveling scrub)
│   │   ├── substrate/                        # Independent wetting, superspreading, dry-film pinning & wafer bow
│   │   ├── planner/                          # SwathPlanSpec SSOT, .bmp compiler (1:1 nozzle map), rows>=1 collinear & JettingJob replay
│   │   ├── printhead/                        # Scale 1 acoustics + Derby SSOT, Scale 2 manifold + ΔT/crosstalk, Scale 3 latency
│   │   ├── stage/                            # Trapezoidal ramp V_x(x) trajectory L_acc & multi-row yaw attitude
│   │   ├── trigger/                          # Configurable XDPI optical encoder PSO, TDM ceiling, Δx_row & flight feedforward
│   │   ├── ballistics/                       # Coupled 2D Schiller-Naumann/Couette flight, stage-ramp sampling & splash merging
│   │   ├── leveling/                         # Radix-2 2D DCT-II, Mundo/Pasandideh-Fard impact, Orchard & sequential Krieger-Dougherty solver
│   │   └── metrology/                        # Genuine dot-residual inversion (identifiability) & confocal prescription inverter
│   ├── components/
│   │   ├── HeaderBar.tsx                     # 44 px causal nav bar, preset picker, Share Recipe URL, Drawer, Theme & EN/中
│   │   ├── stages/                           # UpstreamContextBar, Stage1..3 (ControlRail/KpiGrid), PipelineOverview & log-timeline helpers
│   │   ├── drawer/                           # EngineeringDrawer (5 accordions) & drawerHelpers
│   │   ├── dock/                             # StepperControl, stepperHelpers & SliderRow
│   │   ├── viewports/                        # 2D Canvas (5-phase osc, flight/standoff H0, swath, film height + A/B diff, 6x loupe) & Web3D
│   │   ├── Viewport2Web3D.tsx                # Macro Wafer & Gantry (10 mm) Three.js InstancedMesh viewport
│   │   ├── Viewport3DotMatrix.tsx            # Landing 6x Loupe, stage ramp track & Moiré inspector
│   │   └── ConfocalMetrologyModal.tsx        # Confocal measured-input 3-axis orthogonal inverter modal
│   ├── presets/builtinPresets.ts             # Built-in academic preset registry & control-state factory
│   └── utils/                                # 1..32-bit .bmp codec, URL recipe codec, Clean-Room firewall & solar theme/i18n
├── tests/                                    # Sequential Node deterministic physics, leveling, SDK/CLI, BMP, URL codec & firewall tests
└── scripts/                                  # Zero-dep CLI, literature benchmarks, compliance/doc-link auditor & Pages publisher
```

---

### Quick Start & Local Verification

Requires `Node.js >= 20` (`Node.js 22 LTS` or newer recommended for native `--experimental-strip-types` test execution):

```bash
# 1. Install lean zero-Babel dependencies
npm install

# 2. Run typecheck, unit tests, literature benchmarks, production bundle & compliance/link audit
npx tsc -b
npm test
npm run bench:literature
npm run build
node scripts/audit_compliance.mjs --include-dist --check-git

# 3. Launch local Vite hot-reload workbench
npm run dev
```

---

### References & Citation

1. Orchard S E. On surface levelling in viscous liquids and gels. *Applied Scientific Research, Section A*, 1962, 11: 451–464.
2. Bogy D B, Talke F E. *IBM Journal of Research and Development*, 1984, 28(3): 314–321.
3. Mundo C, Sommerfeld M, Tropea C. Droplet-wall collisions: Experimental studies of the deformation and breakup process. *International Journal of Multiphase Flow*, 1995, 21(2): 151–173.
4. Pasandideh-Fard M, Qiao Y M, Chandra S, Mostaghimi J. Capillary effects during droplet impact on a solid surface. *Physics of Fluids*, 1996, 8(3): 650–659.
5. Eggers J. *Reviews of Modern Physics*, 1997, 69(3): 865–929.
6. Derby B. *Annual Review of Materials Research*, 2010, 40: 395–414.
7. Wijshoff H. *Physics Reports*, 2010, 491(4–5): 77–177.
8. Voit W, et al. *Macromolecular Materials and Engineering*, 2011, 296(3–4): 215–227.
9. Singhal S, Meissl M J, Bonnecaze R T, Sreenivasan S V. *Physics of Fluids*, 2013, 25(9): 092002.
10. Lohse D. *Annual Review of Fluid Mechanics*, 2022, 54: 349–382.

```bibtex
@software{openjettwin2026,
  author       = {{OpenJetTwin Contributors}},
  title        = {{OpenJetTwin: Clean-Room Three-Pillar Multi-Scale Web3D Digital Twin for Industrial Piezoelectric Inkjet Printheads}},
  version      = {0.4.0},
  year         = {2026},
  publisher    = {GitHub},
  url          = {https://github.com/ClimbHillTmr/OpenJetTwin}
}
```

---

<div align="center">
  <sub><b>Stay curious. Follow the evidence.</b></sub>
</div>
