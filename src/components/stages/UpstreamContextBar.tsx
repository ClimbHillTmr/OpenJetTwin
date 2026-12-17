import React from 'react';
import type { CoupledTwinSnapshot } from '../../contracts/index.ts';
import type { Language } from '../../utils/themeAndI18n.ts';
import type { ActiveStage } from '../HeaderBar';
import {
  computeWetVsPitchSummary,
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
      ? 'JOB'
      : swathPlan.latticeMode === 'hex'
        ? zh ? '六方Hex' : 'Hex'
        : zh ? '矩形Rect' : 'Rect';

  const rowLabel = swathPlan.singleRowMode
    ? zh ? '单排' : '1R'
    : preset.geometry.rows === 2
      ? zh ? '两排' : 'Dual'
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
  const { isUnderCoalesced } = computeWetVsPitchSummary(dWetUm, pitchUm);
  const warnStage3 =
    isUnderCoalesced || levelingField.filmRegime === 'isolated_pinned_caps';

  const tauStr =
    levelingField.filmRegime === 'isolated_pinned_caps'
      ? zh ? '钉扎' : 'Pinned'
      : formatOrchardTauCompact(levelingField.characteristicLevelingTimeMs);

  const pillBase =
    'inline-flex items-center gap-1 rounded px-2 h-5 text-[10.5px] font-mono ojt-tabular border transition truncate whitespace-nowrap cursor-pointer';

  const getStyle = (
    stage: Exclude<ActiveStage, 'overview'>,
    amberAlert = false
  ): React.CSSProperties => {
    const isActive = activeStage === stage;
    if (amberAlert) {
      return {
        backgroundColor: 'var(--sand-soft)',
        borderColor: isActive ? 'var(--sand)' : 'var(--sand-border)',
        color: 'var(--sand)',
        fontWeight: isActive ? 700 : 600,
      };
    }
    if (isActive) {
      return {
        backgroundColor: 'var(--accent-soft)',
        borderColor: 'var(--accent-border)',
        color: 'var(--accent)',
        fontWeight: 700,
      };
    }
    return {
      backgroundColor: 'var(--surface)',
      borderColor: 'var(--line)',
      color: 'var(--ink-secondary)',
      fontWeight: 500,
    };
  };

  return (
    <div
      className="h-7 shrink-0 border-b px-3 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap"
      style={{
        backgroundColor: 'var(--surface-subtle)',
        borderColor: 'var(--line)',
      }}
      aria-label={zh ? '上下游物理参数链路' : 'Upstream-to-downstream parameter chain'}
    >
      <button
        type="button"
        onClick={() => onSelectStage('jetting')}
        className={pillBase}
        style={getStyle('jetting')}
        title={zh ? '点击跳回 ① 出墨与着陆' : 'Jump to Stage 1: Jetting & Landing'}
      >
        <strong className="font-sans">
          {zh ? '① 出墨着陆' : '① Jet & Land'}:
        </strong>
        <span>
          {vDropStr} pL · {vJetStr} m/s · H₀={h0Str}mm · Δx={lagUm.toFixed(0)}µm
        </span>
      </button>

      <span className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
        →
      </span>

      <button
        type="button"
        onClick={() => onSelectStage('plan')}
        className={pillBase}
        style={getStyle('plan')}
        title={zh ? '点击跳转 ② 打印方案' : 'Jump to Stage 2: Print Plan'}
      >
        <strong className="font-sans">
          {zh ? '② 打印方案' : '② Plan'}:
        </strong>
        <span>
          {patternLabel} · {swathPlan.passCount}P · {rowLabel} · {abcLabel}
        </span>
      </button>

      <span className="text-[10px] font-mono" style={{ color: 'var(--muted)' }}>
        →
      </span>

      <button
        type="button"
        onClick={() => onSelectStage('leveling')}
        className={pillBase}
        style={getStyle('leveling', warnStage3)}
        title={
          warnStage3
            ? zh
              ? '警告：2R < 点距 a 或处于孤立球冠未并合态，点击进入 ③ 调整铺展或加密点距'
              : 'Warning: 2R < pitch a or isolated pinned caps — click to inspect Stage 3'
            : zh
              ? '点击跳转 ③ 铺展与流平'
              : 'Jump to Stage 3: Spread & Level'
        }
      >
        <strong className="font-sans">
          {zh ? '③ 铺展流平' : '③ Leveling'}:
        </strong>
        <span>
          2R={dWetUm.toFixed(0)}µm vs a={pitchUm.toFixed(0)}µm ·{' '}
          {zh ? '并合' : 'Coal'} {levelingField.coalescenceConnectivityPct.toFixed(0)}% · τ={tauStr}
        </span>
      </button>
    </div>
  );
};
