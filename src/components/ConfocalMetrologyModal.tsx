import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Cpu,
  Crosshair,
  Download,
  Lock,
  Microscope,
  X,
  Zap,
} from 'lucide-react';
import type { CoupledTwinSnapshot, TwinControlState } from '../contracts';
import {
  buildClosedLoopLockPatch,
  buildCollinearZeroInput,
  buildConfocalPrescriptionPayload,
  buildReproduceDefectPatch,
  extractConfocalContext,
  solveConfocalInversion,
  TYPICAL_YAW_SPLIT_PRESET,
  type ConfocalMeasurementInput,
} from '../domains/metrology';
import type { Language } from '../utils/themeAndI18n';

export interface ConfocalMetrologyModalProps {
  open: boolean;
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onPatchControls: (patch: Partial<TwinControlState>) => void;
  onClose: () => void;
}

const ENCODER_XDPI_CHOICES = [2000, 2540, 5080] as const;
const fmtSigned = (v: number, digits: number) =>
  `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;

export const ConfocalMetrologyModal: React.FC<ConfocalMetrologyModalProps> = ({
  open,
  snapshot,
  lang,
  onPatchControls,
  onClose,
}) => {
  const zh = lang === 'zh';
  const [input, setInput] = useState<ConfocalMeasurementInput>(TYPICAL_YAW_SPLIT_PRESET);
  const [notice, setNotice] = useState<string | null>(null);

  const ctx = useMemo(() => extractConfocalContext(snapshot), [snapshot]);
  const rx = useMemo(() => solveConfocalInversion(input, ctx), [input, ctx]);

  if (!open) return null;

  const nomLabel = rx.nominalCombinedPitchUm.toFixed(2);
  const setNum = (key: keyof ConfocalMeasurementInput, val: number) => {
    if (Number.isFinite(val)) setInput((prev) => ({ ...prev, [key]: val }));
  };

  const handleSyncTwin = () => {
    const pair = snapshot.scale4.oddEvenPitchPairUm;
    const rawComb = snapshot.scale4.interRowVelocityCombUm ?? 0;
    const velPct = snapshot.controls.interRowVelocityDeltaPct ?? 0;
    const signedComb = velPct > 0 && rawComb > 0 ? -rawComb : rawComb;
    setInput((prev) => ({
      ...prev,
      measuredNarrowPitchUm: Number(Math.min(pair[0], pair[1]).toFixed(2)),
      measuredWidePitchUm: Number(Math.max(pair[0], pair[1]).toFixed(2)),
      yawSign: (snapshot.controls.headYawDeg ?? 0) < 0 ? -1 : 1,
      unidirRowXShiftUm: Number((snapshot.controls.rowTimingTrimUm ?? 0).toFixed(2)),
      bidirRowCombHalfSpanUm: Number(signedComb.toFixed(2)),
    }));
    setNotice(zh ? '已从当前孪生视窗采样奇偶行距与梳差。' : 'Sampled active twin viewport metrics.');
  };

  const handleExportJson = () => {
    const payload = buildConfocalPrescriptionPayload(
      snapshot.preset.preset_id,
      input,
      ctx,
      rx
    );
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `${snapshot.preset.preset_id}_confocal_prescription.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(zh ? '已导出只读调机处方单 JSON。' : 'Exported read-only prescription JSON.');
  };

  const actuatorCards = [
    {
      id: 'theta',
      Icon: Compass,
      tone: 'var(--accent)',
      pill: 'ojt-pill-accent',
      badge: `L_row=${ctx.rowOffsetMm.toFixed(2)}mm`,
      title: zh ? '机械旋转台 Δθ_z [arcsec]' : 'Mechanical Theta-Z Stage Δθ_z',
      primary: `${fmtSigned(rx.recommendedThetaZAdjustArcsec, 1)}″ (arcsec)`,
      sub: `θ_yaw = ${fmtSigned(rx.inferredHeadYawDeg, 4)}° · Δy = ±${rx.measuredYPitchSplitHalfUm.toFixed(2)} µm`,
      eq: 'Δθ_z = −3600·arcsin((p_w−p_n)/(2·L_row))',
      note: zh
        ? '正交铁律：Y 向奇偶裂距与 X 点火延时严格正交，仅机械旋转台可消除奇偶行配对裂距。'
        : 'Y-pitch split is strictly orthogonal to X-timing; only Theta-Z resolves odd/even pairing.',
    },
    {
      id: 'encoder',
      Icon: Cpu,
      tone: 'var(--sage)',
      pill: 'ojt-pill-sage',
      badge: `${rx.encoderStepUm.toFixed(2)} µm/tick`,
      title: zh ? '光栅位置同步延时 Δx_row' : 'Optical Encoder Row Delay Δx_row',
      primary: `${fmtSigned(rx.recommendedRowDelayTrimUm, 2)} µm (${fmtSigned(rx.recommendedRowDelayEncoderTicks, 2)} ticks)`,
      sub: `Δx_unidir = ${fmtSigned(rx.inferredRowTimingTrimUm, 2)} µm @ ${input.encoderPhysicalXDpi} XDPI`,
      eq: 'Δx_row = −Δx_unidir · ΔN = Δx_row / (25400/XDPI)',
      note: zh
        ? '按光栅尺物理真实分度换算位置同步触发延时，对齐单向双排扫描基准。'
        : 'Converts unidirectional Row 0 / Row 1 X-shift into optical encoder trigger ticks.',
    },
    {
      id: 'voltage',
      Icon: Zap,
      tone: 'var(--sand)',
      pill: 'ojt-pill-sand',
      badge: `V_ov=${(ctx.driveVoltageV - ctx.thresholdVoltageV).toFixed(1)}V`,
      title: zh ? '喷头排间电压修调 ΔV_row1' : 'Row-1 Overdrive Trim ΔV_row1',
      primary: `${fmtSigned(rx.recommendedRow1VoltageTrimDeltaV, 3)} V`,
      sub: `Δv_row = ${fmtSigned(rx.inferredInterRowVelocityDeltaPct, 2)}% → ${fmtSigned(rx.recommendedInterRowVelTrimDeltaPct, 2)}%`,
      eq: 'ΔV_row1 = −η_v·(V_drv−V_th)',
      note: zh
        ? '配平前后排液滴初速以消除双向往返扫描飞行耗时差引起的反相梳差。'
        : 'Equalizes Row 0 / Row 1 droplet velocity to cancel bidirectional reversing comb.',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm p-3 sm:p-5"
      style={{ backgroundColor: 'var(--backdrop-bg)' }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="ojt-scroll max-w-5xl w-full max-h-[92vh] overflow-y-auto rounded-xl border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line-strong)',
          boxShadow: 'var(--shadow-dialog)',
          color: 'var(--ink)',
        }}
      >
        <div
          className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b px-5 py-3.5 backdrop-blur-md"
          style={{ backgroundColor: 'var(--header-bg)', borderColor: 'var(--line)' }}
        >
          <div>
            <div className="ojt-eyebrow flex items-center gap-1.5">
              <Microscope className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span>CONFOCAL INVERSE METROLOGY · ORTHOGONAL ACTUATOR DECOUPLING</span>
            </div>
            <h2 className="ojt-serif-title text-base sm:text-lg mt-0.5">
              {zh
                ? '共聚焦/显微镜实测输入与三轴正交逆向调机处方单'
                : 'Confocal Measured Input & Orthogonal Inverse Calibration'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`px-2 py-0.5 text-[11px] font-mono font-semibold ${
                rx.isConstantVelocityCleared ? 'ojt-pill-sage' : 'ojt-pill-sand'
              }`}
            >
              {rx.predictedPostCalGrade}
            </span>
            <button type="button" onClick={onClose} className="ojt-btn !p-1.5" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setInput({ ...TYPICAL_YAW_SPLIT_PRESET, encoderPhysicalXDpi: input.encoderPhysicalXDpi });
                setNotice(null);
              }}
              className="ojt-btn"
            >
              {zh ? '0.200° 示例偏航裂距 (54.77 / 72.23 µm)' : '0.200° Example Yaw Split (54.77 / 72.23 µm)'}
            </button>
            <button type="button" onClick={handleSyncTwin} className="ojt-btn">
              {zh ? '从当前视窗采样 (Sync Twin)' : 'Sync Current Twin'}
            </button>
            <button
              type="button"
              onClick={() => {
                setInput(buildCollinearZeroInput(ctx.nativeNpi, input.encoderPhysicalXDpi));
                setNotice(null);
              }}
              className="ojt-btn"
            >
              {zh ? `理想共线基准 (${nomLabel} / ${nomLabel} µm)` : `Ideal Collinear (${nomLabel} / ${nomLabel} µm)`}
            </button>
          </div>

          <div className="ojt-subcard p-3.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {(
              [
                ['measuredNarrowPitchUm', zh ? '窄奇偶行距 p_narrow (µm)' : 'p_narrow (µm)', 0.01],
                ['measuredWidePitchUm', zh ? '宽奇偶行距 p_wide (µm)' : 'p_wide (µm)', 0.01],
                ['unidirRowXShiftUm', zh ? '同向排间差 Δx_unidir (µm)' : 'Δx_unidir (µm)', 0.1],
                ['bidirRowCombHalfSpanUm', zh ? '反相梳差半幅 Δx_bidir (µm)' : 'Δx_bidir (µm)', 0.1],
              ] as const
            ).map(([key, label, step]) => (
              <label key={key} className="space-y-1">
                <span className="block font-mono text-[10.5px]" style={{ color: 'var(--ink-secondary)' }}>
                  {label}
                </span>
                <input
                  type="number"
                  step={step}
                  value={input[key]}
                  onChange={(e) => setNum(key, e.target.valueAsNumber)}
                  className="w-full rounded-md border px-2 py-1.5 font-mono ojt-tabular text-xs"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line-strong)', color: 'var(--ink)' }}
                />
              </label>
            ))}
            <div className="space-y-1">
              <span className="block font-mono text-[10.5px]" style={{ color: 'var(--ink-secondary)' }}>
                {zh ? '偏航方向 sgn(θ)' : 'Yaw Sign'}
              </span>
              <div className="grid grid-cols-2 gap-1">
                {([1, -1] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setInput((p) => ({ ...p, yawSign: s }))}
                    className={`ojt-btn !py-1.5 justify-center font-mono ${input.yawSign === s ? 'ojt-btn-primary' : ''}`}
                  >
                    {s > 0 ? '+1' : '-1'}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <span className="block font-mono text-[10.5px]" style={{ color: 'var(--ink-secondary)' }}>
                {zh ? '编码器物理 XDPI' : 'Encoder XDPI'}
              </span>
              <div className="grid grid-cols-3 gap-1">
                {ENCODER_XDPI_CHOICES.map((dpi) => (
                  <button
                    key={dpi}
                    type="button"
                    onClick={() => setNum('encoderPhysicalXDpi', dpi)}
                    className={`ojt-btn !px-1 !py-1.5 justify-center font-mono !text-[10.5px] ${
                      input.encoderPhysicalXDpi === dpi ? 'ojt-btn-primary' : ''
                    }`}
                  >
                    {dpi}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {actuatorCards.map(({ id, Icon, tone, pill, badge, title, primary, sub, eq, note }) => (
              <div key={id} className="ojt-card p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold flex items-center gap-1.5" style={{ color: tone }}>
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{title}</span>
                  </span>
                  <span className={`${pill} px-1.5 py-0.5 font-mono text-[10px] shrink-0`}>{badge}</span>
                </div>
                <div className="font-mono ojt-tabular text-base font-bold" style={{ color: 'var(--ink)' }}>{primary}</div>
                <div className="font-mono ojt-tabular text-[11px]" style={{ color: 'var(--ink-secondary)' }}>{sub}</div>
                <div className="rounded px-2 py-1 font-mono text-[10.5px]" style={{ backgroundColor: 'var(--bg-alt)', color: 'var(--muted)' }}>
                  {eq}
                </div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--muted)' }}>{note}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className={`px-3 py-2 flex items-center justify-between gap-2 ${rx.isConstantVelocityCleared ? 'ojt-pill-sage' : 'ojt-pill-alert'}`}>
              <span className="flex items-center gap-1.5 font-medium">
                {rx.isConstantVelocityCleared ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                {zh ? '滑台恒速助跑门禁 L_acc ≤ L_margin' : 'Stage Ramp Clearance L_acc ≤ L_margin'}
              </span>
              <span className="font-mono ojt-tabular font-semibold">
                {rx.accelRampDistanceMm.toFixed(2)} / {ctx.availableKeepoutRunupMm.toFixed(2)} mm
              </span>
            </div>
            <div className={`px-3 py-2 flex items-center justify-between gap-2 ${!rx.interRowCoalescenceRisk ? 'ojt-pill-sage' : 'ojt-pill-alert'}`}>
              <span className="flex items-center gap-1.5 font-medium">
                {!rx.interRowCoalescenceRisk ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                {zh ? '奇偶排间毛细防并滴守卫 (p_narrow vs 2R)' : 'Inter-Row Coalescence Guard'}
              </span>
              <span className="font-mono ojt-tabular font-semibold">
                {input.measuredNarrowPitchUm.toFixed(1)} vs {(ctx.footprintDiameterUm * 1.02).toFixed(1)} µm
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--line)' }}>
            <div className="text-[11px]" style={{ color: 'var(--sage)' }}>{notice ?? ''}</div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onPatchControls(buildReproduceDefectPatch(rx));
                  setNotice(zh ? '已将实测偏航与梳差注入四视窗复现现场。' : 'Injected measured defects into 4 viewports.');
                }}
                className="ojt-btn"
              >
                <Crosshair className="h-3.5 w-3.5" style={{ color: 'var(--sand)' }} />
                <span>{zh ? '① 注入实测偏差复现现场' : '① Reproduce Defect in Twin'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onPatchControls(buildClosedLoopLockPatch());
                  setNotice(zh ? '已执行三轴正交闭环调机锁定 (A+_locked)。' : 'Applied 3-axis closed-loop calibration lock.');
                }}
                className="ojt-btn ojt-btn-primary"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{zh ? '② 一键应用闭环调机锁定' : '② Apply Closed-Loop Lock'}</span>
              </button>
              <button type="button" onClick={handleExportJson} className="ojt-btn">
                <Download className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>{zh ? '导出处方 JSON' : 'Export JSON'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
