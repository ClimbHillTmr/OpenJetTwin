import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Pause,
  Play,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  DpdLevel,
  TwinControlState,
} from '../../contracts/index.ts';
import { getCanvasPalette, type Language } from '../../utils/themeAndI18n.ts';
import { SliderRow } from '../dock/SliderRow';
import {
  renderAcousticsOscilloscopeCanvas,
  renderMeniscusStrobeCanvas,
} from '../viewports/acousticsCanvasRenderer';
import { renderDerbyEnvelopeCanvas } from '../viewports/envelopeCanvasRenderer';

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
  const derbyCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [playing, setPlaying] = useState(true);
  const [slowMo, setSlowMo] = useState(false);
  const [strobeUs, setStrobeUs] = useState<number>(14);
  const strobeRef = useRef<number>(14);
  const lastSyncedStrobeRef = useRef<number>(14);
  const scrubbingOscRef = useRef<boolean>(false);

  const zh = lang === 'zh';
  const resolvedTheme = isNight ? 'dark' : 'light';
  const { preset, scale1, scale2, scale3, envelope } = snapshot;

  // Keep oscilloscope synced to strobe time
  useEffect(() => {
    const canvas = oscCanvasRef.current;
    if (!canvas) return;
    renderAcousticsOscilloscopeCanvas({
      canvas,
      pal: getCanvasPalette(resolvedTheme),
      isLight: !isNight,
      zh,
      trace: scale1.waveformTrace,
      dpd: controls.dpd,
      driveVoltageV: scale1.effectiveDriveVoltageV,
      thresholdVoltageV: preset.waveform.threshold_voltage_v,
      tailBrakingFactor: scale1.tailBrakingFactor,
      strobeTimeUs: strobeUs,
      strobeKinematics: scale1.strobeKinematics,
      meniscusPressureMbar: controls.meniscusPressureMbar,
    });
  }, [
    controls.dpd,
    controls.meniscusPressureMbar,
    isNight,
    preset.waveform.threshold_voltage_v,
    resolvedTheme,
    scale1.effectiveDriveVoltageV,
    scale1.strobeKinematics,
    scale1.tailBrakingFactor,
    scale1.waveformTrace,
    strobeUs,
    zh,
  ]);

  // Derby Envelope canvas
  useEffect(() => {
    const canvas = derbyCanvasRef.current;
    if (!canvas) return;
    renderDerbyEnvelopeCanvas({
      canvas,
      pal: getCanvasPalette(resolvedTheme),
      isLight: !isNight,
      zh,
      scale1,
      satelliteFree: envelope.satellite_free,
    });
  }, [envelope.satellite_free, isNight, resolvedTheme, scale1, zh]);

  // Continuous 60 FPS strobe animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let uiSyncCounter = 0;

    const tick = (now: number) => {
      const dtS = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (playing) {
        const baseRateUsPerS = slowMo ? 6 : 22;
        strobeRef.current = (strobeRef.current + dtS * baseRateUsPerS) % 99.5;
        uiSyncCounter += 1;
        if (
          uiSyncCounter % 2 === 0 &&
          Math.abs(strobeRef.current - lastSyncedStrobeRef.current) >= 0.1
        ) {
          const nextUs = Number(strobeRef.current.toFixed(1));
          lastSyncedStrobeRef.current = nextUs;
          setStrobeUs(nextUs);
        }
      }

      const canvas = strobeCanvasRef.current;
      if (canvas) {
        renderMeniscusStrobeCanvas({
          canvas,
          pal: getCanvasPalette(resolvedTheme),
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

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    controls.dpd,
    controls.meniscusPressureMbar,
    isNight,
    playing,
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
    lastSyncedStrobeRef.current = rounded;
    setStrobeUs(rounded);
    setPlaying(false);
  };

  const handleOscScrub = (clientX: number, clientY: number) => {
    const canvas = oscCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padL = 38;
    const padR = 12;
    const frac = Math.max(
      0,
      Math.min(1, (clientX - rect.left - padL) / Math.max(20, rect.width - padL - padR))
    );
    const localY = clientY - rect.top;
    const trace = scale1.waveformTrace;
    const maxT = trace.length > 0 ? trace[trace.length - 1].tUs : 3.6;
    const targetUs = localY >= rect.height - 32 ? frac * 99 : frac * maxT;
    jumpToUs(targetUs);
  };

  const minV = Number(Math.min(12.5, preset.limits.voltage_range_v[0] - 0.8).toFixed(2));
  const maxV = Math.max(32, preset.limits.voltage_range_v[1]);
  const minPw = Math.min(140, preset.limits.pulse_width_range_ns?.[0] ?? 140);
  const maxPw = Math.max(450, preset.limits.pulse_width_range_ns?.[1] ?? 450);

  let voltageHighlight: string | undefined;
  if (scale1.voltageClamped) {
    voltageHighlight = zh
      ? `电压超限，已硬件钳位至 ${scale1.effectiveDriveVoltageV.toFixed(1)} V`
      : `Voltage clamped to safe limit (${scale1.effectiveDriveVoltageV.toFixed(1)} V)`;
  } else if (scale1.thresholdJitterCvPct > 6.0) {
    voltageHighlight = zh
      ? `近阈值区体积抖动 CV=${scale1.thresholdJitterCvPct.toFixed(1)}%`
      : `Near-threshold volume jitter CV=${scale1.thresholdJitterCvPct.toFixed(1)}%`;
  }

  const regimeText = (() => {
    if (scale1.meniscusState === 'air_ingestion') {
      return zh ? '负压过深吸气断墨' : 'Air Ingestion (No Jet)';
    }
    if (scale1.meniscusState === 'flooding') {
      return zh ? '正压溢墨润湿' : 'Flooding / Weeping';
    }
    if (scale3.status === 'misfire') {
      return zh ? '待机增黏漏喷' : 'Open-Time Misfire';
    }
    switch (scale1.regime) {
      case 'ideal_jetting':
        return zh ? '稳态无卫星出墨' : 'Ideal Single-Drop';
      case 'satellite_breakup':
        return zh ? '尾随卫星滴断裂' : 'Satellite Breakup';
      case 'splash_atomization':
        return zh ? '高韦伯数飞溅区' : 'Splash / Overdrive';
      case 'too_viscous':
        return zh ? '高黏阻尼阻滞 (Z<1)' : 'Too Viscous (Z<1)';
      case 'insufficient_energy':
        return zh ? '能量不足 / 毛细阻滞' : 'Insufficient Energy';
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

  const phaseLabel = (() => {
    const k = scale1.strobeKinematics;
    if (!scale1.isJetting) return zh ? '未起喷' : 'Sub-Threshold';
    if (strobeUs < k.meniscusRetractUs) return zh ? '声腔蓄压伸出' : 'Meniscus Push';
    if (strobeUs < k.pinchOffUs) return zh ? '液丝拉细夹断' : 'Ligament Necking';
    if (strobeUs < k.coalesceUs) return zh ? '多脉冲追尾合滴' : 'Coalescence';
    return zh ? '自由飞行弹道' : 'Ballistic Flight';
  })();

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0">
      {/* Left Control Rail (~300px) — Strictly 6 Core Jetting Controls */}
      <aside
        className="w-full lg:w-[304px] shrink-0 border-b lg:border-b-0 lg:border-r flex flex-col justify-between p-3.5 gap-3"
        style={{
          backgroundColor: 'var(--bg-alt)',
          borderColor: 'var(--line)',
        }}
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="ojt-eyebrow flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
                <Zap className="h-3 w-3" />
                <span>{zh ? 'PILLAR 01 · 喷孔出墨' : 'PILLAR 01 · JETTING'}</span>
              </div>
              <h2 className="ojt-serif-title text-base mt-0.5" style={{ color: 'var(--ink)' }}>
                {zh ? '声腔波形与微滴成型' : 'Acoustics & Drop Formation'}
              </h2>
            </div>
            <span className={`px-2 py-0.5 text-[10.5px] font-semibold shrink-0 ${regimePillClass}`}>
              {scale1.isJetting ? `Z ${scale1.zNumber.toFixed(1)}` : 'NO JET'}
            </span>
          </div>

          <div className="ojt-card ojt-dock-accent-teal p-3 space-y-3">
            {/* Control 1: Drive Voltage V */}
            <SliderRow
              label={zh ? '驱动电压' : 'Drive Voltage'}
              symbol="V"
              value={controls.driveVoltageV}
              min={minV}
              max={maxV}
              step={0.1}
              unit="V"
              precision={1}
              highlight={voltageHighlight}
              highlightTone={scale1.voltageClamped ? 'alert' : 'sand'}
              onChange={(next) => onChangeControls({ driveVoltageV: next })}
            />

            {/* Control 2: Pulse Width t_p + t_ac snap */}
            <div className="space-y-1">
              <SliderRow
                label={zh ? '主脉冲宽度' : 'Pulse Width'}
                symbol="t_p"
                value={controls.pulseWidthNs}
                min={minPw}
                max={maxPw}
                step={5}
                unit="ns"
                precision={0}
                onChange={(next) => onChangeControls({ pulseWidthNs: next })}
              />
              <div className="flex items-center justify-between text-[10.5px]">
                <span style={{ color: 'var(--muted)' }}>
                  {zh ? '半波谐振参考:' : 'Half-wave resonance:'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeControls({ pulseWidthNs: Math.round(scale1.acousticTransitNs) })
                  }
                  className="ojt-pill-accent px-1.5 py-0.5 font-mono font-semibold hover:opacity-85 transition"
                  title={zh ? '一键锁定至声腔半波谐振脉宽 t_ac' : 'Snap pulse width to cavity resonance t_ac'}
                >
                  {zh ? '锁定' : 'Snap'} t_ac = {scale1.acousticTransitNs.toFixed(0)} ns
                </button>
              </div>
            </div>

            {/* Control 4: Grayscale dpd 1..6 */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium" style={{ color: 'var(--ink)' }}>
                  {zh ? '灰阶连打脉冲数' : 'Drops / Dot'}{' '}
                  <span className="font-mono text-[10.5px]" style={{ color: 'var(--muted)' }}>
                    (dpd)
                  </span>
                </span>
                <span className="font-mono text-[10.5px]" style={{ color: 'var(--accent)' }}>
                  {controls.dpd} × → {scale1.idealCoalescedVolumePl.toFixed(2)} pL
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
                      className="py-1 rounded-md font-mono text-xs font-semibold border transition"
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
            </div>

            {/* Control 3: Sub-Pulse Period Δt_sub (shown when dpd > 1) */}
            {controls.dpd > 1 && (
              <SliderRow
                label={zh ? '子脉冲间隔' : 'Sub-Pulse Period'}
                symbol="Δt_sub"
                value={controls.subpulsePeriodNs}
                min={280}
                max={960}
                step={10}
                unit="ns"
                precision={0}
                onChange={(next) => onChangeControls({ subpulsePeriodNs: next })}
              />
            )}

            {/* Control 5: Ink Viscosity μ */}
            <SliderRow
              label={zh ? '标称动力黏度' : 'Nominal Viscosity'}
              symbol="μ"
              value={controls.viscosityMpaS}
              min={1.5}
              max={15.0}
              step={0.1}
              unit="mPa·s"
              precision={1}
              highlight={
                scale2.thermalDeltaTC > 0.3
                  ? zh
                    ? `自热 ΔT=+${scale2.thermalDeltaTC.toFixed(1)}°C → 实际 μ_eff = ${scale1.effectiveViscosityMpaS.toFixed(2)} mPa·s`
                    : `Self-heat ΔT=+${scale2.thermalDeltaTC.toFixed(1)}°C → μ_eff = ${scale1.effectiveViscosityMpaS.toFixed(2)} mPa·s`
                  : undefined
              }
              highlightTone="sage"
              onChange={(next) => onChangeControls({ viscosityMpaS: next })}
            />

            {/* Control 6: Surface Tension γ */}
            <SliderRow
              label={zh ? '表面张力' : 'Surface Tension'}
              symbol="γ"
              value={controls.surfaceTensionMnM}
              min={22.0}
              max={45.0}
              step={0.5}
              unit="mN/m"
              precision={1}
              onChange={(next) => onChangeControls({ surfaceTensionMnM: next })}
            />
          </div>

          {/* Shortcut link to Fluidics / Meniscus Drawer */}
          <button
            type="button"
            onClick={() => onOpenDrawerSection('fluidics')}
            className="w-full ojt-subcard px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-medium hover:opacity-90 transition"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sage)' }} />
              <span className="font-mono">
                P_men {controls.meniscusPressureMbar.toFixed(1)} mbar
              </span>
            </span>
            <span className="font-semibold whitespace-nowrap" style={{ color: 'var(--accent)' }}>
              {zh ? '调流道/负压 →' : 'Fluidics →'}
            </span>
          </button>
        </div>

        {/* Next Stage CTA */}
        <button
          type="button"
          onClick={onNextStage}
          className="ojt-btn ojt-btn-primary w-full py-2.5 text-xs font-semibold justify-between px-3.5"
        >
          <span>{zh ? '→ 下一步：打印方案' : '→ Next: Print Plan'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </aside>

      {/* Hero Visualization Workspace */}
      <main className="flex-1 p-3 flex flex-col gap-3 min-w-0">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 flex-1">
          {/* Top-Left (~60%): Synchronized Drive & Pressure Oscilloscope */}
          <section className="xl:col-span-7 ojt-card flex flex-col overflow-hidden">
            <div className="ojt-viewport-head flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
              <div className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <div>
                  <div className="ojt-eyebrow">
                    {zh ? '同步驱动脉冲 V(t) 与声腔压力 p(t) 示波器' : 'SYNCED DRIVE V(t) & ACOUSTIC PRESSURE p(t)'}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-mono">
                <button
                  type="button"
                  onClick={() => jumpToUs(0.45)}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[10px]"
                >
                  {zh ? '脉冲峰值' : 'Pulse'}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.meniscusRetractUs)}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[10px]"
                >
                  Ret {scale1.strobeKinematics.meniscusRetractUs.toFixed(1)}µs
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.pinchOffUs)}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[10px]"
                >
                  Pinch {scale1.strobeKinematics.pinchOffUs.toFixed(1)}µs
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUs(scale1.strobeKinematics.coalesceUs)}
                  className="ojt-btn !px-1.5 !py-0.5 !text-[10px]"
                >
                  Coal {scale1.strobeKinematics.coalesceUs.toFixed(1)}µs
                </button>
              </div>
            </div>

            <div className="flex-1 flex flex-col min-h-[245px]">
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
                className="w-full flex-1 min-h-[235px] cursor-ew-resize"
              />
            </div>
          </section>

          {/* Right (~40%, Tall Format): Solver-Driven Nozzle Meniscus, Piezo Chamber & Ligament Strobe */}
          <section className="xl:col-span-5 xl:row-span-2 ojt-card flex flex-col overflow-hidden">
            <div className="ojt-viewport-head flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
              <div>
                <div className="ojt-eyebrow">
                  {zh ? '压电腔壁变形 · 弯月面拉丝与断裂频闪' : 'PIEZO CHAMBER · MENISCUS & LIGAMENT STROBE'}
                </div>
              </div>
              <span className="ojt-pill-accent px-2 py-0.5 text-[10.5px] font-semibold">
                {phaseLabel}
              </span>
            </div>

            <canvas ref={strobeCanvasRef} className="w-full flex-1 min-h-[340px]" />

            <div
              className="border-t px-3 py-2 space-y-1.5"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--line)',
              }}
            >
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="ojt-btn !px-2 !py-1"
                  aria-label={playing ? (zh ? '暂停频闪' : 'Pause strobe') : zh ? '播放频闪' : 'Play strobe'}
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setSlowMo((s) => !s)}
                  className={`ojt-btn !px-2 !py-1 font-mono !text-[10px] ${slowMo ? 'ojt-btn-primary' : ''}`}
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
                  className="ojt-slider flex-1"
                />
                <span className="font-mono ojt-tabular font-semibold text-xs w-14 text-right" style={{ color: 'var(--accent)' }}>
                  {strobeUs.toFixed(1)} µs
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
                <span>t_ret {scale1.strobeKinematics.meniscusRetractUs.toFixed(1)}µs</span>
                <span>t_pinch {scale1.strobeKinematics.pinchOffUs.toFixed(1)}µs</span>
                <span>t_coal {scale1.strobeKinematics.coalesceUs.toFixed(1)}µs</span>
                {scale1.hasSatellite && (
                  <span style={{ color: 'var(--alert)' }}>
                    t_sat {scale1.strobeKinematics.satellitePinchUs.toFixed(1)}µs
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Bottom-Left Companion: Derby (Re, We, Z) Window + 1..6 dpd Ladder */}
          <div className="xl:col-span-7 grid grid-cols-1 md:grid-cols-12 gap-3">
            <section className="md:col-span-7 ojt-card flex flex-col overflow-hidden">
              <div className="ojt-viewport-head flex items-center justify-between px-3 py-1.5">
                <span className="ojt-eyebrow">
                  {zh ? 'DERBY (Re, We, Z) 无量纲适印窗口' : 'DERBY (Re, We, Z) PRINTABILITY WINDOW'}
                </span>
                <span className="font-mono text-[10.5px]" style={{ color: 'var(--sage)' }}>
                  Oh={scale1.ohnesorge.toFixed(3)}
                </span>
              </div>
              <canvas ref={derbyCanvasRef} className="w-full flex-1 min-h-[200px]" />
            </section>

            <section className="md:col-span-5 ojt-card flex flex-col overflow-hidden">
              <div className="ojt-viewport-head flex items-center justify-between px-3 py-1.5">
                <span className="ojt-eyebrow">
                  {zh ? '1..6 DPD 脉冲体积/速度阶梯' : '1..6 DPD VOLUME / VELOCITY LADDER'}
                </span>
              </div>
              <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-center">
                {scale1.dpdLadder.map((row) => {
                  const active = row.dpd === controls.dpd;
                  return (
                    <button
                      key={row.dpd}
                      type="button"
                      onClick={() =>
                        onChangeControls({
                          dpd: row.dpd as DpdLevel,
                          ...(row.dpd > 3 && controls.bppMode < 4 ? { bppMode: 4 } : {}),
                        })
                      }
                      className="w-full flex items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-mono ojt-tabular border transition"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent)',
                              color: 'var(--ink)',
                              fontWeight: 600,
                            }
                          : {
                              backgroundColor: 'var(--surface-subtle)',
                              borderColor: 'var(--line)',
                              color: 'var(--ink-secondary)',
                            }
                      }
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <span style={{ color: active ? 'var(--accent)' : 'var(--muted)' }}>
                          {row.dpd} dpd
                        </span>
                        {row.hasSatellite && (
                          <span
                            className="text-[9px] px-1 rounded"
                            style={{
                              backgroundColor: 'var(--alert-soft)',
                              color: 'var(--alert)',
                            }}
                          >
                            {zh ? '卫星' : 'Sat'}
                          </span>
                        )}
                      </span>
                      <span>{row.volumePl.toFixed(2)} pL</span>
                      <span style={{ color: 'var(--muted)' }}>{row.velocityMS.toFixed(1)} m/s</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Bottom KPI Pills Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 ojt-tabular">
          <div className="ojt-card px-3 py-2">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '奥内佐格倒数 Z' : 'Inverse Oh (Z)'}
            </div>
            <div
              className="font-mono text-sm font-bold"
              style={{
                color:
                  scale1.zNumber >= 1 && scale1.zNumber <= 14
                    ? 'var(--sage)'
                    : 'var(--alert)',
              }}
            >
              {scale1.zNumber.toFixed(2)}
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              Oh = {scale1.ohnesorge.toFixed(3)} (1–14)
            </div>
          </div>

          <div className="ojt-card px-3 py-2">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '韦伯数 We' : 'Weber Number'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--accent)' }}>
              {scale1.weber.toFixed(1)}
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              Re = {scale1.reynolds.toFixed(1)}
            </div>
          </div>

          <div className="ojt-card px-3 py-2">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '合滴体积 V_drop' : 'Drop Volume'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--ink)' }}>
              {scale1.idealCoalescedVolumePl.toFixed(2)}{' '}
              <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>
                pL
              </span>
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              {zh ? '主滴' : 'Main'} {scale1.mainDropVolumePl.toFixed(2)} pL
            </div>
          </div>

          <div className="ojt-card px-3 py-2">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '出口初速 v_jet' : 'Jet Velocity'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--accent)' }}>
              {scale1.initialVelocityMS.toFixed(2)}{' '}
              <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>
                m/s
              </span>
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              {zh ? '效率' : 'η_ac'} {(scale1.resonanceEfficiency * 100).toFixed(0)}%
            </div>
          </div>

          <div className="ojt-card px-3 py-2">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '热耦合黏度 μ_eff / ΔT' : 'Thermal μ_eff / ΔT'}
            </div>
            <div className="font-mono text-sm font-bold" style={{ color: 'var(--sage)' }}>
              {scale1.effectiveViscosityMpaS.toFixed(2)}{' '}
              <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>
                mPa·s
              </span>
            </div>
            <div className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
              ΔT = +{scale2.thermalDeltaTC.toFixed(1)} °C
            </div>
          </div>

          <div className="ojt-card px-3 py-2">
            <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
              {zh ? '出墨流体态 Regime' : 'Jetting Regime'}
            </div>
            <div className="mt-0.5">
              <span className={`inline-block px-2 py-0.5 text-[11px] font-semibold ${regimePillClass}`}>
                {regimeText}
              </span>
            </div>
            <div className="text-[10px] font-mono mt-0.5" style={{ color: 'var(--muted)' }}>
              {scale1.hasSatellite
                ? `${zh ? '卫星占比' : 'Sat'} ${((scale1.satelliteVolumePl / Math.max(0.1, scale1.idealCoalescedVolumePl)) * 100).toFixed(0)}%`
                : zh
                  ? '零卫星拖尾'
                  : 'Satellite-free'}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
