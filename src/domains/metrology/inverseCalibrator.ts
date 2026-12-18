import type {
  CapabilityEnvelope,
  MetrologyCalibrationReport,
  PrintheadPreset,
  Scale1AcousticsResult,
  Scale2ManifoldResult,
  Scale3LatencyResult,
  Scale4BallisticsResult,
  StageMotionWindowResult,
  TriggerSyncResult,
  TwinControlState,
} from '../../contracts/index.ts';
import { integrateDropletBallistics } from '../ballistics/dropletFlightPhysics.ts';
import { clamp, normalizeZero } from '../sharedPrimitives.ts';
import { invertRow1VoltageTrimV } from './confocalInversion.ts';

interface ParityBucketStats {
  count: number;
  sumDxUm: number;
  sumVolPl: number;
  sumGapMm: number;
  sumFlightTimeUs: number;
}

interface DirectionDpdPair {
  even: ParityBucketStats;
  odd: ParityBucketStats;
}

function emptyStats(): ParityBucketStats {
  return { count: 0, sumDxUm: 0, sumVolPl: 0, sumGapMm: 0, sumFlightTimeUs: 0 };
}

function estimateLaunchVelocityMS(
  volPl: number,
  gapMm: number,
  targetFlightTimeUs: number,
  scanSpeedMmS: number,
  rhoKgM3: number,
  fallbackVelMS: number
): number {
  if (volPl <= 1e-4 || targetFlightTimeUs <= 1e-3) {
    return Math.max(0.5, fallbackVelMS);
  }
  let lo = 0.6;
  let hi = 25.0;
  for (let iter = 0; iter < 12; iter += 1) {
    const mid = 0.5 * (lo + hi);
    const s = integrateDropletBallistics(volPl, mid, gapMm, scanSpeedMmS, rhoKgM3);
    if (s.flightTimeUs > targetFlightTimeUs) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function invertVelocityDeltaPctFromAntiLag(
  volPl: number,
  vEvenMS: number,
  gapMm: number,
  scanSpeedMmS: number,
  rhoKgM3: number,
  targetDeltaLagUm: number
): number {
  const baseLagUm = integrateDropletBallistics(
    volPl,
    vEvenMS,
    gapMm,
    scanSpeedMmS,
    rhoKgM3
  ).netAeroLagUm;
  let lo = -28.0;
  let hi = 28.0;
  for (let iter = 0; iter < 14; iter += 1) {
    const mid = 0.5 * (lo + hi);
    const vCand = vEvenMS * clamp(1 + mid / 100, 0.72, 1.28);
    const lagCand = integrateDropletBallistics(
      volPl,
      vCand,
      gapMm,
      scanSpeedMmS,
      rhoKgM3
    ).netAeroLagUm;
    if (lagCand - baseLagUm > targetDeltaLagUm) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function computeAeroLagSensitivityUmPerPct(
  volPl: number,
  vEvenMS: number,
  gapMm: number,
  scanSpeedMmS: number,
  rhoKgM3: number
): number {
  const lagPlus = integrateDropletBallistics(
    volPl,
    vEvenMS * 1.01,
    gapMm,
    scanSpeedMmS,
    rhoKgM3
  ).netAeroLagUm;
  const lagMinus = integrateDropletBallistics(
    volPl,
    vEvenMS * 0.99,
    gapMm,
    scanSpeedMmS,
    rhoKgM3
  ).netAeroLagUm;
  return 0.5 * (lagPlus - lagMinus);
}

const finiteOrZero = (v: number): number => (Number.isFinite(v) ? normalizeZero(v) : 0);

/**
 * Domain 07 (`domains/metrology`): Genuine Dot-Matrix Residual Statistical Inversion.
 * Explicitly omits `controls` alignment inputs (`headYawDeg`, `rowTimingTrimUm`,
 * `interRowVelocityDeltaPct`) so inversion proceeds strictly from realized `scale4.dots`
 * residuals, `scale2` geometry, `stageWindow` kinematics, and `triggerSync` encoder spacing.
 */
export function solveInverseMetrologyCalibration(
  preset: PrintheadPreset,
  scale2: Scale2ManifoldResult,
  scale4: Scale4BallisticsResult,
  stageWindow: StageMotionWindowResult,
  triggerSync: TriggerSyncResult
): MetrologyCalibrationReport {
  const rows = Math.max(1, preset.geometry.rows);
  const activeRows = Math.max(1, scale2.activeRowCount);
  const rowOffsetMm = scale2.rowOffsetMm;
  const scanSpeedMmS = Math.max(10, stageWindow.scanSpeedMmS);
  const rho = preset.fluid.density_kg_m3;
  const fallbackVelMS = Math.max(1.0, preset.waveform.nominal_base_velocity_m_s ?? 5.5);

  const dots = scale4.dots;
  const nDots = dots.length;
  const nozzles = scale2.nozzles;

  let sampleDotCount = 0;
  let healthyCount = 0;
  let allCvCount = 0;
  let healthyCvCount = 0;

  const cvLimit = stageWindow.trajectory.constantVelocityHalfSpanMm - 0.05;
  const checkCv = cvLimit > 0.25;

  const maxRowBuckets = Math.max(rows + 2, 16);
  const allRowSumY = new Float64Array(maxRowBuckets);
  const allRowCnt = new Int32Array(maxRowBuckets);
  const healthyRowSumY = new Float64Array(maxRowBuckets);
  const healthyRowCnt = new Int32Array(maxRowBuckets);
  const isNozHealthy = new Uint8Array(nozzles.length);
  for (let n = 0; n < nozzles.length; n += 1) {
    isNozHealthy[n] = (nozzles[n]?.faultType ?? 'healthy') === 'healthy' ? 1 : 0;
  }

  for (let i = 0; i < nDots; i += 1) {
    const d = dots[i];
    if (d.isSatellite) continue;
    sampleDotCount += 1;
    const isHealthy = isNozHealthy[d.nozzleIndex] === 1;
    const dyUm = (d.yMm - d.nominalYMm) * 1000;
    const rowBucket = d.row >= 0 && d.row < maxRowBuckets ? d.row : 0;
    allRowSumY[rowBucket] += dyUm;
    allRowCnt[rowBucket] += 1;
    const inCv = checkCv && Math.abs(d.nominalXMm) <= cvLimit;
    if (inCv) allCvCount += 1;
    if (isHealthy) {
      healthyCount += 1;
      healthyRowSumY[rowBucket] += dyUm;
      healthyRowCnt[rowBucket] += 1;
      if (inCv) healthyCvCount += 1;
    }
  }
  const useHealthyOnly = healthyCount >= 4;
  const rowCntArr = useHealthyOnly ? healthyRowCnt : allRowCnt;
  const rowSumArr = useHealthyOnly ? healthyRowSumY : allRowSumY;
  let activeRowBuckets = 0;
  for (let r = 0; r < maxRowBuckets; r += 1) {
    if (rowCntArr[r] > 0) activeRowBuckets += 1;
  }

  let inferredHeadYawDeg = 0;
  let hasDistinctRows = false;
  if (activeRows > 1 && rows > 1 && rowOffsetMm > 0 && activeRowBuckets >= 2) {
    hasDistinctRows = true;
    let sumR = 0;
    let sumY = 0;
    const rowMeans: [number, number][] = [];
    for (let r = 0; r < maxRowBuckets; r += 1) {
      const cnt = rowCntArr[r];
      if (cnt <= 0) continue;
      const yMean = rowSumArr[r] / cnt;
      rowMeans.push([r, yMean]);
      sumR += r;
      sumY += yMean;
    }
    const meanR = sumR / rowMeans.length;
    const meanY = sumY / rowMeans.length;
    let num = 0;
    let den = 0;
    for (const [r, yMean] of rowMeans) {
      const dr = r - meanR;
      num += dr * (yMean - meanY);
      den += dr * dr;
    }
    const slopeUmPerRow = den > 0 ? num / den : 0;
    const sinArg = clamp(slopeUmPerRow / Math.max(10, rowOffsetMm * 1000), -0.5, 0.5);
    inferredHeadYawDeg = finiteOrZero((Math.asin(sinArg) * 180) / Math.PI);
  }

  const yawRadEst = (inferredHeadYawDeg * Math.PI) / 180;
  const cosYawEst = Math.cos(yawRadEst);
  const sinYawEst = Math.sin(yawRadEst);
  const cosYawM1 = cosYawEst - 1;
  const recommendedThetaZAdjustArcsec = finiteOrZero(-inferredHeadYawDeg * 3600);
  const measuredYPitchSplitUm = hasDistinctRows
    ? finiteOrZero(rowOffsetMm * 1000 * Math.abs(sinYawEst))
    : 0;
  const pCosUm = scale2.imperialPitchUm * cosYawEst;
  const measuredNarrowPitchUm = hasDistinctRows
    ? Math.max(2.0, pCosUm - measuredYPitchSplitUm)
    : scale4.oddEvenPitchPairUm[0];
  const measuredWidePitchUm = hasDistinctRows
    ? pCosUm + measuredYPitchSplitUm
    : scale4.oddEvenPitchPairUm[1];

  // 2. Partition X-residuals by (direction, dpd, parity-row), subtracting inverted geometric yaw X-tilt
  const cvCount = useHealthyOnly ? healthyCvCount : allCvCount;
  const useCvFilter = checkCv && cvCount >= 16;

  const plusByDpd = new Map<number, DirectionDpdPair>();
  const minusByDpd = new Map<number, DirectionDpdPair>();
  const plusPairs: (DirectionDpdPair | undefined)[] = new Array(8);
  const minusPairs: (DirectionDpdPair | undefined)[] = new Array(8);
  let hasEvenRowDots = false;
  let hasOddRowDots = false;

  const phases = Math.max(1, preset.geometry.shared_wall_phases);
  const abcCompActive =
    phases <= 1 ||
    triggerSync.abcPhaseSpreadUm <=
      (phases - 1) * triggerSync.hwSlotStepUm +
        0.5 * Math.max(1e-3, triggerSync.uncompTriadStepUm) +
        0.5;
  const symEncoderBiasUm = abcCompActive ? 2 * triggerSync.baseEncoderRowHalfShiftUm : 0;
  const antiEncoderBiasUm = abcCompActive ? 0 : 2 * triggerSync.baseEncoderRowHalfShiftUm;
  const hwSlotStepUm = triggerSync.hwSlotStepUm;
  const uncompTriadStepUm = triggerSync.uncompTriadStepUm;
  const halfRowsM1 = (rows - 1) * 0.5;
  const halfPhasesM1 = (phases - 1) * 0.5;
  const bankYawBaseByRow = new Float64Array(maxRowBuckets);
  if (activeRows > 1 && rows > 1) {
    for (let r = 0; r < maxRowBuckets; r += 1) {
      bankYawBaseByRow[r] = (clamp(r, 0, rows - 1) - halfRowsM1) * rowOffsetMm * 1000 * cosYawM1;
    }
  }
  const phaseSlantPlusByPhase = new Float64Array(phases + 2);
  if (phases > 1) {
    for (let ph = 0; ph < phases + 2; ph += 1) {
      const cPh = ph - halfPhasesM1;
      phaseSlantPlusByPhase[ph] = abcCompActive
        ? cPh * hwSlotStepUm
        : ph * uncompTriadStepUm + cPh * hwSlotStepUm;
    }
  }
  const sinYawEstUm = sinYawEst * 1000;

  for (let i = 0; i < nDots; i += 1) {
    const d = dots[i];
    if (d.isSatellite) continue;
    if (useHealthyOnly && isNozHealthy[d.nozzleIndex] === 0) {
      continue;
    }
    if (useCvFilter && Math.abs(d.nominalXMm) > cvLimit) continue;
    const isPlus = d.direction === '+X';
    const rowBucket = d.row >= 0 && d.row < maxRowBuckets ? d.row : 0;
    const estYawXShiftUm = bankYawBaseByRow[rowBucket] - d.nominalYMm * sinYawEstUm;
    const phBase = d.phase >= 0 && d.phase < phases + 2 ? phaseSlantPlusByPhase[d.phase] : 0;
    const estPhaseSlantUm = isPlus ? phBase : -phBase;
    const corrDxUm =
      (d.xMm - d.nominalXMm) * 1000 - estYawXShiftUm - estPhaseSlantUm;

    let pair: DirectionDpdPair | undefined;
    if (d.dpd >= 0 && d.dpd <= 6) {
      const arr = isPlus ? plusPairs : minusPairs;
      pair = arr[d.dpd];
      if (!pair) {
        pair = { even: emptyStats(), odd: emptyStats() };
        arr[d.dpd] = pair;
        (isPlus ? plusByDpd : minusByDpd).set(d.dpd, pair);
      }
    } else {
      const targetMap = isPlus ? plusByDpd : minusByDpd;
      pair = targetMap.get(d.dpd);
      if (!pair) {
        pair = { even: emptyStats(), odd: emptyStats() };
        targetMap.set(d.dpd, pair);
      }
    }
    const isOdd = d.row % 2 === 1;
    if (isOdd) hasOddRowDots = true;
    else hasEvenRowDots = true;

    const bucket = isOdd ? pair.odd : pair.even;
    bucket.count += 1;
    bucket.sumDxUm += corrDxUm;
    bucket.sumVolPl += d.volumePl;
    bucket.sumGapMm += d.standoffGapMm;
    bucket.sumFlightTimeUs += d.flightTimeUs;
  }

  let identifiability: MetrologyCalibrationReport['identifiability'] = 'insufficient_data';
  let recommendedRowDelayTrimUm = 0;
  let recommendedInterRowVelTrimDeltaPct = 0;
  let recommendedRow1VoltageTrimDeltaV = 0;

  if (
    activeRows > 1 &&
    rows > 1 &&
    sampleDotCount >= 4 &&
    hasDistinctRows &&
    hasEvenRowDots &&
    hasOddRowDots
  ) {
    const validPlusDpds: number[] = [];
    for (const [dpd, p] of plusByDpd.entries()) {
      if (p.even.count > 0 && p.odd.count > 0) validPlusDpds.push(dpd);
    }
    const validMinusDpds: number[] = [];
    for (const [dpd, m] of minusByDpd.entries()) {
      if (m.even.count > 0 && m.odd.count > 0) validMinusDpds.push(dpd);
    }

    const matchedDpds = validPlusDpds.filter((dpd) => {
      const m = minusByDpd.get(dpd);
      return m !== undefined && m.even.count > 0 && m.odd.count > 0;
    });

    if (matchedDpds.length > 0) {
      identifiability = 'full_bidirectional';
      let weightSum = 0;
      let symWeightedSum = 0;
      let dvWeightedSum = 0;

      for (const dpd of matchedDpds) {
        const p = plusByDpd.get(dpd)!;
        const m = minusByDpd.get(dpd)!;
        const deltaPlus = p.odd.sumDxUm / p.odd.count - p.even.sumDxUm / p.even.count;
        const deltaMinus = m.odd.sumDxUm / m.odd.count - m.even.sumDxUm / m.even.count;

        const symUm = 0.5 * (deltaPlus + deltaMinus) - symEncoderBiasUm;
        const antiUm = 0.5 * (deltaPlus - deltaMinus) - antiEncoderBiasUm;

        const evenCount = p.even.count + m.even.count;
        const volEven = (p.even.sumVolPl + m.even.sumVolPl) / evenCount;
        const gapEven = (p.even.sumGapMm + m.even.sumGapMm) / evenCount;
        const tfEven = (p.even.sumFlightTimeUs + m.even.sumFlightTimeUs) / evenCount;
        const vEvenEst = estimateLaunchVelocityMS(
          volEven,
          gapEven,
          tfEven,
          scanSpeedMmS,
          rho,
          fallbackVelMS
        );
        const dvPctEst = invertVelocityDeltaPctFromAntiLag(
          volEven,
          vEvenEst,
          gapEven,
          scanSpeedMmS,
          rho,
          antiUm
        );

        const w = Math.min(p.even.count, p.odd.count, m.even.count, m.odd.count);
        weightSum += w;
        symWeightedSum += w * symUm;
        dvWeightedSum += w * dvPctEst;
      }

      if (weightSum > 0) {
        const estRowTimingTrimUm = symWeightedSum / weightSum;
        const estInterRowVelPct = dvWeightedSum / weightSum;
        recommendedRowDelayTrimUm = finiteOrZero(-estRowTimingTrimUm);
        recommendedInterRowVelTrimDeltaPct = finiteOrZero(-estInterRowVelPct);
        recommendedRow1VoltageTrimDeltaV = finiteOrZero(
          invertRow1VoltageTrimV(
            estInterRowVelPct,
            preset.waveform.drive_voltage_v,
            preset.waveform.threshold_voltage_v
          )
        );
      }
    } else if (validPlusDpds.length > 0 && validMinusDpds.length > 0) {
      // Both directions exist at non-overlapping dpd levels: decouple via flight sensitivity K(dpd)
      identifiability = 'full_bidirectional';
      const bestPlusDpd = validPlusDpds.sort((a, b) => {
        const pa = plusByDpd.get(a)!;
        const pb = plusByDpd.get(b)!;
        return Math.min(pb.even.count, pb.odd.count) - Math.min(pa.even.count, pa.odd.count);
      })[0];
      const bestMinusDpd = validMinusDpds.sort((a, b) => {
        const ma = minusByDpd.get(a)!;
        const mb = minusByDpd.get(b)!;
        return Math.min(mb.even.count, mb.odd.count) - Math.min(ma.even.count, ma.odd.count);
      })[0];

      const p = plusByDpd.get(bestPlusDpd)!;
      const m = minusByDpd.get(bestMinusDpd)!;
      const deltaPlus = p.odd.sumDxUm / p.odd.count - p.even.sumDxUm / p.even.count;
      const deltaMinus = m.odd.sumDxUm / m.odd.count - m.even.sumDxUm / m.even.count;

      const vPlusEst = estimateLaunchVelocityMS(
        p.even.sumVolPl / p.even.count,
        p.even.sumGapMm / p.even.count,
        p.even.sumFlightTimeUs / p.even.count,
        scanSpeedMmS,
        rho,
        fallbackVelMS
      );
      const kPlus = computeAeroLagSensitivityUmPerPct(
        p.even.sumVolPl / p.even.count,
        vPlusEst,
        p.even.sumGapMm / p.even.count,
        scanSpeedMmS,
        rho
      );
      const vMinusEst = estimateLaunchVelocityMS(
        m.even.sumVolPl / m.even.count,
        m.even.sumGapMm / m.even.count,
        m.even.sumFlightTimeUs / m.even.count,
        scanSpeedMmS,
        rho,
        fallbackVelMS
      );
      const kMinus = computeAeroLagSensitivityUmPerPct(
        m.even.sumVolPl / m.even.count,
        vMinusEst,
        m.even.sumGapMm / m.even.count,
        scanSpeedMmS,
        rho
      );

      const rp = deltaPlus - symEncoderBiasUm - antiEncoderBiasUm;
      const rm = deltaMinus - symEncoderBiasUm + antiEncoderBiasUm;
      const kSum = kPlus + kMinus;
      if (Math.abs(kSum) > 1e-6) {
        const estInterRowVelPct = (rp - rm) / kSum;
        const estRowTimingTrimUm = (kMinus * rp + kPlus * rm) / kSum;
        recommendedRowDelayTrimUm = finiteOrZero(-estRowTimingTrimUm);
        recommendedInterRowVelTrimDeltaPct = finiteOrZero(-estInterRowVelPct);
        recommendedRow1VoltageTrimDeltaV = finiteOrZero(
          invertRow1VoltageTrimV(
            estInterRowVelPct,
            preset.waveform.drive_voltage_v,
            preset.waveform.threshold_voltage_v
          )
        );
      }
    } else if (validPlusDpds.length > 0 || validMinusDpds.length > 0) {
      identifiability = 'unidirectional_ambiguous';
    }
  }

  let alignmentGrade: MetrologyCalibrationReport['alignmentGrade'] = 'A+_locked';
  if (
    scale4.interRowCoalescenceRisk ||
    scale4.keepoutOverhangUm > 8.0 ||
    !stageWindow.isConstantVelocityCleared
  ) {
    alignmentGrade = 'D_critical_defect';
  } else if (
    measuredYPitchSplitUm > 4.0 ||
    scale4.rowRegistrationShiftUm > 4.0 ||
    !abcCompActive
  ) {
    alignmentGrade = 'C_recalibration_needed';
  } else if (
    measuredYPitchSplitUm > 1.2 ||
    scale4.rowRegistrationShiftUm > 1.5
  ) {
    alignmentGrade = 'B_minor_drift';
  }

  return {
    measuredNarrowPitchUm: finiteOrZero(measuredNarrowPitchUm),
    measuredWidePitchUm: finiteOrZero(measuredWidePitchUm),
    measuredYPitchSplitUm: finiteOrZero(measuredYPitchSplitUm),
    inferredHeadYawDeg: finiteOrZero(inferredHeadYawDeg),
    recommendedThetaZAdjustArcsec,
    recommendedRowDelayTrimUm,
    recommendedRow1VoltageTrimDeltaV,
    recommendedInterRowVelTrimDeltaPct,
    accelRampDistanceMm: finiteOrZero(stageWindow.accelRampDistanceMm),
    keepoutRunupMarginMm: finiteOrZero(stageWindow.availableKeepoutRunupMm),
    isConstantVelocityCleared: stageWindow.isConstantVelocityCleared,
    identifiability,
    sampleDotCount,
    alignmentGrade,
  };
}

export function evaluateCapabilityEnvelope(
  controls: TwinControlState,
  scale1: Scale1AcousticsResult,
  scale2: Scale2ManifoldResult,
  scale3: Scale3LatencyResult,
  triggerSync: TriggerSyncResult
): CapabilityEnvelope {
  const currentConcurrency = Math.max(5, controls.activeConcurrencyPct);
  const maxSafeConcurrencyPct =
    scale2.peakVolumeDroopPct > 0.2
      ? clamp((5.0 / scale2.peakVolumeDroopPct) * currentConcurrency, 8, 100)
      : 100;

  return {
    ohnesorge: scale1.ohnesorge,
    z_number: scale1.zNumber,
    weber: scale1.weber,
    reynolds: scale1.reynolds,
    satellite_free:
      scale1.isJetting && !scale1.hasSatellite && scale1.regime === 'ideal_jetting',
    acoustic_max_freq_khz: triggerSync.acousticMaxFreqKhz,
    tdm_waveform_max_freq_khz: triggerSync.tdmWaveformMaxFreqKhz,
    hardware_bpp_freq_khz: triggerSync.hardwareBppFreqKhz,
    max_line_freq_khz: triggerSync.maxLineFreqKhz,
    actual_req_freq_khz: triggerSync.actualReqFreqKhz,
    is_speed_over_limit: triggerSync.isSpeedOverLimit,
    max_scan_speed_mm_s: triggerSync.maxScanSpeedMmS,
    max_safe_concurrency_pct: maxSafeConcurrencyPct,
    peak_manifold_drop_pct: scale2.peakVolumeDroopPct,
    safe_dry_span_mm: scale3.safeDrySpanMm,
  };
}
