# OpenJetTwin Phase 2 Design Specification: Three-Pillar Causal Digital Twin & Thin-Film Leveling Architecture

- **Date**: 2026-12-16
- **Status**: Approved (Builder-Checked & User-Approved)
- **Baseline Branch**: `main` (`31c476d`, single-commit clean-room baseline)
- **Attribution**: OpenJetTwin Contributors (MIT)

---

## 1. Intent and the Why

`OpenJetTwin` currently exposes its internal seven-domain software DAG and rig-commissioning instrumentation directly on the landing screen: 65 first-screen interactive controls, 6 permanently expanded dock panels, 4 equal-weight viewports, and 40+ simultaneous telemetry badges. Meanwhile, the natural scientific narrative of piezoelectric inkjet printing is fragmented or incomplete:

1. **Pillar 1 (出墨 / Ink Ejection)** is split diagonally between top-left VP1 (oscilloscope/strobe) and bottom-right VP4 (Derby `Re–We–Z` window), with an unlinked time cursor and no thermal-to-viscosity feedback.
2. **Pillar 2 (打印方案 / Printing Plan & Swath Strategy)** has **zero dedicated viewport**—fragmented across Header pills, a hidden `.BMP` modal, Dock panels 01/05, and VP4's scorecard—and lacks pass-by-pass visual replay.
3. **Pillar 3 (液滴落点、铺展与流平 / Droplet Landing, Spreading & Leveling)** has **0% leveling physics** (no continuous height field `h(x, y, t)`, no normal-regime coalescence, no impact spreading dynamics, no capillary leveling PDE, and no cross-sectional film profile `h(x)`), while landed Web3D droplets ignore contact angle (`scale.z = 0.45 * r`).
4. **Auxiliary rig-alignment complexity** (trapezoidal acceleration ramp, dual-row yaw calipers, confocal inversion, compliance & JSON I/O) consumes ~55–60% of the dock and ~35–45% of primary viewport real estate, even though stage velocity `V_x(x)` is currently uncoupled from ballistics and live Domain 07 calibration tautologically negates `controls` without reading `scale4.dots`.

**Core Design Thesis**: Re-center the entire digital twin demonstration around the three causal pillars that academic and industrial audiences intuitively reason about:

> **① 出墨 (Jetting & Drop Formation) → ② 打印方案 (Printing Plan & Swath Compilation) → ③ 落点·铺展·流平 (Landing, Spreading & Leveling)**

All supporting hardware boundary conditions, manifold hydraulics, mechanical alignment, inverse metrology, and compliance/Schema utilities remain intact and physically upgraded—but move into a **collapsible Auxiliary Engineering Drawer** (`工程辅控抽屉`) so they enrich rather than crowd the core physics story.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Three-Pillar Causal Demo Experience**: Deliver a focused 3-stage interactive studio (`1 出墨` → `2 打印方案` → `3 落点·铺展·流平`) plus a one-click `全链路总览 (Pipeline Overview)` view and a slide-over `工程辅控 (Engineering Drawer)`, cutting first-screen controls from 65 down to **5–7 core controls per active stage**.
2. **Genuine Physical Continuity Across All Three Pillars**:
   - Close every physical disconnect identified in the baseline audit: thermal-to-viscosity feedback, active-mask firing enforcement, BMP nozzle-index alignment, 4-row single-row collinear mode, `JettingJob` event replay, coupled 2D landing drag frame consistency, stage-ramp velocity coupling when intruding into the die, shared Derby boundary SSOT, and genuine dot-matrix statistical inversion in Domain 07.
3. **Real-Time Browser Thin-Film Leveling Engine**: Implement a deterministic, zero-dependency 2D continuous height-field and spectral Orchard capillary leveling solver (`128 × 128` grid, Radix-2 2D FFT) modeling volume-conserving droplet deposition, impact spreading, normal-regime coalescence, viscous-capillary planarization over `0 ms → 2000 ms`, pinning/evaporation dry-film shrinkage, and optional coffee-ring modulation—driving a 2D thickness map, interactive 1D cross-section `h(x)`, flatness metrics (`Ra`, `PV`, leveling ratio), and a morphing Web3D continuous film surface.
4. **Strict Clean-Room & Scientific Integrity**: Maintain 100% vendor-neutral open-source compliance (`node scripts/audit_compliance.mjs --include-dist --check-git` green, zero hardcoded strategy winners, explicit distinction between reduced-order simulated models and physical measurements).

### Non-Goals
- Full 3D Navier–Stokes Volume-of-Fluid (VOF) or Lattice Boltzmann CFD inside the browser (computationally incompatible with 60 FPS interactive exploration).
- Real-time physical hardware communication, fieldbus/PLC drivers, or closed-loop factory machine control.
- Backend servers, cloud compute, or external CDN dependencies.

### Anti-Goals (Failure Modes Even If Code Runs)
- **Cosmetic-only animations** decoupled from solver state (e.g., strobe curves ignoring time cursor, 3D spheres ignoring contact angle, ramp diagrams disconnected from ballistics, or tautological metrology).
- **Hardcoded strategy verdicts** that force one strategy to win regardless of physical inputs.
- **UI clutter relapse**: re-exposing 50+ simultaneous controls on the default landing screen.
- **Clean-room regression**: introducing commercial vendor identifiers, lab-rig calibration constants, or unpublished study taxonomy.

---

## 3. Constraints & Clean-Room Guardrails

- **Runtime & Stack**: Browser-only React 18 + TypeScript 5.6 + Vite 5 + Tailwind CSS + Three.js (`0.170.0`), zero new external npm dependencies required (Radix-2 2D FFT implemented in ~120 LOC pure TypeScript).
- **Determinism**: Zero `Math.random()` anywhere in solvers; all stochastic jitter uses `deterministicHash`.
- **Performance Budget**:
  - Core coupled physics solve (`solveCoupledTwin`): `<= 15 ms` median per slider interaction.
  - 2D thin-film initial deposition + 2D FFT spectrum precompute (`128 × 128`): `<= 12 ms` per parameter change (cached in snapshot).
  - Interactive leveling time scrubbing (`t` slider / playback): `<= 4 ms` per frame via cached spectral coefficients `H0(kx, ky)` multiplied by real-valued exponential decay + inverse 2D FFT (or precomputed multi-timeframes if needed; target `>= 30–60 FPS` smooth playback).
- **Compliance Gate**: `npm run audit:compliance && npm test && npm run build && node scripts/audit_compliance.mjs --include-dist --check-git` MUST exit `0` with `0 leaks`.
- **Bilingual Parity**: Full English and Simplified Chinese (`EN / 中`) labels across all new stages, controls, tooltips, and metrics; Shoreline Daylight / Deep-Water Night theme parity preserved.

---

## 4. Approaches Considered & Selected

| Approach | Summary | Trade-Offs | Decision |
|---|---|---|---|
| **Option A (Selected)** | **Guided 3-Stage Studio + Pipeline Overview Toggle + Slide-Over Engineering Drawer**. Top causal bar switches `[1 出墨] → [2 打印方案] → [3 落点·铺展·流平]` plus `[总览 Pipeline]`; each stage devotes ~75% viewport width to deep physics visualizations and ~25% to its 5–7 core controls; all auxiliary rig panels live inside a slide-over `工程辅控` drawer. | Best visual clarity, generous space for synchronized oscilloscope/strobe, pass-by-pass player, and 2D+1D+3D leveling lab on 13–15" laptops & projectors. Requires clicking stage tabs or `总览` to inspect distant pillars simultaneously. | **Selected by User** |
| Option B | 3-Column Simultaneous Causal Dashboard (side-by-side Pillar 1 / 2 / 3) + Drawer. | Immediate live cross-pillar animation on one screen, but each column shrinks to ~400 px on standard laptops, cramping 2D film maps, cross-sections, and 3D views. | Rejected |
| Option C | Hero Focus Stage on top + permanent bottom 3-pillar live synchronized mini-strip + Drawer. | Shows cross-pillar status at a glance, but sacrifices ~20% vertical height needed by the 2D map + 1D cross-section stack in Pillar 3. | Rejected |

---

## 5. Architecture & Physics Specification

### 5.1 Navigation Shell & Progressive Disclosure Contract

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ HeaderBar (Compact, 52px):                                                   │
│  [OpenJetTwin]  │  (1 出墨) ──▶ (2 打印方案) ──▶ (3 落点·铺展·流平)  │ [总览] │
│  [Head Preset ▼]  [工程辅控 Drawer (badge)]  [Theme] [EN/中]                  │
├─────────────────────────────┬────────────────────────────────────────────────┤
│ Stage Control Rail (~300px) │ Hero Visualization Workspace (~flex-1)         │
│ • Only 5–7 core controls    │ • Dedicated multi-panel scientific canvas(es)  │
│   for the active pillar     │   for the active pillar                        │
│ • Minimal physics bridge    │ • Direct interactive scrubbers (t_us / pass /  │
│   sliders where needed      │   t_level_ms) and live cross-section cursor    │
│ • Compact pillar KPI strip  │                                                │
│ • "→ Next Pillar" CTA       │                                                │
└─────────────────────────────┴────────────────────────────────────────────────┘
                                 ┌─────────────────────────────────────────┐
                                 │ Slide-Over Engineering Drawer (420px)   │
                                 │ (Closed by default; 5 accordion groups) │
                                 └─────────────────────────────────────────┘
```

- **Default Landing Stage**: Opens on **`1 出墨 (Jetting)`** (or preserves URL hash `#pillar=1|2|3|overview` for direct deep-linking during live talks/demos).
- **Header De-cluttering**: Remove `S2/S3/S4` pills, `BMP`, `Compare`, `Confocal`, `MIT`, and `JSON` buttons from the top HeaderBar—they now live naturally in Pillar 2 (Strategy / BMP / Compare) or inside the Engineering Drawer (Confocal / Clean-Room & Schema JSON).

---

### 5.2 Pillar 1 — 出墨 (Jetting & Drop Formation)

#### Solver Upgrades & Bug Fixes (`src/domains/printhead/*`)
1. **Two-Pass Thermal → Viscosity Feedback (`solveCoupledTwin`)**:
   - Pass 1 evaluates Scale 1 (`cavityAcoustics.ts`) at nominal ink viscosity $\mu_0$ and Scale 2 (`manifoldHydraulics.ts`) to obtain array steady-state PZT self-heating $\Delta T_{\text{avg}}$ [°C].
   - Pass 2 computes Arrhenius-reduced operating viscosity (standard UV acrylate monomer slope $\alpha_T = 0.035\ \text{°C}^{-1}$):
     $$\mu_{\text{eff}} = \mu_0 \cdot \exp\!\left(-\alpha_T \, \Delta T_{\text{avg}}\right)$$
     and re-evaluates BOTH Scale 1 ($\mathrm{Oh}, Z, \mathrm{We}, \mathrm{Re}$, drop volume, velocity, tail breakup) AND Scale 2's manifold viscous resistance (`viscScale`) at $\mu_{\text{eff}}$ so thermal self-heating physically shifts the ink's position inside the Derby `(Re, We, Z)` window. Scale 2's residual PZT dielectric/compliance thermal shift is de-duplicated to a separate, explicitly documented reduced factor (`1 + 0.03 * ΔT` for uncooled PZT permittivity shift), preventing double-counting while preserving physical thermal-vs-hydraulic competition; `tests/seven_domain_physics.test.mjs` thermal bounds are updated transparently to reflect the coupled two-pass model.
2. **Surface Tension & Nozzle Radius Sensitivity in Acoustic Ejection (`cavityAcoustics.ts`)**:
   - Couple base velocity and drop volume to dimensionless capillary restoration ($\Delta\gamma / \gamma_{\text{nom}}$) and orifice area ratio $(R / R_{\text{nom}})^2$ when fluid surface tension or geometry varies from preset nominals, while preserving exact preset nominal calibration when `controls` equal preset defaults.
3. **Active Physical Gates (No Warning-Only Dead Indicators)**:
   - **Meniscus Instability (`!scale2.isMeniscusStable`)**:
     - If $P_{\text{men}} > 0$ (weeping / flooded nozzle): elevate velocity dispersion & flood-drop volume swelling (+15% deterministic variance) and set `meniscusState: 'flooding'`.
     - If $|P_{\text{men}}| > \Delta P_{\text{cap}}$ (air ingestion): drop ejection fails cleanly (`effectiveVolumePl = 0`, `isJetting = false`, `meniscusState: 'air_ingestion'`).
   - **Near-Threshold Voltage Jitter (`thresholdJitterCvPct`)**:
     - Inject deterministic per-nozzle/per-drop volume jitter into `scale4` scaled by `thresholdJitterCvPct * (deterministicHash(...) - 0.5) * 2` so unstable threshold driving visibly degrades landing uniformity instead of being a display-only number.
4. **Phase-Aware Shared-Wall Crosstalk (`manifoldHydraulics.ts`)**:
   - Distinguish true **same-slot** neighbors (same TDM phase `phaseIndex` within same row, index offset `±(rows * phases)`) from **adjacent-wall cross-phase** residual acoustic coupling (`±rows`, attenuated by `exp(-slotPeriodUs / dampingTauUs)`). Update `phaseIsolatedFiring` to isolate same-row adjacent channels cleanly.
5. **Single Source of Truth for Derby Splashing Boundary**:
   - Export `computeDerbyMaxWeber(Z: number): number` from `src/domains/printhead/cavityAcoustics.ts` and import it inside `envelopeCanvasRenderer.ts`—eliminating the current 2× boundary mismatch (`0.52` vs `0.26`).
6. **Solver-Driven Strobe Kinematics (`Scale1AcousticsResult`)**:
   - Add explicit timing milestones computed from physical `t_ac`, `t_cap`, `v_jet`, `ligamentRatio`, and `subpulsePeriodNs`: `meniscusRetractUs`, `pinchOffUs`, `coalesceUs`, `satellitePinchUs`, plus normalized resting meniscus deflection `meniscusSagRatio = P_men / (-DeltaP_cap)` in `[-1, 1]` so the strobe animation is 100% solver-driven.

#### Pillar 1 Controls (6 Core Controls)
1. **Drive Voltage $V$** [V] (with `[vMin, vMax]` clamp & threshold marker)
2. **Pulse Width $t_p$** [ns] (with one-click `$t_{\text{ac}}$` resonance snap)
3. **Sub-Pulse Period $\Delta t_{\text{sub}}$** [ns] (shown when `dpd > 1`)
4. **Grayscale Drops-Per-Dot `dpd`** (`1..6` segmented buttons)
5. **Ink Viscosity $\mu$** [mPa·s]
6. **Surface Tension $\gamma$** [mN/m]
*(Manifold pressure `P_men`, concurrency load, DAC step, and thermal diagnostics live in the Engineering Drawer, with a compact link button "调流道/负压 →" right inside Pillar 1.)*

#### Pillar 1 Hero Visualization
- **Top-Left (~60% width)**: **Synchronized Drive Waveform `V(t)` & Acoustic Cavity Pressure `p(t)` Oscilloscope** with a live vertical playhead line locked 1:1 to the strobe time `t_us ∈ [0, 99 µs]`.
- **Right (~40% width, tall format)**: **Large-Format Nozzle Meniscus, Piezo Chamber & Ligament Breakup Strobe** (`0–99 µs`) with Play/Pause + `t_us` scrubber:
  - Visually shows piezo wall expansion/compression synced to `V(t)`, resting meniscus curvature driven by `meniscusSagRatio`, smooth continuous ligament thinning through `pinchOffUs` into `dpd` coalescing drops (no abrupt jump), and satellite separation when `hasSatellite === true`.
- **Bottom Strip**: **Companion Derby `(Re, We, Z)` Printability Window** (brought home from VP4!) + **dpd Volume/Velocity Ladder** + key KPI pills (`Z`, `We`, `V_drop [pL]`, `v_jet [m/s]`, `Regime`, `ΔT / μ_eff`).

---

### 5.3 Pillar 2 — 打印方案 (Printing Plan & Swath Compilation)

#### Solver Upgrades & Bug Fixes (`src/domains/planner/*`, `src/domains/ballistics/*`, `src/domains/benchmarkAndExport.ts`)
1. **Decouple Pattern Firing Mask vs. TDM Phase Isolation & Hydraulic Array Load (`manifoldHydraulics.ts` + `aeroSpreadSolver.ts`)**:
   - Clarify the physical meaning of the three nozzle-state concepts so default startup never blanks the printed die or erases BMP rows:
     - `phaseIsolatedFiring`: models **TDM time-slot phase isolation** (Phases A, B, C fire in staggered non-overlapping time slots so adjacent walls never fire simultaneously—all 3 phases remain printable and `active = true`; only simultaneous shared-wall crosstalk is eliminated and slot cycle overhead is accounted for).
     - `activeConcurrencyPct` (in Engineering Drawer): represents background **printbar hydraulic load** driving 1D Poisson manifold pressure droop and thermal self-heating across the full head, without artificially blanking rows inside the simulated central active die.
     - True per-nozzle firing suppression (`!noz.isEnabledForPattern || noz.faultType === 'dead' || !scale1.isJetting`) is strictly enforced by `aeroSpreadSolver.ts` for dead fault nozzles, air-ingestion failed nozzles, out-of-swath nozzles, and zero-dpd BMP pixels.
2. **Unify BMP Nozzle Indexing Between Scale 2 and Scale 4 (`bmpSwathCompiler.ts` + `aeroSpreadSolver.ts`)**:
   - Store the exact mapped `nozzleIndex` on each `BmpFiringCell` inside `bmpSwathCompiler.ts` using the identical swath mapping span as `perNozzleDutyOverride`, so Scale 4 consumes `cell.nozzleIndex` directly (1-to-1 physical correspondence with Scale 2 manifold pressure & defect masks!).
3. **Fix Multi-Row (`rows > 2`, e.g., 4-row 600 NPI) Single-Row Collinear Mode (`swathPlanner.ts`, `aeroSpreadSolver.ts`, `stageKinematics.ts`, `manifoldHydraulics.ts`)**:
   - Replace hardcoded `2` / `p % 2` / `row === 1` with general `rows`:
     - `single_row_collinear` uses `passCount = basePassCount * rows` and interleaves `r % rows === rowInterleaveSubPass`.
     - Yaw split reports adjacent-row and full-array span `(rows - 1) * rowOffsetMm * |sin(yaw)|`.
     - Web3D nozzle rail rendering positions each `row ∈ [0..rows-1]` at its true physical `rowOffsetMm` offset instead of collapsing `row !== 0`.
4. **Promote `SwathPlanSpec` to `CoupledTwinSnapshot` & Replay Imported `JettingJob` Events (Canonical Coordinate Contract)**:
   - Attach `swathPlan: SwathPlanSpec` to `CoupledTwinSnapshot` so Pillar 2 UI and `buildJettingJobExport` read a single source of truth (eliminating duplicated stepping formulas and hardcoded offsets in `benchmarkAndExport.ts`).
   - **Canonical `JettingJob` Coordinate Mapping** (preserving strict `additionalProperties: false` in `schemas/jetting_job.schema.json`):
     - `column_tick` maps canonically to optical encoder ticks from the active die left edge: `nominalXMm = -dieHalfX + column_tick * encoderGridStepMm` (export computes `column_tick = Math.round((nominalXMm + dieHalfX) / encoderGridStepMm)`).
     - `nozzle_index` maps directly to physical printhead nozzle index `0 .. nozzle_count - 1` centered on the active die (`nominalYMm = (nozzle_index - (nozzle_count - 1) / 2) * nominalPitchMm`).
     - Update `examples/sample_hybrid_edge_lock_job.json` event ticks so the reference job lands cleanly inside the active die and default `0.80 mm` leveling ROI.
   - **Imported Job State Machine**: Loading a `JettingJob` activates pattern source `imported_job` (with an explicit banner & `Clear` button in Pillar 2); switching the Pattern Source selector to Synthetic or BMP cleanly exits `imported_job` mode, while tuning Strategy / Row Mode / `bpp` while in `imported_job` mode prompts or switches back to synthetic compilation cleanly so UI state never disagrees with displayed dots.
5. **Pass-Indexed Metadata for Interactive Replay**:
   - Every `DropletImpactPoint` already carries `passIndex` and `direction` (`+X`/`-X`); add `passCoveragePct[]`, `passDropCounts[]`, and `passActiveNozzleSpans[]` summary metrics in `SwathPlanSpec` / `Scale4BallisticsResult`.

#### Pillar 2 Controls (6 Core Controls)
1. **Pattern Source Selector (Inline, no modal required)**:
   - `合成深浅槽 (Synthetic Trench/Mesa)` | `微电路焊盘 (Micro-Circuit BMP)` | `梯度光栅 (Gradient Array BMP)` | `徽标图案 (Emblem BMP)` | `上传自定义 .BMP / Dropzone` (plus compact Invert / Fit-vs-1:1 toggle when in BMP mode).
2. **Swath Strategy**: `精细多趟 (Fine Multi-Pass)` | `高速单趟 (Fast Single-Pass)` | `分区锁边混合 (Hybrid Edge-Lock)`
3. **Grayscale Bit-Depth `bpp`**: `1 bpp` | `2 bpp` | `4 bpp`
4. **Row Compilation Mode**: `多排交错 (Multi-Row)` | `单排共线 (Single-Row Collinear)`
5. **Quasi-Periodic Anti-Moiré Interlace**: On / Off
6. **Edge Guard Band Locking**: Auto (Hybrid) / Uniform

#### Pillar 2 Hero Visualization
- **Main Interactive Pass-by-Pass Swath Simulator Canvas (~65% area)**:
  - **Pass Timeline Controls**: `[All Passes]` or step `[Pass 1] [Pass 2] ... [Pass N]` + `Play / Pause` animation sweeping the active printhead bar in `+X / -X` direction across the die, highlighting **currently firing nozzles** in that pass and progressively accumulating deposited droplets pass-by-pass!
  - Toggleable overlay layers: `Target Pattern / BMP Underlay`, `Zone Boundaries (Trench / Mesa / Guard Band)`, `Pass Direction Arrows`.
- **Right/Bottom Companion Panels (~35% area)**:
  - **Pattern / Recipe Preview Card**: Shows raw BMP vs quantized `0..N dpd` histogram (promoted out of `BmpPatternModal` directly into Pillar 2!).
  - **Unbiased Live 3-Strategy Comparison Card**: Compact live table comparing `Fine Multi-Pass` vs `Fast Single-Pass` vs `Hybrid Edge-Lock` on actual simulated `Cycle Time [s]`, `Uniformity CV [%]`, `Edge Overhang [µm]`, and `Dynamic Balanced Score` (clicking any row applies it immediately).

---

### 5.4 Pillar 3 — 液滴落点、铺展与流平 (Landing, Spreading & Leveling)

#### Solver Upgrades & New Thin-Film Leveling Engine (`src/domains/ballistics/*`, `src/domains/substrate/*`, NEW `src/domains/leveling/*`)

1. **Landing Physics Fixes (`dropletFlightPhysics.ts`, `aeroSpreadSolver.ts`)**:
   - **Coupled 2D Schiller–Naumann Drag & Consistent Reference Frame**:
     - Adopt the physical **moving-substrate / stationary-head** frame explicitly:
       - Droplet launches at nozzle exit ($z = H$, $v_x(0) = 0$, $v_z(0) = -v_{\text{jet}}$).
       - Substrate moves at velocity $+V_{\text{scan}}$; Couette air flow profile is $u_{\text{air}}(z) = V_{\text{scan}} \cdot (1 - z / H)$.
       - Relative air velocity vector is $(v_x - u_{\text{air}}(z), v_z)$, speed $v_{\text{rel}} = \sqrt{(v_x - u_{\text{air}})^2 + v_z^2}$, Reynolds number $\mathrm{Re} = \rho_{\text{air}} D v_{\text{rel}} / \mu_{\text{air}}$, drag $C_D(\mathrm{Re}) = \frac{24}{\mathrm{Re}}(1 + 0.15\mathrm{Re}^{0.687})$ applied consistently to BOTH $x$ and $z$ accelerations!
       - Horizontal landing position in **substrate coordinates** is $x_{\text{sub}} = x_{\text{fire}} + \text{dir} \cdot (x_{\text{air}}(t_f) - V_{\text{scan}} t_f)$ (so Couette air entrainment partially carries the drop with the substrate, *reducing* aerodynamic lag rather than erroneously doubling it!).
   - **Real Stage-Ramp Velocity Coupling**:
     - Sample `stageWindow.trajectory.speedAtXMm(nominalXMm)` at each column's X position! When `isConstantVelocityCleared === false` (ramp intrudes the die), droplets fired inside the ramp zone fly with the true reduced local stage speed $V_x(x)$—visibly coupling stage acceleration into ballistics, drift error, and cycle time (`stageKinematics.ts` integrates exact trapezoidal ramp + constant-velocity duration).
   - **Consistent Satellite Physics**:
     - Read actual `satShare` from `scale1.dpdLadder[dpd]` (eliminating hardcoded `0.14`).
     - Compute satellite landing position from its own slower flight ODE (`v_sat`) in the same coupled 2D drag solver (eliminating hardcoded `+4.5 µm` Y offset).

2. **Impact Spreading & Tanner Kinetics (`src/domains/leveling/spreadingKinetics.ts`)**:
   - For each droplet hitting the substrate with impact speed $v_{\text{imp}}$ and diameter $D_0 = (6V/\pi)^{1/3}$:
     - Impact Weber & Reynolds numbers: $\mathrm{We}_{\text{imp}} = \rho D_0 v_{\text{imp}}^2 / \gamma$, $\mathrm{Re}_{\text{imp}} = \rho D_0 v_{\text{imp}} / \mu_{\text{eff}}$.
     - Impact splash parameter (Mundo/Derby): $K_{\text{imp}} = \mathrm{We}_{\text{imp}}^{1/2} \mathrm{Re}_{\text{imp}}^{1/4}$ (triggers substrate impact splash only when $K_{\text{imp}}$ exceeds critical threshold, replacing the erroneous ejection-regime check).
     - Pasandideh–Fard maximum impact spread factor:
       $$\beta_{\max} = \sqrt{\frac{\mathrm{We}_{\text{imp}} + 12}{3(1 - \cos\theta_c) + 4\,\mathrm{We}_{\text{imp}} / \sqrt{\mathrm{Re}_{\text{imp}}}}}$$
     - **Two-Regime Time Coupling to $h(x, y, t)$** (preserving the `<= 4 ms` spectral scrubbing cache):
       - **Phase A — Early Impact & Tanner Spreading ($t \in [0, t_{\text{spread}}]$, typically `0 .. 2 ms`)**: `spreadingKinetics.ts` computes the transient radius ratio $\alpha_R(t) = R(t) / R_{\text{eq}}$ (fast inertial impact to $R_{\max} = \frac{1}{2}\beta_{\max} D_0$ over $\tau_{\text{imp}} \sim D_0 / v_{\text{imp}}$, relaxing viscously to volume-conserving equilibrium $R_{\text{eq}}(V, \theta_c)$). This drives the single-drop spreading diagnostic curve, impact splash flag, and Pillar 3's early-time spreading readout.
       - **Phase B — Coalescence & Capillary Leveling ($t \ge 0^+$ post-spread, scrubbed `0 .. 2000 ms`)**: `thinFilmLevelingSolver.ts` deposits every droplet at its volume-conserving equilibrium wet footprint $R_{\text{eq}}(V, \theta_c)$ to construct the cached initial wet height field $h_0(x, y)$ and its single precomputed spectral representation, guaranteeing `<= 4 ms` scrubbing and strict monotonic leveling `PV(t2) <= PV(t1)` across all leveling times.

3. **2D Continuous Thin-Film Height Field & Coalescence-Gated Spectral Orchard Leveling (`src/domains/leveling/thinFilmLevelingSolver.ts`)**:
   - **Inspection ROI Grid**:
     - Fixed power-of-two `N × N = 128 × 128` grid covering a centered physical micro-inspection patch (default `L_patch = 0.80 mm × 0.80 mm`, i.e., `6.25 µm/pixel`, with quick selector `0.5 mm / 0.8 mm / 1.6 mm` so individual `30–140 µm` droplets span `5–22` pixels cleanly).
   - **Volume-Conserving Coalescence Deposition ($t = 0^+$)**:
     - For every landed droplet (main + satellite) inside the patch (plus guard margin), deposit its exact volume-conserving spherical-cap profile $h_i(r)$ onto the 2D grid, normalized per droplet so $\sum_{x,y} h_i(x,y)\,\Delta x\,\Delta y = V_i$ (`< 0.1%` volume error).
     - Overlapping droplets **automatically sum and coalesce into continuous ridges, lines, and liquid puddles across ALL jetting regimes** (removing the 3-drop splash-only cap).
   - **Connected-Cluster Masking & Reflective Neumann Boundary (Preventing Unphysical Hydrophobic Melting)**:
     - Label 4-connected wetted components (`h_0 > 0`) on the `128 × 128` grid and record how many droplet centers fall inside each connected component:
       - **Isolated single droplets** (`dropCount === 1`, e.g., high-contact-angle `32°` domes spaced wider than `2 R_eq`) are already at their equilibrium Young spherical cap—they are **masked out of capillary leveling** (`h_wet(x,y,t) = h_0(x,y)` until evaporation shrinkage), preventing isolated hydrophobic caps from falsely melting across dry substrate! When `coalescenceConnectivityPct < 5%`, the solver explicitly reports `filmRegime: 'isolated_pinned_caps'` and surfaces a clear physics hint ("液滴未接触并合：降低接触角、增大 dpd 或加密排布以触发连续流平").
       - **Coalesced multi-drop clusters** (`dropCount >= 2`, `filmRegime: 'partial_coalescence' | 'continuous_film'`) undergo spectral Orchard capillary leveling strictly within their wetted cluster domain:
         1. Use **zero-flux reflective (mirror-symmetric / Neumann DCT-II via pure-TS Radix-2 FFT)** boundary conditions at patch borders to prevent periodic wrap-around bleeding across die or BMP edges.
         2. Compute cluster mean film thickness $h_{\text{ref}}$ over coalesced wetted pixels only, and evaluate effective mobility time:
            $$t_{\text{eff}}(t) = \begin{cases} t, & \phi_{\text{solid}} \ge 0.9999 \\ \tau_{\text{pin}}\left(1 - e^{-t/\tau_{\text{pin}}}\right), & \phi_{\text{solid}} < 0.9999 \end{cases}$$
         3. For coalesced pixels, evolve the **height excess above local cluster equilibrium** $\Delta h_0 = h_0 - \bar{h}_{\text{cluster}}$ (or full masked field with strictly clamped dry support `M(x,y) ∈ {0,1}`): apply spectral Orchard attenuation $\exp(-\frac{\gamma h_{\text{ref}}^3}{3\mu_0}(k_x^2+k_y^2)^2 t_{\text{eff}}(t))$ with **wetted-support projection** (`h = 0` outside `M`, `h >= 0` inside `M`) followed by per-cluster exact volume renormalization so liquid **never bleeds onto dry substrate**, biharmonic undershoot is eliminated, and each connected puddle/film levels monotonically to a flat plateau of exact conserved volume (`< 0.5%` error)!
         4. On a 100% fully wetted periodic/reflective continuous film (used for the analytical 1D cosine-ripple unit test), the support mask is uniformly `1`, reducing **identically** to exact analytical Orchard decay $\exp(-\frac{\gamma h_0^3}{3\mu} k^4 t)$ (`< 2%` error)!
     - **Dry-Film Curing & Coffee-Ring Edge Mode**:
       - Dry thickness field $h_{\text{dry}}(x, y, t) = (1 - f_{\text{evap}}(t)) \cdot h_{\text{wet}}(x, y, t)$, where $f_{\text{evap}}(t) = f_{\text{evap,final}}(1 - e^{-t/\tau_{\text{pin}}})$ uses the continuous evaporation model fixed in Phase 1.
       - Optional capillary outward-flow coffee-ring modulation (active only when `nonVolatileSolidsRatio < 0.98` and user toggles `Coffee-Ring Effect`): redistributes a bounded mass-conserving fraction (`<= 15%`) of drying solute from interior pixels toward perimeter contact-line gradient peaks (`|∇h|`) within each wetted mask, conserving total dry volume to `< 0.1%`.
   - **Film Metrology Outputs (`LevelingFrameResult`)**:
     - `filmRegime`: `'empty' | 'isolated_pinned_caps' | 'partial_coalescence' | 'continuous_film'`
     - `meanWetThicknessNm`, `meanDryThicknessNm`
     - `roughnessRaNm` (arithmetic mean deviation over active wetted region)
     - `peakToValleyNm` (`max - min` over coalesced interior, or cap apex height when isolated)
     - `planarizationRatioPct`: $100 \times \max(0, 1 - \text{PV}(t)/\text{PV}(0))$ (explicitly `0%` for `isolated_pinned_caps`)
     - `wettedCoveragePct`, `coalescenceConnectivityPct` (% of droplets merged into `dropCount >= 2` clusters)
     - `volumeConservationErrorPct` (verified `< 0.5%` in unit tests!)
     - `characteristicLevelingTimeMs` ($\tau_{\text{Orchard}}$ at dominant pitch wavelength $\lambda = p_{\text{nom}}$)
     - `profileX(rowIdx)` & `profileY(colIdx)` arrays containing initial `h0(x)` [nm], current `h(x, t)` [nm], and `h_dry(x)` [nm].

#### Pillar 3 Controls (6 Core Controls — 3 Bridge + 3 Wetting/Leveling)
1. **Scan Speed $V_{\text{scan}}$** [mm/s] *(bridge control)*
2. **Standoff Height $H_0$** [mm] *(bridge control)*
3. **Substrate Preset** (`High-Dome Glass` / `Low-Angle Coated Glass` / `Plasma-Primed Wafer` / `Patterned Quartz` / `Custom`)
4. **Contact Angle $\theta_c$** [°] (`0.5° .. 90°`)
5. **Non-Volatile Solids $\phi_{\text{solid}}$** [%] (`20% .. 100%`)
6. **Leveling Time Scrubber $t$** (`0 ms → 2000 ms` + `Dry Cure` preset + `Play / Pause` + `Coffee-Ring` toggle)

#### Pillar 3 Hero Visualization
- **View Mode Switcher (3 Complementary Lenses inside Pillar 3)**:
  1. **`2D 膜厚与流平剖面 (2D Film & Profile)` — Default View**:
     - Top (~65% height): High-contrast perceptually uniform colormap of `h(x, y, t)` [nm] with a **draggable horizontal/vertical cross-section crosshair line** + hover readout `(x, y, h_0, h(t), h_dry)`.
     - Bottom (~35% height): **Live 1D Cross-Sectional Profile Plot `h(x)`** overlaying dashed initial deposited domes `h(x, 0)`, filled solid leveled curve `h(x, t)`, and target mean thickness line, with live `Ra`, `PV`, `Planarization %`, and `Orchard τ` badges.
  2. **`落点微距 (Landing Dots & 6× Loupe)`**:
     - Preserves precision sub-micron landing inspection (nominal vs actual centers, Couette drift vectors, satellite pairs, dry vs wet rings, edge guard band overhang).
  3. **`Web3D 连续液膜与喷印仿真 (Web3D Film & Rain)`**:
     - Provides a clean two-scale toggle inside Lens #3:
       - **`微观连续液膜 (Micro Film 0.80 mm)` — Default**: Dedicated micro-patch Three.js scene where a vertically exaggerated `128 × 128` continuous liquid `PlaneGeometry` mesh fills the viewport, morphing smoothly from discrete contact-angle-accurate spherical caps (`wetApexHeightUm(θ_c)`) into a leveled thin film as `t` advances, with camera presets (`Iso`, `Cross-Section`, `Top-Down`).
       - **`整机晶圆台架 (Macro Wafer & Gantry 10 mm)`**: Refactored full-wafer Three.js scene showing all `rows` nozzle rails at true `rowOffsetMm`, falling droplet rain, wafer bow, stage acceleration ramp ribbon, true contact-angle-scaled landed caps, and a highlighted `0.80 mm` ROI frame box.

---

### 5.5 Auxiliary Engineering & Calibration Drawer (`工程辅控抽屉`)

Accessible via a single clean button in the top HeaderBar (`工程辅控` with a subtle amber dot ONLY when an auxiliary constraint triggers a warning, e.g., ramp intrusion, speed over limit, meniscus unstable, or alignment drift). Slide-over panel (`420 px` wide, collapsible accordions, **closed by default**):

1. **机台运动学与助跑斜坡 (Stage Kinematics & Ramp)**: `a_stage`, `L_margin`, `τ_idle`, ramp clearance indicator + mini `V_x(x)` sparkline (now truly coupled to Pillar 3 ballistics when intruding!).
2. **流道水力学与热耦合 (Fluidics Manifold & Thermal)**: `P_men`, `Active Concurrency Load`, `ΔP_cap` stability gauge, `ΔT` thermal viscosity shift readout, and compact 1D Poisson nozzle pressure-droop chart.
3. **编码器、偏航与多排硬件对齐 (Encoder, Yaw & Multi-Row Alignment)**: `θ_yaw`, `Δx_row`, `Δv_row`, `ABC Phase Comp`, `Phase-Isolated Firing`, `Fault Nozzles`, `Wafer Bow ΔH`.
4. **真实点阵逆向标定与共聚焦工具 (Dot-Matrix Inverse Metrology & Confocal Inverter)**:
   - **Critical Domain 07 Fix (`src/domains/metrology/inverseCalibrator.ts`)**: Replace the tautological `controls` read/negation with **genuine dot-array residual statistical inversion** strictly from `scale4.dots` (never reading `controls.headYawDeg`, `controls.rowTimingTrimUm`, or `controls.interRowVelocityDeltaPct`):
     - Compute per-dot placement residuals `dxUm = (dot.xMm - dot.nominalXMm) * 1000`, `dyUm = (dot.yMm - dot.nominalYMm) * 1000` over landed main dots grouped by `(rowIndex, direction, dpd)` (immune to asymmetric BMP patterns or mixed `dpd` passes!).
     - Invert $\hat{\theta}_{\text{yaw}}$ directly from the empirical `row 1 - row 0` Y-residual shift `mean(dy_row1) - mean(dy_row0)` and known `rowOffsetMm`.
     - For bidirectional passes (`+X` and `-X` both present, matched by same `dpd` level or normalized by nominal flight time $t_f(\text{dpd})$): separate static encoder timing offset $\Delta\hat{x}_{\text{row}}$ (symmetric `(+X + -X)/2` inter-row X residual minus known `triggerSync.baseEncoderRowHalfShiftUm`) from velocity differential $\Delta\hat{v}_{\text{row1}}$ (antisymmetric `(+X - -X)/2` residual divided by $V_{\text{scan}} t_f$).
     - For unidirectional 1-pass modes (`fast_singlepass`, zero `-X` dots): still invert $\hat{\theta}_{\text{yaw}}$ cleanly, and emit explicit `identifiability: 'unidirectional_ambiguous'` so the UI clearly explains why bidirectional passes are required to decouple `Δx_row` from `Δv_row1`.
     - Update legacy exact-equality assertions in `tests/physics_and_compliance.test.mjs` to physical statistical tolerances (`±0.25 µm` trim, `±0.25%` velocity, `±5 arcsec` yaw) so both real dot-matrix inversion and deterministic threshold jitter are genuinely verified!
   - Retain the standalone `ConfocalMetrologyModal` launcher inside this drawer accordion.
5. **开源合规与 Schema JSON 导入导出 (Clean-Room & Schema I/O)**:
   - Houses Clean-Room MIT statement, open academic references, and hardened `printhead_preset.schema.json` / `jetting_job.schema.json` Import/Export tools (removing `MIT` and `JSON` buttons from the main HeaderBar).

---

### 5.6 Pipeline Overview Mode (`全链路总览`)

One-click toggle in the top causal bar presenting a compact 3-column summary card strip (`1 出墨` → `2 打印方案` → `3 落点·铺展·流平`):
- Each card shows a live mini-preview thumbnail canvas (e.g., Derby dot + drop glyph | Pass coverage mini-map | Leveled 2D thickness mini-map) + 3 headline KPIs + a one-click `深入此环节 →` button.
- Ideal as the opening/closing overview slide during live presentations without forcing 65 controls onto the canvas.

---

## 6. Decisions Made vs. Left to the Builder

### Explicitly Decided (User Approved / Architecture Locked)
- Clean-room attribution unified to `OpenJetTwin Contributors` (already enforced on `clean-main`).
- Three core pillars (`出墨` → `打印方案` → `落点·铺展·流平`) with Option A layout (`Guided 3-Stage Studio + Pipeline Overview Toggle + Slide-Over Engineering Drawer`).
- 2D spectral Orchard capillary leveling (`128 × 128` pure-TS Radix-2 2D FFT) with volume conservation, 1D cross-section `h(x)`, and Web3D continuous morphing surface.
- All 13 baseline solver disconnects/bugs listed in §§5.2–5.5 MUST be fixed with unit test regression coverage.

### Calls Made by Designer (Resolved via Builder Check; Open to User Override)
1. **Default Landing Stage**: Open on `1 出墨` with a prominent `→ 下一步：打印方案` button and URL hash routing (`#stage=jetting|plan|leveling|overview`).
2. **Coalescence-Gated Reflective Thin-Film Leveling**: Isolated hydrophobic droplets (`dropCount === 1`, e.g., `32°` glass) remain crisp Equilibrium Young caps (`filmRegime: 'isolated_pinned_caps'`) and never falsely melt across dry gaps; only coalesced multi-drop clusters (`dropCount >= 2`) undergo reflective Neumann spectral Orchard planarization strictly inside their wetted support mask with exact mass conservation (`< 0.5%` error).
3. **Two-Regime Spreading/Leveling Separation**: `spreadingKinetics.ts` governs early impact/Tanner spreading diagnostics (`0 .. 2 ms`, $\mathrm{We}_{\text{imp}}$, $\beta_{\max}$, $K_{\text{imp}}$ splash), while `thinFilmLevelingSolver.ts` deposits equilibrium wet caps $R_{\text{eq}}$ into a single cached reflective spectrum for `<= 4 ms` scrubbing and guaranteed monotonic capillary leveling.
4. **Decoupled `phaseIsolatedFiring` vs. `activeConcurrencyPct`**: `phaseIsolatedFiring` models TDM time-slot crosstalk suppression (keeping all 3 phases printing); `activeConcurrencyPct` drives full-bar hydraulic load/droop without blanking the central printed die.
5. **Thermal Two-Pass De-duplication**: Pass 2 applies Arrhenius viscosity reduction ($\alpha_T = 0.035\ \text{°C}^{-1}$) to BOTH Scale 1 acoustics and Scale 2 manifold viscous resistance, while reducing Scale 2's PZT permittivity compliance term to `1 + 0.03 * ΔT` to prevent double counting.
6. **Canonical `JettingJob` Tick Mapping**: `column_tick` maps cleanly to optical encoder ticks from `-dieHalfX` (`encoderGridStepMm`) and `nozzle_index` maps directly to physical printhead nozzles centered on the active die, preserving strict `additionalProperties: false` schema compatibility.
7. **Domain 07 Residual Inversion & Unidirectional Identifiability**: `inverseCalibrator.ts` inverts from per-dot `(dx, dy)` residuals grouped by `(row, direction, dpd)` with physical statistical tolerances (`±0.25 µm` / `±0.25%` / `±5 arcsec`), emitting `unidirectional_ambiguous` on 1-pass modes.
8. **Two-Scale Web3D Switch**: Pillar 3 Lens #3 defaults to the dedicated `Micro Film (0.80 mm)` morphing liquid surface scene, with a one-click toggle to `Macro Wafer & Gantry (10 mm)`.
9. **FFT Grid Resolution & Coffee-Ring Default**: `128 × 128` grid over a `0.80 mm × 0.80 mm` default micro-patch (`0.5 / 0.8 / 1.6 mm` selector); Coffee-Ring modulation off on `100%` solids presets and optional when `nonVolatileSolidsRatio < 0.98`.

### Left to the Builder (Implementation Discretion)
- Exact internal decomposition of `src/domains/leveling/` submodules (`fft2d.ts`, `spreadingKinetics.ts`, `thinFilmLevelingSolver.ts`).
- Exact React component folder layout (`src/components/stages/Stage1Jetting.tsx`, `Stage2Plan.tsx`, `Stage3Leveling.tsx`, `PipelineOverview.tsx`, `EngineeringDrawer.tsx`) and retirement/refactoring of legacy `Viewport1–4` wrappers.
- Canvas DPR scaling, colormap LUT arrays (perceptually uniform, colorblind-safe Viridis/Cividis-family or Shoreline-harmonized Teal-Amber LUT), and requestAnimationFrame throttling details.
- Exact test file organization across `tests/*.test.mjs`.

---

## 7. Verification & Acceptance Criteria

Before Phase 2 is declared complete:
1. **Physics & Conservation Unit Tests**:
   - Volume conservation of 2D height-field deposition, spectral leveling (`t = 0..2000 ms`), and coffee-ring redistribution `< 0.5%`.
   - Monotonic roughness decay (`PV(t2) <= PV(t1)` for `t2 > t1` when `solids = 1.0`) and analytical validation against 1D cosine-ripple Orchard decay $\exp(-\frac{\gamma h_0^3}{3\mu} k^4 t)$ within `< 2%`.
   - Thermal-to-viscosity feedback changes Scale 1 `Z` and drop velocity measurably when PZT self-heating increases.
   - Stage ramp intrusion physically alters landing X/drift in the intruded zone.
   - Domain 07 `inverseCalibrator.ts` accurately recovers yaw/row-trim/velocity asymmetry **solely from `scale4.dots`** (verified by passing dummy zeroed alignment controls with perturbed dots!).
   - 4-row `600 NPI` single-row collinear mode prints all 4 sub-passes without dropping rows.
   - Imported `JettingJob` events visibly drive simulated dot positions.
2. **Build, Typecheck & Clean-Room Gate**:
   - `npx tsc -b` passes with 0 errors.
   - `npm test` passes 100%.
   - `npm run build && node scripts/audit_compliance.mjs --include-dist --check-git` passes with `0 leaks`.
3. **Visual UI Inspection**:
   - Start local preview and visually verify all 3 pillars, Pipeline Overview, Engineering Drawer, Daylight/Night themes, and EN/中 toggle (zero overlapping labels, crisp 1D cross-section, smooth leveling evolution).
