import React from 'react';
import { Sparkles } from 'lucide-react';
import type {
  ImpactSpreadingDiagnostic,
  LevelingFrameResult,
  LevelingSpectralField,
} from '../../contracts/index.ts';
import type { AnisotropicCoalescenceDiagnostic } from './stage3TimelineHelpers';

export interface PinnedLevelingBaseline {
  label: string;
  tMs: number;
  dryCured: boolean;
  sliceAxis: 'x' | 'y';
  sliceIndex: number;
  profileValuesNm: Float32Array;
  roughnessRaNm: number;
  peakToValleyNm: number;
  planarizationRatioPct: number;
  arealMeanDryThicknessNm: number;
}

export interface Stage3KpiGridProps {
  levelingField: LevelingSpectralField;
  frame: LevelingFrameResult;
  impactSpreading: ImpactSpreadingDiagnostic;
  coalescenceDiag: AnisotropicCoalescenceDiagnostic;
  mainDropDiameterUm: number;
  baseline: PinnedLevelingBaseline | null;
  dWetUm: number;
  pitchUm: number;
  tauLabel: string;
  onQuickCloseDryTrenches?: () => void;
  zh: boolean;
}

function formatSignedDelta(delta: number, digits: number, unit: string): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(digits)}${unit}`;
}

export const Stage3KpiGrid: React.FC<Stage3KpiGridProps> = ({
  levelingField,
  frame,
  impactSpreading,
  coalescenceDiag,
  mainDropDiameterUm,
  baseline,
  dWetUm,
  pitchUm,
  tauLabel,
  onQuickCloseDryTrenches,
  zh,
}) => {
  const deltaRa = baseline ? frame.roughnessRaNm - baseline.roughnessRaNm : null;
  const deltaPv = baseline ? frame.peakToValleyNm - baseline.peakToValleyNm : null;
  const deltaPlan = baseline
    ? frame.planarizationRatioPct - baseline.planarizationRatioPct
    : null;
  const deltaDry = baseline
    ? frame.arealMeanDryThicknessNm - baseline.arealMeanDryThicknessNm
    : null;

  const toneColor =
    coalescenceDiag.tone === 'sage'
      ? 'var(--sage)'
      : coalescenceDiag.tone === 'accent'
        ? 'var(--accent)'
        : coalescenceDiag.tone === 'sand'
          ? 'var(--sand)'
          : 'var(--alert)';

  // Scale bar mapping: [0 .. maxScaleUm] showing D0 -> 2R relative to 1D bridge pitch a_min and 2D pore closure 2R_2D
  const maxBarUm = Math.max(
    dWetUm * 1.16,
    coalescenceDiag.closure2dDiameterUm * 1.18,
    mainDropDiameterUm * 1.4,
    40
  );
  const pct = (um: number) => `${Math.max(0, Math.min(100, (um / maxBarUm) * 100)).toFixed(1)}%`;

  const showQuickHeal =
    Boolean(onQuickCloseDryTrenches) &&
    (coalescenceDiag.kind === 'isolated_caps' ||
      coalescenceDiag.kind === 'anisotropic_stripes' ||
      coalescenceDiag.kind === 'pinhole_film');

  return (
    <div className="shrink-0 flex flex-col gap-1.5">
      {/* Subtractive Spreading -> 1D Bridge -> 2D Closure Regime Gauge */}
      <div
        className="rounded-md border px-3 py-2 flex flex-col gap-1.5 ojt-tabular"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: toneColor }}
            />
            <span
              className="text-[12.5px] font-semibold truncate"
              style={{ color: 'var(--ink)' }}
            >
              {zh ? coalescenceDiag.shortLabelZh : coalescenceDiag.shortLabelEn}
            </span>
          </div>

          {showQuickHeal ? (
            <button
              type="button"
              onClick={onQuickCloseDryTrenches}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-soft)',
                border: '1px solid var(--accent-border)',
                color: 'var(--accent)',
              }}
              title={
                zh
                  ? '切换至六方 4P 交错并适度亲液铺展以闭合跨行干沟与对角针孔'
                  : 'Switch to Hex 4P staggered packing with hydrophilic spreading to close dry trenches'
              }
            >
              <Sparkles className="h-3 w-3" />
              <span>{zh ? '一键闭合干沟成膜' : 'Close trenches (Hex 4P)'}</span>
            </button>
          ) : (
            <span className="text-[11.5px] shrink-0" style={{ color: 'var(--muted)' }}>
              D₀={mainDropDiameterUm.toFixed(0)} → β_max={impactSpreading.betaMax.toFixed(2)}× → 2R={dWetUm.toFixed(0)} µm
            </span>
          )}
        </div>

        {/* Physical Wetting Diameter vs Lattice Bridge & 2D Pore-Closure Scale Bar */}
        <div className="relative h-5 flex items-center select-none">
          <div
            className="w-full h-2 rounded-full overflow-hidden relative"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            {/* Current equilibrium wet diameter 2R fill */}
            <div
              className="h-full rounded-full"
              style={{
                width: pct(dWetUm),
                backgroundColor: toneColor,
                transition: 'width 180ms var(--ease-out), background-color 180ms var(--ease-out)',
              }}
            />
          </div>

          {/* Flight diameter D0 tick */}
          {mainDropDiameterUm > 0 && (
            <div
              className="absolute top-0.5 bottom-0.5 w-[1.5px]"
              style={{
                left: pct(mainDropDiameterUm),
                backgroundColor: 'var(--muted)',
                opacity: 0.65,
              }}
              title={`D₀ = ${mainDropDiameterUm.toFixed(1)} µm`}
            />
          )}

          {/* 1D Nearest-Neighbor Bridge Threshold a_min */}
          <div
            className="absolute top-0 bottom-0 w-[2px]"
            style={{
              left: pct(coalescenceDiag.bridgePitchUm),
              backgroundColor: 'var(--ink-secondary)',
            }}
            title={
              zh
                ? `1D 接触搭桥阈值 a_min = ${coalescenceDiag.bridgePitchUm.toFixed(1)} µm`
                : `1D touching bridge pitch a_min = ${coalescenceDiag.bridgePitchUm.toFixed(1)} µm`
            }
          />

          {/* 2D Full Pore-Closure Threshold 2R_2D */}
          <div
            className="absolute top-0 bottom-0 w-[2px]"
            style={{
              left: pct(coalescenceDiag.closure2dDiameterUm),
              backgroundColor: 'var(--sage)',
            }}
            title={
              zh
                ? `2D 无孔闭合成膜阈值 2R_2D = ${coalescenceDiag.closure2dDiameterUm.toFixed(1)} µm`
                : `2D pinhole-free closure threshold 2R_2D = ${coalescenceDiag.closure2dDiameterUm.toFixed(1)} µm`
            }
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--muted)' }}>
          <span className="truncate">
            {zh
              ? `湿斑 2R=${dWetUm.toFixed(0)} µm`
              : `Wet 2R=${dWetUm.toFixed(0)} µm`}
          </span>
          <span className="truncate">
            {zh
              ? `1D 搭桥 ≥ ${coalescenceDiag.bridgePitchUm.toFixed(0)} µm`
              : `1D bridge ≥ ${coalescenceDiag.bridgePitchUm.toFixed(0)} µm`}
          </span>
          <span className="truncate font-medium" style={{ color: 'var(--sage)' }}>
            {zh
              ? `2D 闭孔 ≥ ${coalescenceDiag.closure2dDiameterUm.toFixed(0)} µm`
              : `2D closure ≥ ${coalescenceDiag.closure2dDiameterUm.toFixed(0)} µm`}
          </span>
        </div>
      </div>

      {/* Single flat 1px hairline-divided 3x2 telemetry matrix */}
      <div
        className="ojt-kpi-strip grid grid-cols-3 grid-rows-2 divide-x divide-y ojt-tabular"
        style={{ borderColor: 'var(--line)' }}
      >
        <div className="px-2.5 py-1.5 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '湿斑 2R 与点距' : 'Wet 2R vs pitch'}
          </div>
          <div className="text-[13px] font-bold truncate" style={{ color: toneColor }}>
            {dWetUm.toFixed(0)} / {pitchUm.toFixed(0)} µm
          </div>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {coalescenceDiag.lateralPitchUm > pitchUm * 1.08
              ? `${zh ? '跨行距' : 'Swath'} ${coalescenceDiag.lateralPitchUm.toFixed(0)} µm`
              : `2R/a = ${coalescenceDiag.bridgeRatio.toFixed(2)}×`}
          </div>
        </div>

        <div className="px-2.5 py-1.5 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '润湿覆盖与连通' : 'Coverage & bridge'}
          </div>
          <div className="text-[13px] font-bold truncate" style={{ color: 'var(--accent)' }}>
            {levelingField.wettedCoveragePct.toFixed(0)}%{' '}
            <span className="text-[11px] font-normal" style={{ color: 'var(--muted)' }}>
              ({zh ? '连通' : 'conn'} {levelingField.coalescenceConnectivityPct.toFixed(0)}%)
            </span>
          </div>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {levelingField.wettedCoveragePct < 98
              ? `${zh ? '裸露干区' : 'Dry gap'} ${Math.max(0, 100 - levelingField.wettedCoveragePct).toFixed(0)}%`
              : zh
                ? '全域无针孔覆盖'
                : '100% pinhole-free'}
          </div>
        </div>

        <div className="px-2.5 py-1.5 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '表面粗糙度 Ra' : 'Roughness Ra'}
          </div>
          <div className="text-[13px] font-bold truncate" style={{ color: 'var(--ink)' }}>
            {frame.roughnessRaNm.toFixed(1)} <span className="text-[11px] font-normal">nm</span>
          </div>
          <div
            className="text-[11px] truncate"
            style={{
              color:
                deltaRa === null
                  ? 'var(--muted)'
                  : deltaRa <= 0
                    ? 'var(--sage)'
                    : 'var(--sand)',
            }}
          >
            {deltaRa !== null
              ? `Δ ${formatSignedDelta(deltaRa, 1, ' nm')}`
              : `${zh ? '湿均' : 'Wet'} ${frame.meanWetThicknessNm.toFixed(0)} nm`}
          </div>
        </div>

        <div className="px-2.5 py-1.5 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '峰谷差 PV(t)' : 'Peak-to-valley PV'}
          </div>
          <div className="text-[13px] font-bold truncate" style={{ color: 'var(--ink)' }}>
            {frame.peakToValleyNm.toFixed(0)} <span className="text-[11px] font-normal">nm</span>
          </div>
          <div
            className="text-[11px] truncate"
            style={{
              color:
                deltaPv === null
                  ? 'var(--muted)'
                  : deltaPv <= 0
                    ? 'var(--sage)'
                    : 'var(--sand)',
            }}
          >
            {deltaPv !== null
              ? `Δ ${formatSignedDelta(deltaPv, 0, ' nm')}`
              : `PV₀ ${levelingField.initialPvNm.toFixed(0)} nm`}
          </div>
        </div>

        <div className="px-2.5 py-1.5 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '毛细平坦化率' : 'Planarization'}
          </div>
          <div
            className="text-[13px] font-bold truncate"
            style={{
              color:
                frame.planarizationRatioPct >= 50
                  ? 'var(--sage)'
                  : frame.planarizationRatioPct > 0
                    ? 'var(--accent)'
                    : 'var(--sand)',
            }}
          >
            {frame.planarizationRatioPct.toFixed(1)}%
          </div>
          <div
            className="text-[11px] truncate"
            style={{
              color:
                deltaPlan === null
                  ? 'var(--muted)'
                  : deltaPlan >= 0
                    ? 'var(--sage)'
                    : 'var(--sand)',
            }}
          >
            {deltaPlan !== null
              ? `Δ ${formatSignedDelta(deltaPlan, 1, '%')}`
              : `τ = ${tauLabel}`}
          </div>
        </div>

        <div className="px-2.5 py-1.5 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '等效干膜与撞击' : 'Dry film & impact'}
          </div>
          <div className="text-[13px] font-bold truncate" style={{ color: 'var(--sage)' }}>
            {frame.arealMeanDryThicknessNm.toFixed(0)}{' '}
            <span className="text-[11px] font-normal">nm</span>
          </div>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
            {deltaDry !== null
              ? `Δ ${formatSignedDelta(deltaDry, 0, ' nm')}`
              : `We=${impactSpreading.weImp.toFixed(0)} · β=${impactSpreading.betaMax.toFixed(2)}×`}
          </div>
        </div>
      </div>
    </div>
  );
};
