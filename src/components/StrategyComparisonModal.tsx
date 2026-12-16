import React, { useMemo } from 'react';
import { Award, CheckCircle2, Sparkles, X } from 'lucide-react';
import { runThreeStrategyBenchmark } from '../domains';
import type { CoupledTwinSnapshot, StrategyTag } from '../contracts';
import type { Language } from '../utils/themeAndI18n';

interface StrategyComparisonModalProps {
  open: boolean;
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onSelectStrategy: (strategy: StrategyTag) => void;
  onClose: () => void;
}

export const StrategyComparisonModal: React.FC<StrategyComparisonModalProps> = ({
  open,
  snapshot,
  lang,
  onSelectStrategy,
  onClose,
}) => {
  const zh = lang === 'zh';
  const rows = useMemo(() => {
    if (!open) return [];
    return runThreeStrategyBenchmark(snapshot.preset, snapshot.controls);
  }, [open, snapshot.controls, snapshot.preset]);

  if (!open) return null;

  const fastestCycleS =
    rows.length > 0 ? Math.min(...rows.map((r) => r.fieldCycleTimeS)) : 1;

  const translateRow = (row: (typeof rows)[number]) => {
    const cycleRatio = row.fieldCycleTimeS / Math.max(1e-3, fastestCycleS);
    const dynamicVerdict = zh
      ? row.verdict
      : `${
          cycleRatio <= 1.05
            ? `Fastest cycle (${row.fieldCycleTimeS.toFixed(2)} s)`
            : `${row.fieldCycleTimeS.toFixed(2)} s cycle (${cycleRatio.toFixed(1)}× fastest)`
        }; ${
          row.keepoutOverhangUm <= 0.5
            ? 'zero Edge Guard Band spill'
            : `+${row.keepoutOverhangUm.toFixed(1)} µm keep-out spill`
        }; ${
          row.satelliteCount === 0
            ? 'no satellites'
            : `${row.satelliteCount} satellites`
        }; mesa CV ${row.mesaUniformityCvPct.toFixed(1)}%, manifold droop -${row.peakManifoldDroopPct.toFixed(1)}%.`;

    if (row.strategy === 'fine_multipass') {
      return {
        title: zh ? '精细多趟 · 纯小滴亚像素精修' : 'Fine Multi-Pass · Small-Drop Interleaving',
        sub: zh ? '全场锁定 1bpp (dpd=1) × 4 趟亚像素累加' : '1bpp (dpd=1) × 4 sub-pixel interleaved passes',
        verdict: dynamicVerdict,
      };
    }
    if (row.strategy === 'fast_singlepass') {
      return {
        title: zh ? '高速单趟 · 大液滴快速铺设' : 'Fast Single-Pass · Coalesced Fast-Fill',
        sub: zh ? '高灰阶合滴 (dpd=3~4) 单趟无分区高速铺设' : 'Unpartitioned dpd=3–4 single-pass fast deposition',
        verdict: dynamicVerdict,
      };
    }
    return {
      title: zh ? '分区锁边混合 · 深槽快填与边缘保护带' : 'Hybrid Edge-Lock · Trench Fill + Edge Guard Band',
      sub: zh
        ? '深槽腹地 dpd=3 快填 + 台面/边缘保护带 dpd=1 锁边'
        : 'dpd=3 deep-trench fill + dpd=1 Edge Guard Band & mesa lock',
      verdict: dynamicVerdict,
    };
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm p-3 sm:p-6"
      style={{ backgroundColor: 'var(--backdrop-bg)' }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="max-w-5xl w-full max-h-[90vh] overflow-y-auto rounded-xl border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line-strong)',
          boxShadow: 'var(--shadow-dialog)',
          color: 'var(--ink)',
        }}
      >
        {/* Dialog Head */}
        <div
          className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b px-6 py-4 backdrop-blur"
          style={{
            backgroundColor: 'var(--header-bg)',
            borderColor: 'var(--line)',
          }}
        >
          <div>
            <div className="ojt-eyebrow flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span>ISO-DOSE PROCESS BENCHMARK · FINE vs FAST vs HYBRID</span>
            </div>
            <h2 className="ojt-serif-title text-lg mt-1" style={{ color: 'var(--ink)' }}>
              {zh
                ? '等目标总胶量下“小滴多打 vs 大滴快填 vs 深浅混合”同场物理评估'
                : 'Quantitative Physics Trade-Off: Multi-Pass Small Drops vs. Coalesced Large Drops'}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
              {zh
                ? `合成测试基底：中央有源芯片打印场（200 nm 深槽功能块 + 40 nm 浅台走廊）+ 外围四边切割道与 +Mark 禁喷框 + ${snapshot.controls.waferBowUm} µm 宏观弓曲`
                : `Synthetic benchmark field: Central active printing die (200 nm trench blocks + 40 nm mesa) + outer 4-side keep-out rim + ${snapshot.controls.waferBowUm} µm wafer bow`}
            </p>
          </div>
          <button type="button" onClick={onClose} className="ojt-btn !p-1.5" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {rows.map((row) => {
              const isBest = row.isRecommended;
              const isActive = snapshot.controls.strategy === row.strategy;
              const copy = translateRow(row);
              return (
                <div
                  key={row.strategy}
                  className="rounded-xl border p-4 flex flex-col justify-between gap-3"
                  style={{
                    backgroundColor: isBest ? 'var(--surface-subtle)' : 'var(--surface)',
                    borderColor: isBest ? 'var(--accent)' : 'var(--line)',
                  }}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="ojt-pill-accent font-mono text-[11px] px-2 py-0.5">
                        {row.paletteLabel}
                      </span>
                      {isBest && (
                        <span className="ojt-pill-sage inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold">
                          <Award className="h-3 w-3" />
                          {zh ? '当前工况推荐' : 'Best Balanced'}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                      {copy.title}
                    </h3>
                    <p className="text-xs" style={{ color: 'var(--muted)' }}>
                      {copy.sub}
                    </p>

                    <div className="pt-2 space-y-1.5 text-xs font-mono">
                      <div className="flex justify-between">
                        <span className="font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '扫描总趟数:' : 'Total Passes:'}
                        </span>
                        <span className="font-semibold">{row.passCount}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '单场扫描总耗时:' : 'Field Cycle Time:'}
                        </span>
                        <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                          {row.fieldCycleTimeS.toFixed(2)} s
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '流道最大掉量:' : 'Peak Manifold Droop:'}
                        </span>
                        <span
                          className="font-semibold"
                          style={{
                            color: row.peakManifoldDroopPct > 14 ? 'var(--alert)' : 'var(--sage)',
                          }}
                        >
                          -{row.peakManifoldDroopPct.toFixed(1)} %
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '禁区边缘越界:' : 'Keep-Out Overhang:'}
                        </span>
                        <span
                          className="font-semibold"
                          style={{
                            color: row.keepoutOverhangUm > 0.5 ? 'var(--alert)' : 'var(--sage)',
                          }}
                        >
                          {row.keepoutOverhangUm.toFixed(1)} µm
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '尾随卫星滴伪影:' : 'Satellite Artifacts:'}
                        </span>
                        <span
                          className="font-semibold"
                          style={{
                            color: row.satelliteCount > 0 ? 'var(--sand)' : 'var(--sage)',
                          }}
                        >
                          {row.satelliteCount}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans" style={{ color: 'var(--muted)' }}>
                          {zh ? '沟槽 / 浅台 CV:' : 'Trench / Mesa CV:'}
                        </span>
                        <span>
                          {row.trenchUniformityCvPct.toFixed(1)}% /{' '}
                          <strong
                            style={{
                              color: row.mesaUniformityCvPct > 10 ? 'var(--alert)' : 'var(--sage)',
                            }}
                          >
                            {row.mesaUniformityCvPct.toFixed(1)}%
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div
                      className="pt-2 border-t text-[11.5px] leading-relaxed"
                      style={{
                        borderColor: 'var(--line)',
                        color: 'var(--ink-secondary)',
                      }}
                    >
                      {copy.verdict}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectStrategy(row.strategy);
                      onClose();
                    }}
                    className={`w-full py-2 text-xs ${
                      isActive ? 'ojt-btn' : 'ojt-btn ojt-btn-primary'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {isActive
                        ? zh
                          ? '当前正在观测此策略'
                          : 'Currently Active'
                        : zh
                          ? '载入四视窗实时观测'
                          : 'Apply to 4-Viewport Twin'}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
