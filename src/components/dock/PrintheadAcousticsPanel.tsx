import React from 'react';
import { Zap } from 'lucide-react';
import type { BppMode, CoupledTwinSnapshot, DpdLevel, TwinControlState } from '../../contracts';
import { maxDpdForBpp } from '../../domains';
import type { Language } from '../../utils/themeAndI18n';
import { SliderRow } from './SliderRow';

export interface PrintheadAcousticsPanelProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onChange: (patch: Partial<TwinControlState>) => void;
}

const DPD_LEVELS: readonly DpdLevel[] = [1, 2, 3, 4, 5, 6];
const BPP_MODES: readonly BppMode[] = [1, 2, 4];

const INACTIVE_STYLE = { backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--line)', color: 'var(--muted)' };
const ACCENT_STYLE = { backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--accent)' };
const SAND_STYLE = { backgroundColor: 'var(--sand-soft)', borderColor: 'var(--sand)', color: 'var(--sand)' };

export const PrintheadAcousticsPanel: React.FC<PrintheadAcousticsPanelProps> = ({ snapshot, lang, onChange }) => {
  const { preset, controls, scale1 } = snapshot;
  const isZh = lang === 'zh';

  const minV = Number(Math.min(12.5, preset.limits.voltage_range_v[0] - 0.8).toFixed(2));
  const maxV = Math.max(32, preset.limits.voltage_range_v[1]);
  const minPw = Math.min(140, preset.limits.pulse_width_range_ns?.[0] ?? 140);
  const maxPw = Math.max(450, preset.limits.pulse_width_range_ns?.[1] ?? 450);
  const maxAllowedDpd = maxDpdForBpp(
    controls.bppMode,
    controls.bppMode === 4 && preset.waveform.bpp_mode === 4
      ? preset.waveform.palette_dpd
      : undefined
  );

  let voltageHighlight: string | undefined;
  if (scale1.voltageClamped) {
    voltageHighlight = isZh
      ? `电压超出安全窗，已钳位至 ${scale1.effectiveDriveVoltageV.toFixed(1)} V`
      : `Drive voltage clamped to safe range (${scale1.effectiveDriveVoltageV.toFixed(1)} V)`;
  } else if (scale1.thresholdJitterCvPct > 6.0) {
    voltageHighlight = isZh
      ? `近阈值区体积抖动 CV=${scale1.thresholdJitterCvPct.toFixed(1)}%`
      : `Near-threshold volume jitter CV=${scale1.thresholdJitterCvPct.toFixed(1)}%`;
  } else if (controls.driveVoltageV <= preset.waveform.threshold_voltage_v + 0.5) {
    voltageHighlight = isZh
      ? `接近阈值电压 V_th = ${preset.waveform.threshold_voltage_v} V`
      : `Near threshold V_th = ${preset.waveform.threshold_voltage_v} V`;
  }

  const isVoltageAlert = scale1.voltageClamped || scale1.thresholdJitterCvPct > 6.0;

  return (
    <section className="ojt-card ojt-dock-accent-teal p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--accent)' }}>
          <Zap className="h-3.5 w-3.5" />
          <span>{isZh ? '01 / 喷头声腔与灰阶域' : '01 / Printhead Acoustics'}</span>
        </div>
        <button
          type="button"
          onClick={() => onChange({ pulseWidthNs: Math.round(scale1.acousticTransitNs) })}
          className="ojt-pill-accent px-1.5 py-0.5 text-[10px] font-mono transition hover:opacity-85"
          title="t_ac = L_cav / c_eff"
        >
          t_ac={scale1.acousticTransitNs.toFixed(0)}ns
        </button>
      </div>

      <SliderRow
        label={isZh ? '驱动电压' : 'Drive Voltage'}
        symbol="V"
        value={controls.driveVoltageV}
        min={minV}
        max={maxV}
        step={0.1}
        unit="V"
        precision={2}
        highlight={voltageHighlight}
        onChange={(next) => onChange({ driveVoltageV: next })}
      />

      <div
        className="flex items-center justify-between text-[10.5px] font-mono ojt-tabular px-2 py-1 rounded border"
        style={INACTIVE_STYLE}
      >
        <span>
          V_eff={scale1.effectiveDriveVoltageV.toFixed(2)}V
          {preset.waveform.dac_step_mv ? ` (${preset.waveform.dac_step_mv.toFixed(0)}mV)` : ''}
        </span>
        <span style={{ color: isVoltageAlert ? 'var(--alert)' : 'var(--muted)' }}>
          CV={scale1.thresholdJitterCvPct.toFixed(1)}%
        </span>
      </div>

      <SliderRow
        label={isZh ? '主脉冲宽度' : 'Pulse Width'}
        symbol="t_p"
        value={controls.pulseWidthNs}
        min={minPw}
        max={maxPw}
        step={5}
        unit="ns"
        precision={0}
        onChange={(next) => onChange({ pulseWidthNs: next })}
      />

      <SliderRow
        label={isZh ? '子脉冲周期' : 'Sub-Pulse Period'}
        symbol="Δt_sub"
        value={controls.subpulsePeriodNs}
        min={280}
        max={960}
        step={10}
        unit="ns"
        precision={0}
        onChange={(next) => onChange({ subpulsePeriodNs: next })}
      />

      <div className="space-y-2 pt-1">
        <div>
          <div className="flex items-center justify-between text-[11px] mb-1" style={{ color: 'var(--muted)' }}>
            <span>{isZh ? '串滴脉冲数 (dpd)' : 'Pulses / Drop (dpd)'}</span>
            {scale1.tailBrakingFactor > 0 && (
              <span className="font-mono text-[10px]" style={{ color: 'var(--accent)' }}>
                {isZh
                  ? `主动尾制动 ${(scale1.tailBrakingFactor * 100).toFixed(0)}%`
                  : `Tail Brake ${(scale1.tailBrakingFactor * 100).toFixed(0)}%`}
              </span>
            )}
          </div>
          <div className="grid grid-cols-6 gap-1">
            {DPD_LEVELS.map((level) => {
              const isDisabled = level > maxAllowedDpd;
              return (
                <button
                  key={level}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => !isDisabled && onChange({ dpd: level, strategy: 'custom' })}
                  className={`py-1 rounded-md font-mono text-xs font-semibold border transition ${
                    isDisabled ? 'opacity-35 cursor-not-allowed' : ''
                  }`}
                  style={controls.dpd === level ? ACCENT_STYLE : INACTIVE_STYLE}
                >
                  {level}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="text-[11px] mb-1" style={{ color: 'var(--muted)' }}>
            {isZh ? '数据位深 (bpp)' : 'Bit Depth (bpp)'}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {BPP_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() =>
                  onChange({
                    bppMode: mode,
                    dpd: Math.min(controls.dpd, maxDpdForBpp(mode)) as DpdLevel,
                  })
                }
                className="py-1 rounded-md font-mono text-xs font-semibold border transition"
                style={controls.bppMode === mode ? (mode === 4 ? SAND_STYLE : ACCENT_STYLE) : INACTIVE_STYLE}
              >
                {mode}b
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
