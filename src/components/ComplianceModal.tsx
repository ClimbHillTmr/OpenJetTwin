import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  FileJson,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { buildJettingJobExport } from '../domains';
import type { CoupledTwinSnapshot, JettingJob, PrintheadPreset } from '../contracts';
import { validateAndSanitizeImport } from '../utils/complianceGuard';
import type { Language } from '../utils/themeAndI18n';

interface ComplianceModalProps {
  open: boolean;
  initialTab: 'compliance' | 'io';
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onImportPreset: (preset: PrintheadPreset) => void;
  onImportJob: (job: JettingJob) => void;
  onClose: () => void;
}

export const ComplianceModal: React.FC<ComplianceModalProps> = ({
  open,
  initialTab,
  snapshot,
  lang,
  onImportPreset,
  onImportJob,
  onClose,
}) => {
  const [tab, setTab] = useState<'compliance' | 'io'>(initialTab);
  const [pasteJson, setPasteJson] = useState('');
  const [statusMsg, setStatusMsg] = useState<{
    ok: boolean;
    text: string;
    warnings?: string[];
  } | null>(null);
  const zh = lang === 'zh';

  React.useEffect(() => {
    setTab(initialTab);
    setStatusMsg(null);
  }, [initialTab, open]);

  if (!open) return null;

  const downloadJson = (filename: string, obj: unknown) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg({
      ok: true,
      text: zh
        ? `已导出 ${filename}（符合 OpenJetTwin 公开 JSON Schema）。`
        : `Exported ${filename} (valid OpenJetTwin JSON Schema).`,
    });
  };

  const handleExportActivePreset = () => {
    const exported: PrintheadPreset = {
      ...snapshot.preset,
      fluid: {
        ...snapshot.preset.fluid,
        viscosity_mpa_s: snapshot.controls.viscosityMpaS,
        surface_tension_mn_m: snapshot.controls.surfaceTensionMnM,
        meniscus_pressure_mbar: snapshot.controls.meniscusPressureMbar,
        contact_angle_deg: snapshot.controls.contactAngleDeg,
      },
      waveform: {
        ...snapshot.preset.waveform,
        drive_voltage_v: snapshot.controls.driveVoltageV,
        pulse_width_ns: snapshot.controls.pulseWidthNs,
        subpulse_period_ns: snapshot.controls.subpulsePeriodNs,
        default_dpd: snapshot.controls.dpd,
        bpp_mode: snapshot.controls.bppMode,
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
      setStatusMsg({
        ok: false,
        text: res.check.errors.join(' '),
        warnings: res.check.warnings,
      });
      return;
    }
    if (res.preset) {
      onImportPreset(res.preset);
      setStatusMsg({
        ok: true,
        text: zh
          ? `成功导入预设 "${res.preset.name}" (${res.preset.preset_id})。`
          : `Imported preset "${res.preset.name}" (${res.preset.preset_id}).`,
        warnings: res.check.warnings,
      });
    } else if (res.job) {
      onImportJob(res.job);
      setStatusMsg({
        ok: true,
        text: zh
          ? `成功导入多趟喷印工单 "${res.job.job_id}"（共 ${res.job.passes.length} 趟）。`
          : `Imported multi-pass job "${res.job.job_id}" (${res.job.passes.length} passes).`,
        warnings: res.check.warnings,
      });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      processImportContent(file.name, String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm p-3 sm:p-6"
      style={{ backgroundColor: 'var(--backdrop-bg)' }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="ojt-scroll max-w-3xl w-full max-h-[90vh] overflow-y-auto rounded-xl border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line-strong)',
          boxShadow: 'var(--shadow-dialog)',
          color: 'var(--ink)',
        }}
      >
        <div
          className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b px-6 py-3.5 backdrop-blur-md"
          style={{
            backgroundColor: 'var(--header-bg)',
            borderColor: 'var(--line)',
          }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('compliance')}
              className={`ojt-btn ${tab === 'compliance' ? 'ojt-btn-primary' : ''}`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{zh ? 'Clean-Room 开源边界声明' : 'Clean-Room & Safety Boundary'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('io')}
              className={`ojt-btn ${tab === 'io' ? 'ojt-btn-primary' : ''}`}
            >
              <FileJson className="h-3.5 w-3.5" />
              <span>{zh ? 'Schema JSON 导入 / 导出' : 'Schema JSON Import / Export'}</span>
            </button>
          </div>
          <button type="button" onClick={onClose} className="ojt-btn !p-1.5" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {tab === 'compliance' ? (
          <div
            className="p-6 space-y-4 text-xs leading-relaxed"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <div
              className="rounded-xl border p-4 space-y-2"
              style={{
                backgroundColor: 'var(--sage-soft)',
                borderColor: 'var(--sage-border)',
              }}
            >
              <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--sage)' }}>
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {zh
                    ? 'Clean-Room 开源与零设备指纹声明 (Vendor-Agnostic & Zero-NDA)'
                    : 'Clean-Room Open-Source & Zero-NDA Guarantee'}
                </span>
              </div>
              <p style={{ color: 'var(--ink)' }}>
                {zh
                  ? 'OpenJetTwin 采用 MIT 开源许可，仅实现公开同行评审教科书与学术文献中的通用物理范式（通用 400 NPI 共享壁、600 NPI 薄膜微循环与 300 NPI 单端供液原型），不含任何商业厂商私有协议、加密波形二进制、硬件寄存器位流或特定实验室机台标定指纹。'
                  : 'MIT-licensed clean-room implementation of published peer-reviewed physical paradigms (generic 400 NPI shared-wall, 600 NPI recirculating MEMS, and 300 NPI end-fed prototypes). Contains zero proprietary vendor protocols, encrypted waveforms, or private rig fingerprints.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="ojt-subcard p-3.5 space-y-1.5">
                <div className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '七域正交物理仿真边界' : 'Seven-Domain Physics Boundary'}
                </div>
                <p>
                  {zh
                    ? '本平台专注于正向多尺度物理响应（声腔合滴、歧管压降、独立基底超铺展成膜与三维气动弹道）与正交几何计量，仅通过公开 JSON Schema 对接外部排程。'
                    : 'Strictly scoped to seven-domain forward multi-scale physics, independent substrate wetting, and dot-matrix metrology via open JSON Schemas.'}
                </p>
              </div>

              <div className="ojt-subcard p-3.5 space-y-1.5">
                <div className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '纯客户端解算与科学诚实标注' : 'Client-Side Execution & Epistemic Honesty'}
                </div>
                <p>
                  {zh
                    ? '100% 纯浏览器内存实时解算（零外部 CDN、零网络遥测上传）；所有解析降阶模型输出显式标注为 ROM_ANALYTICAL_SI，不等同于特定真机的实测天平标定表。'
                    : '100% client-side execution with zero network telemetry; analytical reduced-order outputs are explicitly labeled ROM_ANALYTICAL_SI.'}
                </p>
              </div>
            </div>

            <div className="ojt-subcard p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--ink)' }}>
                <BookOpen className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>{zh ? '当前预设文献溯源 & 公开学术基线' : 'Active Preset Provenance & Open Literature'}</span>
              </div>
              <div
                className="rounded border px-3 py-2 text-[11px] font-mono"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--line)',
                  color: 'var(--accent)',
                }}
              >
                {snapshot.preset.preset_id}: {snapshot.preset.reference_source ?? 'Local custom JSON'}
              </div>
              <ul className="list-disc pl-5 text-[11px] space-y-1" style={{ color: 'var(--muted)' }}>
                <li>Bogy &amp; Talke (1984), <em>IBM J. Res. Dev.</em> 28(3): 314–321</li>
                <li>Eggers (1997), <em>Rev. Mod. Phys.</em> 69(3): 865–929</li>
                <li>Derby (2010), <em>Annu. Rev. Mater. Res.</em> 40: 395–414</li>
                <li>Wijshoff (2010), <em>Phys. Rep.</em> 491(4–5): 77–177</li>
                <li>Voit et al. (2011), <em>Macromol. Mater. Eng.</em>; Lohse (2022), <em>Annu. Rev. Fluid Mech.</em> 54: 349–382</li>
              </ul>
            </div>
          </div>
        ) : (
          <div className="p-6 space-y-4 text-xs">
            <div className="ojt-subcard p-4 space-y-3">
              <div className="font-semibold" style={{ color: 'var(--ink)' }}>
                {zh
                  ? '1. 导出当前参数化喷头预设与多趟喷印工单 (OpenJetTwin Schema)'
                  : '1. Export Active Printhead Preset & Multi-Pass Jetting Job JSON'}
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleExportActivePreset}
                  className="ojt-btn ojt-btn-primary !px-3.5 !py-2"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{zh ? '导出当前喷头+流体预设 JSON' : 'Export Printhead Preset JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJettingJob}
                  className="ojt-btn !px-3.5 !py-2"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {zh
                      ? `导出当前多趟工单 JSON (${snapshot.scale4.dots.length} 点)`
                      : `Export Multi-Pass Job JSON (${snapshot.scale4.dots.length} dots)`}
                  </span>
                </button>
              </div>
            </div>

            <div className="ojt-subcard p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh
                    ? '2. 本地导入 JSON（内置受控二进制与私有字段防火墙校验）'
                    : '2. Import Local JSON (Clean-Room Schema & Firewall Validated)'}
                </span>
                <label className="ojt-btn cursor-pointer">
                  <Upload className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{zh ? '选择 .json 文件' : 'Choose .json file'}</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <textarea
                rows={5}
                value={pasteJson}
                onChange={(e) => setPasteJson(e.target.value)}
                placeholder={
                  zh
                    ? '亦可直接粘贴符合 printhead_preset.schema.json 或 jetting_job.schema.json 的 JSON...'
                    : 'Or paste JSON conforming to printhead_preset.schema.json or jetting_job.schema.json...'
                }
                className="w-full rounded-lg border p-2.5 font-mono text-[11px] focus:outline-none"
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
                  className="ojt-btn disabled:opacity-40"
                >
                  {zh ? '校验并载入 JSON' : 'Validate & Load JSON'}
                </button>
              </div>
            </div>

            {statusMsg && (
              <div
                className={`rounded-lg border p-3.5 flex items-start gap-2.5 ${
                  statusMsg.ok ? 'ojt-pill-sage' : 'ojt-pill-alert'
                }`}
              >
                {statusMsg.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <div>{statusMsg.text}</div>
                  {statusMsg.warnings?.map((w, idx) => (
                    <div key={idx} className="text-[11px] opacity-90">
                      {w}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
