import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type {
  ImpactSpreadingDiagnostic,
  LevelingFrameResult,
  LevelingSpectralField,
} from '../../contracts/index.ts';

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
  baseline: PinnedLevelingBaseline | null;
  dWetUm: number;
  pitchUm: number;
  wetPitchRatio: number;
  isUnderCoalesced: boolean;
  tauLabel: string;
  canInterPassPinning: boolean;
  lockPct: string;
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
  baseline,
  dWetUm,
  pitchUm,
  wetPitchRatio,
  isUnderCoalesced,
  tauLabel,
  canInterPassPinning,
  lockPct,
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

  return (
    <div className="flex-[45] min-h-0 flex flex-col gap-2">
      {/* Single flat 1px hairline-divided 3x2 telemetry matrix */}
      <div
        className="ojt-kpi-strip flex-1 min-h-0 grid grid-cols-3 grid-rows-2 divide-x divide-y ojt-tabular"
        style={{ borderColor: 'var(--line)' }}
      >
        <div className="px-3 py-2 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '湿斑 2R 与点距 a' : '2R vs pitch a'}
          </div>
          <div
            className="text-[13.5px] font-bold truncate"
            style={{ color: isUnderCoalesced ? 'var(--sand)' : 'var(--sage)' }}
          >
            {dWetUm.toFixed(0)} / {pitchUm.toFixed(0)} µm
          </div>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            2R/a = {wetPitchRatio.toFixed(2)}×
          </div>
        </div>

        <div className="px-3 py-2 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '并合连通率' : 'Coalescence'}
          </div>
          <div className="text-[13.5px] font-bold truncate" style={{ color: 'var(--accent)' }}>
            {levelingField.coalescenceConnectivityPct.toFixed(0)}%
          </div>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '覆盖率' : 'Coverage'} {levelingField.wettedCoveragePct.toFixed(0)}%
          </div>
        </div>

        <div className="px-3 py-2 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '粗糙度 Ra' : 'Roughness Ra'}
          </div>
          <div className="text-[13.5px] font-bold truncate" style={{ color: 'var(--ink)' }}>
            {frame.roughnessRaNm.toFixed(1)} <span className="text-[11.5px] font-normal">nm</span>
          </div>
          <div
            className="text-[11.5px] truncate"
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

        <div className="px-3 py-2 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '峰谷差 PV' : 'Peak-to-valley PV'}
          </div>
          <div className="text-[13.5px] font-bold truncate" style={{ color: 'var(--ink)' }}>
            {frame.peakToValleyNm.toFixed(0)} <span className="text-[11.5px] font-normal">nm</span>
          </div>
          <div
            className="text-[11.5px] truncate"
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

        <div className="px-3 py-2 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '毛细流平率' : 'Planarization'}
          </div>
          <div
            className="text-[13.5px] font-bold truncate"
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
            className="text-[11.5px] truncate"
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
              : `${zh ? '守恒误差' : 'Vol err'} ${frame.volumeConservationErrorPct.toFixed(2)}%`}
          </div>
        </div>

        <div className="px-3 py-2 flex flex-col justify-center" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '特征时间 τ 与干膜' : 'Orchard τ and dry'}
          </div>
          <div className="text-[13.5px] font-bold truncate" style={{ color: 'var(--sage)' }}>
            {tauLabel}
          </div>
          <div className="text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
            {deltaDry !== null
              ? `h̄ ${frame.arealMeanDryThicknessNm.toFixed(0)} (${formatSignedDelta(deltaDry, 0, '')})`
              : levelingField.wettedCoveragePct < 99.5
                ? `h̄ ${frame.arealMeanDryThicknessNm.toFixed(0)} · cap ${frame.meanDryThicknessNm.toFixed(0)} nm`
                : `${frame.arealMeanDryThicknessNm.toFixed(0)} nm`}
          </div>
        </div>
      </div>

      {/* Impact Spreading & Wet-on-Pinned Diagnosis Strip */}
      <div
        className="shrink-0 rounded-md border px-3 py-1.5 flex items-center justify-between gap-2 text-[12px] ojt-tabular"
        style={
          levelingField.filmRegime === 'isolated_pinned_caps' || impactSpreading.isImpactSplash
            ? {
                backgroundColor: 'var(--sand-soft)',
                borderColor: 'var(--sand-border)',
                color: 'var(--sand)',
              }
            : {
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--line)',
                color: 'var(--ink-secondary)',
              }
        }
      >
        {levelingField.filmRegime === 'isolated_pinned_caps' ? (
          <span className="inline-flex items-center gap-1.5 truncate font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {zh
                ? `孤立球冠未并合 (2R=${dWetUm.toFixed(0)} µm < a=${pitchUm.toFixed(0)} µm)：建议降低 θ_c 或加密点距`
                : `Uncoalesced caps (2R=${dWetUm.toFixed(0)} µm < a=${pitchUm.toFixed(0)} µm): lower θ_c or tighten pitch`}
            </span>
          </span>
        ) : (
          <>
            <span className="truncate">
              We_imp={impactSpreading.weImp.toFixed(1)} · β_max={impactSpreading.betaMax.toFixed(2)}× · K_imp={impactSpreading.kSplash.toFixed(1)}
              {impactSpreading.isImpactSplash ? (zh ? ' (飞溅)' : ' (Splash)') : ''}
            </span>
            <span className="shrink-0 font-semibold">
              {levelingField.passDepositionMode === 'sequential'
                ? `Seq μ=${(levelingField.effectiveViscosityMpaS ?? levelingField.muMpaS).toFixed(1)} mPa·s`
                : canInterPassPinning
                  ? `Pin ${lockPct}% · Δt=${levelingField.interPassDelayMs.toFixed(0)} ms`
                  : `r_eq=${impactSpreading.rEqUm.toFixed(1)} µm`}
            </span>
          </>
        )}
      </div>
    </div>
  );
};
