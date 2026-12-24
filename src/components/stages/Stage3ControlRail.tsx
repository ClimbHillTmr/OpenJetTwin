import React from 'react';
import {
  ArrowRight,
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
  { id: 'low_angle_coated_glass', zh: '低角亲液玻璃', en: 'Low-angle coated glass' },
  { id: 'plasma_primed_wafer', zh: '等离子活化硅片', en: 'Plasma-primed silicon wafer' },
  { id: 'high_dome_glass', zh: '高穹顶疏液玻璃', en: 'High-dome hydrophobic glass' },
  { id: 'patterned_quartz_template', zh: '图形化石英模板', en: 'Patterned quartz template' },
  { id: 'custom_substrate', zh: '自定义基底参数', en: 'Custom substrate' },
];

const TIME_CHIPS: readonly { label: string; ms: number }[] = [
  { label: '0', ms: 0 },
  { label: '10ms', ms: 10 },
  { label: '100ms', ms: 100 },
  { label: '1s', ms: 1000 },
  { label: '10s', ms: 10000 },
  { label: '100s', ms: 100000 },
  { label: '600s', ms: 600000 },
];

export function getFilmRegimeLabel(regime: FilmRegime, zh: boolean): string {
  switch (regime) {
    case 'continuous_film':
      return zh ? '连续流平膜' : 'Continuous film';
    case 'partial_coalescence':
      return zh ? '局部并合' : 'Partial coalescence';
    case 'isolated_pinned_caps':
      return zh ? '孤立球冠未并合' : 'Isolated caps';
    case 'empty':
      return zh ? '视场无液滴' : 'Empty ROI';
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
    <aside className="w-[272px] shrink-0 h-full ojt-rail flex flex-col justify-between overflow-y-auto ojt-scroll p-3 gap-3">
      <div className="space-y-3 text-[12.5px]">
        <div
          className="flex items-center justify-between gap-2 pb-2 border-b"
          style={{ borderColor: 'var(--line)' }}
        >
          <h2 className="ojt-serif-title truncate" style={{ color: 'var(--ink)' }}>
            {zh ? '铺展、并合与薄膜流平' : 'Spread, Coalesce & Level'}
          </h2>
          <span className={`px-2 py-0.5 font-semibold shrink-0 ${regimeBadgeClass}`}>
            {getFilmRegimeLabel(levelingField.filmRegime, zh)}
          </span>
        </div>

        {/* Substrate Preset <select> (replaces multi-row bordered chip cluster) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-medium" style={{ color: 'var(--ink)' }}>
              {zh ? '基底表面预设' : 'Substrate surface'}
            </span>
            <span className="ojt-tabular text-[12px]" style={{ color: 'var(--muted)' }}>
              2R={dWetUm.toFixed(0)} µm
            </span>
          </div>
          <select
            aria-label={zh ? '选择基底表面预设' : 'Select substrate surface preset'}
            value={substrate.presetId}
            onChange={(e) => onSelectSubstratePreset(e.target.value as SubstratePresetId)}
            className="w-full h-8 rounded-md border px-2.5 text-[12.5px] font-medium focus:outline-none cursor-pointer"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              color: 'var(--ink)',
            }}
          >
            {SUBSTRATE_SHORT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {zh ? opt.zh : opt.en}
              </option>
            ))}
          </select>
        </div>

        {/* Contact Angle */}
        <div className="pt-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
          <StepperControl
            label={zh ? '平衡接触角' : 'Contact angle'}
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
        </div>

        {/* Non-Volatile Solids */}
        <div className="pt-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
          <StepperControl
            label={zh ? '非挥发固含量' : 'Non-volatile solids'}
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
        </div>

        {/* Logarithmic Leveling Timeline */}
        <div className="pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center justify-between">
            <span className="font-medium" style={{ color: 'var(--ink)' }}>
              {zh ? '流平演化时间 (对数)' : 'Leveling time (log)'}
            </span>
            <span className="ojt-tabular font-semibold text-[12.5px]" style={{ color: 'var(--accent)' }}>
              {timeDisplay}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onTogglePlayback}
              className="ojt-btn !px-2 !py-1"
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

          {/* Connected segmented milestone row */}
          <div
            className="grid grid-cols-4 gap-1 p-0.5 rounded-md border"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--line)' }}
          >
            {TIME_CHIPS.map((chip) => {
              const active =
                !dryCured && Math.abs(tMs - chip.ms) <= Math.max(0.5, chip.ms * 0.03);
              return (
                <button
                  key={chip.ms}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onScrubToTimeMs(chip.ms)}
                  className={`ojt-seg-btn !min-h-[22px] !px-1 !text-[11.5px] ${active ? 'is-active' : ''}`}
                >
                  {chip.label}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={dryCured}
              onClick={onToggleDryCured}
              className={`ojt-seg-btn !min-h-[22px] !px-1 !text-[11.5px] ${dryCured ? 'is-active' : ''}`}
              style={dryCured ? { color: 'var(--sage)' } : undefined}
            >
              {zh ? '固干' : 'Dry'}
            </button>
          </div>

          {/* Patch FOV segmented bar */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
              {zh ? '观测视场' : 'Patch FOV'}
            </span>
            <div className="ojt-segmented">
              {PATCH_SIZE_OPTIONS.map((sz) => {
                const active = activePatchSize === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeControls({ levelingPatchSizeMm: sz })}
                    className={`ojt-seg-btn !min-h-[22px] !px-2 !text-[11.5px] ${active ? 'is-active' : ''}`}
                  >
                    {sz} mm
                  </button>
                );
              })}
            </div>
          </div>

          {/* Physics switches */}
          <div className="space-y-1.5 pt-1">
            {passCount > 1 && (
              <label className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer">
                <span className="text-[12px] truncate" style={{ color: 'var(--ink)' }}>
                  {zh ? '顺序多趟流平 μ(φ)' : 'Sequential pass μ(φ)'}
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
              <label className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer">
                <span className="text-[12px]" style={{ color: 'var(--ink)' }}>
                  {zh ? '咖啡环溶质富集' : 'Coffee-ring solute flow'}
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
              <label className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer">
                <span className="text-[12px] truncate" style={{ color: 'var(--ink)' }}>
                  {zh ? `趟间钉扎 (${lockPct}%)` : `Wet-on-pinned (${lockPct}%)`}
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

        {/* A/B Baseline */}
        <div className="pt-2 border-t flex items-center gap-1.5" style={{ borderColor: 'var(--line)' }}>
          <button
            type="button"
            onClick={onPinBaseline}
            className="ojt-btn flex-1 !py-1.5 justify-center"
          >
            <Pin className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            <span>{baseline ? (zh ? '更新对比基线' : 'Update baseline') : zh ? '固定对比基线' : 'Pin A/B baseline'}</span>
          </button>
          {baseline && (
            <button
              type="button"
              onClick={onClearBaseline}
              className="ojt-btn !px-2.5 !py-1.5"
              title={zh ? '清除基线对比' : 'Clear baseline'}
              aria-label={zh ? '清除基线对比' : 'Clear baseline'}
            >
              <PinOff className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenDrawerSection('substrate')}
          className="w-full ojt-subcard px-2.5 py-2 flex items-center justify-between gap-1.5 text-[12px] font-medium cursor-pointer"
          style={{ color: 'var(--ink-secondary)' }}
        >
          <span className="inline-flex items-center gap-1.5 ojt-tabular truncate">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sage)' }} />
            <span>ΔH {controls.waferBowUm} µm · θ_z</span>
          </span>
          <span className="font-semibold shrink-0" style={{ color: 'var(--accent)' }}>
            {zh ? '翘曲与标定' : 'Bow & align'}
          </span>
        </button>
      </div>

      <button
        type="button"
        onClick={onNextStage}
        className="ojt-btn ojt-btn-primary w-full py-2 font-semibold justify-between px-3 shrink-0"
      >
        <span>{zh ? '打开科研图谱' : 'Research visuals'}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </button>
    </aside>
  );
};
