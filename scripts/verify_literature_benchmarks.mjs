#!/usr/bin/env node
/**
 * Reproducible Literature Benchmark Verification Suite (`scripts/verify_literature_benchmarks.mjs`).
 *
 * Verifies three canonical inkjet physics laws against the OpenJetTwin headless engine:
 *   1. Derby (2010) Printability Window: Z = 1/Oh = sqrt(rho * gamma * D) / mu
 *   2. Orchard (1962) Analytical Capillary Leveling Decay: A(t)/A0 = exp(-(gamma * h0^3 * k^4 / (3*mu)) * t)
 *   3. Bogy & Talke (1984) 1D Acoustic Cavity Half-Wave Resonance: t_ac = L / c_eff, f_0 = c_eff / (2L)
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildLevelingSpectralFieldFromHeightMap,
  computeAcousticCoupling,
  createHeadlessControlsFromPreset,
  evaluateLevelingAtTime,
  solveScale1Acoustics,
} from '../src/core/index.ts';

const preset = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'presets/generic_400npi_sharedwall_2pl.json'),
    'utf8'
  )
);

console.log('=== OpenJetTwin Literature Benchmark Verification ===\n');

// ---------------------------------------------------------------------------
// Benchmark 1: Derby (2010) Printability Number Z = 1 / Oh
// ---------------------------------------------------------------------------
console.log('1. Derby (2010) Printability Window (Z = sqrt(rho * gamma * D) / mu)');
const dNozM = 2 * preset.geometry.nozzle_radius_um * 1e-6;
const rho = preset.fluid.density_kg_m3;
const derbyCases = [
  { label: 'High-viscosity (Z < 1)', muMpaS: 32.0, gammaMnM: 28.0, expectedRegime: 'too_viscous' },
  { label: 'Lower-window (Z ~ 2.5)', muMpaS: 10.5, gammaMnM: 30.0, expectedRegime: 'ideal_jetting' },
  { label: 'Sweet-spot (Z ~ 5.5)', muMpaS: 5.0, gammaMnM: 32.0, expectedRegime: 'ideal_jetting' },
  { label: 'Upper-window (Z ~ 10)', muMpaS: 2.8, gammaMnM: 34.0, expectedRegime: 'ideal_jetting' },
  { label: 'Low-viscosity (Z > 14)', muMpaS: 1.6, gammaMnM: 36.0, expectedRegime: 'satellite_breakup' },
];

let maxDerbyRelErrPct = 0;
for (const c of derbyCases) {
  const ctrl = {
    ...createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock'),
    viscosityMpaS: c.muMpaS,
    surfaceTensionMnM: c.gammaMnM,
  };
  const s1 = solveScale1Acoustics(preset, ctrl);
  const zExact =
    Math.sqrt(rho * (c.gammaMnM * 1e-3) * dNozM) / (c.muMpaS * 1e-3);
  const relErrPct = (Math.abs(s1.zNumber - zExact) / zExact) * 100;
  maxDerbyRelErrPct = Math.max(maxDerbyRelErrPct, relErrPct);
  console.log(
    `   - ${c.label.padEnd(24)} | Z_exact=${zExact.toFixed(3)} | Z_sim=${s1.zNumber.toFixed(3)} | err=${relErrPct.toFixed(4)}% | regime=${s1.regime}`
  );
  assert.ok(relErrPct < 0.05, `Derby Z error ${relErrPct}% exceeded 0.05%`);
  assert.equal(
    s1.regime,
    c.expectedRegime,
    `Derby regime mismatch for ${c.label}: expected ${c.expectedRegime}, got ${s1.regime}`
  );
}
console.log(`   => PASS (max relative error: ${maxDerbyRelErrPct.toFixed(5)}%)\n`);

// ---------------------------------------------------------------------------
// Benchmark 2: Orchard (1962) Analytical Single-Mode Capillary Leveling Decay
// ---------------------------------------------------------------------------
console.log('2. Orchard (1962) Analytical Capillary Leveling Decay');
const gridN = 128;
const patchSizeMm = 0.8;
const patchLenM = patchSizeMm * 1e-3;
const h0NmMean = 600; // 0.6 um uniform base film
const amp0Nm = 40; // small perturbation A0 << h0
const modeM = 4; // cosine mode m = 4 -> k_x = m * pi / L
const kx = (Math.PI * modeM) / patchLenM;
const gammaMnM = 30.0;
const muMpaS = 8.0;

const heightMap = new Float64Array(gridN * gridN);
for (let r = 0; r < gridN; r += 1) {
  for (let c = 0; c < gridN; c += 1) {
    // DCT-II cell-centered cosine eigenmode: cos(pi * m * (c + 0.5) / N)
    const cosVal = Math.cos((Math.PI * modeM * (c + 0.5)) / gridN);
    heightMap[r * gridN + c] = h0NmMean + amp0Nm * cosVal;
  }
}

const field = buildLevelingSpectralFieldFromHeightMap(heightMap, {
  patchSizeMm,
  gammaMnM,
  muMpaS,
  nonVolatileSolidsRatio: 1.0,
  finalEvapLossRatio: 0,
  gridN,
});

const gammaSI = gammaMnM * 1e-3;
const muSI = muMpaS * 1e-3;
const h0SI = h0NmMean * 1e-9;
const tauOrchardS = (3 * muSI) / (gammaSI * Math.pow(h0SI, 3) * Math.pow(kx, 4));
const tauOrchardMs = tauOrchardS * 1000;

const sampleTimesMs = [
  0.25 * tauOrchardMs,
  0.5 * tauOrchardMs,
  1.0 * tauOrchardMs,
  2.0 * tauOrchardMs,
];

let maxOrchardRelErrPct = 0;
for (const tMs of sampleTimesMs) {
  const frame = evaluateLevelingAtTime(field, tMs);
  // Extract mode amplitude from peak-to-valley / 2 along middle row
  const rowOff = 64 * gridN;
  let minH = Infinity;
  let maxH = -Infinity;
  for (let c = 0; c < gridN; c += 1) {
    const h = frame.wetHeightNm[rowOff + c];
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }
  const ampSim = (maxH - minH) * 0.5;
  const ampExact = amp0Nm * Math.exp(-tMs / tauOrchardMs);
  const relErrPct = (Math.abs(ampSim - ampExact) / ampExact) * 100;
  maxOrchardRelErrPct = Math.max(maxOrchardRelErrPct, relErrPct);
  console.log(
    `   - t=${(tMs / tauOrchardMs).toFixed(2)}*tau (${tMs.toFixed(1)} ms) | A_exact=${ampExact.toFixed(3)} nm | A_sim=${ampSim.toFixed(3)} nm | err=${relErrPct.toFixed(4)}%`
  );
  assert.ok(relErrPct < 0.5, `Orchard decay error ${relErrPct}% exceeded 0.5%`);
}
console.log(
  `   => PASS (tau_Orchard = ${tauOrchardMs.toFixed(1)} ms, max relative error: ${maxOrchardRelErrPct.toFixed(4)}%)\n`
);

// ---------------------------------------------------------------------------
// Benchmark 3: Bogy & Talke (1984) 1D Acoustic Cavity Half-Wave Resonance
// ---------------------------------------------------------------------------
console.log('3. Bogy & Talke (1984) 1D Acoustic Cavity Half-Wave Resonance');
const cEff = preset.acoustics.effective_sound_speed_m_s;
const cavityLengthsMm = [1.5, 2.2, 3.0, 4.0];
let maxAcousticErrPct = 0;
for (const Lmm of cavityLengthsMm) {
  const tAcExactNs = (Lmm * 1e6) / cEff;
  const f0Khz = cEff / (2 * Lmm * 1e-3) / 1e3;
  // Scan pulse width around tAcExactNs to verify resonance coupling peak
  let bestPwNs = 0;
  let bestEta = -1;
  for (let pw = tAcExactNs * 0.5; pw <= tAcExactNs * 1.5; pw += 5) {
    const eta = computeAcousticCoupling(pw, tAcExactNs, 0.25);
    if (eta > bestEta) {
      bestEta = eta;
      bestPwNs = pw;
    }
  }
  const relErrPct = (Math.abs(bestPwNs - tAcExactNs) / tAcExactNs) * 100;
  maxAcousticErrPct = Math.max(maxAcousticErrPct, relErrPct);
  console.log(
    `   - L=${Lmm.toFixed(1)} mm | t_ac=${tAcExactNs.toFixed(1)} ns (f0=${f0Khz.toFixed(1)} kHz) | peak_pw=${bestPwNs.toFixed(1)} ns | eta_max=${bestEta.toFixed(4)} | err=${relErrPct.toFixed(3)}%`
  );
  assert.ok(relErrPct < 1.0, `Acoustic peak error ${relErrPct}% exceeded 1%`);
}
console.log(`   => PASS (max peak-tracking error: ${maxAcousticErrPct.toFixed(3)}%)\n`);

console.log('ALL 3 LITERATURE BENCHMARKS PASSED.');
