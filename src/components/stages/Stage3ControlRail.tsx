import React from 'react';
import {
  ArrowRight,
  Droplets,
  Pause,
  Pin,
  PinOff,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  FilmRegime,
  LevelingPatchSizeMm,
  LevelingSpectralField,
  SubstrateFieldGeometry,
  SubstratePresetId,
  TwinControlState,
} from '../../contracts/index.ts';
import { StepperControl } from '../dock';
import type { EngineeringDrawerSection } from './Stage1Jetting';
import type { PinnedLevelingBaseline } from './Stage3KpiGrid';
import {
  LEVELING_LOG_SLIDER_MAX,
  logSliderPosToTMs,
} from './stage3TimelineHelpers';

const PATCH_SIZE_OPTIONS: readonly LevelingPatchSizeMm[] = [0.5, 0.8, 1.6];

const SUBSTRATE_SHORT_OPTIONS: readonly {
  id: SubstratePresetId;
  zh: string;
  en: string;
}[] = [
  { id: 'low_angle_coated_glass', zh: '低角亲液玻璃', en: 'Low-Angle Glass' },
  { id: 'plasma_primed_wafer', zh: '活化硅片', en: 'Plasma Wafer' },
  { id: 'high_dome_glass', zh: '高穹顶玻璃', en: 'High-Dome Glass' },
  { id: 'patterned_quartz_template', zh: '石英模板', en: 'Quartz Template' },
  { id: 'custom_substrate', zh: '自定义', en: 'Custom' },
];

const TIME_CHIPS: readonly { labelZh: string; labelEn: string; ms: number }[] = [
  { labelZh: '0ms', labelEn: '0ms', ms: 0 },
  { labelZh: '10ms', labelEn: '10ms', ms: 10 },
  { labelZh: '100ms', labelEn: '100ms', ms: 100 },
  { labelZh: '1s', labelEn: '1s', ms: 1000 },
  { labelZh: '10s', labelEn: '10s', ms: 10000 },
  { labelZh: '100s', labelEn: '100s', ms: 100000 },
  { labelZh: '600s', labelEn: '600s', ms: 600000 },
];

export function getFilmRegimeLabel(regime: FilmRegime, zh: boolean): string {
  switch (regime) {
    case 'continuous_film':
      return zh ? '连续流平膜' : 'Continuous';
    case 'partial_coalescence':
      return zh ? '局部并合' : 'Partial Coal';
    case 'isolated_pinned_caps':
      return zh ? '孤立球冠未并合' : 'Isolated Caps';
    case 'empty':
      return zh ? 'ROI 无液滴' : 'Empty ROI';
  }
}

export interface Stage3ControlRailProps {
  controls: TwinControlState;
  substrate: SubstrateFieldGeometry;
  levelingField: LevelingSpectralField;
  passCount: number;
  dWetUm: number;
  tMs: number;
  sliderPos: number;
  timeDisplay: string;
  playing: boolean;
  dryCured: boolean;
  coffeeRingEnabled: boolean;
  canCoffeeRing: boolean;
  canInterPassPinning: boolean;
  interPassPinningEnabled: boolean;
  lockPct: string;
  regimeBadgeClass: string;
  baseline: PinnedLevelingBaseline | null;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  onSelectSubstratePreset: (id: SubstratePresetId) => void;
  onChangeControls: (patch: Partial<TwinControlState>) => void;
  onTogglePlayback: () => void;
  onScrubToTimeMs: (ms: number) => void;
  onToggleDryCured: () => void;
  onToggleCoffeeRing: (checked: boolean) => void;
  onOpenDrawerSection: (section: EngineeringDrawerSection) => void;
  onNextStage: () => void;
  zh: boolean;
}

export const Stage3ControlRail: React.FC<Stage3ControlRailProps> = ({
  controls,
  substrate,
  levelingField,
  passCount,
  dWetUm,
  tMs,
  sliderPos,
  timeDisplay,
  playing,
  dryCured,
  coffeeRingEnabled,
  canCoffeeRing,
  canInterPassPinning,
  interPassPinningEnabled,
  lockPct,
  regimeBadgeClass,
  baseline,
  onPinBaseline,
  onClearBaseline,
  onSelectSubstratePreset,
  onChangeControls,
  onTogglePlayback,
  onScrubToTimeMs,
  onToggleDryCured,
  onToggleCoffeeRing,
  onOpenDrawerSection,
  onNextStage,
  zh,
}) => {
  const solidsPct = Math.round(substrate.nonVolatileSolidsRatio * 100);
  const activePatchSize: LevelingPatchSizeMm = controls.levelingPatchSizeMm ?? 0.8;
  const isSequential = controls.passDepositionMode === 'sequential';

  return (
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
            <div className="ojt-eyebrow flex items-center gap-1" style={{ color: 'var(--sage)' }}>
              <Droplets className="h-3 w-3 shrink-0" />
              <span className="truncate">{zh ? 'PILLAR 03 · 铺展与流平' : 'PILLAR 03 · LEVELING'}</span>
            </div>
            <h2 className="ojt-serif-title text-sm truncate" style={{ color: 'var(--ink)' }}>
              {zh ? '铺展、并合与薄膜流平' : 'Spread, Coalesce & Level'}
            </h2>
          </div>
          <span className={`px-1.5 py-0.5 text-[9.5px] font-semibold shrink-0 ${regimeBadgeClass}`}>
            {getFilmRegimeLabel(levelingField.filmRegime, zh)}
          </span>
        </div>

        <div className="ojt-card ojt-dock-accent-sage p-2.5 space-y-2.5 text-xs">
          {/* 1. Substrate Preset Chips */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                {zh ? '1. 基底预设' : '1. Substrate Preset'}
              </span>
              <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                2R={dWetUm.toFixed(0)}µm
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {SUBSTRATE_SHORT_OPTIONS.map((opt) => {
                const active = substrate.presetId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectSubstratePreset(opt.id)}
                    className="px-1.5 py-0.5 rounded text-[10px] font-medium border transition"
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent)',
                            color: 'var(--accent)',
                            fontWeight: 600,
                          }
                        : {
                            backgroundColor: 'var(--surface-subtle)',
                            borderColor: 'var(--line)',
                            color: 'var(--ink-secondary)',
                          }
                    }
                  >
                    {zh ? opt.zh : opt.en}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Contact Angle θ_c */}
          <StepperControl
            label={zh ? '2. 平衡接触角' : '2. Contact Angle'}
            symbol="θ_c"
            value={controls.contactAngleDeg}
            min={0.5}
            max={75.0}
            step={controls.contactAngleDeg <= 2.5 ? 0.5 : 1.0}
            unit="°"
            precision={1}
            highlight={
              controls.contactAngleDeg < 1.5
                ? zh ? '亚度级超铺展区' : 'Sub-degree superspreading'
                : undefined
            }
            highlightTone="sage"
            chips={[
              { label: '0.5°', value: 0.5 },
              { label: '2°', value: 2.0 },
              { label: '8°', value: 8.0 },
              { label: '18°', value: 18.0 },
              { label: '32°', value: 32.0 },
            ]}
            onChange={(v) =>
              onChangeControls({
                contactAngleDeg: v,
                substratePresetId: 'custom_substrate',
              })
            }
          />

          {/* 3. Non-Volatile Solids φ_solid */}
          <StepperControl
            label={zh ? '3. 非挥发固含量' : '3. Non-Volatile Solids'}
            symbol="φ_solid"
            value={solidsPct}
            min={10}
            max={100}
            step={5}
            unit="%"
            precision={0}
            chips={[
              { label: '40%', value: 40 },
              { label: '70%', value: 70 },
              { label: '90%', value: 90 },
              { label: '100%', value: 100 },
            ]}
            onChange={(v) =>
              onChangeControls({
                nonVolatileSolidsRatio: Number((v / 100).toFixed(2)),
                substratePresetId: 'custom_substrate',
              })
            }
          />

          {/* 4. Logarithmic Leveling Timeline */}
          <div
            className="ojt-subcard p-2 space-y-1.5"
            style={{ borderColor: 'var(--accent-border)' }}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                {zh ? '4. 流平时间轴 (Log)' : '4. Leveling Time (Log)'}
              </span>
              <span className="font-mono font-bold text-[11px]" style={{ color: 'var(--accent)' }}>
                {timeDisplay}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTogglePlayback}
                className="ojt-btn !px-1.5 !py-0.5"
                aria-label={playing ? (zh ? '暂停流平回放' : 'Pause leveling') : zh ? '播放流平演化' : 'Play leveling'}
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              <input
                type="range"
                aria-label={zh ? '流平对数时间轴' : 'Logarithmic leveling time'}
                min={0}
                max={LEVELING_LOG_SLIDER_MAX}
                step={0.5}
                value={sliderPos}
                style={
                  {
                    '--slider-pct': `${((sliderPos / LEVELING_LOG_SLIDER_MAX) * 100).toFixed(1)}%`,
                  } as React.CSSProperties
                }
                onChange={(e) => onScrubToTimeMs(logSliderPosToTMs(Number(e.target.value)))}
                className="ojt-slider flex-1 min-w-0"
              />
            </div>

            <div className="grid grid-cols-4 gap-1">
              {TIME_CHIPS.map((chip) => {
                const active =
                  !dryCured && Math.abs(tMs - chip.ms) <= Math.max(0.5, chip.ms * 0.03);
                return (
                  <button
                    key={chip.ms}
                    type="button"
                    onClick={() => onScrubToTimeMs(chip.ms)}
                    className="py-0.5 rounded font-mono text-[9.5px] font-semibold border transition"
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--accent)',
                            borderColor: 'var(--accent)',
                            color: 'var(--accent-ink)',
                          }
                        : {
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--line)',
                            color: 'var(--ink-secondary)',
                          }
                    }
                  >
                    {zh ? chip.labelZh : chip.labelEn}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onToggleDryCured}
                className="py-0.5 rounded text-[9.5px] font-semibold border transition"
                style={
                  dryCured
                    ? {
                        backgroundColor: 'var(--sage)',
                        borderColor: 'var(--sage)',
                        color: 'var(--accent-ink)',
                      }
                    : {
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--line)',
                        color: 'var(--ink-secondary)',
                      }
                }
              >
                {zh ? '固干' : 'Dry'}
              </button>
            </div>

            {/* Patch FOV */}
            <div className="flex items-center justify-between gap-1 pt-0.5">
              <span className="text-[10px]" style={{ color: 'var(--muted)' }}>
                {zh ? '微距视野' : 'Patch FOV'}
              </span>
              <div className="grid grid-cols-3 gap-1">
                {PATCH_SIZE_OPTIONS.map((sz) => {
                  const active = activePatchSize === sz;
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onChangeControls({ levelingPatchSizeMm: sz })}
                      className="px-1.5 py-0.2 rounded font-mono text-[9.5px] font-semibold border transition"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--accent)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent-ink)',
                            }
                          : {
                              backgroundColor: 'var(--surface)',
                              borderColor: 'var(--line)',
                              color: 'var(--ink-secondary)',
                            }
                      }
                    >
                      {sz}mm
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Physics switches: Coffee-Ring, Wet-on-Pinned, Sequential Pass Stepping */}
            <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--line)' }}>
              {passCount > 1 && (
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span
                    className="text-[10px] truncate"
                    style={{ color: 'var(--ink-secondary)' }}
                    title={
                      zh
                        ? '按趟顺序执行 沉积 -> 流平/挥发(Krieger-Dougherty 粘度) -> 下一趟沉积'
                        : 'Step pass-by-pass: deposit -> level with Krieger-Dougherty mu(phi) -> next pass'
                    }
                  >
                    {zh ? '顺序多趟流平 μ(φ)' : 'Sequential Pass μ(φ)'}
                  </span>
                  <input
                    type="checkbox"
                    checked={isSequential}
                    onChange={(e) =>
                      onChangeControls({
                        passDepositionMode: e.target.checked ? 'sequential' : 'simultaneous',
                        levelingViscosityModel: e.target.checked
                          ? 'krieger_dougherty'
                          : 'exponential',
                      })
                    }
                    className="h-3.5 w-3.5 rounded cursor-pointer"
                    style={{ accentColor: 'var(--accent)' }}
                  />
                </label>
              )}

              {canCoffeeRing && (
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-[10px]" style={{ color: 'var(--ink-secondary)' }}>
                    {zh ? '咖啡环溶质富集' : 'Coffee-Ring Edge Flow'}
                  </span>
                  <input
                    type="checkbox"
                    checked={coffeeRingEnabled}
                    onChange={(e) => onToggleCoffeeRing(e.target.checked)}
                    className="h-3.5 w-3.5 rounded cursor-pointer"
                    style={{ accentColor: 'var(--sand)' }}
                  />
                </label>
              )}

              {canInterPassPinning && !isSequential && (
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-[10px] truncate" style={{ color: 'var(--ink-secondary)' }}>
                    {zh
                      ? `趟间钉扎 Wet-on-Pinned (${lockPct}%)`
                      : `Wet-on-Pinned (${lockPct}%)`}
                  </span>
                  <input
                    type="checkbox"
                    checked={interPassPinningEnabled}
                    onChange={(e) =>
                      onChangeControls({ interPassPinningEnabled: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded cursor-pointer"
                    style={{ accentColor: 'var(--accent)' }}
                  />
                </label>
              )}
            </div>
          </div>

          {/* A/B Baseline Pin / Clear Control */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPinBaseline}
              className="ojt-btn flex-1 !py-1 !text-[10.5px] justify-center"
              title={
                zh
                  ? '固定当前剖面与 KPI 作为基线，后续调参实时显示 Δ 差值与基线虚线'
                  : 'Pin current profile & KPIs as A/B baseline for live delta overlay'
              }
            >
              <Pin className="h-3 w-3" style={{ color: 'var(--accent)' }} />
              <span>{baseline ? (zh ? '更新基线' : 'Re-Pin A') : zh ? '固定基线 A/B' : 'Pin Baseline'}</span>
            </button>
            {baseline && (
              <button
                type="button"
                onClick={onClearBaseline}
                className="ojt-btn !px-2 !py-1 !text-[10.5px]"
                title={zh ? '清除基线对比' : 'Clear baseline'}
                aria-label={zh ? '清除基线对比' : 'Clear baseline'}
              >
                <PinOff className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenDrawerSection('substrate')}
          className="w-full ojt-subcard px-2.5 py-1.5 flex items-center justify-between gap-1.5 text-[10.5px] font-medium hover:opacity-90 transition"
          style={{ color: 'var(--ink-secondary)' }}
        >
          <span className="inline-flex items-center gap-1 font-mono truncate">
            <SlidersHorizontal className="h-3 w-3 shrink-0" style={{ color: 'var(--sage)' }} />
            <span>ΔH {controls.waferBowUm}µm · θ_z/Row</span>
          </span>
          <span className="font-semibold shrink-0" style={{ color: 'var(--accent)' }}>
            {zh ? '翘曲/标定 →' : 'Bow & Align →'}
          </span>
        </button>
      </div>

      <button
        type="button"
        onClick={onNextStage}
        className="ojt-btn ojt-btn-primary w-full py-2 text-xs font-semibold justify-between px-3 shrink-0"
      >
        <span>{zh ? '全链路三支柱总览' : 'Pipeline Overview'}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </button>
    </aside>
  );
};
