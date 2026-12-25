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

interface RowDirectionBucket {
  byRow: Map<number, ParityBucketStats>;
}

function emptyRowDirectionBucket(): RowDirectionBucket {
  return { byRow: new Map<number, ParityBucketStats>() };
}

function addToRowBucket(
  dirBucket: RowDirectionBucket,
  row: number,
  corrDxUm: number,
  volPl: number,
  gapMm: number,
  flightTimeUs: number
): void {
  let stats = dirBucket.byRow.get(row);
  if (!stats) {
    stats = emptyStats();
    dirBucket.byRow.set(row, stats);
  }
  stats.count += 1;
  stats.sumDxUm += corrDxUm;
  stats.sumVolPl += volPl;
  stats.sumGapMm += gapMm;
  stats.sumFlightTimeUs += flightTimeUs;
}

function regressSlope(points: readonly [number, number][]): number | null {
  if (points.length < 2) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < points.length; i += 1) {
    sumX += points[i][0];
    sumY += points[i][1];
  }
  const meanX = sumX / points.length;
  const meanY = sumY / points.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < points.length; i += 1) {
    const dx = points[i][0] - meanX;
    num += dx * (points[i][1] - meanY);
    den += dx * dx;
  }
  return den > 1e-12 ? num / den : null;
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
  triggerSync: TriggerSyncResult,
  effectiveDriveVoltageV: number = preset.waveform.drive_voltage_v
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

  // 2. Partition X-residuals by (direction, dpd, physical row), subtracting inverted geometric yaw X-tilt
  const cvCount = useHealthyOnly ? healthyCvCount : allCvCount;
  const useCvFilter = checkCv && cvCount >= 16;

  const plusByDpd = new Map<number, RowDirectionBucket>();
  const minusByDpd = new Map<number, RowDirectionBucket>();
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

    const targetMap = isPlus ? plusByDpd : minusByDpd;
    let dirBucket = targetMap.get(d.dpd);
    if (!dirBucket) {
      dirBucket = emptyRowDirectionBucket();
      targetMap.set(d.dpd, dirBucket);
    }
    if (rowBucket % 2 === 1) hasOddRowDots = true;
    else hasEvenRowDots = true;

    addToRowBucket(
      dirBucket,
      rowBucket,
      corrDxUm,
      d.volumePl,
      d.standoffGapMm,
      d.flightTimeUs
    );
  }

  let identifiability: MetrologyCalibrationReport['identifiability'] = 'insufficient_data';
  let recommendedRowDelayTrimUm = 0;
  let recommendedInterRowVelTrimDeltaPct = 0;
  let recommendedRow1VoltageTrimDeltaV = 0;

  const hasEvenAndOddRows = (b: RowDirectionBucket | undefined): boolean => {
    if (!b || b.byRow.size < 2) return false;
    let hasE = false;
    let hasO = false;
    for (const [r, st] of b.byRow.entries()) {
      if (st.count <= 0) continue;
      if (r % 2 === 1) hasO = true;
      else hasE = true;
    }
    return hasE && hasO;
  };

  if (
    activeRows > 1 &&
    rows > 1 &&
    sampleDotCount >= 4 &&
    hasDistinctRows &&
    hasEvenRowDots &&
    hasOddRowDots
  ) {
    const validPlusDpds: number[] = [];
    for (const [dpd, b] of plusByDpd.entries()) {
      if (hasEvenAndOddRows(b)) validPlusDpds.push(dpd);
    }
    const validMinusDpds: number[] = [];
    for (const [dpd, b] of minusByDpd.entries()) {
      if (hasEvenAndOddRows(b)) validMinusDpds.push(dpd);
    }

    const matchedDpds = validPlusDpds.filter((dpd) => {
      const mb = minusByDpd.get(dpd);
      return hasEvenAndOddRows(mb);
    });

    const driveVForTrim =
      Number.isFinite(effectiveDriveVoltageV) && effectiveDriveVoltageV > 0
        ? effectiveDriveVoltageV
        : preset.waveform.drive_voltage_v;

    if (matchedDpds.length > 0) {
      identifiability = 'full_bidirectional';
      let weightSum = 0;
      let symWeightedSum = 0;
      let dvWeightedSum = 0;

      for (const dpd of matchedDpds) {
        const pb = plusByDpd.get(dpd)!;
        const mb = minusByDpd.get(dpd)!;

        // Per-row symmetric and antisymmetric means work for BOTH even-row (2,4,6,8)
        // and odd-row (3,5,7) heads without row-count imbalance or odd/even symmetry cancellation.
        const symPoints: [number, number][] = [];
        let antiOddSum = 0;
        let antiOddRows = 0;
        let antiEvenSum = 0;
        let antiEvenRows = 0;
        let evenDotCount = 0;
        let evenVolSum = 0;
        let evenGapSum = 0;
        let evenTfSum = 0;
        let minRowCount = Infinity;

        for (const [r, pSt] of pb.byRow.entries()) {
          const mSt = mb.byRow.get(r);
          if (!mSt || pSt.count <= 0 || mSt.count <= 0) continue;
          const centeredRow = r - halfRowsM1;
          const meanPlus = pSt.sumDxUm / pSt.count;
          const meanMinus = mSt.sumDxUm / mSt.count;
          const symRowUm = 0.5 * (meanPlus + meanMinus);
          const antiRowUm = 0.5 * (meanPlus - meanMinus) - centeredRow * antiEncoderBiasUm;

          symPoints.push([centeredRow, symRowUm]);
          if (r % 2 === 1) {
            antiOddSum += antiRowUm;
            antiOddRows += 1;
          } else {
            antiEvenSum += antiRowUm;
            antiEvenRows += 1;
            evenDotCount += pSt.count + mSt.count;
            evenVolSum += pSt.sumVolPl + mSt.sumVolPl;
            evenGapSum += pSt.sumGapMm + mSt.sumGapMm;
            evenTfSum += pSt.sumFlightTimeUs + mSt.sumFlightTimeUs;
          }
          const rc = Math.min(pSt.count, mSt.count);
          if (rc < minRowCount) minRowCount = rc;
        }

        const symSlope = regressSlope(symPoints);
        if (
          symSlope === null ||
          antiOddRows === 0 ||
          antiEvenRows === 0 ||
          evenDotCount === 0 ||
          !Number.isFinite(minRowCount)
        ) {
          continue;
        }

        const symUm = symSlope - symEncoderBiasUm;
        const antiUm = antiOddSum / antiOddRows - antiEvenSum / antiEvenRows;

        const volEven = evenVolSum / evenDotCount;
        const gapEven = evenGapSum / evenDotCount;
        const tfEven = evenTfSum / evenDotCount;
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

        const w = minRowCount;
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
            driveVForTrim,
            preset.waveform.threshold_voltage_v
          )
        );
      }
    } else if (validPlusDpds.length > 0 && validMinusDpds.length > 0) {
      // Both directions exist at non-overlapping dpd levels: decouple via flight sensitivity K(dpd)
      identifiability = 'full_bidirectional';
      const bucketMinCount = (b: RowDirectionBucket): number => {
        let minC = Infinity;
        for (const st of b.byRow.values()) {
          if (st.count > 0 && st.count < minC) minC = st.count;
        }
        return Number.isFinite(minC) ? minC : 0;
      };
      const bestPlusDpd = validPlusDpds.sort(
        (a, b) => bucketMinCount(minusByDpd.get(b) ?? plusByDpd.get(b)!) - bucketMinCount(plusByDpd.get(a)!)
      )[0];
      const bestMinusDpd = validMinusDpds.sort(
        (a, b) => bucketMinCount(minusByDpd.get(b)!) - bucketMinCount(minusByDpd.get(a)!)
      )[0];

      const pb = plusByDpd.get(bestPlusDpd)!;
      const mb = minusByDpd.get(bestMinusDpd)!;

      // Estimate velocity sensitivity K(dpd) from even rows in each direction
      const summarizeEven = (b: RowDirectionBucket) => {
        let cnt = 0;
        let vol = 0;
        let gap = 0;
        let tf = 0;
        for (const [r, st] of b.byRow.entries()) {
          if (r % 2 === 0 && st.count > 0) {
            cnt += st.count;
            vol += st.sumVolPl;
            gap += st.sumGapMm;
            tf += st.sumFlightTimeUs;
          }
        }
        return {
          vol: cnt > 0 ? vol / cnt : 2.0,
          gap: cnt > 0 ? gap / cnt : 1.0,
          tf: cnt > 0 ? tf / cnt : 200,
        };
      };
      const pEven = summarizeEven(pb);
      const mEven = summarizeEven(mb);
      const vPlusEst = estimateLaunchVelocityMS(
        pEven.vol,
        pEven.gap,
        pEven.tf,
        scanSpeedMmS,
        rho,
        fallbackVelMS
      );
      const kPlus = computeAeroLagSensitivityUmPerPct(
        pEven.vol,
        vPlusEst,
        pEven.gap,
        scanSpeedMmS,
        rho
      );
      const vMinusEst = estimateLaunchVelocityMS(
        mEven.vol,
        mEven.gap,
        mEven.tf,
        scanSpeedMmS,
        rho,
        fallbackVelMS
      );
      const kMinus = computeAeroLagSensitivityUmPerPct(
        mEven.vol,
        vMinusEst,
        mEven.gap,
        scanSpeedMmS,
        rho
      );

      // Compute per-row combined residual eliminating rowTimingTrimUm from anti-lag and vice versa
      const kSum = kPlus + kMinus;
      if (Math.abs(kSum) > 1e-6) {
        const symPoints: [number, number][] = [];
        let antiOddSum = 0;
        let antiOddRows = 0;
        let antiEvenSum = 0;
        let antiEvenRows = 0;

        for (const [r, pSt] of pb.byRow.entries()) {
          const mSt = mb.byRow.get(r);
          if (!mSt || pSt.count <= 0 || mSt.count <= 0) continue;
          const centeredRow = r - halfRowsM1;
          const rp =
            pSt.sumDxUm / pSt.count -
            centeredRow * (symEncoderBiasUm + antiEncoderBiasUm);
          const rm =
            mSt.sumDxUm / mSt.count -
            centeredRow * (symEncoderBiasUm - antiEncoderBiasUm);
          // Weighted linear combination eliminates odd-row velocity lag k*dv:
          // (kMinus * rp + kPlus * rm) / kSum = c_base + centeredRow * rowTimingTrimUm
          symPoints.push([centeredRow, (kMinus * rp + kPlus * rm) / kSum]);
          // Difference eliminates centeredRow * rowTimingTrimUm:
          // (rp - rm) / kSum = c_anti + (r % 2 === 1 ? dvPct : 0)
          const antiDv = (rp - rm) / kSum;
          if (r % 2 === 1) {
            antiOddSum += antiDv;
            antiOddRows += 1;
          } else {
            antiEvenSum += antiDv;
            antiEvenRows += 1;
          }
        }

        const symSlope = regressSlope(symPoints);
        if (symSlope !== null && antiOddRows > 0 && antiEvenRows > 0) {
          const estRowTimingTrimUm = symSlope;
          const estInterRowVelPct = antiOddSum / antiOddRows - antiEvenSum / antiEvenRows;
          recommendedRowDelayTrimUm = finiteOrZero(-estRowTimingTrimUm);
          recommendedInterRowVelTrimDeltaPct = finiteOrZero(-estInterRowVelPct);
          recommendedRow1VoltageTrimDeltaV = finiteOrZero(
            invertRow1VoltageTrimV(
              estInterRowVelPct,
              driveVForTrim,
              preset.waveform.threshold_voltage_v
            )
          );
        }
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
