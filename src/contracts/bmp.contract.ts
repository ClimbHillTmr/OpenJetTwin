/**
 * Domain Contract 02B: Raster Bitmap (`.bmp`) Input, Polarity/Grayscale Quantization,
 * Spatial Pitch Mapping & Coupled Multi-Domain Pattern Simulation Contract.
 */

export type BmpBitDepth = 1 | 2 | 4 | 8 | 24 | 32;

export type BmpPolarityMode =
  | 'auto'
  | 'dark_is_ink'
  | 'bright_is_ink'
  | 'direct_index';

export type BmpScalingMode = 'fit_active_zone' | 'physical_pitch';

export interface ParsedBmpRaster {
  fileName: string;
  width: number;
  height: number;
  bitDepth: BmpBitDepth;
  hasColorTable: boolean;
  /** True when palette entry 0 (or background corner average) is brighter than mid-gray */
  paletteZeroIsLight: boolean;
  maxRawIndex: number;
  /** Optional horizontal print resolution [DPI] decoded from BITMAPINFOHEADER biXPelsPerMeter */
  xDpi?: number;
  /** Optional vertical print resolution [DPI] decoded from BITMAPINFOHEADER biYPelsPerMeter */
  yDpi?: number;
  /** Row-major top-to-bottom perceived luminance [0 .. 255], length = width * height */
  luminance: Uint8Array;
  /** Row-major top-to-bottom raw palette index (for <=8-bit) or 4-bit quantized index, length = width * height */
  rawIndices: Uint8Array;
}

export interface BmpSimulationConfig {
  enabled: boolean;
  raster: ParsedBmpRaster;
  /** Optional additional per-pass BMP masks paired with primary raster for explicit multi-pass printing */
  companionPassRasters?: readonly ParsedBmpRaster[];
  polarity: BmpPolarityMode;
  /** False: BMP X = scan columns, BMP Y = nozzle rows. True: 90-deg transposed (BMP X = nozzles, BMP Y = scan columns). */
  transposeXY: boolean;
  /** `fit_active_zone`: scales pattern into central active printing zone; `physical_pitch`: 1:1 encoder step x nozzle pitch */
  scalingMode: BmpScalingMode;
  /** Show translucent reference bitmap underlay inside Viewport 3 2D substrate canvas */
  showUnderlayInVp3?: boolean;
}

export interface BmpSimulationSummary {
  fileName: string;
  rawWidth: number;
  rawHeight: number;
  effectiveCols: number;
  effectiveRows: number;
  bitDepth: BmpBitDepth;
  resolvedPolarity: Exclude<BmpPolarityMode, 'auto'>;
  scalingMode: BmpScalingMode;
  transposeXY: boolean;
  totalPixels: number;
  nonzeroPixels: number;
  inkCoveragePct: number;
  peakColumnConcurrencyPct: number;
  sampledCols: number;
  sampledRows: number;
  strideX: number;
  strideY: number;
  physicalSpanXMm: number;
  physicalSpanYMm: number;
  /** Pixel count mapped to each dpd level [0 .. 6] */
  dpdHistogram: [number, number, number, number, number, number, number];
}
