import React from 'react';
import type { CoupledTwinSnapshot } from '../../contracts/index.ts';
import type { Language } from '../../utils/themeAndI18n.ts';
import type { ActiveStage } from '../HeaderBar';
import {
  computeAnisotropicCoalescenceDiagnostic,
  formatOrchardTauCompact,
} from './stage3TimelineHelpers';

export interface UpstreamContextBarProps {
  snapshot: CoupledTwinSnapshot;
  activeStage: ActiveStage;
  onSelectStage: (stage: ActiveStage) => void;
  lang: Language;
}

export const UpstreamContextBar: React.FC<UpstreamContextBarProps> = ({
  snapshot,
  activeStage,
  onSelectStage,
  lang,
}) => {
  const zh = lang === 'zh';
  const { preset, controls, scale1, scale4, swathPlan, levelingField, bmpSummary } =
    snapshot;

  const vDropStr = scale1.isJetting
    ? scale1.idealCoalescedVolumePl.toFixed(1)
    : '0.0';
  const vJetStr = scale1.isJetting ? scale1.initialVelocityMS.toFixed(1) : '0.0';
  const h0Str = controls.baseStandoffMm.toFixed(2);
  const lagUm =
    scale4.netAeroLagUm ??
    Math.max(0, controls.scanSpeedMmS * scale4.nominalFlightTimeUs * 1e-3 - scale4.couetteDriftUm);

  const patternLabel = bmpSummary
    ? '.BMP'
    : controls.importedJob
      ? 'Job'
      : swathPlan.latticeMode === 'hex'
        ? zh
          ? '六方 Hex'
          : 'Hex'
        : zh
          ? '矩形 Rect'
          : 'Rect';

  const rowLabel = swathPlan.singleRowMode
    ? zh
      ? '单排'
      : '1R'
    : preset.geometry.rows === 2
      ? zh
        ? '两排'
        : 'Dual'
      : `${preset.geometry.rows}R`;

  const abcLabel =
    preset.geometry.shared_wall_phases <= 1
      ? '1Φ'
      : controls.abcPhaseCompensation !== false
        ? controls.phaseIsolatedFiring
          ? 'ABC+Iso'
          : 'ABC'
        : controls.phaseIsolatedFiring
          ? 'Iso'
          : 'No-ABC';

  const dWetUm =
    levelingField.meanWetDiameterUm > 0
      ? levelingField.meanWetDiameterUm
      : 2 * scale4.wetFootprintRadiusUm;
  const pitchUm = levelingField.meanPitchUm;
  const colSpacingUm = swathPlan.colSpacingMm * 1000;
  const coalDiag = computeAnisotropicCoalescenceDiagnostic({
    meanWetDiameterUm: dWetUm,
    meanPitchUm: pitchUm,
    colSpacingUm,
    latticeMode: swathPlan.latticeMode,
    wettedCoveragePct: levelingField.wettedCoveragePct,
    coalescenceConnectivityPct: levelingField.coalescenceConnectivityPct,
    filmRegime: levelingField.filmRegime,
  });
  const warnStage3 =
    coalDiag.kind === 'empty' ||
    coalDiag.kind === 'isolated_caps' ||
    coalDiag.kind === 'anisotropic_stripes';

  const tauStr =
    levelingField.filmRegime === 'isolated_pinned_caps'
      ? zh
        ? '钉扎'
        : 'Pinned'
      : formatOrchardTauCompact(levelingField.characteristicLevelingTimeMs);

  const itemClass =
    'inline-flex items-center gap-1.5 h-full px-2 text-[11.5px] ojt-tabular border-b-2 whitespace-nowrap cursor-pointer';

  const getItemStyle = (
    stage: Exclude<ActiveStage, 'story' | 'overview'>,
    warn = false
  ): React.CSSProperties => {
    const isActive = activeStage === stage;
    return {
      borderBottomColor: warn
        ? 'var(--sand)'
        : isActive
          ? 'var(--accent)'
          : 'transparent',
      color: warn
        ? 'var(--sand)'
        : isActive
          ? 'var(--ink)'
          : 'var(--muted)',
      fontWeight: isActive ? 600 : 400,
      transition: 'color 160ms var(--ease-out), border-color 160ms var(--ease-out)',
    };
  };

  return (
    <div
      className="h-8 shrink-0 border-b px-3.5 flex items-center gap-3 overflow-x-auto whitespace-nowrap"
      style={{
        backgroundColor: 'var(--bg)',
        borderColor: 'var(--line)',
      }}
      aria-label={zh ? '上下游物理参数链路' : 'Upstream-to-downstream parameter chain'}
    >
      <button
        type="button"
        onClick={() => onSelectStage('jetting')}
        className={itemClass}
        style={getItemStyle('jetting')}
        title={zh ? '点击跳回 1. 出墨与着陆' : 'Jump to Stage 1: Jet & Land'}
      >
        <span style={{ color: 'var(--ink)', fontWeight: 600 }}>
          {zh ? '出墨' : 'Jet'}
        </span>
        <span>
          {vDropStr} pL · {vJetStr} m/s · H₀={h0Str} mm · Δx={lagUm.toFixed(0)} µm
        </span>
      </button>

      <span className="text-[11px]" style={{ color: 'var(--line-strong)' }} aria-hidden="true">
        /
      </span>

      <button
        type="button"
        onClick={() => onSelectStage('plan')}
        className={itemClass}
        style={getItemStyle('plan')}
        title={zh ? '点击跳转 2. 打印方案' : 'Jump to Stage 2: Print Plan'}
      >
        <span style={{ color: 'var(--ink)', fontWeight: 600 }}>
          {zh ? '方案' : 'Plan'}
        </span>
        <span>
          {patternLabel} · {swathPlan.passCount}P · {rowLabel} · {abcLabel}
        </span>
      </button>

      <span className="text-[11px]" style={{ color: 'var(--line-strong)' }} aria-hidden="true">
        /
      </span>

      <button
        type="button"
        onClick={() => onSelectStage('leveling')}
        className={itemClass}
        style={getItemStyle('leveling', warnStage3)}
        title={zh ? coalDiag.detailZh : coalDiag.detailEn}
      >
        <span style={{ color: warnStage3 ? 'var(--sand)' : 'var(--ink)', fontWeight: 600 }}>
          {zh ? '并合' : 'Coalesce'}
        </span>
        <span>
          2R={dWetUm.toFixed(0)} µm · {zh ? coalDiag.shortLabelZh : coalDiag.shortLabelEn} · {zh ? '覆盖' : 'Cov'}{' '}
          {levelingField.wettedCoveragePct.toFixed(0)}% · τ={tauStr}
        </span>
      </button>
    </div>
  );
};
