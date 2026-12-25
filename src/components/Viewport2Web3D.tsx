import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Camera } from 'lucide-react';
import type { CoupledTwinSnapshot } from '../contracts';
import { getSubstrateGeometry } from '../domains';
import {
  getCanvasPalette,
  type Language,
  type ResolvedTheme,
} from '../utils/themeAndI18n';
import {
  createWeb3DSceneHandles,
  disposeWeb3DSceneHandles,
  stepWeb3DDropletRainFrame,
  syncWeb3DStaticSnapshot,
  type ColorMode3D,
  type Web3DMotionState,
  type Web3DSceneHandles,
} from './viewports/web3dStageHelpers';
import {
  Web3DHudOverlays,
  type CameraPreset3D,
} from './viewports/Web3DHudOverlays';

interface Viewport2Web3DProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  resolvedTheme: ResolvedTheme;
}

export const Viewport2Web3D: React.FC<Viewport2Web3DProps> = ({
  snapshot,
  lang,
  resolvedTheme,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const snapshotRef = useRef<CoupledTwinSnapshot>(snapshot);
  snapshotRef.current = snapshot;

  const substrateGeom = useMemo(
    () => getSubstrateGeometry(snapshot.controls),
    [snapshot.controls]
  );
  const substrateGeomRef = useRef(substrateGeom);
  substrateGeomRef.current = substrateGeom;

  const themeRef = useRef<ResolvedTheme>(resolvedTheme);
  themeRef.current = resolvedTheme;

  const [scanning, setScanning] = useState(true);
  const scanningRef = useRef(true);
  scanningRef.current = scanning;

  const [showRampTrack, setShowRampTrack] = useState(true);
  const [activeCam, setActiveCam] = useState<CameraPreset3D>('iso');
  const [colorMode, setColorMode] = useState<ColorMode3D>('dual_row');
  const colorModeRef = useRef<ColorMode3D>('dual_row');
  colorModeRef.current = colorMode;

  const [fps, setFps] = useState(60);
  const [snapToast, setSnapToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const zh = lang === 'zh';

  const sceneHandlesRef = useRef<Web3DSceneHandles | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const handles = createWeb3DSceneHandles(container, getCanvasPalette(themeRef.current));
    sceneHandlesRef.current = handles;

    const dummy = new THREE.Object3D();
    const colorTmp = new THREE.Color();
    const motion: Web3DMotionState = { headX: -1.6, dirSign: 1 };
    let rafId = 0;
    let disposed = false;
    let pointerInteracting = false;
    let frameCounter = 0;
    let fpsTimer = performance.now();
    let lastTime = performance.now();

    const animate = (now: number) => {
      rafId = 0;
      if (disposed) return;

      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      frameCounter += 1;
      if (now - fpsTimer >= 600) {
        setFps(
          scanningRef.current
            ? Math.min(60, Math.round((frameCounter * 1000) / (now - fpsTimer)))
            : 0
        );
        frameCounter = 0;
        fpsTimer = now;
      }

      const snap = snapshotRef.current;
      const currHandles = sceneHandlesRef.current;
      let cameraMoved = false;
      if (currHandles && snap) {
        if (scanningRef.current) {
          stepWeb3DDropletRainFrame({
            handles: currHandles,
            snap,
            geom: substrateGeomRef.current,
            isLight: themeRef.current === 'light',
            mode3d: colorModeRef.current,
            scanning: true,
            dt,
            now,
            motion,
            dummy,
            colorTmp,
          });
        } else {
          cameraMoved = currHandles.controls.update();
          currHandles.renderer.render(currHandles.scene, currHandles.camera);
        }
      }

      if (scanningRef.current || pointerInteracting || cameraMoved) {
        rafId = requestAnimationFrame(animate);
      }
    };

    const requestRender = () => {
      if (disposed || rafId !== 0) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(animate);
    };
    requestRenderRef.current = requestRender;

    const onControlStart = () => {
      pointerInteracting = true;
      requestRender();
    };
    const onControlEnd = () => {
      pointerInteracting = false;
      requestRender();
    };
    handles.controls.addEventListener('start', onControlStart);
    handles.controls.addEventListener('change', requestRender);
    handles.controls.addEventListener('end', onControlEnd);

    const ro = new ResizeObserver(() => {
      if (!mountRef.current || !sceneHandlesRef.current) return;
      const w = Math.max(240, mountRef.current.clientWidth);
      const h = Math.max(210, mountRef.current.clientHeight);
      sceneHandlesRef.current.camera.aspect = w / h;
      sceneHandlesRef.current.camera.updateProjectionMatrix();
      sceneHandlesRef.current.renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(container);

    requestRender();

    return () => {
      disposed = true;
      requestRenderRef.current = null;
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      handles.controls.removeEventListener('start', onControlStart);
      handles.controls.removeEventListener('change', requestRender);
      handles.controls.removeEventListener('end', onControlEnd);
      ro.disconnect();
      sceneHandlesRef.current = null;
      disposeWeb3DSceneHandles(handles);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (scanning) {
      requestRenderRef.current?.();
    } else {
      setFps(0);
    }
  }, [scanning]);

  useEffect(() => {
    const handles = sceneHandlesRef.current;
    if (!handles) return;
    syncWeb3DStaticSnapshot(
      handles,
      snapshot,
      substrateGeom,
      getCanvasPalette(resolvedTheme),
      resolvedTheme === 'light',
      colorMode,
      showRampTrack
    );
    requestRenderRef.current?.();
  }, [colorMode, resolvedTheme, showRampTrack, snapshot, substrateGeom]);

  const setCameraPreset = (view: CameraPreset3D) => {
    setActiveCam(view);
    const handles = sceneHandlesRef.current;
    if (!handles) return;
    if (view === 'iso') {
      handles.camera.position.set(11.8, -13.0, 9.4);
      handles.controls.target.set(0, -0.3, 1.3);
    } else if (view === 'gap') {
      handles.camera.position.set(0, -15.2, 2.2);
      handles.controls.target.set(0, 0, 1.2);
    } else if (view === 'nozzles') {
      handles.camera.position.set(4.8, -5.0, 1.35);
      handles.controls.target.set(0, 0, 2.45);
    } else {
      handles.camera.position.set(14.5, 0, 2.5);
      handles.controls.target.set(0, 0, 1.6);
    }
    handles.controls.update();
    requestRenderRef.current?.();
  };

  const captureWeb3DSnapshot = () => {
    const handles = sceneHandlesRef.current;
    if (!handles) return;
    handles.renderer.render(handles.scene, handles.camera);
    const a = document.createElement('a');
    a.href = handles.renderer.domElement.toDataURL('image/png');
    a.download = `openjettwin_web3d_${snapshot.preset.preset_id}_${snapshot.controls.strategy}.png`;
    a.click();
    setSnapToast(zh ? '已导出无水印 PNG 科研快照' : 'Exported watermark-free PNG snapshot');
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setSnapToast(null);
    }, 2600);
  };

  const phases = snapshot.preset.geometry.shared_wall_phases;
  const rows = Math.max(1, snapshot.preset.geometry.rows);
  const singleRowNpi = Math.round(snapshot.preset.geometry.native_npi / rows);
  const singleRowMode = rows > 1 && snapshot.controls.rowMode === 'single_row_collinear';

  return (
    <section className="ojt-card flex-1 min-h-0 flex flex-col overflow-hidden relative">
      <div className="ojt-viewport-head flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
        <h2 className="ojt-panel-title truncate" style={{ color: 'var(--ink)' }}>
          {zh
            ? '滑台助跑速度包络、多排歧管水力与三维液滴飞行视窗'
            : 'Stage ramp envelope, multi-row hydraulics, and 3D droplet flight'}
        </h2>

        <div className="flex flex-wrap items-center gap-1.5 text-[12px] ojt-tabular">
          <span className="ojt-pill-sage px-2 py-0.5">
            {singleRowMode
              ? `1/${rows}R (${singleRowNpi} NPI · ${rows}×)`
              : `${rows}R (L=${snapshot.scale2.rowOffsetMm.toFixed(2)} mm · ${snapshot.scale2.interRowArrivalLagMs.toFixed(0)} ms)`}{' '}
            · {phases}Φ
          </span>
          <span className="ojt-pill-sand px-2 py-0.5">
            {zh ? '掉量' : 'Droop'} -{snapshot.scale2.peakVolumeDroopPct.toFixed(1)}%
          </span>
          <span className="ojt-pill-accent px-2 py-0.5">
            {scanning ? `${fps} FPS` : zh ? '暂停' : 'Idle'}
          </span>
          <button
            type="button"
            onClick={captureWeb3DSnapshot}
            className="ojt-btn !px-2 !py-0.5 !text-[12px]"
          >
            <Camera className="h-3 w-3" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-[252px]">
        <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

        <Web3DHudOverlays
          snapshot={snapshot}
          zh={zh}
          scanning={scanning}
          onToggleScanning={() => setScanning((s) => !s)}
          showRampTrack={showRampTrack}
          onToggleRampTrack={() => setShowRampTrack((v) => !v)}
          colorMode={colorMode}
          onCycleColorMode={() =>
            setColorMode((m) =>
              m === 'dual_row' ? 'abc_phase' : m === 'abc_phase' ? 'volume_droop' : 'dual_row'
            )
          }
          activeCameraPreset={activeCam}
          onSelectCameraPreset={setCameraPreset}
          snapToast={snapToast}
        />
      </div>
    </section>
  );
};
