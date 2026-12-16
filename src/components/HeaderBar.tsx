import React from 'react';
import {
  Activity,
  FileJson,
  Image as ImageIcon,
  Microscope,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { BmpSimulationSummary, PrintheadPreset, StrategyTag } from '../contracts';
import type { Language, ResolvedTheme, ThemeMode } from '../utils/themeAndI18n';

interface HeaderBarProps {
  presets: PrintheadPreset[];
  activePresetId: string;
  activeStrategy: StrategyTag;
  bmpSummary?: BmpSimulationSummary;
  solveDurationMs: number;
  isSpeedOverLimit: boolean;
  hasSatellite: boolean;
  keepoutOverhangUm: number;
  lang: Language;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  solarSummary: string;
  onToggleLanguage: () => void;
  onCycleTheme: () => void;
  onSelectPreset: (presetId: string) => void;
  onSelectStrategy: (strategy: StrategyTag) => void;
  onOpenBmpModal: () => void;
  onOpenStrategyPk: () => void;
  onOpenConfocalModal?: () => void;
  onOpenComplianceAndIo: (tab: 'compliance' | 'io') => void;
}

export const BrandEmblem: React.FC<{ size?: number }> = ({ size = 32 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 128 128"
    fill="none"
    aria-hidden="true"
    className="shrink-0 drop-shadow-sm"
  >
    <rect width="128" height="128" rx="30" fill="#1B4B57" />
    <circle cx="93.5" cy="36.5" r="7" fill="#D6B59A" />
    <path
      d="M23 76L54.5 41.5L73 61.5L80.5 53.5L105 78.5"
      stroke="#F3EDE2"
      strokeWidth="9.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M23 95.5C35 95.5 41.5 85.5 54 85.5C66.5 85.5 72.5 96.5 85 96.5C94.5 96.5 99.5 91.5 105 87.5"
      stroke="#8BCAC8"
      strokeWidth="9.5"
      strokeLinecap="round"
    />
  </svg>
);

export const HeaderBar: React.FC<HeaderBarProps> = ({
  presets,
  activePresetId,
  activeStrategy,
  bmpSummary,
  solveDurationMs,
  isSpeedOverLimit,
  hasSatellite,
  keepoutOverhangUm,
  lang,
  themeMode,
  resolvedTheme,
  solarSummary,
  onToggleLanguage,
  onCycleTheme,
  onSelectPreset,
  onSelectStrategy,
  onOpenBmpModal,
  onOpenStrategyPk,
  onOpenConfocalModal,
  onOpenComplianceAndIo,
}) => {
  const zh = lang === 'zh';
  const isDark = resolvedTheme === 'dark';

  const strategies: { id: StrategyTag; label: string }[] = [
    { id: 'fine_multipass', label: zh ? '精细多趟' : 'Fine Multi-Pass' },
    { id: 'fast_singlepass', label: zh ? '高速单趟' : 'Fast Single-Pass' },
    { id: 'hybrid_edge_lock', label: zh ? '分区锁边混合' : 'Hybrid Edge-Lock' },
  ];

  const themeBadge = themeMode === 'auto' ? 'AUTO' : isDark ? 'NIGHT' : 'DAY';

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md px-4 py-2.5 transition-colors"
      style={{
        backgroundColor: 'var(--header-bg)',
        borderColor: 'var(--line)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left Identity & Live Telemetry Status */}
        <div className="flex items-center gap-3">
          <BrandEmblem size={36} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <strong
                className="text-lg font-bold tracking-tight"
                style={{ letterSpacing: '-0.03em', color: 'var(--ink)' }}
              >
                OpenJetTwin
              </strong>
              <span
                className="hidden md:inline-block pl-2.5 text-xs font-medium border-l"
                style={{
                  borderColor: 'var(--line-strong)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {zh ? '喷墨·基底·机台七域正交数字孪生' : 'Seven-Domain Printhead–Substrate–Stage Twin'}
              </span>
              <button
                type="button"
                onClick={() => onOpenComplianceAndIo('compliance')}
                className="ojt-pill-sage inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium transition hover:opacity-90"
                title={
                  zh
                    ? '查看 Clean-Room 开源边界与零保密载荷声明'
                    : 'View Clean-Room open-source & Zero-NDA boundary'
                }
              >
                <ShieldCheck className="h-3 w-3" />
                <span>Clean-Room · MIT</span>
              </button>
            </div>

            <div
              className="flex flex-wrap items-center gap-2 text-[11px] mt-0.5"
              style={{ color: 'var(--muted)' }}
            >
              <span
                className="inline-flex items-center gap-1 font-mono ojt-tabular"
                style={{ color: 'var(--accent)' }}
              >
                <Activity className="h-3 w-3" />
                {solveDurationMs.toFixed(2)} ms · 4-Scale SI ROM
              </span>
              {bmpSummary && (
                <span className="ojt-pill-accent px-1.5 py-0.2 text-[10px] font-mono">
                  BMP {bmpSummary.effectiveCols}×{bmpSummary.effectiveRows} ·{' '}
                  {bmpSummary.inkCoveragePct.toFixed(0)}%
                </span>
              )}
              {(hasSatellite || keepoutOverhangUm > 0.5 || isSpeedOverLimit) && (
                <span className="ojt-pill-alert px-2 py-0.2 text-[10px] font-medium">
                  {isSpeedOverLimit
                    ? zh
                      ? '超行频上限'
                      : 'Freq Ceiling Exceeded'
                    : hasSatellite
                      ? zh
                        ? '尾随卫星滴断裂'
                        : 'Satellite Breakup'
                      : zh
                        ? `禁区越界 +${keepoutOverhangUm.toFixed(1)} µm`
                        : `Keep-Out Spill +${keepoutOverhangUm.toFixed(1)} µm`}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Grouped Instrument Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Cluster 1: Simulation Preset, BMP Input & Strategy Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <label
              className="flex items-center gap-1.5 rounded-lg border px-2.5 h-8 text-xs shadow-sm"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--line-strong)',
              }}
            >
              <span style={{ color: 'var(--muted)' }} className="font-medium whitespace-nowrap">
                {zh ? '喷头:' : 'Head:'}
              </span>
              <select
                aria-label={zh ? '选择公开学术喷头预设' : 'Select textbook printhead preset'}
                value={activePresetId}
                onChange={(e) => onSelectPreset(e.target.value)}
                className="bg-transparent font-medium focus:outline-none max-w-[185px] sm:max-w-[220px] truncate cursor-pointer ojt-tabular"
                style={{ color: 'var(--ink)' }}
              >
                {presets.map((p) => (
                  <option
                    key={p.preset_id}
                    value={p.preset_id}
                    style={{
                      backgroundColor: 'var(--surface)',
                      color: 'var(--ink)',
                    }}
                  >
                    {p.geometry.native_npi} NPI · {(p.waveform.nominal_base_drop_pl ?? 2).toFixed(1)} pL ·{' '}
                    {p.fluid.viscosity_mpa_s} mPa·s
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={onOpenBmpModal}
              className="ojt-btn h-8 !py-0"
              style={
                bmpSummary
                  ? {
                      backgroundColor: 'var(--sage-soft)',
                      borderColor: 'var(--sage)',
                      color: 'var(--sage)',
                      fontWeight: 600,
                    }
                  : undefined
              }
              title={
                zh
                  ? '导入本地 .bmp 位图版图或选择标准测试位图进行七域耦合喷印模拟'
                  : 'Import a .bmp raster image to run coupled 7-domain jetting simulation'
              }
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>{bmpSummary ? (zh ? 'BMP 模拟中' : 'BMP Active') : zh ? '导入 BMP' : 'BMP Sim'}</span>
            </button>

            <div
              className="flex items-center rounded-lg border p-0.5 h-8"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--line-strong)',
              }}
              role="group"
              aria-label={zh ? '沉积策略切换' : 'Deposition strategy selector'}
            >
              {strategies.map((opt) => {
                const active = activeStrategy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectStrategy(opt.id)}
                    className="px-2.5 h-full rounded-md text-xs font-medium transition flex items-center"
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--surface)',
                            color: 'var(--accent)',
                            border: '1px solid var(--accent-border)',
                            boxShadow: 'var(--shadow-sm)',
                          }
                        : {
                            color: 'var(--ink-secondary)',
                            border: '1px solid transparent',
                          }
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenStrategyPk}
              className="ojt-btn ojt-btn-primary h-8 !py-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{zh ? '三策略对比' : 'Compare'}</span>
            </button>
          </div>

          <span
            className="hidden sm:inline-block h-5 w-px mx-0.5"
            style={{ backgroundColor: 'var(--line-strong)' }}
            aria-hidden="true"
          />

          {/* Cluster 2: Calibration, Schema & Display Utilities */}
          <div className="flex items-center gap-1.5">
            {onOpenConfocalModal && (
              <button
                type="button"
                onClick={onOpenConfocalModal}
                className="ojt-btn h-8 !py-0"
                title={
                  zh
                    ? '输入共聚焦/显微镜实测奇偶行距与梳差，反演三轴正交调机处方'
                    : 'Input confocal pitch/comb measurements for orthogonal inverse calibration'
                }
              >
                <Microscope className="h-3.5 w-3.5" style={{ color: 'var(--sage)' }} />
                <span className="hidden xl:inline">{zh ? '共聚焦反演' : 'Confocal'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenComplianceAndIo('io')}
              className="ojt-btn h-8 !py-0"
              title={zh ? '导入/导出 JSON 数据契约' : 'Import / Export Schema JSON'}
            >
              <FileJson className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span className="hidden lg:inline">JSON</span>
            </button>

            <button
              type="button"
              onClick={onCycleTheme}
              className="ojt-btn h-8 !py-0 font-medium"
              title={solarSummary}
              aria-label={solarSummary}
            >
              {isDark ? (
                <Moon className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              ) : (
                <Sun className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              )}
              <span className="hidden sm:inline font-mono text-[10.5px]">{themeBadge}</span>
            </button>

            <button
              type="button"
              onClick={onToggleLanguage}
              className="ojt-btn h-8 !py-0 font-semibold tracking-wide min-w-[40px]"
              aria-label={zh ? 'Switch to English' : '切换为中文'}
            >
              {zh ? 'EN' : '中'}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
