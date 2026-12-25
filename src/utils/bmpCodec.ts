/**
 * Clean-Room Pure-TypeScript Binary `.bmp` Raster Decoder & Synthetic Test Pattern Encoder.
 * Supports 1-bit, 2-bit, 4-bit, 8-bit (indexed/grayscale), 24-bit, and 32-bit uncompressed DIBs
 * (`BITMAPCOREHEADER`, `BITMAPINFOHEADER`, `BITMAPV4/V5`, bottom-up & top-down) in both Browser & Node.js.
 */

import type { BmpBitDepth, ParsedBmpRaster } from '../contracts/bmp.contract.ts';

export type ParsedBmpRasterWithDpi = ParsedBmpRaster & {
  xDpi?: number;
  yDpi?: number;
};

const VALID_BIT_DEPTHS = new Set([1, 2, 4, 8, 24, 32]);
export const MAX_BMP_DIMENSION = 16384;
export const MAX_BMP_TOTAL_PIXELS = 4_194_304;
export const MAX_BMP_FILE_BYTES = 20 * 1024 * 1024;
const METERS_PER_INCH_INV = 39.37007874015748;

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function countTrailingZeros32(mask: number): number {
  if (mask === 0) return 0;
  let m = mask >>> 0;
  let c = 0;
  while ((m & 1) === 0 && c < 32) {
    m >>>= 1;
    c += 1;
  }
  return c;
}

function extractMaskedByte(pixel32: number, mask: number): number {
  if (!mask) return 0;
  const shift = countTrailingZeros32(mask);
  const shiftedMask = (mask >>> shift) >>> 0;
  const raw = ((pixel32 >>> shift) & shiftedMask) >>> 0;
  return shiftedMask > 0 ? clampByte((raw * 255) / shiftedMask) : 0;
}

/**
 * Parses an uncompressed Windows/OS2 `.bmp` binary ArrayBuffer into normalized top-down
 * luminance [0..255] and raw palette indices without relying on browser DOM `<canvas>` decoding.
 */
export function parseBmpArrayBuffer(
  buffer: ArrayBuffer,
  fileName = 'pattern.bmp'
): ParsedBmpRasterWithDpi {
  if (buffer.byteLength < 26) {
    throw new Error('BMP 文件过小（不足最小文件头 26 字节）。');
  }
  if (buffer.byteLength > MAX_BMP_FILE_BYTES) {
    throw new Error(
      `BMP 文件体积超限（${(buffer.byteLength / (1024 * 1024)).toFixed(1)} MB > 20 MB 安全上限）。`
    );
  }

  const dv = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  if (bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
    throw new Error('非标准 BMP 文件签名（缺少 "BM" 0x424D 魔数）。');
  }

  const pixelOffset = dv.getUint32(10, true);
  const dibHeaderSize = dv.getUint32(14, true);
  const isCoreHeader = dibHeaderSize === 12;

  if (!isCoreHeader && dibHeaderSize < 40) {
    throw new Error(`不支持的 BMP DIB 头尺寸 (${dibHeaderSize} bytes)。`);
  }

  const headerEnd = 14 + dibHeaderSize;
  if (headerEnd > buffer.byteLength) {
    throw new Error(
      `BMP 文件头截断（需要 ${headerEnd} 字节，实际仅 ${buffer.byteLength} 字节）。`
    );
  }
  if (pixelOffset < headerEnd || pixelOffset > buffer.byteLength) {
    throw new Error(
      `BMP 像素数据偏移越界 (pixelOffset=${pixelOffset}, headerEnd=${headerEnd})。`
    );
  }

  let width = 0;
  let rawHeight = 0;
  let bitDepthNum = 0;
  let compression = 0;
  let colorsUsed = 0;
  let xDpi: number | undefined;
  let yDpi: number | undefined;

  if (isCoreHeader) {
    width = dv.getUint16(18, true);
    rawHeight = dv.getInt16(20, true);
    bitDepthNum = dv.getUint16(24, true);
  } else {
    width = dv.getInt32(18, true);
    rawHeight = dv.getInt32(22, true);
    bitDepthNum = dv.getUint16(28, true);
    compression = dv.getUint32(30, true);
    const xPelsPerMeter = dv.getInt32(38, true);
    const yPelsPerMeter = dv.getInt32(42, true);
    if (xPelsPerMeter > 0) {
      xDpi = Number((xPelsPerMeter / METERS_PER_INCH_INV).toFixed(2));
    }
    if (yPelsPerMeter > 0) {
      yDpi = Number((yPelsPerMeter / METERS_PER_INCH_INV).toFixed(2));
    }
    colorsUsed = dv.getUint32(46, true);
  }

  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);

  if (
    width <= 0 ||
    height <= 0 ||
    width > MAX_BMP_DIMENSION ||
    height > MAX_BMP_DIMENSION
  ) {
    throw new Error(`无效的 BMP 图像尺寸 (${width} × ${height})。`);
  }

  const totalPixels = width * height;
  if (totalPixels > MAX_BMP_TOTAL_PIXELS) {
    throw new Error(
      `BMP 像素总数超限 (${width} × ${height} = ${totalPixels.toLocaleString()} px > ${MAX_BMP_TOTAL_PIXELS.toLocaleString()} px 安全上限)。`
    );
  }

  if (!VALID_BIT_DEPTHS.has(bitDepthNum)) {
    throw new Error(`不支持的 BMP 位深 (${bitDepthNum}-bit；支持 1/2/4/8/24/32-bit)。`);
  }
  if (compression !== 0 && compression !== 3) {
    throw new Error(
      `当前仅支持未压缩 BI_RGB / BI_BITFIELDS BMP (检测到压缩码 ${compression})，请保存为标准无压缩 BMP。`
    );
  }
  if (compression === 3 && bitDepthNum !== 32) {
    throw new Error('BI_BITFIELDS 掩膜模式仅支持 32-bit BMP。');
  }

  const bitDepth = bitDepthNum as BmpBitDepth;
  const rowStride = Math.floor((bitDepth * width + 31) / 32) * 4;
  if (pixelOffset + rowStride * height > buffer.byteLength) {
    throw new Error('BMP 像素数据区长度不完整或偏移越界。');
  }

  // Parse color palette for <= 8-bit BMPs
  const hasColorTable = bitDepth <= 8;
  const maxPaletteEntries = hasColorTable ? 1 << bitDepth : 0;
  const paletteCount = hasColorTable
    ? colorsUsed > 0 && colorsUsed <= maxPaletteEntries
      ? colorsUsed
      : maxPaletteEntries
    : 0;

  const paletteLum = new Uint8Array(Math.max(1, maxPaletteEntries));
  if (hasColorTable) {
    const palOffset = headerEnd;
    const entryBytes = isCoreHeader ? 3 : 4;
    for (let i = 0; i < maxPaletteEntries; i += 1) {
      if (i < paletteCount && palOffset + (i + 1) * entryBytes <= pixelOffset) {
        const b = bytes[palOffset + i * entryBytes];
        const g = bytes[palOffset + i * entryBytes + 1];
        const r = bytes[palOffset + i * entryBytes + 2];
        paletteLum[i] = clampByte(0.299 * r + 0.587 * g + 0.114 * b);
      } else {
        paletteLum[i] = clampByte((i * 255) / Math.max(1, maxPaletteEntries - 1));
      }
    }
  }

  let rMask = 0x00ff0000;
  let gMask = 0x0000ff00;
  let bMask = 0x000000ff;
  if (compression === 3 && dibHeaderSize >= 52) {
    if (buffer.byteLength < 66) {
      throw new Error('BMP BI_BITFIELDS 掩膜头截断（不足 66 字节）。');
    }
    rMask = dv.getUint32(54, true);
    gMask = dv.getUint32(58, true);
    bMask = dv.getUint32(62, true);
  } else if (compression === 3) {
    const maskBase = headerEnd;
    if (maskBase + 12 > pixelOffset || maskBase + 12 > buffer.byteLength) {
      throw new Error('BMP BI_BITFIELDS 掩膜区截断或偏移越界。');
    }
    rMask = dv.getUint32(maskBase, true);
    gMask = dv.getUint32(maskBase + 4, true);
    bMask = dv.getUint32(maskBase + 8, true);
  }

  // For 32-bit BI_RGB BMPs, distinguish legacy XRGB (all alpha bytes === 0, treat as opaque)
  // from true RGBA (at least one nonzero alpha byte -> composite smoothly over white substrate).
  let treat32BitAsOpaqueXrgb = false;
  if (bitDepth === 32 && compression === 0) {
    treat32BitAsOpaqueXrgb = true;
    outerAlphaScan: for (let yOut = 0; yOut < height; yOut += 1) {
      const fileRow = topDown ? yOut : height - 1 - yOut;
      const rowBase = pixelOffset + fileRow * rowStride;
      for (let x = 0; x < width; x += 1) {
        if (bytes[rowBase + x * 4 + 3] !== 0) {
          treat32BitAsOpaqueXrgb = false;
          break outerAlphaScan;
        }
      }
    }
  }

  const luminance = new Uint8Array(totalPixels);
  const rawIndices = new Uint8Array(totalPixels);
  let maxRawIndex = 0;

  for (let yOut = 0; yOut < height; yOut += 1) {
    const fileRow = topDown ? yOut : height - 1 - yOut;
    const rowBase = pixelOffset + fileRow * rowStride;
    const outBase = yOut * width;

    if (bitDepth === 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = (bytes[rowBase + (x >> 3)] >> (7 - (x & 7))) & 0x01;
        rawIndices[outBase + x] = idx;
        luminance[outBase + x] = paletteLum[idx];
        if (idx > maxRawIndex) maxRawIndex = idx;
      }
    } else if (bitDepth === 2) {
      for (let x = 0; x < width; x += 1) {
        const shift = 6 - (x & 3) * 2;
        const idx = (bytes[rowBase + (x >> 2)] >> shift) & 0x03;
        rawIndices[outBase + x] = idx;
        luminance[outBase + x] = paletteLum[idx];
        if (idx > maxRawIndex) maxRawIndex = idx;
      }
    } else if (bitDepth === 4) {
      for (let x = 0; x < width; x += 1) {
        const byteVal = bytes[rowBase + (x >> 1)];
        const idx = (x & 1) === 0 ? (byteVal >> 4) & 0x0f : byteVal & 0x0f;
        rawIndices[outBase + x] = idx;
        luminance[outBase + x] = paletteLum[idx];
        if (idx > maxRawIndex) maxRawIndex = idx;
      }
    } else if (bitDepth === 8) {
      for (let x = 0; x < width; x += 1) {
        const idx = bytes[rowBase + x];
        rawIndices[outBase + x] = idx;
        luminance[outBase + x] = paletteLum[idx];
        if (idx > maxRawIndex) maxRawIndex = idx;
      }
    } else if (bitDepth === 24) {
      for (let x = 0; x < width; x += 1) {
        const p = rowBase + x * 3;
        const lum = clampByte(0.299 * bytes[p + 2] + 0.587 * bytes[p + 1] + 0.114 * bytes[p]);
        const qIdx = Math.round(((255 - lum) / 255) * 6);
        luminance[outBase + x] = lum;
        rawIndices[outBase + x] = qIdx;
        if (qIdx > maxRawIndex) maxRawIndex = qIdx;
      }
    } else {
      for (let x = 0; x < width; x += 1) {
        const p = rowBase + x * 4;
        let lum: number;
        if (compression === 3) {
          const px32 = dv.getUint32(p, true);
          const r = extractMaskedByte(px32, rMask);
          const g = extractMaskedByte(px32, gMask);
          const b = extractMaskedByte(px32, bMask);
          lum = clampByte(0.299 * r + 0.587 * g + 0.114 * b);
        } else {
          const rawLum = 0.299 * bytes[p + 2] + 0.587 * bytes[p + 1] + 0.114 * bytes[p];
          if (treat32BitAsOpaqueXrgb) {
            lum = clampByte(rawLum);
          } else {
            const alpha = bytes[p + 3];
            lum = clampByte((rawLum * alpha + 255 * (255 - alpha)) / 255);
          }
        }
        const qIdx = Math.round(((255 - lum) / 255) * 6);
        luminance[outBase + x] = lum;
        rawIndices[outBase + x] = qIdx;
        if (qIdx > maxRawIndex) maxRawIndex = qIdx;
      }
    }
  }

  let paletteZeroIsLight = true;
  if (hasColorTable) {
    paletteZeroIsLight =
      paletteLum[0] >= paletteLum[Math.min(maxPaletteEntries - 1, Math.max(1, maxRawIndex))];
  } else {
    const corners = [
      luminance[0],
      luminance[width - 1],
      luminance[(height - 1) * width],
      luminance[totalPixels - 1],
    ];
    const cornerMean = (corners[0] + corners[1] + corners[2] + corners[3]) * 0.25;
    paletteZeroIsLight = cornerMean >= 128;
  }

  return {
    fileName,
    width,
    height,
    bitDepth,
    hasColorTable,
    paletteZeroIsLight,
    maxRawIndex,
    luminance,
    rawIndices,
    ...(xDpi !== undefined ? { xDpi } : {}),
    ...(yDpi !== undefined ? { yDpi } : {}),
  };
}

export interface SyntheticBmpEncodeOptions {
  width: number;
  height: number;
  bitDepth?: 1 | 4 | 8 | 24;
  /** Returns droplet level [0 .. maxLevel] at top-down pixel (x, y); 0 = white background, maxLevel = darkest ink */
  pixelLevelAt: (x: number, y: number, width: number, height: number) => number;
  maxLevel?: number;
  xDpi?: number;
  yDpi?: number;
}

/**
 * Encodes a standard uncompressed bottom-up Windows `BITMAPINFOHEADER` `.bmp` file in RAM.
 * Index 0 is encoded as white (255,255,255) and higher levels darken monotonically (standard RIP paper-white convention).
 */
export function encodeSyntheticBmpArrayBuffer({
  width,
  height,
  bitDepth = 4,
  pixelLevelAt,
  maxLevel = 3,
  xDpi = 254,
  yDpi = 254,
}: SyntheticBmpEncodeOptions): ArrayBuffer {
  const hasPalette = bitDepth <= 8;
  const paletteEntries = hasPalette ? 1 << bitDepth : 0;
  const paletteBytes = paletteEntries * 4;
  const pixelOffset = 14 + 40 + paletteBytes;
  const rowStride = Math.floor((bitDepth * width + 31) / 32) * 4;
  const imageBytes = rowStride * height;
  const totalBytes = pixelOffset + imageBytes;

  const buf = new ArrayBuffer(totalBytes);
  const dv = new DataView(buf);
  const out = new Uint8Array(buf);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  dv.setUint32(2, totalBytes, true);
  dv.setUint32(10, pixelOffset, true);

  // BITMAPINFOHEADER (40 bytes)
  dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, height, true); // bottom-up standard
  dv.setUint16(26, 1, true);
  dv.setUint16(28, bitDepth, true);
  dv.setUint32(30, 0, true); // BI_RGB
  dv.setUint32(34, imageBytes, true);
  dv.setInt32(38, Math.round(Math.max(1, xDpi) * METERS_PER_INCH_INV), true);
  dv.setInt32(42, Math.round(Math.max(1, yDpi) * METERS_PER_INCH_INV), true);
  dv.setUint32(46, paletteEntries, true);
  dv.setUint32(50, 0, true);

  if (hasPalette) {
    for (let i = 0; i < paletteEntries; i += 1) {
      const levelCap = Math.max(1, Math.min(paletteEntries - 1, maxLevel));
      const shade = i === 0 ? 255 : clampByte(255 - (Math.min(i, levelCap) / levelCap) * 235);
      const p = 54 + i * 4;
      out[p] = shade;
      out[p + 1] = shade;
      out[p + 2] = shade;
      out[p + 3] = 0;
    }
  }

  const effMax = Math.max(1, maxLevel);
  for (let yTop = 0; yTop < height; yTop += 1) {
    const fileRow = height - 1 - yTop;
    const rowBase = pixelOffset + fileRow * rowStride;

    for (let x = 0; x < width; x += 1) {
      const lv = Math.max(0, Math.min(effMax, Math.round(pixelLevelAt(x, yTop, width, height))));
      if (bitDepth === 1) {
        if (lv > 0) out[rowBase + (x >> 3)] |= 1 << (7 - (x & 7));
      } else if (bitDepth === 4) {
        const code = Math.min(15, lv);
        if ((x & 1) === 0) out[rowBase + (x >> 1)] |= code << 4;
        else out[rowBase + (x >> 1)] |= code;
      } else if (bitDepth === 8) {
        out[rowBase + x] = Math.min(255, lv);
      } else {
        const shade = lv === 0 ? 255 : clampByte(255 - (lv / effMax) * 235);
        const p = rowBase + x * 3;
        out[p] = shade;
        out[p + 1] = shade;
        out[p + 2] = shade;
      }
    }
  }

  return buf;
}

export interface BuiltinBmpTemplate {
  id: string;
  fileName: string;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  buildBuffer: () => ArrayBuffer;
}

export const BUILTIN_BMP_TEMPLATES: readonly BuiltinBmpTemplate[] = [
  {
    id: 'micro_trench_mesa',
    fileName: 'synthetic_micro_trench_die_4bit.bmp',
    titleZh: '微纳深浅槽 + 边缘锁边测试版图',
    titleEn: 'Micro-Trench & Mesa Functional Die',
    descZh: '96×72 (4-bit)：含高灰阶深槽阵列块、1dpd 浅台精细互连线与外围零喷保护边距。',
    descEn: '96×72 (4-bit): High-dpd deep-trench blocks, 1-dpd mesa interconnects & clean perimeter guard.',
    buildBuffer: () =>
      encodeSyntheticBmpArrayBuffer({
        width: 96,
        height: 72,
        bitDepth: 4,
        maxLevel: 3,
        pixelLevelAt: (x, y, w, h) => {
          if (x < 4 || x >= w - 4 || y < 4 || y >= h - 4) return 0;
          if (x === 4 || x === w - 5 || y === 4 || y === h - 5) return 1;
          const nx = (x - w * 0.5) / (w * 0.5);
          const ny = (y - h * 0.5) / (h * 0.5);
          const ax = Math.abs(nx);
          const ay = Math.abs(ny);
          if (ax >= 0.14 && ax <= 0.76 && ay >= 0.16 && ay <= 0.74) {
            if (ax <= 0.18 || ax >= 0.72 || ay <= 0.21 || ay >= 0.69) return 1;
            return 3;
          }
          if (ax < 0.06 || ay < 0.07) return 2;
          return (x + y) % 2 === 0 ? 1 : 0;
        },
      }),
  },
  {
    id: 'metrology_spoke_chirp',
    fileName: 'synthetic_metrology_chirp_4bit.bmp',
    titleZh: '双排偏航斜线与变频线对测试卡',
    titleEn: 'Yaw Vernier & Pitch-Chirp Target',
    descZh: '100×76 (4-bit)：含中心同心圆环、双向对角线游标与疏密变频竖条纹，直观检验偏航劈裂与风偏。',
    descEn: '100×76 (4-bit): Concentric rings, diagonal yaw verniers & variable-pitch line pairs.',
    buildBuffer: () =>
      encodeSyntheticBmpArrayBuffer({
        width: 100,
        height: 76,
        bitDepth: 4,
        maxLevel: 3,
        pixelLevelAt: (x, y, w, h) => {
          if (x < 3 || x >= w - 3 || y < 3 || y >= h - 3) return 0;
          const dx = x - w * 0.5;
          const dy = y - h * 0.5;
          const r = Math.hypot(dx, dy);
          if (Math.abs(r - 11) < 1.3 || Math.abs(r - 21) < 1.3) return 3;
          if (r < 3.2) return 3;
          if (Math.abs(Math.abs(dx) - Math.abs(dy) * 1.25) < 1.0 && r < 31) return 2;
          if (x >= 6 && x <= 26 && y >= 10 && y <= h - 10) {
            const period = x < 15 ? 2 : 4;
            return x % period === 0 ? 2 : 0;
          }
          if (x >= w - 27 && x <= w - 7 && y >= 10 && y <= h - 10) {
            return y % 3 === 0 ? 2 : 0;
          }
          return 0;
        },
      }),
  },
  {
    id: 'asymmetric_manifold_stress',
    fileName: 'synthetic_asymmetric_load_4bit.bmp',
    titleZh: '非对称高负载流道压降压力测试图',
    titleEn: 'Asymmetric Manifold Droop Stress Test',
    descZh: '96×76 (4-bit)：上半幅 100% 满载 3dpd 实心区 + 下半幅精细孤立单线，实测公共流道非对称压降槽。',
    descEn: '96×76 (4-bit): Upper half 100% dense 3-dpd pad + lower half isolated single-pixel tracks.',
    buildBuffer: () =>
      encodeSyntheticBmpArrayBuffer({
        width: 96,
        height: 76,
        bitDepth: 4,
        maxLevel: 3,
        pixelLevelAt: (x, y, w, h) => {
          if (x < 5 || x >= w - 5 || y < 4 || y >= h - 4) return 0;
          if (y < h * 0.46) {
            return 3;
          }
          if (y >= h * 0.54 && (y % 8 === 0 || x % 14 === 0)) {
            return 1;
          }
          return 0;
        },
      }),
  },
  {
    id: 'gradient_staircase',
    fileName: 'synthetic_gradient_4bit.bmp',
    titleZh: '多灰阶梯形剂量场 (梯度 .bmp)',
    titleEn: 'Multi-Level Grayscale Gradient (.bmp)',
    descZh: '96×72 (4-bit)：横向 0..3 dpd 阶梯剂量渐变与纵向精细微条纹，用于评估灰阶润湿与流平过渡。',
    descEn: '96×72 (4-bit): 0..3 dpd grayscale staircase gradient for multi-dose spreading & leveling.',
    buildBuffer: () =>
      encodeSyntheticBmpArrayBuffer({
        width: 96,
        height: 72,
        bitDepth: 4,
        maxLevel: 3,
        pixelLevelAt: (x, y, w, h) => {
          if (x < 4 || x >= w - 4 || y < 4 || y >= h - 4) return 0;
          const u = (x - 4) / Math.max(1, w - 8);
          if (y > h * 0.72 && (x % 3 === 0 || y % 3 === 0)) return 1;
          if (u < 0.25) return 0;
          if (u < 0.5) return 1;
          if (u < 0.75) return 2;
          return 3;
        },
      }),
  },
];
