import type { TwinControlState } from '../../contracts/metrology.contract.ts';
import type {
  FiducialPointMm,
  SubstrateFieldGeometry,
  SubstratePresetId,
} from '../../contracts/substrate.contract.ts';
import { clamp } from '../sharedPrimitives.ts';
import { getSubstratePresetById } from './substratePresets.ts';
import { evaluateSubstrateDropletWetting } from './substrateWettingSolver.ts';

export function getSubstrateGeometry(controls: TwinControlState): SubstrateFieldGeometry {
  const presetId: SubstratePresetId = controls.substratePresetId ?? 'custom_substrate';
  const preset = getSubstratePresetById(presetId);

  const contactAngleDeg = clamp(
    controls.contactAngleDeg ?? preset.contactAngleDeg,
    0.15,
    160
  );
  const nonVolatileSolidsRatio = clamp(
    controls.nonVolatileSolidsRatio ?? preset.nonVolatileSolidsRatio,
    0.05,
    1.0
  );
  const precursorSuperspreadGain = clamp(
    controls.precursorSuperspreadGain ?? preset.precursorSuperspreadGain,
    0.85,
    2.5
  );
  const vaporShieldingEnabled = controls.vaporShieldingEnabled ?? true;
  const vaporShieldingGain = vaporShieldingEnabled
    ? clamp(controls.vaporShieldingGain ?? preset.vaporShieldingGain, 0, 1)
    : 0;
  const pinningHalfLifeMs = clamp(
    controls.pinningHalfLifeMs ?? preset.pinningHalfLifeMs,
    5,
    10000
  );

  const customFieldSizeMm = controls.customFieldSizeMm;
  const scanFieldLengthMm =
    customFieldSizeMm &&
    Number.isFinite(customFieldSizeMm[0]) &&
    customFieldSizeMm[0] > 0
      ? customFieldSizeMm[0]
      : undefined;

  const fieldHalfX = 5.0;
  const fieldHalfY = 4.0;
  const dieHalfX = clamp(4.15 - controls.dryZoneSpanMm * 0.16, 2.75, 3.85);
  const dieHalfY = 2.85;
  const collarWidthMm = 0.28;
  const outerKeepoutMarginXMm = Math.max(0.4, controls.dryZoneSpanMm);
  const outerKeepoutMarginYMm = fieldHalfY - dieHalfY;

  const fidX = Math.min(4.55, dieHalfX + 0.55);
  const fidY = Math.min(3.55, dieHalfY + 0.48);
  const fiducialsMm: FiducialPointMm[] = [
    { xMm: -fidX, yMm: -fidY },
    { xMm: fidX, yMm: -fidY },
    { xMm: fidX, yMm: fidY },
    { xMm: -fidX, yMm: fidY },
  ];

  const isInsideKeepoutNominal = (xMm: number, yMm: number): boolean =>
    Math.abs(xMm) > dieHalfX || Math.abs(yMm) > dieHalfY;

  const defaultConcurrencyRatio = clamp(controls.activeConcurrencyPct / 100, 0, 1);

  return {
    layout: 'center_die',
    presetId,
    materialNameZh: preset.nameZh,
    materialNameEn: preset.nameEn,
    contactAngleDeg,
    nonVolatileSolidsRatio,
    precursorSuperspreadGain,
    vaporShieldingGain,
    pinningHalfLifeMs,
    vaporShieldingEnabled,
    fieldHalfX,
    fieldHalfY,
    customFieldSizeMm,
    scanFieldLengthMm,
    dieHalfX,
    dieHalfY,
    collarWidthMm,
    outerKeepoutMarginXMm,
    outerKeepoutMarginYMm,
    fiducialsMm,
    localStandoffGapMm: (xMm: number, yMm: number): number => {
      const rNorm2 = (xMm * xMm) / 25 + (yMm * yMm) / 16;
      return (
        controls.baseStandoffMm +
        (controls.waferBowUm / 1000) * clamp(rNorm2 * 0.55, 0, 1)
      );
    },
    isInsideKeepoutNominal,
    isInsideDeepTrench: (xMm: number, yMm: number): boolean =>
      isInsideKeepoutNominal(xMm, yMm)
        ? false
        : Math.abs(xMm) <= dieHalfX - collarWidthMm &&
          Math.abs(yMm) <= dieHalfY - collarWidthMm,
    distanceToKeepoutBorderUm: (xMm: number, yMm: number): number => {
      const dx = Math.max(0, dieHalfX - Math.abs(xMm));
      const dy = Math.max(0, dieHalfY - Math.abs(yMm));
      return Math.min(dx, dy) * 1000;
    },
    computeKeepoutOverhangUm: (xMm: number, yMm: number, footRadiusUm: number): number => {
      const rMm = footRadiusUm / 1000;
      const overX = Math.abs(xMm) + rMm - dieHalfX;
      const overY = Math.abs(yMm) + rMm - dieHalfY;
      return Math.max(0, overX, overY) * 1000;
    },
    evaluateDropletWetting: (wetVolumePl, options) =>
      evaluateSubstrateDropletWetting({
        wetVolumePl,
        contactAngleDeg: options?.contactAngleOverrideDeg ?? contactAngleDeg,
        nonVolatileSolidsRatio,
        precursorSuperspreadGain,
        vaporShieldingGain,
        pinningHalfLifeMs,
        activeConcurrencyRatio:
          options?.activeConcurrencyRatio ?? defaultConcurrencyRatio,
        interRowLagMs: options?.interRowLagMs ?? 0,
      }),
  };
}
