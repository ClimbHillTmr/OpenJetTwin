import React from 'react';
import { Cpu } from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  RowActuationMode,
  TwinControlState,
} from '../../contracts';
import type { Language } from '../../utils/themeAndI18n';
import { SliderRow } from './SliderRow';

interface TriggerPlannerPanelProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onChange: (patch: Partial<TwinControlState>) => void;
}

export const TriggerPlannerPanel: React.FC<TriggerPlannerPanelProps> = ({
  snapshot,
  lang,
  onChange,
}) => {
  const { preset, controls, scale2, scale4, envelope } = snapshot;
  const zh = lang === 'zh';

  const rows = Math.max(1, preset.geometry.rows);
  const rowMode: RowActuationMode = controls.rowMode ?? 'dual_row';
  const singleRowMode = rows > 1 && rowMode === 'single_row_collinear';
  const headYawDeg = controls.headYawDeg ?? 0;
  const rowTimingTrimUm = controls.rowTimingTrimUm ?? 0;
  const interRowVelPct = controls.interRowVelocityDeltaPct ?? 0;

  let yawHighlight: string | undefined;
  let yawTone: 'alert' | 'sage' | 'sand' = 'sand';
  if (rows > 1 && headYawDeg > 0.005) {
    if (singleRowMode) {
      yawTone = 'sage';
      yawHighlight = zh
        ? `单排共线已根治奇偶行距劈裂 (${scale4.oddEvenPitchPairUm[0].toFixed(1)}/${scale4.oddEvenPitchPairUm[1].toFixed(1)} µm 均匀)`
        : `Single-row collinear eliminates Y-splitting (${scale4.oddEvenPitchPairUm[0].toFixed(1)} µm uniform)`;
    } else if (scale4.interRowCoalescenceRisk) {
      yawTone = 'alert';
      yawHighlight = zh
        ? `奇偶劈裂 ${scale4.oddEvenPitchPairUm[0].toFixed(1)}/${scale4.oddEvenPitchPairUm[1].toFixed(1)} µm < 2R (${(2 * scale4.footprintRadiusUm).toFixed(1)} µm)：窄对提前并滴成双线!`
        : `Odd/even split ${scale4.oddEvenPitchPairUm[0].toFixed(1)}/${scale4.oddEvenPitchPairUm[1].toFixed(1)} µm < 2R: twin-line merging!`;
    } else {
      yawTone = 'sand';
      yawHighlight = zh
        ? `Y 向奇偶劈裂 ${scale4.oddEvenPitchPairUm[0].toFixed(1)} / ${scale4.oddEvenPitchPairUm[1].toFixed(1)} µm (Δy=${scale4.yawYsplitUm.toFixed(1)} µm，X 延时不可消除)`
        : `Y-pitch splits to ${scale4.oddEvenPitchPairUm[0].toFixed(1)} / ${scale4.oddEvenPitchPairUm[1].toFixed(1)} µm (unfixable by X-delay)`;
    }
  }

  const toggleItems = [
    {
      key: 'abcPhaseCompensation' as const,
      title: zh ? 'ABC 三相斜率与双排编码器锁相' : 'ABC Phase & Encoder Row Lock',
      desc: zh
        ? `补偿排内 ${preset.geometry.shared_wall_phases} 相时分阶梯与双排 L_row=${scale2.rowOffsetMm.toFixed(2)}mm 基准延时`
        : `Compensates ${preset.geometry.shared_wall_phases}-phase triad slant & L_row=${scale2.rowOffsetMm.toFixed(2)}mm delay`,
      checked: controls.abcPhaseCompensation ?? true,
    },
    {
      key: 'phaseIsolatedFiring' as const,
      title: zh ? '同排相位隔离 (Δk=±2)' : 'Phase-Isolated Firing (Δk=±2)',
      desc: zh
        ? `物理共壁仅存在于同排相邻通道 (${scale2.intraRowPitchUm.toFixed(1)} µm)`
        : `Shared PZT walls exist only within same row (${scale2.intraRowPitchUm.toFixed(1)} µm, Δk=±2)`,
      checked: controls.phaseIsolatedFiring,
    },
    {
      key: 'moireFreeStepping' as const,
      title: zh ? '准周期亚像素去莫尔' : 'Quasi-Periodic Anti-Moiré',
      desc: zh
        ? '黄金比例亚像素 Y 向错位，抑制喷孔与编码器栅格拍频条纹'
        : 'Golden-ratio sub-pixel Y interleaving suppressing nozzle-grid beat stripes',
      checked: controls.moireFreeStepping,
    },
    {
      key: 'ballisticFeedforward' as const,
      title: zh ? '双向扫描飞行弹道前馈' : 'Bidirectional Ballistic FF',
      desc: zh ? '抵消飞行耗时与库埃特风偏正反扫拉链差' : 'Cancels flight time & Couette shear zipper lag',
      checked: controls.ballisticFeedforward,
    },
    {
      key: 'injectFaultNozzles' as const,
      title: zh ? '注入 ~2% 弱孔 / 死孔掩膜' : 'Inject ~2% Weak/Dead Nozzles',
      desc: zh ? '模拟喷孔局部掉速与缺行断线缺陷' : 'Simulates clogged misfires & weak velocity nozzles',
      checked: controls.injectFaultNozzles,
    },
  ];

  return (
    <section className="ojt-card ojt-dock-accent-sand p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--sand)' }}>
          <Cpu className="h-3.5 w-3.5" />
          <span>{zh ? '05 / 触发同步与双排规划域' : '05 / Trigger & Swath Planner'}</span>
        </div>
        <span className="font-mono ojt-tabular text-[10px]" style={{ color: 'var(--muted)' }}>
          {envelope.actual_req_freq_khz.toFixed(1)}/{envelope.max_line_freq_khz.toFixed(1)}kHz
        </span>
      </div>

      {rows > 1 && (
        <div className="ojt-subcard p-2.5 space-y-2.5">
          <div>
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="font-medium" style={{ color: 'var(--ink)' }}>
                {zh ? '喷排编译模式 (Planner 域)' : 'Row Compilation Mode'}
              </span>
              <span className="font-mono ojt-tabular text-[10px]" style={{ color: 'var(--muted)' }}>
                {singleRowMode
                  ? `${scale4.passCount} passes · Δt_row=0ms`
                  : `${scale4.passCount} passes · Δt_row=${scale2.interRowArrivalLagMs.toFixed(0)}ms`}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onChange({ rowMode: 'dual_row' })}
                className="rounded-md px-2 py-1.5 text-[10.5px] font-medium border transition text-center"
                style={
                  !singleRowMode
                    ? {
                        backgroundColor: 'var(--accent-soft)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent)',
                      }
                    : {
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--line)',
                        color: 'var(--muted)',
                      }
                }
              >
                {zh
                  ? `双排交错 ${preset.geometry.native_npi}NPI (1×趟)`
                  : `Dual-Row ${preset.geometry.native_npi}NPI`}
              </button>
              <button
                type="button"
                onClick={() => onChange({ rowMode: 'single_row_collinear' })}
                className="rounded-md px-2 py-1.5 text-[10.5px] font-medium border transition text-center"
                style={
                  singleRowMode
                    ? {
                        backgroundColor: 'var(--sage-soft)',
                        borderColor: 'var(--sage)',
                        color: 'var(--sage)',
                      }
                    : {
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--line)',
                        color: 'var(--muted)',
                      }
                }
              >
                {zh
                  ? `单排共线 ${Math.round(preset.geometry.native_npi / rows)}NPI (2×趟)`
                  : `Single-Row ${Math.round(preset.geometry.native_npi / rows)}NPI (2×)`}
              </button>
            </div>
          </div>

          <SliderRow
            label={zh ? '机台安装偏航角' : 'Stage Head Yaw'}
            symbol="θ_yaw"
            value={headYawDeg}
            min={0}
            max={0.3}
            step={0.005}
            unit="deg"
            precision={3}
            highlight={yawHighlight}
            highlightTone={yawTone}
            onChange={(v) => onChange({ headYawDeg: v })}
          />

          <SliderRow
            label={zh ? '编码器双排 X 触发延时' : 'Encoder Row X Delay'}
            symbol="Δx_row"
            value={rowTimingTrimUm}
            min={-20}
            max={20}
            step={0.5}
            unit="µm"
            precision={1}
            highlight={
              !singleRowMode && headYawDeg > 0.02 && Math.abs(rowTimingTrimUm) > 0.5
                ? zh
                  ? `正交铁律：X 触发延时仅移扫描向，Y 向 ${scale4.oddEvenPitchPairUm[0].toFixed(1)}/${scale4.oddEvenPitchPairUm[1].toFixed(1)} µm 劈裂不变`
                  : `Orthogonal Law: X-delay shifts only X; Y-split is unchanged`
                : undefined
            }
            highlightTone="sand"
            onChange={(v) => onChange({ rowTimingTrimUm: v })}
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
            highlight={
              !singleRowMode && Math.abs(interRowVelPct) > 0.5
                ? zh
                  ? `诱导双向反相梳差 ±${(scale4.interRowVelocityCombUm * 0.5).toFixed(1)} µm (随 H₀ 放大)`
                  : `Induces ±${(scale4.interRowVelocityCombUm * 0.5).toFixed(1)} µm bidirectional comb`
                : undefined
            }
            highlightTone="sand"
            onChange={(v) => onChange({ interRowVelocityDeltaPct: v })}
          />
        </div>
      )}

      {toggleItems.map((item) => (
        <label
          key={item.key}
          className="ojt-subcard flex items-start justify-between gap-2 p-2 cursor-pointer transition hover:opacity-95"
        >
          <div>
            <div className="font-medium" style={{ color: 'var(--ink)' }}>
              {item.title}
            </div>
            <div className="text-[10.5px] leading-snug" style={{ color: 'var(--muted)' }}>
              {item.desc}
            </div>
          </div>
          <input
            type="checkbox"
            checked={item.checked}
            onChange={(e) => onChange({ [item.key]: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded cursor-pointer"
            style={{ accentColor: 'var(--accent)' }}
          />
        </label>
      ))}
    </section>
  );
};
