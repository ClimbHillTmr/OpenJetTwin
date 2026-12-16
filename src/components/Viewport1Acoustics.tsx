import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { CoupledTwinSnapshot } from '../contracts';
import {
  getCanvasPalette,
  type Language,
  type ResolvedTheme,
} from '../utils/themeAndI18n';
import {
  renderAcousticsOscilloscopeCanvas,
  renderMeniscusStrobeCanvas,
} from './viewports/acousticsCanvasRenderer';

interface Viewport1AcousticsProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  resolvedTheme: ResolvedTheme;
}

export const Viewport1Acoustics: React.FC<Viewport1AcousticsProps> = ({
  snapshot,
  lang,
  resolvedTheme,
}) => {
  const oscCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const jetCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [playing, setPlaying] = useState(true);
  const [cycleUs, setCycleUs] = useState(44);
  const cycleRef = useRef(44);

  const { preset, controls, scale1, scale3 } = snapshot;
  const zh = lang === 'zh';

  useEffect(() => {
    const canvas = oscCanvasRef.current;
    if (!canvas) return;
    renderAcousticsOscilloscopeCanvas({
      canvas,
      pal: getCanvasPalette(resolvedTheme),
      isLight: resolvedTheme === 'light',
      zh,
      trace: scale1.waveformTrace,
      dpd: controls.dpd,
      driveVoltageV: scale1.effectiveDriveVoltageV,
      thresholdVoltageV: preset.waveform.threshold_voltage_v,
      tailBrakingFactor: scale1.tailBrakingFactor,
    });
  }, [
    controls.dpd,
    preset.waveform.threshold_voltage_v,
    resolvedTheme,
    scale1.effectiveDriveVoltageV,
    scale1.tailBrakingFactor,
    scale1.waveformTrace,
    zh,
  ]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const renderFrame = (now: number) => {
      const dtS = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (playing) {
        cycleRef.current = (cycleRef.current + dtS * 36) % 100;
        if (Math.round(now) % 4 === 0) {
          setCycleUs(Math.round(cycleRef.current));
        }
      }

      const canvas = jetCanvasRef.current;
      if (canvas) {
        renderMeniscusStrobeCanvas({
          canvas,
          pal: getCanvasPalette(resolvedTheme),
          resolvedTheme,
          zh,
          nowMs: now,
          tUs: cycleRef.current,
          dpd: controls.dpd,
          nozzleRadiusUm: preset.geometry.nozzle_radius_um,
          scale1,
          scale3Status: scale3.status,
        });
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [
    controls.dpd,
    playing,
    preset.geometry.nozzle_radius_um,
    resolvedTheme,
    scale1,
    scale3.status,
    zh,
  ]);

  const visibleLadder = scale1.dpdLadder.slice(0, 4);

  return (
    <section className="ojt-card flex flex-col overflow-hidden">
      <div className="ojt-viewport-head flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="ojt-pill-accent font-mono text-[10.5px] font-bold px-1.5 py-0.5">
            01
          </span>
          <div>
            <div className="ojt-eyebrow">µs · CAVITY ACOUSTICS &amp; COALESCENCE</div>
            <h2 className="text-xs font-semibold mt-0.5" style={{ color: 'var(--ink)' }}>
              {zh
                ? '单孔声腔波形与弯月面拉丝 / 追尾合滴微距频闪'
                : 'Single-Nozzle Acoustic Waveform & Meniscus Coalescence'}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono ojt-tabular">
          <span className="ojt-pill-accent px-2 py-0.5">
            V={scale1.idealCoalescedVolumePl.toFixed(2)} pL ({(scale1.nonlinearGainRatio * 100).toFixed(0)}%)
          </span>
          <span className="ojt-pill-sage px-2 py-0.5">
            v₀={scale1.initialVelocityMS.toFixed(2)} m/s
          </span>
          <span
            className={`px-2 py-0.5 font-sans font-medium ${
              !scale1.isJetting || scale3.status === 'misfire'
                ? 'ojt-pill-alert'
                : scale1.hasSatellite
                  ? 'ojt-pill-sand'
                  : 'ojt-pill-sage'
            }`}
          >
            {!scale1.isJetting || scale3.status === 'misfire'
              ? zh
                ? '漏喷 / 不起喷'
                : 'Misfire'
              : scale1.hasSatellite
                ? zh
                  ? '尾随卫星滴断裂'
                  : 'Satellite Breakup'
                : controls.dpd > 1
                  ? zh
                    ? '多脉冲无卫星合滴'
                    : 'Clean Coalescence'
                  : zh
                    ? '稳态单滴夹断'
                    : 'Steady Pinch-Off'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 flex-1 min-h-[252px]">
        <div
          className="sm:col-span-6 border-b sm:border-b-0 sm:border-r flex flex-col"
          style={{ borderColor: 'var(--line)' }}
        >
          <canvas ref={oscCanvasRef} className="w-full flex-1 min-h-[190px]" />
          <div
            className="grid grid-cols-4 gap-1.5 border-t px-2.5 py-1.5 text-[10px] font-mono ojt-tabular"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            {visibleLadder.map((row) => {
              const active = row.dpd === controls.dpd;
              return (
                <div
                  key={row.dpd}
                  className="rounded-md px-1.5 py-0.5 border transition"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent)',
                        }
                      : {
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--line)',
                          color: 'var(--muted)',
                        }
                  }
                >
                  <div className="flex items-center justify-between">
                    <span>{row.dpd}dpd</span>
                    {row.hasSatellite && <span style={{ color: 'var(--alert)' }}>●</span>}
                  </div>
                  <div className="font-semibold" style={{ color: 'var(--ink)' }}>
                    {row.volumePl.toFixed(2)}pL
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="sm:col-span-6 flex flex-col">
          <canvas ref={jetCanvasRef} className="w-full flex-1 min-h-[190px]" />
          <div
            className="flex items-center gap-2 border-t px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="ojt-btn !p-1"
              title={playing ? (zh ? '暂停频闪' : 'Pause strobe') : zh ? '继续播放' : 'Play strobe'}
            >
              {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
            <input
              type="range"
              aria-label={zh ? '频闪相位微秒' : 'Strobe phase microseconds'}
              min={0}
              max={99}
              step={1}
              value={cycleUs}
              style={
                {
                  '--slider-pct': `${((cycleUs / 99) * 100).toFixed(1)}%`,
                } as React.CSSProperties
              }
              onChange={(e) => {
                const v = Number(e.target.value);
                cycleRef.current = v;
                setCycleUs(v);
                setPlaying(false);
              }}
              className="ojt-slider flex-1"
            />
            <span
              className="font-mono ojt-tabular text-[10.5px] w-12 text-right"
              style={{ color: 'var(--ink-secondary)' }}
            >
              {cycleUs} µs
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
