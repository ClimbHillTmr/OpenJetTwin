import type {
  BmpPolarityMode,
  BmpSimulationConfig,
  BmpSimulationSummary,
  ExactBmpRoiFiringSite,
  ParsedBmpRaster,
  PlannedPassDescriptor,
  PrintheadPreset,
  SubstrateFieldGeometry,
  SwathPlanSpec,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  clamp,
  GOLDEN_RATIO_CONJUGATE,
  maxDpdForBpp,
  resolveEncoderAndTdmTiming,
  resolvePaletteDpd,
} from '../sharedPrimitives.ts';

/** Target upper bound on active simulated droplets per snapshot to preserve 60 FPS Web3D rendering. */
const MAX_REALTIME_BMP_DOTS = 3400;

export function resolveEffectiveBmpPolarity(
  raster: ParsedBmpRaster,
  mode: BmpPolarityMode
): Exclude<BmpPolarityMode, 'auto'> {
  if (mode !== 'auto') return mode;
  if (raster.hasColorTable && raster.bitDepth <= 4 && raster.maxRawIndex <= 6) {
    return raster.paletteZeroIsLight ? 'direct_index' : 'bright_is_ink';
  }
  return raster.paletteZeroIsLight ? 'dark_is_ink' : 'bright_is_ink';
}

/**
 * Maps a single raw BMP pixel at raw coordinates (rx, ry) to an integer pulses-per-drop level [0 .. maxAllowedDpd].
 */
export function mapBmpPixelToDpd(
  raster: ParsedBmpRaster,
  rawX: number,
  rawY: number,
  resolvedPolarity: Exclude<BmpPolarityMode, 'auto'>,
  maxAllowedDpd: number
): number {
  const offset = rawY * raster.width + rawX;
  if (resolvedPolarity === 'direct_index') {
    const code = raster.rawIndices[offset] ?? 0;
    if (code <= 0) return 0;
    if (raster.maxRawIndex <= maxAllowedDpd) {
      return Math.min(maxAllowedDpd, code);
    }
    return clamp(
      Math.round((code / Math.max(1, raster.maxRawIndex)) * maxAllowedDpd),
      1,
      maxAllowedDpd
    );
  }

  const lum = raster.luminance[offset] ?? 255;
  const inkStrength =
    resolvedPolarity === 'dark_is_ink' ? (255 - lum) / 255 : lum / 255;
  if (inkStrength < 0.08) return 0;
  return clamp(Math.ceil(inkStrength * maxAllowedDpd), 1, maxAllowedDpd);
}

/**
 * Compiles an active `.bmp` raster into a multi-pass `SwathPlanSpec`, computing exact full-raster
 * nozzle load distributions for Domain 05B (1D Poisson manifold droop), an adaptive-stride
 * macro firing schedule for Domain 06 (60 FPS 3D droplet ballistics), and an exact 1:1
 * full-resolution pixel extractor for Stage 3 micro-ROI thin-film leveling on physical-pitch BMPs.
 */
export function compileBmpSwathPassPlan(
  bmpConfig: BmpSimulationConfig,
  preset: PrintheadPreset,
  controls: TwinControlState,
  imperialPitchUm: number,
  substrate: Pick<
    SubstrateFieldGeometry,
    'fieldHalfX' | 'fieldHalfY' | 'dieHalfX' | 'dieHalfY'
  >
): SwathPlanSpec {
  const { raster, companionPassRasters, polarity, transposeXY, scalingMode } = bmpConfig;
  const extraRasters = companionPassRasters ?? [];
  for (let i = 0; i < extraRasters.length; i += 1) {
    const comp = extraRasters[i];
    if (comp.width !== raster.width || comp.height !== raster.height) {
      throw new RangeError(
        `companionPassRasters[${i}] dimensions (${comp.width}x${comp.height}) do not match primary raster (${raster.width}x${raster.height})`
      );
    }
    if ((comp.bitDepth === 1) !== (raster.bitDepth === 1)) {
      throw new RangeError(
        `companionPassRasters[${i}] bitDepth (${comp.bitDepth}-bit) is incompatible with primary raster (${raster.bitDepth}-bit)`
      );
    }
  }
  const passRasters: readonly ParsedBmpRaster[] =
    extraRasters.length > 0 ? [raster, ...extraRasters] : [raster];
  const hasExplicitPassMasks = passRasters.length > 1;

  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';

  const paletteDpd = resolvePaletteDpd(controls.bppMode, preset.waveform.palette_dpd);
  const hwMaxDpd = maxDpdForBpp(controls.bppMode, paletteDpd);
  // A 1-bit binary mask encodes {0, 1} single-drop firing events (never multi-drop stacks per pixel)
  const quantMaxLevels =
    raster.bitDepth === 1
      ? 1
      : controls.strategy === 'fine_multipass'
        ? 4
        : Math.max(1, Math.min(controls.dpd, hwMaxDpd));
  const resolvedPolarity = resolveEffectiveBmpPolarity(raster, polarity);

  const effectiveCols = transposeXY ? raster.height : raster.width;
  const effectiveRows = transposeXY ? raster.width : raster.height;

  const getPixelDpdForRaster = (
    targetRaster: ParsedBmpRaster,
    targetPolarity: Exclude<BmpPolarityMode, 'auto'>,
    effCol: number,
    effRow: number
  ): number => {
    const cx = clamp(effCol, 0, effectiveCols - 1);
    const invRow = clamp(effectiveRows - 1 - effRow, 0, effectiveRows - 1);
    const rawX = transposeXY ? invRow : cx;
    const rawY = transposeXY ? cx : invRow;
    const maxLevels = targetRaster.bitDepth === 1 ? 1 : quantMaxLevels;
    return mapBmpPixelToDpd(targetRaster, rawX, rawY, targetPolarity, maxLevels);
  };

  // 1. Full-resolution scan across all active pass masks for exact histogram, coverage, and per-row ink load
  const totalPixels = effectiveCols * effectiveRows;
  let nonzeroPixels = 0;
  const dpdHistogram: [number, number, number, number, number, number, number] = [
    0, 0, 0, 0, 0, 0, 0,
  ];
  const rowActiveCounts = new Float64Array(effectiveRows);
  const rowDpdSums = new Float64Array(effectiveRows);
  let maxColActive = 0;

  const passDpdGrids: Uint8Array[] = [];
  for (let mIdx = 0; mIdx < passRasters.length; mIdx += 1) {
    const pRaster = passRasters[mIdx];
    const pPol = resolveEffectiveBmpPolarity(pRaster, polarity);
    const grid = new Uint8Array(totalPixels);
    const colActiveCounts = new Uint32Array(effectiveCols);
    for (let er = 0; er < effectiveRows; er += 1) {
      const base = er * effectiveCols;
      for (let ec = 0; ec < effectiveCols; ec += 1) {
        const d = getPixelDpdForRaster(pRaster, pPol, ec, er);
        grid[base + ec] = d;
        // Count every pixel across every pass mask consistently so sum(dpdHistogram) === totalPixels * passRasters.length
        dpdHistogram[clamp(d, 0, 6)] += 1;
        if (d > 0) {
          nonzeroPixels += 1;
          rowActiveCounts[er] += 1 / passRasters.length;
          rowDpdSums[er] += d / passRasters.length;
          colActiveCounts[ec] += 1;
        }
      }
    }
    for (let ec = 0; ec < effectiveCols; ec += 1) {
      if (colActiveCounts[ec] > maxColActive) maxColActive = colActiveCounts[ec];
    }
    passDpdGrids.push(grid);
  }
  const dpdGrid = passDpdGrids[0];
  const inkCoveragePct =
    totalPixels > 0 ? (nonzeroPixels / (totalPixels * passRasters.length)) * 100 : 0;
  const peakColumnConcurrencyPct =
    effectiveRows > 0 ? (maxColActive / effectiveRows) * 100 : 0;

  // 2. Adaptive sampling stride so multi-megapixel BMPs stay >= 60 FPS in Web3D
  const basePassCount = hasExplicitPassMasks
    ? passRasters.length
    : controls.passCountOverride !== undefined
      ? controls.passCountOverride
      : raster.bitDepth === 1 && scalingMode === 'physical_pitch'
        ? 1
        : controls.strategy === 'fine_multipass'
          ? 4
          : controls.strategy === 'fast_singlepass'
            ? 1
            : controls.strategy === 'hybrid_edge_lock'
              ? 2
              : 1;
  const passCount = singleRowMode ? basePassCount * rows : basePassCount;

  const estDotsMultiplier =
    controls.strategy === 'fine_multipass' && quantMaxLevels > 1 ? 1.8 : 1.15;
  const rawEstDots = Math.max(1, nonzeroPixels * estDotsMultiplier);
  const linearDownsample =
    rawEstDots > MAX_REALTIME_BMP_DOTS
      ? Math.ceil(Math.sqrt(rawEstDots / MAX_REALTIME_BMP_DOTS))
      : 1;

  const strideX = Math.max(1, linearDownsample);
  const strideY = Math.max(1, linearDownsample);
  const nCols = Math.max(1, Math.ceil(effectiveCols / strideX));
  const nRows = Math.max(1, Math.ceil(effectiveRows / strideY));

  // 3. Spatial mapping: `fit_active_zone` vs `physical_pitch` (1:1 encoderGridStep x nozzlePitch)
  const { encoderGridStepUm } = resolveEncoderAndTdmTiming(preset, controls);
  const pitchMm = imperialPitchUm / 1000;
  const encoderStepMm = encoderGridStepUm / 1000;

  let physicalSpanXMm: number;
  let physicalSpanYMm: number;
  if (scalingMode === 'physical_pitch') {
    physicalSpanXMm = Math.max(encoderStepMm, effectiveCols * encoderStepMm);
    physicalSpanYMm = Math.max(pitchMm, effectiveRows * pitchMm);
  } else {
    const maxW = 2 * substrate.dieHalfX * 0.96;
    const maxH = 2 * substrate.dieHalfY * 0.96;
    const imgAspect = effectiveCols / Math.max(1, effectiveRows);
    const dieAspect = maxW / Math.max(0.1, maxH);
    if (imgAspect >= dieAspect) {
      physicalSpanXMm = maxW;
      physicalSpanYMm = maxW / Math.max(0.05, imgAspect);
    } else {
      physicalSpanYMm = maxH;
      physicalSpanXMm = maxH * imgAspect;
    }
  }

  const colSpacingMm = physicalSpanXMm / Math.max(1, nCols);
  const rowPitchMm = physicalSpanYMm / Math.max(1, nRows);
  const xOriginMm = -0.5 * physicalSpanXMm + 0.5 * colSpacingMm;
  const yOriginMm = -0.5 * physicalSpanYMm + 0.5 * rowPitchMm;

  // 4. Project BMP row duty profile onto physical printhead nozzles for 1D Poisson manifold solver
  const nNozzles = Math.max(1, preset.geometry.nozzle_count);
  const centerNozzleIdx = Math.floor(nNozzles * 0.5);
  const perNozzleDutyOverride = new Float64Array(nNozzles);
  const perNozzleRepDpdOverride = new Uint8Array(nNozzles);
  const outerMarginFrac = clamp(0.11 + controls.dryZoneSpanMm * 0.012, 0.1, 0.22);
  const activeSwathSpan =
    scalingMode === 'fit_active_zone'
      ? Math.max(16, Math.round(nNozzles * (1 - 2 * outerMarginFrac)))
      : Math.min(
          nNozzles,
          Math.max(16, Math.round(physicalSpanYMm / Math.max(1e-4, pitchMm)))
        );
  const startNoz = clamp(
    centerNozzleIdx - Math.floor(activeSwathSpan * 0.5),
    0,
    nNozzles - 1
  );
  const actualSpan = Math.max(1, Math.min(activeSwathSpan, nNozzles - startNoz));
  const erLoOfJ = new Int32Array(actualSpan);
  const erHiOfJ = new Int32Array(actualSpan);

  for (let j = 0; j < actualSpan; j += 1) {
    const nozIdx = startNoz + j;
    const erLo = clamp(
      Math.floor((j / actualSpan) * effectiveRows),
      0,
      effectiveRows - 1
    );
    const erHi = clamp(
      Math.max(erLo + 1, Math.floor(((j + 1) / actualSpan) * effectiveRows)),
      erLo + 1,
      effectiveRows
    );
    erLoOfJ[j] = erLo;
    erHiOfJ[j] = erHi;

    let activeSum = 0;
    let dpdSum = 0;
    for (let er = erLo; er < erHi; er += 1) {
      activeSum += rowActiveCounts[er];
      dpdSum += rowDpdSums[er];
    }
    const rowSpanCount = erHi - erLo;
    const duty =
      effectiveCols > 0 ? activeSum / (effectiveCols * rowSpanCount) : 0;
    perNozzleDutyOverride[nozIdx] = duty;
    perNozzleRepDpdOverride[nozIdx] =
      activeSum > 0
        ? clamp(
            Math.round(
              controls.strategy === 'fine_multipass' ? 1 : dpdSum / activeSum
            ),
            1,
            6
          )
        : 0;
  }

  // In single-row collinear mode only row-0 nozzles fire across interleaved passes;
  // pool each collinear group's duty onto its row-0 nozzle so manifold & dot-mask stay aligned.
  if (singleRowMode) {
    const endNoz = startNoz + actualSpan - 1;
    const firstBase = Math.max(0, startNoz - (startNoz % rows));
    for (let base = firstBase; base <= endNoz; base += rows) {
      let sumDuty = 0;
      let maxRepDpd = 0;
      let count = 0;
      for (let sub = 0; sub < rows; sub += 1) {
        const k = base + sub;
        if (k >= startNoz && k <= endNoz) {
          sumDuty += perNozzleDutyOverride[k];
          if (perNozzleRepDpdOverride[k] > maxRepDpd) {
            maxRepDpd = perNozzleRepDpdOverride[k];
          }
          count += 1;
        }
      }
      for (let sub = 0; sub < rows; sub += 1) {
        const k = base + sub;
        if (k < nNozzles) {
          perNozzleDutyOverride[k] = sub === 0 && count > 0 ? sumDuty / count : 0;
          perNozzleRepDpdOverride[k] = sub === 0 ? maxRepDpd : 0;
        }
      }
    }
  }

  // Compute exact sampled-row -> nozzle index mapping from the identical swath span
  const rowNozzleMap = new Int32Array(nRows);
  for (let rowIdx = 0; rowIdx < nRows; rowIdx += 1) {
    const er0 = Math.min(effectiveRows - 1, rowIdx * strideY);
    const er1 = Math.min(effectiveRows, er0 + strideY);
    const erMid = 0.5 * (er0 + er1 - 1);
    const jIdeal = clamp(
      Math.round(((erMid + 0.5) / Math.max(1, effectiveRows)) * actualSpan - 0.5),
      0,
      actualSpan - 1
    );

    let bestActiveJ = -1;
    let bestActiveDist = Infinity;
    let bestSpanJ = jIdeal;
    let bestSpanDist = Infinity;

    for (let j = 0; j < actualSpan; j += 1) {
      if (erHiOfJ[j] <= er0 || erLoOfJ[j] >= er1) continue;
      const d = Math.abs(j - jIdeal);
      if (d < bestSpanDist) {
        bestSpanDist = d;
        bestSpanJ = j;
      }
      const candidateNoz = startNoz + j;
      const mappedNoz = singleRowMode
        ? clamp(candidateNoz - (candidateNoz % rows), 0, nNozzles - 1)
        : candidateNoz;
      if (perNozzleDutyOverride[mappedNoz] > 0 && d < bestActiveDist) {
        bestActiveDist = d;
        bestActiveJ = j;
      }
    }

    const chosenRawNoz = startNoz + (bestActiveJ >= 0 ? bestActiveJ : bestSpanJ);
    rowNozzleMap[rowIdx] = singleRowMode
      ? clamp(chosenRawNoz - (chosenRawNoz % rows), 0, nNozzles - 1)
      : chosenRawNoz;
  }

  // 5. Build pass descriptors
  const passes: PlannedPassDescriptor[] = [];
  for (let p = 0; p < passCount; p += 1) {
    const logicalPass = singleRowMode ? Math.floor(p / rows) : p;
    const rowInterleaveSubPass = singleRowMode ? p % rows : 0;
    const dirSign: 1 | -1 = p % 2 === 0 ? 1 : -1;
    const direction: '+X' | '-X' = dirSign > 0 ? '+X' : '-X';

    const subpixelShiftUm =
      !hasExplicitPassMasks && basePassCount > 1 && controls.moireFreeStepping
        ? ((logicalPass * GOLDEN_RATIO_CONJUGATE) % 1) * (imperialPitchUm * 0.35)
        : 0;
    const xShiftPassMm =
      !hasExplicitPassMasks && basePassCount > 1
        ? (logicalPass / basePassCount) * colSpacingMm * 0.25
        : 0;

    passes.push({
      passIndex: p,
      logicalPass,
      rowInterleaveSubPass,
      direction,
      dirSign,
      subpixelShiftUm,
      xShiftPassMm,
    });
  }

  const computeFireDpdForPixel = (
    logicalPass: number,
    targetDpd: number,
    isFeatureEdge: boolean
  ): number => {
    if (targetDpd <= 0) return 0;
    if (hasExplicitPassMasks) return targetDpd;
    if (basePassCount <= 1) {
      if (controls.strategy === 'fast_singlepass' && raster.bitDepth > 1) {
        return targetDpd >= 2 ? Math.min(hwMaxDpd, Math.max(3, targetDpd)) : targetDpd;
      }
      return targetDpd;
    }
    if (controls.strategy === 'fine_multipass') {
      return logicalPass < targetDpd ? 1 : 0;
    }
    if (controls.strategy === 'fast_singlepass') {
      return logicalPass === 0
        ? targetDpd >= 2
          ? Math.min(hwMaxDpd, Math.max(3, targetDpd))
          : targetDpd
        : 0;
    }
    if (controls.strategy === 'hybrid_edge_lock') {
      if (isFeatureEdge || targetDpd === 1) {
        return logicalPass === 0 ? 1 : 0;
      }
      // Partition targetDpd across basePassCount so total delivered volume stays invariant for passCountOverride > 2
      if (basePassCount <= targetDpd) {
        return logicalPass === 0 ? targetDpd - (basePassCount - 1) : 1;
      }
      return logicalPass < targetDpd ? 1 : 0;
    }
    // Custom multi-pass: partition targetDpd evenly across basePassCount passes
    const basePerPass = Math.floor(targetDpd / basePassCount);
    const rem = targetDpd - basePerPass * basePassCount;
    return basePerPass + (logicalPass < rem ? 1 : 0);
  };

  const samplePooledPixel = (
    activeGrid: Uint8Array,
    rowIdx: number,
    colIdx: number
  ): { dpd: number; isFeatureEdge: boolean } => {
    const er0 = Math.min(effectiveRows - 1, rowIdx * strideY);
    const ec0 = Math.min(effectiveCols - 1, colIdx * strideX);
    const er1 = Math.min(effectiveRows, er0 + strideY);
    const ec1 = Math.min(effectiveCols, ec0 + strideX);

    let peakDpd = 0;
    let hasZeroInside = false;
    for (let er = er0; er < er1; er += 1) {
      const b = er * effectiveCols;
      for (let ec = ec0; ec < ec1; ec += 1) {
        const v = activeGrid[b + ec];
        if (v > peakDpd) peakDpd = v;
        if (v === 0) hasZeroInside = true;
      }
    }
    if (peakDpd <= 0) return { dpd: 0, isFeatureEdge: false };

    let isFeatureEdge = hasZeroInside || ec0 === 0 || ec1 >= effectiveCols || er0 === 0 || er1 >= effectiveRows;
    if (!isFeatureEdge) {
      // Scan full 4-side perimeter of the pooled block when stride > 1
      for (let er = er0; er < er1 && !isFeatureEdge; er += 1) {
        const b = er * effectiveCols;
        if (activeGrid[b + (ec0 - 1)] === 0 || activeGrid[b + ec1] === 0) {
          isFeatureEdge = true;
        }
      }
      const downBase = (er0 - 1) * effectiveCols;
      const upBase = er1 * effectiveCols;
      for (let ec = ec0; ec < ec1 && !isFeatureEdge; ec += 1) {
        if (activeGrid[downBase + ec] === 0 || activeGrid[upBase + ec] === 0) {
          isFeatureEdge = true;
        }
      }
    }

    return {
      dpd: peakDpd,
      isFeatureEdge,
    };
  };

  const decideFireDpd = (
    logicalPass: number,
    rowIdx: number,
    colIdx: number,
    _inDeepTrench: boolean,
    _distToKeepoutUm: number
  ): number => {
    const activeGrid = hasExplicitPassMasks
      ? (passDpdGrids[clamp(logicalPass, 0, passDpdGrids.length - 1)] ?? dpdGrid)
      : dpdGrid;
    const { dpd: targetDpd, isFeatureEdge } = samplePooledPixel(
      activeGrid,
      rowIdx,
      colIdx
    );
    return computeFireDpdForPixel(logicalPass, targetDpd, isFeatureEdge);
  };

  // Exact 1:1 full-resolution micro-ROI pixel extractor for physical-pitch BMPs
  const rawXOriginMm = -0.5 * physicalSpanXMm + 0.5 * encoderStepMm;
  const rawYOriginMm = -0.5 * physicalSpanYMm + 0.5 * pitchMm;
  const extractExactRoiFiringSites =
    scalingMode === 'physical_pitch' && (strideX > 1 || strideY > 1)
      ? (
          xMinMm: number,
          xMaxMm: number,
          yMinMm: number,
          yMaxMm: number
        ): ExactBmpRoiFiringSite[] => {
          const ec0 = clamp(
            Math.floor((xMinMm - rawXOriginMm) / Math.max(1e-6, encoderStepMm)) - 1,
            0,
            effectiveCols - 1
          );
          const ec1 = clamp(
            Math.ceil((xMaxMm - rawXOriginMm) / Math.max(1e-6, encoderStepMm)) + 1,
            0,
            effectiveCols - 1
          );
          const er0 = clamp(
            Math.floor((yMinMm - rawYOriginMm) / Math.max(1e-6, pitchMm)) - 1,
            0,
            effectiveRows - 1
          );
          const er1 = clamp(
            Math.ceil((yMaxMm - rawYOriginMm) / Math.max(1e-6, pitchMm)) + 1,
            0,
            effectiveRows - 1
          );

          const sites: ExactBmpRoiFiringSite[] = [];
          for (const passDesc of passes) {
            const {
              passIndex,
              logicalPass,
              rowInterleaveSubPass,
              direction,
              dirSign,
              subpixelShiftUm,
            } = passDesc;
            const activeGrid = hasExplicitPassMasks
              ? (passDpdGrids[clamp(logicalPass, 0, passDpdGrids.length - 1)] ?? dpdGrid)
              : dpdGrid;
            const xShiftRawMm =
              !hasExplicitPassMasks && basePassCount > 1
                ? (logicalPass / basePassCount) * encoderStepMm * 0.25
                : 0;

            for (let er = er0; er <= er1; er += 1) {
              if (singleRowMode && er % rows !== rowInterleaveSubPass) continue;
              const nominalYMm = rawYOriginMm + er * pitchMm + subpixelShiftUm / 1000;
              if (nominalYMm < yMinMm || nominalYMm > yMaxMm) continue;

              const rawNoz = clamp(
                startNoz +
                  Math.round(((er + 0.5) / Math.max(1, effectiveRows)) * actualSpan - 0.5),
                0,
                nNozzles - 1
              );
              const nozzleIdx = singleRowMode
                ? clamp(rawNoz - (rawNoz % rows), 0, nNozzles - 1)
                : rawNoz;
              const rowOff = er * effectiveCols;

              for (let ec = ec0; ec <= ec1; ec += 1) {
                const targetDpd = activeGrid[rowOff + ec];
                if (targetDpd <= 0) continue;
                const nominalXMm = rawXOriginMm + ec * encoderStepMm + xShiftRawMm;
                if (nominalXMm < xMinMm || nominalXMm > xMaxMm) continue;

                const isEdge =
                  ec === 0 ||
                  ec + 1 >= effectiveCols ||
                  er === 0 ||
                  er + 1 >= effectiveRows ||
                  activeGrid[rowOff + ec - 1] === 0 ||
                  activeGrid[rowOff + ec + 1] === 0 ||
                  activeGrid[(er - 1) * effectiveCols + ec] === 0 ||
                  activeGrid[(er + 1) * effectiveCols + ec] === 0;
                const dpd = computeFireDpdForPixel(logicalPass, targetDpd, isEdge);
                if (dpd <= 0) continue;

                sites.push({
                  rawCol: ec,
                  rawRow: er,
                  nominalXMm,
                  nominalYMm,
                  nozzleIdx,
                  dpd,
                  logicalPass,
                  passIndex,
                  direction,
                  dirSign,
                });
              }
            }
          }
          return sites;
        }
      : undefined;

  const bmpSummary: BmpSimulationSummary = {
    fileName: raster.fileName,
    rawWidth: raster.width,
    rawHeight: raster.height,
    effectiveCols,
    effectiveRows,
    bitDepth: raster.bitDepth,
    resolvedPolarity,
    scalingMode,
    transposeXY,
    totalPixels,
    nonzeroPixels,
    inkCoveragePct,
    peakColumnConcurrencyPct,
    sampledCols: nCols,
    sampledRows: nRows,
    strideX,
    strideY,
    physicalSpanXMm,
    physicalSpanYMm,
    dpdHistogram,
  };

  const approxNearestSpacingUm =
    scalingMode === 'physical_pitch' && nonzeroPixels > 0
      ? Math.sqrt((physicalSpanXMm * physicalSpanYMm * 1e6) / nonzeroPixels)
      : Math.min(colSpacingMm, rowPitchMm) * 1000;

  return {
    patternSource: 'bmp',
    latticeMode: 'rect',
    singleRowMode,
    basePassCount,
    passCount,
    colSpacingMm,
    rowPitchMm,
    nominalDropSpacingUm: approxNearestSpacingUm,
    nCols,
    nRows,
    centerNozzleIdx,
    paletteDpd,
    passes,
    bmpSummary,
    perNozzleDutyOverride,
    perNozzleRepDpdOverride,
    resolveNozzleIndexForRow: (rowIdx: number, _pass: PlannedPassDescriptor): number =>
      rowNozzleMap[clamp(Math.round(rowIdx), 0, nRows - 1)],
    resolveNominalXMm: (colIdx: number, xShiftPassMm: number) =>
      xOriginMm + colIdx * colSpacingMm + xShiftPassMm,
    resolveNominalYMm: (rowIdx: number, subpixelShiftUm: number) =>
      yOriginMm + rowIdx * rowPitchMm + subpixelShiftUm / 1000,
    extractExactRoiFiringSites,
    decideFireDpd,
  };
}
