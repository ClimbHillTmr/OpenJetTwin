import type {
  CirculationMode,
  NozzleChannelState,
  PhaseLabel,
  PrintheadPreset,
  Scale1AcousticsResult,
  Scale2ManifoldResult,
  Scale3LatencyResult,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  clamp,
  deterministicHash,
  resolveEncoderAndTdmTiming,
} from '../sharedPrimitives.ts';
import { solveScale3OpenTimeLatency } from './orificeLatency.ts';
import { resolveMeniscusCapillaryGate } from './cavityAcoustics.ts';

export { deterministicHash };

export interface Scale2ManifoldOptions {
  effectiveViscosityMpaS?: number;
}

const PHASE_LABELS: readonly PhaseLabel[] = ['A', 'B', 'C', 'D'];

function solve1DPoissonGallery(
  sinks: Float64Array,
  circulationMode: CirculationMode
): Float64Array {
  const n = sinks.length;
  const phi = new Float64Array(n);
  if (n <= 2) {
    if (n === 2 && circulationMode === 'end_fed_manifold') phi[1] = sinks[1];
    return phi;
  }

  const m = circulationMode === 'end_fed_manifold' ? n - 1 : n - 2;
  const cPrime = new Float64Array(m + 1);
  const dPrime = new Float64Array(m + 1);

  for (let i = 1; i <= m; i += 1) {
    const a = i === 1 ? 0 : -1;
    const b = circulationMode === 'end_fed_manifold' && i === n - 1 ? 1 : 2;
    const c = i === m ? 0 : -1;
    const denom = b - a * cPrime[i - 1];
    cPrime[i] = c / denom;
    dPrime[i] = (sinks[i] - a * dPrime[i - 1]) / denom;
  }

  phi[m] = dPrime[m];
  for (let i = m - 1; i >= 1; i -= 1) {
    phi[i] = dPrime[i] - cPrime[i] * phi[i + 1];
  }
  return phi;
}

/**
 * Domain 05B (`domains/printhead/manifoldHydraulics`):
 * Multi-Nozzle Common Manifold 1D Poisson Hydraulic Network, De-biased Shared-Wall Crosstalk,
 * Uncooled Piezo Dense-Array Self-Heating & Sub-Threshold Micro-Agitation Thermal Gain,
 * Young-Laplace Capillary Breakthrough Gate, and Explicit Fixed Defect Nozzle Topology.
 */
export function solveScale2ManifoldAndCrosstalk(
  preset: PrintheadPreset,
  controls: TwinControlState,
  scale1: Scale1AcousticsResult,
  scale3Input?: Scale3LatencyResult,
  swathPlan?: Pick<
    import('../../contracts/index.ts').SwathPlanSpec,
    'perNozzleDutyOverride' | 'perNozzleRepDpdOverride'
  >,
  options?: Scale2ManifoldOptions
): Scale2ManifoldResult {
  const scale3 = scale3Input ?? solveScale3OpenTimeLatency(preset, controls);

  const nNozzles = Math.max(1, preset.geometry.nozzle_count);
  const rows = Math.max(1, preset.geometry.rows);
  const phases = preset.geometry.shared_wall_phases;
  const circulationMode: CirculationMode =
    preset.geometry.circulation_mode ?? 'through_flow';

  const imperialPitchUm = 25400 / Math.max(1, preset.geometry.native_npi);
  const intraRowPitchUm = imperialPitchUm * rows;
  const arraySpanMm = (nNozzles - 1) * imperialPitchUm * 1e-3;
  const rowOffsetMm = rows > 1 ? preset.geometry.row_offset_mm : 0;

  const singleRowMode = controls.rowMode === 'single_row_collinear' || rows === 1;
  const activeRowCount = singleRowMode ? 1 : rows;
  const interRowArrivalLagMs =
    activeRowCount > 1
      ? (rowOffsetMm / Math.max(1, controls.scanSpeedMmS)) * 1000
      : 0;
  const dualRowSinglePhaseMaxGapUm =
    phases > 1
      ? (singleRowMode ? rows * phases : rows * phases - 1) * imperialPitchUm
      : intraRowPitchUm;

  const { fireFreqHz, tdmSinglePhaseSlotUs } = resolveEncoderAndTdmTiming(
    preset,
    controls
  );
  const phaseSlotDurationUs =
    phases > 1
      ? (tdmSinglePhaseSlotUs ??
        Math.max(1, controls.dpd) * (controls.subpulsePeriodNs * 1e-3) +
          0.5 * preset.acoustics.damping_tau_us)
      : 0;

  const customClogged = new Set(
    controls.customCloggedNozzles ?? preset.geometry.clogged_nozzles ?? []
  );
  const customMisdirected = new Set(
    controls.customMisdirectedNozzles ?? preset.geometry.misdirected_nozzles ?? []
  );

  const faultTypes: ('healthy' | 'weak' | 'dead')[] = new Array(nNozzles).fill('healthy');
  const faultDeflectionDeg = new Float64Array(nNozzles);

  let deadNozzleCount = 0;
  let weakNozzleCount = 0;

  for (let k = 0; k < nNozzles; k += 1) {
    if (controls.injectFaultNozzles) {
      const h = deterministicHash(k, 101);
      if (h < 0.009) {
        faultTypes[k] = 'dead';
      } else if (h < 0.023) {
        faultTypes[k] = 'weak';
        const sign = deterministicHash(k, 307) < 0.5 ? -1 : 1;
        faultDeflectionDeg[k] = sign * (0.9 + 0.9 * deterministicHash(k, 613));
      }
    }
    if (customMisdirected.has(k)) {
      faultTypes[k] = 'weak';
      faultDeflectionDeg[k] = (k % 2 === 0 ? 1 : -1) * 1.8;
    }
    if (customClogged.has(k)) {
      faultTypes[k] = 'dead';
      faultDeflectionDeg[k] = 0;
    }
    if (faultTypes[k] === 'dead') deadNozzleCount += 1;
    else if (faultTypes[k] === 'weak') weakNozzleCount += 1;
  }

  const outerMarginFrac = clamp(0.11 + controls.dryZoneSpanMm * 0.012, 0.1, 0.22);
  const dieStart = Math.floor(nNozzles * outerMarginFrac);
  const dieEnd = Math.ceil(nNozzles * (1.0 - outerMarginFrac));
  const reqConcurrency = clamp(controls.activeConcurrencyPct / 100, 0.01, 1.0);
  const activeMask = new Uint8Array(nNozzles);
  const patternEnabledMask = new Uint8Array(nNozzles);
  const nozzleDpd = new Uint8Array(nNozzles);
  const nozzleDutyWeight = new Float64Array(nNozzles);
  let activeNozzleCount = 0;
  let dutySum = 0;

  const airIngested = scale1.meniscusState === 'air_ingestion';
  const bmpDuty = swathPlan?.perNozzleDutyOverride;
  const bmpRepDpd = swathPlan?.perNozzleRepDpdOverride;

  const computeSyntheticDpd = (k: number): number => {
    const nearKeepoutBorder =
      Math.min(Math.abs(k - dieStart), Math.abs(k - dieEnd)) <= 14;
    return controls.strategy === 'fine_multipass'
      ? 1
      : controls.strategy === 'fast_singlepass'
        ? Math.max(3, controls.dpd)
        : controls.strategy === 'hybrid_edge_lock'
          ? nearKeepoutBorder
            ? 1
            : Math.max(3, controls.dpd)
          : controls.dpd;
  };

  if (bmpDuty && bmpDuty.length === nNozzles) {
    for (let k = 0; k < nNozzles; k += 1) {
      const row = k % rows;
      if (singleRowMode && row !== 0) continue;
      if (faultTypes[k] === 'dead' || airIngested) continue;

      const d = clamp(bmpDuty[k], 0, 1);
      if (d >= 0.015) {
        patternEnabledMask[k] = 1;
        activeMask[k] = 1;
        activeNozzleCount += 1;
        nozzleDutyWeight[k] = d;
        dutySum += d;
        nozzleDpd[k] = Math.max(1, bmpRepDpd?.[k] || controls.dpd);
      }
    }
  } else {
    for (let k = 0; k < nNozzles; k += 1) {
      const row = k % rows;
      if (singleRowMode && row !== 0) continue;
      if (faultTypes[k] === 'dead' || airIngested) continue;
      patternEnabledMask[k] = 1;
      nozzleDpd[k] = computeSyntheticDpd(k);
    }

    let dutyAcc = 0.5 * reqConcurrency;
    for (let k = dieStart; k <= Math.min(nNozzles - 1, dieEnd); k += 1) {
      const row = k % rows;
      if (singleRowMode && row !== 0) continue;
      if (faultTypes[k] === 'dead' || airIngested) continue;

      dutyAcc += reqConcurrency;
      if (reqConcurrency >= 1.0 || dutyAcc >= 1.0 - 1e-9) {
        activeMask[k] = 1;
        activeNozzleCount += 1;
        nozzleDutyWeight[k] = 1.0;
        dutySum += 1.0;
        dutyAcc -= 1.0;
      }
    }
  }

  const eligibleWindow = Math.max(1, (dieEnd - dieStart) / (singleRowMode ? rows : 1));
  const realizedConcurrency = clamp(dutySum / eligibleWindow, 0, 1);

  const dpdVolLookup = new Map<number, number>();
  const dpdVelLookup = new Map<number, number>();
  for (const row of scale1.dpdLadder) {
    dpdVolLookup.set(row.dpd, row.volumePl);
    dpdVelLookup.set(row.dpd, row.velocityMS);
  }

  const thermalGainCoeff = preset.acoustics.thermal_self_heating_gain ?? 0;
  const subthresholdAgitation = preset.acoustics.subthreshold_agitation_gain ?? 0;
  const tailBrake = preset.acoustics.tail_braking_factor ?? 0;

  let thermalDeltaTC = 0;
  let thermalVolumeGainFactor = 1.0;
  if (thermalGainCoeff > 0 && scale1.isJetting) {
    const effV = scale1.effectiveDriveVoltageV ?? controls.driveVoltageV;
    const voltageFactor = Math.pow(
      effV / Math.max(10, preset.waveform.drive_voltage_v),
      1.6
    );
    const thermalLoadContribution =
      realizedConcurrency *
      (0.35 + 0.65 * realizedConcurrency) *
      (1 + 0.55 * subthresholdAgitation) *
      Math.max(0.05, 1 - 0.55 * tailBrake);

    thermalDeltaTC = clamp(
      thermalGainCoeff * 15.0 * thermalLoadContribution * (fireFreqHz / 10000) * voltageFactor,
      0,
      25.0
    );
    // De-duplicated PZT dielectric compliance shift (Arrhenius viscosity reduction α_T = 0.035 °C⁻¹ runs in two-pass loop)
    thermalVolumeGainFactor = clamp(1.0 + 0.03 * thermalDeltaTC, 1.0, 1.85);
  }

  const flowWeights = new Float64Array(nNozzles);
  const globalLatencyMisfire = scale3.status === 'misfire';
  for (let k = 0; k < nNozzles; k += 1) {
    if (activeMask[k] && !globalLatencyMisfire && scale1.isJetting) {
      const dpdRatio = Math.max(1, nozzleDpd[k]) / Math.max(1, preset.waveform.default_dpd);
      flowWeights[k] =
        nozzleDutyWeight[k] *
        (faultTypes[k] === 'weak' ? 0.72 : 1.0) *
        Math.min(2.2, Math.sqrt(dpdRatio));
    }
  }

  const phi = solve1DPoissonGallery(flowWeights, circulationMode);
  const dualFedRefPeak = Math.max(1, ((nNozzles - 1) * (nNozzles - 1)) / 8);
  const modeResistanceScale =
    circulationMode === 'recirculating_mems'
      ? 0.55
      : circulationMode === 'end_fed_manifold'
        ? 1.35
        : 1.0;

  const effectiveViscosityMpaS = Math.max(
    0.1,
    options?.effectiveViscosityMpaS ??
      scale1.effectiveViscosityMpaS ??
      controls.viscosityMpaS
  );
  const viscScale = clamp(
    effectiveViscosityMpaS / Math.max(0.5, preset.fluid.viscosity_mpa_s),
    0.35,
    3.0
  );
  const freqScale = clamp(fireFreqHz / 10000, 0.2, 2.5);

  const hasThroughFlowPorts =
    preset.fluid.supply_pressure_mbar !== undefined &&
    preset.fluid.return_pressure_mbar !== undefined;
  const rawSupplyMbar = hasThroughFlowPorts
    ? preset.fluid.supply_pressure_mbar!
    : controls.meniscusPressureMbar;
  const rawReturnMbar = hasThroughFlowPorts
    ? preset.fluid.return_pressure_mbar!
    : controls.meniscusPressureMbar;
  const downwardShift = Math.min(
    0,
    controls.meniscusPressureMbar - preset.fluid.meniscus_pressure_mbar
  );
  const supplyPressureMbar = rawSupplyMbar + downwardShift;
  const returnPressureMbar = rawReturnMbar + downwardShift;

  const { capillaryCeilingMbar } = resolveMeniscusCapillaryGate(
    preset.geometry.nozzle_radius_um,
    controls.surfaceTensionMnM,
    controls.meniscusPressureMbar
  );

  const chiWall = preset.acoustics.shared_wall_coupling;
  const baseRefNeighbors = preset.acoustics.baseline_crosstalk_reference ?? 0;
  const interRowVelPct = controls.interRowVelocityDeltaPct ?? 0;
  const thermalVelBoost = 1.0 + 0.012 * thermalDeltaTC;

  const nozzles: NozzleChannelState[] = new Array(nNozzles);
  let totalFlowRateNlS = 0;
  let peakPressureDropMbar = 0;
  let peakVolumeDroopPct = 0;
  let sumActiveDroopPct = 0;
  let ejectingCount = 0;
  let crosstalkViolationCount = 0;
  let misfireNozzleCount = 0;
  let maxLocalMeniscusLoadMbar = 0;

  const sameSlotStep = rows * phases;
  const dampingTauUs = Math.max(0.1, preset.acoustics.damping_tau_us);
  const crossPhaseAtten = controls.phaseIsolatedFiring
    ? Math.exp(-phaseSlotDurationUs / dampingTauUs)
    : 1.0;

  for (let k = 0; k < nNozzles; k += 1) {
    const row = k % rows;
    const inRowIndex = Math.floor(k / rows);
    const phase = inRowIndex % phases;
    const isActive = activeMask[k] === 1;
    const isEnabledForPattern = patternEnabledMask[k] === 1;
    const faultType = faultTypes[k];

    const sNorm = k / Math.max(1, nNozzles - 1);
    const bgPressureMbar =
      supplyPressureMbar + sNorm * (returnPressureMbar - supplyPressureMbar);
    const asymBias = hasThroughFlowPorts
      ? 1.0 +
        0.12 *
          clamp((supplyPressureMbar - returnPressureMbar) / 20, -1, 1) *
          (2 * sNorm - 1)
      : 1.0;

    const localBranchDuty = bmpDuty ? nozzleDutyWeight[k] : realizedConcurrency;
    const loadProfile =
      (0.35 * localBranchDuty + 0.65 * (phi[k] / dualFedRefPeak) * modeResistanceScale) *
      asymBias *
      viscScale *
      freqScale;
    const dropRatio = clamp(
      preset.acoustics.manifold_load_drop_max_ratio * loadProfile,
      0,
      0.55
    );
    const loadEff = 1.0 - dropRatio;
    const manifoldPressureDropMbar =
      dropRatio * Math.max(8.0, Math.abs(preset.fluid.meniscus_pressure_mbar) * 2.4);

    if (manifoldPressureDropMbar > peakPressureDropMbar) {
      peakPressureDropMbar = manifoldPressureDropMbar;
    }
    const localMeniscusLoad = Math.abs(bgPressureMbar - manifoldPressureDropMbar);
    if (localMeniscusLoad > maxLocalMeniscusLoadMbar) {
      maxLocalMeniscusLoadMbar = localMeniscusLoad;
    }

    const leftSameSlot =
      isActive && k >= sameSlotStep && activeMask[k - sameSlotStep] === 1 ? 1 : 0;
    const rightSameSlot =
      isActive && k + sameSlotStep < nNozzles && activeMask[k + sameSlotStep] === 1 ? 1 : 0;
    const sameSlotNeighborCount = leftSameSlot + rightSameSlot;

    const leftAdjWall =
      isActive && phases > 1 && k >= rows && activeMask[k - rows] === 1 ? 1 : 0;
    const rightAdjWall =
      isActive && phases > 1 && k + rows < nNozzles && activeMask[k + rows] === 1 ? 1 : 0;
    const adjacentCrossPhaseCount = leftAdjWall + rightAdjWall;

    if (!controls.phaseIsolatedFiring && phases > 1 && isActive && adjacentCrossPhaseCount > 0) {
      crosstalkViolationCount += 1;
    }

    const effectiveNeighborLoad =
      phases > 1
        ? adjacentCrossPhaseCount * crossPhaseAtten +
          (controls.phaseIsolatedFiring ? 0.12 * sameSlotNeighborCount : 0)
        : sameSlotNeighborCount;
    const neighborExcess = Math.max(0, effectiveNeighborLoad - baseRefNeighbors);
    const wallEff =
      isActive || isEnabledForPattern
        ? clamp(1.0 - chiWall * 0.18 * neighborExcess, 0.85, 1.0)
        : 1.0;

    const phaseSign = phase === 0 ? -0.45 : phase === 1 ? 0.55 : -0.15;
    const wallDeflectionDeg =
      (!controls.phaseIsolatedFiring && phases > 1 && isActive
        ? (rightAdjWall - leftAdjWall + phaseSign * adjacentCrossPhaseCount * 0.5) *
          (chiWall * 6.2)
        : 0) + faultDeflectionDeg[k];

    const thermalGainFactor =
      isActive || isEnabledForPattern ? thermalVolumeGainFactor : 1.0;
    const isMisfire =
      faultType === 'dead' ||
      !scale1.isJetting ||
      ((isActive || isEnabledForPattern) && globalLatencyMisfire);
    if (isActive && isMisfire) misfireNozzleCount += 1;

    const latencyVelocityFactor = isMisfire ? 0 : scale3.firstDropVelocityRatio;
    const weakVolFactor = faultType === 'weak' ? 0.72 : faultType === 'dead' ? 0 : 1.0;
    const weakVelFactor = faultType === 'weak' ? 0.81 : faultType === 'dead' ? 0 : 1.0;
    const rowVelTrimFactor =
      !singleRowMode && rows > 1 && row === 1
        ? clamp(1.0 + interRowVelPct / 100, 0.72, 1.28)
        : 1.0;

    const channelVolumeFactor = loadEff * wallEff * thermalGainFactor * weakVolFactor;
    const steadyVelocityFactor =
      (0.35 + 0.65 * loadEff) * thermalVelBoost * rowVelTrimFactor * weakVelFactor;

    const dpdVal = nozzleDpd[k];
    const rawVol =
      dpdVal > 0 ? (dpdVolLookup.get(dpdVal) ?? scale1.idealCoalescedVolumePl) : 0;
    const rawVel =
      dpdVal > 0 ? (dpdVelLookup.get(dpdVal) ?? scale1.initialVelocityMS) : 0;

    const effectiveVolumePl =
      (isActive || isEnabledForPattern) && !isMisfire ? rawVol * channelVolumeFactor : 0;
    const effectiveVelocityMS =
      (isActive || isEnabledForPattern) && !isMisfire
        ? rawVel * steadyVelocityFactor * latencyVelocityFactor
        : 0;

    if (isActive && !isMisfire && rawVol > 0) {
      totalFlowRateNlS += effectiveVolumePl * fireFreqHz * 1e-6;
      const hydraulicDroopPct = Math.max(0, (1.0 - loadEff * wallEff) * 100);
      if (hydraulicDroopPct > peakVolumeDroopPct) peakVolumeDroopPct = hydraulicDroopPct;
      sumActiveDroopPct += hydraulicDroopPct;
      ejectingCount += 1;
    }

    nozzles[k] = {
      index: k,
      row,
      inRowIndex,
      rowOffsetXMm: (row - (rows - 1) * 0.5) * rowOffsetMm,
      yMm: (k * imperialPitchUm) / 1000 - arraySpanMm * 0.5,
      phase,
      phaseLabel: PHASE_LABELS[phase] ?? 'A',
      phaseFireDelayUs: phase * phaseSlotDurationUs,
      active: isActive,
      isEnabledForPattern,
      sameSlotNeighborCount,
      adjacentCrossPhaseCount,
      dpd: dpdVal,
      faultType,
      manifoldPressureDropMbar,
      loadEfficiency: loadEff,
      wallEfficiency: wallEff,
      thermalGainFactor,
      channelVolumeFactor,
      steadyVelocityFactor,
      wallDeflectionDeg,
      latencyIdleS: scale3.effectiveIdleS,
      latencyVelocityFactor,
      isMisfire,
      effectiveVolumePl,
      effectiveVelocityMS,
    };
  }

  const cavitationOk =
    !hasThroughFlowPorts ||
    (rawReturnMbar >= -20.0 &&
      rawSupplyMbar >= -20.0 &&
      returnPressureMbar >= -20.0 &&
      supplyPressureMbar >= -20.0);
  const nominalBreakthroughOk =
    Math.abs(controls.meniscusPressureMbar) + peakPressureDropMbar <=
    capillaryCeilingMbar * 0.85;
  const isMeniscusStable =
    controls.meniscusPressureMbar <= 0 &&
    cavitationOk &&
    nominalBreakthroughOk &&
    maxLocalMeniscusLoadMbar <= capillaryCeilingMbar;

  return {
    imperialPitchUm,
    intraRowPitchUm,
    arraySpanMm,
    rowOffsetMm,
    activeRowCount,
    interRowArrivalLagMs,
    dualRowSinglePhaseMaxGapUm,
    phaseSlotDurationUs,
    activeNozzleCount,
    totalFlowRateNlS,
    peakPressureDropMbar,
    peakVolumeDroopPct,
    meanVolumeDroopPct: ejectingCount > 0 ? sumActiveDroopPct / ejectingCount : 0,
    thermalDeltaTC,
    thermalVolumeGainFactor,
    capillaryCeilingMbar,
    isMeniscusStable,
    crosstalkViolationCount,
    deadNozzleCount,
    weakNozzleCount,
    misfireNozzleCount,
    nozzles,
  };
}
