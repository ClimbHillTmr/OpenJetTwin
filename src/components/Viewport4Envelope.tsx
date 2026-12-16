import React, { useEffect, useMemo, useRef } from 'react';
import { BarChart3, Sparkles } from 'lucide-react';
import { runThreeStrategyBenchmark } from '../domains';
import type { CoupledTwinSnapshot, StrategyTag } from '../contracts';
import {
  getCanvasPalette,
  type Language,
  type ResolvedTheme,
} from '../utils/themeAndI18n';
import { renderDerbyEnvelopeCanvas } from './viewports/envelopeCanvasRenderer';

interface Viewport4EnvelopeProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  resolvedTheme: ResolvedTheme;
  onSelectStrategy: (s: StrategyTag) => void;
  onOpenStrategyPk: () => void;
}

export const Viewport4Envelope: React.FC<Viewport4EnvelopeProps> = ({
  snapshot,
  lang,
  resolvedTheme,
  onSelectStrategy,
  onOpenStrategyPk,
}) => {
  const derbyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const { preset, controls, scale1, scale2, scale4, stageWindow, envelope } = snapshot;
  const zh = lang === 'zh';

  const strategyRows = useMemo(
    () => runThreeStrategyBenchmark(preset, controls),
    [preset, controls]
  );

  useEffect(() => {
    const canvas = derbyCanvasRef.current;
    if (!canvas) return;
    renderDerbyEnvelopeCanvas({
      canvas,
      pal: getCanvasPalette(resolvedTheme),
      isLight: resolvedTheme === 'light',
      zh,
      scale1,
      satelliteFree: envelope.satellite_free,
    });
  }, [envelope.satellite_free, resolvedTheme, scale1, zh]);

  const strategyLabel = (s: StrategyTag) => {
    if (s === 'fine_multipass') return zh ? '精细多趟' : 'Fine Multi-Pass';
    if (s === 'fast_singlepass') return zh ? '高速单趟' : 'Fast Single-Pass';
    return zh ? '分区锁边混合' : 'Hybrid Edge-Lock';
  };

  const tdmMax = envelope.tdm_waveform_max_freq_khz ?? Infinity;
  const freqLimiterLabel =
    tdmMax <= envelope.hardware_bpp_freq_khz && tdmMax <= envelope.acoustic_max_freq_khz
      ? zh
        ? 'TDM 波形时隙限速'
        : 'TDM cycle limit'
      : envelope.hardware_bpp_freq_khz <= envelope.acoustic_max_freq_khz
        ? `${controls.bppMode}bpp ${zh ? '带宽限速' : 'bandwidth'}`
        : zh
          ? '声腔阻尼振铃限速'
          : 'acoustic damping';

  const strokeSpanMm = (2 * stageWindow.trajectory.turnaroundHalfSpanMm).toFixed(1);

  return (
    <section className="ojt-card flex flex-col overflow-hidden">
      <div className="ojt-viewport-head flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="ojt-pill-accent font-mono text-[10.5px] font-bold px-1.5 py-0.5">
            04
          </span>
          <div>
            <div className="ojt-eyebrow">DIMENSIONLESS · DERBY ENVELOPE &amp; CEILINGS</div>
            <h2 className="text-xs font-semibold mt-0.5" style={{ color: 'var(--ink)' }}>
              {zh
                ? '喷头性能上限包络 (Derby 相图) 与等胶量三策略评分卡'
                : 'Printhead Capability Envelope (Derby Diagram) & Strategy Card'}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-mono ojt-tabular">
          <span className="ojt-pill-sage px-2 py-0.5">
            Oh={scale1.ohnesorge.toFixed(3)} · Z={scale1.zNumber.toFixed(2)}
          </span>
          <span className="ojt-pill-accent px-2 py-0.5">We={scale1.weber.toFixed(1)}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 flex-1 min-h-[252px]">
        <div
          className="sm:col-span-5 border-b sm:border-b-0 sm:border-r flex flex-col"
          style={{ borderColor: 'var(--line)' }}
        >
          <canvas ref={derbyCanvasRef} className="w-full flex-1 min-h-[198px]" />
          <div
            className="border-t px-2.5 py-1.5 text-[10px] flex items-center justify-between"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
              color: 'var(--muted)',
            }}
          >
            <span>{zh ? '安全免微吐干区跨度:' : 'Safe dry span:'}</span>
            <strong className="font-mono ojt-tabular" style={{ color: 'var(--sage)' }}>
              L_dry ≤ {envelope.safe_dry_span_mm.toFixed(0)} mm
            </strong>
          </div>
        </div>

        <div className="sm:col-span-7 p-2.5 flex flex-col justify-between gap-2 ojt-tabular">
          <div className="grid grid-cols-3 gap-1.5">
            <div className="ojt-subcard p-2">
              <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
                {zh ? '行频天花板' : 'Max Line Freq'}
              </div>
              <div className="font-mono text-sm font-bold" style={{ color: 'var(--accent)' }}>
                {envelope.max_line_freq_khz.toFixed(1)}{' '}
                <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>kHz</span>
              </div>
              <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                {freqLimiterLabel}
              </div>
            </div>

            <div className="ojt-subcard p-2">
              <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
                {zh ? '最高安全扫速' : 'Max Scan Speed'}
              </div>
              <div
                className="font-mono text-sm font-bold"
                style={{ color: envelope.is_speed_over_limit ? 'var(--alert)' : 'var(--sage)' }}
              >
                {envelope.max_scan_speed_mm_s.toFixed(0)}{' '}
                <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>mm/s</span>
              </div>
              <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                {zh ? '当前' : 'Now'} {controls.scanSpeedMmS} mm/s
              </div>
            </div>

            <div className="ojt-subcard p-2">
              <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
                {zh ? '流道峰值掉量' : 'Manifold Droop'}
              </div>
              <div
                className="font-mono text-sm font-bold"
                style={{
                  color:
                    scale2.peakVolumeDroopPct > 15
                      ? 'var(--alert)'
                      : scale2.peakVolumeDroopPct > 7
                        ? 'var(--sand)'
                        : 'var(--sage)',
                }}
              >
                -{scale2.peakVolumeDroopPct.toFixed(1)}%
              </div>
              <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                {scale2.activeNozzleCount} {zh ? '活跃孔' : 'active'}
              </div>
            </div>

            <div className="ojt-subcard p-2">
              <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
                {zh ? '着陆误差 RMS' : 'Landing RMS'}
              </div>
              <div
                className="font-mono text-sm font-bold"
                style={{ color: scale4.landingRmsErrorUm > 8 ? 'var(--sand)' : 'var(--accent)' }}
              >
                {scale4.landingRmsErrorUm.toFixed(1)}{' '}
                <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>µm</span>
              </div>
              <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                {zh ? '弓曲' : 'Bow'} ±{scale4.bowInducedShiftPeakUm.toFixed(1)}µm
              </div>
            </div>

            <div className="ojt-subcard p-2">
              <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
                {zh ? '禁区边缘越界' : 'Keep-Out Spill'}
              </div>
              <div
                className="font-mono text-sm font-bold"
                style={{ color: scale4.keepoutOverhangUm > 0.5 ? 'var(--alert)' : 'var(--sage)' }}
              >
                {scale4.keepoutOverhangUm.toFixed(1)}{' '}
                <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>µm</span>
              </div>
              <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                {scale4.keepoutOverhangUm > 0.5
                  ? zh ? '大滴越界外溢' : 'Edge spill!'
                  : zh ? '零越界锁边' : 'Zero overhang'}
              </div>
            </div>

            <div className="ojt-subcard p-2">
              <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
                {zh ? '单场总耗时' : 'Field Cycle'}
              </div>
              <div className="font-mono text-sm font-bold" style={{ color: 'var(--ink)' }}>
                {scale4.fieldCycleTimeS.toFixed(2)}{' '}
                <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>s</span>
              </div>
              <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
                {scale4.passCount} {zh ? `趟 (${strokeSpanMm}mm)` : `passes (${strokeSpanMm}mm)`}
              </div>
            </div>
          </div>

          <div className="ojt-subcard p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--ink)' }}>
                <BarChart3 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>{zh ? '等胶量三策略实时评分' : 'Iso-Dose Strategy Score'}</span>
              </span>
              <button
                type="button"
                onClick={onOpenStrategyPk}
                className="inline-flex items-center gap-1 text-[10.5px] font-medium underline underline-offset-2"
                style={{ color: 'var(--accent)' }}
              >
                <Sparkles className="h-3 w-3" />
                <span>{zh ? '完整对比矩阵' : 'Full Matrix'}</span>
              </button>
            </div>

            <div className="space-y-1">
              {strategyRows.map((row) => {
                const isCurr = controls.strategy === row.strategy;
                const barTone =
                  row.overallScore >= 75
                    ? 'var(--sage)'
                    : row.overallScore >= 55
                      ? 'var(--accent)'
                      : 'var(--sand)';
                return (
                  <button
                    key={row.strategy}
                    type="button"
                    onClick={() => onSelectStrategy(row.strategy)}
                    className="w-full flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[10.5px] border transition"
                    style={
                      isCurr
                        ? {
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent-border)',
                            color: 'var(--ink)',
                          }
                        : {
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--line)',
                            color: 'var(--ink-secondary)',
                          }
                    }
                  >
                    <span className="font-medium truncate w-28">{strategyLabel(row.strategy)}</span>
                    <span className="font-mono text-[9.5px] shrink-0" style={{ color: 'var(--muted)' }}>
                      {row.fieldCycleTimeS.toFixed(2)}s · -{row.peakManifoldDroopPct.toFixed(0)}% ·{' '}
                      {row.keepoutOverhangUm.toFixed(0)}µm
                    </span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      <span
                        className="hidden sm:inline-block w-10 h-1.5 rounded-full overflow-hidden"
                        style={{ backgroundColor: 'var(--line)' }}
                      >
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.min(100, Math.max(8, row.overallScore))}%`,
                            backgroundColor: barTone,
                          }}
                        />
                      </span>
                      <span
                        className={`font-mono font-semibold px-1.5 py-0.2 text-[10px] ${
                          row.overallScore >= 75
                            ? 'ojt-pill-sage'
                            : row.overallScore >= 55
                              ? 'ojt-pill-accent'
                              : 'ojt-pill-sand'
                        }`}
                      >
                        {row.overallScore}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
