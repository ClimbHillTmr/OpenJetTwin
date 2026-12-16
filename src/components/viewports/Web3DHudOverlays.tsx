import React from 'react';
import { Activity, Eye, Layers, Pause, Play } from 'lucide-react';
import type { CoupledTwinSnapshot } from '../../contracts';
import type { ColorMode3D } from './web3dStageHelpers';

export type CameraPreset3D = 'iso' | 'gap' | 'nozzles' | 'array';

interface Web3DHudOverlaysProps {
  snapshot: CoupledTwinSnapshot;
  zh: boolean;
  scanning: boolean;
  onToggleScanning: () => void;
  showRampTrack: boolean;
  onToggleRampTrack: () => void;
  colorMode: ColorMode3D;
  onCycleColorMode: () => void;
  activeCameraPreset?: CameraPreset3D;
  onSelectCameraPreset: (view: CameraPreset3D) => void;
  snapToast: string | null;
}

export const Web3DHudOverlays: React.FC<Web3DHudOverlaysProps> = ({
  snapshot,
  zh,
  scanning,
  onToggleScanning,
  showRampTrack,
  onToggleRampTrack,
  colorMode,
  onCycleColorMode,
  activeCameraPreset = 'iso',
  onSelectCameraPreset,
  snapToast,
}) => {
  const rows = snapshot.preset.geometry.rows;
  const singleRowMode = rows > 1 && snapshot.controls.rowMode === 'single_row_collinear';

  const cameraButtons: { id: CameraPreset3D; label: string }[] = [
    { id: 'iso', label: zh ? '全景' : 'Iso' },
    { id: 'gap', label: zh ? '助跑侧视' : 'Ramp' },
    { id: 'nozzles', label: zh ? '双排仰视' : 'Nozzles' },
  ];

  return (
    <>
      <div className="ojt-hud-glass absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1 rounded-lg px-2 py-1 text-[10.5px]">
        <button
          type="button"
          onClick={onToggleScanning}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition"
          style={{
            backgroundColor: 'var(--accent-soft)',
            border: '1px solid var(--accent-border)',
            color: 'var(--accent)',
          }}
        >
          {scanning ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
          <span>{scanning ? (zh ? '扫描中' : 'Live') : zh ? '已暂停' : 'Paused'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleRampTrack}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium border transition"
          style={
            showRampTrack
              ? {
                  backgroundColor: snapshot.stageWindow.isConstantVelocityCleared
                    ? 'var(--sage-soft)'
                    : 'var(--alert-soft)',
                  borderColor: snapshot.stageWindow.isConstantVelocityCleared
                    ? 'var(--sage-border)'
                    : 'var(--alert-border)',
                  color: snapshot.stageWindow.isConstantVelocityCleared
                    ? 'var(--sage)'
                    : 'var(--alert)',
                }
              : {
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--line)',
                  color: 'var(--muted)',
                }
          }
          title={
            zh
              ? '显示/隐藏滑台前侧三维梯形加减速助跑速度包络线 V_x(x) 与恒速门柱'
              : 'Toggle 3D trapezoidal stage acceleration/deceleration velocity envelope'
          }
        >
          <Activity className="h-2.5 w-2.5" />
          <span>{zh ? '3D助跑' : '3D Ramp'}</span>
        </button>

        <button
          type="button"
          onClick={onCycleColorMode}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium border transition"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--accent-border)',
            color: 'var(--ink)',
          }}
        >
          <Layers className="h-2.5 w-2.5" style={{ color: 'var(--accent)' }} />
          <span>
            {colorMode === 'dual_row'
              ? zh ? '双排 R0/R1' : 'R0/R1'
              : colorMode === 'abc_phase'
                ? zh ? 'ABC 三相' : 'ABC'
                : zh ? '流道掉量' : 'Droop'}
          </span>
        </button>

        <span
          className="h-3.5 w-px mx-0.5"
          style={{ backgroundColor: 'var(--line-strong)' }}
          aria-hidden="true"
        />

        <Eye className="h-3 w-3" style={{ color: 'var(--muted)' }} />
        {cameraButtons.map((cam) => {
          const active = activeCameraPreset === cam.id;
          return (
            <button
              key={cam.id}
              type="button"
              onClick={() => onSelectCameraPreset(cam.id)}
              className="rounded-md px-1.5 py-0.5 transition font-medium"
              style={
                active
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }
                  : {
                      color: 'var(--ink-secondary)',
                    }
              }
            >
              {cam.label}
            </button>
          );
        })}
      </div>

      {snapToast && (
        <div
          className="ojt-hud-glass absolute top-2.5 right-2.5 rounded-lg px-2.5 py-1 text-[11px] font-medium"
          style={{
            borderColor: 'var(--sage-border)',
            color: 'var(--sage)',
          }}
        >
          {snapToast}
        </div>
      )}

      <div
        className="ojt-hud-glass absolute bottom-2 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-[10px] pointer-events-none"
        style={{
          borderColor: 'var(--line)',
          color: 'var(--ink-secondary)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
            {zh ? 'Row 0 前排' : 'Row 0'}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--sand)' }} />
            {singleRowMode
              ? zh ? 'Row 1 (已停用) / 助跑坡' : 'Row 1 (Off) / Ramp'
              : zh ? 'Row 1 后排 / 助跑坡' : 'Row 1 / Accel Ramp'}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--sage)' }} />
            {zh ? '恒速窗 V_scan' : 'Constant-V Window'}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--alert)' }} />
            {zh ? '越界 / 未恒速侵入' : 'Spill / Intrusion'}
          </span>
        </div>
        <span className="font-mono ojt-tabular" style={{ color: 'var(--muted)' }}>
          L_acc={snapshot.stageWindow.accelRampDistanceMm.toFixed(2)}mm · θ_yaw={(snapshot.controls.headYawDeg ?? 0).toFixed(3)}°
        </span>
      </div>
    </>
  );
};
