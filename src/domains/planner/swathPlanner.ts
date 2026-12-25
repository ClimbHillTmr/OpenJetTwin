import type {
  ImportedJobEvent,
  PlannedPassDescriptor,
  PrintheadPreset,
  SubstrateFieldGeometry,
  SwathPlanSpec,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  clamp,
  columnTickToNominalXMm,
  GOLDEN_RATIO_CONJUGATE,
  maxDpdForBpp,
  nominalXMmToColumnTick,
  nozzleIndexToNominalYMm,
  resolvePaletteDpd,
} from '../sharedPrimitives.ts';
import { compileBmpSwathPassPlan } from './bmpSwathCompiler.ts';

export {
  columnTickToNominalXMm,
  nominalXMmToColumnTick,
  nozzleIndexToNominalYMm,
};

function resolveHexPassOwner(rowIdx: number, colIdx: number, basePassCount: number): number {
  if (basePassCount <= 1) return 0;
  if (basePassCount === 2) return rowIdx & 1;
  if (basePassCount === 4) {
    const iHex = colIdx - (rowIdx >> 1);
    return ((rowIdx & 1) << 1) | (iHex & 1);
  }
  if (basePassCount === 6) {
    const iHex = colIdx - (rowIdx >> 1);
    const iMod3 = ((iHex % 3) + 3) % 3;
    return (rowIdx & 1) * 3 + iMod3;
  }
  return (((rowIdx * 2 + colIdx) % basePassCount) + basePassCount) % basePassCount;
}

/**
 * Domain 02 (`domains/planner`): Multi-Pass Swath & Grid Compiler.
 * Decouples Multi-Row Interleaved (native NPI, 1x passes) vs Single-Row Collinear (1/rows NPI, rows*x interleaved passes),
 * Golden-Ratio Quasi-Periodic Sub-Pixel Anti-Moiré Y-Stepping, 1..6 dpd 4bpp palettes,
 * Fine Multi-Pass / Fast Single-Pass / Hybrid Edge-Lock Zoning,
 * `.bmp` raster compilation when `controls.bmpConfig?.enabled` is active,
 * and imported `JettingJob` replay when `controls.importedJob` is active.
 */
export function compileSwathPassPlan(
  preset: PrintheadPreset,
  controls: TwinControlState,
  imperialPitchUm: number,
  substrate: Pick<SubstrateFieldGeometry, 'fieldHalfX' | 'fieldHalfY'> &
    Partial<Pick<SubstrateFieldGeometry, 'dieHalfX' | 'dieHalfY'>>
): SwathPlanSpec {
  const rows = Math.max(1, preset.geometry.rows);
  const nNozzles = Math.max(1, preset.geometry.nozzle_count);
  const pitchMm = imperialPitchUm / 1000;
  const colSpacingMm = Math.max(0.085, pitchMm * 1.35);
  const nCols = Math.floor((2 * substrate.fieldHalfX) / colSpacingMm);
  const nRows = Math.floor((2 * substrate.fieldHalfY) / pitchMm);
  const centerNozzleIdx = Math.floor(nNozzles * 0.5);

  const makeSyntheticRowResolver =
    (isSingleRow: boolean, rowCountForMap: number) =>
    (rowIdx: number, _pass: PlannedPassDescriptor): number => {
      const rawNozzleIdx = clamp(
        centerNozzleIdx - Math.floor(rowCountForMap / 2) + rowIdx,
        0,
        nNozzles - 1
      );
      return isSingleRow
        ? clamp(rawNozzleIdx - (rawNozzleIdx % rows), 0, nNozzles - 1)
        : rawNozzleIdx;
    };

  if (controls.importedJob && controls.importedJob.passes.length > 0) {
    const job = controls.importedJob;
    const jobRowMode = job.stage.row_mode ?? controls.rowMode;
    const singleRowMode = rows > 1 && jobRowMode === 'single_row_collinear';
    const paletteDpd =
      job.passes[0]?.palette_dpd?.length > 0
        ? [...job.passes[0].palette_dpd]
        : resolvePaletteDpd(controls.bppMode, preset.waveform.palette_dpd);

    const passes: PlannedPassDescriptor[] = [];
    const importedJobEvents: ImportedJobEvent[] = [];

    for (let idx = 0; idx < job.passes.length; idx += 1) {
      const jp = job.passes[idx];
      const dirSign: 1 | -1 = jp.direction === '-X' ? -1 : 1;
      const logicalPass = singleRowMode ? Math.floor(idx / rows) : idx;
      const rowInterleaveSubPass = singleRowMode ? idx % rows : 0;

      passes.push({
        passIndex: jp.pass_index,
        logicalPass,
        rowInterleaveSubPass,
        direction: jp.direction,
        dirSign,
        subpixelShiftUm: jp.y_subpixel_shift_um,
        xShiftPassMm: 0,
      });

      for (const tuple of jp.events) {
        const [columnTick, rawNozzleIdx, levelCode] = tuple;
        const rawDpd =
          levelCode <= 0
            ? 0
            : levelCode < jp.palette_dpd.length
              ? jp.palette_dpd[levelCode]
              : levelCode;
        const dpd = clamp(Math.round(rawDpd), 0, 6);
        importedJobEvents.push({
          passIndex: jp.pass_index,
          direction: jp.direction,
          ySubpixelShiftUm: jp.y_subpixel_shift_um,
          columnTick: Math.round(columnTick),
          nozzleIndex: clamp(Math.round(rawNozzleIdx), 0, nNozzles - 1),
          dpd,
        });
      }
    }

    const passCount = passes.length;
    const basePassCount = singleRowMode
      ? Math.max(1, Math.ceil(passCount / rows))
      : passCount;

    return {
      patternSource: 'imported_job',
      latticeMode: 'rect',
      singleRowMode,
      basePassCount,
      passCount,
      colSpacingMm,
      rowPitchMm: pitchMm,
      nominalDropSpacingUm: Math.min(colSpacingMm, pitchMm) * 1000,
      nCols,
      nRows,
      centerNozzleIdx,
      paletteDpd,
      passes,
      importedJobEvents,
      resolveNozzleIndexForRow: makeSyntheticRowResolver(singleRowMode, nRows),
      decideFireDpd: () => 0,
    };
  }

  if (controls.bmpConfig?.enabled) {
    return compileBmpSwathPassPlan(controls.bmpConfig, preset, controls, imperialPitchUm, {
      fieldHalfX: substrate.fieldHalfX,
      fieldHalfY: substrate.fieldHalfY,
      dieHalfX: substrate.dieHalfX ?? substrate.fieldHalfX,
      dieHalfY: substrate.dieHalfY ?? substrate.fieldHalfY,
    });
  }

  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';
  const latticeMode: 'rect' | 'hex' = controls.latticeMode === 'hex' ? 'hex' : 'rect';
  const hasCustomPitch =
    controls.targetMeanPitchUm !== undefined &&
    Number.isFinite(controls.targetMeanPitchUm) &&
    controls.targetMeanPitchUm > 0;
  const customPitchMm = hasCustomPitch
    ? clamp(controls.targetMeanPitchUm!, 15, 450) / 1000
    : 0;
  const effectiveColSpacingMm = hasCustomPitch ? customPitchMm : colSpacingMm;
  const effectiveRowPitchMm =
    latticeMode === 'hex'
      ? Math.sqrt(3) * 0.5 * effectiveColSpacingMm
      : hasCustomPitch
        ? customPitchMm
        : pitchMm;
  const effectiveNCols = Math.max(
    1,
    Math.floor((2 * substrate.fieldHalfX) / effectiveColSpacingMm)
  );
  const effectiveNRows = Math.max(
    1,
    Math.floor((2 * substrate.fieldHalfY) / effectiveRowPitchMm)
  );
  const nominalDropSpacingUm =
    latticeMode === 'hex' || hasCustomPitch
      ? effectiveColSpacingMm * 1000
      : Math.min(effectiveColSpacingMm, effectiveRowPitchMm) * 1000;

  const basePassCount =
    controls.passCountOverride !== undefined
      ? controls.passCountOverride
      : controls.strategy === 'fine_multipass'
        ? 4
        : controls.strategy === 'fast_singlepass'
          ? 1
          : controls.strategy === 'hybrid_edge_lock'
            ? 2
            : Math.max(1, Math.round(4 / Math.max(1, Math.min(4, controls.dpd))));

  const passCount = singleRowMode ? basePassCount * rows : basePassCount;

  const paletteDpd = resolvePaletteDpd(controls.bppMode, preset.waveform.palette_dpd);
  const maxAllowedDpd = maxDpdForBpp(controls.bppMode, paletteDpd);
  const clampedTargetDpd = Math.min(controls.dpd, maxAllowedDpd);

  const passes: PlannedPassDescriptor[] = [];
  for (let p = 0; p < passCount; p += 1) {
    const logicalPass = singleRowMode ? Math.floor(p / rows) : p;
    const rowInterleaveSubPass = singleRowMode ? p % rows : 0;
    const dirSign: 1 | -1 = p % 2 === 0 ? 1 : -1;
    const direction: '+X' | '-X' = dirSign > 0 ? '+X' : '-X';

    const subpixelShiftUm =
      latticeMode === 'hex'
        ? 0
        : controls.moireFreeStepping
          ? ((logicalPass * GOLDEN_RATIO_CONJUGATE) % 1) * imperialPitchUm
          : Math.round((logicalPass * imperialPitchUm) / (basePassCount * 10)) * 10;

    const xShiftPassMm =
      latticeMode === 'hex'
        ? 0
        : (logicalPass / basePassCount) * effectiveColSpacingMm * 0.5;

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

  const decideFireDpd = (
    logicalPass: number,
    rowIdx: number,
    colIdx: number,
    inDeepTrench: boolean,
    distToKeepoutUm: number
  ): number => {
    if (latticeMode === 'hex') {
      const ownerPass = resolveHexPassOwner(rowIdx, colIdx, basePassCount);
      if (logicalPass !== ownerPass) return 0;
      if (controls.strategy === 'fine_multipass') {
        if (distToKeepoutUm < 28) return 0;
        if (inDeepTrench) return 1;
        return (colIdx + rowIdx) % 2 === 0 ? 1 : 0;
      }
      if (controls.strategy === 'fast_singlepass') {
        const fillDpd = Math.min(maxAllowedDpd, Math.max(3, clampedTargetDpd));
        return inDeepTrench ? fillDpd : (colIdx + rowIdx) % 2 === 0 ? fillDpd : 0;
      }
      if (controls.strategy === 'hybrid_edge_lock') {
        if (distToKeepoutUm < 30) return 0;
        if (!inDeepTrench) {
          return (colIdx + rowIdx) % 2 === 0 ? 1 : 0;
        }
        if (distToKeepoutUm < 120) {
          return 1;
        }
        return Math.min(maxAllowedDpd, Math.max(3, clampedTargetDpd));
      }
      if (distToKeepoutUm < 22) return 0;
      return inDeepTrench
        ? clampedTargetDpd
        : (colIdx + rowIdx) % 2 === 0
          ? Math.max(1, clampedTargetDpd - 1)
          : 0;
    }

    if (controls.strategy === 'fine_multipass') {
      if (distToKeepoutUm < 28) return 0;
      if (inDeepTrench) return 1;
      return (colIdx + rowIdx + logicalPass) % 2 === 0 ? 1 : 0;
    }
    if (controls.strategy === 'fast_singlepass') {
      const fillDpd = Math.min(maxAllowedDpd, Math.max(3, clampedTargetDpd));
      return inDeepTrench ? fillDpd : (colIdx + rowIdx) % 2 === 0 ? fillDpd : 0;
    }
    if (controls.strategy === 'hybrid_edge_lock') {
      if (distToKeepoutUm < 30) return 0;
      if (!inDeepTrench) {
        // Keep total shallow-mesa dose invariant (~1 drop/site across basePassCount passes)
        return (colIdx + rowIdx + logicalPass) % Math.max(1, basePassCount) === 0 ? 1 : 0;
      }
      if (distToKeepoutUm < 120) {
        // Keep edge-lock collar dose invariant (2 drops/site for >=2P, 1 for 1P)
        const collarDrops = Math.min(2, Math.max(1, basePassCount));
        return (colIdx + rowIdx + logicalPass) % Math.max(1, basePassCount) < collarDrops
          ? 1
          : 0;
      }
      const fillDpd = Math.min(maxAllowedDpd, Math.max(3, clampedTargetDpd));
      if (basePassCount <= 1) return fillDpd;
      // Partition total target dose (fillDpd + 1, matching 2P baseline) across basePassCount passes
      const totalDose = fillDpd + 1;
      if (basePassCount <= totalDose) {
        return logicalPass === 0 ? totalDose - (basePassCount - 1) : 1;
      }
      return (colIdx + rowIdx + logicalPass) % basePassCount < totalDose ? 1 : 0;
    }
    if (distToKeepoutUm < 22) return 0;
    return inDeepTrench
      ? clampedTargetDpd
      : logicalPass === 0
        ? Math.max(1, clampedTargetDpd - 1)
        : 0;
  };

  return {
    patternSource: 'synthetic',
    latticeMode,
    singleRowMode,
    basePassCount,
    passCount,
    colSpacingMm: effectiveColSpacingMm,
    rowPitchMm: effectiveRowPitchMm,
    nominalDropSpacingUm,
    nCols: effectiveNCols,
    nRows: effectiveNRows,
    centerNozzleIdx,
    paletteDpd,
    passes,
    resolveNozzleIndexForRow: makeSyntheticRowResolver(singleRowMode, effectiveNRows),
    resolveNominalXMm:
      latticeMode === 'hex' || hasCustomPitch
        ? (colIdx: number, xShiftPassMm: number, rowIdx = 0) =>
            -substrate.fieldHalfX +
            (colIdx + (latticeMode === 'hex' && (rowIdx & 1) === 1 ? 0.5 : 0)) *
              effectiveColSpacingMm +
            xShiftPassMm
        : undefined,
    resolveNominalYMm:
      latticeMode === 'hex' || hasCustomPitch
        ? (rowIdx: number, subpixelShiftUm: number) =>
            -substrate.fieldHalfY +
            rowIdx * effectiveRowPitchMm +
            subpixelShiftUm / 1000
        : undefined,
    decideFireDpd,
  };
}
