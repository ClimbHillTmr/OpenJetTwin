import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createHeadlessControlsFromPreset,
  evaluateLevelingAtTime,
  solveCoupledTwin,
  type PrintheadPreset,
} from '../src/core/index.ts';

test('Headless Core SDK runs in pure Node with zero DOM globals', () => {
  assert.equal(typeof (globalThis as Record<string, unknown>).window, 'undefined');
  const presetPath = resolve(
    process.cwd(),
    'presets/generic_400npi_sharedwall_2pl.json'
  );
  const preset = JSON.parse(readFileSync(presetPath, 'utf8')) as PrintheadPreset;
  const controls = createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock');
  const snap = solveCoupledTwin(preset, controls);
  const frame = evaluateLevelingAtTime(snap.levelingField, 1000);

  assert.ok(snap.scale1.mainDropVolumePl > 0.5);
  assert.ok(snap.scale4.dots.length > 0);
  assert.ok(frame.volumeConservationErrorPct < 0.5);
});

test('Headless CLI supports run (JSON) and sweep (CSV) commands', () => {
  const cliPath = resolve(process.cwd(), 'scripts/cli.mjs');
  const presetArg = 'presets/generic_400npi_sharedwall_2pl.json';

  const runStdout = execFileSync(
    process.execPath,
    [
      '--experimental-strip-types',
      cliPath,
      'run',
      '--preset',
      presetArg,
      '--time-ms',
      '1000',
      '--mode',
      'sequential',
    ],
    { encoding: 'utf8' }
  );
  const runJson = JSON.parse(runStdout);
  assert.equal(runJson.presetId, 'generic_400npi_sharedwall_2pl');
  assert.equal(runJson.passDepositionMode, 'sequential');
  assert.ok(runJson.landedDots > 0);
  assert.ok(runJson.volumeConservationErrorPct < 0.5);

  const sweepStdout = execFileSync(
    process.execPath,
    [
      '--experimental-strip-types',
      cliPath,
      'sweep',
      '--preset',
      presetArg,
      '--param',
      'contactAngleDeg',
      '--values',
      '1,4,16',
      '--format',
      'csv',
    ],
    { encoding: 'utf8' }
  );
  const lines = sweepStdout.trim().split('\n');
  assert.equal(lines.length, 4, 'header + 3 sweep rows');
  assert.ok(lines[0].startsWith('param,value,presetId'));
});
