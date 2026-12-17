import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Pause,
  Play,
  SlidersHorizontal,
  Wind,
  Zap,
} from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  DpdLevel,
  TwinControlState,
} from '../../contracts/index.ts';
import { getCanvasPalette, type Language } from '../../utils/themeAndI18n.ts';
import { StepperControl, clampStepperValue, stepStepperValue } from '../dock';
import {
  advanceStrobeClockUs,
  renderAcousticsOscilloscopeCanvas,
  renderMeniscusStrobeCanvas,
  resolveStrobePhaseLabel,
} from '../viewports/acousticsCanvasRenderer';
import { renderDerbyEnvelopeCanvas } from '../viewports/envelopeCanvasRenderer';
import { renderFlightTrajectoryCanvas } from '../viewports/flightTrajectoryRenderer';

export type EngineeringDrawerSection =
  | 'stage'
  | 'fluidics'
  | 'substrate'
  | 'alignment'
  | 'metrology'
  | 'compliance';

export interface Stage1JettingProps {
  snapshot: CoupledTwinSnapshot;
  controls: TwinControlState;
  onChangeControls: (patch: Partial<TwinControlState>) => void;
  onOpenDrawerSection: (sectionId: EngineeringDrawerSection) => void;
  onNextStage: () => void;
  lang: Language;
  isNight: boolean;
}

const DPD_LEVELS: readonly DpdLevel[] = [1, 2, 3, 4, 5, 6];

export const Stage1Jetting: React.FC<Stage1JettingProps> = ({
  snapshot,
  controls,
  onChangeControls,
  onOpenDrawerSection,
  onNextStage,
  lang,
  isNight,
}) => {
  const oscCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const strobeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const flightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const derbyCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [playing, setPlaying] = useState(true);
  const [slowMo, setSlowMo] = useState(false);
  const [strobeUs, setStrobeUs] = useState<number>(14);
  const strobeRef = useRef<number>(14);
  const flightPhaseRef = useRef<number>(0.45);
  const lastSyncedStrobeRef = useRef<number>(14);
  const scrubbingOscRef = useRef<boolean>(false);

  const zh = lang === 'zh';
  const resolvedTheme = isNight ? 'dark' : 'light';
  const { preset, scale1, scale3, scale4, stageWindow, envelope } = snapshot;

  // Keep oscilloscope synced to strobe time + ResizeObserver
  useEffect(() => {
    const canvas = oscCanvasRef.current;
    if (!canvas) return;
    const draw = () => {
      renderAcousticsOscilloscopeCanvas({
        canvas,
        pal: getCanvasPalette(resolvedTheme),
        isLight: !isNight,
        zh,
        trace: scale1.waveformTrace,
        waveformPhases: scale1.waveformPhases,
        dpd: controls.dpd,
        driveVoltageV: scale1.effectiveDriveVoltageV,
        thresholdVoltageV: preset.waveform.threshold_voltage_v,
        tailBrakingFactor: scale1.tailBrakingFactor,
        strobeTimeUs: strobeUs,
        strobeKinematics: scale1.strobeKinematics,
        meniscusPressureMbar: controls.meniscusPressureMbar,
      });
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [
    controls.dpd,
    controls.meniscusPressureMbar,
    isNight,
    preset.waveform.threshold_voltage_v,
    resolvedTheme,
    scale1.effectiveDriveVoltageV,
    scale1.strobeKinematics,
    scale1.tailBrakingFactor,
    scale1.waveformPhases,
    scale1.waveformTrace,
    strobeUs,
    zh,
  ]);

  // Derby Envelope canvas + ResizeObserver
  useEffect(() => {
    const canvas = derbyCanvasRef.current;
    if (!canvas) return;
    const draw = () => {
      renderDerbyEnvelopeCanvas({
        canvas,
        pal: getCanvasPalette(resolvedTheme),
        isLight: !isNight,
        zh,
        scale1,
        satelliteFree: envelope.satellite_free,
      });
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [envelope.satellite_free, isNight, resolvedTheme, scale1, zh]);

  // Redraw flight trajectory cleanly when paused or resized
  useEffect(() => {
    const canvas = flightCanvasRef.current;
    if (!canvas) return;
    const drawFlight = () => {
      renderFlightTrajectoryCanvas({
        canvas,
        pal: getCanvasPalette(resolvedTheme),
        isLight: !isNight,
        zh,
        standoffMm: controls.baseStandoffMm,
        scanSpeedMmS: controls.scanSpeedMmS,
        mainVolumePl: scale1.mainDropVolumePl,
        initialVelocityMS: scale1.initialVelocityMS,
        fluidDensityKgM3: preset.fluid.density_kg_m3,
        isJetting: scale1.isJetting,
        scale3Status: scale3.status,
        hasSatellite: scale1.hasSatellite,
        satelliteVolumePl: scale1.satelliteVolumePl,
        satelliteVelocityMS: scale1.satelliteVelocityMS,
        flightPhase01: playing ? flightPhaseRef.current : strobeRef.current / 99,
        strobeTimeUs: strobeRef.current,
      });
    };
    drawFlight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(drawFlight);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [
    controls.baseStandoffMm,
    controls.scanSpeedMmS,
    isNight,
    playing,
    preset.fluid.density_kg_m3,
    resolvedTheme,
    scale1.hasSatellite,
    scale1.initialVelocityMS,
    scale1.isJetting,
    scale1.mainDropVolumePl,
    scale1.satelliteVelocityMS,
    scale1.satelliteVolumePl,
    scale3.status,
    strobeUs,
    zh,
  ]);

  // Continuous 60 FPS strobe & flight trajectory animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let uiSyncCounter = 0;

    const drawStrobeAndFlight = (now: number) => {
      const pal = getCanvasPalette(resolvedTheme);
      const strobeCanvas = strobeCanvasRef.current;
      if (strobeCanvas) {
        renderMeniscusStrobeCanvas({
          canvas: strobeCanvas,
          pal,
          resolvedTheme,
          zh,
          nowMs: now,
          tUs: strobeRef.current,
          dpd: controls.dpd,
          nozzleRadiusUm: preset.geometry.nozzle_radius_um,
          scale1,
          scale3Status: scale3.status,
          meniscusPressureMbar: controls.meniscusPressureMbar,
        });
      }
      if (playing) {
        const flightCanvas = flightCanvasRef.current;
        if (flightCanvas) {
          renderFlightTrajectoryCanvas({
            canvas: flightCanvas,
            pal,
            isLight: !isNight,
            zh,
            standoffMm: controls.baseStandoffMm,
            scanSpeedMmS: controls.scanSpeedMmS,
            mainVolumePl: scale1.mainDropVolumePl,
            initialVelocityMS: scale1.initialVelocityMS,
            fluidDensityKgM3: preset.fluid.density_kg_m3,
            isJetting: scale1.isJetting,
            scale3Status: scale3.status,
            hasSatellite: scale1.hasSatellite,
            satelliteVolumePl: scale1.satelliteVolumePl,
            satelliteVelocityMS: scale1.satelliteVelocityMS,
            flightPhase01: flightPhaseRef.current,
            strobeTimeUs: strobeRef.current,
          });
        }
      }
    };

    const tick = (now: number) => {
      const dtS = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (playing) {
        const baseRateUsPerS = slowMo ? 6 : 22;
        strobeRef.current = advanceStrobeClockUs(strobeRef.current, dtS, baseRateUsPerS);
        flightPhaseRef.current = (flightPhaseRef.current + dtS * (slowMo ? 0.22 : 0.62)) % 1.0;
        uiSyncCounter += 1;
        if (
          uiSyncCounter % 2 === 0 &&
          Math.abs(strobeRef.current - lastSyncedStrobeRef.current) >= 0.1
        ) {
          const nextUs = Math.min(99, Number(strobeRef.current.toFixed(1)));
          lastSyncedStrobeRef.current = nextUs;
          setStrobeUs(nextUs);
        }
      }

      drawStrobeAndFlight(now);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    const strobeRo =
      typeof ResizeObserver !== 'undefined' && strobeCanvasRef.current
        ? new ResizeObserver(() => drawStrobeAndFlight(performance.now()))
        : null;
    if (strobeRo && strobeCanvasRef.current) strobeRo.observe(strobeCanvasRef.current);

    return () => {
      cancelAnimationFrame(rafId);
      strobeRo?.disconnect();
    };
  }, [
    controls.baseStandoffMm,
    controls.dpd,
    controls.meniscusPressureMbar,
    controls.scanSpeedMmS,
    isNight,
    playing,
    preset.fluid.density_kg_m3,
    preset.geometry.nozzle_radius_um,
    resolvedTheme,
    scale1,
    scale3.status,
    slowMo,
    zh,
  ]);

  const jumpToUs = (targetUs: number) => {
    const clamped = Math.max(0, Math.min(99, targetUs));
    const rounded = Number(clamped.toFixed(1));
    strobeRef.current = clamped;
    flightPhaseRef.current = clamped / 99;
    lastSyncedStrobeRef.current = rounded;
    setStrobeUs(rounded);
    setPlaying(false);
  };

  const handleOscScrub = (clientX: number, clientY: number) => {
    const canvas = oscCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padL = 40;
    const padR = 12;
    const frac = Math.max(
      0,
      Math.min(1, (clientX - rect.left - padL) / Math.max(20, rect.width - padL - padR))
    );
    const localY = clientY - rect.top;
    const trace = scale1.waveformTrace;
    const maxT = trace.length > 0 ? trace[trace.length - 1].tUs : 15.0;
    const targetUs = localY >= rect.height - 30 ? frac * 99 : frac * maxT;
    jumpToUs(targetUs);
  };

  const minV = Number(Math.min(12.5, preset.limits.voltage_range_v[0] - 0.8).toFixed(1));
  const maxV = Math.max(32, preset.limits.voltage_range_v[1]);
  const minPw = Math.min(140, preset.limits.pulse_width_range_ns?.[0] ?? 140);
  const maxPw = Math.max(450, preset.limits.pulse_width_range_ns?.[1] ?? 450);

  let voltageHighlight: string | undefined;
  if (scale1.voltageClamped) {
    voltageHighlight = zh
      ? `钳位至 ${scale1.effectiveDriveVoltageV.toFixed(1)} V`
      : `Clamped ${scale1.effectiveDriveVoltageV.toFixed(1)} V`;
  } else if (scale1.thresholdJitterCvPct > 6.0) {
    voltageHighlight = zh
      ? `近阈值抖动 CV=${scale1.thresholdJitterCvPct.toFixed(1)}%`
      : `Threshold jitter CV=${scale1.thresholdJitterCvPct.toFixed(1)}%`;
  }

  let speedHighlight: string | undefined;
  if (!stageWindow.isConstantVelocityCleared) {
    speedHighlight = zh
      ? `助跑侵入 ${stageWindow.trajectory.dieRampIntrusionMm.toFixed(2)} mm`
      : `Ramp intrudes ${stageWindow.trajectory.dieRampIntrusionMm.toFixed(2)} mm`;
  } else if (envelope.is_speed_over_limit) {
    speedHighlight = zh
      ? `超 ${controls.bppMode}bpp 上限 (${envelope.max_scan_speed_mm_s.toFixed(0)} mm/s)`
      : `> ${controls.bppMode}bpp ceiling (${envelope.max_scan_speed_mm_s.toFixed(0)})`;
  }

  const regimeText = (() => {
    if (scale1.meniscusState === 'air_ingestion') return zh ? '吸气断墨' : 'Air Ingestion';
    if (scale1.meniscusState === 'flooding') return zh ? '正压溢墨' : 'Flooding';
    if (scale3.status === 'misfire') return zh ? '待机漏喷' : 'Misfire';
    switch (scale1.regime) {
      case 'ideal_jetting':
        return zh ? '稳态单滴' : 'Ideal Single';
      case 'satellite_breakup':
        return zh ? '伴生卫星滴' : 'Satellites';
      case 'splash_atomization':
        return zh ? '高We飞溅' : 'Overdrive';
      case 'too_viscous':
        return zh ? '高黏阻滞' : 'Too Viscous';
      case 'insufficient_energy':
        return zh ? '能量不足' : 'Low Energy';
    }
  })();

  const regimePillClass =
    !scale1.isJetting ||
    scale1.meniscusState === 'air_ingestion' ||
    scale3.status === 'misfire' ||
    scale1.regime === 'too_viscous' ||
    scale1.regime === 'insufficient_energy'
      ? 'ojt-pill-alert'
      : scale1.hasSatellite ||
          scale1.regime === 'splash_atomization' ||
          scale1.meniscusState === 'flooding'
        ? 'ojt-pill-sand'
        : 'ojt-pill-sage';

  const phaseLabel = resolveStrobePhaseLabel(scale1, scale3.status, strobeUs, zh);
  const netLagUm =
    scale4.netAeroLagUm ??
    Math.max(0, controls.scanSpeedMmS * scale4.nominalFlightTimeUs * 1e-3 - scale4.couetteDriftUm);

  return (
    <div className="flex-1 min-h-0 flex gap-2.5 overflow-hidden">
      {/* Left Control Rail (266px) — 5 Stepped Controls + Mini Rheology Row + CTA */}
      <aside
        className="w-[266px] shrink-0 h-full flex flex-col justify-between overflow-y-auto ojt-scroll rounded-xl border p-2.5 space-y-2"
        style={{
          backgroundColor: 'var(--bg-alt)',
          borderColor: 'var(--line)',
        }}
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-1.5">
            <div className="min-w-0">
              <div className="ojt-eyebrow flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                <Zap className="h-3 w-3 shrink-0" />
                <span className="truncate">{zh ? 'PILLAR 01 · 出墨着陆' : 'PILLAR 01 · JET & LAND'}</span>
              </div>
              <h2 className="ojt-serif-title text-sm truncate" style={{ color: 'var(--ink)' }}>
                {zh ? '声腔波形与气动着陆' : 'Acoustics & Standoff Landing'}
              </h2>
            </div>
            <span className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold shrink-0 ${regimePillClass}`}>
              {scale1.isJetting ? `Z ${scale1.zNumber.toFixed(1)}` : 'NO JET'}
            </span>
          </div>

          <div className="ojt-card ojt-dock-accent-teal p-2.5 space-y-2">
            {/* 1. Drive Voltage V */}
            <StepperControl
              label={zh ? '驱动电压' : 'Drive Voltage'}
              symbol="V"
              value={controls.driveVoltageV}
              min={minV}
              max={maxV}
              step={0.5}
              unit="V"
              precision={1}
              highlight={voltageHighlight}
              highlightTone={scale1.voltageClamped ? 'alert' : 'sand'}
              onChange={(next) => onChangeControls({ driveVoltageV: next })}
            />

            {/* 2. Pulse Width t_p + t_ac snap chip */}
            <StepperControl
              label={zh ? '主脉冲宽度' : 'Pulse Width'}
              symbol="t_p"
              value={controls.pulseWidthNs}
              min={minPw}
              max={maxPw}
              step={10}
              unit="ns"
              precision={0}
              rightExtra={
                <button
                  type="button"
                  onClick={() =>
                    onChangeControls({
                      pulseWidthNs: clampStepperValue(scale1.acousticTransitNs, minPw, maxPw, 0),
                    })
                  }
                  className="ojt-pill-accent px-1 py-0.2 font-mono text-[9.5px] font-semibold hover:opacity-85 transition"
                  title={zh ? '一键锁定至半波谐振脉宽 t_ac' : 'Snap to half-wave resonance t_ac'}
                >
                  t_ac={scale1.acousticTransitNs.toFixed(0)}
                </button>
              }
              onChange={(next) => onChangeControls({ pulseWidthNs: next })}
            />

            {/* 3. Grayscale dpd chips + inline Δt_sub when dpd > 1 */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium" style={{ color: 'var(--ink)' }}>
                  {zh ? '灰阶连打' : 'Grayscale'}{' '}
                  <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                    (dpd)
                  </span>
                </span>
                <span className="font-mono text-[10.5px] font-semibold" style={{ color: 'var(--accent)' }}>
                  {controls.dpd}× → {scale1.idealCoalescedVolumePl.toFixed(2)} pL
                </span>
              </div>
              <div className="grid grid-cols-6 gap-1">
                {DPD_LEVELS.map((level) => {
                  const active = controls.dpd === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={() =>
                        onChangeControls({
                          dpd: level,
                          ...(level > 3 && controls.bppMode < 4 ? { bppMode: 4 } : {}),
                        })
                      }
                      className="py-0.5 rounded font-mono text-[11px] font-semibold border transition"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--accent)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent-ink)',
                            }
                          : {
                              backgroundColor: 'var(--surface-subtle)',
                              borderColor: 'var(--line)',
                              color: 'var(--ink-secondary)',
                            }
                      }
                    >
                      {level}
                    </button>
                  );
                })}
              </div>
              {controls.dpd > 1 && (
                <div className="pt-0.5">
                  <StepperControl
                    label={zh ? '子脉冲间隔' : 'Sub-Pulse'}
                    symbol="Δt_sub"
                    value={controls.subpulsePeriodNs}
                    min={280}
                    max={960}
                    step={20}
                    unit="ns"
                    precision={0}
                    onChange={(next) => onChangeControls({ subpulsePeriodNs: next })}
                  />
                </div>
              )}
            </div>

            {/* 4. Standoff Height H_0 */}
            <StepperControl
              label={zh ? '工作距高度' : 'Standoff Gap'}
              symbol="H₀"
              value={controls.baseStandoffMm}
              min={0.5}
              max={3.0}
              step={0.25}
              unit="mm"
              precision={2}
              chips={[
                { label: '0.5', value: 0.5 },
                { label: '1.0', value: 1.0 },
                { label: '1.5', value: 1.5 },
                { label: '2.5 mm', value: 2.5 },
              ]}
              onChange={(next) => onChangeControls({ baseStandoffMm: next })}
            />

            {/* 5. Scan Speed V_scan */}
            <StepperControl
              label={zh ? '扫描速度' : 'Scan Speed'}
              symbol="V_scan"
              value={controls.scanSpeedMmS}
              min={20}
              max={260}
              step={20}
              unit="mm/s"
              precision={0}
              highlight={speedHighlight}
              highlightTone="alert"
              chips={[
                { label: '60', value: 60 },
                { label: '120', value: 120 },
                { label: '240 mm/s', value: 240 },
              ]}
              onChange={(next) => onChangeControls({ scanSpeedMmS: next })}
            />

            {/* Compact 2-Column Ink Rheology Mini-Steppers (μ & γ) */}
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t" style={{ borderColor: 'var(--line)' }}>
              <div className="ojt-subcard px-1.5 py-1 space-y-0.5">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span style={{ color: 'var(--muted)' }}>μ (mPa·s)</span>
                  <strong style={{ color: 'var(--ink)' }}>{controls.viscosityMpaS.toFixed(1)}</strong>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    aria-label={zh ? '减小黏度' : 'Decrease viscosity'}
                    onClick={() =>
                      onChangeControls({
                        viscosityMpaS: stepStepperValue(controls.viscosityMpaS, -0.5, 1.5, 15.0, 1),
                      })
                    }
                    className="h-4 rounded border font-mono text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line-strong)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    −0.5
                  </button>
                  <button
                    type="button"
                    aria-label={zh ? '增大黏度' : 'Increase viscosity'}
                    onClick={() =>
                      onChangeControls({
                        viscosityMpaS: stepStepperValue(controls.viscosityMpaS, 0.5, 1.5, 15.0, 1),
                      })
                    }
                    className="h-4 rounded border font-mono text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line-strong)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    +0.5
                  </button>
                </div>
              </div>

              <div className="ojt-subcard px-1.5 py-1 space-y-0.5">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span style={{ color: 'var(--muted)' }}>γ (mN/m)</span>
                  <strong style={{ color: 'var(--ink)' }}>{controls.surfaceTensionMnM.toFixed(0)}</strong>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    aria-label={zh ? '减小表面张力' : 'Decrease surface tension'}
                    onClick={() =>
                      onChangeControls({
                        surfaceTensionMnM: stepStepperValue(controls.surfaceTensionMnM, -1, 22, 45, 1),
                      })
                    }
                    className="h-4 rounded border font-mono text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line-strong)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    −1
                  </button>
                  <button
                    type="button"
                    aria-label={zh ? '增大表面张力' : 'Increase surface tension'}
                    onClick={() =>
                      onChangeControls({
                        surfaceTensionMnM: stepStepperValue(controls.surfaceTensionMnM, 1, 22, 45, 1),
                      })
                    }
                    className="h-4 rounded border font-mono text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line-strong)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    +1
                  </button>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenDrawerSection('fluidics')}
            className="w-full ojt-subcard px-2.5 py-1.5 flex items-center justify-between gap-1.5 text-[10.5px] font-medium hover:opacity-90 transition"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <span className="inline-flex items-center gap-1 font-mono truncate">
              <SlidersHorizontal className="h-3 w-3 shrink-0" style={{ color: 'var(--sage)' }} />
              <span>P_men {controls.meniscusPressureMbar.toFixed(1)}mbar</span>
            </span>
            <span className="font-semibold shrink-0" style={{ color: 'var(--accent)' }}>
              {zh ? '调流道/负压 →' : 'Fluidics →'}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="ojt-btn ojt-btn-primary w-full py-2 text-xs font-semibold justify-between px-3 shrink-0"
        >
          <span>{zh ? '下一步：打印方案' : 'Next: Print Plan'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </aside>

      {/* Hero Workspace: 2x2 One-Screen Layout */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-2">
        {/* Top Row (52%): 5-Phase Waveform Oscilloscope + Meniscus Strobe */}
        <div className="flex-[52] min-h-0 grid grid-cols-12 gap-2">
          <section className="col-span-7 min-h-0 ojt-card flex flex-col overflow-hidden">
            <div className="ojt-viewport-head shrink-0 flex items-center justify-between gap-2 px-3 py-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <span className="ojt-eyebrow truncate">
                  {zh ? (
                    <>
                      五段式压电波形 <span className="normal-case">V(t)</span> 与声腔压力{' '}
                      <span className="normal-case">p(t)</span>
                    </>
                  ) : (
                    <>
                      5-PHASE WAVEFORM <span className="normal-case">V(t)</span> &amp; CAVITY{' '}
                      <span className="normal-case">p(t)</span>
                    </>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[10px] font-mono shrink-0">
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.waveformPhases.dwellEndUs + 0.15)}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[9.5px]"
                >
                  {zh ? '推墨' : 'Push'}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.meniscusRetractUs)}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[9.5px]"
                >
                  Ret {scale1.strobeKinematics.meniscusRetractUs.toFixed(1)}µs
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.pinchOffUs)}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[9.5px]"
                >
                  Pinch {scale1.strobeKinematics.pinchOffUs.toFixed(1)}µs
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.coalesceUs)}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[9.5px]"
                >
                  Coal {scale1.strobeKinematics.coalesceUs.toFixed(1)}µs
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex">
              <canvas
                ref={oscCanvasRef}
                onPointerDown={(e) => {
                  scrubbingOscRef.current = true;
                  handleOscScrub(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (scrubbingOscRef.current) handleOscScrub(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  scrubbingOscRef.current = false;
                }}
                onPointerLeave={() => {
                  scrubbingOscRef.current = false;
                }}
                className="w-full h-full flex-1 min-h-0 cursor-ew-resize"
              />
            </div>
          </section>

          <section className="col-span-5 min-h-0 ojt-card flex flex-col overflow-hidden">
            <div className="ojt-viewport-head shrink-0 flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="ojt-eyebrow truncate">
                {zh ? '喷孔弯月面拉丝与断裂频闪' : 'MENISCUS & LIGAMENT STROBE'}
              </span>
              <span className="ojt-pill-accent px-1.5 py-0.5 text-[10px] font-semibold shrink-0">
                {phaseLabel}
              </span>
            </div>

            <canvas ref={strobeCanvasRef} className="w-full flex-1 min-h-0" />

            <div
              className="shrink-0 border-t px-2.5 py-1.5 flex items-center gap-1.5 text-[10.5px]"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--line)',
              }}
            >
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="ojt-btn !px-1.5 !py-0.5"
                aria-label={playing ? (zh ? '暂停频闪' : 'Pause strobe') : zh ? '播放频闪' : 'Play strobe'}
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => setSlowMo((s) => !s)}
                className={`ojt-btn !px-1.5 !py-0.5 font-mono !text-[9.5px] ${slowMo ? 'ojt-btn-primary' : ''}`}
                title={zh ? '切换慢速微距观测' : 'Toggle slow-motion playback'}
              >
                {slowMo ? '0.3×' : '1.0×'}
              </button>
              <input
                type="range"
                aria-label={zh ? '频闪观测时间 (微秒)' : 'Strobe time (microseconds)'}
                min={0}
                max={99}
                step={0.5}
                value={strobeUs}
                style={
                  {
                    '--slider-pct': `${((strobeUs / 99) * 100).toFixed(1)}%`,
                  } as React.CSSProperties
                }
                onChange={(e) => jumpToUs(Number(e.target.value))}
                className="ojt-slider flex-1 min-w-0"
              />
              <span className="font-mono ojt-tabular font-semibold text-[11px] w-12 text-right shrink-0" style={{ color: 'var(--accent)' }}>
                {strobeUs.toFixed(1)}µs
              </span>
            </div>
          </section>
        </div>

        {/* Bottom Row (48%): Flight & Standoff H0 Landing + Derby Window & 4-KPI Ribbon */}
        <div className="flex-[48] min-h-0 grid grid-cols-12 gap-2">
          <section className="col-span-7 min-h-0 ojt-card flex flex-col overflow-hidden">
            <div className="ojt-viewport-head shrink-0 flex items-center justify-between gap-2 px-3 py-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Wind className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sage)' }} />
                <span className="ojt-eyebrow truncate">
                  {zh ? (
                    <>
                      工作距 <span className="normal-case">H₀={controls.baseStandoffMm.toFixed(2)} mm</span> 气动飞行与偏置着陆
                    </>
                  ) : (
                    <>
                      STANDOFF <span className="normal-case">H₀={controls.baseStandoffMm.toFixed(2)} mm</span> AERO FLIGHT &amp; LANDING
                    </>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-mono shrink-0">
                <span className="ojt-pill-sage px-1.5 py-0.2">
                  V_scan {controls.scanSpeedMmS} mm/s
                </span>
                {scale1.hasSatellite && (
                  <span className="ojt-pill-sand px-1.5 py-0.2">
                    {zh ? '卫星轨迹' : 'Sat Path'}
                  </span>
                )}
              </div>
            </div>
            <canvas ref={flightCanvasRef} className="w-full flex-1 min-h-0" />
          </section>

          <div className="col-span-5 min-h-0 flex flex-col gap-2">
            <section className="flex-1 min-h-0 ojt-card flex flex-col overflow-hidden">
              <div className="ojt-viewport-head shrink-0 flex items-center justify-between px-3 py-1">
                <span className="ojt-eyebrow truncate">
                  DERBY <span className="normal-case">(Re, We, Z)</span> {zh ? '适印窗口' : 'WINDOW'}
                </span>
                <span className={`px-1.5 py-0.2 text-[9.5px] font-semibold shrink-0 ${regimePillClass}`}>
                  {regimeText} · Oh={scale1.ohnesorge.toFixed(2)}
                </span>
              </div>
              <canvas ref={derbyCanvasRef} className="w-full flex-1 min-h-0" />
            </section>

            {/* Slim 4-KPI Ribbon */}
            <div className="shrink-0 grid grid-cols-4 gap-1.5 ojt-tabular">
              <div className="ojt-card px-2 py-1.5">
                <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '合滴体积 V_drop' : 'V_drop'}
                </div>
                <div className="font-mono text-xs font-bold truncate" style={{ color: 'var(--ink)' }}>
                  {scale1.idealCoalescedVolumePl.toFixed(2)} <span className="text-[9.5px] font-normal">pL</span>
                </div>
                <div className="text-[9.5px] font-mono truncate" style={{ color: 'var(--muted)' }}>
                  Z={scale1.zNumber.toFixed(1)} · We={scale1.weber.toFixed(0)}
                </div>
              </div>

              <div className="ojt-card px-2 py-1.5">
                <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '着陆末速 v_imp' : 'Impact v_imp'}
                </div>
                <div className="font-mono text-xs font-bold truncate" style={{ color: 'var(--accent)' }}>
                  {scale4.impactVelocityMS.toFixed(2)} <span className="text-[9.5px] font-normal">m/s</span>
                </div>
                <div className="text-[9.5px] font-mono truncate" style={{ color: 'var(--muted)' }}>
                  v_jet {scale1.initialVelocityMS.toFixed(1)} m/s
                </div>
              </div>

              <div className="ojt-card px-2 py-1.5">
                <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '飞行时间 t_f' : 'Flight t_f'}
                </div>
                <div className="font-mono text-xs font-bold truncate" style={{ color: 'var(--sage)' }}>
                  {scale4.nominalFlightTimeUs.toFixed(0)} <span className="text-[9.5px] font-normal">µs</span>
                </div>
                <div className="text-[9.5px] font-mono truncate" style={{ color: 'var(--muted)' }}>
                  H₀={controls.baseStandoffMm.toFixed(2)} mm
                </div>
              </div>

              <div className="ojt-card px-2 py-1.5">
                <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '着陆偏移 Δx' : 'Lag Δx_lag'}
                </div>
                <div
                  className="font-mono text-xs font-bold truncate"
                  style={{ color: netLagUm > 45 ? 'var(--sand)' : 'var(--ink)' }}
                >
                  {netLagUm.toFixed(1)} <span className="text-[9.5px] font-normal">µm</span>
                </div>
                <div className="text-[9.5px] font-mono truncate" style={{ color: 'var(--muted)' }}>
                  {scale1.hasSatellite
                    ? `${zh ? '卫星' : 'Sat'} ${((scale1.satelliteVolumePl / Math.max(0.1, scale1.idealCoalescedVolumePl)) * 100).toFixed(0)}%`
                    : zh
                      ? '无卫星滴'
                      : 'Sat-free'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
