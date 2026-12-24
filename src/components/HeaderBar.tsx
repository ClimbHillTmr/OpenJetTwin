import React from 'react';
import {
  Check,
  Compass,
  Layers,
  Link2,
  Moon,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type { PrintheadPreset } from '../contracts/index.ts';
import type { Language, ResolvedTheme, ThemeMode } from '../utils/themeAndI18n.ts';

import type { ActiveStage } from '../utils/stageRouting.ts';
export type { ActiveStage };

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

export const BrandEmblem: React.FC<{ size?: number }> = ({ size = 22 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 128 128"
    fill="none"
    aria-hidden="true"
    className="shrink-0"
  >
    <rect width="128" height="128" rx="26" fill="var(--accent)" />
    <circle cx="94" cy="36" r="7.5" fill="var(--accent-ink)" fillOpacity="0.88" />
    <path
      d="M24 76L55 42L73 61L81 53L104 78"
      stroke="var(--accent-ink)"
      strokeWidth="9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M24 95C36 95 42 86 54 86C66 86 73 96 85 96C94 96 99 91 104 88"
      stroke="var(--accent-ink)"
      strokeOpacity="0.6"
      strokeWidth="8.5"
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
  const themeLabel =
    themeMode === 'auto'
      ? zh
        ? '自动'
        : 'Auto'
      : isDark
        ? zh
          ? '深色'
          : 'Dark'
        : zh
          ? '浅色'
          : 'Light';

  const stageTabs: { id: ActiveStage; label: string }[] = [
    { id: 'story', label: zh ? '2.5D 导览' : '2.5D Story' },
    { id: 'jetting', label: zh ? '1. 出墨与着陆' : '1. Jet & Land' },
    { id: 'plan', label: zh ? '2. 打印方案' : '2. Print Plan' },
    { id: 'leveling', label: zh ? '3. 铺展与并合' : '3. Spread & Coalesce' },
    { id: 'overview', label: zh ? '科研图谱' : 'Research Visuals' },
  ];

  return (
    <header
      className="h-11 shrink-0 z-30 border-b px-3.5 flex items-center justify-between gap-3 whitespace-nowrap"
      style={{
        backgroundColor: 'var(--header-bg)',
        borderColor: 'var(--line)',
      }}
    >
      {/* Left: Brand wordmark returns to 2.5D Story landing page */}
      <button
        type="button"
        onClick={() => onSelectStage('story')}
        title={zh ? '返回 2.5D 压电喷印物理导览首页' : 'Return to 2.5D Physics Story home'}
        className="flex items-center gap-2 text-left shrink-0 focus:outline-none cursor-pointer"
      >
        <BrandEmblem size={22} />
        <span
          className="text-[15px] font-bold tracking-tight"
          style={{ letterSpacing: '-0.03em', color: 'var(--ink)' }}
        >
          OpenJetTwin
        </span>
      </button>

      {/* Center: Connected segmented stage tabs with first-class 2.5D Story entry */}
      <nav
        role="tablist"
        aria-label={zh ? '2.5D 导览、三支柱仿真阶段与科研图谱导航' : '2.5D story, causal stages, and research visuals navigation'}
        className="inline-flex items-center rounded-md p-0.5 border shrink-0"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--line)',
        }}
      >
        {stageTabs.map((tab) => {
          const active = activeStage === tab.id;
          const isStory = tab.id === 'story';
          const isVisuals = tab.id === 'overview';
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectStage(tab.id)}
              className="inline-flex items-center gap-1.5 rounded-[5px] px-2.5 h-7 text-[12px] font-medium whitespace-nowrap cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--surface)' : 'transparent',
                color: active ? 'var(--ink)' : isStory ? 'var(--accent)' : 'var(--muted)',
                fontWeight: active || isStory ? 600 : 500,
                boxShadow: active ? 'var(--shadow-sm)' : 'none',
                transition: 'background-color 160ms var(--ease-out), color 160ms var(--ease-out)',
              }}
            >
              {isStory && (
                <Layers
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--accent)' }}
                />
              )}
              {isVisuals && (
                <Compass
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: active ? 'var(--accent)' : 'var(--muted)' }}
                />
              )}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Preset selector + Engineering drawer + Utilities */}
      <div className="flex items-center gap-1.5 shrink-0">
        <label
          className="flex items-center rounded-md border px-2 h-7 text-[12px]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--line)',
          }}
        >
          <select
            aria-label={zh ? '选择喷头预设' : 'Select printhead preset'}
            value={activePresetId}
            onChange={(e) => onSelectPreset(e.target.value)}
            className="bg-transparent font-medium focus:outline-none max-w-[144px] truncate cursor-pointer ojt-tabular"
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
          className={`ojt-btn h-7 !px-2.5 !py-0 !text-[12px] relative ${drawerOpen ? 'ojt-btn-primary' : ''}`}
          title={
            auxiliaryWarningTitle ??
            (zh
              ? '打开工程辅控与标定抽屉（运动学斜坡、负压水力、偏航与合规）'
              : 'Open Auxiliary Engineering & Calibration Drawer')
          }
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>{zh ? '工程辅控' : 'Engineering'}</span>
          {hasAuxiliaryWarning && (
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: drawerOpen ? '#fbbf24' : 'var(--sand)',
              }}
              aria-label={zh ? '存在工程约束告警' : 'Auxiliary constraint warning'}
            />
          )}
        </button>

        {onCopyRecipeLink && (
          <button
            type="button"
            onClick={onCopyRecipeLink}
            className="ojt-btn h-7 !px-2 !py-0 !text-[12px]"
            title={
              zh
                ? '复制当前工艺配方链接（含参数哈希，可直接分享复现）'
                : 'Copy shareable URL with current recipe parameters'
            }
            aria-label={zh ? '复制配方链接' : 'Copy recipe link'}
          >
            {recipeCopied ? (
              <Check className="h-3.5 w-3.5" style={{ color: 'var(--sage)' }} />
            ) : (
              <Link2 className="h-3.5 w-3.5" style={{ color: 'var(--muted)' }} />
            )}
            <span className="hidden lg:inline">
              {recipeCopied ? (zh ? '已复制' : 'Copied') : zh ? '分享配方' : 'Share'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onCycleTheme}
          className="ojt-btn h-7 !px-2 !py-0 !text-[12px]"
          title={solarSummary}
          aria-label={solarSummary}
        >
          {isDark ? (
            <Moon className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          ) : (
            <Sun className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          )}
          <span className="hidden md:inline">{themeLabel}</span>
        </button>

        <button
          type="button"
          onClick={onToggleLanguage}
          className="ojt-btn h-7 !px-2 !py-0 !text-[12px] min-w-[34px]"
          aria-label={zh ? 'Switch to English' : '切换为中文'}
        >
          {zh ? 'EN' : '中'}
        </button>
      </div>
    </header>
  );
};
