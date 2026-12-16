import type {
  LandedDropletPoint,
  SubstrateFieldGeometry,
} from '../../contracts/index.ts';

export interface SplashMergeResult {
  mergedDots: LandedDropletPoint[];
  splashCoalescedCount: number;
  addedOverhangPeakUm: number;
  addedKeepoutViolations: number;
}

/**
 * O(N) spatial-hash overdrive splash coalescence (`splash_atomization` regime).
 * Merges nearby primary impacting droplets bridged by transient splash crowns while
 * conserving liquid mass and recomputing dry-film metrics via the Substrate domain.
 */
export function mergeOverdriveSplashClusters(
  dots: LandedDropletPoint[],
  nominalFootprintUm: number,
  pitchUm: number,
  substrate: SubstrateFieldGeometry,
  activeConcurrencyRatio: number,
  interRowArrivalLagMs: number,
  singleRowMode: boolean,
  rows: number
): SplashMergeResult {
  if (dots.length < 2) {
    return {
      mergedDots: dots,
      splashCoalescedCount: 0,
      addedOverhangPeakUm: 0,
      addedKeepoutViolations: 0,
    };
  }

  const mergeRadiusUm = Math.max(2.35 * nominalFootprintUm, pitchUm * 1.15);
  const mergeRadiusMm = mergeRadiusUm / 1000;
  const mergeRadiusMm2 = mergeRadiusMm * mergeRadiusMm;
  const cellSizeMm = Math.max(0.02, mergeRadiusMm);

  const grid = new Map<string, number[]>();
  for (let idx = 0; idx < dots.length; idx += 1) {
    const d = dots[idx];
    if (d.isSatellite) continue;
    const key = `${Math.floor(d.xMm / cellSizeMm)}:${Math.floor(d.yMm / cellSizeMm)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(idx);
    else grid.set(key, [idx]);
  }

  const consumed = new Uint8Array(dots.length);
  const mergedDots: LandedDropletPoint[] = [];
  let splashCoalescedCount = 0;
  let addedOverhangPeakUm = 0;
  let addedKeepoutViolations = 0;
  let nextId = 0;

  for (let i = 0; i < dots.length; i += 1) {
    const seed = dots[i];
    if (consumed[i]) continue;
    if (seed.isSatellite) {
      mergedDots.push({ ...seed, id: nextId++ });
      continue;
    }

    const gx = Math.floor(seed.xMm / cellSizeMm);
    const gy = Math.floor(seed.yMm / cellSizeMm);
    const clusterIndices: number[] = [i];
    consumed[i] = 1;

    for (let dx = -1; dx <= 1 && clusterIndices.length < 3; dx += 1) {
      for (let dy = -1; dy <= 1 && clusterIndices.length < 3; dy += 1) {
        const bucket = grid.get(`${gx + dx}:${gy + dy}`);
        if (!bucket) continue;
        for (let b = 0; b < bucket.length && clusterIndices.length < 3; b += 1) {
          const candIdx = bucket[b];
          if (consumed[candIdx]) continue;
          const cand = dots[candIdx];
          if (cand.isSatellite) continue;
          const ddx = cand.xMm - seed.xMm;
          const ddy = cand.yMm - seed.yMm;
          if (ddx * ddx + ddy * ddy <= mergeRadiusMm2) {
            consumed[candIdx] = 1;
            clusterIndices.push(candIdx);
          }
        }
      }
    }

    if (clusterIndices.length === 1) {
      mergedDots.push({ ...seed, id: nextId++ });
      continue;
    }

    let sumVolPl = 0;
    let weightedXMm = 0;
    let weightedYMm = 0;
    let maxRow = seed.row;
    let hadKeepoutBefore = false;

    for (const cIdx of clusterIndices) {
      const member = dots[cIdx];
      sumVolPl += member.volumePl;
      weightedXMm += member.xMm * member.volumePl;
      weightedYMm += member.yMm * member.volumePl;
      if (member.row > maxRow) maxRow = member.row;
      if (member.inKeepout) hadKeepoutBefore = true;
    }

    const cxMm = weightedXMm / Math.max(1e-6, sumVolPl);
    const cyMm = weightedYMm / Math.max(1e-6, sumVolPl);
    const rowLagMs = !singleRowMode && rows > 1 && maxRow > 0 ? interRowArrivalLagMs : 0;
    const clusterWetting = substrate.evaluateDropletWetting(sumVolPl, {
      activeConcurrencyRatio,
      interRowLagMs: rowLagMs,
    });

    const overhangUm = substrate.computeKeepoutOverhangUm(
      cxMm,
      cyMm,
      clusterWetting.wetFootprintRadiusUm
    );
    const inKeepout = overhangUm > 0.5;
    if (inKeepout) {
      if (overhangUm > addedOverhangPeakUm) addedOverhangPeakUm = overhangUm;
      if (!hadKeepoutBefore) addedKeepoutViolations += 1;
    }

    splashCoalescedCount += 1;
    mergedDots.push({
      ...seed,
      id: nextId++,
      xMm: cxMm,
      yMm: cyMm,
      volumePl: sumVolPl,
      dryVolumePl: clusterWetting.dryVolumePl,
      footprintRadiusUm: clusterWetting.wetFootprintRadiusUm,
      dryRadiusUm: clusterWetting.dryFootprintRadiusUm,
      dryThicknessNm: clusterWetting.dryFilmThicknessNm,
      isSplashCoalesced: true,
      inKeepout,
      zone: inKeepout
        ? 'keepout_spill'
        : substrate.isInsideDeepTrench(cxMm, cyMm)
          ? 'deep_trench'
          : 'shallow_mesa',
    });
  }

  return {
    mergedDots,
    splashCoalescedCount,
    addedOverhangPeakUm,
    addedKeepoutViolations,
  };
}
