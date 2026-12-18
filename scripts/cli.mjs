#!/usr/bin/env node
/**
 * OpenJetTwin Headless CLI Runner (`scripts/cli.mjs`).
 *
 * Run with Node 22+:
 *   node --experimental-strip-types scripts/cli.mjs run --preset presets/generic_400npi_sharedwall_2pl.json
 *   node --experimental-strip-types scripts/cli.mjs sweep --preset presets/generic_400npi_sharedwall_2pl.json \
 *     --param contactAngleDeg --values 0.5,2,8,18 --format csv
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createHeadlessControlsFromPreset,
  evaluateLevelingAtTime,
  solveCoupledTwin,
} from '../src/core/index.ts';

function printHelp() {
  console.log(`OpenJetTwin Headless CLI

Usage:
  openjettwin run --preset <file> [--job <file>] [--time-ms <num>] [--mode simultaneous|sequential] [--out <file>]
  openjettwin sweep --preset <file> --param <field> --values <v1,v2,...> [--time-ms <num>] [--mode simultaneous|sequential] [--format json|csv] [--out <file>]

Examples:
  node --experimental-strip-types scripts/cli.mjs run --preset presets/generic_400npi_sharedwall_2pl.json --time-ms 1000
  node --experimental-strip-types scripts/cli.mjs sweep --preset presets/generic_400npi_sharedwall_2pl.json --param scanSpeedMmS --values 80,120,160,200 --format csv
`);
}

function parseArgs(argv) {
  const cmd = argv[0];
  const flags = {};
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      flags.help = true;
    } else if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    }
  }
  return { cmd, flags };
}

function setNestedOrControlValue(controls, pathStr, rawVal) {
  const num = Number(rawVal);
  const parsed =
    rawVal === 'true'
      ? true
      : rawVal === 'false'
        ? false
        : Number.isFinite(num) && rawVal.trim() !== ''
          ? num
          : rawVal;
  const parts = pathStr.split('.');
  let cur = controls;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') {
      cur[parts[i]] = {};
    }
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = parsed;
}

function summarizeRun(snapshot, timeMs) {
  const frame = evaluateLevelingAtTime(snapshot.levelingField, timeMs);
  const dryFrame = evaluateLevelingAtTime(snapshot.levelingField, timeMs, {
    dryCured: true,
  });
  return {
    presetId: snapshot.preset.preset_id,
    solveDurationMs: Number(snapshot.solveDurationMs.toFixed(3)),
    passDepositionMode: snapshot.levelingField.passDepositionMode ?? 'simultaneous',
    viscosityModel: snapshot.levelingField.viscosityModel ?? 'exponential',
    mainDropVolumePl: Number(snapshot.scale1.mainDropVolumePl.toFixed(3)),
    initialVelocityMS: Number(snapshot.scale1.initialVelocityMS.toFixed(3)),
    zNumber: Number(snapshot.scale1.zNumber.toFixed(3)),
    jettingRegime: snapshot.scale1.regime,
    passCount: snapshot.swathPlan.passCount,
    landedDots: snapshot.scale4.dots.length,
    landingRmsErrorUm: Number(snapshot.scale4.landingRmsErrorUm.toFixed(3)),
    filmRegime: snapshot.levelingField.filmRegime,
    wettedCoveragePct: Number(snapshot.levelingField.wettedCoveragePct.toFixed(2)),
    coalescenceConnectivityPct: Number(
      snapshot.levelingField.coalescenceConnectivityPct.toFixed(2)
    ),
    timeMs,
    wetPvNm: Number(frame.peakToValleyNm.toFixed(2)),
    wetRaNm: Number(frame.roughnessRaNm.toFixed(2)),
    planarizationRatioPct: Number(frame.planarizationRatioPct.toFixed(2)),
    arealMeanWetThicknessNm: Number(frame.arealMeanWetThicknessNm.toFixed(2)),
    arealMeanDryThicknessNm: Number(dryFrame.arealMeanDryThicknessNm.toFixed(2)),
    dryPvNm: Number(dryFrame.peakToValleyNm.toFixed(2)),
    volumeConservationErrorPct: Number(
      frame.volumeConservationErrorPct.toFixed(4)
    ),
  };
}

function toCsv(rows) {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => String(r[h] ?? '')).join(','));
  }
  return lines.join('\n') + '\n';
}

function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  if (!cmd || flags.help || cmd === '--help' || cmd === '-h') {
    printHelp();
    process.exit(0);
  }

  if (!flags.preset) {
    console.error('Error: --preset <path> is required.');
    process.exit(1);
  }

  const presetPath = resolve(process.cwd(), String(flags.preset));
  const preset = JSON.parse(readFileSync(presetPath, 'utf8'));
  const baseControls = createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock');

  if (flags.job) {
    const jobPath = resolve(process.cwd(), String(flags.job));
    baseControls.importedJob = JSON.parse(readFileSync(jobPath, 'utf8'));
  }
  if (flags.mode === 'sequential' || flags.mode === 'simultaneous') {
    baseControls.passDepositionMode = flags.mode;
    if (flags.mode === 'sequential') {
      baseControls.levelingViscosityModel = 'krieger_dougherty';
    }
  }

  const timeMs = flags['time-ms'] !== undefined ? Number(flags['time-ms']) : 1000;

  if (cmd === 'run') {
    const snap = solveCoupledTwin(preset, baseControls);
    const out = JSON.stringify(summarizeRun(snap, timeMs), null, 2) + '\n';
    if (flags.out) {
      writeFileSync(resolve(process.cwd(), String(flags.out)), out, 'utf8');
    } else {
      process.stdout.write(out);
    }
    return;
  }

  if (cmd === 'sweep') {
    if (!flags.param || !flags.values) {
      console.error('Error: sweep requires --param <field> and --values <v1,v2,...>.');
      process.exit(1);
    }
    const param = String(flags.param);
    const values = String(flags.values)
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const rows = values.map((rawVal) => {
      const ctrl = structuredClone(baseControls);
      setNestedOrControlValue(ctrl, param, rawVal);
      const snap = solveCoupledTwin(preset, ctrl);
      return {
        param,
        value: Number.isFinite(Number(rawVal)) ? Number(rawVal) : rawVal,
        ...summarizeRun(snap, timeMs),
      };
    });
    const format = flags.format === 'csv' ? 'csv' : 'json';
    const out = format === 'csv' ? toCsv(rows) : JSON.stringify(rows, null, 2) + '\n';
    if (flags.out) {
      writeFileSync(resolve(process.cwd(), String(flags.out)), out, 'utf8');
    } else {
      process.stdout.write(out);
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main();
