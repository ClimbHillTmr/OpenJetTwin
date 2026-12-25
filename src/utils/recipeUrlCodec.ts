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

export const VALID_SUBSTRATE_PRESET_IDS: ReadonlySet<SubstratePresetId> =
  new Set<SubstratePresetId>([
    'high_dome_glass',
    'low_angle_coated_glass',
    'plasma_primed_wafer',
    'patterned_quartz_template',
    'custom_substrate',
  ]);

const PRESET_ID_RE = /^[a-z0-9_-]{1,80}$/;
const MAX_RECIPE_RAW_LENGTH = 8192;

function clampFinite(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (value < min) return min;
  if (value > max) return max;
  return value;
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
    ca: Number(controls.contactAngleDeg.toFixed(3)),
    vs: Number(controls.scanSpeedMmS.toFixed(1)),
    h0: Number(controls.baseStandoffMm.toFixed(2)),
  };
  if (typeof controls.nonVolatileSolidsRatio === 'number') {
    payload.sol = Number(controls.nonVolatileSolidsRatio.toFixed(3));
  }
  if (controls.substratePresetId && VALID_SUBSTRATE_PRESET_IDS.has(controls.substratePresetId)) {
    payload.sub = controls.substratePresetId;
  }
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
  // URLSearchParams.get() already percent-decodes once; do not double-decode.
  const raw = params.get('r');
  if (!raw || raw.length > MAX_RECIPE_RAW_LENGTH) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const data = parsed as Record<string, unknown>;

    const patch: Partial<TwinControlState> = {};

    if (typeof data.p === 'string' && PRESET_ID_RE.test(data.p)) {
      patch.presetId = data.p;
    }
    if (
      data.st === 'fine_multipass' ||
      data.st === 'fast_singlepass' ||
      data.st === 'hybrid_edge_lock' ||
      data.st === 'custom'
    ) {
      patch.strategy = data.st;
    }

    const v = clampFinite(data.v, 1.0, 60.0);
    if (v !== undefined) patch.driveVoltageV = v;

    const pw = clampFinite(data.pw, 50, 20000);
    if (pw !== undefined) patch.pulseWidthNs = pw;

    const dpdRaw = clampFinite(data.dpd, 1, 6);
    if (dpdRaw !== undefined) {
      patch.dpd = Math.round(dpdRaw) as DpdLevel;
    }

    const mu = clampFinite(data.mu, 0.5, 50.0);
    if (mu !== undefined) patch.viscosityMpaS = mu;

    const gam = clampFinite(data.gam, 10.0, 80.0);
    if (gam !== undefined) patch.surfaceTensionMnM = gam;

    const ca = clampFinite(data.ca, 0.15, 175.0);
    if (ca !== undefined) patch.contactAngleDeg = ca;

    const sol = clampFinite(data.sol, 0.01, 1.0);
    if (sol !== undefined) patch.nonVolatileSolidsRatio = sol;

    if (
      typeof data.sub === 'string' &&
      VALID_SUBSTRATE_PRESET_IDS.has(data.sub as SubstratePresetId)
    ) {
      patch.substratePresetId = data.sub as SubstratePresetId;
    }

    const vs = clampFinite(data.vs, 1.0, 1000.0);
    if (vs !== undefined) patch.scanSpeedMmS = vs;

    const h0 = clampFinite(data.h0, 0.1, 10.0);
    if (h0 !== undefined) patch.baseStandoffMm = h0;

    if (data.lat === 'rect' || data.lat === 'hex') {
      patch.latticeMode = data.lat;
    }
    if (data.pass === 1 || data.pass === 2 || data.pass === 4 || data.pass === 6) {
      patch.passCountOverride = data.pass;
    }

    const pitch = clampFinite(data.pitch, 5.0, 500.0);
    if (pitch !== undefined) patch.targetMeanPitchUm = pitch;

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
