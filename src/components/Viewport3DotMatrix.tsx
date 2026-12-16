import React, { useEffect, useRef, useState } from 'react';
import { Activity, Grid, Image as ImageIcon, Layers, Search, ZoomIn } from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  LandedDropletPoint,
  TwinControlState,
} from '../contracts';
import { getSubstrateGeometry } from '../domains';
import {
  getCanvasPalette,
  type Language,
  type ResolvedTheme,
} from '../utils/themeAndI18n';
import {
  renderDotMatrixCanvas,
  type DotMatrixViewMode,
  type LoupeColorBy,
} from './viewports/dotMatrixCanvasRenderer';
import {
  DotMatrixOverlayControls,
  findHoveredLandedDot,
} from './viewports/DotMatrixOverlayControls';

interface Viewport3DotMatrixProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  resolvedTheme: ResolvedTheme;
  defaultViewMode?: DotMatrixViewMode;
  onPatchControls?: (patch: Partial<TwinControlState>) => void;
  onToggleAbcCompensation?: () => void;
  onOpenBmpModal?: () => void;
}

export const Viewport3DotMatrix: React.FC<Viewport3DotMatrixProps> = ({
  snapshot,
  lang,
  resolvedTheme,
  defaultViewMode = 'overview',
  onPatchControls,
  onToggleAbcCompensation,
  onOpenBmpModal,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewMode, setViewMode] = useState<DotMatrixViewMode>(defaultViewMode);
  const [loupeColorBy, setLoupeColorBy] = useState<LoupeColorBy>('row');
  const [showStageTrajectory, setShowStageTrajectory] = useState(true);
  const [showIdealGrid, setShowIdealGrid] = useState(true);
  const [hoveredDot, setHoveredDot] = useState<LandedDropletPoint | null>(null);

  const { preset, controls, scale4, stageWindow, bmpSummary } = snapshot;
  const zh = lang === 'zh';
  const geom = getSubstrateGeometry(controls);
  const rows = Math.max(1, preset.geometry.rows);
  const showBmpUnderlay = controls.bmpConfig?.showUnderlayInVp3 ?? true;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      renderDotMatrixCanvas({
        canvas,
        snapshot,
        geom,
        pal: getCanvasPalette(resolvedTheme),
        isLight: resolvedTheme === 'light',
        zh,
        viewMode,
        loupeColorBy,
        showIdealGrid,
        showStageTrajectory,
        showBmpUnderlay,
      });
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [
    geom,
    loupeColorBy,
    resolvedTheme,
    showBmpUnderlay,
    showIdealGrid,
    showStageTrajectory,
    snapshot,
    viewMode,
    zh,
  ]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setHoveredDot(
      findHoveredLandedDot(
        canvas,
        e.clientX,
        e.clientY,
        viewMode,
        showStageTrajectory,
        geom,
        stageWindow.trajectory.turnaroundHalfSpanMm,
        scale4.dots
      )
    );
  };

  return (
    <section className="ojt-card flex-1 min-h-0 flex flex-col overflow-hidden">
      <div className="ojt-viewport-head flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="ojt-pill-accent font-mono text-[10.5px] font-bold px-1.5 py-0.5">
            03
          </span>
          <div>
            <div className="ojt-eyebrow">
              <span className="normal-case">µm–mm</span> · STAGE RAMP TRACK, YAW SPLIT &amp; FOOTPRINTS
            </div>
            <h2 className="text-xs font-semibold mt-0.5" style={{ color: 'var(--ink)' }}>
              {bmpSummary
                ? zh
                  ? `BMP 位图物理落点仿真 (${bmpSummary.fileName})`
                  : `Simulated .BMP Droplet Realization (${bmpSummary.fileName})`
                : zh
                  ? '滑台梯形助跑轨迹、双排偏航奇偶劈裂与基底真实干/湿点阵俯视'
                  : 'Stage Ramp Trajectory, Dual-Row Yaw Split & Realized Dot-Matrix'}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          <div
            className="flex items-center rounded-md border p-0.5"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line-strong)',
            }}
          >
            {(
              [
                { id: 'overview', label: zh ? '打印区&助跑' : 'Zone & Ramp', icon: Search },
                { id: 'edge_loupe', label: zh ? '6× 微距卡尺' : '6× Loupe', icon: ZoomIn },
                { id: 'moire_heatmap', label: zh ? '莫尔密度' : 'Moiré', icon: Grid },
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--surface)',
                          color: 'var(--accent)',
                          boxShadow: 'var(--shadow-sm)',
                        }
                      : {
                          color: 'var(--muted)',
                        }
                  }
                >
                  <tab.icon className="h-3 w-3" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {bmpSummary && controls.bmpConfig && onPatchControls ? (
            <button
              type="button"
              onClick={() =>
                onPatchControls({
                  bmpConfig: {
                    ...controls.bmpConfig!,
                    showUnderlayInVp3: !showBmpUnderlay,
                  },
                })
              }
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border transition"
              style={
                showBmpUnderlay
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      borderColor: 'var(--accent-border)',
                      color: 'var(--accent)',
                    }
                  : {
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line)',
                      color: 'var(--muted)',
                    }
              }
              title={zh ? '切换半透明 BMP 目标像素参考底图' : 'Toggle translucent BMP reference underlay'}
            >
              <ImageIcon className="h-3 w-3" />
              <span>{zh ? 'BMP底图' : 'BMP Ref'}</span>
            </button>
          ) : (
            onOpenBmpModal && (
              <button
                type="button"
                onClick={onOpenBmpModal}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border transition"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--line-strong)',
                  color: 'var(--ink-secondary)',
                }}
              >
                <ImageIcon className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                <span>.BMP</span>
              </button>
            )
          )}

          {viewMode === 'overview' && (
            <button
              type="button"
              onClick={() => setShowStageTrajectory((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border transition"
              style={
                showStageTrajectory
                  ? {
                      backgroundColor: stageWindow.isConstantVelocityCleared
                        ? 'var(--sage-soft)'
                        : 'var(--alert-soft)',
                      borderColor: stageWindow.isConstantVelocityCleared
                        ? 'var(--sage-border)'
                        : 'var(--alert-border)',
                      color: stageWindow.isConstantVelocityCleared
                        ? 'var(--sage)'
                        : 'var(--alert)',
                    }
                  : {
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--line)',
                      color: 'var(--muted)',
                    }
              }
            >
              <Activity className="h-3 w-3" />
              <span>{zh ? '助跑轨迹' : 'Ramp'}</span>
            </button>
          )}

          {viewMode === 'edge_loupe' && rows > 1 && (
            <button
              type="button"
              onClick={() => setLoupeColorBy((c) => (c === 'row' ? 'phase' : 'row'))}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border transition"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--sand-border)',
                color: 'var(--ink)',
              }}
            >
              <Layers className="h-3 w-3" style={{ color: 'var(--sand)' }} />
              <span>
                {loupeColorBy === 'row'
                  ? zh ? 'R0/R1双排' : 'R0/R1'
                  : zh ? 'ABC三相' : 'A/B/C'}
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="relative flex-1 min-h-[252px] flex flex-col">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoveredDot(null)}
          className="w-full flex-1 min-h-[214px] cursor-crosshair"
        />

        <DotMatrixOverlayControls
          snapshot={snapshot}
          zh={zh}
          viewMode={viewMode}
          hoveredDot={hoveredDot}
          showIdealGrid={showIdealGrid}
          onChangeShowIdealGrid={setShowIdealGrid}
          onSwitchToLoupe={(colorBy) => {
            setViewMode('edge_loupe');
            if (colorBy) setLoupeColorBy(colorBy);
          }}
          onPatchControls={onPatchControls}
          onToggleAbcCompensation={onToggleAbcCompensation}
        />
      </div>
    </section>
  );
};
