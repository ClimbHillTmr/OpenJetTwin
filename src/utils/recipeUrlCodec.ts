/**
 * Compact URL Hash Recipe Codec (`src/utils/recipeUrlCodec.ts`).
 *
 * Encodes and decodes core process parameters into shareable `#stage=...&r=...` URL hashes
 * so engineers can share exact jetting, swath, and leveling recipes with a single link.
 */

import type {
  DpdLevel,
  LevelingDepositionMode,
  LevelingPatchSizeMm,
  LevelingViscosityModel,
  StrategyTag,
  SubstratePresetId,
  TwinControlState,
} from '../contracts/index.ts';

export interface ShareableRecipePayload {
  p?: string; // presetId
  st?: StrategyTag; // strategy
  v?: number; // driveVoltageV
  pw?: number; // pulseWidthNs
  dpd?: DpdLevel;
  mu?: number; // viscosityMpaS
  gam?: number; // surfaceTensionMnM
  ca?: number; // contactAngleDeg
  sol?: number; // nonVolatileSolidsRatio
  sub?: SubstratePresetId;
  vs?: number; // scanSpeedMmS
  h0?: number; // baseStandoffMm
  lat?: 'rect' | 'hex';
  pass?: 1 | 2 | 4 | 6;
  pitch?: number; // targetMeanPitchUm
  fov?: LevelingPatchSizeMm;
  pdm?: LevelingDepositionMode;
  vm?: LevelingViscosityModel;
}

export function extractShareableRecipe(
  controls: TwinControlState
): ShareableRecipePayload {
  const payload: ShareableRecipePayload = {
    p: controls.presetId,
    st: controls.strategy,
    v: Number(controls.driveVoltageV.toFixed(2)),
    pw: Math.round(controls.pulseWidthNs),
    dpd: controls.dpd,
    mu: Number(controls.viscosityMpaS.toFixed(2)),
    gam: Number(controls.surfaceTensionMnM.toFixed(2)),
    ca: Number(controls.contactAngleDeg.toFixed(2)),
    vs: Number(controls.scanSpeedMmS.toFixed(1)),
    h0: Number(controls.baseStandoffMm.toFixed(2)),
  };
  if (typeof controls.nonVolatileSolidsRatio === 'number') {
    payload.sol = Number(controls.nonVolatileSolidsRatio.toFixed(2));
  }
  if (controls.substratePresetId) payload.sub = controls.substratePresetId;
  if (controls.latticeMode) payload.lat = controls.latticeMode;
  if (controls.passCountOverride) payload.pass = controls.passCountOverride;
  if (typeof controls.targetMeanPitchUm === 'number') {
    payload.pitch = Number(controls.targetMeanPitchUm.toFixed(1));
  }
  if (controls.levelingPatchSizeMm) payload.fov = controls.levelingPatchSizeMm;
  if (controls.passDepositionMode) payload.pdm = controls.passDepositionMode;
  if (controls.levelingViscosityModel) payload.vm = controls.levelingViscosityModel;
  return payload;
}

export function encodeRecipeToHash(
  stage: string,
  controls: TwinControlState
): string {
  const json = JSON.stringify(extractShareableRecipe(controls));
  const encoded = encodeURIComponent(json);
  return `#stage=${encodeURIComponent(stage)}&r=${encoded}`;
}

export function decodeRecipePatchFromHash(
  hash: string
): Partial<TwinControlState> | null {
  const clean = hash.replace(/^#/, '');
  const params = new URLSearchParams(clean);
  const raw = params.get('r');
  if (!raw) return null;

  try {
    const data = JSON.parse(decodeURIComponent(raw)) as ShareableRecipePayload;
    if (!data || typeof data !== 'object') return null;

    const patch: Partial<TwinControlState> = {};
    if (typeof data.p === 'string') patch.presetId = data.p;
    if (
      data.st === 'fine_multipass' ||
      data.st === 'fast_singlepass' ||
      data.st === 'hybrid_edge_lock' ||
      data.st === 'custom'
    ) {
      patch.strategy = data.st;
    }
    if (typeof data.v === 'number' && Number.isFinite(data.v)) {
      patch.driveVoltageV = data.v;
    }
    if (typeof data.pw === 'number' && Number.isFinite(data.pw)) {
      patch.pulseWidthNs = data.pw;
    }
    if (typeof data.dpd === 'number' && data.dpd >= 1 && data.dpd <= 6) {
      patch.dpd = Math.round(data.dpd) as DpdLevel;
    }
    if (typeof data.mu === 'number' && Number.isFinite(data.mu) && data.mu > 0) {
      patch.viscosityMpaS = data.mu;
    }
    if (typeof data.gam === 'number' && Number.isFinite(data.gam) && data.gam > 0) {
      patch.surfaceTensionMnM = data.gam;
    }
    if (typeof data.ca === 'number' && Number.isFinite(data.ca) && data.ca > 0) {
      patch.contactAngleDeg = data.ca;
    }
    if (
      typeof data.sol === 'number' &&
      Number.isFinite(data.sol) &&
      data.sol >= 0.05 &&
      data.sol <= 1.0
    ) {
      patch.nonVolatileSolidsRatio = data.sol;
    }
    if (typeof data.sub === 'string') {
      patch.substratePresetId = data.sub;
    }
    if (typeof data.vs === 'number' && Number.isFinite(data.vs) && data.vs > 0) {
      patch.scanSpeedMmS = data.vs;
    }
    if (typeof data.h0 === 'number' && Number.isFinite(data.h0) && data.h0 > 0) {
      patch.baseStandoffMm = data.h0;
    }
    if (data.lat === 'rect' || data.lat === 'hex') {
      patch.latticeMode = data.lat;
    }
    if (data.pass === 1 || data.pass === 2 || data.pass === 4 || data.pass === 6) {
      patch.passCountOverride = data.pass;
    }
    if (
      typeof data.pitch === 'number' &&
      Number.isFinite(data.pitch) &&
      data.pitch > 0
    ) {
      patch.targetMeanPitchUm = data.pitch;
    }
    if (data.fov === 0.5 || data.fov === 0.8 || data.fov === 1.6) {
      patch.levelingPatchSizeMm = data.fov;
    }
    if (data.pdm === 'simultaneous' || data.pdm === 'sequential') {
      patch.passDepositionMode = data.pdm;
    }
    if (data.vm === 'exponential' || data.vm === 'krieger_dougherty') {
      patch.levelingViscosityModel = data.vm;
    }
    return patch;
  } catch {
    return null;
  }
}
