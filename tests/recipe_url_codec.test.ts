import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createHeadlessControlsFromPreset, type PrintheadPreset } from '../src/core/index.ts';
import {
  decodeRecipePatchFromHash,
  encodeRecipeToHash,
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
  assert.equal(decoded.scanSpeedMmS, 320);
  assert.equal(decoded.latticeMode, 'hex');
  assert.equal(decoded.passCountOverride, 4);
  assert.equal(decoded.levelingPatchSizeMm, 1.6);
  assert.equal(decoded.passDepositionMode, 'sequential');
  assert.equal(decoded.levelingViscosityModel, 'krieger_dougherty');
});

test('recipeUrlCodec gracefully ignores malformed or absent recipe hashes', () => {
  assert.equal(decodeRecipePatchFromHash('#stage=jetting'), null);
  assert.equal(decodeRecipePatchFromHash('#stage=leveling&r=%7Bbad-json'), null);
});
