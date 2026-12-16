import type {
  PlannedPassDescriptor,
  PrintheadPreset,
  SubstrateFieldGeometry,
  SwathPlanSpec,
  TwinControlState,
} from '../../contracts/index.ts';
import {
  GOLDEN_RATIO_CONJUGATE,
  maxDpdForBpp,
  resolvePaletteDpd,
} from '../sharedPrimitives.ts';
import { compileBmpSwathPassPlan } from './bmpSwathCompiler.ts';

/**
 * Domain 02 (`domains/planner`): Multi-Pass Swath & Grid Compiler.
 * Decouples Dual-Row Interleaved (native NPI, 1x passes) vs Single-Row Collinear (half NPI, 2x interleaved passes),
 * Golden-Ratio Quasi-Periodic Sub-Pixel Anti-Moiré Y-Stepping, 1..6 dpd 4bpp palettes,
 * Fine Multi-Pass / Fast Single-Pass / Hybrid Edge-Lock Zoning,
 * and direct `.bmp` raster compilation when `controls.bmpConfig?.enabled` is active.
 */
export function compileSwathPassPlan(
  preset: PrintheadPreset,
  controls: TwinControlState,
  imperialPitchUm: number,
  substrate: Pick<SubstrateFieldGeometry, 'fieldHalfX' | 'fieldHalfY'> &
    Partial<Pick<SubstrateFieldGeometry, 'dieHalfX' | 'dieHalfY'>>
): SwathPlanSpec {
  if (controls.bmpConfig?.enabled) {
    return compileBmpSwathPassPlan(controls.bmpConfig, preset, controls, imperialPitchUm, {
      fieldHalfX: substrate.fieldHalfX,
      fieldHalfY: substrate.fieldHalfY,
      dieHalfX: substrate.dieHalfX ?? substrate.fieldHalfX,
      dieHalfY: substrate.dieHalfY ?? substrate.fieldHalfY,
    });
  }

  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';
  const pitchMm = imperialPitchUm / 1000;

  const basePassCount =
    controls.strategy === 'fine_multipass'
      ? 4
      : controls.strategy === 'fast_singlepass'
        ? 1
        : controls.strategy === 'hybrid_edge_lock'
          ? 2
          : Math.max(1, Math.round(4 / Math.max(1, Math.min(4, controls.dpd))));

  const passCount = singleRowMode ? basePassCount * 2 : basePassCount;
  const colSpacingMm = Math.max(0.085, pitchMm * 1.35);
  const nCols = Math.floor((2 * substrate.fieldHalfX) / colSpacingMm);
  const nRows = Math.floor((2 * substrate.fieldHalfY) / pitchMm);
  const centerNozzleIdx = Math.floor(preset.geometry.nozzle_count * 0.5);

  const paletteDpd = resolvePaletteDpd(controls.bppMode, preset.waveform.palette_dpd);
  const maxAllowedDpd = maxDpdForBpp(controls.bppMode, paletteDpd);
  const clampedTargetDpd = Math.min(controls.dpd, maxAllowedDpd);

  const passes: PlannedPassDescriptor[] = [];
  for (let p = 0; p < passCount; p += 1) {
    const logicalPass = singleRowMode ? Math.floor(p / 2) : p;
    const rowInterleaveSubPass = singleRowMode ? p % 2 : 0;
    const dirSign: 1 | -1 = p % 2 === 0 ? 1 : -1;
    const direction: '+X' | '-X' = dirSign > 0 ? '+X' : '-X';

    const subpixelShiftUm = controls.moireFreeStepping
      ? ((logicalPass * GOLDEN_RATIO_CONJUGATE) % 1) * imperialPitchUm
      : Math.round((logicalPass * imperialPitchUm) / (basePassCount * 10)) * 10;

    const xShiftPassMm = (logicalPass / basePassCount) * colSpacingMm * 0.5;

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
        return (colIdx + rowIdx + logicalPass) % 2 === 0 ? 1 : 0;
      }
      if (distToKeepoutUm < 120) {
        return 1;
      }
      return logicalPass === 0
        ? Math.min(maxAllowedDpd, Math.max(3, clampedTargetDpd))
        : 1;
    }
    if (distToKeepoutUm < 22) return 0;
    return inDeepTrench
      ? clampedTargetDpd
      : logicalPass === 0
        ? Math.max(1, clampedTargetDpd - 1)
        : 0;
  };

  return {
    singleRowMode,
    basePassCount,
    passCount,
    colSpacingMm,
    nCols,
    nRows,
    centerNozzleIdx,
    paletteDpd,
    passes,
    decideFireDpd,
  };
}
