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
      <div className="ojt-viewport-head flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
        <h2 className="ojt-panel-title truncate" style={{ color: 'var(--ink)' }}>
          {bmpSummary
            ? zh
              ? `BMP 位图物理落点仿真 (${bmpSummary.fileName})`
              : `Simulated .bmp droplet realization (${bmpSummary.fileName})`
            : zh
              ? '滑台助跑轨迹、双排偏航劈裂与真实湿斑俯视'
              : 'Stage ramp trajectory, yaw split, and landed dot-matrix'}
        </h2>

        <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
          <div className="ojt-segmented">
            {(
              [
                { id: 'overview', label: zh ? '打印区与助跑' : 'Zone & ramp', icon: Search },
                { id: 'edge_loupe', label: zh ? '6× 微距卡尺' : '6× loupe', icon: ZoomIn },
                { id: 'moire_heatmap', label: zh ? '莫尔密度' : 'Moire map', icon: Grid },
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setViewMode(tab.id)}
                  className={`ojt-seg-btn !min-h-[24px] !px-2 ${active ? 'is-active' : ''}`}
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
              className={`ojt-btn !px-2 !py-0.5 !text-[12px] ${showBmpUnderlay ? 'ojt-btn-primary' : ''}`}
              title={zh ? '切换半透明 BMP 目标像素参考底图' : 'Toggle translucent BMP reference underlay'}
            >
              <ImageIcon className="h-3 w-3" />
              <span>{zh ? 'BMP 底图' : 'BMP ref'}</span>
            </button>
          ) : (
            onOpenBmpModal && (
              <button
                type="button"
                onClick={onOpenBmpModal}
                className="ojt-btn !px-2 !py-0.5 !text-[12px]"
              >
                <ImageIcon className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                <span>.bmp</span>
              </button>
            )
          )}

          {viewMode === 'overview' && (
            <button
              type="button"
              onClick={() => setShowStageTrajectory((v) => !v)}
              className="ojt-btn !px-2 !py-0.5 !text-[12px]"
              style={
                showStageTrajectory
                  ? {
                      backgroundColor: stageWindow.isConstantVelocityCleared
                        ? 'var(--sage-soft)'
                        : 'var(--alert-soft)',
                      borderColor: 'transparent',
                      color: stageWindow.isConstantVelocityCleared
                        ? 'var(--sage)'
                        : 'var(--alert)',
                    }
                  : undefined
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
              className="ojt-btn !px-2 !py-0.5 !text-[12px]"
            >
              <Layers className="h-3 w-3" style={{ color: 'var(--sand)' }} />
              <span>
                {loupeColorBy === 'row'
                  ? zh ? 'R0/R1 双排' : 'R0/R1'
                  : zh ? 'ABC 三相' : 'A/B/C'}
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
