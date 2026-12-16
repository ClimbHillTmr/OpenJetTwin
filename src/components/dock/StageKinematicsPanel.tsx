import React from 'react';
import { Gauge } from 'lucide-react';
import type { CoupledTwinSnapshot, TwinControlState } from '../../contracts';
import type { Language } from '../../utils/themeAndI18n';
import { SliderRow } from './SliderRow';

export interface StageKinematicsPanelProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onChange: (patch: Partial<TwinControlState>) => void;
}

/**
 * Dedicated Motion-Stage Kinematics & Turnaround Ramp Panel.
 * Strictly decoupled from Substrate Material, Wetting, and Wafer Topography.
 */
export const StageKinematicsPanel: React.FC<StageKinematicsPanelProps> = ({
  snapshot,
  lang,
  onChange,
}) => {
  const { controls, stageWindow, envelope } = snapshot;
  const zh = lang === 'zh';
  const stageAccelMmS2 = controls.stageAccelMmS2 ?? 2000;

  return (
    <section className="ojt-card ojt-dock-accent-teal p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--accent)' }}>
          <Gauge className="h-3.5 w-3.5" />
          <span>{zh ? '03 / 运动台轨迹与姿态域' : '03 / Motion Stage'}</span>
        </div>
        <span
          className="font-mono text-[10px] px-1.5 py-0.5 rounded border"
          style={
            stageWindow.isConstantVelocityCleared
              ? {
                  backgroundColor: 'var(--sage-soft)',
                  borderColor: 'var(--sage-border)',
                  color: 'var(--sage)',
                }
              : {
                  backgroundColor: 'var(--alert-soft)',
                  borderColor: 'var(--alert-border)',
                  color: 'var(--alert)',
                }
          }
          title={
            zh
              ? '梯形加减速助跑距离 L_acc = V_scan² / (2·a_stage) 与外围禁喷助跑裕度对比'
              : 'Trapezoidal ramp distance L_acc vs outer keep-out run-up margin'
          }
        >
          L_acc={stageWindow.accelRampDistanceMm.toFixed(2)}mm
        </span>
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
        highlight={
          envelope.is_speed_over_limit
            ? zh
              ? `超出 ${controls.bppMode}bpp / TDM 行频上限 (${envelope.max_scan_speed_mm_s.toFixed(0)} mm/s)`
              : `Exceeds ${controls.bppMode}bpp / TDM ceiling (${envelope.max_scan_speed_mm_s.toFixed(0)} mm/s)`
            : undefined
        }
        onChange={(v) => onChange({ scanSpeedMmS: v })}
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
        highlight={
          !stageWindow.isConstantVelocityCleared
            ? zh
              ? `助跑侵入打印区 ${stageWindow.trajectory.dieRampIntrusionMm.toFixed(2)} mm (L_acc=${stageWindow.accelRampDistanceMm.toFixed(2)} > 裕度 ${stageWindow.availableKeepoutRunupMm.toFixed(2)} mm)!`
              : `Ramp intrudes ${stageWindow.trajectory.dieRampIntrusionMm.toFixed(2)} mm into active die!`
            : zh
              ? `进入打印区前已达 100% 恒速窗 (余量 ${(stageWindow.availableKeepoutRunupMm - stageWindow.accelRampDistanceMm).toFixed(2)} mm)`
              : `Reaches 100% constant V_scan before entering active die`
        }
        highlightTone={stageWindow.isConstantVelocityCleared ? 'sage' : 'alert'}
        onChange={(v) => onChange({ stageAccelMmS2: v })}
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
        onChange={(v) => onChange({ baseStandoffMm: v })}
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
        onChange={(v) => onChange({ dryZoneSpanMm: v })}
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
        onChange={(v) => onChange({ idleLatencyS: v })}
      />
    </section>
  );
};
