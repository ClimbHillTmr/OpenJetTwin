import type {
  BmpPolarityMode,
  BmpSimulationConfig,
  BmpSimulationSummary,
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
 * nozzle load distributions for Domain 05B (1D Poisson manifold droop) and an adaptive-stride
 * spatial firing schedule for Domain 06 (60 FPS 3D droplet ballistics).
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
  const { raster, polarity, transposeXY, scalingMode } = bmpConfig;
  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';

  const paletteDpd = resolvePaletteDpd(controls.bppMode, preset.waveform.palette_dpd);
  const hwMaxDpd = maxDpdForBpp(controls.bppMode, paletteDpd);
  const quantMaxLevels =
    controls.strategy === 'fine_multipass'
      ? 4
      : Math.max(1, Math.min(controls.dpd, hwMaxDpd));
  const resolvedPolarity = resolveEffectiveBmpPolarity(raster, polarity);

  const effectiveCols = transposeXY ? raster.height : raster.width;
  const effectiveRows = transposeXY ? raster.width : raster.height;

  const getPixelDpdAtEffective = (effCol: number, effRow: number): number => {
    const cx = clamp(effCol, 0, effectiveCols - 1);
    const invRow = clamp(effectiveRows - 1 - effRow, 0, effectiveRows - 1);
    const rawX = transposeXY ? invRow : cx;
    const rawY = transposeXY ? cx : invRow;
    return mapBmpPixelToDpd(raster, rawX, rawY, resolvedPolarity, quantMaxLevels);
  };

  // 1. Full-resolution scan for exact histogram, coverage, and per-row ink load
  const totalPixels = effectiveCols * effectiveRows;
  let nonzeroPixels = 0;
  const dpdHistogram: [number, number, number, number, number, number, number] = [
    0, 0, 0, 0, 0, 0, 0,
  ];
  const rowActiveCounts = new Float64Array(effectiveRows);
  const rowDpdSums = new Float64Array(effectiveRows);
  const colActiveCounts = new Uint32Array(effectiveCols);

  const dpdGrid = new Uint8Array(totalPixels);
  for (let er = 0; er < effectiveRows; er += 1) {
    const base = er * effectiveCols;
    for (let ec = 0; ec < effectiveCols; ec += 1) {
      const d = getPixelDpdAtEffective(ec, er);
      dpdGrid[base + ec] = d;
      dpdHistogram[clamp(d, 0, 6)] += 1;
      if (d > 0) {
        nonzeroPixels += 1;
        rowActiveCounts[er] += 1;
        rowDpdSums[er] += d;
        colActiveCounts[ec] += 1;
      }
    }
  }

  let maxColActive = 0;
  for (let ec = 0; ec < effectiveCols; ec += 1) {
    if (colActiveCounts[ec] > maxColActive) maxColActive = colActiveCounts[ec];
  }
  const inkCoveragePct = totalPixels > 0 ? (nonzeroPixels / totalPixels) * 100 : 0;
  const peakColumnConcurrencyPct =
    effectiveRows > 0 ? (maxColActive / effectiveRows) * 100 : 0;

  // 2. Adaptive sampling stride so multi-megapixel BMPs stay >= 60 FPS in Web3D
  const basePassCount =
    controls.strategy === 'fine_multipass'
      ? 4
      : controls.strategy === 'fast_singlepass'
        ? 1
        : controls.strategy === 'hybrid_edge_lock'
          ? 2
          : 1;
  const passCount = singleRowMode ? basePassCount * 2 : basePassCount;

  const estDotsMultiplier = controls.strategy === 'fine_multipass' ? 1.8 : 1.15;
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

  for (let j = 0; j < activeSwathSpan; j += 1) {
    const nozIdx = startNoz + j;
    if (nozIdx >= nNozzles) break;
    const er = clamp(
      Math.floor((j / Math.max(1, activeSwathSpan)) * effectiveRows),
      0,
      effectiveRows - 1
    );
    const duty = effectiveCols > 0 ? rowActiveCounts[er] / effectiveCols : 0;
    perNozzleDutyOverride[nozIdx] = duty;
    perNozzleRepDpdOverride[nozIdx] =
      rowActiveCounts[er] > 0
        ? clamp(
            Math.round(
              controls.strategy === 'fine_multipass'
                ? 1
                : rowDpdSums[er] / rowActiveCounts[er]
            ),
            1,
            6
          )
        : 0;
  }

  // 5. Build pass descriptors
  const passes: PlannedPassDescriptor[] = [];
  for (let p = 0; p < passCount; p += 1) {
    const logicalPass = singleRowMode ? Math.floor(p / 2) : p;
    const rowInterleaveSubPass = singleRowMode ? p % 2 : 0;
    const dirSign: 1 | -1 = p % 2 === 0 ? 1 : -1;
    const direction: '+X' | '-X' = dirSign > 0 ? '+X' : '-X';

    const subpixelShiftUm =
      basePassCount > 1 && controls.moireFreeStepping
        ? ((logicalPass * GOLDEN_RATIO_CONJUGATE) % 1) * (imperialPitchUm * 0.35)
        : 0;
    const xShiftPassMm =
      basePassCount > 1 ? (logicalPass / basePassCount) * colSpacingMm * 0.25 : 0;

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

  const samplePooledPixel = (
    rowIdx: number,
    colIdx: number
  ): { dpd: number; isFeatureEdge: boolean } => {
    const er0 = Math.min(effectiveRows - 1, rowIdx * strideY);
    const ec0 = Math.min(effectiveCols - 1, colIdx * strideX);
    const er1 = Math.min(effectiveRows, er0 + strideY);
    const ec1 = Math.min(effectiveCols, ec0 + strideX);

    let peakDpd = 0;
    for (let er = er0; er < er1; er += 1) {
      const b = er * effectiveCols;
      for (let ec = ec0; ec < ec1; ec += 1) {
        const v = dpdGrid[b + ec];
        if (v > peakDpd) peakDpd = v;
      }
    }
    if (peakDpd <= 0) return { dpd: 0, isFeatureEdge: false };

    const leftZero = ec0 === 0 || dpdGrid[er0 * effectiveCols + (ec0 - 1)] === 0;
    const rightZero =
      ec1 >= effectiveCols || dpdGrid[er0 * effectiveCols + ec1] === 0;
    const downZero = er0 === 0 || dpdGrid[(er0 - 1) * effectiveCols + ec0] === 0;
    const upZero =
      er1 >= effectiveRows || dpdGrid[er1 * effectiveCols + ec0] === 0;

    return {
      dpd: peakDpd,
      isFeatureEdge: leftZero || rightZero || downZero || upZero,
    };
  };

  const decideFireDpd = (
    logicalPass: number,
    rowIdx: number,
    colIdx: number,
    _inDeepTrench: boolean,
    _distToKeepoutUm: number
  ): number => {
    const { dpd: targetDpd, isFeatureEdge } = samplePooledPixel(rowIdx, colIdx);
    if (targetDpd <= 0) return 0;

    if (controls.strategy === 'fine_multipass') {
      return logicalPass < targetDpd ? 1 : 0;
    }
    if (controls.strategy === 'fast_singlepass') {
      return targetDpd >= 2 ? Math.min(hwMaxDpd, Math.max(3, targetDpd)) : targetDpd;
    }
    if (controls.strategy === 'hybrid_edge_lock') {
      if (isFeatureEdge || targetDpd === 1) {
        return logicalPass === 0 ? 1 : 0;
      }
      return logicalPass === 0 ? Math.max(1, targetDpd - 1) : 1;
    }
    return logicalPass === 0 ? targetDpd : 0;
  };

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

  return {
    singleRowMode,
    basePassCount,
    passCount,
    colSpacingMm,
    rowPitchMm,
    nCols,
    nRows,
    centerNozzleIdx,
    paletteDpd,
    passes,
    bmpSummary,
    perNozzleDutyOverride,
    perNozzleRepDpdOverride,
    resolveNominalXMm: (colIdx: number, xShiftPassMm: number) =>
      xOriginMm + colIdx * colSpacingMm + xShiftPassMm,
    resolveNominalYMm: (rowIdx: number, subpixelShiftUm: number) =>
      yOriginMm + rowIdx * rowPitchMm + subpixelShiftUm / 1000,
    decideFireDpd,
  };
}
