import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  Download,
  Droplets,
  FileJson,
  Gauge,
  Microscope,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  JettingJob,
  MetrologyCalibrationReport,
  PrintheadPreset,
  TwinControlState,
} from '../../contracts/index.ts';
import { buildJettingJobExport } from '../../domains/index.ts';
import {
  MAX_IMPORT_BYTES,
  validateAndSanitizeImport,
} from '../../utils/complianceGuard.ts';
import type { Language } from '../../utils/themeAndI18n.ts';
import { SliderRow } from '../dock/SliderRow';
import { BrandEmblem } from '../HeaderBar';
import { resolveEncoderXdpiOptions } from './drawerHelpers';
import type { EngineeringDrawerSection } from '../stages/Stage1Jetting';

export type DrawerAccordionId =
  | 'stage'
  | 'fluidics'
  | 'alignment'
  | 'metrology'
  | 'compliance';

export interface DrawerSectionRequest {
  section: EngineeringDrawerSection;
  seq: number;
}

export interface EngineeringDrawerProps {
  open: boolean;
  sectionRequest: DrawerSectionRequest | null;
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onChangeControls: (patch: Partial<TwinControlState>) => void;
  onResetPreset: () => void;
  onOpenConfocalModal: () => void;
  onImportPreset: (preset: PrintheadPreset) => void;
  onImportJob: (job: JettingJob) => void;
  onClose: () => void;
}

export function resolveDrawerAccordionForSection(
  section: EngineeringDrawerSection
): DrawerAccordionId {
  if (section === 'substrate') return 'alignment';
  return section;
}

const INITIAL_ACCORDIONS: Record<DrawerAccordionId, boolean> = {
  stage: false,
  fluidics: false,
  alignment: false,
  metrology: false,
  compliance: false,
};

export const EngineeringDrawer: React.FC<EngineeringDrawerProps> = ({
  open,
  sectionRequest,
  snapshot,
  lang,
  onChangeControls,
  onResetPreset,
  onOpenConfocalModal,
  onImportPreset,
  onImportJob,
  onClose,
}) => {
  const [openAccordions, setOpenAccordions] = useState<Record<DrawerAccordionId, boolean>>(
    INITIAL_ACCORDIONS
  );
  const [pasteJson, setPasteJson] = useState('');
  const [ioStatus, setIoStatus] = useState<{
    ok: boolean;
    text: string;
    warnings?: string[];
  } | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const zh = lang === 'zh';
  const { preset, controls, scale1, scale2, scale3, scale4, stageWindow, substrate, metrology } =
    snapshot;

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  // Expand and scroll when triggered via a stage section shortcut
  useEffect(() => {
    if (!open || !sectionRequest) return;
    const targetId = resolveDrawerAccordionForSection(sectionRequest.section);
    setOpenAccordions((prev) => ({ ...prev, [targetId]: true }));
    const timer = window.setTimeout(() => {
      const el = bodyRef.current?.querySelector(`[data-drawer-section="${targetId}"]`);
      if (el && 'scrollIntoView' in el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 35);
    return () => window.clearTimeout(timer);
  }, [open, sectionRequest]);

  // 1. Mini V_x(x) SVG sparkline data
  const rampSpark = useMemo(() => {
    const samples = stageWindow.trajectory.samples;
    const w = 340;
    const h = 58;
    const padX = 8;
    const padY = 8;
    const pw = w - padX * 2;
    const ph = h - padY * 2;
    const xSpan = Math.max(0.1, stageWindow.trajectory.turnaroundHalfSpanMm * 2);
    const toX = (xMm: number) =>
      padX + ((xMm + stageWindow.trajectory.turnaroundHalfSpanMm) / xSpan) * pw;
    const toY = (ratio: number) => padY + (1 - Math.min(1, Math.max(0, ratio))) * ph;

    const pts = samples.map((s) => `${toX(s.xMm).toFixed(1)},${toY(s.speedRatio).toFixed(1)}`).join(' ');
    const dieX0 = toX(-substrate.dieHalfX);
    const dieX1 = toX(substrate.dieHalfX);
    return { w, h, pts, dieX0, dieW: Math.max(2, dieX1 - dieX0), baselineY: padY + ph };
  }, [stageWindow.trajectory, substrate.dieHalfX]);

  // 2. 1D Poisson nozzle pressure-droop SVG sparkline data
  const poissonSpark = useMemo(() => {
    const noz = scale2.nozzles;
    const w = 340;
    const h = 58;
    const padX = 8;
    const padY = 8;
    const pw = w - padX * 2;
    const ph = h - padY * 2;
    const nSamples = Math.min(80, Math.max(2, noz.length));
    let maxDrop = 0.5;
    const vals: number[] = [];
    for (let i = 0; i < nSamples; i += 1) {
      const idx = Math.min(noz.length - 1, Math.floor((i / Math.max(1, nSamples - 1)) * noz.length));
      const drop = Math.max(0, noz[idx]?.manifoldPressureDropMbar ?? 0);
      vals.push(drop);
      if (drop > maxDrop) maxDrop = drop;
    }
    const pts = vals
      .map((v, i) => {
        const x = padX + (i / Math.max(1, nSamples - 1)) * pw;
        const y = padY + (v / maxDrop) * ph;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return { w, h, pts, topY: padY, botY: padY + ph, maxDrop };
  }, [scale2.nozzles]);

  if (!open) return null;

  const toggleAccordion = (id: DrawerAccordionId) => {
    setOpenAccordions((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const rows = Math.max(1, preset.geometry.rows);
  const stageAccelMmS2 = controls.stageAccelMmS2 ?? 2000;
  const headYawDeg = controls.headYawDeg ?? 0;
  const rowTimingTrimUm = controls.rowTimingTrimUm ?? 0;
  const interRowVelPct = controls.interRowVelocityDeltaPct ?? 0;
  const activeEncoderXdpi =
    controls.encoderXdpi ?? preset.geometry.encoder_xdpi ?? preset.geometry.native_npi * 8;
  const xdpiOptions = resolveEncoderXdpiOptions(activeEncoderXdpi);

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
    onChangeControls(patch);
  };

  const identifiabilityMeta = (
    idStatus: MetrologyCalibrationReport['identifiability']
  ): { pill: string; label: string; desc: string } => {
    if (idStatus === 'full_bidirectional') {
      return {
        pill: 'ojt-pill-sage',
        label: zh ? '双向全可辨识 (Full Bidirectional)' : 'Full Bidirectional',
        desc: zh
          ? `已捕获 +X / -X 双向点阵 (${metrology.sampleDotCount} 点)，可正交解耦 Δx_row 与 Δv_row1。`
          : `Both +X and -X passes observed (${metrology.sampleDotCount} dots); Δx_row and Δv_row1 cleanly decoupled.`,
      };
    }
    if (idStatus === 'unidirectional_ambiguous') {
      return {
        pill: 'ojt-pill-sand',
        label: zh ? '单向混叠不可解耦 (Unidirectional Ambiguous)' : 'Unidirectional Ambiguous',
        desc: zh
          ? `当前为单向扫描 (${metrology.sampleDotCount} 点，缺 -X 反向参考)：θ_yaw 仍可准确反演，但静态延时 Δx_row 与排间速差 Δv_row1 在单向残差中完全共线不可解耦，需至少 2 趟双向扫描。`
          : `Single-direction pass only (${metrology.sampleDotCount} dots, zero -X pass): θ_yaw is uniquely inverted, while static Δx_row and Δv_row1 are collinearly confounded until bidirectional passes are run.`,
      };
    }
    return {
      pill: 'ojt-pill-alert',
      label: zh ? '点阵样本不足 (Insufficient Data)' : 'Insufficient Data',
      desc: zh
        ? `有效主滴样本不足 (${metrology.sampleDotCount} 点)，请确认出墨正常且图案非空。`
        : `Too few landed main droplets (${metrology.sampleDotCount} dots) for statistical residual inversion.`,
    };
  };

  const idInfo = identifiabilityMeta(metrology.identifiability);

  const downloadJson = (filename: string, obj: unknown) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setIoStatus({
      ok: true,
      text: zh
        ? `已导出 ${filename}（符合 OpenJetTwin 公开 JSON Schema）。`
        : `Exported ${filename} (OpenJetTwin JSON Schema).`,
    });
  };

  const handleExportActivePreset = () => {
    const exported: PrintheadPreset = {
      ...preset,
      fluid: {
        ...preset.fluid,
        viscosity_mpa_s: controls.viscosityMpaS,
        surface_tension_mn_m: controls.surfaceTensionMnM,
        meniscus_pressure_mbar: controls.meniscusPressureMbar,
        contact_angle_deg: controls.contactAngleDeg,
      },
      waveform: {
        ...preset.waveform,
        drive_voltage_v: controls.driveVoltageV,
        pulse_width_ns: controls.pulseWidthNs,
        subpulse_period_ns: controls.subpulsePeriodNs,
        default_dpd: controls.dpd,
        bpp_mode: controls.bppMode,
      },
    };
    downloadJson(`${exported.preset_id}_active_preset.json`, exported);
  };

  const handleExportJettingJob = () => {
    const job = buildJettingJobExport(snapshot);
    downloadJson(`${job.job_id}.json`, job);
  };

  const processImportContent = (fileName: string, content: string) => {
    const res = validateAndSanitizeImport(fileName, content);
    if (!res.check.valid) {
      setIoStatus({
        ok: false,
        text: res.check.errors.join(' '),
        warnings: res.check.warnings,
      });
      return;
    }
    if (res.preset) {
      onImportPreset(res.preset);
      setIoStatus({
        ok: true,
        text: zh
          ? `已导入预设 "${res.preset.name}" (${res.preset.preset_id})。`
          : `Imported preset "${res.preset.name}" (${res.preset.preset_id}).`,
        warnings: res.check.warnings,
      });
    } else if (res.job) {
      onImportJob(res.job);
      setIoStatus({
        ok: true,
        text: zh
          ? `已导入多趟喷印工单 "${res.job.job_id}"（${res.job.passes.length} 趟）。`
          : `Imported jetting job "${res.job.job_id}" (${res.job.passes.length} passes).`,
        warnings: res.check.warnings,
      });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setIoStatus({
        ok: false,
        text: zh
          ? `导入文件体积超限（${(file.size / (1024 * 1024)).toFixed(2)} MB > 2 MB 安全上限）。`
          : `Import file exceeds 2 MB safety cap (${(file.size / (1024 * 1024)).toFixed(2)} MB).`,
        warnings: [],
      });
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => processImportContent(file.name, String(reader.result ?? ''));
    reader.readAsText(file);
    e.target.value = '';
  };

  const stageWarn = !stageWindow.isConstantVelocityCleared || scale3.status !== 'safe';
  const fluidWarn = !scale2.isMeniscusStable || scale2.peakVolumeDroopPct > 14;
  const alignWarn =
    Math.abs(headYawDeg) > 0.01 ||
    Math.abs(rowTimingTrimUm) > 0.5 ||
    Math.abs(interRowVelPct) > 0.5;
  const metroWarn =
    metrology.alignmentGrade === 'C_recalibration_needed' ||
    metrology.alignmentGrade === 'D_critical_defect';

  const renderAccordionHeader = (
    id: DrawerAccordionId,
    Icon: React.FC<{ className?: string; style?: React.CSSProperties }>,
    title: string,
    badge: string,
    warn: boolean
  ) => {
    const expanded = openAccordions[id];
    return (
      <button
        type="button"
        onClick={() => toggleAccordion(id)}
        aria-expanded={expanded}
        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition hover:opacity-90"
      >
        <span className="inline-flex items-center gap-2 font-semibold text-xs" style={{ color: 'var(--ink)' }}>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--muted)' }} />
          )}
          <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: warn ? 'var(--sand)' : 'var(--accent)' }} />
          <span>{title}</span>
        </span>
        <span
          className={`px-1.5 py-0.5 font-mono text-[10px] shrink-0 ${
            warn ? 'ojt-pill-sand' : 'ojt-pill-accent'
          }`}
        >
          {badge}
        </span>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="fixed inset-0 backdrop-blur-[1px]"
        style={{ backgroundColor: 'var(--backdrop-bg)' }}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={zh ? '工程辅控抽屉' : 'Engineering Drawer'}
        className="relative z-10 w-full max-w-[420px] h-full border-l flex flex-col shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-alt)',
          borderColor: 'var(--line-strong)',
          color: 'var(--ink)',
        }}
      >
        <div
          className="border-b px-4 py-3 flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--header-bg)',
            borderColor: 'var(--line)',
          }}
        >
          <div className="min-w-0">
            <h2 className="ojt-serif-title" style={{ color: 'var(--ink)' }}>
              {zh ? '工程辅控与逆向标定' : 'Engineering & Inverse Calibration'}
            </h2>
            <div className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>
              {zh
                ? '斜坡运动学 · 负压水力 · 偏航对齐 · 逆向标定 · Schema'
                : 'Stage ramp · Fluidics · Alignment · Metrology · Schema'}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onResetPreset}
              className="ojt-btn !px-2 !py-1 !text-[11px] whitespace-nowrap shrink-0"
              title={zh ? '恢复预设标称参数' : 'Reset preset defaults'}
            >
              <RotateCcw className="h-3 w-3 shrink-0" />
              <span>{zh ? '复位' : 'Reset'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="ojt-btn !p-1.5 shrink-0"
              aria-label="Close drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div ref={bodyRef} className="ojt-scroll flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {/* Accordion 1: Stage Kinematics & Ramp */}
          <section data-drawer-section="stage" className="ojt-card overflow-hidden">
            {renderAccordionHeader(
              'stage',
              Gauge,
              zh ? '1. 机台运动学与助跑斜坡' : '1. Stage Kinematics & Ramp',
              `L_acc ${stageWindow.accelRampDistanceMm.toFixed(2)}mm`,
              stageWarn
            )}
            {openAccordions.stage && (
              <div className="px-3 pb-3 pt-1 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
                {/* Mini V_x(x) Sparkline */}
                <div className="ojt-subcard p-2 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span style={{ color: 'var(--muted)' }}>
                      {zh ? '滑台速度包络 V_x(x)' : 'Stage Velocity V_x(x)'}
                    </span>
                    <span
                      style={{
                        color: stageWindow.isConstantVelocityCleared ? 'var(--sage)' : 'var(--alert)',
                      }}
                    >
                      {stageWindow.isConstantVelocityCleared
                        ? zh ? '100% 恒速窗就绪' : 'CV Cleared'
                        : zh
                          ? `斜坡侵入 ${stageWindow.trajectory.dieRampIntrusionMm.toFixed(2)} mm`
                          : `Intrudes ${stageWindow.trajectory.dieRampIntrusionMm.toFixed(2)} mm`}
                    </span>
                  </div>
                  <svg viewBox={`0 0 ${rampSpark.w} ${rampSpark.h}`} className="w-full h-14">
                    <rect
                      x={rampSpark.dieX0}
                      y={4}
                      width={rampSpark.dieW}
                      height={rampSpark.baselineY - 4}
                      fill="var(--accent-soft)"
                      opacity={0.45}
                    />
                    <line
                      x1={rampSpark.dieX0}
                      y1={4}
                      x2={rampSpark.dieX0}
                      y2={rampSpark.baselineY}
                      stroke="var(--accent)"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                    <line
                      x1={rampSpark.dieX0 + rampSpark.dieW}
                      y1={4}
                      x2={rampSpark.dieX0 + rampSpark.dieW}
                      y2={rampSpark.baselineY}
                      stroke="var(--accent)"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                    <polyline
                      fill="none"
                      stroke={stageWindow.isConstantVelocityCleared ? 'var(--sage)' : 'var(--alert)'}
                      strokeWidth={2}
                      points={rampSpark.pts}
                    />
                  </svg>
                </div>

                <SliderRow
                  label={zh ? '滑台扫描速度' : 'Scan Speed'}
                  symbol="V_scan"
                  value={controls.scanSpeedMmS}
                  min={20}
                  max={250}
                  step={5}
                  unit="mm/s"
                  precision={0}
                  onChange={(v) => onChangeControls({ scanSpeedMmS: v })}
                />
                <SliderRow
                  label={zh ? '滑台直线加速度' : 'Stage Acceleration'}
                  symbol="a_stage"
                  value={stageAccelMmS2}
                  min={400}
                  max={4000}
                  step={100}
                  unit="mm/s²"
                  precision={0}
                  onChange={(v) => onChangeControls({ stageAccelMmS2: v })}
                />
                <SliderRow
                  label={zh ? '喷头基准工作距' : 'Base Standoff Gap'}
                  symbol="H_0"
                  value={controls.baseStandoffMm}
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  unit="mm"
                  precision={2}
                  onChange={(v) => onChangeControls({ baseStandoffMm: v })}
                />
                <SliderRow
                  label={zh ? '外围助跑禁喷边距' : 'Outer Run-Up Margin'}
                  symbol="L_margin"
                  value={controls.dryZoneSpanMm}
                  min={1.0}
                  max={7.5}
                  step={0.2}
                  unit="mm"
                  precision={1}
                  onChange={(v) => onChangeControls({ dryZoneSpanMm: v })}
                />
                <SliderRow
                  label={zh ? '场间空程待机' : 'Inter-Field Standby'}
                  symbol="τ_idle"
                  value={controls.idleLatencyS}
                  min={0}
                  max={60}
                  step={0.5}
                  unit="s"
                  precision={1}
                  onChange={(v) => onChangeControls({ idleLatencyS: v })}
                />
                <div className="ojt-subcard p-2 flex items-center justify-between font-mono text-[10.5px]">
                  <span style={{ color: 'var(--muted)' }}>
                    {zh ? '斜坡耗时' : 'Ramp/pass'}: {stageWindow.rampDurationPerPassMs.toFixed(1)} ms
                  </span>
                  <span
                    style={{
                      color:
                        scale3.status === 'safe'
                          ? 'var(--sage)'
                          : scale3.status === 'velocity_droop'
                            ? 'var(--sand)'
                            : 'var(--alert)',
                    }}
                  >
                    {zh ? '开孔挥发' : 'Open-time'}: {scale3.status}
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Accordion 2: Fluidics Manifold & Thermal */}
          <section data-drawer-section="fluidics" className="ojt-card overflow-hidden">
            {renderAccordionHeader(
              'fluidics',
              Droplets,
              zh ? '2. 流道水力学与热耦合' : '2. Fluidics Manifold & Thermal',
              `${controls.meniscusPressureMbar.toFixed(1)} mbar`,
              fluidWarn
            )}
            {openAccordions.fluidics && (
              <div className="px-3 pb-3 pt-1 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
                {/* 1D Poisson Pressure-Droop Sparkline */}
                <div className="ojt-subcard p-2 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span style={{ color: 'var(--muted)' }}>
                      {zh ? '1D 泊松歧管压降 ΔP(k)' : '1D Poisson Manifold Droop'}
                    </span>
                    <span style={{ color: 'var(--sand)' }}>
                      -{scale2.peakVolumeDroopPct.toFixed(1)}% ({preset.geometry.circulation_mode ?? 'through_flow'})
                    </span>
                  </div>
                  <svg viewBox={`0 0 ${poissonSpark.w} ${poissonSpark.h}`} className="w-full h-14">
                    <line
                      x1={8}
                      y1={poissonSpark.topY}
                      x2={poissonSpark.w - 8}
                      y2={poissonSpark.topY}
                      stroke="var(--line-strong)"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                    <polyline
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth={2}
                      points={poissonSpark.pts}
                    />
                  </svg>
                </div>

                <SliderRow
                  label={zh ? '弯月面负压' : 'Meniscus Pressure'}
                  symbol="P_men"
                  value={controls.meniscusPressureMbar}
                  min={-15.0}
                  max={0.0}
                  step={0.25}
                  unit="mbar"
                  precision={2}
                  highlight={
                    !scale2.isMeniscusStable
                      ? zh
                        ? `超出毛细安全窗 (上限 ${scale2.capillaryCeilingMbar.toFixed(1)} mbar)`
                        : `Exceeds capillary ceiling (${scale2.capillaryCeilingMbar.toFixed(1)} mbar)`
                      : undefined
                  }
                  highlightTone="alert"
                  onChange={(v) => onChangeControls({ meniscusPressureMbar: v })}
                />
                <SliderRow
                  label={zh ? '全排并发开孔率' : 'Active Concurrency Load'}
                  symbol="Load"
                  value={controls.activeConcurrencyPct}
                  min={5}
                  max={98}
                  step={3}
                  unit="%"
                  precision={0}
                  onChange={(v) => onChangeControls({ activeConcurrencyPct: v })}
                />

                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
                  <div className="ojt-subcard p-2">
                    <div className="text-[9.5px] font-sans" style={{ color: 'var(--muted)' }}>
                      {zh ? '毛细耐压上限 ΔP_cap' : 'Capillary ΔP_cap'}
                    </div>
                    <strong style={{ color: scale2.isMeniscusStable ? 'var(--sage)' : 'var(--alert)' }}>
                      {scale2.capillaryCeilingMbar.toFixed(1)} mbar (
                      {scale2.isMeniscusStable ? (zh ? '稳态' : 'OK') : zh ? '越限' : 'WARN'})
                    </strong>
                  </div>
                  <div className="ojt-subcard p-2">
                    <div className="text-[9.5px] font-sans" style={{ color: 'var(--muted)' }}>
                      {zh ? '自热温升 → μ_eff' : 'Self-Heat → μ_eff'}
                    </div>
                    <strong style={{ color: 'var(--sage)' }}>
                      +{scale2.thermalDeltaTC.toFixed(1)}°C → {scale1.effectiveViscosityMpaS.toFixed(2)}
                    </strong>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Accordion 3: Encoder, Mounting Yaw & Multi-Row Alignment */}
          <section data-drawer-section="alignment" className="ojt-card overflow-hidden">
            {renderAccordionHeader(
              'alignment',
              Compass,
              zh ? '3. 编码器、偏航与多排硬件对齐' : '3. Encoder, Yaw & Alignment',
              `θ ${headYawDeg.toFixed(2)}° · ${controls.waferBowUm}µm`,
              alignWarn
            )}
            {openAccordions.alignment && (
              <div className="px-3 pb-3 pt-1 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
                {/* Encoder XDPI */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium" style={{ color: 'var(--ink)' }}>
                      {zh ? '光栅编码器物理分辨率' : 'Optical Encoder XDPI'}
                    </span>
                    <span className="font-mono text-[10px]" style={{ color: 'var(--muted)' }}>
                      {(25400 / activeEncoderXdpi).toFixed(2)} µm/tick
                    </span>
                  </div>
                  <div className={`grid gap-1 ${xdpiOptions.length >= 4 ? 'grid-cols-4' : 'grid-cols-3'}`}>
                    {xdpiOptions.map((dpi) => {
                      const active = activeEncoderXdpi === dpi;
                      return (
                        <button
                          key={dpi}
                          type="button"
                          onClick={() => onChangeControls({ encoderXdpi: dpi })}
                          className="py-1 rounded-md font-mono text-[11px] font-semibold border transition"
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--accent-soft)',
                                  borderColor: 'var(--accent)',
                                  color: 'var(--accent)',
                                }
                              : {
                                  backgroundColor: 'var(--surface-subtle)',
                                  borderColor: 'var(--line)',
                                  color: 'var(--muted)',
                                }
                          }
                        >
                          {dpi}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {rows > 1 && (
                  <>
                    <SliderRow
                      label={zh ? '机台安装偏航角' : 'Mounting Head Yaw'}
                      symbol="θ_yaw"
                      value={headYawDeg}
                      min={0}
                      max={0.3}
                      step={0.005}
                      unit="°"
                      precision={3}
                      highlight={
                        headYawDeg > 0.005
                          ? zh
                            ? `Y 向奇偶劈裂 ${scale4.oddEvenPitchPairUm[0].toFixed(1)}/${scale4.oddEvenPitchPairUm[1].toFixed(1)} µm`
                            : `Y split ${scale4.oddEvenPitchPairUm[0].toFixed(1)}/${scale4.oddEvenPitchPairUm[1].toFixed(1)} µm`
                          : undefined
                      }
                      highlightTone="sand"
                      onChange={(v) => onChangeControls({ headYawDeg: v })}
                    />
                    <SliderRow
                      label={zh ? '编码器排间 X 延时' : 'Encoder Row X Delay'}
                      symbol="Δx_row"
                      value={rowTimingTrimUm}
                      min={-20}
                      max={20}
                      step={0.5}
                      unit="µm"
                      precision={1}
                      onChange={(v) => onChangeControls({ rowTimingTrimUm: v })}
                    />
                    <SliderRow
                      label={zh ? '后排驱动孔速差' : 'Row 1/0 Velocity Δv'}
                      symbol="Δv_row"
                      value={interRowVelPct}
                      min={-10}
                      max={10}
                      step={0.5}
                      unit="%"
                      precision={1}
                      onChange={(v) => onChangeControls({ interRowVelocityDeltaPct: v })}
                    />
                  </>
                )}

                <SliderRow
                  label={zh ? '基底宏观翘曲弓高' : 'Wafer Bow Amplitude'}
                  symbol="ΔH_bow"
                  value={controls.waferBowUm}
                  min={0}
                  max={150}
                  step={5}
                  unit="µm"
                  precision={0}
                  onChange={(v) => onChangeControls({ waferBowUm: v })}
                />

                {(
                  [
                    {
                      key: 'abcPhaseCompensation' as const,
                      checked: controls.abcPhaseCompensation ?? true,
                      label: zh ? 'ABC 三相斜率与排间锁相补偿' : 'ABC Phase & Row Sync Comp',
                    },
                    {
                      key: 'phaseIsolatedFiring' as const,
                      checked: controls.phaseIsolatedFiring,
                      label: zh ? 'TDM 同排相位隔离 Firing' : 'TDM Phase-Isolated Firing',
                    },
                    {
                      key: 'ballisticFeedforward' as const,
                      checked: controls.ballisticFeedforward,
                      label: zh ? '双向扫描弹道前馈补偿' : 'Bidirectional Ballistic FF',
                    },
                    {
                      key: 'vaporShieldingEnabled' as const,
                      checked: controls.vaporShieldingEnabled ?? true,
                      label: zh ? '密阵单体蒸汽屏蔽抑挥发' : 'Dense-Array Vapor Shielding',
                    },
                    {
                      key: 'injectFaultNozzles' as const,
                      checked: controls.injectFaultNozzles,
                      label: zh
                        ? `注入 ~2% 弱/死孔缺陷 (${scale2.deadNozzleCount}死/${scale2.weakNozzleCount}弱)`
                        : `Inject ~2% Fault Nozzles (${scale2.deadNozzleCount}D/${scale2.weakNozzleCount}W)`,
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="ojt-subcard flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer"
                  >
                    <span className="text-[11px] font-medium" style={{ color: 'var(--ink)' }}>
                      {item.label}
                    </span>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => onChangeControls({ [item.key]: e.target.checked })}
                      className="h-3.5 w-3.5 rounded cursor-pointer"
                      style={{ accentColor: 'var(--accent)' }}
                    />
                  </label>
                ))}
              </div>
            )}
          </section>

          {/* Accordion 4: Real Dot-Matrix Inverse Metrology */}
          <section data-drawer-section="metrology" className="ojt-card overflow-hidden">
            {renderAccordionHeader(
              'metrology',
              Crosshair,
              zh ? '4. 真实点阵逆向标定与共聚焦' : '4. Dot-Matrix Inverse Metrology',
              metrology.alignmentGrade.replaceAll('_', ' '),
              metroWarn
            )}
            {openAccordions.metrology && (
              <div className="px-3 pb-3 pt-1 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
                {/* Explicit Domain 07 Identifiability Status */}
                <div className={`rounded-lg border p-2.5 space-y-1 ${idInfo.pill}`}>
                  <div className="flex items-center justify-between gap-2 font-semibold text-[11px]">
                    <span>{idInfo.label}</span>
                    <span className="font-mono text-[10px]">
                      N={metrology.sampleDotCount}
                    </span>
                  </div>
                  <p className="text-[10.5px] leading-snug opacity-95">{idInfo.desc}</p>
                </div>

                <div className="ojt-subcard p-2 space-y-1 font-mono ojt-tabular text-[10.5px]">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--muted)' }}>
                      {zh ? '→ 机台 Δθ_z 调平量:' : '→ Stage Δθ_z:'}
                    </span>
                    <strong>
                      {metrology.recommendedThetaZAdjustArcsec >= 0 ? '+' : ''}
                      {metrology.recommendedThetaZAdjustArcsec.toFixed(0)}″
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--muted)' }}>
                      {zh ? '→ 编码器延时 Δx_row:' : '→ Encoder Δx_row:'}
                    </span>
                    <strong>
                      {metrology.recommendedRowDelayTrimUm >= 0 ? '+' : ''}
                      {metrology.recommendedRowDelayTrimUm.toFixed(2)} µm
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--muted)' }}>
                      {zh ? '→ 后排电压修调 ΔV_row1:' : '→ Row-1 Trim ΔV:'}
                    </span>
                    <strong>
                      {metrology.recommendedRow1VoltageTrimDeltaV >= 0 ? '+' : ''}
                      {metrology.recommendedRow1VoltageTrimDeltaV.toFixed(2)} V
                    </strong>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!needsClosedLoopCalibration}
                  onClick={handleApplyInverseCalibration}
                  className="w-full ojt-btn ojt-btn-primary justify-center !py-1.5 !text-[11px] disabled:opacity-45"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {needsClosedLoopCalibration
                      ? zh
                        ? '一键执行机台 + 编码器 + 喷头闭环配平'
                        : 'Apply Closed-Loop Calibration Fix'
                      : zh
                        ? '七域物理准直已锁定'
                        : 'All 7 Domains Calibrated'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onOpenConfocalModal}
                  className="w-full ojt-btn justify-center !py-1.5 !text-[11px]"
                >
                  <Microscope className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>
                    {zh ? '打开共聚焦/显微镜实测逆向处方单' : 'Open Confocal Measured Inverter'}
                  </span>
                </button>
              </div>
            )}
          </section>

          {/* Accordion 5: Clean-Room Statement & Schema JSON I/O */}
          <section data-drawer-section="compliance" className="ojt-card overflow-hidden">
            {renderAccordionHeader(
              'compliance',
              ShieldCheck,
              zh ? '5. 开源合规与 Schema JSON 导入导出' : '5. Clean-Room & Schema JSON I/O',
              'MIT · JSON',
              false
            )}
            {openAccordions.compliance && (
              <div className="px-3 pb-3 pt-1 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
                <div
                  className="rounded-lg border p-2.5 space-y-1 text-[11px]"
                  style={{
                    backgroundColor: 'var(--sage-soft)',
                    borderColor: 'var(--sage-border)',
                  }}
                >
                  <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--sage)' }}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>
                      {zh ? 'Clean-Room 零机台指纹与 MIT 开源边界' : 'Zero-NDA Clean-Room MIT Statement'}
                    </span>
                  </div>
                  <p className="leading-snug" style={{ color: 'var(--ink)' }}>
                    {zh
                      ? '100% 浏览器内存降阶解算 (ROM_ANALYTICAL_SI)，零外部网络请求、零商业厂商专有寄存器或保密协议字段；预设严格溯源公开学术文献。'
                      : '100% client-side reduced-order solver (ROM_ANALYTICAL_SI) with zero telemetry and zero proprietary vendor fields.'}
                  </p>
                </div>

                <div className="ojt-subcard p-2 space-y-1 text-[10.5px]">
                  <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--ink)' }}>
                    <BookOpen className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                    <span>{zh ? '预设文献溯源' : 'Preset Provenance'}</span>
                  </div>
                  <div className="font-mono text-[10px] break-words" style={{ color: 'var(--accent)' }}>
                    {preset.preset_id}: {preset.reference_source ?? 'Local custom JSON'}
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
                    Bogy &amp; Talke (1984) · Eggers (1997) · Derby (2010) · Wijshoff (2010) · Voit et al. (2011) · Lohse (2022)
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportActivePreset}
                    className="ojt-btn !px-2 !py-1.5 !text-[10.5px]"
                  >
                    <Download className="h-3 w-3" />
                    <span>{zh ? '导出预设 JSON' : 'Export Preset'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJettingJob}
                    className="ojt-btn ojt-btn-primary !px-2 !py-1.5 !text-[10.5px]"
                  >
                    <Download className="h-3 w-3" />
                    <span>
                      {zh ? `导出工单 (${scale4.dots.length})` : `Export Job (${scale4.dots.length})`}
                    </span>
                  </button>
                </div>

                <div className="ojt-subcard p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold inline-flex items-center gap-1 text-[11px]">
                      <FileJson className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                      <span>{zh ? '导入 Preset / Job JSON' : 'Import Preset / Job JSON'}</span>
                    </span>
                    <label className="ojt-btn !px-2 !py-1 !text-[10.5px] cursor-pointer">
                      <Upload className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                      <span>{zh ? '选文件' : 'Browse'}</span>
                      <input
                        type="file"
                        accept=".json,application/json"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={3}
                    value={pasteJson}
                    onChange={(e) => setPasteJson(e.target.value)}
                    placeholder={
                      zh
                        ? '粘贴符合 printhead_preset.schema.json 或 jetting_job.schema.json 的 JSON...'
                        : 'Paste printhead_preset or jetting_job JSON...'
                    }
                    className="w-full rounded-md border p-2 font-mono text-[10.5px] focus:outline-none"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line-strong)',
                      color: 'var(--ink)',
                    }}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!pasteJson.trim()}
                      onClick={() => processImportContent('pasted_config.json', pasteJson)}
                      className="ojt-btn !px-2.5 !py-1 !text-[10.5px] disabled:opacity-40"
                    >
                      {zh ? '校验并载入 JSON' : 'Validate & Load'}
                    </button>
                  </div>
                </div>

                {ioStatus && (
                  <div
                    className={`rounded-lg border p-2.5 flex items-start gap-2 text-[10.5px] ${
                      ioStatus.ok ? 'ojt-pill-sage' : 'ojt-pill-alert'
                    }`}
                  >
                    {ioStatus.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <div>{ioStatus.text}</div>
                      {ioStatus.warnings?.map((w, i) => (
                        <div key={i} className="opacity-90">
                          {w}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Attribution & External Links Footer (moved from main page footer for one-screen workspace) */}
        <footer
          className="shrink-0 border-t px-4 py-2.5 text-[11px] flex flex-wrap items-center justify-between gap-2"
          style={{
            borderColor: 'var(--line)',
            backgroundColor: 'var(--bg-alt)',
            color: 'var(--muted)',
          }}
        >
          <div className="inline-flex items-center gap-1.5">
            <BrandEmblem size={16} />
            <strong style={{ color: 'var(--ink)' }}>OpenJetTwin</strong>
            <span>·</span>
            <span>
              {zh
                ? '保持好奇，尊重证据。'
                : 'Stay curious. Follow the evidence.'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
            <a
              href="https://climbhilltmr.github.io/inkwave/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              InkWave ↗
            </a>
            <span>·</span>
            <a
              href="https://github.com/ClimbHillTmr/OpenJetTwin"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              OpenJetTwin Contributors (MIT) ↗
            </a>
          </div>
        </footer>
      </aside>
    </div>
  );
};
