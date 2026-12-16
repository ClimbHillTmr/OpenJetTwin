import type {
  LandedDropletPoint,
  NozzleChannelState,
  PassBallisticsSummary,
  PrintheadPreset,
  Scale1AcousticsResult,
  Scale2ManifoldResult,
  Scale4BallisticsResult,
  StageMotionWindowResult,
  SubstrateFieldGeometry,
  SwathPlanSpec,
  TriggerSyncResult,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  clamp,
  columnTickToNominalXMm,
  deterministicHash,
  nozzleIndexToNominalYMm,
} from '../sharedPrimitives.ts';
import {
  computeSphericalCapFootprintUm,
  type DropletBallisticsSample,
  integrateDropletBallistics,
} from './dropletFlightPhysics.ts';
import { mergeOverdriveSplashClusters } from './splashClusterMerger.ts';

export { computeSphericalCapFootprintUm, integrateDropletBallistics };

function computeZoneUniformityCvPct(
  siteDoseMap: Map<number, number>,
  wY: number,
  wX: number,
  smoothNeighbors: boolean,
  jitterPerPassCv: number,
  pitchBeatProxyPct: number,
  yawYsplitUm: number
): number {
  if (siteDoseMap.size < 2) {
    return clamp(jitterPerPassCv + pitchBeatProxyPct + yawYsplitUm * 0.35, 0, 60);
  }
  const vals: number[] = [];
  if (smoothNeighbors && (wY > 0 || wX > 0)) {
    for (const [key, v] of siteDoseMap.entries()) {
      const r = Math.floor(key / 10000);
      const c = key - r * 10000;
      let num = v;
      let den = 1.0;
      if (wY > 0) {
        const up = siteDoseMap.get((r + 1) * 10000 + c);
        if (up !== undefined) {
          num += wY * up;
          den += wY;
        }
        const dn = siteDoseMap.get((r - 1) * 10000 + c);
        if (dn !== undefined) {
          num += wY * dn;
          den += wY;
        }
      }
      if (wX > 0) {
        const rt = siteDoseMap.get(r * 10000 + (c + 1));
        if (rt !== undefined) {
          num += wX * rt;
          den += wX;
        }
        const lt = siteDoseMap.get(r * 10000 + (c - 1));
        if (lt !== undefined) {
          num += wX * lt;
          den += wX;
        }
      }
      vals.push(num / den);
    }
  } else {
    for (const v of siteDoseMap.values()) vals.push(v);
  }

  let mean = 0;
  for (let i = 0; i < vals.length; i += 1) mean += vals[i];
  mean /= vals.length;
  if (mean <= 1e-9) {
    return clamp(jitterPerPassCv + pitchBeatProxyPct + yawYsplitUm * 0.35, 0, 60);
  }
  let variance = 0;
  for (let i = 0; i < vals.length; i += 1) {
    const diff = vals[i] - mean;
    variance += diff * diff;
  }
  const sampleCv = (Math.sqrt(variance / vals.length) / mean) * 100;
  return clamp(
    Math.hypot(sampleCv, jitterPerPassCv) + pitchBeatProxyPct + yawYsplitUm * 0.35,
    0,
    60.0
  );
}

/**
 * Domain 06 (`domains/ballistics`): Pure 3D Gap Aerodynamic Flight & Dot-Matrix Synthesizer.
 * Consumes pre-solved orthogonal domain states via contracts ONLY (zero sibling-domain imports).
 */
export function solveBallisticsWithDomains(
  preset: PrintheadPreset,
  controls: TwinControlState,
  scale1: Scale1AcousticsResult,
  scale2: Scale2ManifoldResult,
  substrate: SubstrateFieldGeometry,
  swathPlan: SwathPlanSpec,
  stageWindow: StageMotionWindowResult,
  triggerSync: TriggerSyncResult
): Scale4BallisticsResult {
  const rho = preset.fluid.density_kg_m3;
  const pitchUm = scale2.imperialPitchUm;
  const pitchMm = pitchUm / 1000;
  const rows = Math.max(1, preset.geometry.rows);
  const { singleRowMode, passCount, colSpacingMm, nCols, nRows } = swathPlan;
  const abcComp = controls.abcPhaseCompensation ?? true;
  const rowTimingTrimUm = controls.rowTimingTrimUm ?? 0;
  const interRowVelPct = controls.interRowVelocityDeltaPct ?? 0;
  const activeConcurrencyRatio = clamp(controls.activeConcurrencyPct / 100, 0, 1);
  const interRowArrivalLagMs = !singleRowMode && rows > 1 ? scale2.interRowArrivalLagMs : 0;

  const {
    fieldHalfX,
    fieldHalfY,
    dieHalfX,
    localStandoffGapMm,
    isInsideKeepoutNominal,
    isInsideDeepTrench,
    distanceToKeepoutBorderUm,
    computeKeepoutOverhangUm,
  } = substrate;

  const nomDropVolPl = Math.max(0.2, scale1.mainDropVolumePl);
  const nomDropVelMS = Math.max(0.5, scale1.initialVelocityMS);

  const nomBallistics = integrateDropletBallistics(
    nomDropVolPl,
    nomDropVelMS,
    controls.baseStandoffMm,
    controls.scanSpeedMmS,
    rho
  );
  const bowBallistics = integrateDropletBallistics(
    nomDropVolPl,
    nomDropVelMS,
    controls.baseStandoffMm + controls.waferBowUm / 1000,
    controls.scanSpeedMmS,
    rho
  );
  const satBallistics = scale1.hasSatellite
    ? integrateDropletBallistics(
        scale1.satelliteVolumePl,
        scale1.satelliteVelocityMS,
        controls.baseStandoffMm,
        controls.scanSpeedMmS,
        rho
      )
    : null;

  let interRowVelocityCombUm = 0;
  if (!singleRowMode && rows > 1 && Math.abs(interRowVelPct) > 0.01) {
    const row1VelMS = Math.max(
      0.5,
      scale1.initialVelocityMS * clamp(1 + interRowVelPct / 100, 0.72, 1.28)
    );
    const row1Ballistics = integrateDropletBallistics(
      nomDropVolPl,
      row1VelMS,
      controls.baseStandoffMm,
      controls.scanSpeedMmS,
      rho
    );
    interRowVelocityCombUm = Math.abs(
      row1Ballistics.netAeroLagUm - nomBallistics.netAeroLagUm
    );
  }

  const representativeArrayVolPl =
    scale1.mainDropVolumePl * scale2.thermalVolumeGainFactor;
  const nomWetting = substrate.evaluateDropletWetting(representativeArrayVolPl, {
    activeConcurrencyRatio,
    interRowLagMs: 0,
  });
  const row1Wetting =
    !singleRowMode && rows > 1
      ? substrate.evaluateDropletWetting(representativeArrayVolPl, {
          activeConcurrencyRatio,
          interRowLagMs: interRowArrivalLagMs,
        })
      : nomWetting;

  const nominalFootprintUm = nomWetting.wetFootprintRadiusUm;
  const interRowPinningAsymmetryPct = row1Wetting.interRowPinningProgress * 100;

  const { yawYsplitUm, oddEvenPitchPairUm, swathXTiltPeakUm } = stageWindow;
  const interRowCoalescenceRisk =
    !singleRowMode && rows > 1 && 2 * nominalFootprintUm > oddEvenPitchPairUm[0];

  const rowRegistrationShiftUm =
    !singleRowMode && rows > 1
      ? Math.abs(triggerSync.baseEncoderRowHalfShiftUm + rowTimingTrimUm * 0.5) +
        interRowVelocityCombUm * 0.5
      : 0;

  const rawDots: LandedDropletPoint[] = [];
  let dotId = 0;
  let sqErrSumUm2 = 0;
  let errCount = 0;
  let maxKeepoutOverhangUm = 0;
  let keepoutViolationCount = 0;
  let satelliteArtifactCount = 0;

  const yBins = new Float64Array(40);
  const trenchSiteDoseMap = new Map<number, number>();
  const mesaSiteDoseMap = new Map<number, number>();
  let sumFootTrenchUm = 0;
  let countFootTrench = 0;
  let sumFootMesaUm = 0;
  let countFootMesa = 0;

  if (swathPlan.patternSource === 'synthetic') {
    const trenchHalfX = substrate.dieHalfX - substrate.collarWidthMm;
    const trenchHalfY = substrate.dieHalfY - substrate.collarWidthMm;
    for (let r = 0; r < nRows; r += 1) {
      const y0 = -fieldHalfY + r * pitchMm;
      if (Math.abs(y0) > fieldHalfY) continue;
      for (let c = 0; c < nCols; c += 1) {
        const x0 = -fieldHalfX + c * colSpacingMm;
        if (Math.abs(x0) > fieldHalfX - 0.05) continue;
        if (isInsideKeepoutNominal(x0, y0)) continue;
        if (distanceToKeepoutBorderUm(x0, y0) < 45) continue;
        const dxStep = Math.abs(Math.abs(x0) - trenchHalfX);
        const dyStep = Math.abs(Math.abs(y0) - trenchHalfY);
        if (Math.min(dxStep, dyStep) < pitchMm) continue;
        const siteKey = r * 10000 + c;
        if (isInsideDeepTrench(x0, y0)) trenchSiteDoseMap.set(siteKey, 0);
        else mesaSiteDoseMap.set(siteKey, 0);
      }
    }
  }
  const maxLadderIdx = Math.max(0, scale1.dpdLadder.length - 1);

  // Per-solve quantized memoization for 2D ballistics ODE & wetting evaluation (preserves <= 15 ms solve budget)
  const ballisticsNumCache = new Map<number, DropletBallisticsSample>();
  const ballisticsStrCache = new Map<string, DropletBallisticsSample>();
  const integrateBallisticsCached = (
    volumePl: number,
    initVelMS: number,
    standoffMm: number,
    localScanSpeedMmS: number,
    lateralAngleDeg = 0
  ): DropletBallisticsSample => {
    const qVol = Math.round(volumePl * 50);
    const qVel = Math.round(initVelMS * 200);
    const qGap = Math.round(standoffMm * 200);
    const qSpd = Math.round(localScanSpeedMmS * 4);
    const qLat = Math.round(lateralAngleDeg * 50);
    if (
      qLat === 0 &&
      qVol >= 0 &&
      qVol < 16384 &&
      qVel >= 0 &&
      qVel < 16384 &&
      qGap >= 0 &&
      qGap < 1024 &&
      qSpd >= 0 &&
      qSpd < 4096
    ) {
      const numKey = ((qVol * 16384 + qVel) * 1024 + qGap) * 4096 + qSpd;
      const hit = ballisticsNumCache.get(numKey);
      if (hit) return hit;
      const sample = integrateDropletBallistics(
        qVol / 50,
        qVel / 200,
        qGap / 200,
        qSpd / 4,
        rho,
        0
      );
      ballisticsNumCache.set(numKey, sample);
      return sample;
    }
    const strKey = `${qVol}|${qVel}|${qGap}|${qSpd}|${qLat}`;
    const hit = ballisticsStrCache.get(strKey);
    if (hit) return hit;
    const sample = integrateDropletBallistics(
      qVol / 50,
      qVel / 200,
      qGap / 200,
      qSpd / 4,
      rho,
      qLat / 50
    );
    ballisticsStrCache.set(strKey, sample);
    return sample;
  };

  const wettingNumCache = new Map<number, ReturnType<typeof substrate.evaluateDropletWetting>>();
  const wettingStrCache = new Map<string, ReturnType<typeof substrate.evaluateDropletWetting>>();
  const evaluateWettingCached = (volumePl: number, rowLagMs: number) => {
    const qVol = Math.round(volumePl * 100);
    const qLag = Math.round(rowLagMs * 100);
    if (qVol >= 0 && qLag >= 0 && qLag < 131072) {
      const numKey = qVol * 131072 + qLag;
      const hit = wettingNumCache.get(numKey);
      if (hit) return hit;
      const evaluated = substrate.evaluateDropletWetting(qVol / 100, {
        activeConcurrencyRatio,
        interRowLagMs: qLag / 100,
      });
      wettingNumCache.set(numKey, evaluated);
      return evaluated;
    }
    const strKey = `${qVol}|${qLag}`;
    const hit = wettingStrCache.get(strKey);
    if (hit) return hit;
    const evaluated = substrate.evaluateDropletWetting(qVol / 100, {
      activeConcurrencyRatio,
      interRowLagMs: qLag / 100,
    });
    wettingStrCache.set(strKey, evaluated);
    return evaluated;
  };

  const computeAlongScanDriftMm = (
    dirSign: 1 | -1,
    localScanSpeedMmS: number,
    netAeroLagUm: number
  ): number =>
    dirSign *
      ((localScanSpeedMmS *
        (triggerSync.electronicTriggerDelayUs +
          (abcComp ? triggerSync.meanPhaseDelayUs : 0))) /
        1e6 +
        netAeroLagUm / 1000) -
    (controls.ballisticFeedforward
      ? dirSign * triggerSync.feedforwardFlightOffsetMm
      : 0);

  const emitLandedDropPair = (params: {
    nozzleIdx: number;
    noz: NozzleChannelState;
    r: number;
    c: number;
    passIndex: number;
    direction: '+X' | '-X';
    dirSign: 1 | -1;
    nominalXMm: number;
    nominalYMm: number;
    fireDpd: number;
  }): void => {
    const {
      nozzleIdx,
      noz,
      r,
      c,
      passIndex: p,
      direction,
      dirSign,
      nominalXMm,
      nominalYMm,
      fireDpd,
    } = params;

    const { yawXShiftUm, yawYShiftUm } = stageWindow.projectNozzleYawOffset(
      noz.row,
      nominalYMm
    );
    const totalAbcRowShiftUm =
      triggerSync.computeAlongScanTriggerShiftUm(noz.phase, noz.row, dirSign) +
      yawXShiftUm;
    const rowLagMs =
      !singleRowMode && rows > 1 && noz.row > 0
        ? noz.row * interRowArrivalLagMs
        : 0;

    const isFirstDropAfterStandby =
      Math.abs(nominalXMm - -dirSign * dieHalfX) < 0.34;
    if (isFirstDropAfterStandby && noz.isMisfire) return;

    const ladderEntry = scale1.dpdLadder[Math.min(maxLadderIdx, fireDpd - 1)];
    const jitterFactor =
      scale1.isJetting && scale1.thresholdJitterCvPct < 50
        ? clamp(
            1 +
              (deterministicHash(dotId, 71) - 0.5) *
                2 *
                (scale1.thresholdJitterCvPct / 100),
            0.35,
            1.65
          )
        : 1.0;
    const effVolPl = ladderEntry.volumePl * noz.channelVolumeFactor * jitterFactor;
    const effVelMS =
      ladderEntry.velocityMS *
      noz.steadyVelocityFactor *
      (isFirstDropAfterStandby ? noz.latencyVelocityFactor : 1.0);

    if (effVolPl <= 0.05 || effVelMS <= 0.2) return;

    const inTrench = isInsideDeepTrench(nominalXMm, nominalYMm);
    const localGapMm = localStandoffGapMm(nominalXMm, nominalYMm);
    const localScanSpeedMmS = stageWindow.trajectory.speedAtXMm(nominalXMm);
    const satFrac = ladderEntry.hasSatellite
      ? clamp(ladderEntry.satShare, 0, 0.45)
      : 0;
    const mainVolPl = effVolPl * (1 - satFrac);

    const flight = integrateBallisticsCached(
      mainVolPl,
      effVelMS,
      localGapMm,
      localScanSpeedMmS,
      noz.wallDeflectionDeg
    );
    const driftMm = computeAlongScanDriftMm(
      dirSign,
      localScanSpeedMmS,
      flight.netAeroLagUm
    );
    const actualXMm = nominalXMm + driftMm + totalAbcRowShiftUm / 1000;
    const actualYMm =
      nominalYMm + (flight.lateralYShiftUm + yawYShiftUm) / 1000;

    const dotWetting = evaluateWettingCached(mainVolPl, rowLagMs);
    const footUm = dotWetting.wetFootprintRadiusUm;

    const errUm =
      Math.hypot(actualXMm - nominalXMm, actualYMm - nominalYMm) * 1000;
    sqErrSumUm2 += errUm * errUm;
    errCount += 1;

    const overhangUm = computeKeepoutOverhangUm(actualXMm, actualYMm, footUm);
    const inKeep = overhangUm > 0.5;
    if (inKeep) {
      keepoutViolationCount += 1;
      if (overhangUm > maxKeepoutOverhangUm) maxKeepoutOverhangUm = overhangUm;
    }

    rawDots.push({
      id: dotId++,
      nozzleIndex: nozzleIdx,
      phase: noz.phase,
      row: noz.row,
      abcShiftUm: totalAbcRowShiftUm + driftMm * 1000,
      yawYShiftUm,
      xMm: actualXMm,
      yMm: actualYMm,
      nominalXMm,
      nominalYMm,
      footprintRadiusUm: footUm,
      dryRadiusUm: dotWetting.dryFootprintRadiusUm,
      dryThicknessNm: dotWetting.dryFilmThicknessNm,
      volumePl: mainVolPl,
      dryVolumePl: dotWetting.dryVolumePl,
      dpd: fireDpd,
      passIndex: p,
      direction,
      zone: inKeep ? 'keepout_spill' : inTrench ? 'deep_trench' : 'shallow_mesa',
      isSatellite: false,
      inKeepout: inKeep,
      standoffGapMm: localGapMm,
      flightTimeUs: flight.flightTimeUs,
    });

    const yBinIdx = clamp(
      Math.floor(((actualYMm + fieldHalfY) / (2 * fieldHalfY)) * yBins.length),
      0,
      yBins.length - 1
    );
    yBins[yBinIdx] += mainVolPl;

    const siteKey = r * 10000 + c;
    if (swathPlan.patternSource === 'synthetic') {
      if (trenchSiteDoseMap.has(siteKey)) {
        trenchSiteDoseMap.set(siteKey, (trenchSiteDoseMap.get(siteKey) ?? 0) + mainVolPl);
        sumFootTrenchUm += footUm;
        countFootTrench += 1;
      } else if (mesaSiteDoseMap.has(siteKey)) {
        mesaSiteDoseMap.set(siteKey, (mesaSiteDoseMap.get(siteKey) ?? 0) + mainVolPl);
        sumFootMesaUm += footUm;
        countFootMesa += 1;
      }
    } else {
      const targetMap = inTrench ? trenchSiteDoseMap : mesaSiteDoseMap;
      targetMap.set(siteKey, (targetMap.get(siteKey) ?? 0) + mainVolPl);
    }

    if (ladderEntry.hasSatellite && effVolPl * satFrac > 0.04) {
      const sVol = effVolPl * satFrac;
      const satFlight = integrateBallisticsCached(
        sVol,
        effVelMS * 0.55,
        localGapMm,
        localScanSpeedMmS,
        noz.wallDeflectionDeg * 1.35
      );
      const satDriftMm = computeAlongScanDriftMm(
        dirSign,
        localScanSpeedMmS,
        satFlight.netAeroLagUm
      );
      const satX = nominalXMm + satDriftMm + totalAbcRowShiftUm / 1000;
      const satY =
        nominalYMm + (satFlight.lateralYShiftUm + yawYShiftUm) / 1000;
      const satWetting = evaluateWettingCached(sVol, rowLagMs);
      const satOverhangUm = computeKeepoutOverhangUm(
        satX,
        satY,
        satWetting.wetFootprintRadiusUm
      );
      const satInKeep = satOverhangUm > 0.5;
      if (satInKeep) {
        keepoutViolationCount += 1;
        if (satOverhangUm > maxKeepoutOverhangUm) {
          maxKeepoutOverhangUm = satOverhangUm;
        }
      }

      satelliteArtifactCount += 1;
      rawDots.push({
        id: dotId++,
        nozzleIndex: nozzleIdx,
        phase: noz.phase,
        row: noz.row,
        abcShiftUm: totalAbcRowShiftUm + satDriftMm * 1000,
        yawYShiftUm,
        xMm: satX,
        yMm: satY,
        nominalXMm,
        nominalYMm,
        footprintRadiusUm: satWetting.wetFootprintRadiusUm,
        dryRadiusUm: satWetting.dryFootprintRadiusUm,
        dryThicknessNm: satWetting.dryFilmThicknessNm,
        volumePl: sVol,
        dryVolumePl: satWetting.dryVolumePl,
        dpd: fireDpd,
        passIndex: p,
        direction,
        zone: satInKeep
          ? 'keepout_spill'
          : inTrench
            ? 'deep_trench'
            : 'shallow_mesa',
        isSatellite: true,
        inKeepout: satInKeep,
        standoffGapMm: localGapMm,
        flightTimeUs: satFlight.flightTimeUs,
      });
    }
  };

  if (swathPlan.patternSource === 'imported_job') {
    const events = swathPlan.importedJobEvents ?? [];
    for (const ev of events) {
      if (ev.dpd <= 0) continue;
      const nozzleIdx = clamp(
        Math.round(ev.nozzleIndex),
        0,
        preset.geometry.nozzle_count - 1
      );
      const noz = scale2.nozzles[nozzleIdx];
      if (!noz || !noz.isEnabledForPattern || noz.faultType === 'dead' || !scale1.isJetting) {
        continue;
      }

      const nominalXMm = columnTickToNominalXMm(
        ev.columnTick,
        dieHalfX,
        triggerSync.encoderGridStepUm
      );
      const nominalYMm =
        nozzleIndexToNominalYMm(nozzleIdx, preset.geometry.nozzle_count, pitchMm) +
        ev.ySubpixelShiftUm / 1000;
      const dirSign: 1 | -1 = ev.direction === '-X' ? -1 : 1;

      emitLandedDropPair({
        nozzleIdx,
        noz,
        r: nozzleIdx,
        c: ev.columnTick,
        passIndex: ev.passIndex,
        direction: ev.direction,
        dirSign,
        nominalXMm,
        nominalYMm,
        fireDpd: ev.dpd,
      });
    }
  } else {
    for (const passDesc of swathPlan.passes) {
      const {
        passIndex: p,
        logicalPass,
        rowInterleaveSubPass,
        direction,
        dirSign,
        subpixelShiftUm,
        xShiftPassMm,
      } = passDesc;

      for (let r = 0; r < nRows; r += 1) {
        if (singleRowMode && r % rows !== rowInterleaveSubPass) continue;

        const nozzleIdx = swathPlan.resolveNozzleIndexForRow(r, passDesc);
        const noz = scale2.nozzles[nozzleIdx];
        if (!noz || !noz.isEnabledForPattern || noz.faultType === 'dead' || !scale1.isJetting) {
          continue;
        }

        let nominalYMm = swathPlan.resolveNominalYMm
          ? swathPlan.resolveNominalYMm(r, subpixelShiftUm)
          : -fieldHalfY + r * pitchMm + subpixelShiftUm / 1000;
        if (!controls.moireFreeStepping) {
          nominalYMm = Math.round(nominalYMm / 0.025) * 0.025;
        }
        if (!swathPlan.bmpSummary && Math.abs(nominalYMm) > fieldHalfY) continue;
        if (swathPlan.bmpSummary && Math.abs(nominalYMm) > fieldHalfY * 1.45) continue;

        for (let c = 0; c < nCols; c += 1) {
          const nominalXMm = swathPlan.resolveNominalXMm
            ? swathPlan.resolveNominalXMm(c, xShiftPassMm)
            : -fieldHalfX + c * colSpacingMm + xShiftPassMm;
          if (!swathPlan.bmpSummary) {
            if (Math.abs(nominalXMm) > fieldHalfX - 0.05) continue;
            if (isInsideKeepoutNominal(nominalXMm, nominalYMm)) continue;
          } else if (Math.abs(nominalXMm) > fieldHalfX * 1.45) {
            continue;
          }

          const inTrench = isInsideDeepTrench(nominalXMm, nominalYMm);
          const fireDpd = swathPlan.decideFireDpd(
            logicalPass,
            r,
            c,
            inTrench,
            distanceToKeepoutBorderUm(nominalXMm, nominalYMm)
          );
          if (fireDpd <= 0) continue;

          emitLandedDropPair({
            nozzleIdx,
            noz,
            r,
            c,
            passIndex: p,
            direction,
            dirSign,
            nominalXMm,
            nominalYMm,
            fireDpd,
          });
        }
      }
    }
  }

  let dots = rawDots;
  let splashCoalescedCount = 0;
  if (scale1.regime === 'splash_atomization') {
    const splashMerge = mergeOverdriveSplashClusters(
      rawDots,
      nominalFootprintUm,
      pitchUm,
      substrate,
      activeConcurrencyRatio,
      interRowArrivalLagMs,
      singleRowMode,
      rows
    );
    dots = splashMerge.mergedDots;
    splashCoalescedCount = splashMerge.splashCoalescedCount;
    if (splashMerge.addedOverhangPeakUm > maxKeepoutOverhangUm) {
      maxKeepoutOverhangUm = splashMerge.addedOverhangPeakUm;
    }
    keepoutViolationCount += splashMerge.addedKeepoutViolations;
  }

  let binMean = 0;
  for (let i = 0; i < yBins.length; i += 1) binMean += yBins[i];
  binMean /= Math.max(1, yBins.length);
  let binVar = 0;
  for (let i = 0; i < yBins.length; i += 1) binVar += Math.pow(yBins[i] - binMean, 2);
  const rawMoireCv =
    binMean > 0 ? (Math.sqrt(binVar / yBins.length) / binMean) * 100 : 0;
  const yawMoirePenalty = yawYsplitUm * 0.55;
  const moireContrastPct = controls.moireFreeStepping
    ? clamp(rawMoireCv * 0.28 + yawMoirePenalty, 1.1, 35.0)
    : clamp(rawMoireCv * 0.85 + 14.5 + yawMoirePenalty, 15.0, 45.0);

  const pitchBeatProxyPct = controls.moireFreeStepping
    ? 0
    : clamp(rawMoireCv * 0.25, 0, 8.0);
  const jitterPerPassCv =
    scale1.isJetting && scale1.thresholdJitterCvPct < 50
      ? scale1.thresholdJitterCvPct / Math.sqrt(Math.max(1, passCount))
      : 0;
  const colSpacingUm = colSpacingMm * 1000;
  const meanFootTrenchUm =
    countFootTrench > 0 ? sumFootTrenchUm / countFootTrench : nominalFootprintUm;
  const meanFootMesaUm =
    countFootMesa > 0 ? sumFootMesaUm / countFootMesa : nominalFootprintUm;
  const wYTrench = clamp((meanFootTrenchUm / (0.5 * pitchUm) - 0.5) * 0.45, 0, 0.5);
  const wXTrench = clamp((meanFootTrenchUm / (0.5 * colSpacingUm) - 0.5) * 0.45, 0, 0.5);
  const wYMesa = clamp((meanFootMesaUm / (0.5 * pitchUm) - 0.5) * 0.45, 0, 0.5);
  const wXMesa = clamp((meanFootMesaUm / (0.5 * colSpacingUm) - 0.5) * 0.45, 0, 0.5);
  const smoothSyntheticLattice = swathPlan.patternSource === 'synthetic';

  const bowShiftPeakUm = Math.abs(
    bowBallistics.netAeroLagUm - nomBallistics.netAeroLagUm
  );
  const uncompZipperUm =
    2 *
    ((controls.scanSpeedMmS * triggerSync.electronicTriggerDelayUs) / 1000 +
      nomBallistics.netAeroLagUm);

  const aeroDecelPct =
    scale1.initialVelocityMS > 0.1
      ? clamp(
          ((scale1.initialVelocityMS - nomBallistics.impactVelocityMS) /
            scale1.initialVelocityMS) *
            100,
          0,
          95
        )
      : 0;

  const COV_N = 64;
  const covMask = new Uint8Array(COV_N * COV_N);
  let coveredCells = 0;
  const dieW = Math.max(0.1, 2 * dieHalfX);
  const dieH = Math.max(0.1, 2 * substrate.dieHalfY);

  const passStatsMap = new Map<
    number,
    {
      dropCount: number;
      activeNozzleMin: number;
      activeNozzleMax: number;
      dotsInPass: LandedDropletPoint[];
    }
  >();
  for (const passDesc of swathPlan.passes) {
    passStatsMap.set(passDesc.passIndex, {
      dropCount: 0,
      activeNozzleMin: Infinity,
      activeNozzleMax: -Infinity,
      dotsInPass: [],
    });
  }
  for (const d of dots) {
    const st = passStatsMap.get(d.passIndex);
    if (!st) continue;
    st.dropCount += 1;
    if (d.nozzleIndex < st.activeNozzleMin) st.activeNozzleMin = d.nozzleIndex;
    if (d.nozzleIndex > st.activeNozzleMax) st.activeNozzleMax = d.nozzleIndex;
    st.dotsInPass.push(d);
  }

  const passSummaries: PassBallisticsSummary[] = swathPlan.passes.map((passDesc) => {
    const st = passStatsMap.get(passDesc.passIndex)!;
    for (const d of st.dotsInPass) {
      const rMm = Math.max(0.005, d.footprintRadiusUm / 1000);
      if (
        d.xMm + rMm >= -dieHalfX &&
        d.xMm - rMm <= dieHalfX &&
        d.yMm + rMm >= -substrate.dieHalfY &&
        d.yMm - rMm <= substrate.dieHalfY
      ) {
        const gx0 = clamp(
          Math.floor(((d.xMm - rMm + dieHalfX) / dieW) * COV_N),
          0,
          COV_N - 1
        );
        const gx1 = clamp(
          Math.floor(((d.xMm + rMm + dieHalfX) / dieW) * COV_N),
          0,
          COV_N - 1
        );
        const gy0 = clamp(
          Math.floor(((d.yMm - rMm + substrate.dieHalfY) / dieH) * COV_N),
          0,
          COV_N - 1
        );
        const gy1 = clamp(
          Math.floor(((d.yMm + rMm + substrate.dieHalfY) / dieH) * COV_N),
          0,
          COV_N - 1
        );
        for (let gy = gy0; gy <= gy1; gy += 1) {
          const rowOff = gy * COV_N;
          for (let gx = gx0; gx <= gx1; gx += 1) {
            if (covMask[rowOff + gx] === 0) {
              covMask[rowOff + gx] = 1;
              coveredCells += 1;
            }
          }
        }
      }
    }
    return {
      passIndex: passDesc.passIndex,
      direction: passDesc.direction,
      dropCount: st.dropCount,
      activeNozzleMin: st.dropCount > 0 ? st.activeNozzleMin : 0,
      activeNozzleMax: st.dropCount > 0 ? st.activeNozzleMax : 0,
      cumulativeCoveragePct: Number(((coveredCells / (COV_N * COV_N)) * 100).toFixed(3)),
    };
  });

  return {
    mainDropDiameterUm: nomBallistics.diameterUm,
    satelliteDiameterUm: satBallistics?.diameterUm ?? 0,
    nominalFlightTimeUs: nomBallistics.flightTimeUs,
    impactVelocityMS: nomBallistics.impactVelocityMS,
    aerodynamicDecelPct: aeroDecelPct,
    couetteDriftUm: nomBallistics.couetteEntrainmentUm,
    netAeroLagUm: nomBallistics.netAeroLagUm,
    bowInducedShiftPeakUm: bowShiftPeakUm,
    abcPhaseSpreadUm: triggerSync.abcPhaseSpreadUm,
    rowRegistrationShiftUm,
    interRowVelocityCombUm,
    yawYsplitUm,
    oddEvenPitchPairUm,
    interRowCoalescenceRisk,
    swathXTiltPeakUm,
    zipperPhaseErrorUm:
      (controls.ballisticFeedforward ? bowShiftPeakUm * 0.45 : uncompZipperUm) +
      (abcComp ? 0 : triggerSync.abcPhaseSpreadUm * 0.5) +
      interRowVelocityCombUm,
    footprintRadiusUm: nominalFootprintUm,
    wetFootprintRadiusUm: nomWetting.wetFootprintRadiusUm,
    dryFootprintRadiusUm: nomWetting.dryFootprintRadiusUm,
    dryFilmThicknessNm: nomWetting.dryFilmThicknessNm,
    evaporationLossPct: nomWetting.evaporationLossPct,
    interRowPinningAsymmetryPct,
    splashCoalescedCount,
    landingRmsErrorUm: errCount > 0 ? Math.sqrt(sqErrSumUm2 / errCount) : 0,
    keepoutOverhangUm: maxKeepoutOverhangUm,
    keepoutViolationCount,
    satelliteArtifactCount,
    moireContrastPct,
    trenchCoverageCvPct: computeZoneUniformityCvPct(
      trenchSiteDoseMap,
      wYTrench,
      wXTrench,
      smoothSyntheticLattice,
      jitterPerPassCv,
      pitchBeatProxyPct,
      yawYsplitUm
    ),
    mesaCoverageCvPct: computeZoneUniformityCvPct(
      mesaSiteDoseMap,
      wYMesa,
      wXMesa,
      smoothSyntheticLattice,
      jitterPerPassCv,
      pitchBeatProxyPct,
      yawYsplitUm
    ),
    passCount,
    fieldCycleTimeS: stageWindow.fieldCycleTimeS,
    passSummaries,
    dots,
  };
}
