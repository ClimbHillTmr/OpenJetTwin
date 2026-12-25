import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createHeadlessControlsFromPreset, type PrintheadPreset } from '../src/core/index.ts';
import {
  decodeRecipePatchFromHash,
  encodeRecipeToHash,
  VALID_SUBSTRATE_PRESET_IDS,
} from '../src/utils/recipeUrlCodec.ts';

const PRESET_PATH = path.resolve('presets/generic_400npi_sharedwall_2pl.json');
const PRESET = JSON.parse(fs.readFileSync(PRESET_PATH, 'utf8')) as PrintheadPreset;

test('recipeUrlCodec round-trips core jetting, swath, and sequential leveling fields', () => {
  const base = createHeadlessControlsFromPreset(PRESET, 'fine_multipass');
  const modified = {
    ...base,
    driveVoltageV: 21.5,
    pulseWidthNs: 4600,
    dpd: 3 as const,
    contactAngleDeg: 5.5,
    nonVolatileSolidsRatio: 0.72,
    substratePresetId: 'plasma_primed_wafer' as const,
    scanSpeedMmS: 320,
    latticeMode: 'hex' as const,
    passCountOverride: 4 as const,
    levelingPatchSizeMm: 1.6 as const,
    passDepositionMode: 'sequential' as const,
    levelingViscosityModel: 'krieger_dougherty' as const,
  };

  const hash = encodeRecipeToHash('leveling', modified);
  assert.ok(hash.startsWith('#stage=leveling&r='));

  const decoded = decodeRecipePatchFromHash(hash);
  assert.ok(decoded !== null);
  assert.equal(decoded.presetId, PRESET.preset_id);
  assert.equal(decoded.strategy, 'fine_multipass');
  assert.equal(decoded.driveVoltageV, 21.5);
  assert.equal(decoded.pulseWidthNs, 4600);
  assert.equal(decoded.dpd, 3);
  assert.equal(decoded.contactAngleDeg, 5.5);
  assert.equal(decoded.nonVolatileSolidsRatio, 0.72);
  assert.equal(decoded.substratePresetId, 'plasma_primed_wafer');
  assert.equal(decoded.scanSpeedMmS, 320);
  assert.equal(decoded.latticeMode, 'hex');
  assert.equal(decoded.passCountOverride, 4);
  assert.equal(decoded.levelingPatchSizeMm, 1.6);
  assert.equal(decoded.passDepositionMode, 'sequential');
  assert.equal(decoded.levelingViscosityModel, 'krieger_dougherty');
});

test('recipeUrlCodec blocks prototype lookup attacks & unknown substrate/preset IDs', () => {
  for (const badSub of ['toString', 'constructor', '__proto__', 'valueOf', 'unknown_sub']) {
    const hash = `#stage=leveling&r=${encodeURIComponent(JSON.stringify({ sub: badSub, v: 20 }))}`;
    const decoded = decodeRecipePatchFromHash(hash);
    assert.ok(decoded !== null);
    assert.equal(decoded.substratePresetId, undefined, `expected ${badSub} to be rejected`);
    assert.equal(decoded.driveVoltageV, 20);
  }

  for (const goodSub of VALID_SUBSTRATE_PRESET_IDS) {
    const hash = `#stage=leveling&r=${encodeURIComponent(JSON.stringify({ sub: goodSub }))}`;
    const decoded = decodeRecipePatchFromHash(hash);
    assert.equal(decoded?.substratePresetId, goodSub);
  }

  for (const badPreset of ['<script>alert(1)</script>', '../secret', 'UPPER_CASE', '']) {
    const hash = `#stage=jetting&r=${encodeURIComponent(JSON.stringify({ p: badPreset, v: 18 }))}`;
    const decoded = decodeRecipePatchFromHash(hash);
    assert.ok(decoded !== null);
    assert.equal(decoded.presetId, undefined, `expected invalid presetId "${badPreset}" to be dropped`);
  }
});

test('recipeUrlCodec clamps out-of-range numerics and does not double-decode %25', () => {
  const extremeHash = `#stage=jetting&r=${encodeURIComponent(
    JSON.stringify({
      v: 1e300,
      pw: -500,
      dpd: 99,
      mu: 0.0001,
      gam: 9999,
      ca: 0.01,
      sol: 5.0,
      vs: 50000,
      h0: -2,
      pitch: 0.1,
    })
  )}`;
  const clamped = decodeRecipePatchFromHash(extremeHash);
  assert.ok(clamped !== null);
  assert.equal(clamped.driveVoltageV, 60.0);
  assert.equal(clamped.pulseWidthNs, 50);
  assert.equal(clamped.dpd, 6);
  assert.equal(clamped.viscosityMpaS, 0.5);
  assert.equal(clamped.surfaceTensionMnM, 80.0);
  assert.equal(clamped.contactAngleDeg, 0.15);
  assert.equal(clamped.nonVolatileSolidsRatio, 1.0);
  assert.equal(clamped.scanSpeedMmS, 1000.0);
  assert.equal(clamped.baseStandoffMm, 0.1);
  assert.equal(clamped.targetMeanPitchUm, 5.0);

  // Single-decode check: literal %25 in a JSON string must not throw URIError via double decodeURIComponent
  const pctPayload = JSON.stringify({ note: '100%25_ok', v: 22.5, ca: 0.25 });
  const pctHash = `#stage=leveling&r=${encodeURIComponent(pctPayload)}`;
  const pctDecoded = decodeRecipePatchFromHash(pctHash);
  assert.ok(pctDecoded !== null);
  assert.equal(pctDecoded.driveVoltageV, 22.5);
  assert.equal(pctDecoded.contactAngleDeg, 0.25);
});

test('recipeUrlCodec gracefully ignores malformed or absent recipe hashes', () => {
  assert.equal(decodeRecipePatchFromHash('#stage=jetting'), null);
  assert.equal(decodeRecipePatchFromHash('#stage=leveling&r=%7Bbad-json'), null);
  assert.equal(decodeRecipePatchFromHash('#stage=leveling&r=[]'), null);
});
