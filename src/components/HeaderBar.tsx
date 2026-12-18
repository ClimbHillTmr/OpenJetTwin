import React from 'react';
import {
  Check,
  ChevronRight,
  LayoutGrid,
  Link2,
  Moon,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type { PrintheadPreset } from '../contracts/index.ts';
import type { Language, ResolvedTheme, ThemeMode } from '../utils/themeAndI18n.ts';

export type ActiveStage = 'jetting' | 'plan' | 'leveling' | 'overview';

export interface HeaderBarProps {
  activeStage: ActiveStage;
  onSelectStage: (stage: ActiveStage) => void;
  presets: PrintheadPreset[];
  activePresetId: string;
  onSelectPreset: (presetId: string) => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  hasAuxiliaryWarning: boolean;
  auxiliaryWarningTitle?: string;
  lang: Language;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  solarSummary: string;
  onToggleLanguage: () => void;
  onCycleTheme: () => void;
  onCopyRecipeLink?: () => void;
  recipeCopied?: boolean;
}

export const BrandEmblem: React.FC<{ size?: number }> = ({ size = 24 }) => (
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
  activeStage,
  onSelectStage,
  presets,
  activePresetId,
  onSelectPreset,
  drawerOpen,
  onToggleDrawer,
  hasAuxiliaryWarning,
  auxiliaryWarningTitle,
  lang,
  themeMode,
  resolvedTheme,
  solarSummary,
  onToggleLanguage,
  onCycleTheme,
  onCopyRecipeLink,
  recipeCopied = false,
}) => {
  const zh = lang === 'zh';
  const isDark = resolvedTheme === 'dark';
  const themeBadge = themeMode === 'auto' ? 'AUTO' : isDark ? 'NIGHT' : 'DAY';

  const causalStages: { id: Exclude<ActiveStage, 'overview'>; num: string; label: string }[] = [
    { id: 'jetting', num: '1', label: zh ? '出墨与着陆' : 'Jet & Land' },
    { id: 'plan', num: '2', label: zh ? '打印方案' : 'Print Plan' },
    { id: 'leveling', num: '3', label: zh ? '铺展与流平' : 'Spread & Level' },
  ];

  return (
    <header
      className="h-11 shrink-0 z-30 border-b backdrop-blur-md px-3 flex items-center justify-between gap-2 whitespace-nowrap transition-colors"
      style={{
        backgroundColor: 'var(--header-bg)',
        borderColor: 'var(--line)',
      }}
    >
      {/* Left: Brand Identity */}
      <button
        type="button"
        onClick={() => onSelectStage('jetting')}
        className="flex items-center gap-1.5 text-left hover:opacity-90 transition shrink-0"
      >
        <BrandEmblem size={24} />
        <strong
          className="text-sm font-bold tracking-tight"
          style={{ letterSpacing: '-0.03em', color: 'var(--ink)' }}
        >
          OpenJetTwin
        </strong>
      </button>

      {/* Center: Causal 3-Pillar Pill Bar + Pipeline Overview */}
      <nav
        aria-label={zh ? '三支柱因果阶段导航' : 'Three-pillar causal stage navigation'}
        className="flex items-center gap-0.5 rounded-lg border px-1 py-0.5 shrink-0"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--line-strong)',
        }}
      >
        {causalStages.map((st, idx) => {
          const active = activeStage === st.id;
          return (
            <React.Fragment key={st.id}>
              {idx > 0 && (
                <ChevronRight
                  className="h-3 w-3 shrink-0"
                  style={{ color: 'var(--muted)' }}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                onClick={() => onSelectStage(st.id)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold transition"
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
                <span
                  className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full text-[9.5px] font-mono"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-ink)',
                        }
                      : {
                          backgroundColor: 'var(--line)',
                          color: 'var(--ink)',
                        }
                  }
                >
                  {st.num}
                </span>
                <span>{st.label}</span>
              </button>
            </React.Fragment>
          );
        })}

        <span
          className="h-3.5 w-px mx-0.5"
          style={{ backgroundColor: 'var(--line-strong)' }}
          aria-hidden="true"
        />

        <button
          type="button"
          onClick={() => onSelectStage('overview')}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold transition"
          style={
            activeStage === 'overview'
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
          <LayoutGrid className="h-3 w-3" />
          <span>{zh ? '总览' : 'Overview'}</span>
        </button>
      </nav>

      {/* Right: Head Preset + Engineering Drawer + Theme + Language */}
      <div className="flex items-center gap-1.5 shrink-0">
        <label
          className="flex items-center rounded-md border px-2 h-7 text-[11.5px] shadow-sm"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--line-strong)',
          }}
        >
          <select
            aria-label={zh ? '选择喷头预设' : 'Select printhead preset'}
            value={activePresetId}
            onChange={(e) => onSelectPreset(e.target.value)}
            className="bg-transparent font-medium focus:outline-none max-w-[148px] truncate cursor-pointer ojt-tabular"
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
                {p.geometry.native_npi} NPI · {(p.waveform.nominal_base_drop_pl ?? 2).toFixed(1)} pL
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={onToggleDrawer}
          className={`ojt-btn h-7 !px-2 !py-0 !text-[11.5px] relative ${drawerOpen ? 'ojt-btn-primary' : ''}`}
          title={
            auxiliaryWarningTitle ??
            (zh
              ? '打开工程辅控与标定抽屉（运动学斜坡、负压水力、偏航与合规）'
              : 'Open Auxiliary Engineering & Calibration Drawer')
          }
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>{zh ? '工程辅控' : 'Engineering'}</span>
          {hasAuxiliaryWarning && (
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: drawerOpen ? '#fbbf24' : '#d97706',
                boxShadow: '0 0 0 2px var(--surface)',
              }}
              aria-label={zh ? '存在工程约束告警' : 'Auxiliary constraint warning'}
            />
          )}
        </button>

        {onCopyRecipeLink && (
          <button
            type="button"
            onClick={onCopyRecipeLink}
            className="ojt-btn h-7 !px-2 !py-0 !text-[11px] font-medium"
            title={
              zh
                ? '复制当前工艺配方链接（含参数哈希，可直接分享复现）'
                : 'Copy shareable URL with current recipe parameters'
            }
            aria-label={zh ? '复制配方链接' : 'Copy recipe link'}
          >
            {recipeCopied ? (
              <Check className="h-3 w-3" style={{ color: 'var(--sage)' }} />
            ) : (
              <Link2 className="h-3 w-3" style={{ color: 'var(--accent)' }} />
            )}
            <span className="hidden lg:inline">
              {recipeCopied ? (zh ? '已复制' : 'Copied') : zh ? '配方链接' : 'Share'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onCycleTheme}
          className="ojt-btn h-7 !px-2 !py-0 font-medium !text-[11px]"
          title={solarSummary}
          aria-label={solarSummary}
        >
          {isDark ? (
            <Moon className="h-3 w-3" style={{ color: 'var(--accent)' }} />
          ) : (
            <Sun className="h-3 w-3" style={{ color: 'var(--accent)' }} />
          )}
          <span className="hidden md:inline font-mono text-[10px]">{themeBadge}</span>
        </button>

        <button
          type="button"
          onClick={onToggleLanguage}
          className="ojt-btn h-7 !px-2 !py-0 !text-[11px] font-semibold tracking-wide min-w-[34px]"
          aria-label={zh ? 'Switch to English' : '切换为中文'}
        >
          {zh ? 'EN' : '中'}
        </button>
      </div>
    </header>
  );
};
