#!/usr/bin/env node
/**
 * OpenJetTwin Hardened Hash-Only Compliance, IP Firewall & Schema Auditor
 *
 * Enforces fail-closed clean-room open-source boundaries with zero plaintext
 * deny-lists and zero self-exemption:
 * 1. Zero prohibited binary/encrypted/proprietary file extensions (SHA-256).
 * 2. Zero commercial vendor/controller/attribution tokens across all UTF-8
 *    repository files via camelCase/separator/alphanumeric subtoken splitting,
 *    adjacent word bigrams/4-grams, numeric fingerprint hashes, and CJK sliding
 *    windows (2-4 characters).
 * 3. Strict zero-dependency recursive JSON Schema validation of all
 *    `presets/*.json` against `schemas/printhead_preset.schema.json` and all
 *    `examples/*.json` against `schemas/jetting_job.schema.json`.
 * 4. All relative file/directory links in Markdown documentation resolve cleanly.
 * 5. Optional `--include-dist` scans built artifacts in `dist/` and `dist-core/`.
 * 6. Optional `--check-git` audits reachable HEAD commit messages (or `--git-range <revspec>`).
 * 7. Optional `--schema-only` enforces JSON Schema & Markdown link integrity while skipping
 *    proprietary token scans (intended for private experimental branches).
 * 8. Optional `--root <dir>` audits a specific exported directory snapshot.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const argv = process.argv.slice(2);
let INCLUDE_DIST = false;
let CHECK_GIT = false;
let SCHEMA_ONLY = false;
let ROOT = REPO_ROOT;
let GIT_RANGE = '';

for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === '--include-dist') {
    INCLUDE_DIST = true;
  } else if (arg === '--check-git') {
    CHECK_GIT = true;
  } else if (arg === '--schema-only') {
    SCHEMA_ONLY = true;
  } else if (arg === '--root' && argv[i + 1]) {
    ROOT = path.resolve(argv[i + 1]);
    i += 1;
  } else if (arg.startsWith('--root=')) {
    ROOT = path.resolve(arg.slice('--root='.length));
  } else if (arg === '--git-range' && argv[i + 1]) {
    GIT_RANGE = argv[i + 1];
    i += 1;
  } else if (arg.startsWith('--git-range=')) {
    GIT_RANGE = arg.slice('--git-range='.length);
  }
}

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist-ssr']);
if (!INCLUDE_DIST) {
  IGNORED_DIRS.add('dist');
  IGNORED_DIRS.add('dist-core');
}

// Root-scoped relative paths skipped from token content scanning
const SKIP_CONTENT_ROOT_FILES = new Set(['package-lock.json', 'tsconfig.tsbuildinfo']);

// SHA-256 (16-hex prefix) of prohibited binary / encrypted / layout file extensions
const BLOCKED_EXT_HASHES = new Set([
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

// SHA-256 (16-hex prefix) of restricted waveform extension tokens blocked in text
const VENDOR_EXT_TOKEN_HASHES = new Set([
  'ab01de916a69df7c',
  '0ac9a1b55ecc1bbe',
]);

// SHA-256 (16-hex prefix) of restricted vendor, controller, substrate & attribution tokens/phrases
const BLOCKED_TOKEN_HASHES = new Set([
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
  // SHA-256 (16-hex prefix) of restricted private-branch UI, script & preset sentinel tokens
  'b854f4aa975a1920',
  'b3f761fcdb9ce785',
  '8477cd39ddbf2246',
  'fcea09c4f5210093',
  '7a6fd17c629423c0',
  '5342bdbc541a90c1',
  'ea5ba266fa9b3160',
  '7c8418fb89b6d127',
  '63c8bbb95e90bf8a',
  '4512d08617c70fcc',
  'd34a6f1f42a1257f',
  'de1af3cac42b6acc',
  '800e627e109a4481',
  '470ee58ed3b4ca9f',
  '6a1e3914cc02304f',
  '3932ec4ce6ce1c92',
  '6cabfbd3759a7faa',
  '40c874c855c7d8c7',
  '387f472f7ea78c50',
  'caadc8ca25c87263',
  'd8e07fac10d0d607',
  'ba447a5ba5ad01db',
  'd07a053588295ef9',
]);

// SHA-256 (16-hex prefix) of restricted bare-numeric model token enforced on all
// repository files & first-party app bundles (excluded only for 3rd-party WebGL vendor chunks)
const FIRST_PARTY_TOKEN_HASHES = new Set(['8c9a013ab70c0434']);

const THIRD_PARTY_VENDOR_CHUNK_RE = /^dist\/assets\/(?:three|react)-[^/]+\.js$/;

// SHA-256 (16-hex prefix) of scrubbed calibration numeric & ratio literals
const BLOCKED_NUMERIC_HASHES = new Set([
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

// SHA-256 (16-hex prefix) of restricted 2-4 char CJK substrings
const BLOCKED_CJK_HASHES = new Set([
  'a2e74a2bd5d0160c',
  '8cdc94de30a12bcb',
  'e6eca65eb644e70b',
]);

function hash16(token) {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
}

function isBinaryBuffer(buf) {
  const probeLen = Math.min(buf.length, 8192);
  for (let i = 0; i < probeLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

const errors = [];
let scannedFiles = 0;
let scannedTextFiles = 0;
let verifiedDocLinks = 0;
let verifiedGitCommits = 0;

function scanTextContent(sourceLabel, content, categoryPrefix = 'COMPLIANCE', options = {}) {
  const isThirdPartyVendorChunk = Boolean(options.isThirdPartyVendorChunk);
  let tokenFlagged = false;
  const checkToken = (tok) => {
    if (tokenFlagged || tok.length < 3) return;
    const h = hash16(tok);
    const blocked =
      BLOCKED_TOKEN_HASHES.has(h) ||
      (!isThirdPartyVendorChunk && FIRST_PARTY_TOKEN_HASHES.has(h)) ||
      VENDOR_EXT_TOKEN_HASHES.has(hash16(`.${tok}`));
    if (blocked) {
      errors.push(
        `[${categoryPrefix}_TOKEN] ${sourceLabel} matched restricted token digest (hash=${h}, len=${tok.length}).`
      );
      tokenFlagged = true;
    }
  };

  // 1. Raw identifiers, separator-stripped forms, camelCase & letter/digit subtokens
  const rawMatches = content.match(/[A-Za-z0-9][A-Za-z0-9_-]{1,}/g) ?? [];
  for (const raw of rawMatches) {
    if (tokenFlagged) break;
    const lower = raw.toLowerCase();
    checkToken(lower);
    const stripped = lower.replace(/[-_]/g, '');
    if (stripped !== lower) checkToken(stripped);

    const camelSplit = raw
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(/[_\-\s]+/);

    for (const part of camelSplit) {
      if (tokenFlagged) break;
      if (part.length >= 3) checkToken(part.toLowerCase());
      const ldParts = part
        .replace(/([A-Za-z])([0-9])/g, '$1 $2')
        .replace(/([0-9])([A-Za-z])/g, '$1 $2')
        .split(/\s+/);
      for (const sub of ldParts) {
        if (tokenFlagged) break;
        if (sub.length >= 3) checkToken(sub.toLowerCase());
      }
    }
  }

  // 2. Adjacent word bigrams & 4-grams (catches space/punctuation-separated compounds)
  if (!tokenFlagged) {
    const words = content.match(/[A-Za-z0-9]+/g) ?? [];
    for (let i = 0; i < words.length; i += 1) {
      if (tokenFlagged) break;
      const w0 = words[i].toLowerCase();
      if (i + 1 < words.length) {
        checkToken(`${w0}_${words[i + 1].toLowerCase()}`);
      }
      if (!tokenFlagged && i + 3 < words.length) {
        checkToken(
          `${w0}_${words[i + 1].toLowerCase()}_${words[i + 2].toLowerCase()}_${words[i + 3].toLowerCase()}`
        );
      }
    }
  }

  // 3. Scrubbed numeric / dimension / ratio literals (boundary-safe against hex hashes)
  let numFlagged = false;
  const checkNumeric = (lit) => {
    if (numFlagged) return;
    const h = hash16(lit);
    if (BLOCKED_NUMERIC_HASHES.has(h)) {
      errors.push(
        `[${categoryPrefix}_NUMERIC] ${sourceLabel} matched restricted numeric fingerprint (hash=${h}).`
      );
      numFlagged = true;
    }
  };

  const numRegex =
    /(?<![0-9A-Za-z_.])([0-9]+(?:\.[0-9]+)?)(?=$|[^0-9A-Za-z_.]|(?:mm|um|µm|nm|cm|ms|us|µs|ns|khz|hz|dpi|npi|mbar|deg|arcsec|pl|mv|v|s|x|×)(?![0-9A-Za-z_]))/gi;
  for (const m of content.matchAll(numRegex)) {
    checkNumeric(m[1]);
    if (numFlagged) break;
  }

  if (!numFlagged) {
    for (const m of content.matchAll(/(?<![0-9A-Za-z_.])([0-9]+)\s*[x×]\s*([0-9]+)(?![0-9A-Za-z_.])/gi)) {
      checkNumeric(`${m[1]}x${m[2]}`);
      if (numFlagged) break;
    }
  }

  if (!numFlagged) {
    for (const m of content.matchAll(/(?<![0-9A-Za-z_.])([0-9]+p?)\s*\/\s*([0-9]+)(?![0-9A-Za-z_.])/gi)) {
      checkNumeric(`${m[1].toLowerCase()}/${m[2]}`);
      if (numFlagged) break;
    }
  }

  // 4. Sliding 2-4 char CJK window scan
  let cjkFlagged = false;
  const cjkRuns = content.match(/\p{Script=Han}+/gu) ?? [];
  for (const run of cjkRuns) {
    if (cjkFlagged) break;
    for (let win = 2; win <= 4; win += 1) {
      if (cjkFlagged) break;
      if (run.length < win) continue;
      for (let i = 0; i <= run.length - win; i += 1) {
        const sub = run.slice(i, i + win);
        const h = hash16(sub);
        if (BLOCKED_CJK_HASHES.has(h)) {
          errors.push(
            `[${categoryPrefix}_CJK] ${sourceLabel} matched restricted CJK fingerprint (hash=${h}, len=${win}).`
          );
          cjkFlagged = true;
          break;
        }
      }
    }
  }
}

function verifyMarkdownLinks(mdFullPath, relPath, content) {
  const withoutFences = content.replace(/```[\s\S]*?```/g, '');
  const linkRegex = /\[[^\]]*\]\(([^)]+)\)/g;
  let match;
  while ((match = linkRegex.exec(withoutFences)) !== null) {
    const rawTarget = match[1].trim().split(/\s+/)[0];
    if (!rawTarget || rawTarget.startsWith('#') || /^(https?:|mailto:|data:)/i.test(rawTarget)) {
      continue;
    }
    const rawPathPart = rawTarget.split('#')[0];
    let cleanRel = rawPathPart;
    try {
      cleanRel = decodeURIComponent(rawPathPart);
    } catch {
      cleanRel = rawPathPart;
    }
    if (!cleanRel) continue;
    const resolved = path.resolve(path.dirname(mdFullPath), cleanRel);
    verifiedDocLinks += 1;
    if (!fs.existsSync(resolved)) {
      errors.push(`[BROKEN_DOC_LINK] ${relPath} links to non-existent local path "${cleanRel}".`);
    }
  }
}

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name) || entry.name === '.DS_Store') continue;
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(ROOT, fullPath);

    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }

    const normalizedRel = relPath.split(path.sep).join('/');

    if (!SCHEMA_ONLY && normalizedRel.startsWith('local_profiles/') && entry.name !== 'README.md') {
      errors.push(
        `[LOCAL_PROFILE_RESIDUE] ${relPath} exists inside repository directory; store private calibration files outside the public repo.`
      );
      continue;
    }

    scannedFiles += 1;
    const ext = path.extname(entry.name).toLowerCase();
    if (!SCHEMA_ONLY && ext && BLOCKED_EXT_HASHES.has(hash16(ext))) {
      errors.push(`[FORBIDDEN_EXT] ${relPath} uses prohibited binary/proprietary extension (${ext}).`);
      continue;
    }

    if (SKIP_CONTENT_ROOT_FILES.has(normalizedRel)) {
      continue;
    }

    if (SCHEMA_ONLY && ext !== '.md') {
      continue;
    }

    const buf = fs.readFileSync(fullPath);
    if (isBinaryBuffer(buf)) {
      continue;
    }

    scannedTextFiles += 1;
    const content = buf.toString('utf8');
    if (!SCHEMA_ONLY) {
      scanTextContent(relPath, content, 'FIREWALL', {
        isThirdPartyVendorChunk: THIRD_PARTY_VENDOR_CHUNK_RE.test(normalizedRel),
      });
    }

    if (ext === '.md') {
      verifyMarkdownLinks(fullPath, relPath, content);
    }
  }
}

function matchesJsonType(value, expectedType) {
  switch (expectedType) {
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
    case 'null':
      return value === null;
    default:
      return true;
  }
}

function validateJsonSchema(value, schema, loc, fileLabel, errs) {
  if (!schema || typeof schema !== 'object') return;

  if (schema.type !== undefined) {
    const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowedTypes.some((t) => matchesJsonType(value, t))) {
      errs.push(
        `[SCHEMA] ${fileLabel} at "${loc}" expected type ${allowedTypes.join('|')}, got ${
          value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
        }.`
      );
      return;
    }
  }

  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) {
    errs.push(`[SCHEMA] ${fileLabel} at "${loc}" must equal ${JSON.stringify(schema.const)}.`);
  }

  if (Array.isArray(schema.enum)) {
    const serialized = JSON.stringify(value);
    if (!schema.enum.some((opt) => JSON.stringify(opt) === serialized)) {
      errs.push(
        `[SCHEMA] ${fileLabel} at "${loc}" value ${serialized} is not in enum [${schema.enum
          .map((opt) => JSON.stringify(opt))
          .join(', ')}].`
      );
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errs.push(`[SCHEMA] ${fileLabel} at "${loc}" length ${value.length} < minLength ${schema.minLength}.`);
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      errs.push(`[SCHEMA] ${fileLabel} at "${loc}" length ${value.length} > maxLength ${schema.maxLength}.`);
    }
    if (typeof schema.pattern === 'string') {
      const re = new RegExp(schema.pattern);
      if (!re.test(value)) {
        errs.push(`[SCHEMA] ${fileLabel} at "${loc}" does not match pattern /${schema.pattern}/.`);
      }
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      errs.push(`[SCHEMA] ${fileLabel} at "${loc}" value ${value} < minimum ${schema.minimum}.`);
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      errs.push(`[SCHEMA] ${fileLabel} at "${loc}" value ${value} > maximum ${schema.maximum}.`);
    }
    if (typeof schema.exclusiveMinimum === 'number' && !(value > schema.exclusiveMinimum)) {
      errs.push(
        `[SCHEMA] ${fileLabel} at "${loc}" value ${value} must be > exclusiveMinimum ${schema.exclusiveMinimum}.`
      );
    }
    if (typeof schema.exclusiveMaximum === 'number' && !(value < schema.exclusiveMaximum)) {
      errs.push(
        `[SCHEMA] ${fileLabel} at "${loc}" value ${value} must be < exclusiveMaximum ${schema.exclusiveMaximum}.`
      );
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errs.push(`[SCHEMA] ${fileLabel} at "${loc}" has ${value.length} items < minItems ${schema.minItems}.`);
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      errs.push(`[SCHEMA] ${fileLabel} at "${loc}" has ${value.length} items > maxItems ${schema.maxItems}.`);
    }
    if (schema.items && typeof schema.items === 'object' && !Array.isArray(schema.items)) {
      for (let i = 0; i < value.length; i += 1) {
        validateJsonSchema(value[i], schema.items, `${loc}[${i}]`, fileLabel, errs);
      }
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, reqKey)) {
          errs.push(`[SCHEMA] ${fileLabel} at "${loc}" missing required property "${reqKey}".`);
        }
      }
    }
    for (const [k, v] of Object.entries(value)) {
      if (Object.prototype.hasOwnProperty.call(props, k)) {
        validateJsonSchema(v, props[k], `${loc}.${k}`, fileLabel, errs);
      } else if (schema.additionalProperties === false) {
        errs.push(`[SCHEMA] ${fileLabel} at "${loc}" contains disallowed additional property "${k}".`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateJsonSchema(v, schema.additionalProperties, `${loc}.${k}`, fileLabel, errs);
      }
    }
  }
}

function loadJsonFile(relPath) {
  const fullPath = path.join(ROOT, relPath);
  try {
    return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch (err) {
    errors.push(`[JSON_PARSE] Failed to parse ${relPath}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

function auditJsonDirectoryAgainstSchema(dirRel, schemaRel, minCount, extraValidator) {
  const schema = loadJsonFile(schemaRel);
  const dirFull = path.join(ROOT, dirRel);
  if (!fs.existsSync(dirFull)) {
    errors.push(`[SCHEMA] Missing required directory "${dirRel}/".`);
    return 0;
  }
  const files = fs.readdirSync(dirFull).filter((f) => f.endsWith('.json')).sort();
  if (files.length < minCount) {
    errors.push(`[SCHEMA] Expected at least ${minCount} JSON file(s) in ${dirRel}/, found ${files.length}.`);
  }
  for (const file of files) {
    const fileRel = `${dirRel}/${file}`;
    const data = loadJsonFile(fileRel);
    if (!data || !schema) continue;
    validateJsonSchema(data, schema, '$', fileRel, errors);
    if (extraValidator) {
      extraValidator(fileRel, data);
    }
  }
  return files.length;
}

function auditGitHistory() {
  let logOutput = '';
  const gitArgs = ['log'];
  if (GIT_RANGE) {
    gitArgs.push(GIT_RANGE);
  }
  gitArgs.push('--format=%x1e%H%x1f%s%n%b');
  try {
    logOutput = execFileSync('git', gitArgs, {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (err) {
    errors.push(`[GIT_AUDIT] Failed to inspect git commit history: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const records = logOutput.split('\x1e').filter((r) => r.trim().length > 0);
  for (const rec of records) {
    const sepIdx = rec.indexOf('\x1f');
    if (sepIdx === -1) continue;
    const sha = rec.slice(0, sepIdx).trim();
    const message = rec.slice(sepIdx + 1);
    verifiedGitCommits += 1;
    scanTextContent(`git:${sha.slice(0, 10)}`, message, 'GIT_HISTORY');
  }
}

walk(ROOT);

const verifiedPresets = auditJsonDirectoryAgainstSchema(
  'presets',
  'schemas/printhead_preset.schema.json',
  2,
  (fileRel, data) => {
    if (typeof data.reference_source !== 'string' || data.reference_source.trim().length < 20) {
      errors.push(`[PROVENANCE] ${fileRel} must include a peer-reviewed open academic reference_source.`);
    }
    if (typeof data.fluid?.meniscus_pressure_mbar === 'number' && data.fluid.meniscus_pressure_mbar > 0) {
      errors.push(`[PHYSICS] ${fileRel} fluid.meniscus_pressure_mbar must be <= 0 mbar.`);
    }
  }
);

const verifiedExamples = auditJsonDirectoryAgainstSchema(
  'examples',
  'schemas/jetting_job.schema.json',
  1
);

if (CHECK_GIT && !SCHEMA_ONLY) {
  auditGitHistory();
}

if (errors.length > 0) {
  console.error('\n❌ OpenJetTwin Hardened Compliance & Schema Audit FAILED:');
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

const modeNote = SCHEMA_ONLY ? ' [schema-only]' : '';
const distNote = INCLUDE_DIST ? ' (including dist/ & dist-core/)' : '';
const gitNote = CHECK_GIT && !SCHEMA_ONLY ? `, ${verifiedGitCommits} git commits audited` : '';
console.log(
  `✅ OpenJetTwin Hardened Compliance & Schema Audit${modeNote} PASSED (${scannedFiles} files scanned${distNote}, ${scannedTextFiles} UTF-8 files audited, ${verifiedDocLinks} doc links verified, ${verifiedPresets} presets & ${verifiedExamples} example jobs schema-verified${gitNote}, 0 leaks).`
);
