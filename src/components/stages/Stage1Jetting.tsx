import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Pause,
  Play,
  SlidersHorizontal,
  Wind,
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
      : `Exceeds ${controls.bppMode}bpp ceiling (${envelope.max_scan_speed_mm_s.toFixed(0)})`;
  }

  const regimeText = (() => {
    if (scale1.meniscusState === 'air_ingestion') return zh ? '吸气断墨' : 'Air ingestion';
    if (scale1.meniscusState === 'flooding') return zh ? '正压溢墨' : 'Flooding';
    if (scale3.status === 'misfire') return zh ? '待机漏喷' : 'Misfire';
    switch (scale1.regime) {
      case 'ideal_jetting':
        return zh ? '稳态单滴' : 'Single drop';
      case 'satellite_breakup':
        return zh ? '伴生卫星滴' : 'Satellites';
      case 'splash_atomization':
        return zh ? '高 We 飞溅' : 'Overdrive';
      case 'too_viscous':
        return zh ? '高黏阻滞' : 'Too viscous';
      case 'insufficient_energy':
        return zh ? '能量不足' : 'Low energy';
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
      {/* Flat Left Control Rail (zero nested card-in-card cages, zero pre-heading eyebrows) */}
      <aside className="w-[272px] shrink-0 h-full ojt-rail flex flex-col justify-between overflow-y-auto ojt-scroll p-3 gap-3">
        <div className="space-y-3">
          <div
            className="flex items-center justify-between gap-2 pb-2 border-b"
            style={{ borderColor: 'var(--line)' }}
          >
            <h2 className="ojt-serif-title truncate" style={{ color: 'var(--ink)' }}>
              {zh ? '声腔波形与气动着陆' : 'Acoustics & Standoff Flight'}
            </h2>
            <span className={`px-2 py-0.5 font-semibold shrink-0 ${regimePillClass}`}>
              {scale1.isJetting ? `Z ${scale1.zNumber.toFixed(1)}` : zh ? '未出墨' : 'No jet'}
            </span>
          </div>

          <StepperControl
            label={zh ? '驱动电压' : 'Drive voltage'}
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

          <div className="pt-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
            <StepperControl
              label={zh ? '主脉冲宽度' : 'Pulse width'}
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
                  className="ojt-pill-accent px-1.5 py-0.5 text-[11.5px] font-semibold cursor-pointer"
                  title={zh ? '一键锁定至半波谐振脉宽' : 'Snap to half-wave resonance transit time'}
                >
                  t_ac={scale1.acousticTransitNs.toFixed(0)}
                </button>
              }
              onChange={(next) => onChangeControls({ pulseWidthNs: next })}
            />
          </div>

          {/* Connected segmented Grayscale dpd toggle */}
          <div className="pt-2.5 border-t space-y-1.5" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? '灰阶连打' : 'Grayscale drops'}{' '}
                <span className="ojt-tabular text-[12px]" style={{ color: 'var(--muted)' }}>
                  (dpd)
                </span>
              </span>
              <span className="ojt-tabular font-semibold text-[12.5px]" style={{ color: 'var(--accent)' }}>
                {controls.dpd}× · {scale1.idealCoalescedVolumePl.toFixed(2)} pL
              </span>
            </div>
            <div className="ojt-segmented w-full" role="group" aria-label="Grayscale drops per pixel">
              {DPD_LEVELS.map((level) => {
                const active = controls.dpd === level;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChangeControls({
                        dpd: level,
                        ...(level > 3 && controls.bppMode < 4 ? { bppMode: 4 } : {}),
                      })
                    }
                    className={`ojt-seg-btn ${active ? 'is-active' : ''}`}
                  >
                    {level}
                  </button>
                );
              })}
            </div>
            {controls.dpd > 1 && (
              <div className="pt-1">
                <StepperControl
                  label={zh ? '子脉冲间隔' : 'Sub-pulse period'}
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

          <div className="pt-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
            <StepperControl
              label={zh ? '工作距高度' : 'Standoff gap'}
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
          </div>

          <div className="pt-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
            <StepperControl
              label={zh ? '扫描速度' : 'Scan speed'}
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
          </div>

          {/* Ink rheology compact 2-column row */}
          <div
            className="pt-2.5 border-t grid grid-cols-2 gap-2"
            style={{ borderColor: 'var(--line)' }}
          >
            <div className="ojt-subcard p-2 space-y-1">
              <div className="flex items-center justify-between text-[12px] ojt-tabular">
                <span style={{ color: 'var(--muted)' }}>μ (mPa·s)</span>
                <strong style={{ color: 'var(--ink)' }}>{controls.viscosityMpaS.toFixed(1)}</strong>
              </div>
              <div className="ojt-segmented w-full">
                <button
                  type="button"
                  aria-label={zh ? '减小黏度' : 'Decrease viscosity'}
                  onClick={() =>
                    onChangeControls({
                      viscosityMpaS: stepStepperValue(controls.viscosityMpaS, -0.5, 1.5, 15.0, 1),
                    })
                  }
                  className="ojt-seg-btn !min-h-[22px] !px-1"
                >
                  -0.5
                </button>
                <button
                  type="button"
                  aria-label={zh ? '增大黏度' : 'Increase viscosity'}
                  onClick={() =>
                    onChangeControls({
                      viscosityMpaS: stepStepperValue(controls.viscosityMpaS, 0.5, 1.5, 15.0, 1),
                    })
                  }
                  className="ojt-seg-btn !min-h-[22px] !px-1"
                >
                  +0.5
                </button>
              </div>
            </div>

            <div className="ojt-subcard p-2 space-y-1">
              <div className="flex items-center justify-between text-[12px] ojt-tabular">
                <span style={{ color: 'var(--muted)' }}>γ (mN/m)</span>
                <strong style={{ color: 'var(--ink)' }}>{controls.surfaceTensionMnM.toFixed(0)}</strong>
              </div>
              <div className="ojt-segmented w-full">
                <button
                  type="button"
                  aria-label={zh ? '减小表面张力' : 'Decrease surface tension'}
                  onClick={() =>
                    onChangeControls({
                      surfaceTensionMnM: stepStepperValue(controls.surfaceTensionMnM, -1, 22, 45, 1),
                    })
                  }
                  className="ojt-seg-btn !min-h-[22px] !px-1"
                >
                  -1
                </button>
                <button
                  type="button"
                  aria-label={zh ? '增大表面张力' : 'Increase surface tension'}
                  onClick={() =>
                    onChangeControls({
                      surfaceTensionMnM: stepStepperValue(controls.surfaceTensionMnM, 1, 22, 45, 1),
                    })
                  }
                  className="ojt-seg-btn !min-h-[22px] !px-1"
                >
                  +1
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenDrawerSection('fluidics')}
            className="w-full ojt-subcard px-2.5 py-2 flex items-center justify-between gap-1.5 text-[12px] font-medium cursor-pointer"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <span className="inline-flex items-center gap-1.5 ojt-tabular truncate">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sage)' }} />
              <span>P_men {controls.meniscusPressureMbar.toFixed(1)} mbar</span>
            </span>
            <span className="font-semibold shrink-0" style={{ color: 'var(--accent)' }}>
              {zh ? '流道与负压' : 'Fluidics'}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="ojt-btn ojt-btn-primary w-full py-2 font-semibold justify-between px-3 shrink-0"
        >
          <span>{zh ? '下一步：打印方案' : 'Next: Print plan'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </aside>

      {/* Main 2x2 Workspace */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-2">
        <div className="flex-[52] min-h-0 grid grid-cols-12 gap-2">
          <section className="col-span-7 min-h-0 ojt-card flex flex-col overflow-hidden">
            <div className="ojt-viewport-head shrink-0 flex items-center justify-between gap-2 px-3 py-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <h3 className="ojt-panel-title truncate">
                  {zh ? '五段式压电波形 V(t) 与声腔压力 p(t)' : 'Five-phase drive waveform V(t) and cavity pressure p(t)'}
                </h3>
              </div>
              <div className="ojt-segmented shrink-0">
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.waveformPhases.dwellEndUs + 0.15)}
                  className="ojt-seg-btn !min-h-[22px] !px-2 !text-[11.5px]"
                >
                  {zh ? '推墨' : 'Push'}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.meniscusRetractUs)}
                  className="ojt-seg-btn !min-h-[22px] !px-2 !text-[11.5px]"
                >
                  Ret {scale1.strobeKinematics.meniscusRetractUs.toFixed(1)} µs
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.pinchOffUs)}
                  className="ojt-seg-btn !min-h-[22px] !px-2 !text-[11.5px]"
                >
                  Pinch {scale1.strobeKinematics.pinchOffUs.toFixed(1)} µs
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.coalesceUs)}
                  className="ojt-seg-btn !min-h-[22px] !px-2 !text-[11.5px]"
                >
                  Coal {scale1.strobeKinematics.coalesceUs.toFixed(1)} µs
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
              <h3 className="ojt-panel-title truncate">
                {zh ? '喷孔弯月面拉丝与断裂频闪' : 'Meniscus and ligament pinch-off strobe'}
              </h3>
              <span className="ojt-pill-accent px-2 py-0.5 font-semibold shrink-0">
                {phaseLabel}
              </span>
            </div>

            <canvas ref={strobeCanvasRef} className="w-full flex-1 min-h-0" />

            <div
              className="shrink-0 border-t px-2.5 py-1.5 flex items-center gap-2 text-[12px]"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--line)',
              }}
            >
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="ojt-btn !px-2 !py-1"
                aria-label={playing ? (zh ? '暂停频闪' : 'Pause strobe') : zh ? '播放频闪' : 'Play strobe'}
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => setSlowMo((s) => !s)}
                className={`ojt-btn !px-2 !py-1 ojt-tabular ${slowMo ? 'ojt-btn-primary' : ''}`}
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
              <span className="ojt-tabular font-semibold text-[12px] w-14 text-right shrink-0" style={{ color: 'var(--accent)' }}>
                {strobeUs.toFixed(1)} µs
              </span>
            </div>
          </section>
        </div>

        <div className="flex-[48] min-h-0 grid grid-cols-12 gap-2">
          <section className="col-span-7 min-h-0 ojt-card flex flex-col overflow-hidden">
            <div className="ojt-viewport-head shrink-0 flex items-center justify-between gap-2 px-3 py-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Wind className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sage)' }} />
                <h3 className="ojt-panel-title truncate">
                  {zh
                    ? `工作距 H₀=${controls.baseStandoffMm.toFixed(2)} mm 气动飞行与着陆`
                    : `Standoff H₀=${controls.baseStandoffMm.toFixed(2)} mm aerodynamic flight`}
                </h3>
              </div>
              <div className="flex items-center gap-1.5 ojt-tabular shrink-0">
                <span className="ojt-pill-sage px-2 py-0.5">
                  {controls.scanSpeedMmS} mm/s
                </span>
                {scale1.hasSatellite && (
                  <span className="ojt-pill-sand px-2 py-0.5">
                    {zh ? '卫星轨迹' : 'Satellite path'}
                  </span>
                )}
              </div>
            </div>
            <canvas ref={flightCanvasRef} className="w-full flex-1 min-h-0" />
          </section>

          <div className="col-span-5 min-h-0 flex flex-col gap-2">
            <section className="flex-1 min-h-0 ojt-card flex flex-col overflow-hidden">
              <div className="ojt-viewport-head shrink-0 flex items-center justify-between px-3 py-1.5">
                <h3 className="ojt-panel-title truncate">
                  {zh ? 'Derby (Re, We, Z) 适印窗口' : 'Derby (Re, We, Z) printability window'}
                </h3>
                <span className={`px-2 py-0.5 font-semibold shrink-0 ${regimePillClass}`}>
                  {regimeText} · Oh={scale1.ohnesorge.toFixed(2)}
                </span>
              </div>
              <canvas ref={derbyCanvasRef} className="w-full flex-1 min-h-0" />
            </section>

            {/* Single flat 1px hairline-divided 4-column telemetry strip */}
            <div
              className="ojt-kpi-strip shrink-0 grid grid-cols-4 divide-x ojt-tabular"
              style={{ borderColor: 'var(--line)' }}
            >
              <div className="px-2.5 py-1.5" style={{ borderColor: 'var(--line)' }}>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '合滴体积' : 'Drop volume'}
                </div>
                <div className="text-[13px] font-bold truncate" style={{ color: 'var(--ink)' }}>
                  {scale1.idealCoalescedVolumePl.toFixed(2)} <span className="text-[11.5px] font-normal">pL</span>
                </div>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
                  Z={scale1.zNumber.toFixed(1)} · We={scale1.weber.toFixed(0)}
                </div>
              </div>

              <div className="px-2.5 py-1.5" style={{ borderColor: 'var(--line)' }}>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '着陆末速' : 'Impact speed'}
                </div>
                <div className="text-[13px] font-bold truncate" style={{ color: 'var(--accent)' }}>
                  {scale4.impactVelocityMS.toFixed(2)} <span className="text-[11.5px] font-normal">m/s</span>
                </div>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
                  v₀ {scale1.initialVelocityMS.toFixed(1)} m/s
                </div>
              </div>

              <div className="px-2.5 py-1.5" style={{ borderColor: 'var(--line)' }}>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '飞行时间' : 'Flight time'}
                </div>
                <div className="text-[13px] font-bold truncate" style={{ color: 'var(--sage)' }}>
                  {scale4.nominalFlightTimeUs.toFixed(0)} <span className="text-[11.5px] font-normal">µs</span>
                </div>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
                  H₀ {controls.baseStandoffMm.toFixed(2)} mm
                </div>
              </div>

              <div className="px-2.5 py-1.5" style={{ borderColor: 'var(--line)' }}>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
                  {zh ? '着陆偏移' : 'Aero lag'}
                </div>
                <div
                  className="text-[13px] font-bold truncate"
                  style={{ color: netLagUm > 45 ? 'var(--sand)' : 'var(--ink)' }}
                >
                  {netLagUm.toFixed(1)} <span className="text-[11.5px] font-normal">µm</span>
                </div>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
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
