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
    <div className="flex-[45] min-h-0 flex flex-col gap-1.5">
      <div className="flex-1 min-h-0 grid grid-cols-3 grid-rows-2 gap-1.5 ojt-tabular">
        <div className="ojt-card px-2 py-1.5 flex flex-col justify-center">
          <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '2R vs 点距 a' : '2R vs Pitch a'}
          </div>
          <div
            className="font-mono text-xs font-bold truncate"
            style={{ color: isUnderCoalesced ? 'var(--sand)' : 'var(--sage)' }}
          >
            {dWetUm.toFixed(0)} / {pitchUm.toFixed(0)} µm
          </div>
          <div className="text-[9.5px] font-mono truncate" style={{ color: 'var(--muted)' }}>
            2R/a = {wetPitchRatio.toFixed(2)}×
          </div>
        </div>

        <div className="ojt-card px-2 py-1.5 flex flex-col justify-center">
          <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '并合率 Coal' : 'Coalescence'}
          </div>
          <div className="font-mono text-xs font-bold truncate" style={{ color: 'var(--accent)' }}>
            {levelingField.coalescenceConnectivityPct.toFixed(0)}%
          </div>
          <div className="text-[9.5px] font-mono truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '覆盖' : 'Wet'} {levelingField.wettedCoveragePct.toFixed(0)}%
          </div>
        </div>

        <div className="ojt-card px-2 py-1.5 flex flex-col justify-center">
          <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '粗糙度 Ra' : 'Roughness Ra'}
          </div>
          <div className="font-mono text-xs font-bold truncate" style={{ color: 'var(--ink)' }}>
            {frame.roughnessRaNm.toFixed(1)}{' '}
            <span className="text-[9.5px] font-normal">nm</span>
          </div>
          <div
            className="text-[9.5px] font-mono truncate"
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
              ? `Δ ${formatSignedDelta(deltaRa, 1, 'nm')}`
              : `${zh ? '湿均' : 'Wet'} ${frame.meanWetThicknessNm.toFixed(0)} nm`}
          </div>
        </div>

        <div className="ojt-card px-2 py-1.5 flex flex-col justify-center">
          <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '峰谷 PV' : 'Peak-Valley PV'}
          </div>
          <div className="font-mono text-xs font-bold truncate" style={{ color: 'var(--ink)' }}>
            {frame.peakToValleyNm.toFixed(0)}{' '}
            <span className="text-[9.5px] font-normal">nm</span>
          </div>
          <div
            className="text-[9.5px] font-mono truncate"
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
              ? `Δ ${formatSignedDelta(deltaPv, 0, 'nm')}`
              : `PV₀ ${levelingField.initialPvNm.toFixed(0)} nm`}
          </div>
        </div>

        <div className="ojt-card px-2 py-1.5 flex flex-col justify-center">
          <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? '流平率 Plan' : 'Planarization'}
          </div>
          <div
            className="font-mono text-xs font-bold truncate"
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
            className="text-[9.5px] font-mono truncate"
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
              : `${zh ? '守恒' : 'Err'} ${frame.volumeConservationErrorPct.toFixed(2)}%`}
          </div>
        </div>

        <div className="ojt-card px-2 py-1.5 flex flex-col justify-center">
          <div className="text-[9.5px] truncate" style={{ color: 'var(--muted)' }}>
            {zh ? 'Orchard τ / 干膜' : 'Orchard τ / Dry'}
          </div>
          <div className="font-mono text-xs font-bold truncate" style={{ color: 'var(--sage)' }}>
            {tauLabel}
          </div>
          <div className="text-[9.5px] font-mono truncate" style={{ color: 'var(--muted)' }}>
            {deltaDry !== null
              ? `h̄_dry ${frame.arealMeanDryThicknessNm.toFixed(0)} (${formatSignedDelta(deltaDry, 0, '')})`
              : levelingField.wettedCoveragePct < 99.5
                ? `h̄_dry ${frame.arealMeanDryThicknessNm.toFixed(0)} · cap ${frame.meanDryThicknessNm.toFixed(0)} nm`
                : `h_dry ${frame.arealMeanDryThicknessNm.toFixed(0)} nm`}
          </div>
        </div>
      </div>

      {/* Impact Spreading & Wet-on-Pinned Diagnosis Strip */}
      <div
        className="shrink-0 rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] font-mono ojt-tabular"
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
          <span className="inline-flex items-center gap-1.5 truncate font-sans font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {zh
                ? `孤立球冠未并合 (2R=${dWetUm.toFixed(0)}µm < a=${pitchUm.toFixed(0)}µm)：降θ_c / 加密a / 增dpd`
                : `Uncoalesced caps (2R=${dWetUm.toFixed(0)}µm < a=${pitchUm.toFixed(0)}µm): lower θ_c or tighten pitch`}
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
                ? `Seq μ=${(levelingField.effectiveViscosityMpaS ?? levelingField.muMpaS).toFixed(1)}mPa·s`
                : canInterPassPinning
                  ? `Pin ${lockPct}% · Δt=${levelingField.interPassDelayMs.toFixed(0)}ms`
                  : `r_eq=${impactSpreading.rEqUm.toFixed(1)}µm`}
            </span>
          </>
        )}
      </div>
    </div>
  );
};
