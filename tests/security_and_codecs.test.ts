import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import {
  encodeSyntheticBmpArrayBuffer,
  MAX_BMP_TOTAL_PIXELS,
  parseBmpArrayBuffer,
} from '../src/utils/bmpCodec.ts';
import {
  MAX_IMPORT_BYTES,
  MAX_JSON_DEPTH,
  validateAndSanitizeImport,
} from '../src/utils/complianceGuard.ts';
import {
  escapeHtml,
  sanitizeSvgDataUri,
} from '../src/components/visuals/reportHtmlHelpers.ts';
import { updateLineGeometryPoints } from '../src/components/viewports/web3dStageHelpers.ts';

const PRESET_400 = JSON.parse(
  fs.readFileSync(path.resolve('presets/generic_400npi_sharedwall_2pl.json'), 'utf8')
);
const SAMPLE_JOB = JSON.parse(
  fs.readFileSync(path.resolve('examples/sample_hybrid_edge_lock_job.json'), 'utf8')
);

function buildRaw32BitBmp(
  pixelsBgra: readonly [number, number, number, number][],
  width: number,
  height: number,
  options?: { compression?: number; dibHeaderSize?: number; xPpm?: number; yPpm?: number }
): ArrayBuffer {
  const dibSize = options?.dibHeaderSize ?? 40;
  const compression = options?.compression ?? 0;
  const pixelOffset = 14 + dibSize;
  const rowStride = width * 4;
  const totalBytes = pixelOffset + rowStride * height;
  const buf = new ArrayBuffer(totalBytes);
  const dv = new DataView(buf);
  const bytes = new Uint8Array(buf);

  bytes[0] = 0x42;
  bytes[1] = 0x4d;
  dv.setUint32(2, totalBytes, true);
  dv.setUint32(10, pixelOffset, true);
  dv.setUint32(14, dibSize, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, -height, true); // top-down
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 32, true);
  dv.setUint32(30, compression, true);
  dv.setUint32(34, rowStride * height, true);
  dv.setInt32(38, options?.xPpm ?? 11811, true); // 300 DPI
  dv.setInt32(42, options?.yPpm ?? 47244, true); // 1200 DPI

  for (let i = 0; i < pixelsBgra.length; i += 1) {
    const off = pixelOffset + i * 4;
    bytes[off] = pixelsBgra[i][0];
    bytes[off + 1] = pixelsBgra[i][1];
    bytes[off + 2] = pixelsBgra[i][2];
    bytes[off + 3] = pixelsBgra[i][3];
  }
  return buf;
}

test('bmpCodec rejects truncated DIB headers, OOB pixelOffset, truncated bitfields, and >4M pixel OOM DoS', () => {
  // 1. Truncated BITMAPINFOHEADER (30 bytes total, claims dibHeaderSize=40)
  const trunc = new ArrayBuffer(30);
  const tdv = new DataView(trunc);
  new Uint8Array(trunc).set([0x42, 0x4d]);
  tdv.setUint32(10, 54, true);
  tdv.setUint32(14, 40, true);
  assert.throws(
    () => parseBmpArrayBuffer(trunc, 'truncated.bmp'),
    (err: unknown) => err instanceof Error && !(err instanceof RangeError)
  );

  // 2. pixelOffset < 14 + dibHeaderSize
  const badOff = new ArrayBuffer(64);
  const bdv = new DataView(badOff);
  new Uint8Array(badOff).set([0x42, 0x4d]);
  bdv.setUint32(10, 10, true);
  bdv.setUint32(14, 40, true);
  assert.throws(() => parseBmpArrayBuffer(badOff, 'bad_offset.bmp'), /越界/);

  // 3. Truncated BI_BITFIELDS header (dibHeaderSize=52 needs >=66 bytes, only 58 supplied)
  const badBitfield = new ArrayBuffer(58);
  const fdv = new DataView(badBitfield);
  new Uint8Array(badBitfield).set([0x42, 0x4d]);
  fdv.setUint32(10, 54, true);
  fdv.setUint32(14, 52, true);
  fdv.setInt32(18, 1, true);
  fdv.setInt32(22, 1, true);
  fdv.setUint16(28, 32, true);
  fdv.setUint32(30, 3, true);
  assert.throws(
    () => parseBmpArrayBuffer(badBitfield, 'trunc_bitfields.bmp'),
    (err: unknown) => err instanceof Error && !(err instanceof RangeError)
  );

  // 4. OOM DoS guard: 4096 x 2048 = 8,388,608 px (> MAX_BMP_TOTAL_PIXELS) rejected before pixel decode
  const oomBuf = new ArrayBuffer(128);
  const odv = new DataView(oomBuf);
  new Uint8Array(oomBuf).set([0x42, 0x4d]);
  odv.setUint32(10, 62, true);
  odv.setUint32(14, 40, true);
  odv.setInt32(18, 4096, true);
  odv.setInt32(22, 2048, true);
  odv.setUint16(28, 1, true);
  odv.setUint32(30, 0, true);
  assert.ok(4096 * 2048 > MAX_BMP_TOTAL_PIXELS);
  assert.throws(() => parseBmpArrayBuffer(oomBuf, 'oom.bmp'), /像素总数超限/);
});

test('bmpCodec decodes xDpi/yDpi accurately and handles 32-bit XRGB vs smooth RGBA alpha', () => {
  const synth = encodeSyntheticBmpArrayBuffer({
    width: 16,
    height: 12,
    bitDepth: 1,
    maxLevel: 1,
    xDpi: 300,
    yDpi: 1200,
    pixelLevelAt: (x, y) => ((x + y) % 2 === 0 ? 1 : 0),
  });
  const parsedSynth = parseBmpArrayBuffer(synth, 'aniso_dpi.bmp');
  assert.ok(parsedSynth.xDpi && Math.abs(parsedSynth.xDpi - 300) < 0.2);
  assert.ok(parsedSynth.yDpi && Math.abs(parsedSynth.yDpi - 1200) < 0.5);

  // 32-bit XRGB (all alpha bytes === 0): black pixel [0,0,0,0] stays opaque black (lum = 0)
  const xrgbBuf = buildRaw32BitBmp(
    [
      [0, 0, 0, 0],
      [255, 255, 255, 0],
    ],
    2,
    1
  );
  const xrgb = parseBmpArrayBuffer(xrgbBuf, 'xrgb.bmp');
  assert.equal(xrgb.luminance[0], 0);
  assert.equal(xrgb.luminance[1], 255);
  assert.ok(xrgb.xDpi && Math.abs(xrgb.xDpi - 300) < 0.2);
  assert.ok(xrgb.yDpi && Math.abs(xrgb.yDpi - 1200) < 0.5);

  // 32-bit true RGBA (mixed alpha): alpha=0 blends to white (255), alpha=1 blends smoothly (~254), alpha=255 is black (0)
  const rgbaBuf = buildRaw32BitBmp(
    [
      [0, 0, 0, 0],
      [0, 0, 0, 1],
      [0, 0, 0, 255],
    ],
    3,
    1
  );
  const rgba = parseBmpArrayBuffer(rgbaBuf, 'rgba.bmp');
  assert.equal(rgba.luminance[0], 255);
  assert.equal(rgba.luminance[1], 254);
  assert.equal(rgba.luminance[2], 0);
});

test('complianceGuard enforces full JSON Schema, strips prototype keys, and bounds depth & payload size', () => {
  // Missing required `limits`
  const noLimits = { ...PRESET_400 };
  delete noLimits.limits;
  const r1 = validateAndSanitizeImport('no_limits.json', JSON.stringify(noLimits));
  assert.equal(r1.check.valid, false);

  // Non-numeric XSS payload in geometry.native_npi
  const xssPreset = {
    ...PRESET_400,
    geometry: {
      ...PRESET_400.geometry,
      native_npi: '<script>alert(1)</script>',
    },
  };
  const r2 = validateAndSanitizeImport('xss_preset.json', JSON.stringify(xssPreset));
  assert.equal(r2.check.valid, false);

  // Unknown additional property rejected
  const extraProp = { ...PRESET_400, undocumented_field: 123 };
  const r3 = validateAndSanitizeImport('extra_prop.json', JSON.stringify(extraProp));
  assert.equal(r3.check.valid, false);

  // Job missing stage.base_standoff_mm rejected
  const badJob = {
    ...SAMPLE_JOB,
    stage: { ...SAMPLE_JOB.stage },
  };
  delete badJob.stage.base_standoff_mm;
  const r4 = validateAndSanitizeImport('bad_job.json', JSON.stringify(badJob));
  assert.equal(r4.check.valid, false);

  // Prototype-polluting keys stripped cleanly (and Object.prototype stays clean)
  const protoJson = `{"__proto__":{"polluted":true},"constructor":{"bad":1},"preset_id":${JSON.stringify(
    PRESET_400.preset_id
  )},"name":${JSON.stringify(PRESET_400.name)},"reference_source":${JSON.stringify(
    PRESET_400.reference_source
  )},"geometry":${JSON.stringify(PRESET_400.geometry)},"acoustics":${JSON.stringify(
    PRESET_400.acoustics
  )},"fluid":${JSON.stringify(PRESET_400.fluid)},"waveform":${JSON.stringify(
    PRESET_400.waveform
  )},"limits":${JSON.stringify(PRESET_400.limits)}}`;
  const r5 = validateAndSanitizeImport('proto.json', protoJson);
  assert.equal(r5.check.valid, true);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.ok(r5.check.warnings.length >= 1);
  assert.equal(Object.prototype.hasOwnProperty.call(r5.preset, 'constructor'), false);

  // Deep recursion (> MAX_JSON_DEPTH) rejected without stack overflow
  let deep = '{"a":1}';
  for (let i = 0; i < MAX_JSON_DEPTH + 10; i += 1) {
    deep = `{"nested":${deep}}`;
  }
  const r6 = validateAndSanitizeImport('deep.json', deep);
  assert.equal(r6.check.valid, false);

  // Oversized payload (> 2 MB) rejected cleanly
  const huge = `{"pad":"${'a'.repeat(MAX_IMPORT_BYTES + 1024)}"}`;
  const r7 = validateAndSanitizeImport('huge.json', huge);
  assert.equal(r7.check.valid, false);
});

test('escapeHtml & sanitizeSvgDataUri neutralize HTML/script injection payloads', () => {
  const payload = `<img src=x onerror="alert('xss')">&<script>evil()</script>`;
  const escaped = escapeHtml(payload);
  assert.equal(escaped.includes('<'), false);
  assert.equal(escaped.includes('>'), false);
  assert.equal(escaped.includes('"'), false);
  assert.equal(escaped.includes("'"), false);
  assert.equal(
    escaped,
    '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;&lt;script&gt;evil()&lt;/script&gt;'
  );

  assert.equal(sanitizeSvgDataUri('javascript:alert(1)'), '');
  assert.equal(
    sanitizeSvgDataUri('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='),
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
  );
});

test('updateLineGeometryPoints safely grows, shrinks, and empties Three.js r170 BufferGeometries', () => {
  const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());

  const makePts = (n: number) =>
    Array.from({ length: n }, (_, i) => new THREE.Vector3(i, i * 2, i * 3));

  // Initial grow: 0 -> 14
  updateLineGeometryPoints(line, makePts(14));
  assert.equal(line.geometry.drawRange.count, 14);
  assert.equal((line.geometry.getAttribute('position') as THREE.BufferAttribute).count, 14);

  // Shrink: 14 -> 6 (previously crashed Three.js r170 setFromPoints with TypeError)
  updateLineGeometryPoints(line, makePts(6));
  assert.equal(line.geometry.drawRange.count, 6);
  const posAfterShrink = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  assert.equal(posAfterShrink.getX(5), 5);
  assert.equal(posAfterShrink.getY(5), 10);
  assert.equal(posAfterShrink.getZ(5), 15);

  // Empty: 6 -> 0 (previously crashed on 4-row -> 2-row preset switch)
  updateLineGeometryPoints(line, []);
  assert.equal(line.geometry.drawRange.count, 0);

  // Grow beyond previous capacity: 0 -> 24
  updateLineGeometryPoints(line, makePts(24));
  assert.equal(line.geometry.drawRange.count, 24);
  const posAfterGrow = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  assert.equal(posAfterGrow.count, 24);
  assert.equal(posAfterGrow.getX(23), 23);
  assert.equal(posAfterGrow.getZ(23), 69);

  line.geometry.dispose();
  line.material.dispose();
});
