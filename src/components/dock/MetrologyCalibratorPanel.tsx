import React from 'react';
import { CheckCircle2, Crosshair, Microscope } from 'lucide-react';
import type { CoupledTwinSnapshot, TwinControlState } from '../../contracts';
import type { Language } from '../../utils/themeAndI18n';

interface MetrologyCalibratorPanelProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onChange: (patch: Partial<TwinControlState>) => void;
  onOpenConfocalModal?: () => void;
}

export const MetrologyCalibratorPanel: React.FC<MetrologyCalibratorPanelProps> = ({
  snapshot,
  lang,
  onChange,
  onOpenConfocalModal,
}) => {
  const { controls, metrology } = snapshot;
  const zh = lang === 'zh';

  const needsClosedLoopCalibration =
    Math.abs(metrology.recommendedThetaZAdjustArcsec) > 5 ||
    Math.abs(metrology.recommendedRowDelayTrimUm) > 0.4 ||
    Math.abs(metrology.recommendedInterRowVelTrimDeltaPct) > 0.4 ||
    !(controls.abcPhaseCompensation ?? true) ||
    !controls.ballisticFeedforward ||
    !metrology.isConstantVelocityCleared;

  const handleApplyInverseCalibration = () => {
    const patch: Partial<TwinControlState> = {
      headYawDeg: 0,
      rowTimingTrimUm: 0,
      interRowVelocityDeltaPct: 0,
      abcPhaseCompensation: true,
      ballisticFeedforward: true,
    };
    if (!metrology.isConstantVelocityCleared) {
      patch.dryZoneSpanMm = Math.min(
        7.5,
        Number((metrology.accelRampDistanceMm + 0.3).toFixed(1))
      );
    }
    onChange(patch);
  };

  return (
    <section className="ojt-card ojt-dock-accent-sage p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--sage)' }}>
          <Crosshair className="h-3.5 w-3.5" />
          <span>{zh ? '06 / 计量逆向解耦闭环域' : '06 / Metrology Inverse Loop'}</span>
        </div>
        <span
          className="font-mono text-[10px] px-1.5 py-0.5 rounded border"
          style={
            metrology.alignmentGrade === 'A+_locked'
              ? {
                  backgroundColor: 'var(--sage-soft)',
                  borderColor: 'var(--sage-border)',
                  color: 'var(--sage)',
                }
              : metrology.alignmentGrade === 'D_critical_defect'
                ? {
                    backgroundColor: 'var(--alert-soft)',
                    borderColor: 'var(--alert-border)',
                    color: 'var(--alert)',
                  }
                : {
                    backgroundColor: 'var(--sand-soft)',
                    borderColor: 'var(--sand-border)',
                    color: 'var(--sand)',
                  }
          }
        >
          {metrology.alignmentGrade.replace('_', ' ')}
        </span>
      </div>

      <div className="ojt-subcard p-2 space-y-1 font-mono ojt-tabular text-[10.5px]">
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--muted)' }}>
            {zh ? '→ 机台 θ_z 调平量:' : '→ Stage Δθ_z:'}
          </span>
          <strong
            style={{
              color:
                Math.abs(metrology.recommendedThetaZAdjustArcsec) > 15
                  ? 'var(--sand)'
                  : 'var(--sage)',
            }}
          >
            {metrology.recommendedThetaZAdjustArcsec >= 0 ? '+' : ''}
            {metrology.recommendedThetaZAdjustArcsec.toFixed(0)}″ (arcsec)
          </strong>
        </div>
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--muted)' }}>
            {zh ? '→ 编码器排间延时 Δx_row:' : '→ Encoder Δx_row:'}
          </span>
          <strong>
            {metrology.recommendedRowDelayTrimUm >= 0 ? '+' : ''}
            {metrology.recommendedRowDelayTrimUm.toFixed(1)} µm
          </strong>
        </div>
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--muted)' }}>
            {zh ? '→ 后排电压配平 ΔV_row1:' : '→ Head ΔV_row1:'}
          </span>
          <strong>
            {metrology.recommendedRow1VoltageTrimDeltaV >= 0 ? '+' : ''}
            {metrology.recommendedRow1VoltageTrimDeltaV.toFixed(2)} V
          </strong>
        </div>
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--muted)' }}>
            {zh ? '→ 助跑恒速裕度:' : '→ Ramp Clearance:'}
          </span>
          <strong
            style={{
              color: metrology.isConstantVelocityCleared
                ? 'var(--sage)'
                : 'var(--alert)',
            }}
          >
            {metrology.accelRampDistanceMm.toFixed(2)} /{' '}
            {metrology.keepoutRunupMarginMm.toFixed(2)} mm
          </strong>
        </div>
      </div>

      <button
        type="button"
        disabled={!needsClosedLoopCalibration}
        onClick={handleApplyInverseCalibration}
        className="w-full ojt-btn justify-center !py-1.5 !text-[11px] disabled:opacity-50"
        style={
          needsClosedLoopCalibration
            ? {
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }
            : undefined
        }
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
        <span>
          {needsClosedLoopCalibration
            ? zh
              ? '一键执行机台 + 编码器 + 喷头闭环配平'
              : 'Apply Stage + Encoder + Head Closed-Loop Fix'
            : zh
              ? '七域物理准直已锁定'
              : 'All 7 Domains Locked & Calibrated'}
        </span>
      </button>

      {onOpenConfocalModal && (
        <button
          type="button"
          onClick={onOpenConfocalModal}
          className="w-full ojt-btn justify-center !py-1.5 !text-[11px]"
        >
          <Microscope className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          <span>
            {zh
              ? '输入共聚焦/显微镜实测行距反演调机处方'
              : 'Open Confocal Measured Input Inverter'}
          </span>
        </button>
      )}
    </section>
  );
};
