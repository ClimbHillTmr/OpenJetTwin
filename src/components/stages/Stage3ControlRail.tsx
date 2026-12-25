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
  formatOrchardTauCompact,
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

export function getFilmRegimeLabel(regime: FilmRegime, zh: boolean): string {
  switch (regime) {
    case 'continuous_film':
      return zh ? '二维连续成膜' : '2D continuous film';
    case 'partial_coalescence':
      return zh ? '局部搭桥并合' : 'Partial coalescence';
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
  latticeMode: 'rect' | 'hex';
  passCount: number;
  hasCustomPattern: boolean;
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
  latticeMode,
  passCount,
  hasCustomPattern,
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

  const tauMs = levelingField.characteristicLevelingTimeMs;
  const hasDynamicTau =
    levelingField.filmRegime !== 'empty' &&
    levelingField.filmRegime !== 'isolated_pinned_caps' &&
    Number.isFinite(tauMs) &&
    tauMs > 0;

  // Dynamic tau-scaled capillary coalescence milestones so even 16 µs relaxation is 1-click observable
  const phasePresets: { key: string; label: string; ms: number }[] = hasDynamicTau
    ? [
        { key: 't0', label: zh ? '0 初着陆' : '0 Land', ms: 0 },
        { key: 'halfTau', label: zh ? '0.5τ 搭桥' : '0.5τ Neck', ms: Math.max(0.002, tauMs * 0.5) },
        { key: 'twoTau', label: zh ? '2τ 流平' : '2τ Level', ms: Math.max(0.005, tauMs * 2.0) },
        { key: 'late', label: zh ? '10τ 稳态' : '10τ Flat', ms: Math.min(600000, Math.max(0.02, tauMs * 10)) },
      ]
    : [
        { key: 't0', label: zh ? '0 初着陆' : '0 Land', ms: 0 },
        { key: '10ms', label: '10 ms', ms: 10 },
        { key: '250ms', label: '250 ms', ms: 250 },
        { key: '5s', label: '5 s', ms: 5000 },
      ];

  const tauSummary = hasDynamicTau
    ? `τ = ${formatOrchardTauCompact(tauMs)}`
    : zh
      ? '钉扎态'
      : 'Pinned';

  const activePassBtn = controls.passCountOverride ?? (passCount === 1 || passCount === 2 || passCount === 4 || passCount === 6 ? passCount : 2);

  return (
    <aside className="w-full lg:w-[274px] shrink-0 h-auto lg:h-full ojt-rail flex flex-col justify-between overflow-y-auto ojt-scroll p-3 gap-2.5">
      <div className="space-y-2.5 text-[12.5px]">
        <div
          className="flex items-baseline justify-between gap-2 pb-2 border-b"
          style={{ borderColor: 'var(--line)' }}
        >
          <h2 className="ojt-serif-title truncate" style={{ color: 'var(--ink)' }}>
            {zh ? '铺展、并合与流平' : 'Spread, Coalesce & Level'}
          </h2>
          <span className="text-[11.5px] font-medium ojt-tabular shrink-0" style={{ color: 'var(--muted)' }}>
            {tauSummary}
          </span>
        </div>

        {/* Substrate Surface Preset */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-medium" style={{ color: 'var(--ink)' }}>
              {zh ? '基底表面预设' : 'Substrate surface'}
            </span>
            <span className="ojt-tabular text-[12px] font-semibold" style={{ color: 'var(--accent)' }}>
              2R = {dWetUm.toFixed(0)} µm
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

        {/* Contact Angle (governs equilibrium 2R spreading footprint) */}
        <div className="pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
          <StepperControl
            label={zh ? '平衡接触角 (控铺展 2R)' : 'Contact angle (spread 2R)'}
            symbol="θ_c"
            value={controls.contactAngleDeg}
            min={0.15}
            max={75.0}
            step={
              controls.contactAngleDeg < 1.0
                ? 0.05
                : controls.contactAngleDeg < 2.5
                  ? 0.2
                  : 0.5
            }
            unit="°"
            precision={
              controls.contactAngleDeg < 0.5
                ? 3
                : controls.contactAngleDeg < 2.5
                  ? 2
                  : 1
            }
            highlight={
              controls.contactAngleDeg < 1.5
                ? zh ? '亚度级超铺展区' : 'Sub-degree superspreading'
                : undefined
            }
            highlightTone="sage"
            chips={[
              { label: '0.25°', value: 0.25 },
              { label: '1°', value: 1.0 },
              { label: '4°', value: 4.0 },
              { label: '14°', value: 14.0 },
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

        {/* Direct Lattice & Multi-Pass Coalescence Control inside Stage 3 */}
        {!hasCustomPattern && (
          <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? '点阵晶格与并合加密' : 'Lattice & pass packing'}
              </span>
              <span className="text-[11.5px] ojt-tabular" style={{ color: 'var(--muted)' }}>
                a = {levelingField.meanPitchUm.toFixed(0)} µm
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="ojt-segmented flex-1">
                {(
                  [
                    { id: 'rect', label: zh ? '矩形' : 'Rect' },
                    { id: 'hex', label: zh ? '六方' : 'Hex' },
                  ] as const
                ).map((item) => {
                  const active = latticeMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeControls({ latticeMode: item.id })}
                      className={`ojt-seg-btn flex-1 !min-h-[24px] !px-1.5 !text-[11.5px] ${active ? 'is-active' : ''}`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="ojt-segmented">
                {([1, 2, 4] as const).map((p) => {
                  const active = activePassBtn === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeControls({ passCountOverride: p })}
                      className={`ojt-seg-btn !min-h-[24px] !px-2 !text-[11.5px] ${active ? 'is-active' : ''}`}
                    >
                      {p}P
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Non-Volatile Solids */}
        <div className="pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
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

        {/* Tau-Adaptive Coalescence & Leveling Timeline */}
        <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center justify-between">
            <span className="font-medium" style={{ color: 'var(--ink)' }}>
              {zh ? '并合流平演化时间' : 'Coalescence & level time'}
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

          {/* Tau-relative physical phase bar */}
          <div
            className="grid grid-cols-5 gap-0.5 p-0.5 rounded-md border"
            style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--line)' }}
          >
            {phasePresets.map((chip) => {
              const tol = chip.ms === 0 ? 1e-4 : chip.ms * 0.14;
              const active = !dryCured && Math.abs(tMs - chip.ms) <= tol;
              return (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onScrubToTimeMs(chip.ms)}
                  className={`ojt-seg-btn !min-h-[23px] !px-0.5 !text-[10.5px] ${active ? 'is-active' : ''}`}
                >
                  {chip.label}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={dryCured}
              onClick={onToggleDryCured}
              className={`ojt-seg-btn !min-h-[23px] !px-0.5 !text-[10.5px] ${dryCured ? 'is-active' : ''}`}
              style={dryCured ? { color: 'var(--sage)' } : undefined}
            >
              {zh ? '固干' : 'Dry'}
            </button>
          </div>

          {/* Patch FOV segmented bar */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
              {zh ? '微区视场' : 'Patch FOV'}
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
          <div className="space-y-1 pt-0.5">
            {passCount > 1 && (
              <label className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer">
                <span className="text-[12px] truncate" style={{ color: 'var(--ink)' }}>
                  {zh ? '顺序逐趟流平 μ(φ)' : 'Sequential pass μ(φ)'}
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
                  {zh ? '咖啡环边缘富集' : 'Coffee-ring solute flow'}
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
                  {zh ? `趟间挥发钉扎 (${lockPct}%)` : `Wet-on-pinned (${lockPct}%)`}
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

        {/* A/B Baseline + Substrate Bow Drawer */}
        <div className="pt-2 border-t flex items-center gap-1.5" style={{ borderColor: 'var(--line)' }}>
          <button
            type="button"
            onClick={onPinBaseline}
            className="ojt-btn flex-1 !py-1 justify-center !text-[12px]"
          >
            <Pin className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            <span>{baseline ? (zh ? '更新对比基线' : 'Update baseline') : zh ? '固定 A/B 基线' : 'Pin baseline'}</span>
          </button>
          {baseline && (
            <button
              type="button"
              onClick={onClearBaseline}
              className="ojt-btn !px-2 !py-1"
              title={zh ? '清除基线对比' : 'Clear baseline'}
              aria-label={zh ? '清除基线对比' : 'Clear baseline'}
            >
              <PinOff className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenDrawerSection('substrate')}
            className="ojt-btn !px-2 !py-1 !text-[12px]"
            title={zh ? '调整晶圆翘曲 ΔH 与双排标定' : 'Adjust wafer bow & row alignment'}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: 'var(--sage)' }} />
            <span>{zh ? '翘曲' : 'Bow'}</span>
          </button>
        </div>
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
