# OpenJetTwin Phase 2: Three-Pillar Causal Digital Twin & Thin-Film Leveling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task directly on `main` (no feature branches per user instruction). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor `OpenJetTwin` around the three causal physical pillars (**1. 出墨 Jetting → 2. 打印方案 Swath Plan → 3. 落点·铺展·流平 Landing, Spreading & Leveling**), close all 13 baseline solver disconnects, add a deterministic `128 × 128` coalescence-gated reflective spectral Orchard capillary leveling engine, and fold auxiliary rig/calibration tools into a slide-over Engineering Drawer.

**Architecture:** Preserve the clean-room pure-TypeScript multi-domain pipeline in `src/domains/` while adding `src/domains/leveling/` (`fft2d.ts`, `spreadingKinetics.ts`, `thinFilmLevelingSolver.ts`) and upgrading `solveCoupledTwin` with two-pass thermal-viscosity coupling, consistent 2D landing aerodynamics, genuine dot-residual Domain 07 inversion, and `SwathPlanSpec` / `ImportedJob` SSOT. Replace the 2×2 four-viewport layout with an Option A Guided 3-Stage Studio (`Stage1Jetting`, `Stage2Plan`, `Stage3Leveling`) + `PipelineOverview` + `EngineeringDrawer` controlled via a compact causal `HeaderBar` and URL hash routing (`#stage=jetting|plan|leveling|overview`).

**Tech Stack:** React 18, TypeScript 5.6, Vite 5, Tailwind CSS, Three.js (`0.170.0`), Node native test runner (`node --experimental-strip-types --test`), zero new npm dependencies.

**Spec:** [2026-12-16-three-pillar-digital-twin-design.md](../specs/2026-12-16-three-pillar-digital-twin-design.md)

## Global Constraints
- **Branch & Attribution**: Work directly on `main` (never create feature branches or push remote); commit as `OpenJetTwin Contributors <ClimbHillTmr@users.noreply.github.com>`.
- **Zero-Dependency Pure-TS Solvers**: No new npm packages; Radix-2 2D FFT / reflective DCT implemented in pure TypeScript; zero `Math.random()` anywhere in solvers (use `deterministicHash`).
- **Performance Budgets**: `solveCoupledTwin` `<= 15 ms` median; `128 × 128` leveling deposition + spectrum precompute `<= 12 ms`; interactive `evaluateLevelingAtTime(field, tMs)` `<= 4 ms`.
- **Clean-Room & Schema Gate**: `npm run audit:compliance && npm test && npm run build && node scripts/audit_compliance.mjs --include-dist --check-git` MUST exit `0` with `0 leaks`; `schemas/printhead_preset.schema.json` and `schemas/jetting_job.schema.json` retain strict `"additionalProperties": false`.
- **Bilingual & Theme Parity**: All UI controls, labels, KPIs, and hints support `EN / 中` and Shoreline Daylight / Deep-Water Night palettes; no hardcoded strategy winners.

## Review Focus
1. **Isolated hydrophobic droplets (`high_dome_glass`, `32°`)**: Must NEVER melt into a continuous sheet under spectral leveling (`filmRegime === 'isolated_pinned_caps'`, `planarizationRatioPct === 0`, zero liquid bleeding onto dry pixels) — pinned in Task 4 (`tests/leveling_physics.test.mjs`).
2. **Meniscus air-ingestion (`|P_men| > ΔP_cap`) & flooding (`P_men > 0`)**: Must physically halt jetting (`isJetting === false`, zero landed drops) or inject flooding variance instead of rendering normal dots with a warning badge — pinned in Task 1 (`tests/seven_domain_physics.test.mjs`).
3. **Default startup `hybrid_edge_lock` + `phaseIsolatedFiring: true` + `activeConcurrencyPct: 40`**: Must print 100% of active-die rows and BMP pixels (zero silent blanking of 2/3 phases) while still reflecting hydraulic droop and TDM slot crosstalk isolation — pinned in Task 1 & Task 2 (`tests/bmp_simulation.test.mjs`).
4. **Unidirectional 1-pass mode (`fast_singlepass`) & asymmetric BMPs in Domain 07 `inverseCalibrator.ts`**: Must still recover `θ_yaw` cleanly without NaN and emit `identifiability: 'unidirectional_ambiguous'` (never fabricating `Δx_row` / `Δv_row1` or leaking `controls`) — pinned in Task 3 (`tests/physics_and_compliance.test.mjs`).
5. **Zero-drop / empty ROI (`isJetting === false` or off-ROI BMP) in Pillar 3 leveling & Web3D**: Must return finite `0` KPIs (`filmRegime: 'empty'`, `volumeConservationErrorPct: 0`) without `NaN` division or WebGL vertex corruption — pinned in Task 4 (`tests/leveling_physics.test.mjs`).

---

## File Structure Map

| Responsibility | Files Created / Modified |
|---|---|
| **Pillar 1 Physics & Contracts** | Modify: `src/contracts/printhead.contract.ts`, `src/domains/printhead/cavityAcoustics.ts`, `src/domains/printhead/manifoldHydraulics.ts`, `src/domains/index.ts`, `src/components/viewports/envelopeCanvasRenderer.ts` |
| **Pillar 2 Planner, Multi-Row, BMP & Job Replay** | Modify: `src/contracts/trigger.contract.ts`, `src/contracts/bmp.contract.ts`, `src/contracts/metrology.contract.ts`, `src/domains/planner/swathPlanner.ts`, `src/domains/planner/bmpSwathCompiler.ts`, `src/domains/stage/stageKinematics.ts`, `src/domains/benchmarkAndExport.ts`, `examples/sample_hybrid_edge_lock_job.json` |
| **Pillar 3 Landing & Real Domain 07 Inversion** | Modify: `src/domains/ballistics/dropletFlightPhysics.ts`, `src/domains/ballistics/aeroSpreadSolver.ts`, `src/domains/metrology/inverseCalibrator.ts` |
| **NEW Thin-Film Spreading & Orchard Leveling** | Create: `src/contracts/leveling.contract.ts`, `src/domains/leveling/fft2d.ts`, `src/domains/leveling/spreadingKinetics.ts`, `src/domains/leveling/thinFilmLevelingSolver.ts`, `src/domains/leveling/index.ts`, `tests/leveling_physics.test.mjs`; Modify: `src/contracts/index.ts`, `src/contracts/metrology.contract.ts`, `src/domains/index.ts` |
| **UI Shell, Stage 1 (出墨) & Stage 2 (打印方案)** | Create: `src/components/stages/Stage1Jetting.tsx`, `src/components/stages/Stage2Plan.tsx`, `src/components/viewports/swathPlayerRenderer.ts`; Modify: `src/App.tsx`, `src/components/HeaderBar.tsx`, `src/components/viewports/acousticsCanvasRenderer.ts` |
| **Stage 3 (落点·铺展·流平), Overview & Drawer** | Create: `src/components/stages/Stage3Leveling.tsx`, `src/components/stages/PipelineOverview.tsx`, `src/components/drawer/EngineeringDrawer.tsx`, `src/components/viewports/filmHeightCanvasRenderer.ts`, `src/components/viewports/web3dMicroFilmFactory.ts`; Modify: `src/components/viewports/web3dStageHelpers.ts`, `src/components/Viewport2Web3D.tsx`, `src/components/Viewport3DotMatrix.tsx`, `src/App.tsx` |
| **Docs & Final Gate** | Modify: `README.md`, `README.zh-CN.md`, `docs/ARCHITECTURE_AND_PHYSICS_SPEC.md`, `docs/SCHEMA_AND_INTEGRATION_GUIDE.md` |

---

### Task 1: Pillar 1 Physics — Thermal-Viscosity Loop, Active Meniscus Gates, Phase-Aware Crosstalk & Derby SSOT

**Files:**
- Modify: `src/contracts/printhead.contract.ts`
- Modify: `src/domains/printhead/cavityAcoustics.ts`
- Modify: `src/domains/printhead/manifoldHydraulics.ts`
- Modify: `src/domains/printhead/index.ts`
- Modify: `src/domains/index.ts`
- Modify: `src/components/viewports/envelopeCanvasRenderer.ts`
- Test: `tests/seven_domain_physics.test.mjs`

**Interfaces:**
- Consumes: `PrintheadPreset`, `TwinControlState`, `SwathPlanSpec`
- Produces:
  - `computeDerbyMaxWeber(zNumber: number): number` exported from `src/domains/printhead/cavityAcoustics.ts` and re-exported via `src/domains/printhead/index.ts` & `src/domains/index.ts`.
  - Extended `Scale1AcousticsResult`: adds `effectiveViscosityMpaS: number`, `meniscusState: 'stable' | 'flooding' | 'air_ingestion'`, `meniscusSagRatio: number`, `strobeKinematics: { meniscusRetractUs: number; pinchOffUs: number; coalesceUs: number; satellitePinchUs: number }`, and per-entry `satShare: number` on `dpdLadder[]`.
  - Extended `NozzleChannelState`: adds `isEnabledForPattern: boolean` (distinct from background `active` hydraulic load mask) and `sameSlotNeighborCount: number`, `adjacentCrossPhaseCount: number`.
  - `solveScale1Acoustics(preset, controls, options?: { effectiveViscosityMpaS?: number; meniscusState?: 'stable' | 'flooding' | 'air_ingestion'; capillaryCeilingMbar?: number })`
  - `solveScale2ManifoldAndCrosstalk(preset, controls, scale1, scale3, swathPlan?, options?: { effectiveViscosityMpaS?: number })`

- [ ] **Step 1: Write failing tests in `tests/seven_domain_physics.test.mjs`**

Add assertions covering:
1. Two-pass thermal → viscosity coupling: comparing `thermal_self_heating_gain: 0` vs `0.40` at `activeConcurrencyPct: 90` produces `snapHot.scale1.effectiveViscosityMpaS < snapCold.scale1.effectiveViscosityMpaS` (`exp(-0.035 * ΔT)` within `2%`) and measurably raises `snapHot.scale1.zNumber > snapCold.scale1.zNumber`.
2. Surface tension sensitivity: increasing `surfaceTensionMnM` from `25` to `45` measurably lowers `scale1.initialVelocityMS` (capillary restoration).
3. Active meniscus gates: setting `meniscusPressureMbar: -85` (exceeding `capillaryCeilingMbar`) yields `scale1.meniscusState === 'air_ingestion'`, `scale1.isJetting === false`, and `scale4.dots.length === 0`; setting `meniscusPressureMbar: +5` yields `scale1.meniscusState === 'flooding'`.
4. `computeDerbyMaxWeber(Z)` equals the threshold used in `cavityAcoustics.ts` (`(22 / Math.pow(Math.max(0.5, Z), 0.32)) ** 2 * 0.52`).
5. `phaseIsolatedFiring: true` keeps all 3 phases `A/B/C` printable (`nozzles.filter(n => n.isEnabledForPattern && n.faultType !== 'dead').length === preset.geometry.nozzle_count`) while reducing `crosstalkViolationCount` to `0`.
6. `scale1.strobeKinematics.pinchOffUs > scale1.strobeKinematics.meniscusRetractUs` and `coalesceUs > pinchOffUs`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test tests/seven_domain_physics.test.mjs`
Expected: FAIL (missing `computeDerbyMaxWeber`, `effectiveViscosityMpaS`, `meniscusState`, `strobeKinematics`, `isEnabledForPattern`).

- [ ] **Step 3: Update `src/contracts/printhead.contract.ts`, `src/domains/printhead/cavityAcoustics.ts`, `src/domains/printhead/manifoldHydraulics.ts`, `src/domains/index.ts`, and `src/components/viewports/envelopeCanvasRenderer.ts`**

Exact pinned rules from Spec §5.2 & §5.3:
- Export `computeDerbyMaxWeber(Z)` from `cavityAcoustics.ts` and replace the hardcoded `0.26` multiplier in `envelopeCanvasRenderer.ts` with `computeDerbyMaxWeber(Z)`.
- Compute `capillaryCeilingMbar = (4 * gamma / D) * 1e-2` before Scale 1 so `meniscusState` (`'flooding'` if `P_men > 0`, `'air_ingestion'` if `Math.abs(P_men) > capillaryCeilingMbar`, else `'stable'`) and `meniscusSagRatio = clamp(P_men / Math.max(1, capillaryCeilingMbar), -1.2, 1.2)` feed directly into `solveScale1Acoustics`.
- When `meniscusState === 'air_ingestion'`, force `isJetting = false`, `baseDropVolumePl = 0`, `mainDropVolumePl = 0`, `initialVelocityMS = 0`. When `meniscusState === 'flooding'`, apply `+15%` volume swell and `+4.5%` jitter CV.
- Scale `v1Pl` and `vel0` gently with `(R / R_nom)^2` and surface-tension capillary energy `1 - 0.12 * (gamma - gamma_nom) / gamma_nom`, evaluating identically to preset nominals when inputs match preset defaults.
- Expose `satShare` on each `dpdLadder` entry and compute physical `strobeKinematics` (`meniscusRetractUs`, `pinchOffUs`, `coalesceUs`, `satellitePinchUs`) from `t_ac`, `t_cap`, `subpulsePeriodNs`, and `tBreakUs`.
- In `manifoldHydraulics.ts`:
  - Separate `isEnabledForPattern` (true unless dead/air-ingested or zero-duty BMP nozzle) from background `hydraulicLoadMask` (driven by `activeConcurrencyPct` or BMP duty for 1D Poisson gallery droop & thermal load).
  - Model `phaseIsolatedFiring` as TDM time-slot phase isolation: all phases A/B/C stay `isEnabledForPattern = true`; compute true same-slot neighbors at `k ± (rows * phases)` vs adjacent cross-phase walls at `k ± rows` attenuated by `Math.exp(-phaseSlotDurationUs / dampingTauUs)` (suppressed when `phaseIsolatedFiring === true`).
  - Evaluate `viscScale` at `effectiveViscosityMpaS` and reduce PZT dielectric compliance gain from `0.055 * ΔT` to `0.03 * ΔT` so two-pass Arrhenius viscosity reduction (`α_T = 0.035 °C⁻¹`) and PZT permittivity shift do not double-count.
- In `src/domains/index.ts` (`solveCoupledTwin`): run deterministic 2-pass Picard coupling:
  - Pass 1: `scale1_p1` at `controls.viscosityMpaS` → `scale2_p1` → `muEff = controls.viscosityMpaS * Math.exp(-0.035 * scale2_p1.thermalDeltaTC)`.
  - Pass 2: `scale1` at `muEff` → `scale2` at `muEff`.
- Update `tests/seven_domain_physics.test.mjs` thermal bounds transparently to reflect the coupled two-pass model.

- [ ] **Step 4: Run full verification for Task 1**

Run: `npx tsc -b && npm test && npm run audit:compliance`
Expected: `0` TS errors, all test suites PASS, `0 leaks`.

- [ ] **Step 5: Commit on `main`**

```bash
git add src/contracts/printhead.contract.ts src/domains/printhead/ src/domains/index.ts src/components/viewports/envelopeCanvasRenderer.ts tests/seven_domain_physics.test.mjs
GIT_AUTHOR_NAME="OpenJetTwin Contributors" GIT_AUTHOR_EMAIL="ClimbHillTmr@users.noreply.github.com" GIT_COMMITTER_NAME="OpenJetTwin Contributors" GIT_COMMITTER_EMAIL="ClimbHillTmr@users.noreply.github.com" git commit -m "feat(printhead): add two-pass thermal-viscosity loop, active meniscus gates, phase-aware crosstalk, and Derby SSOT"
```

---

### Task 2: Pillar 2 Planner — Multi-Row Collinear, BMP Nozzle Alignment, `SwathPlanSpec` SSOT & `JettingJob` Replay

**Files:**
- Modify: `src/contracts/trigger.contract.ts`
- Modify: `src/contracts/metrology.contract.ts`
- Modify: `src/domains/planner/swathPlanner.ts`
- Modify: `src/domains/planner/bmpSwathCompiler.ts`
- Modify: `src/domains/stage/stageKinematics.ts`
- Modify: `src/domains/benchmarkAndExport.ts`
- Modify: `src/domains/index.ts`
- Modify: `examples/sample_hybrid_edge_lock_job.json`
- Test: `tests/bmp_simulation.test.mjs`, `tests/physics_and_compliance.test.mjs`

**Interfaces:**
- Consumes: `PrintheadPreset`, `TwinControlState`, `SubstrateFieldGeometry`, `JettingJob`
- Produces:
  - Extended `SwathPlanSpec`: adds `patternSource: 'synthetic' | 'bmp' | 'imported_job'`, `resolveNozzleIndexForRow: (rowIdx: number, pass: PlannedPassDescriptor) => number`, `importedJobEvents?: { passIndex: number; direction: '+X' | '-X'; ySubpixelShiftUm: number; columnTick: number; nozzleIndex: number; dpd: number }[]`.
  - Extended `TwinControlState`: adds optional `importedJob?: JettingJob`.
  - Extended `CoupledTwinSnapshot`: exposes `swathPlan: SwathPlanSpec`.
  - Extended `Scale4BallisticsResult`: adds `passSummaries: { passIndex: number; direction: '+X' | '-X'; dropCount: number; activeNozzleMin: number; activeNozzleMax: number; cumulativeCoveragePct: number }[]`.
  - Canonical `JettingJob` tick helpers exported from `src/domains/planner/swathPlanner.ts`:
    - `columnTickToNominalXMm(columnTick: number, dieHalfXMm: number, encoderGridStepUm: number): number`
    - `nominalXMmToColumnTick(nominalXMm: number, dieHalfXMm: number, encoderGridStepUm: number): number`
    - `nozzleIndexToNominalYMm(nozzleIndex: number, nozzleCount: number, nominalPitchMm: number): number`

- [ ] **Step 1: Write failing tests in `tests/bmp_simulation.test.mjs` and `tests/physics_and_compliance.test.mjs`**

Add tests asserting:
1. 4-row `600 NPI` printhead (`preset600`, `rows: 4`) in `single_row_collinear` mode produces `swathPlan.passCount === swathPlan.basePassCount * 4` and deposits dots across all 4 interleave sub-passes (`rowInterleaveSubPass ∈ {0,1,2,3}`).
2. BMP mode maps each sampled row `r` via `swathPlan.resolveNozzleIndexForRow(r, pass)` to the exact same nozzle range where `swathPlan.perNozzleDutyOverride` is non-zero (`> 90%` of BMP fired dots hit nozzles with `perNozzleDutyOverride[nozzleIndex] > 0`).
3. `snapshot.swathPlan` is present on `CoupledTwinSnapshot` and `buildJettingJobExport(snapshot)` round-trips `column_tick` via `nominalXMmToColumnTick` / `columnTickToNominalXMm` within `<= encoderGridStepUm * 0.5`.
4. Passing `controls.importedJob` loaded from `examples/sample_hybrid_edge_lock_job.json` sets `swathPlan.patternSource === 'imported_job'`, lands dots inside the active die (`|xMm| <= dieHalfXMm`) and default `0.80 mm` ROI, and matches the exact event count & pass indices in the JSON file.
5. `scale4.passSummaries.length === swathPlan.passCount` with monotonically non-decreasing `cumulativeCoveragePct`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --experimental-strip-types --test tests/bmp_simulation.test.mjs tests/physics_and_compliance.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement planner, multi-row, BMP index alignment, `JettingJob` replay, and sample job tick alignment**

Exact pinned rules from Spec §5.3:
- In `swathPlanner.ts`:
  - Generalize `single_row_collinear` to arbitrary `rows = Math.max(1, preset.geometry.rows)`: `passCount = singleRowMode ? basePassCount * rows : basePassCount`, `rowInterleaveSubPass = singleRowMode ? p % rows : 0`, `logicalPass = singleRowMode ? Math.floor(p / rows) : p`.
  - When `controls.importedJob` is set (and has `passes.length > 0`), compile `patternSource: 'imported_job'` from `importedJob.passes` using canonical `columnTickToNominalXMm` and `nozzleIndexToNominalYMm`.
- In `bmpSwathCompiler.ts`:
  - Compute exact `rowNozzleMap: Int32Array` during compilation using the identical `nozzleStart .. nozzleEnd` span used to write `perNozzleDutyOverride`, and expose it via `resolveNozzleIndexForRow`.
- In `stageKinematics.ts`:
  - Compute `yawYsplitUm` for adjacent row pair (`rowOffsetMm * 1000 * |sin(yaw)|`) and full-array span `(rows - 1) * rowOffsetMm * 1000 * |sin(yaw)|` in `projectNozzleYawOffset`.
- In `benchmarkAndExport.ts`:
  - Read `snapshot.swathPlan` directly instead of recomputing golden-ratio shifts or hardcoded `140` / `0.4 * nozzle_count` offsets; use `nominalXMmToColumnTick` and actual `d.nozzleIndex`.
- Update `examples/sample_hybrid_edge_lock_job.json` `column_tick` values (around `dieHalfX / encoderGridStepMm`, e.g., `320..360`) and `nozzle_index` (`248..264` around `512/2`) so the example job lands cleanly inside the centered `0.80 mm` leveling ROI while passing strict `jetting_job.schema.json` validation.

- [ ] **Step 4: Run full verification for Task 2**

Run: `npx tsc -b && npm test && npm run audit:compliance`
Expected: `0` TS errors, all test suites PASS, `0 leaks` (including strict schema check on updated `examples/sample_hybrid_edge_lock_job.json`).

- [ ] **Step 5: Commit on `main`**

```bash
git add src/contracts/ src/domains/planner/ src/domains/stage/ src/domains/benchmarkAndExport.ts src/domains/index.ts examples/sample_hybrid_edge_lock_job.json tests/
GIT_AUTHOR_NAME="OpenJetTwin Contributors" GIT_AUTHOR_EMAIL="ClimbHillTmr@users.noreply.github.com" GIT_COMMITTER_NAME="OpenJetTwin Contributors" GIT_COMMITTER_EMAIL="ClimbHillTmr@users.noreply.github.com" git commit -m "feat(planner): generalize multi-row collinear, align BMP nozzles, promote SwathPlanSpec SSOT, and replay JettingJob"
```

---

### Task 3: Pillar 3 Landing Physics Fixes & Real Domain 07 Dot-Matrix Residual Inversion

**Files:**
- Modify: `src/contracts/metrology.contract.ts`
- Modify: `src/domains/ballistics/dropletFlightPhysics.ts`
- Modify: `src/domains/ballistics/aeroSpreadSolver.ts`
- Modify: `src/domains/stage/stageKinematics.ts`
- Modify: `src/domains/metrology/inverseCalibrator.ts`
- Modify: `src/domains/index.ts`
- Test: `tests/physics_and_compliance.test.mjs`, `tests/seven_domain_physics.test.mjs`

**Interfaces:**
- Consumes: `Scale1AcousticsResult`, `Scale2ManifoldResult`, `SwathPlanSpec`, `StageMotionWindowResult`, `TriggerSyncResult`
- Produces:
  - `integrateDropletBallistics(volumePl, initVelMS, standoffMm, scanSpeedMmS, fluidDensityKgM3, lateralAngleDeg?): DropletBallisticsSample` returning coupled 2D `(vx, vz)` Schiller–Naumann result with `flightTimeUs`, `impactVelMS`, `couetteEntrainmentUm` (substrate-entrained forward carry), `netAeroLagUm` (`V_scan * t_f - couetteEntrainmentUm`), `lateralYShiftUm`.
  - Extended `MetrologyCalibrationReport`: adds `identifiability: 'full_bidirectional' | 'unidirectional_ambiguous' | 'insufficient_data'`, `sampleDotCount: number`.
  - `solveInverseMetrologyCalibration(preset, scale2, scale4, stageWindow, triggerSync)` — note signature **explicitly drops `controls` alignment inputs** (`headYawDeg`, `rowTimingTrimUm`, `interRowVelocityDeltaPct`) so compile-time type safety proves it CANNOT tautologically read `controls`!

- [ ] **Step 1: Write failing tests in `tests/physics_and_compliance.test.mjs`**

Add tests asserting:
1. **Coupled 2D frame consistency**: `couetteEntrainmentUm > 0` reduces net substrate-frame aerodynamic lag (`netAeroLagUm < scanSpeedMmS * flightTimeUs * 1e-3`, never exceeding ballistic `V_scan * t_f`).
2. **Stage ramp velocity coupling**: when `stageAccelMmS2 = 250` and `dryZoneSpanMm = 0.5` causes ramp intrusion into the active die (`!stageWindow.isConstantVelocityCleared`), outer-edge droplets inside the ramp experience strictly smaller local `scanSpeed` and different `flightTime/drift` than center constant-velocity droplets, and `stageWindow.fieldCycleTimeS` reflects exact trapezoidal ramp duration (`> passCount * fieldLengthMm / scanSpeedMmS`).
3. **Genuine Domain 07 non-tautological inversion**: perturb `headYawDeg = 0.12`, `rowTimingTrimUm = 6.0`, `interRowVelocityDeltaPct = 4.0`, generate `scale4`, then call `solveInverseMetrologyCalibration` WITHOUT any alignment fields from `controls` — verify recovered `inferredHeadYawDeg` within `±0.003°`, `recommendedRowDelayTrimUm` within `±0.35 µm` of `-6.0`, `recommendedInterRowVelTrimDeltaPct` within `±0.35%` of `-4.0`, and `identifiability === 'full_bidirectional'`.
4. **Unidirectional identifiability**: on `fast_singlepass` (1 pass, zero `-X` dots), `metrology.identifiability === 'unidirectional_ambiguous'` and `inferredHeadYawDeg` still recovers `0.12°` within `±0.005°` with zero `NaN`.
5. **Deterministic threshold jitter propagation**: driving near threshold (`driveVoltageV = threshold + 0.3`) produces measurably higher interior dot-volume dispersion than nominal `driveVoltageV = 20.0`.
6. **Satellite physics**: satellite `volumePl` uses `ladderEntry.satShare` (not hardcoded `0.14`) and satellite landing Y does not add a hardcoded `+4.5 µm` jump when `wallDeflectionDeg === 0`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test tests/physics_and_compliance.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement coupled 2D ballistics, stage-ramp coupling, deterministic jitter/satellite physics, and genuine dot-residual Domain 07 inversion**

Exact pinned rules from Spec §5.4 #1 & §5.5 #4:
- In `dropletFlightPhysics.ts`: integrate 2D `(vx, vz)` with `u_air(z) = V_scan * (1 - z / H)`, `v_rel = hypot(vx - u_air, vz)`, Schiller–Naumann `C_D(Re)` applied to both `ax` and `az` (plus `ay` for `lateralAngleDeg`), returning `couetteEntrainmentUm = x_air * 1e6` and `netAeroLagUm = (V_scan * t_f - x_air) * 1e6`.
- In `aeroSpreadSolver.ts`:
  - Sample `localScanSpeedMmS = stageWindow.trajectory.speedAtXMm(nominalXMm)` per column so intruded ramps visibly couple into flight drift & feedforward error.
  - Enforce `!noz.isEnabledForPattern || noz.faultType === 'dead' || !scale1.isJetting`, general 4-row `r % rows !== pass.rowInterleaveSubPass`, and replay `swathPlan.importedJobEvents` when `patternSource === 'imported_job'`.
  - Apply deterministic `thresholdJitterCvPct` jitter (`1 + (deterministicHash(dotId, 71) - 0.5) * 2 * (scale1.thresholdJitterCvPct / 100)`) and real `ladderEntry.satShare` + separate 2D satellite flight ODE.
  - Compute `passSummaries[]` in one pass over landed dots.
- In `stageKinematics.ts`: compute `fieldCycleTimeS` from exact trapezoidal ramp traversal (`2 * rampDurationPerPassMs / 1000 + cruiseSpanMm / scanSpeedMmS + 0.12` turnaround).
- In `inverseCalibrator.ts`: remove `controls` parameter completely; partition landed main dots by `(row, direction, dpd)`, compute empirical residuals `dxUm = (xMm - nominalXMm) * 1000`, `dyUm = (yMm - nominalYMm) * 1000`, invert `inferredHeadYawDeg` from `mean(dy_row1) - mean(dy_row0)` over `rowOffsetMm`, and when both `+X` and `-X` exist decouple static `recommendedRowDelayTrimUm` (symmetric mean subtracting `triggerSync.baseEncoderRowHalfShiftUm`) from velocity differential `recommendedInterRowVelTrimDeltaPct` (antisymmetric mean normalized by flight time & scan speed).

- [ ] **Step 4: Run full verification for Task 3**

Run: `npx tsc -b && npm test && npm run audit:compliance`
Expected: `0` TS errors, all test suites PASS, `0 leaks`.

- [ ] **Step 5: Commit on `main`**

```bash
git add src/contracts/metrology.contract.ts src/domains/ballistics/ src/domains/stage/stageKinematics.ts src/domains/metrology/inverseCalibrator.ts src/domains/index.ts tests/
GIT_AUTHOR_NAME="OpenJetTwin Contributors" GIT_AUTHOR_EMAIL="ClimbHillTmr@users.noreply.github.com" GIT_COMMITTER_NAME="OpenJetTwin Contributors" GIT_COMMITTER_EMAIL="ClimbHillTmr@users.noreply.github.com" git commit -m "feat(ballistics,metrology): couple 2D aero drag and stage ramp, and replace Domain 07 with real dot-residual inversion"
```

---

### Task 4: NEW 2D Thin-Film Spreading & Coalescence-Gated Reflective Spectral Orchard Leveling Engine

**Files:**
- Create: `src/contracts/leveling.contract.ts`
- Create: `src/domains/leveling/fft2d.ts`
- Create: `src/domains/leveling/spreadingKinetics.ts`
- Create: `src/domains/leveling/thinFilmLevelingSolver.ts`
- Create: `src/domains/leveling/index.ts`
- Create: `tests/leveling_physics.test.mjs`
- Modify: `src/contracts/index.ts`
- Modify: `src/contracts/metrology.contract.ts`
- Modify: `src/domains/index.ts`

**Interfaces:**
- Consumes: `LandedDropletPoint[]`, `Scale1AcousticsResult`, `SubstrateFieldGeometry`, `TwinControlState`, `PrintheadPreset`
- Produces:
  - `src/contracts/leveling.contract.ts`:
    - `FilmRegime = 'empty' | 'isolated_pinned_caps' | 'partial_coalescence' | 'continuous_film'`
    - `LevelingPatchSizeMm = 0.5 | 0.8 | 1.6`
    - `ImpactSpreadingDiagnostic` (`weImp`, `reImp`, `kSplash`, `isImpactSplash`, `betaMax`, `rMaxUm`, `rEqUm`, `tauImpactMs`, `tauSpreadMs`, `curve: { tMs: number; radiusUm: number; heightUm: number }[]`)
    - `LevelingSpectralField` (cached `gridN: 128`, `patchSizeMm`, `dxUm`, `h0Nm: Float32Array`, `clusterMask: Uint8Array`, `clusterIds: Int32Array`, `coalescedClusterCount`, `filmRegime`, `hRefNm`, `gammaMnM`, `muMpaS`, `pinningHalfLifeMs`, `nonVolatileSolidsRatio`, `finalEvapLossRatio`, `characteristicLevelingTimeMs`, `coalescenceConnectivityPct`, `wettedCoveragePct`, `initialPvNm`, `depositedVolumeUm3`, plus precomputed reflective cosine spectrum buffers)
    - `LevelingFrameResult` (`tMs`, `isDryCured`, `coffeeRingEnabled`, `filmRegime`, `wetHeightNm: Float32Array`, `dryHeightNm: Float32Array`, `meanWetThicknessNm`, `meanDryThicknessNm`, `roughnessRaNm`, `peakToValleyNm`, `planarizationRatioPct`, `volumeConservationErrorPct`, `wettedCoveragePct`, `coalescenceConnectivityPct`, `characteristicLevelingTimeMs`)
    - `CrossSectionProfile` (`axis: 'x' | 'y'`, `index: number`, `coordUm: Float32Array`, `h0Nm: Float32Array`, `hWetNm: Float32Array`, `hDryNm: Float32Array`)
  - Exported pure functions:
    - `evaluateImpactSpreading(volumePl, impactVelMS, densityKgM3, viscosityMpaS, surfaceTensionMnM, contactAngleDeg): ImpactSpreadingDiagnostic`
    - `buildLevelingSpectralField(dots, preset, controls, substrate, scale1, patchSizeMm?): LevelingSpectralField`
    - `evaluateLevelingAtTime(field: LevelingSpectralField, tMs: number, options?: { coffeeRingEnabled?: boolean; dryCured?: boolean }): LevelingFrameResult`
    - `extractCrossSection(field: LevelingSpectralField, frame: LevelingFrameResult, axis: 'x' | 'y', index: number): CrossSectionProfile`
  - Extended `CoupledTwinSnapshot`: adds `impactSpreading: ImpactSpreadingDiagnostic` and `levelingField: LevelingSpectralField` (precomputed once per `solveCoupledTwin`).

- [ ] **Step 1: Write failing test suite `tests/leveling_physics.test.mjs`**

Tests to write:
1. **Radix-2 2D DCT-II / IDCT-II round-trip** (`fft2d.ts`): `128 × 128` signal round-trips to `< 1e-5` relative L2 error.
2. **Analytical 1D Cosine-Ripple Orchard Validation**: initialize a fully wetted continuous film $h_0(x, y) = h_{\text{mean}} + A \cos(2\pi m x / L)$ (`h_mean = 500 nm`, `A = 100 nm`, `m = 4`), evolve to $t = \tau_{\text{Orchard}}$, verify numerical amplitude matches $A e^{-1}$ within `< 2%`!
3. **Volume Conservation Across All Regimes & Coffee-Ring**: verify `volumeConservationErrorPct < 0.5%` at `t = 0, 50, 500, 2000 ms` AND with `coffeeRingEnabled: true` on `plasma_primed_wafer`.
4. **Isolated Hydrophobic Dome Protection (Review Focus #1)**: on `high_dome_glass` (`32°`, `dpd = 1`), `field.filmRegime === 'isolated_pinned_caps'`, `frame2000.planarizationRatioPct === 0`, dry pixels outside initial caps remain strictly `0 nm` (zero unphysical melting!).
5. **Coalesced Hydrophilic Monotonic Planarization**: on `low_angle_coated_glass` (`8°`, `solids = 1.0`, `fine_multipass` or `dpd = 3`), `coalescenceConnectivityPct > 50%`, `PV(500 ms) < PV(50 ms) < PV(0 ms)` monotonically, and `planarizationRatioPct(2000 ms) > 40%`.
6. **Empty / Non-Jetting Field Safety (Review Focus #5)**: empty `dots = []` returns `filmRegime: 'empty'`, `volumeConservationErrorPct: 0`, zero `NaN` values.
7. **Interactive Performance Budget**: `evaluateLevelingAtTime(field, 250)` executes in `< 15 ms` under Node cold run (`<= 4 ms` warmed median).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test tests/leveling_physics.test.mjs`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `fft2d.ts`, `spreadingKinetics.ts`, `thinFilmLevelingSolver.ts`, contracts, and wire into `solveCoupledTwin`**

Core numerical algorithm pinned from Spec §5.4 #2–3:
- `fft2d.ts`: iterative in-place Radix-2 Cooley–Tukey 1D FFT (`N = 128`) + standard Makhoul/Lee `N`-point 1D DCT-II / IDCT-II via `N`-point FFT (zero-flux Neumann boundary, exact orthogonal cosine basis with eigenvalues $k_n = \pi n / L$, zero periodic wrap-around!) applied separably along rows & columns.
- `thinFilmLevelingSolver.ts`:
  - Deposit every dot overlapping the `[ -L/2, +L/2 ]^2` ROI using exact spherical-cap kernel normalized per droplet so pixel sum × `dxUm^2` equals `volumePl * 1000` (`µm³`).
  - Run 4-connected BFS labeling on `h0Nm > 0`; count distinct droplet centers inside each component:
    - Components with `dropCount === 1` are isolated pinned caps (saved verbatim, excluded from capillary leveling).
    - Components with `dropCount >= 2` form the coalesced support mask `coalescedMask[idx] = 1` (and cluster IDs).
  - Precompute the 2D DCT-II of the coalesced height field (zero-extended or filled with local cluster mean outside the mask so boundaries stay smooth, then projected back onto `coalescedMask` after inverse DCT-II and renormalized per cluster to conserve exact liquid volume `< 0.5%`!).
  - On a 100% coalesced full-ROI sheet (`coalescedMask` all `1`), zero projection is needed and the solver matches analytical Orchard $\exp(-\frac{\gamma h_{\text{ref}}^3}{3\mu_0}(k_x^2+k_y^2)^2 t_{\text{eff}})$ to machine precision!
  - Apply continuous dry-film shrinkage `hDry = (1 - fEvap(t)) * hWet` and optional mass-conserving coffee-ring outward redistribution along `|∇h|` within wetted masks.

- [ ] **Step 4: Run full verification for Task 4**

Run: `npx tsc -b && npm test && npm run audit:compliance`
Expected: `0` TS errors, all tests including `tests/leveling_physics.test.mjs` PASS, `0 leaks`.

- [ ] **Step 5: Commit on `main`**

```bash
git add src/contracts/ src/domains/leveling/ src/domains/index.ts tests/leveling_physics.test.mjs
GIT_AUTHOR_NAME="OpenJetTwin Contributors" GIT_AUTHOR_EMAIL="ClimbHillTmr@users.noreply.github.com" GIT_COMMITTER_NAME="OpenJetTwin Contributors" GIT_COMMITTER_EMAIL="ClimbHillTmr@users.noreply.github.com" git commit -m "feat(leveling): add 2D impact spreading and coalescence-gated reflective spectral Orchard leveling solver"
```

---

### Task 5: Option A Navigation Shell, Stage 1 (出墨) Studio & Stage 2 (打印方案) Studio

**Files:**
- Create: `src/components/stages/Stage1Jetting.tsx`
- Create: `src/components/stages/Stage2Plan.tsx`
- Create: `src/components/viewports/swathPlayerRenderer.ts`
- Modify: `src/components/viewports/acousticsCanvasRenderer.ts`
- Modify: `src/components/HeaderBar.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `CoupledTwinSnapshot`, `ThemePalette`, `TwinControlState`, `BmpSimulationConfig`, `JettingJob`
- Produces:
  - `ActiveStage = 'jetting' | 'plan' | 'leveling' | 'overview'` synced with `window.location.hash` (`#stage=...`).
  - `Stage1Jetting` props: `{ snapshot, controls, onChangeControls, onOpenDrawerSection, onNextStage, lang, isNight }`
  - `Stage2Plan` props: `{ snapshot, controls, onChangeControls, onSelectStrategy, onLoadBmp, onClearBmp, onClearImportedJob, onNextStage, lang, isNight }`

- [ ] **Step 1: Upgrade `acousticsCanvasRenderer.ts` for synchronized playhead & solver-driven piezo/meniscus strobe**
  - Pass `strobeTimeUs` into `renderAcousticsOscilloscopeCanvas` to draw a live vertical playhead synced 1:1 with the strobe scrubber.
  - Drive `renderMeniscusStrobeCanvas` from `scale1.strobeKinematics` (`meniscusRetractUs`, `pinchOffUs`, `coalesceUs`, `satellitePinchUs`), `scale1.meniscusSagRatio` (resting meniscus bow / flooding / air-ingestion depression), piezo chamber wall deflection synced to `V(t)`, and smooth continuous Bézier ligament necking into `dpd` drops without abrupt jump.

- [ ] **Step 2: Build `src/components/stages/Stage1Jetting.tsx`**
  - Left control rail (~300 px): exactly **6 core controls** (`V`, `t_p` + `t_ac` snap, `Δt_sub` when `dpd > 1`, `dpd 1..6`, `μ`, `γ`) + compact shortcut link `"调流道/负压 →"` opening Engineering Drawer to `fluidics` + `"→ 下一步：打印方案"` CTA.
  - Hero workspace: Top-left synchronized oscilloscope (`60%`) + Tall right nozzle strobe (`40%`, Play/Pause + `0..99 µs` scrubber) + Bottom companion **Derby `(Re, We, Z)` Printability Window** (reusing `renderDerbyEnvelopeCanvas` now synced to `computeDerbyMaxWeber`) + `dpd` ladder + KPI pills (`Z`, `We`, `V_drop`, `v_jet`, `μ_eff / ΔT`, `Regime`).

- [ ] **Step 3: Build `src/components/viewports/swathPlayerRenderer.ts` & `src/components/stages/Stage2Plan.tsx`**
  - Left control rail (~300 px): exactly **6 core controls** — Inline Pattern Source (`Synthetic`, 3 built-in `.BMP` templates, inline `.BMP` dropzone/upload + Invert/Scale toggles, or active `Imported Job` banner with `Clear`), Strategy (`Fine Multi-Pass` / `Fast Single-Pass` / `Hybrid Edge-Lock`), `bpp (1/2/4)`, `Row Mode`, `Quasi-Periodic Anti-Moiré`, and `Edge Guard Band` + `"→ 下一步：落点·铺展·流平"` CTA.
  - Hero workspace:
    - Interactive **Pass-by-Pass Swath Player** (`All Passes` or `Pass 1..N` step pills + `Play/Pause` animated head sweep along `+X/-X`, highlighting active firing nozzles and progressively accumulating deposited droplets per pass + underlay/zone/arrow toggles).
    - Right/bottom companion cards: inline **Pattern / Quantized `0..N dpd` Histogram** (no hidden modal required!) + **Unbiased Live 3-Strategy Comparison Card** (clickable rows applying strategy directly).

- [ ] **Step 4: Slim `HeaderBar.tsx` to Option A causal navigation bar & wire `#stage=...` hash routing in `App.tsx`**
  - Compact 52 px header: Brand + Causal Pill Bar `[1 出墨] → [2 打印方案] → [3 落点·铺展·流平] | [总览]` + `[Head Preset ▼]` + `[工程辅控]` (with amber alert dot only when an auxiliary constraint warns) + `[Theme]` + `[EN/中]`.
  - Remove `S2/S3/S4`, `BMP`, `Compare`, `Confocal`, `MIT`, `JSON` clutter from `HeaderBar`.

- [ ] **Step 5: Verify build & tests**

Run: `npx tsc -b && npm test && npm run build && node scripts/audit_compliance.mjs --include-dist`
Expected: `0` TS errors, all tests PASS, clean Vite production build, `0 leaks`.

- [ ] **Step 6: Commit on `main`**

```bash
git add src/App.tsx src/components/HeaderBar.tsx src/components/stages/Stage1Jetting.tsx src/components/stages/Stage2Plan.tsx src/components/viewports/acousticsCanvasRenderer.ts src/components/viewports/swathPlayerRenderer.ts
GIT_AUTHOR_NAME="OpenJetTwin Contributors" GIT_AUTHOR_EMAIL="ClimbHillTmr@users.noreply.github.com" GIT_COMMITTER_NAME="OpenJetTwin Contributors" GIT_COMMITTER_EMAIL="ClimbHillTmr@users.noreply.github.com" git commit -m "feat(ui): introduce causal 3-stage navigation shell, Stage 1 Jetting Studio, and Stage 2 Pass-by-Pass Plan Studio"
```

---

### Task 6: Stage 3 (落点·铺展·流平) Studio, Two-Scale Web3D Film, Pipeline Overview & Engineering Drawer

**Files:**
- Create: `src/components/viewports/filmHeightCanvasRenderer.ts`
- Create: `src/components/viewports/web3dMicroFilmFactory.ts`
- Create: `src/components/stages/Stage3Leveling.tsx`
- Create: `src/components/stages/PipelineOverview.tsx`
- Create: `src/components/drawer/EngineeringDrawer.tsx`
- Modify: `src/components/viewports/web3dStageHelpers.ts`
- Modify: `src/components/Viewport2Web3D.tsx`
- Modify: `src/components/Viewport3DotMatrix.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `CoupledTwinSnapshot`, `LevelingSpectralField`, `evaluateLevelingAtTime`, `extractCrossSection`
- Produces:
  - `renderFilmHeightMapCanvas(ctx, width, height, field, frame, sliceAxis, sliceIndex, hoverCell, palette)` (perceptually uniform colorblind-safe Teal–Amber–Ivory LUT + draggable crosshair + colorbar)
  - `renderCrossSectionProfileCanvas(ctx, width, height, profile, frame, palette)` (dashed `h0(x)`, filled solid `h(x,t)`, mean thickness line, physical `µm` / `nm` axes)
  - `createMicroFilmSceneHandles(container, isNight)` + `updateMicroFilmGeometry(handles, field, frame)` (`128 × 128` Three.js `PlaneGeometry` morphing live with `h(x,y,t)` + `Iso`/`Cross-Section`/`Top-Down` camera presets)
  - `Stage3Leveling`, `PipelineOverview`, `EngineeringDrawer` (5 collapsible accordions: Stage Kinematics, Fluidics Manifold & Thermal + Poisson droop sparkline, Encoder/Yaw/Multi-Row Alignment, Real Dot-Matrix Inverse Metrology + Confocal Modal launcher, Clean-Room & Schema JSON I/O).

- [ ] **Step 1: Build `filmHeightCanvasRenderer.ts` & `web3dMicroFilmFactory.ts`, and upgrade `web3dStageHelpers.ts`**
  - In `filmHeightCanvasRenderer.ts`: render `128 × 128` continuous film height field with colorblind-safe LUT, interactive horizontal/vertical slice crosshair, and synchronized 1D cross-section profile (`h0` dashed vs `h(t)` solid + dry-film overlay).
  - In `web3dMicroFilmFactory.ts`: Three.js micro-patch (`0.80 mm`) continuous morphing liquid film surface with smooth vertex normals, subtle specular sheen, substrate baseplate, and `Iso` / `Cross-Section` / `Top-Down` cameras.
  - In `web3dStageHelpers.ts`: upgrade macro full-wafer gantry scene so all `rows` nozzle rails render at their physical `rowOffsetMm` offset (fixing 4-row collapse), landed caps scale vertically with real `wetApexHeightUm(θ_c)` instead of hardcoded `0.45 * r`, and draw a subtle glowing `0.80 mm` ROI frame box matching Pillar 3's micro-patch.

- [ ] **Step 2: Build `Stage3Leveling.tsx` with 3 Lenses & Leveling Timeline**
  - Left control rail (~300 px): **6 core controls** — 3 minimal physics bridge controls (`V_scan`, `H_0`, Substrate Preset) + `θ_c`, `φ_solid` + **Leveling Timeline** (`0 .. 2000 ms` scrubber + `Dry Cure` quick toggle + `Play/Pause` + Patch Size `0.5 / 0.8 / 1.6 mm` + optional `Coffee-Ring` toggle when `φ_solid < 98%`).
  - Hero workspace lens switcher:
    1. `2D 膜厚与流平剖面` (default): 2D height map (click/drag crosshair to slice `h(x)` or `h(y)`) + bottom 1D cross-section profile + KPIs (`Ra`, `PV`, `Planarization %`, `Orchard τ`, `h_dry`, `Film Regime` hint) + compact Impact Spreading badge (`We_imp`, `β_max`, `K_imp`).
    2. `落点微距 6× Loupe`: sub-micron landing precision, drift vectors, satellites, dry/wet footprints.
    3. `Web3D 连续液膜与喷印仿真`: two-scale toggle (`微观连续液膜 0.80 mm` [default] vs `整机晶圆台架 10 mm`).

- [ ] **Step 3: Build `PipelineOverview.tsx` & `EngineeringDrawer.tsx`, and complete `App.tsx` wiring**
  - `PipelineOverview.tsx`: 3 clean causal cards (`1 出墨` | `2 打印方案` | `3 落点·铺展·流平`) each with a live mini-canvas thumbnail, 3 KPIs, and `"进入此环节 →"` button.
  - `EngineeringDrawer.tsx`: closed by default (`420 px` slide-over), 5 collapsible accordions housing all auxiliary rig/manifold/alignment/metrology/compliance controls (reusing existing dock/modal logic cleanly, and displaying Domain 07 `identifiability` status clearly).
  - Cleanly remove dead legacy layout wrappers from `App.tsx` (retire `ControlDock.tsx`, `Viewport1Acoustics.tsx`, `Viewport4Envelope.tsx`, `StrategyComparisonModal.tsx`, `BmpPatternModal.tsx` if completely superseded with zero remaining imports, keeping git tree minimal and DRY).

- [ ] **Step 4: Verify build, types, tests & compliance gate**

Run: `npx tsc -b && npm test && npm run build && node scripts/audit_compliance.mjs --include-dist --check-git`
Expected: `0` TS errors, all tests PASS, clean Vite build, `0 leaks`.

- [ ] **Step 5: Commit on `main`**

```bash
git add -A
GIT_AUTHOR_NAME="OpenJetTwin Contributors" GIT_AUTHOR_EMAIL="ClimbHillTmr@users.noreply.github.com" GIT_COMMITTER_NAME="OpenJetTwin Contributors" GIT_COMMITTER_EMAIL="ClimbHillTmr@users.noreply.github.com" git commit -m "feat(ui,web3d): add Stage 3 thin-film leveling lab, two-scale Web3D film, Pipeline Overview, and Engineering Drawer"
```

---

### Task 7: Documentation Sync, Full Regression Verification & Live Visual UI Audit

**Files:**
- Modify: `README.md`
- Modify: `README.zh-CN.md`
- Modify: `docs/ARCHITECTURE_AND_PHYSICS_SPEC.md`
- Modify: `docs/SCHEMA_AND_INTEGRATION_GUIDE.md`

**Interfaces:**
- Consumes: Final Phase 2 file layout, verified metrics, and physics models across Tasks 1–6.
- Produces: Synchronized bilingual README & physics/schema documentation with 100% valid relative Markdown links and zero clean-room leaks.

- [ ] **Step 1: Sync bilingual READMEs & technical docs**
  - Update architecture overview, screenshots/viewport descriptions, directory tree, and mathematical specification (`ARCHITECTURE_AND_PHYSICS_SPEC.md`) to document the 3-Pillar Causal Studio (`出墨 → 打印方案 → 落点·铺展·流平`), Engineering Drawer, two-pass thermal-viscosity coupling, coupled 2D landing aerodynamics, genuine Domain 07 residual inversion, and 2D coalescence-gated reflective spectral Orchard capillary leveling solver.
  - Verify every relative link resolves on disk.

- [ ] **Step 2: Run full automated verification gate**

Run: `npx tsc -b && npm test && npm run build && node scripts/audit_compliance.mjs --include-dist --check-git`
Expected: `0` TS errors, 100% test suites PASS, `vite build` PASS, compliance audit PASS (`0 leaks`, `0 broken doc links`, clean git history).

- [ ] **Step 3: Live Visual UI Inspection**
  - Start local `vite preview` and visually inspect all 4 views (`1 出墨`, `2 打印方案`, `3 落点·铺展·流平` including 2D Film + 1D Cross-Section + Web3D Micro Film, `总览`) plus `工程辅控` Drawer in Daylight/Night and `EN / 中` modes; confirm zero overlapping labels, crisp leveling curve evolution from `0 ms → 2000 ms`, and smooth responsive layout.

- [ ] **Step 4: Commit final docs on `main` & verify clean working tree**

```bash
git add README.md README.zh-CN.md docs/
GIT_AUTHOR_NAME="OpenJetTwin Contributors" GIT_AUTHOR_EMAIL="ClimbHillTmr@users.noreply.github.com" GIT_COMMITTER_NAME="OpenJetTwin Contributors" GIT_COMMITTER_EMAIL="ClimbHillTmr@users.noreply.github.com" git commit -m "docs: synchronize README and physics spec with three-pillar causal architecture and Orchard leveling engine"
git status --short && git log --oneline && node scripts/audit_compliance.mjs --include-dist --check-git
```
