/**
 * Pure UI helper functions for the Engineering & Calibration Drawer.
 */

/**
 * Builds sorted optical encoder XDPI options without truncating 2400 (300 NPI),
 * 4800 (600 NPI), or custom >5080 DPI configurations.
 */
export function resolveEncoderXdpiOptions(activeEncoderXdpi: number): number[] {
  const safeActive =
    Number.isFinite(activeEncoderXdpi) && activeEncoderXdpi > 0
      ? Math.round(activeEncoderXdpi)
      : 2540;
  return Array.from(new Set([2000, 2540, 5080, safeActive])).sort((a, b) => a - b);
}
