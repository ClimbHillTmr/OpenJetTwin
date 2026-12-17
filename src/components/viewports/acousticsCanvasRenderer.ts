import type { Scale1AcousticsResult, Scale3LatencyResult } from '../../contracts/index.ts';
import type { getCanvasPalette, ResolvedTheme } from '../../utils/themeAndI18n.ts';

type CanvasPalette = ReturnType<typeof getCanvasPalette>;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function smoothstep(u: number): number {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface SampledTracePoint {
  voltageV: number;
  cavityPressureKpa: number;
  maxV: number;
  maxAbsP: number;
  traceMaxTUs: number;
}

/**
 * Interpolates instantaneous drive voltage V(t) and 1D acoustic pressure p(t) at arbitrary strobe time tUs.
 * Beyond the sampled pulse window, voltage returns cleanly to 0 V and cavity pressure relaxes exponentially.
 */
export function sampleWaveformTraceAtUs(
  trace: Scale1AcousticsResult['waveformTrace'],
  tUs: number,
  meniscusPressureMbar = -4.5
): SampledTracePoint {
  const baselineP = meniscusPressureMbar * 0.1;
  if (!trace || trace.length === 0) {
    return {
      voltageV: 0,
      cavityPressureKpa: baselineP,
      maxV: 34,
      maxAbsP: 45,
      traceMaxTUs: 3.6,
    };
  }

  let maxV = 34;
  let maxAbsP = 45;
  for (let i = 0; i < trace.length; i += 1) {
    if (trace[i].voltageV > maxV) maxV = trace[i].voltageV;
    const ap = Math.abs(trace[i].cavityPressureKpa);
    if (ap > maxAbsP) maxAbsP = ap;
  }

  const last = trace[trace.length - 1];
  const traceMaxTUs = last.tUs;

  if (tUs <= trace[0].tUs) {
    return {
      voltageV: trace[0].voltageV,
      cavityPressureKpa: trace[0].cavityPressureKpa,
      maxV,
      maxAbsP,
      traceMaxTUs,
    };
  }

  if (tUs >= traceMaxTUs) {
    const dt = tUs - traceMaxTUs;
    const decay = Math.exp(-dt / 1.5);
    return {
      voltageV: 0,
      cavityPressureKpa: baselineP + (last.cavityPressureKpa - baselineP) * decay,
      maxV,
      maxAbsP,
      traceMaxTUs,
    };
  }

  let lo = 0;
  let hi = trace.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (trace[mid].tUs <= tUs) lo = mid;
    else hi = mid;
  }
  const p0 = trace[lo];
  const p1 = trace[hi];
  const span = Math.max(1e-6, p1.tUs - p0.tUs);
  const f = clamp((tUs - p0.tUs) / span, 0, 1);

  return {
    voltageV: lerp(p0.voltageV, p1.voltageV, f),
    cavityPressureKpa: lerp(p0.cavityPressureKpa, p1.cavityPressureKpa, f),
    maxV,
    maxAbsP,
    traceMaxTUs,
  };
}

export function advanceStrobeClockUs(
  currentUs: number,
  dtS: number,
  rateUsPerS: number
): number {
  const next = currentUs + Math.max(0, dtS) * Math.max(0, rateUsPerS);
  return ((next % 99.0) + 99.0) % 99.0;
}

export function resolveStrobePhaseLabel(
  scale1: Pick<Scale1AcousticsResult, 'isJetting' | 'strobeKinematics'>,
  scale3Status: 'safe' | 'velocity_droop' | 'misfire',
  strobeUs: number,
  zh: boolean
): string {
  const k = scale1.strobeKinematics;
  if (!scale1.isJetting) return zh ? '未起喷' : 'Sub-Threshold';
  if (scale3Status === 'misfire') {
    return zh ? '开孔挥发失喷 (Misfire)' : 'Open-Time Misfire';
  }
  if (strobeUs < k.meniscusRetractUs) return zh ? '声腔蓄压伸出' : 'Meniscus Push';
  if (strobeUs < k.pinchOffUs) return zh ? '液丝拉细夹断' : 'Ligament Necking';
  if (strobeUs < k.coalesceUs) return zh ? '多脉冲追尾合滴' : 'Coalescence';
  return zh ? '自由飞行弹道' : 'Ballistic Flight';
}

export interface StrobeKinematicsState {
  phase: 'idle_or_misfire' | 'retract' | 'ligament' | 'coalescing' | 'flight';
  meniscusBowUm: number;
  restingSagUm: number;
  headZUm: number;
  headRadiusUm: number;
  mainRadiusUm: number;
  neckRadiusUm: number;
  mergeFrac: number;
  subDropZUm: number[];
  subDropRadiiUm: number[];
  hasVisibleSatellite: boolean;
  satelliteAttachedFrac: number;
  satelliteZUm: number;
  satelliteRadiusUm: number;
}

/**
 * Pure C0-continuous solver-driven stroboscopic breakup & coalescence kinematics
 * derived from `scale1.strobeKinematics`, `scale1.meniscusSagRatio`, and `scale1.dpdLadder`.
 */
export function computeStrobeKinematicsState(
  tUs: number,
  scale1: Scale1AcousticsResult,
  nozzleRadiusUm: number,
  dpdOverride?: number
): StrobeKinematicsState {
  const rNozUm = Math.max(3, nozzleRadiusUm);
  const restingSagUm = clamp(scale1.meniscusSagRatio, -1.15, 1.15) * rNozUm * 0.65;
  const mainVolPl = Math.max(0.35, scale1.mainDropVolumePl);
  const mainRadiusUm = Math.cbrt((3 * mainVolPl * 1000) / (4 * Math.PI));

  if (!scale1.isJetting) {
    const vibAmp =
      scale1.meniscusState === 'air_ingestion'
        ? 0.08
        : scale1.meniscusState === 'flooding'
          ? 0.35
          : 0.25;
    const bulgeUm =
      restingSagUm +
      rNozUm * vibAmp * Math.sin(tUs * 0.42) * Math.exp(-tUs * 0.055);
    return {
      phase: 'idle_or_misfire',
      meniscusBowUm: bulgeUm,
      restingSagUm,
      headZUm: Math.max(0, bulgeUm),
      headRadiusUm: rNozUm * 0.5,
      mainRadiusUm,
      neckRadiusUm: 0,
      mergeFrac: 0,
      subDropZUm: [],
      subDropRadiiUm: [],
      hasVisibleSatellite: false,
      satelliteAttachedFrac: 0,
      satelliteZUm: 0,
      satelliteRadiusUm: 0,
    };
  }

  const inferredDpd =
    scale1.baseDropVolumePl > 0.05 && scale1.nonlinearGainRatio > 0
      ? scale1.idealCoalescedVolumePl / (scale1.baseDropVolumePl * scale1.nonlinearGainRatio)
      : 1;
  const dpdCount = clamp(Math.round(dpdOverride ?? inferredDpd), 1, 6);
  const meniscusRetractUs = Math.max(0.5, scale1.strobeKinematics.meniscusRetractUs);
  const pinchOffUs = Math.max(meniscusRetractUs + 1.0, scale1.strobeKinematics.pinchOffUs);
  const coalesceUs = Math.max(pinchOffUs + 0.8, scale1.strobeKinematics.coalesceUs);
  const satellitePinchUs = Math.max(pinchOffUs, scale1.strobeKinematics.satellitePinchUs);

  const v0UmPerUs = Math.max(1.2, scale1.initialVelocityMS);
  const zAtRetractUm = rNozUm * 0.42;
  const leadBeadRadiusUm =
    dpdCount > 1 ? mainRadiusUm / Math.cbrt(dpdCount) : mainRadiusUm;

  let phase: StrobeKinematicsState['phase'] = 'flight';
  let meniscusBowUm = restingSagUm;
  let headZUm = 0;
  let headRadiusUm = mainRadiusUm;
  let neckRadiusUm = rNozUm * 0.65;
  let mergeFrac = 0;

  if (tUs < meniscusRetractUs) {
    phase = 'retract';
    const u = smoothstep(tUs / meniscusRetractUs);
    meniscusBowUm = lerp(restingSagUm, rNozUm * 0.42, u);
    headZUm = Math.max(0, meniscusBowUm);
    headRadiusUm = lerp(rNozUm * 0.65, rNozUm * 0.72, u);
    neckRadiusUm = rNozUm * 0.68;
  } else if (tUs < pinchOffUs) {
    phase = 'ligament';
    const v = clamp((tUs - meniscusRetractUs) / (pinchOffUs - meniscusRetractUs), 0, 1);
    const sv = smoothstep(v);
    meniscusBowUm = lerp(rNozUm * 0.42, rNozUm * 0.14, sv);
    headZUm = zAtRetractUm + (tUs - meniscusRetractUs) * v0UmPerUs;
    headRadiusUm = lerp(rNozUm * 0.72, leadBeadRadiusUm, sv);
    neckRadiusUm = rNozUm * (0.68 * Math.pow(1 - v, 1.3) + 0.05 * v);
  } else if (tUs < coalesceUs) {
    phase = 'coalescing';
    const dtPinch = tUs - pinchOffUs;
    meniscusBowUm =
      rNozUm * 0.14 * Math.exp(-dtPinch / 4.2) -
      rNozUm * 0.46 * Math.sin(dtPinch * 0.36) * Math.exp(-dtPinch / 11.5);
    headZUm = zAtRetractUm + (tUs - meniscusRetractUs) * v0UmPerUs;
    mergeFrac = smoothstep((tUs - pinchOffUs) / (coalesceUs - pinchOffUs));
    headRadiusUm = lerp(leadBeadRadiusUm, mainRadiusUm, mergeFrac);
    neckRadiusUm = 0;
  } else {
    phase = 'flight';
    const dtPinch = tUs - pinchOffUs;
    meniscusBowUm =
      rNozUm * 0.14 * Math.exp(-dtPinch / 4.2) -
      rNozUm * 0.46 * Math.sin(dtPinch * 0.36) * Math.exp(-dtPinch / 11.5);
    headZUm = zAtRetractUm + (tUs - meniscusRetractUs) * v0UmPerUs;
    mergeFrac = 1;
    headRadiusUm = mainRadiusUm;
    neckRadiusUm = 0;
  }

  const subDropZUm: number[] = [];
  const subDropRadiiUm: number[] = [];
  if (phase === 'coalescing') {
    const zPinchHeadUm = zAtRetractUm + (pinchOffUs - meniscusRetractUs) * v0UmPerUs;
    const spanAtPinchUm = Math.max(8, zPinchHeadUm * 0.62);
    for (let j = 0; j < dpdCount; j += 1) {
      const idxFromFront = dpdCount - 1 - j;
      const maxLagUm = (idxFromFront / Math.max(1, dpdCount - 1)) * spanAtPinchUm;
      const lagUm = dpdCount > 1 ? maxLagUm * (1 - mergeFrac) : 0;
      subDropZUm.push(Math.max(4, headZUm - lagUm));
      subDropRadiiUm.push(
        idxFromFront === 0
          ? headRadiusUm
          : leadBeadRadiusUm * (1 - 0.18 * mergeFrac)
      );
    }
  }

  const satVelUmPerUs = Math.max(0.8, scale1.satelliteVelocityMS);
  const satRadiusUm = Math.max(2.2, mainRadiusUm * 0.42);
  const hasVisibleSatellite = scale1.hasSatellite && tUs >= pinchOffUs;
  const zPinchRootSatUm = Math.max(
    4,
    (zAtRetractUm + (pinchOffUs - meniscusRetractUs) * v0UmPerUs) * 0.42
  );
  const satelliteZUm = hasVisibleSatellite
    ? zPinchRootSatUm + (tUs - pinchOffUs) * satVelUmPerUs
    : 0;
  const satelliteAttachedFrac =
    hasVisibleSatellite && satellitePinchUs > pinchOffUs + 0.05
      ? clamp(1 - (tUs - pinchOffUs) / (satellitePinchUs - pinchOffUs), 0, 1)
      : 0;

  return {
    phase,
    meniscusBowUm,
    restingSagUm,
    headZUm,
    headRadiusUm,
    mainRadiusUm,
    neckRadiusUm,
    mergeFrac,
    subDropZUm,
    subDropRadiiUm,
    hasVisibleSatellite,
    satelliteAttachedFrac,
    satelliteZUm,
    satelliteRadiusUm: satRadiusUm,
  };
}

export type WaveformPhaseId = 'pre_pull' | 'dwell' | 'push' | 'brake' | 'ringdown';

export interface WaveformPhaseBadgeLayout {
  id: WaveformPhaseId;
  startUs: number;
  endUs: number;
  x0: number;
  x1: number;
  anchorX: number;
  labelX: number;
}

/**
 * Computes pixel spans and guaranteed non-overlapping horizontal badge centers
 * for all 5 piezo waveform phases (Pre-Pull, Dwell, Push, Brake, Ringdown).
 */
export function layoutWaveformPhaseBadges(
  phases: Scale1AcousticsResult['waveformPhases'],
  padL: number,
  plotW: number,
  maxT: number,
  minGapPx = 48
): WaveformPhaseBadgeLayout[] {
  const safeMaxT = Math.max(1e-3, maxT);
  const safePlotW = Math.max(60, plotW);
  const intervals: { id: WaveformPhaseId; startUs: number; endUs: number }[] = [
    { id: 'pre_pull', startUs: phases.prePullStartUs, endUs: phases.prePullEndUs },
    { id: 'dwell', startUs: phases.prePullEndUs, endUs: phases.dwellEndUs },
    { id: 'push', startUs: phases.dwellEndUs, endUs: phases.pushEndUs },
    { id: 'brake', startUs: phases.pushEndUs, endUs: phases.brakeEndUs },
    { id: 'ringdown', startUs: phases.brakeEndUs, endUs: phases.cycleEndUs },
  ];

  const halfPad = Math.min(safePlotW * 0.1, minGapPx * 0.5);
  const effectiveGap = Math.min(minGapPx, (safePlotW - halfPad * 2) / Math.max(1, intervals.length - 1));
  const out: WaveformPhaseBadgeLayout[] = intervals.map((item) => {
    const x0 = padL + clamp(item.startUs / safeMaxT, 0, 1) * safePlotW;
    const x1 = padL + clamp(item.endUs / safeMaxT, 0, 1) * safePlotW;
    const anchorX = 0.5 * (x0 + x1);
    return {
      ...item,
      x0,
      x1,
      anchorX,
      labelX: clamp(anchorX, padL + halfPad, padL + safePlotW - halfPad),
    };
  });

  for (let i = 1; i < out.length; i += 1) {
    if (out[i].labelX < out[i - 1].labelX + effectiveGap) {
      out[i].labelX = out[i - 1].labelX + effectiveGap;
    }
  }
  const maxRight = padL + safePlotW - halfPad;
  if (out.length > 0 && out[out.length - 1].labelX > maxRight) {
    out[out.length - 1].labelX = maxRight;
    for (let i = out.length - 2; i >= 0; i -= 1) {
      if (out[i].labelX > out[i + 1].labelX - effectiveGap) {
        out[i].labelX = out[i + 1].labelX - effectiveGap;
      }
    }
  }
  return out;
}

export interface OscilloscopeRenderParams {
  canvas: HTMLCanvasElement;
  pal: CanvasPalette;
  isLight: boolean;
  zh: boolean;
  trace: Scale1AcousticsResult['waveformTrace'];
  waveformPhases?: Scale1AcousticsResult['waveformPhases'];
  dpd: number;
  driveVoltageV: number;
  thresholdVoltageV: number;
  tailBrakingFactor: number;
  strobeTimeUs?: number;
  strobeKinematics?: Scale1AcousticsResult['strobeKinematics'];
  meniscusPressureMbar?: number;
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Renders PWL drive voltage V(t) & 1D Bogy-Talke residual cavity pressure p(t) oscilloscope,
 * synchronized 1:1 with `strobeTimeUs` via a live playhead on the trace and a 0..99 µs timeline bar.
 */
export function renderAcousticsOscilloscopeCanvas({
  canvas,
  pal,
  isLight,
  zh,
  trace,
  waveformPhases,
  dpd,
  driveVoltageV,
  thresholdVoltageV,
  tailBrakingFactor,
  strobeTimeUs,
  strobeKinematics,
  meniscusPressureMbar = -4.5,
}: OscilloscopeRenderParams): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(220, rect.width);
  const h = Math.max(185, rect.height);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.scale(dpr, dpr);

  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, pal.bg);
  bgGrad.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const hasSyncBar = strobeTimeUs !== undefined;
  const syncBarReserve = hasSyncBar ? 38 : 0;
  const padL = 40;
  const padR = 12;
  const plotW = w - padL - padR;
  const vTop = waveformPhases ? 39 : 22;
  const plotBottom = h - 22 - syncBarReserve;

  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const gx = padL + (i / 4) * plotW;
    ctx.beginPath();
    ctx.moveTo(gx, vTop - 2);
    ctx.lineTo(gx, plotBottom);
    ctx.stroke();
  }
  for (let gy = vTop + 4; gy < plotBottom; gy += 26) {
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(w - padR, gy);
    ctx.stroke();
  }

  if (trace.length < 2) {
    ctx.restore();
    return;
  }

  const maxT = trace[trace.length - 1].tUs;

  // Shaded 5-phase waveform bands & non-overlapping top phase badges
  if (waveformPhases) {
    const badgeW = clamp(plotW / 5.8, 42, 82);
    const phaseLayouts = layoutWaveformPhaseBadges(
      waveformPhases,
      padL,
      plotW,
      maxT,
      badgeW + 4
    );
    const phaseMeta: Record<
      WaveformPhaseId,
      { label: string; band: string; stroke: string }
    > = {
      pre_pull: {
        label: zh ? '1吸墨' : 'Pre-Pull',
        band: isLight ? 'rgba(54, 104, 99, 0.09)' : 'rgba(165, 209, 194, 0.09)',
        stroke: pal.sageStroke,
      },
      dwell: {
        label: zh ? '2驻留' : 'Dwell',
        band: isLight ? 'rgba(81, 106, 116, 0.07)' : 'rgba(156, 187, 194, 0.07)',
        stroke: pal.muted,
      },
      push: {
        label: zh ? '3推墨' : 'Push',
        band: isLight ? 'rgba(32, 91, 109, 0.11)' : 'rgba(139, 202, 200, 0.12)',
        stroke: pal.driveStroke,
      },
      brake: {
        label: zh ? '4尾刹' : 'Brake',
        band: isLight ? 'rgba(139, 106, 78, 0.11)' : 'rgba(219, 185, 156, 0.12)',
        stroke: pal.sandStroke,
      },
      ringdown: {
        label: zh ? '5余振' : 'Ringdown',
        band: isLight ? 'rgba(202, 220, 223, 0.16)' : 'rgba(41, 70, 82, 0.22)',
        stroke: pal.muted,
      },
    };

    const pillFill = isLight ? 'rgba(251, 253, 251, 0.92)' : 'rgba(15, 35, 43, 0.90)';
    for (const item of phaseLayouts) {
      const meta = phaseMeta[item.id];
      const bw = Math.max(1, item.x1 - item.x0);
      ctx.fillStyle = meta.band;
      ctx.fillRect(item.x0, vTop, bw, plotBottom - vTop);

      // Vertical phase boundary hairlines
      ctx.strokeStyle = isLight ? 'rgba(25, 52, 62, 0.12)' : 'rgba(237, 246, 245, 0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(item.x0, vTop);
      ctx.lineTo(item.x0, plotBottom);
      ctx.stroke();

      // Leader line from badge down to phase span center
      ctx.strokeStyle = meta.stroke;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(item.labelX, 32.5);
      ctx.lineTo(item.anchorX, vTop);
      ctx.stroke();

      ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
      const tw = Math.min(badgeW, ctx.measureText(meta.label).width + 8);
      const bx = clamp(item.labelX - tw * 0.5, padL, w - padR - tw);
      drawRoundedPill(ctx, bx, 18.5, tw, 13.5, 3.5, pillFill, meta.stroke);
      ctx.fillStyle = meta.stroke;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.label, bx + tw * 0.5, 25.5, tw - 4);
    }
  }

  const traceBlockH = plotBottom - vTop - 16;
  const vH = traceBlockH * 0.48;
  let minTraceV = -12;
  let maxTraceV = driveVoltageV;
  for (const pt of trace) {
    if (pt.voltageV < minTraceV) minTraceV = pt.voltageV;
    if (pt.voltageV > maxTraceV) maxTraceV = pt.voltageV;
  }
  const maxV = Math.max(28, maxTraceV + 3);
  const minV = -Math.max(10, Math.abs(minTraceV) + 2.5);
  const vSpan = Math.max(1e-3, maxV - minV);
  const vToY = (v: number) => vTop + ((maxV - v) / vSpan) * vH;
  const vZeroY = vToY(0);
  const vBot = vTop + vH;

  // 0V reference baseline
  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, vZeroY);
  ctx.lineTo(w - padR, vZeroY);
  ctx.stroke();

  // Threshold dashed guide
  const vThY = vToY(thresholdVoltageV);
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = pal.sandStroke;
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(padL, vThY);
  ctx.lineTo(w - padR, vThY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = pal.sandStroke;
  ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`V_th ${thresholdVoltageV.toFixed(0)}V`, w - padR - 3, vThY - 3);

  // Soft translucent bipolar area relative to 0V
  const vFillGrad = ctx.createLinearGradient(0, vTop, 0, vBot);
  vFillGrad.addColorStop(
    0,
    isLight ? 'rgba(32, 91, 109, 0.24)' : 'rgba(139, 202, 200, 0.26)'
  );
  vFillGrad.addColorStop(
    1,
    isLight ? 'rgba(139, 106, 78, 0.12)' : 'rgba(219, 185, 156, 0.14)'
  );
  ctx.beginPath();
  ctx.moveTo(padL, vZeroY);
  trace.forEach((pt) => {
    const x = padL + (pt.tUs / maxT) * plotW;
    const y = vToY(pt.voltageV);
    ctx.lineTo(x, y);
  });
  ctx.lineTo(padL + plotW, vZeroY);
  ctx.closePath();
  ctx.fillStyle = vFillGrad;
  ctx.fill();

  // Crisp bipolar V(t) stroke
  ctx.save();
  ctx.strokeStyle = pal.driveStroke;
  ctx.lineWidth = 2.0;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  trace.forEach((pt, idx) => {
    const x = padL + (pt.tUs / maxT) * plotW;
    const y = vToY(pt.voltageV);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = pal.driveStroke;
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`V(t) 5-Phase · ${dpd} dpd`, padL, 11);

  if (tailBrakingFactor > 0.05) {
    const brakeText = zh
      ? `尾刹 ${(tailBrakingFactor * 100).toFixed(0)}%`
      : `Brake ${(tailBrakingFactor * 100).toFixed(0)}%`;
    const bw = ctx.measureText(brakeText).width + 10;
    drawRoundedPill(
      ctx,
      w - padR - bw,
      2,
      bw,
      13,
      4,
      pal.sageFill,
      pal.sageStroke
    );
    ctx.fillStyle = pal.sageStroke;
    ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(brakeText, w - padR - bw + 5, 11);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = pal.muted;
  ctx.font = '9px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`+${maxV.toFixed(0)}V`, padL - 4, vTop + 6);
  ctx.fillText('0V', padL - 4, vZeroY + 2);
  ctx.fillText(`${minV.toFixed(0)}V`, padL - 4, vBot);

  // Lower Trace: 1D Cavity Pressure p(t)
  const pTop = vBot + 16;
  const pH = Math.max(36, plotBottom - pTop);
  const pMid = pTop + pH * 0.5;
  let maxAbsP = 45;
  for (const pt of trace) {
    if (Math.abs(pt.cavityPressureKpa) > maxAbsP) {
      maxAbsP = Math.abs(pt.cavityPressureKpa);
    }
  }

  ctx.strokeStyle = pal.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, pMid);
  ctx.lineTo(w - padR, pMid);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(padL, pMid);
  trace.forEach((pt) => {
    const x = padL + (pt.tUs / maxT) * plotW;
    const y = pMid - (pt.cavityPressureKpa / maxAbsP) * (pH * 0.45);
    ctx.lineTo(x, y);
  });
  ctx.lineTo(padL + plotW, pMid);
  ctx.closePath();
  ctx.fillStyle = isLight
    ? 'rgba(156, 120, 88, 0.16)'
    : 'rgba(214, 181, 154, 0.16)';
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = pal.acousticStroke;
  ctx.lineWidth = 1.85;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  trace.forEach((pt, idx) => {
    const x = padL + (pt.tUs / maxT) * plotW;
    const y = pMid - (pt.cavityPressureKpa / maxAbsP) * (pH * 0.45);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = pal.acousticStroke;
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('p(t) 1D ACOUSTIC [kPa]', padL, pTop - 4);

  ctx.textAlign = 'right';
  ctx.fillStyle = pal.muted;
  ctx.font = '9px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`+${maxAbsP.toFixed(0)}`, padL - 4, pTop + 6);
  ctx.fillText(`-${maxAbsP.toFixed(0)}`, padL - 4, pTop + pH);

  ctx.textAlign = 'center';
  for (let tick = 0; tick <= 4; tick += 1) {
    const tVal = (tick / 4) * maxT;
    const x = padL + (tick / 4) * plotW;
    const alignX = tick === 0 ? x + 10 : tick === 4 ? x - 12 : x;
    ctx.fillText(`${tVal.toFixed(1)}µs`, alignX, plotBottom + 11);
  }

  // Synchronized Playhead on Trace + 0..99 µs Strobe Timeline Strip
  if (strobeTimeUs !== undefined) {
    const clampedStrobe = clamp(strobeTimeUs, 0, 99);
    const sampled = sampleWaveformTraceAtUs(trace, clampedStrobe, meniscusPressureMbar);
    const pillFill = isLight ? 'rgba(251, 253, 251, 0.90)' : 'rgba(15, 35, 43, 0.88)';

    if (clampedStrobe <= maxT) {
      const playX = padL + (clampedStrobe / maxT) * plotW;
      const vDotY = vToY(sampled.voltageV);
      const pDotY = pMid - (sampled.cavityPressureKpa / maxAbsP) * (pH * 0.45);

      ctx.save();
      ctx.strokeStyle = pal.alertStroke;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 2]);
      ctx.beginPath();
      ctx.moveTo(playX, vTop);
      ctx.lineTo(playX, plotBottom);
      ctx.stroke();
      ctx.restore();

      for (const [dotY, col] of [
        [vDotY, pal.driveStroke],
        [pDotY, pal.acousticStroke],
      ] as const) {
        ctx.fillStyle = pal.bg;
        ctx.beginPath();
        ctx.arc(playX, dotY, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(playX, dotY, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }

      const tag = `t=${clampedStrobe.toFixed(2)}µs · ${sampled.voltageV.toFixed(1)}V · ${sampled.cavityPressureKpa.toFixed(0)}kPa`;
      ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
      const tw = ctx.measureText(tag).width + 10;
      const tx = clamp(playX + 6, padL + 4, w - padR - tw - 2);
      drawRoundedPill(ctx, tx, vTop + 2, tw, 14, 4, pillFill, pal.alertStroke);
      ctx.fillStyle = pal.ink;
      ctx.textAlign = 'left';
      ctx.fillText(tag, tx + 5, vTop + 11.5);
    } else {
      ctx.save();
      ctx.strokeStyle = pal.alertStroke;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padL + plotW, vTop);
      ctx.lineTo(padL + plotW, plotBottom);
      ctx.stroke();
      ctx.restore();

      const postTag = zh
        ? `t=${clampedStrobe.toFixed(1)}µs → 脉冲后飞行段`
        : `t=${clampedStrobe.toFixed(1)}µs → Post-Pulse Flight`;
      ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
      const tw = ctx.measureText(postTag).width + 12;
      drawRoundedPill(ctx, w - padR - tw - 4, vTop + 2, tw, 14, 4, pillFill, pal.axis);
      ctx.fillStyle = pal.muted;
      ctx.textAlign = 'left';
      ctx.fillText(postTag, w - padR - tw + 2, vTop + 11.5);
    }

    // Bottom 0..99 us Synced Timeline Bar
    const barY = h - 14;
    const barH = 7;
    ctx.fillStyle = isLight ? 'rgba(202, 220, 223, 0.55)' : 'rgba(41, 70, 82, 0.72)';
    ctx.beginPath();
    ctx.roundRect(padL, barY, plotW, barH, 4);
    ctx.fill();

    // Highlighted [0..maxT] oscilloscope slice on the 0..99 us timeline
    const oscFrac = clamp(maxT / 99, 0.02, 1);
    ctx.fillStyle = isLight ? 'rgba(32, 91, 109, 0.28)' : 'rgba(139, 202, 200, 0.32)';
    ctx.beginPath();
    ctx.roundRect(padL, barY, Math.max(6, plotW * oscFrac), barH, 4);
    ctx.fill();

    if (strobeKinematics) {
      const marks: { t: number; label: string; color: string }[] = [
        { t: strobeKinematics.meniscusRetractUs, label: 'Ret', color: pal.driveStroke },
        { t: strobeKinematics.pinchOffUs, label: 'Pinch', color: pal.sandStroke },
        { t: strobeKinematics.coalesceUs, label: 'Coal', color: pal.sageStroke },
      ];
      ctx.font = '600 8px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      for (const m of marks) {
        if (m.t <= 99) {
          const mx = padL + (m.t / 99) * plotW;
          ctx.strokeStyle = m.color;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(mx, barY - 2);
          ctx.lineTo(mx, barY + barH + 2);
          ctx.stroke();
          ctx.fillStyle = m.color;
          ctx.fillText(m.label, clamp(mx, padL + 12, w - padR - 12), barY - 3.5);
        }
      }
    }

    const knobX = padL + (clampedStrobe / 99) * plotW;
    ctx.strokeStyle = pal.alertStroke;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(knobX, barY - 3);
    ctx.lineTo(knobX, barY + barH + 3);
    ctx.stroke();

    ctx.fillStyle = pal.alertStroke;
    ctx.beginPath();
    ctx.arc(knobX, barY + barH * 0.5, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.muted;
    ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('0µs', 6, barY + 7);
    ctx.textAlign = 'right';
    ctx.fillText('99µs', w - 8, barY + 7);
  }

  ctx.restore();
}

export interface MeniscusStrobeRenderParams {
  canvas: HTMLCanvasElement;
  pal: CanvasPalette;
  resolvedTheme: ResolvedTheme;
  zh: boolean;
  nowMs: number;
  tUs: number;
  dpd: number;
  nozzleRadiusUm: number;
  scale1: Scale1AcousticsResult;
  scale3Status: Scale3LatencyResult['status'];
  meniscusPressureMbar?: number;
}

/**
 * Renders the Nozzle Meniscus, Piezo Chamber & Ligament Breakup Strobe (0..99 µs):
 * - Piezo chamber wall deflection synced to V(t) and p(t)
 * - Resting meniscus curvature from `scale1.meniscusSagRatio` & `meniscusState`
 * - Smooth C0-continuous Bézier ligament necking through `pinchOffUs` into `dpd` coalescing drops
 * - Satellite breakup synced to `satellitePinchUs`
 */
export function renderMeniscusStrobeCanvas({
  canvas,
  pal,
  resolvedTheme,
  zh,
  nowMs,
  tUs,
  dpd,
  nozzleRadiusUm,
  scale1,
  scale3Status,
  meniscusPressureMbar = -4.5,
}: MeniscusStrobeRenderParams): void {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(200, rect.width);
  const h = Math.max(170, rect.height);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  const isLight = resolvedTheme === 'light';
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, pal.bg);
  bgGrad.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Upper Piezo Chamber + Tapered Nozzle Plate geometry
  const chamberTopY = 12;
  const nozzleExitY = clamp(Math.round(h * 0.23), 52, 86);
  const chamberBotY = Math.round(nozzleExitY * 0.66);
  const zMaxUm = 350;
  const pxPerUm = (h - nozzleExitY - 22) / zMaxUm;

  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
  ctx.fillStyle = pal.muted;
  ctx.textAlign = 'left';
  for (let zUm = 0; zUm <= 300; zUm += 50) {
    const yy = nozzleExitY + zUm * pxPerUm;
    ctx.beginPath();
    ctx.moveTo(8, yy);
    ctx.lineTo(w - 8, yy);
    ctx.stroke();
    ctx.fillText(`${zUm}µm`, 8, yy - 3);
  }

  const cx = w * 0.56;
  const rNozPx = clamp(nozzleRadiusUm * pxPerUm * 1.45, 11, 22);
  const chamberHalfPx = rNozPx * 2.1;

  // Instantaneous electrical & acoustic state for PZT chamber wall deflection
  const sampled = sampleWaveformTraceAtUs(
    scale1.waveformTrace,
    tUs,
    meniscusPressureMbar
  );
  const vNorm = clamp(sampled.voltageV / Math.max(20, sampled.maxV), -0.6, 1.0);
  const pNorm = clamp(sampled.cavityPressureKpa / Math.max(25, sampled.maxAbsP), -1, 1);
  const wallDeflectPx = vNorm * rNozPx * 0.34;
  const innerChamberHalfPx = chamberHalfPx - wallDeflectPx;

  const inkPrimary = isLight ? '#205b6d' : '#63b7b7';
  const inkHighlight = isLight ? '#579893' : '#c0ebe8';
  const inkGrad = ctx.createLinearGradient(cx - rNozPx, 0, cx + rNozPx, 0);
  inkGrad.addColorStop(0, inkPrimary);
  inkGrad.addColorStop(0.5, inkHighlight);
  inkGrad.addColorStop(1, inkPrimary);

  // Piezo chamber ink fluid cavity + pressure tint
  ctx.fillStyle = inkGrad;
  ctx.beginPath();
  ctx.moveTo(cx - innerChamberHalfPx, chamberTopY);
  ctx.lineTo(cx + innerChamberHalfPx, chamberTopY);
  ctx.lineTo(cx + innerChamberHalfPx, chamberBotY);
  ctx.lineTo(cx + rNozPx, nozzleExitY - 1);
  ctx.lineTo(cx - rNozPx, nozzleExitY - 1);
  ctx.lineTo(cx - innerChamberHalfPx, chamberBotY);
  ctx.closePath();
  ctx.fill();

  if (Math.abs(pNorm) > 0.05) {
    ctx.fillStyle =
      pNorm > 0
        ? `rgba(219, 130, 88, ${(0.28 * pNorm).toFixed(3)})`
        : `rgba(88, 175, 210, ${(0.28 * -pNorm).toFixed(3)})`;
    ctx.fill();
  }

  // Air-ingestion pocket inside nozzle throat when |P_men| > ΔP_cap
  if (scale1.meniscusState === 'air_ingestion') {
    ctx.fillStyle = pal.bg;
    ctx.beginPath();
    ctx.ellipse(cx, nozzleExitY - rNozPx * 0.58, rNozPx * 0.62, rNozPx * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.alertStroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Deflecting PZT actuator walls & tapered nozzle silicon plate
  const pztGlow = Math.abs(vNorm) > 0.08;
  for (const side of [-1, 1] as const) {
    const outerX = cx + side * chamberHalfPx * 1.45;
    const innerX = cx + side * innerChamberHalfPx;

    // PZT Piezo Block
    ctx.fillStyle = pztGlow
      ? isLight
        ? 'rgba(32, 91, 109, 0.25)'
        : 'rgba(139, 202, 200, 0.30)'
      : pal.nozzleWall;
    ctx.strokeStyle = pztGlow ? pal.driveStroke : pal.nozzleStroke;
    ctx.lineWidth = pztGlow ? 1.5 : 1.1;
    ctx.beginPath();
    ctx.rect(
      side < 0 ? outerX : innerX,
      chamberTopY,
      Math.abs(outerX - innerX),
      chamberBotY - chamberTopY
    );
    ctx.fill();
    ctx.stroke();

    // Nozzle Orifice Plate
    ctx.fillStyle = pal.nozzleWall;
    ctx.strokeStyle = pal.nozzleStroke;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx + side * chamberHalfPx * 1.78, chamberBotY);
    ctx.lineTo(innerX, chamberBotY);
    ctx.lineTo(cx + side * rNozPx, nozzleExitY - 2);
    ctx.lineTo(cx + side * rNozPx * 1.08, nozzleExitY);
    ctx.lineTo(cx + side * chamberHalfPx * 1.78, nozzleExitY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Wetted plate film indicator on flooding state
  if (scale1.meniscusState === 'flooding') {
    ctx.fillStyle = isLight ? 'rgba(32, 91, 109, 0.38)' : 'rgba(139, 202, 200, 0.42)';
    ctx.fillRect(cx - rNozPx * 2.1, nozzleExitY, rNozPx * 4.2, 2.5);
  }

  // PZT & live cavity callout beside chamber
  ctx.fillStyle = pztGlow ? pal.driveStroke : pal.muted;
  ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText('PZT', cx - chamberHalfPx * 1.5 - 4, chamberTopY + (chamberBotY - chamberTopY) * 0.55);

  const kin = computeStrobeKinematicsState(tUs, scale1, nozzleRadiusUm, dpd);
  const canJet = scale1.isJetting && scale3Status !== 'misfire';
  const pillFill = isLight ? 'rgba(251, 253, 251, 0.88)' : 'rgba(15, 35, 43, 0.86)';

  // Draw Meniscus Bow (resting or dynamic)
  const menBowPx = clamp(kin.meniscusBowUm * pxPerUm * 1.35, -rNozPx * 0.85, rNozPx * 0.85);
  ctx.fillStyle = menBowPx >= 0 ? inkGrad : pal.bg;
  ctx.beginPath();
  ctx.moveTo(cx - rNozPx, nozzleExitY - 1);
  ctx.quadraticCurveTo(cx, nozzleExitY + menBowPx * 2, cx + rNozPx, nozzleExitY - 1);
  ctx.closePath();
  ctx.fill();
  if (menBowPx < 0) {
    ctx.strokeStyle = scale1.meniscusState === 'air_ingestion' ? pal.alertStroke : inkHighlight;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  if (!canJet) {
    const msg =
      scale3Status === 'misfire'
        ? zh
          ? '待机挥发增黏 · 首滴漏喷'
          : 'Open-Time Evaporation Misfire'
        : scale1.meniscusState === 'air_ingestion'
          ? zh
            ? '弯月面吸气突破 · 断墨'
            : 'Meniscus Air Ingestion · No Jet'
          : zh
            ? '驱动能量不足或黏度过高'
            : 'Insufficient Energy / Over-Viscous';
    ctx.font = '600 10.5px system-ui, sans-serif';
    const mw = ctx.measureText(msg).width + 16;
    drawRoundedPill(
      ctx,
      (w - mw) * 0.5,
      h * 0.55 - 11,
      mw,
      22,
      6,
      pal.alertFill,
      pal.alertStroke
    );
    ctx.fillStyle = pal.alertStroke;
    ctx.textAlign = 'center';
    ctx.fillText(msg, w * 0.5, h * 0.55 + 4);
  } else {
    const headY = nozzleExitY + kin.headZUm * pxPerUm;
    const headRPx = Math.max(3.6, kin.headRadiusUm * pxPerUm * 1.32);
    const mainRPx = Math.max(4.4, kin.mainRadiusUm * pxPerUm * 1.32);

    if (kin.phase === 'ligament') {
      const neckRPx = Math.max(1.2, kin.neckRadiusUm * pxPerUm * 1.25);
      const midY = nozzleExitY + (headY - nozzleExitY) * 0.52;
      const rootW = rNozPx * 0.78;
      const pinchRatio = clamp(
        (tUs - scale1.strobeKinematics.meniscusRetractUs) /
          Math.max(0.5, scale1.strobeKinematics.pinchOffUs - scale1.strobeKinematics.meniscusRetractUs),
        0,
        1
      );

      // Continuous cubic Bézier ligament necking with multi-pulse wave modulation when dpd > 1
      ctx.fillStyle = inkGrad;
      ctx.beginPath();
      ctx.moveTo(cx - rootW, nozzleExitY - 1);
      if (dpd > 1) {
        const steps = 16;
        for (let s = 1; s <= steps; s += 1) {
          const frac = s / steps;
          const yy = lerp(nozzleExitY - 1, headY - headRPx * 0.25, frac);
          const taper = lerp(rootW, headRPx * 0.76, frac) * (1 - 0.58 * pinchRatio * Math.sin(Math.PI * frac));
          const swell = 1 + 0.16 * pinchRatio * Math.sin(frac * dpd * Math.PI * 2);
          ctx.lineTo(cx - Math.max(neckRPx, taper * swell), yy);
        }
      } else {
        ctx.bezierCurveTo(
          cx - rootW * 0.55,
          nozzleExitY + (midY - nozzleExitY) * 0.45,
          cx - neckRPx,
          midY,
          cx - headRPx * 0.78,
          headY - headRPx * 0.28
        );
      }
      ctx.arc(cx, headY, headRPx * 0.85, Math.PI, 0, true);
      if (dpd > 1) {
        const steps = 16;
        for (let s = steps; s >= 1; s -= 1) {
          const frac = s / steps;
          const yy = lerp(nozzleExitY - 1, headY - headRPx * 0.25, frac);
          const taper = lerp(rootW, headRPx * 0.76, frac) * (1 - 0.58 * pinchRatio * Math.sin(Math.PI * frac));
          const swell = 1 + 0.16 * pinchRatio * Math.sin(frac * dpd * Math.PI * 2);
          ctx.lineTo(cx + Math.max(neckRPx, taper * swell), yy);
        }
      } else {
        ctx.bezierCurveTo(
          cx + neckRPx,
          midY,
          cx + rootW * 0.55,
          nozzleExitY + (midY - nozzleExitY) * 0.45,
          cx + rootW,
          nozzleExitY - 1
        );
      }
      ctx.closePath();
      ctx.fill();
    } else if (kin.phase === 'coalescing' && dpd > 1 && kin.subDropZUm.length > 0) {
      // Smooth inter-drop filament fading out during early coalescence
      if (kin.mergeFrac < 0.7) {
        const tailY = nozzleExitY + kin.subDropZUm[0] * pxPerUm;
        const leadY = nozzleExitY + kin.subDropZUm[kin.subDropZUm.length - 1] * pxPerUm;
        ctx.strokeStyle = inkPrimary;
        ctx.lineWidth = Math.max(1.2, mainRPx * 0.42 * (1 - kin.mergeFrac / 0.7));
        ctx.beginPath();
        ctx.moveTo(cx, tailY);
        ctx.lineTo(cx, leadY);
        ctx.stroke();
      }
      for (let j = 0; j < kin.subDropZUm.length; j += 1) {
        const sy = nozzleExitY + kin.subDropZUm[j] * pxPerUm;
        const sr = Math.max(3.0, kin.subDropRadiiUm[j] * pxPerUm * 1.32);
        if (sy > h - 10) continue;
        const subGrad = ctx.createRadialGradient(cx - sr * 0.3, sy - sr * 0.3, 1, cx, sy, sr * 1.2);
        subGrad.addColorStop(0, inkHighlight);
        subGrad.addColorStop(0.65, inkPrimary);
        subGrad.addColorStop(1, isLight ? '#153b47' : '#1b535f');
        ctx.fillStyle = subGrad;
        ctx.beginPath();
        ctx.arc(cx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kin.phase === 'flight' || kin.phase === 'coalescing') {
      if (headY <= h - 12) {
        const osc =
          1 +
          0.14 *
            Math.exp(-Math.max(0, tUs - scale1.strobeKinematics.coalesceUs) / 14) *
            Math.cos(tUs * 0.68);
        const rx = mainRPx / Math.sqrt(osc);
        const ry = mainRPx * Math.sqrt(osc);
        const dropGrad = ctx.createRadialGradient(
          cx - mainRPx * 0.32,
          headY - mainRPx * 0.32,
          1,
          cx,
          headY,
          mainRPx * 1.25
        );
        dropGrad.addColorStop(0, inkHighlight);
        dropGrad.addColorStop(0.62, inkPrimary);
        dropGrad.addColorStop(1, isLight ? '#153b47' : '#1b535f');
        ctx.fillStyle = dropGrad;
        ctx.beginPath();
        ctx.ellipse(cx, headY, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.beginPath();
        ctx.ellipse(cx - rx * 0.32, headY - ry * 0.3, rx * 0.22, ry * 0.16, -0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const flightMsg = zh
          ? `↓ 飞行至基底 z=${kin.headZUm.toFixed(0)}µm`
          : `↓ In flight z=${kin.headZUm.toFixed(0)}µm`;
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
        const fw = ctx.measureText(flightMsg).width + 12;
        drawRoundedPill(ctx, cx - fw * 0.5, h - 42, fw, 17, 5, pillFill, pal.driveStroke);
        ctx.fillStyle = pal.driveStroke;
        ctx.textAlign = 'center';
        ctx.fillText(flightMsg, cx, h - 30);
      }
    }

    if (kin.hasVisibleSatellite) {
      const satY = nozzleExitY + kin.satelliteZUm * pxPerUm;
      const satR = Math.max(2.4, kin.satelliteRadiusUm * pxPerUm * 1.28);
      if (satY <= h - 14) {
        if (kin.satelliteAttachedFrac > 0.05) {
          ctx.strokeStyle = pal.sandStroke;
          ctx.lineWidth = Math.max(1.0, satR * 0.55 * kin.satelliteAttachedFrac);
          ctx.beginPath();
          ctx.moveTo(cx, satY);
          ctx.lineTo(cx, Math.min(h - 14, headY));
          ctx.stroke();
        }
        ctx.fillStyle = pal.sandStroke;
        ctx.beginPath();
        ctx.arc(cx, satY, satR, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.strokeStyle = pal.alertStroke;
        ctx.lineWidth = 1.35;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.arc(cx, satY, satR + 5 + 1.6 * Math.sin(nowMs * 0.012), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = pal.alertStroke;
        ctx.textAlign = 'left';
        ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(
          `${zh ? '卫星滴' : 'Sat'} ${scale1.satelliteVelocityMS.toFixed(1)}m/s`,
          cx + satR + 8,
          satY + 3
        );
      }
    }
  }

  // Pill-backed HUD badges
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
  const topTag = `Ø${(nozzleRadiusUm * 2).toFixed(0)}µm · t=${tUs.toFixed(1)}µs`;
  const topW = ctx.measureText(topTag).width + 12;
  drawRoundedPill(ctx, w - topW - 7, 5, topW, 16, 5, pillFill, pal.axis);
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'left';
  ctx.fillText(topTag, w - topW - 1, 16);

  const botTag = `Λ=${scale1.ligamentAspectRatio.toFixed(2)} / Λ_c=${scale1.criticalLigamentRatio.toFixed(2)}`;
  const botW = ctx.measureText(botTag).width + 12;
  drawRoundedPill(ctx, 7, h - 21, botW, 16, 5, pillFill, pal.axis);
  ctx.fillStyle = scale1.hasSatellite ? pal.alertStroke : pal.sageStroke;
  ctx.fillText(botTag, 13, h - 10);

  ctx.restore();
}
