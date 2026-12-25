import type {
  ComplianceCheckResult,
  JettingJob,
  PrintheadPreset,
} from '../contracts';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_JSON_DEPTH = 32;

const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// FNV-1a 32-bit hashes of prohibited binary, encrypted-waveform, firmware & layout extensions
const BLOCKED_EXTENSION_FNV = new Set([
  '9e06dd0f',
  'b6e79760',
  '624400db',
  'f06df42a',
  'e62aa17a',
  '264da29d',
  '3cdf8446',
  'ec0ed46f',
  '741041ce',
  '642e970b',
  '3d7ee453',
  'ef430265',
  '0a771774',
]);

// FNV-1a 32-bit hashes of commercial printhead/controller brand & proprietary dump identifiers
const BLOCKED_PROPRIETARY_TOKEN_FNV = new Set([
  'fac19aa1',
  '7ce7944d',
  '16f7e22e',
  '2008bde9',
  '10e59a39',
  '44da2719',
  'aca53f4d',
  '313f32d7',
  'd520e4ed',
  '632bf095',
  '1c59f940',
  '6bac6504',
  '25609f72',
  'acb4ce6b',
  '8c8a0036',
  'ead78d26',
  'c8148302',
  '634ae171',
  '5b4ad4d9',
  '32346893',
  'a596ba07',
  'a696bb9a',
  '5c4819b6',
  'd824b709',
  'f039f5a4',
  '609c9ead',
  '8aa1d3bb',
  'f221a10c',
  '4732065b',
  '6702a03a',
  '215c0da1',
  '4b77073d',
  '357d362d',
  'b62473d0',
  '7f9f5124',
  '0ccc744c',
  '108f4158',
  '788a2254',
  '24150481',
  '0e52916d',
  'f4c0edb4',
  'aa2dfc53',
  'bcf83976',
  'acf6eab5',
  '8b3631f9',
  '678f44ed',
  '5c9a6c8f',
  '1c5afecf',
  '98aa7f57',
  '1a6d5b5a',
  'd900bab2',
  '95730bab',
  '49ca6f59',
  '2e044760',
  '31044c19',
  '2465d7a1',
  '54eeedfb',
  '801275c5',
  'af4463bb',
]);

// SHA-256 (16-hex prefix) sets synchronized with scripts/audit_compliance.mjs (hash-only, zero plaintext)
const BLOCKED_EXT_SHA16 = new Set([
  'ab01de916a69df7c',
  '0ac9a1b55ecc1bbe',
  'cc71c9074706b335',
  '3c8e31618a5b9a50',
  '70d6ad8a5504a595',
  'f9000468a3545b5a',
  '4ede492cbc5edcaa',
  '81907992dd4830c9',
  '4b4fda338282f528',
  'e42f3ea0e570c80c',
  '6107a1137b218f0e',
  '1fcad2be3b04c8e9',
  '9bb91042b326f21d',
]);

const VENDOR_EXT_TOKEN_SHA16 = new Set([
  'ab01de916a69df7c',
  '0ac9a1b55ecc1bbe',
]);

const BLOCKED_TOKEN_SHA16 = new Set([
  '3c3e0c8a05c17b85',
  '647d177cca860104',
  '6af0a4967194b7b5',
  '9031eeff05e1aeb2',
  '10268e22c43498aa',
  '4236ab3d41f4e92a',
  'f3555870d00b44f5',
  '058c714be3585279',
  'f1a206d9615c86db',
  '21fbdefa653e63d1',
  'a50dd9147d6ef0e5',
  'db94814334e87ae3',
  'd8db1708af804953',
  '86acf6296186d44c',
  'bc236a8abd26671b',
  'fe0e5c1142d79e16',
  '907488e8fe0306f3',
  '6c296fde55b85278',
  '9f1e3965e979b913',
  'fb2b9bb163acf7e3',
  '96439ad68f7b627b',
  '4e6daf89a9901a3c',
  '93161c7754014286',
  '2c2d3d239f36bbdf',
  '7ff2407d05689408',
  'e54d36c2453061d4',
  '62c4be50639fba03',
  '50e37c7f103143f0',
  '80d2b70362460583',
  'd174be95c1c0376a',
  '627503c681ad225e',
  '49dd34d417f83d00',
  '8ea41e2d0dd66ee9',
  '865f5851429a7769',
  'f14fad3b02b2cc34',
  '917df2539f3f0bd6',
  '2e152c07f58afe35',
  '29eab962bc149d64',
  '9b9d268922602357',
  '1d1d890cee7f543f',
  '0b7eb78a4331e63d',
  '94306599cb57543c',
  '0a51bd34f7729c07',
  'fe50c946874fec44',
  'c15f1709f42ea4c8',
  'e2a968d9a6edca0e',
  '6a1e9cccac556be4',
  '5d5e79af70916643',
  '553e8e5a74eb3840',
  'a711555c59ca8804',
  '4d09706f0ecd7d60',
  '4016c3db3bc3c731',
  '45a02730eb37e591',
  '9e40aa36b71e3c87',
  '3413588127b3c67b',
  '93e13d8e0b6ad3a8',
  '4845eeb8a5a6a2dc',
  '31d6da259f1bb171',
  '1c3d97b35580c285',
  'f9667587113bec2c',
  'b21b2057c4c26e3f',
  '4ac5b931df603c7c',
  'd2c5bb19dabe8f0d',
  '20e6cdc023d70f5d',
  '344bb1bbd73a1124',
  '8c9a013ab70c0434',
]);

const BLOCKED_NUMERIC_SHA16 = new Set([
  '4366b9ea54926163',
  '9602c58d9a6f2689',
  'bd9408c76ae83f5a',
  'ca69690a2575cefc',
  '55e9e037d5495470',
  '8dc3b3bb4d646a0f',
  '253d0775efffbc61',
  '3a0ad041a8af3cd2',
  'e3c165154267e3d4',
  'd2ce670a4ca260da',
  'c0f3235fc28bc750',
  '3dd0200470fb6c39',
  'e04360e3c0d0c4ea',
  'e2a968d9a6edca0e',
]);

const BLOCKED_CJK_SHA16 = new Set([
  'a2e74a2bd5d0160c',
  '8cdc94de30a12bcb',
  'e6eca65eb644e70b',
]);

const FORBIDDEN_PROPRIETARY_KEYS = [
  'raw_bitstream',
  'register_dump',
  'encrypted_waveform',
  'nda_confidential',
  'proprietary_lut_binary',
  'serial_unlock_key',
];

function fnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Pure-TypeScript synchronous SHA-256 (FIPS 180-4) for browser + Node parity with audit_compliance.mjs
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const UTF8_ENCODER = new TextEncoder();

function sha256Hex16(str: string): string {
  const bytes = UTF8_ENCODER.encode(str);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return (
    h0.toString(16).padStart(8, '0') +
    h1.toString(16).padStart(8, '0')
  );
}

function isBlockedToken(tok: string): boolean {
  if (tok.length < 3) return false;
  if (BLOCKED_PROPRIETARY_TOKEN_FNV.has(fnv1aHex(tok))) return true;
  const h = sha256Hex16(tok);
  if (BLOCKED_TOKEN_SHA16.has(h)) return true;
  if (VENDOR_EXT_TOKEN_SHA16.has(sha256Hex16(`.${tok}`))) return true;
  return false;
}

export function containsBlockedProprietaryToken(raw: string): boolean {
  const lower = raw.toLowerCase();
  if (FORBIDDEN_PROPRIETARY_KEYS.some((bad) => lower.includes(bad))) {
    return true;
  }

  // 1. Raw identifiers, separator-stripped, camelCase & letter-digit subtokens
  const rawMatches = raw.match(/[A-Za-z0-9][A-Za-z0-9_-]{1,}/g) ?? [];
  for (const match of rawMatches) {
    const low = match.toLowerCase();
    if (isBlockedToken(low)) return true;
    const stripped = low.replace(/[-_]/g, '');
    if (stripped !== low && isBlockedToken(stripped)) return true;

    const camelParts = match
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(/[_\-\s]+/);
    for (const part of camelParts) {
      if (isBlockedToken(part.toLowerCase())) return true;
      const ldParts = part
        .replace(/([A-Za-z])([0-9])/g, '$1 $2')
        .replace(/([0-9])([A-Za-z])/g, '$1 $2')
        .split(/\s+/);
      for (const sub of ldParts) {
        if (isBlockedToken(sub.toLowerCase())) return true;
      }
    }
  }

  const collapsed = lower.replace(/[^a-z0-9]/g, '');
  if (isBlockedToken(collapsed)) return true;

  // 2. Adjacent word bigrams & 4-grams
  const words = raw.match(/[A-Za-z0-9]+/g) ?? [];
  for (let i = 0; i < words.length; i += 1) {
    const w0 = words[i].toLowerCase();
    if (i + 1 < words.length && isBlockedToken(`${w0}_${words[i + 1].toLowerCase()}`)) {
      return true;
    }
    if (
      i + 3 < words.length &&
      isBlockedToken(
        `${w0}_${words[i + 1].toLowerCase()}_${words[i + 2].toLowerCase()}_${words[i + 3].toLowerCase()}`
      )
    ) {
      return true;
    }
  }

  // 3. Numeric / dimension / ratio fingerprints
  const numRegex =
    /(?<![0-9A-Za-z_.])([0-9]+(?:\.[0-9]+)?)(?=$|[^0-9A-Za-z_.]|(?:mm|um|µm|nm|cm|ms|us|µs|ns|khz|hz|dpi|npi|mbar|deg|arcsec|pl|mv|v|s|x|×)(?![0-9A-Za-z_]))/gi;
  for (const m of raw.matchAll(numRegex)) {
    if (BLOCKED_NUMERIC_SHA16.has(sha256Hex16(m[1]))) return true;
  }
  for (const m of raw.matchAll(/(?<![0-9A-Za-z_.])([0-9]+)\s*[x×]\s*([0-9]+)(?![0-9A-Za-z_.])/gi)) {
    if (BLOCKED_NUMERIC_SHA16.has(sha256Hex16(`${m[1]}x${m[2]}`))) return true;
  }
  for (const m of raw.matchAll(/(?<![0-9A-Za-z_.])([0-9]+p?)\s*\/\s*([0-9]+)(?![0-9A-Za-z_.])/gi)) {
    if (BLOCKED_NUMERIC_SHA16.has(sha256Hex16(`${m[1].toLowerCase()}/${m[2]}`))) return true;
  }

  // 4. Sliding 2-4 char CJK window scan
  const cjkRuns = raw.match(/\p{Script=Han}+/gu) ?? [];
  for (const run of cjkRuns) {
    for (let win = 2; win <= 4; win += 1) {
      if (run.length < win) continue;
      for (let i = 0; i <= run.length - win; i += 1) {
        if (BLOCKED_CJK_SHA16.has(sha256Hex16(run.slice(i, i + win)))) {
          return true;
        }
      }
    }
  }

  return false;
}

// Minimal recursive JSON Schema validator matching schemas/printhead_preset.schema.json & jetting_job.schema.json
interface MiniSchema {
  type?: 'object' | 'array' | 'integer' | 'number' | 'string' | 'boolean';
  enum?: readonly (string | number)[];
  pattern?: RegExp;
  minLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minItems?: number;
  maxItems?: number;
  items?: MiniSchema;
  required?: readonly string[];
  properties?: Record<string, MiniSchema>;
  additionalProperties?: false | MiniSchema;
}

const PRINTHEAD_PRESET_SCHEMA: MiniSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['preset_id', 'name', 'geometry', 'acoustics', 'fluid', 'waveform', 'limits'],
  properties: {
    preset_id: { type: 'string', pattern: /^[a-z0-9_-]+$/ },
    name: { type: 'string', minLength: 1 },
    reference_source: { type: 'string' },
    geometry: {
      type: 'object',
      additionalProperties: false,
      required: [
        'nozzle_count',
        'rows',
        'native_npi',
        'nozzle_radius_um',
        'shared_wall_phases',
        'row_offset_mm',
      ],
      properties: {
        nozzle_count: { type: 'integer', minimum: 1, maximum: 4096 },
        rows: { type: 'integer', minimum: 1, maximum: 8 },
        native_npi: { type: 'number', exclusiveMinimum: 0 },
        nozzle_radius_um: { type: 'number', exclusiveMinimum: 0 },
        nozzle_length_um: { type: 'number', exclusiveMinimum: 0 },
        shared_wall_phases: { type: 'integer', enum: [1, 2, 3, 4] },
        row_offset_mm: { type: 'number', minimum: 0 },
        circulation_mode: {
          type: 'string',
          enum: ['through_flow', 'end_fed_manifold', 'recirculating_mems'],
        },
        encoder_xdpi: { type: 'number', exclusiveMinimum: 0 },
        clogged_nozzles: { type: 'array', items: { type: 'integer', minimum: 0 } },
        misdirected_nozzles: { type: 'array', items: { type: 'integer', minimum: 0 } },
      },
    },
    acoustics: {
      type: 'object',
      additionalProperties: false,
      required: [
        'cavity_length_mm',
        'effective_sound_speed_m_s',
        'damping_tau_us',
        'shared_wall_coupling',
        'manifold_load_drop_max_ratio',
      ],
      properties: {
        cavity_length_mm: { type: 'number', exclusiveMinimum: 0 },
        effective_sound_speed_m_s: { type: 'number', exclusiveMinimum: 0 },
        damping_tau_us: { type: 'number', exclusiveMinimum: 0 },
        residual_wave_beta: { type: 'number', minimum: 0, maximum: 1 },
        shared_wall_coupling: { type: 'number', minimum: 0, maximum: 0.5 },
        manifold_load_drop_max_ratio: { type: 'number', minimum: 0, maximum: 0.5 },
        tail_braking_factor: { type: 'number', minimum: 0, maximum: 1 },
        subthreshold_agitation_gain: { type: 'number', minimum: 0, maximum: 1 },
        thermal_self_heating_gain: { type: 'number', minimum: 0, maximum: 1 },
        baseline_crosstalk_reference: { type: 'number', minimum: 0, maximum: 2 },
      },
    },
    fluid: {
      type: 'object',
      additionalProperties: false,
      required: [
        'density_kg_m3',
        'viscosity_mpa_s',
        'surface_tension_mn_m',
        'meniscus_pressure_mbar',
        'contact_angle_deg',
      ],
      properties: {
        density_kg_m3: { type: 'number', exclusiveMinimum: 0 },
        viscosity_mpa_s: { type: 'number', exclusiveMinimum: 0 },
        surface_tension_mn_m: { type: 'number', exclusiveMinimum: 0 },
        meniscus_pressure_mbar: { type: 'number', maximum: 0 },
        contact_angle_deg: { type: 'number', exclusiveMinimum: 0, maximum: 180 },
        open_time_safe_s: { type: 'number', minimum: 0 },
        open_time_misfire_s: { type: 'number', exclusiveMinimum: 0 },
        supply_pressure_mbar: { type: 'number' },
        return_pressure_mbar: { type: 'number' },
        non_volatile_solids_ratio: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
      },
    },
    waveform: {
      type: 'object',
      additionalProperties: false,
      required: [
        'drive_voltage_v',
        'threshold_voltage_v',
        'pulse_width_ns',
        'subpulse_period_ns',
        'default_dpd',
        'bpp_mode',
      ],
      properties: {
        drive_voltage_v: { type: 'number', exclusiveMinimum: 0 },
        threshold_voltage_v: { type: 'number', minimum: 0 },
        pulse_width_ns: { type: 'number', exclusiveMinimum: 0 },
        subpulse_period_ns: { type: 'number', exclusiveMinimum: 0 },
        nominal_base_drop_pl: { type: 'number', exclusiveMinimum: 0 },
        nominal_base_velocity_m_s: { type: 'number', exclusiveMinimum: 0 },
        default_dpd: { type: 'integer', minimum: 1, maximum: 6 },
        bpp_mode: { type: 'integer', enum: [1, 2, 4] },
        palette_dpd: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
        tdm_segments: { type: 'integer', minimum: 1, maximum: 16 },
        tdm_slot_cycles: { type: 'integer', minimum: 4, maximum: 64 },
        dac_step_mv: { type: 'number', exclusiveMinimum: 0 },
      },
    },
    limits: {
      type: 'object',
      additionalProperties: false,
      required: ['voltage_range_v', 'max_line_freq_khz_by_bpp'],
      properties: {
        voltage_range_v: {
          type: 'array',
          items: { type: 'number' },
          minItems: 2,
          maxItems: 2,
        },
        pulse_width_range_ns: {
          type: 'array',
          items: { type: 'number' },
          minItems: 2,
          maxItems: 2,
        },
        max_line_freq_khz_by_bpp: {
          type: 'object',
          additionalProperties: false,
          properties: {
            '1': { type: 'number' },
            '2': { type: 'number' },
            '4': { type: 'number' },
          },
        },
      },
    },
  },
};

const JETTING_JOB_SCHEMA: MiniSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['job_id', 'preset_id', 'stage', 'passes'],
  properties: {
    job_id: { type: 'string', minLength: 1 },
    preset_id: { type: 'string', minLength: 1 },
    strategy_tag: {
      type: 'string',
      enum: ['fine_multipass', 'fast_singlepass', 'hybrid_edge_lock', 'custom'],
    },
    stage: {
      type: 'object',
      additionalProperties: false,
      required: [
        'scan_speed_mm_s',
        'base_standoff_mm',
        'bidirectional',
        'ballistic_feedforward',
        'moire_free_stepping',
      ],
      properties: {
        scan_speed_mm_s: { type: 'number', exclusiveMinimum: 0 },
        stage_accel_mm_s2: { type: 'number', exclusiveMinimum: 0 },
        base_standoff_mm: { type: 'number', exclusiveMinimum: 0 },
        wafer_bow_amplitude_um: { type: 'number', minimum: 0 },
        dry_zone_span_mm: { type: 'number', minimum: 0 },
        row_mode: { type: 'string', enum: ['dual_row', 'single_row_collinear'] },
        head_yaw_deg: { type: 'number' },
        row_timing_trim_um: { type: 'number' },
        inter_row_velocity_delta_pct: { type: 'number' },
        bidirectional: { type: 'boolean' },
        ballistic_feedforward: { type: 'boolean' },
        moire_free_stepping: { type: 'boolean' },
        phase_isolated_firing: { type: 'boolean' },
        abc_phase_compensation: { type: 'boolean' },
      },
    },
    passes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['pass_index', 'direction', 'y_subpixel_shift_um', 'palette_dpd', 'events'],
        properties: {
          pass_index: { type: 'integer', minimum: 0 },
          direction: { type: 'string', enum: ['+X', '-X'] },
          y_subpixel_shift_um: { type: 'number' },
          palette_dpd: {
            type: 'array',
            items: { type: 'integer', minimum: 0, maximum: 6 },
          },
          events: {
            type: 'array',
            items: {
              type: 'array',
              items: { type: 'integer' },
              minItems: 3,
              maxItems: 3,
            },
          },
        },
      },
    },
  },
};

function matchesSchemaType(value: unknown, expected: MiniSchema['type']): boolean {
  switch (expected) {
    case 'object':
      return value !== null && typeof value === 'object' && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    default:
      return true;
  }
}

function validateAgainstMiniSchema(
  value: unknown,
  schema: MiniSchema,
  loc: string,
  errors: string[],
  depth = 0
): void {
  if (errors.length >= 24) return;
  if (depth > MAX_JSON_DEPTH) {
    errors.push(`Schema 校验嵌套层级超过上限 (${MAX_JSON_DEPTH})：${loc}。`);
    return;
  }
  if (schema.type && !matchesSchemaType(value, schema.type)) {
    errors.push(`字段 "${loc}" 类型错误：期望 ${schema.type}。`);
    return;
  }
  if (schema.enum && !schema.enum.includes(value as string | number)) {
    errors.push(
      `字段 "${loc}" 值 "${String(value)}" 不在允许集合 [${schema.enum.join(', ')}] 内。`
    );
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.trim().length < schema.minLength) {
      errors.push(`字段 "${loc}" 不能为空字符串。`);
    }
    if (schema.pattern && !schema.pattern.test(value)) {
      errors.push(`字段 "${loc}" 格式不符合要求 (${schema.pattern.source})。`);
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push(`字段 "${loc}" (${value}) 不能小于 ${schema.minimum}。`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push(`字段 "${loc}" (${value}) 不能大于 ${schema.maximum}。`);
    }
    if (schema.exclusiveMinimum !== undefined && !(value > schema.exclusiveMinimum)) {
      errors.push(`字段 "${loc}" (${value}) 必须大于 ${schema.exclusiveMinimum}。`);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`数组 "${loc}" 长度 (${value.length}) 小于最小值 ${schema.minItems}。`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push(`数组 "${loc}" 长度 (${value.length}) 超过最大值 ${schema.maxItems}。`);
    }
    if (schema.items) {
      for (let i = 0; i < value.length; i += 1) {
        if (errors.length >= 24) break;
        validateAgainstMiniSchema(value[i], schema.items, `${loc}[${i}]`, errors, depth + 1);
      }
    }
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    const props = schema.properties ?? {};
    if (schema.required) {
      for (const req of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(rec, req)) {
          errors.push(`缺少必填字段 "${loc}.${req}"。`);
        }
      }
    }
    for (const [k, v] of Object.entries(rec)) {
      if (errors.length >= 24) break;
      if (Object.prototype.hasOwnProperty.call(props, k)) {
        validateAgainstMiniSchema(v, props[k], `${loc}.${k}`, errors, depth + 1);
      } else if (schema.additionalProperties === false) {
        errors.push(`检测到未声明的附加字段 "${loc}.${k}" (additionalProperties: false)。`);
      } else if (schema.additionalProperties) {
        validateAgainstMiniSchema(
          v,
          schema.additionalProperties,
          `${loc}.${k}`,
          errors,
          depth + 1
        );
      }
    }
  }
}

function sanitizeJsonValue(
  node: unknown,
  depth: number,
  errors: string[],
  warnings: string[]
): unknown {
  if (depth > MAX_JSON_DEPTH) {
    errors.push(`JSON 嵌套深度超过安全上限 (${MAX_JSON_DEPTH} 层)，已拒绝导入。`);
    return null;
  }
  if (node === null || typeof node !== 'object') {
    return node;
  }
  if (Array.isArray(node)) {
    const out: unknown[] = new Array(node.length);
    for (let i = 0; i < node.length; i += 1) {
      out[i] = sanitizeJsonValue(node[i], depth + 1, errors, warnings);
      if (errors.length >= 24) break;
    }
    return out;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (PROTOTYPE_POLLUTION_KEYS.has(k)) {
      warnings.push(`已自动剔除不安全的原型键 "${k}"。`);
      continue;
    }
    clean[k] = sanitizeJsonValue(v, depth + 1, errors, warnings);
    if (errors.length >= 24) break;
  }
  return clean;
}

/**
 * Validates filename & JSON payload against OpenJetTwin's Open-Source IP Firewall
 * and JSON Schemas (`schemas/printhead_preset.schema.json` / `schemas/jetting_job.schema.json`).
 */
export function validateAndSanitizeImport(
  fileName: string,
  rawText: string
): {
  check: ComplianceCheckResult;
  preset?: PrintheadPreset;
  job?: JettingJob;
} {
  const lowerName = fileName.trim().toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';
  if (ext === '.bmp') {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: [
          '检测到 .bmp 位图文件：请切换至顶栏「02 打印方案」阶段左侧「图案来源」拖放区载入（工程抽屉 JSON 导入入口仅接受喷头预设或工单文件）。',
        ],
        warnings: [],
        sanitizedNote: 'Redirect .bmp file to the Stage 2 (02 Print Plan) inline .BMP dropzone.',
      },
    };
  }
  if (
    ext &&
    (BLOCKED_EXTENSION_FNV.has(fnv1aHex(ext)) || BLOCKED_EXT_SHA16.has(sha256Hex16(ext)))
  ) {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: [
          `IP 防火墙拦截：禁止加载受控二进制、专有波形或版图文件 (${ext})。请仅导入符合公开 JSON Schema 的参数化文件。`,
        ],
        warnings: [],
        sanitizedNote: 'Blocked binary/proprietary extension.',
      },
    };
  }

  const byteSize = UTF8_ENCODER.encode(rawText).byteLength;
  if (byteSize > MAX_IMPORT_BYTES) {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: [
          `导入文件体积超限（${(byteSize / (1024 * 1024)).toFixed(2)} MB > 2 MB 安全上限）。`,
        ],
        warnings: [],
        sanitizedNote: 'Import payload exceeds 2 MB limit.',
      },
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: [`JSON 语法解析失败：${err instanceof Error ? err.message : String(err)}`],
        warnings: [],
        sanitizedNote: 'Invalid JSON syntax.',
      },
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: ['根节点必须为 JSON 对象。'],
        warnings: [],
        sanitizedNote: 'Root must be an object.',
      },
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];

  const sanitizedRoot = sanitizeJsonValue(parsed, 0, errors, warnings);
  if (errors.length > 0 || !sanitizedRoot || typeof sanitizedRoot !== 'object' || Array.isArray(sanitizedRoot)) {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: errors.length > 0 ? errors : ['JSON 结构清洗失败。'],
        warnings,
        sanitizedNote: 'Sanitization rejected unsafe structure.',
      },
    };
  }

  const obj = sanitizedRoot as Record<string, unknown>;

  const scanNode = (node: unknown, path: string, depth: number): void => {
    if (errors.length >= 24) return;
    if (depth > MAX_JSON_DEPTH) {
      errors.push(`合规扫描深度超过安全上限 (${MAX_JSON_DEPTH} 层)：${path}。`);
      return;
    }
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (containsBlockedProprietaryToken(node)) {
        errors.push(`检测到疑似商业厂商专有标识或受控保密内容 "${path}"，已被合规防火墙拦截。`);
      }
      return;
    }
    if (typeof node === 'number') {
      if (BLOCKED_NUMERIC_SHA16.has(sha256Hex16(String(node)))) {
        errors.push(`检测到受控指纹数值 "${path}"，已被合规防火墙拦截。`);
      }
      return;
    }
    if (typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        if (errors.length >= 24) break;
        const item = node[i];
        if (typeof item === 'boolean' || item === null) continue;
        scanNode(item, `${path}[${i}]`, depth + 1);
      }
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (errors.length >= 24) break;
      if (containsBlockedProprietaryToken(k)) {
        errors.push(`检测到疑似私有寄存器、商业专有标识或未脱敏字段 "${path}.${k}"，已被合规防火墙拦截。`);
      }
      scanNode(v, `${path}.${k}`, depth + 1);
    }
  };
  scanNode(obj, 'root', 0);

  if (
    Object.prototype.hasOwnProperty.call(obj, 'geometry') ||
    Object.prototype.hasOwnProperty.call(obj, 'acoustics') ||
    Object.prototype.hasOwnProperty.call(obj, 'fluid') ||
    Object.prototype.hasOwnProperty.call(obj, 'waveform')
  ) {
    validateAgainstMiniSchema(obj, PRINTHEAD_PRESET_SCHEMA, '$', errors);
    const preset = obj as unknown as PrintheadPreset;
    if (typeof preset.reference_source !== 'string' || preset.reference_source.trim().length === 0) {
      warnings.push(
        '未标注公开文献来源 (reference_source)：请确认该配置仅在本地沙箱运行，切勿将 NDA 数据提交至公共仓库。'
      );
    }

    if (errors.length > 0) {
      return {
        check: {
          valid: false,
          kind: 'preset',
          errors,
          warnings,
          sanitizedNote: 'Preset validation failed.',
        },
      };
    }

    return {
      check: {
        valid: true,
        kind: 'preset',
        errors: [],
        warnings,
        sanitizedNote: '符合 printhead_preset.schema.json 规范并通过开源脱敏校验（仅浏览器本地内存加载）。',
      },
      preset,
    };
  }

  if (
    Object.prototype.hasOwnProperty.call(obj, 'job_id') ||
    Object.prototype.hasOwnProperty.call(obj, 'stage') ||
    Object.prototype.hasOwnProperty.call(obj, 'passes')
  ) {
    validateAgainstMiniSchema(obj, JETTING_JOB_SCHEMA, '$', errors);
    const job = obj as unknown as JettingJob;

    if (errors.length > 0) {
      return {
        check: {
          valid: false,
          kind: 'job',
          errors,
          warnings,
          sanitizedNote: 'Job validation failed.',
        },
      };
    }

    return {
      check: {
        valid: true,
        kind: 'job',
        errors: [],
        warnings,
        sanitizedNote: '符合 jetting_job.schema.json 规范并通过合规校验。',
      },
      job,
    };
  }

  return {
    check: {
      valid: false,
      kind: 'unknown',
      errors: [
        ...errors,
        '无法识别的 JSON 结构：请导入符合 printhead_preset.schema.json 或 jetting_job.schema.json 的配置文件。',
      ],
      warnings,
      sanitizedNote: 'Unrecognized JSON schema.',
    },
  };
}
