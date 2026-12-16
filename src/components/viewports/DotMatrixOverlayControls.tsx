import React from 'react';
import type {
  CoupledTwinSnapshot,
  LandedDropletPoint,
  SubstrateFieldGeometry,
  TwinControlState,
} from '../../contracts';
import {
  getDotMatrixLayoutMetrics,
  PHASE_NAMES,
  type DotMatrixViewMode,
  type LoupeColorBy,
} from './dotMatrixCanvasRenderer';

export function findHoveredLandedDot(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  viewMode: DotMatrixViewMode,
  showStageTrajectory: boolean,
  geom: SubstrateFieldGeometry,
  turnaroundHalfSpanMm: number,
  dots: LandedDropletPoint[]
): LandedDropletPoint | null {
  if (viewMode === 'moire_heatmap') return null;
  const rect = canvas.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  const { worldWindow, padL, padR, padT, padB } = getDotMatrixLayoutMetrics(
    viewMode,
    showStageTrajectory,
    geom,
    turnaroundHalfSpanMm
  );
  if (my < padT || my > rect.height - padB) return null;

  const plotW = rect.width - padL - padR;
  const plotH = rect.height - padT - padB;
  const [xMin, xMax, yMin, yMax] = worldWindow;

  const worldX = xMin + ((mx - padL) / plotW) * (xMax - xMin);
  const worldY = yMax - ((my - padT) / plotH) * (yMax - yMin);

  let best: LandedDropletPoint | null = null;
  let bestDist = viewMode === 'edge_loupe' ? 0.045 : 0.14;
  for (const d of dots) {
    const dist = Math.hypot(d.xMm - worldX, d.yMm - worldY);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

interface DotMatrixOverlayControlsProps {
  snapshot: CoupledTwinSnapshot;
  zh: boolean;
  viewMode: DotMatrixViewMode;
  hoveredDot: LandedDropletPoint | null;
  showIdealGrid: boolean;
  onChangeShowIdealGrid: (next: boolean) => void;
  onSwitchToLoupe: (colorBy?: LoupeColorBy) => void;
  onPatchControls?: (patch: Partial<TwinControlState>) => void;
  onToggleAbcCompensation?: () => void;
}

export const DotMatrixOverlayControls: React.FC<DotMatrixOverlayControlsProps> = ({
  snapshot,
  zh,
  viewMode,
  hoveredDot,
  showIdealGrid,
  onChangeShowIdealGrid,
  onSwitchToLoupe,
  onPatchControls,
  onToggleAbcCompensation,
}) => {
  const { preset, controls, scale4, stageWindow } = snapshot;
  const abcComp = controls.abcPhaseCompensation ?? true;
  const phases = Math.max(1, preset.geometry.shared_wall_phases);
  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';
  const headYawDeg = controls.headYawDeg ?? 0;

  return (
    <>
      {hoveredDot && (
        <div
          className="ojt-hud-glass absolute top-2.5 right-2.5 rounded-lg px-2.5 py-1.5 text-[10px] font-mono ojt-tabular pointer-events-none space-y-0.5"
          style={{ color: 'var(--ink)' }}
        >
          <div className="font-sans font-semibold" style={{ color: 'var(--accent)' }}>
            {hoveredDot.isSatellite
              ? zh
                ? '尾随卫星微滴伪影'
                : 'Trailing Satellite Artifact'
              : hoveredDot.inKeepout
                ? zh
                  ? '外围禁喷框溢胶越界滴'
                  : 'Perimeter Keep-Out Spill'
                : `Noz #${hoveredDot.nozzleIndex} · Row ${hoveredDot.row} · Phase ${
                    PHASE_NAMES[hoveredDot.phase % PHASE_NAMES.length]
                  }`}
          </div>
          <div>
            Pass #{hoveredDot.passIndex + 1} ({hoveredDot.direction}) · {hoveredDot.dpd} dpd · V_wet:{' '}
            {hoveredDot.volumePl.toFixed(2)} pL
          </div>
          <div>
            2R_wet: {(2 * hoveredDot.footprintRadiusUm).toFixed(1)} µm
            {hoveredDot.dryThicknessNm !== undefined
              ? ` · h_dry: ${hoveredDot.dryThicknessNm.toFixed(0)} nm`
              : ''}{' '}
            · Δy_yaw: {hoveredDot.yawYShiftUm >= 0 ? '+' : ''}
            {hoveredDot.yawYShiftUm.toFixed(1)} µm
          </div>
          <div style={{ color: 'var(--muted)' }}>
            ({hoveredDot.xMm.toFixed(3)}, {hoveredDot.yMm.toFixed(3)}) mm · t_f:{' '}
            {hoveredDot.flightTimeUs.toFixed(0)} µs
          </div>
        </div>
      )}

      <div
        className="flex flex-wrap items-center justify-between gap-1.5 border-t px-3 py-1.5 text-[10px] font-mono ojt-tabular"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--line)',
          color: 'var(--ink-secondary)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span>
            L_acc:{' '}
            <strong
              style={{
                color: stageWindow.isConstantVelocityCleared ? 'var(--sage)' : 'var(--alert)',
              }}
            >
              {stageWindow.accelRampDistanceMm.toFixed(2)}mm
            </strong>
          </span>
          {rows > 1 && (
            <span>
              {zh ? '奇偶行距' : 'Y-Pitch'}:{' '}
              <strong
                style={{
                  color: scale4.interRowCoalescenceRisk
                    ? 'var(--alert)'
                    : scale4.yawYsplitUm > 1.5
                      ? 'var(--sand)'
                      : 'var(--sage)',
                }}
              >
                {scale4.oddEvenPitchPairUm[0].toFixed(1)}/{scale4.oddEvenPitchPairUm[1].toFixed(1)}µm
              </strong>
            </span>
          )}
          {rows > 1 && (
            <span>
              {zh ? '双排X梳差' : 'X-Comb'}:{' '}
              <strong
                style={{
                  color: scale4.rowRegistrationShiftUm > 2.5 ? 'var(--sand)' : 'var(--sage)',
                }}
              >
                ±{scale4.rowRegistrationShiftUm.toFixed(1)}µm
              </strong>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onPatchControls && rows > 1 && (
            <>
              <button
                type="button"
                onClick={() => {
                  onSwitchToLoupe('row');
                  onPatchControls({ headYawDeg: headYawDeg > 0.03 ? 0 : 0.2 });
                }}
                className="rounded-md px-1.5 py-0.5 text-[10px] font-sans font-medium border transition"
                style={
                  headYawDeg > 0.03
                    ? {
                        backgroundColor: 'var(--sand-soft)',
                        borderColor: 'var(--sand-border)',
                        color: 'var(--sand)',
                      }
                    : {
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--line-strong)',
                        color: 'var(--ink-secondary)',
                      }
                }
              >
                {headYawDeg > 0.03
                  ? `θ_yaw=${headYawDeg.toFixed(2)}°`
                  : zh
                    ? '注入0.20°偏航'
                    : 'Test 0.20° Yaw'}
              </button>

              <button
                type="button"
                onClick={() => {
                  onSwitchToLoupe();
                  onPatchControls({
                    rowMode: singleRowMode ? 'dual_row' : 'single_row_collinear',
                  });
                }}
                className="rounded-md px-1.5 py-0.5 text-[10px] font-sans font-medium border transition"
                style={
                  singleRowMode
                    ? {
                        backgroundColor: 'var(--sage-soft)',
                        borderColor: 'var(--sage-border)',
                        color: 'var(--sage)',
                      }
                    : {
                        backgroundColor: 'var(--accent-soft)',
                        borderColor: 'var(--accent-border)',
                        color: 'var(--accent)',
                      }
                }
              >
                {singleRowMode
                  ? zh
                    ? '单排共线 2×趟'
                    : 'Single-Row 2×'
                  : zh
                    ? '双排交错 1×趟'
                    : 'Dual-Row 1×'}
              </button>
            </>
          )}

          {(onToggleAbcCompensation || onPatchControls) && phases > 1 && (
            <button
              type="button"
              onClick={() => {
                if (onPatchControls) {
                  onPatchControls({ abcPhaseCompensation: !abcComp });
                } else if (onToggleAbcCompensation) {
                  onToggleAbcCompensation();
                }
              }}
              className="rounded-md px-1.5 py-0.5 text-[10px] font-sans font-medium border transition"
              style={
                abcComp
                  ? {
                      backgroundColor: 'var(--sage-soft)',
                      borderColor: 'var(--sage-border)',
                      color: 'var(--sage)',
                    }
                  : {
                      backgroundColor: 'var(--sand-soft)',
                      borderColor: 'var(--sand-border)',
                      color: 'var(--sand)',
                    }
              }
            >
              {abcComp
                ? zh
                  ? 'ABC锁相: 开'
                  : 'ABC Comp: ON'
                : zh
                  ? 'ABC锁相: 关'
                  : 'ABC Comp: OFF'}
            </button>
          )}

          {viewMode === 'edge_loupe' && (
            <label
              className="inline-flex items-center gap-1 cursor-pointer font-sans"
              style={{ color: 'var(--muted)' }}
            >
              <input
                type="checkbox"
                checked={showIdealGrid}
                onChange={(e) => onChangeShowIdealGrid(e.target.checked)}
                className="h-3 w-3"
                style={{ accentColor: 'var(--accent)' }}
              />
              <span>{zh ? '靶心' : 'Target'}</span>
            </label>
          )}
        </div>
      </div>
    </>
  );
};
