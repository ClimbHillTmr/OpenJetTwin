import type {
  PrintheadPreset,
  Scale3LatencyResult,
  TwinControlState,
} from '../../contracts/index.ts';
import { clamp } from '../sharedPrimitives.ts';

/**
 * Domain 05C (`domains/printhead/orificeLatency`):
 * Cross-Dry-Zone Open-Time Latency Meniscus Evaporation,
 * Apparent Orifice Viscosity Growth & First-Drop Velocity Droop / Misfire.
 */
export function solveScale3OpenTimeLatency(
  preset: PrintheadPreset,
  controls: TwinControlState
): Scale3LatencyResult {
  const safeS = preset.fluid.open_time_safe_s ?? 5.0;
  const misfireS = Math.max(safeS + 0.5, preset.fluid.open_time_misfire_s ?? 45.0);
  const crossingDryZoneS = controls.dryZoneSpanMm / Math.max(5, controls.scanSpeedMmS);
  const effectiveIdleS = controls.idleLatencyS + crossingDryZoneS;

  const tauC = Math.max(4.0, (misfireS - safeS) * 0.45);
  const localViscosityRatio = 1 + 1.35 * (1 - Math.exp(-effectiveIdleS / tauC));

  let firstDropVelocityRatio = 1.0;
  let status: 'safe' | 'velocity_droop' | 'misfire' = 'safe';

  if (effectiveIdleS >= misfireS) {
    firstDropVelocityRatio = 0;
    status = 'misfire';
  } else if (effectiveIdleS >= safeS) {
    const excess = effectiveIdleS - safeS;
    const span = Math.max(1.0, misfireS - safeS);
    firstDropVelocityRatio = clamp(
      1.0 - 0.52 * (1 - Math.exp((-2.4 * excess) / span)),
      0.38,
      0.99
    );
    status = 'velocity_droop';
  } else {
    firstDropVelocityRatio = 1.0 - 0.015 * (effectiveIdleS / Math.max(0.5, safeS));
    status = 'safe';
  }

  return {
    effectiveIdleS,
    crossingDryZoneS,
    localViscosityRatio,
    firstDropVelocityRatio,
    status,
    safeDrySpanMm: safeS * controls.scanSpeedMmS,
    misfireDrySpanMm: misfireS * controls.scanSpeedMmS,
  };
}
