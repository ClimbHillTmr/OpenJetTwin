import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type {
  LevelingFrameResult,
  LevelingSpectralField,
} from '../../contracts/index.ts';
import { getCanvasPalette } from '../../utils/themeAndI18n.ts';
import {
  clampSliceIndex,
  computeFilmColorScaleMaxNm,
  heightToFilmRgb,
  sampleFilmLutRgb,
} from './filmHeightCanvasRenderer.ts';
import {
  replaceSceneGridHelper,
  updateLineGeometryPoints,
} from './web3dSceneFactory.ts';

export type MicroFilmCameraPreset = 'iso' | 'cross_section' | 'top_down';

export const MICRO_FILM_WORLD_SPAN = 4.0;
const TARGET_PEAK_WORLD_Z = 0.72;
const DEFAULT_GRID_N = 128;
const WAFER_TOP_WORLD_Z = 0.0018;

export interface MicroFilmSceneHandles {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  gridHelper: THREE.GridHelper;
  basePlateMesh: THREE.Mesh;
  basePlateMat: THREE.MeshStandardMaterial;
  roiFrameLine: THREE.LineLoop;
  roiFrameMat: THREE.LineBasicMaterial;
  filmMesh: THREE.Mesh;
  filmGeom: THREE.PlaneGeometry;
  filmMat: THREE.MeshStandardMaterial;
  sliceLine: THREE.Line;
  sliceLineMat: THREE.LineBasicMaterial;
  isNight: boolean;
  gridN: number;
  requestRender: () => void;
  disposeLoop: () => void;
}

export function computeMicroFilmZScale(
  field: Pick<LevelingSpectralField, 'h0Nm' | 'filmRegime'>
): number {
  if (field.filmRegime === 'empty' || field.h0Nm.length === 0) {
    return 0;
  }
  let maxH0Nm = 0;
  for (let i = 0; i < field.h0Nm.length; i += 1) {
    const v = field.h0Nm[i];
    if (Number.isFinite(v) && v > maxH0Nm) maxH0Nm = v;
  }
  if (maxH0Nm <= 1e-3) return 0;
  return TARGET_PEAK_WORLD_Z / Math.max(200, maxH0Nm);
}

export function computeMicroFilmVertexHeightWorld(
  heightNm: number,
  zScale: number
): number {
  if (!Number.isFinite(heightNm) || !Number.isFinite(zScale) || heightNm <= 0 || zScale <= 0) {
    return 0;
  }
  return Math.min(1.6, heightNm * zScale);
}

function createFilmPlaneGeometry(gridN: number): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(
    MICRO_FILM_WORLD_SPAN,
    MICRO_FILM_WORLD_SPAN,
    gridN - 1,
    gridN - 1
  );
  const count = geom.attributes.position.count;
  geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  return geom;
}

export function createMicroFilmSceneHandles(
  container: HTMLElement,
  isNight: boolean
): MicroFilmSceneHandles {
  const width = Math.max(240, container.clientWidth);
  const height = Math.max(180, container.clientHeight);
  const pal = getCanvasPalette(isNight ? 'dark' : 'light');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.web3dBg);

  const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 80);
  camera.up.set(0, 0, 1);
  camera.position.set(3.25, -3.55, 2.45);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  container.replaceChildren();
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.target.set(0, 0, 0.2);
  controls.minDistance = 1.5;
  controls.maxDistance = 11.0;
  controls.maxPolarAngle = Math.PI * 0.49;

  scene.add(new THREE.HemisphereLight('#f4f9fb', '#162630', 1.18));
  const keyLight = new THREE.DirectionalLight('#ffffff', 1.45);
  keyLight.position.set(4.5, -5.5, 7.5);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight('#7fd4e6', 0.72);
  rimLight.position.set(-4.5, 4.2, 3.4);
  scene.add(rimLight);

  const gridHelper = new THREE.GridHelper(
    7.2,
    16,
    pal.web3dGridMajor,
    pal.web3dGridMinor
  );
  gridHelper.rotation.x = Math.PI / 2;
  gridHelper.position.z = -0.145;
  scene.add(gridHelper);

  const basePlateMat = new THREE.MeshStandardMaterial({
    color: isNight ? '#141a23' : '#edf1f5',
    roughness: 0.76,
    metalness: 0.08,
  });
  const slabThickness = 0.14;
  const basePlateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(
      MICRO_FILM_WORLD_SPAN * 1.04,
      MICRO_FILM_WORLD_SPAN * 1.04,
      slabThickness
    ),
    basePlateMat
  );
  basePlateMesh.position.set(0, 0, WAFER_TOP_WORLD_Z - slabThickness * 0.5);
  scene.add(basePlateMesh);

  const half = MICRO_FILM_WORLD_SPAN * 0.5;
  const roiPts = [
    new THREE.Vector3(-half, -half, WAFER_TOP_WORLD_Z + 0.004),
    new THREE.Vector3(half, -half, WAFER_TOP_WORLD_Z + 0.004),
    new THREE.Vector3(half, half, WAFER_TOP_WORLD_Z + 0.004),
    new THREE.Vector3(-half, half, WAFER_TOP_WORLD_Z + 0.004),
  ];
  const roiFrameMat = new THREE.LineBasicMaterial({
    color: pal.driveStroke,
    transparent: true,
    opacity: 0.65,
  });
  const roiFrameLine = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(roiPts),
    roiFrameMat
  );
  scene.add(roiFrameLine);

  const filmGeom = createFilmPlaneGeometry(DEFAULT_GRID_N);
  const filmMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.16,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const filmMesh = new THREE.Mesh(filmGeom, filmMat);
  scene.add(filmMesh);

  const sliceLineMat = new THREE.LineBasicMaterial({
    color: isNight ? '#fbbf24' : '#b45309',
    transparent: true,
    opacity: 0.95,
  });
  const sliceLine = new THREE.Line(new THREE.BufferGeometry(), sliceLineMat);
  scene.add(sliceLine);

  // Demand-driven WebGL render loop: renders immediately on state updates & OrbitControls interaction,
  // settling cleanly to 0% idle CPU/GPU once camera damping finishes.
  let rafId = 0;
  let disposed = false;
  let pointerInteracting = false;

  const tickDamping = () => {
    rafId = 0;
    if (disposed) return;
    const moved = controls.update();
    renderer.render(scene, camera);
    if (pointerInteracting || moved) {
      rafId = requestAnimationFrame(tickDamping);
    }
  };

  const requestRender = () => {
    if (disposed || rafId !== 0) return;
    rafId = requestAnimationFrame(tickDamping);
  };

  const onControlStart = () => {
    pointerInteracting = true;
    requestRender();
  };
  const onControlEnd = () => {
    pointerInteracting = false;
    requestRender();
  };
  controls.addEventListener('start', onControlStart);
  controls.addEventListener('change', requestRender);
  controls.addEventListener('end', onControlEnd);

  const disposeLoop = () => {
    disposed = true;
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    controls.removeEventListener('start', onControlStart);
    controls.removeEventListener('change', requestRender);
    controls.removeEventListener('end', onControlEnd);
  };

  return {
    renderer,
    scene,
    camera,
    controls,
    gridHelper,
    basePlateMesh,
    basePlateMat,
    roiFrameLine,
    roiFrameMat,
    filmMesh,
    filmGeom,
    filmMat,
    sliceLine,
    sliceLineMat,
    isNight,
    gridN: DEFAULT_GRID_N,
    requestRender,
    disposeLoop,
  };
}

export function updateMicroFilmTheme(
  handles: MicroFilmSceneHandles,
  isNight: boolean
): void {
  handles.isNight = isNight;
  const pal = getCanvasPalette(isNight ? 'dark' : 'light');
  handles.scene.background = new THREE.Color(pal.web3dBg);
  handles.gridHelper = replaceSceneGridHelper(
    handles.scene,
    handles.gridHelper,
    7.2,
    16,
    pal.web3dGridMajor,
    pal.web3dGridMinor,
    -0.145
  );
  handles.basePlateMat.color.set(isNight ? '#141a23' : '#edf1f5');
  handles.roiFrameMat.color.set(pal.driveStroke);
  handles.sliceLineMat.color.set(isNight ? '#fbbf24' : '#b45309');
  handles.requestRender();
}

export function setMicroFilmCameraPreset(
  handles: MicroFilmSceneHandles,
  preset: MicroFilmCameraPreset
): void {
  if (preset === 'iso') {
    handles.camera.position.set(3.25, -3.55, 2.45);
    handles.controls.target.set(0, 0, 0.2);
  } else if (preset === 'cross_section') {
    handles.camera.position.set(0, -4.55, 0.68);
    handles.controls.target.set(0, 0, 0.2);
  } else {
    handles.camera.position.set(0, -0.04, 4.95);
    handles.controls.target.set(0, 0, 0);
  }
  handles.controls.update();
  handles.requestRender();
}

export function updateMicroFilmGeometry(
  handles: MicroFilmSceneHandles,
  field: LevelingSpectralField,
  frame: LevelingFrameResult,
  slice?: { axis: 'x' | 'y'; index: number }
): void {
  const gridN = Math.max(2, field.gridN);
  if (handles.gridN !== gridN) {
    handles.filmGeom.dispose();
    handles.filmGeom = createFilmPlaneGeometry(gridN);
    handles.filmMesh.geometry = handles.filmGeom;
    handles.gridN = gridN;
  }

  const posAttr = handles.filmGeom.attributes.position as THREE.BufferAttribute;
  const colAttr = handles.filmGeom.attributes.color as THREE.BufferAttribute;
  const zScale = computeMicroFilmZScale(field);
  const maxScaleNm = computeFilmColorScaleMaxNm(field, frame);
  const showDryPrimary = frame.isDryCured || frame.coffeeRingEnabled;
  const heights = showDryPrimary ? frame.dryHeightNm : frame.wetHeightNm;
  const contactEdgeRgb = sampleFilmLutRgb(0.02);

  for (let iy = 0; iy < gridN; iy += 1) {
    const ry = gridN - 1 - iy;
    const fieldRowOff = ry * gridN;
    const vertRowOff = iy * gridN;
    for (let ix = 0; ix < gridN; ix += 1) {
      const vIdx = vertRowOff + ix;
      const fIdx = fieldRowOff + ix;
      const hNm =
        field.filmRegime === 'empty' || heights.length !== gridN * gridN
          ? 0
          : heights[fIdx];
      const z = computeMicroFilmVertexHeightWorld(hNm, zScale);
      posAttr.setZ(vIdx, z);

      const [r, g, b] =
        hNm <= 1e-3
          ? contactEdgeRgb
          : heightToFilmRgb(hNm, maxScaleNm, handles.isNight);
      colAttr.setXYZ(vIdx, r / 255, g / 255, b / 255);
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  handles.filmGeom.computeVertexNormals();

  if (slice && field.filmRegime !== 'empty' && heights.length === gridN * gridN) {
    const idx = clampSliceIndex(slice.index, gridN);
    const pts: THREE.Vector3[] = [];
    const half = MICRO_FILM_WORLD_SPAN * 0.5;
    if (slice.axis === 'x') {
      const worldY = -half + (idx / Math.max(1, gridN - 1)) * MICRO_FILM_WORLD_SPAN;
      const rowOff = idx * gridN;
      for (let ix = 0; ix < gridN; ix += 1) {
        const worldX = -half + (ix / Math.max(1, gridN - 1)) * MICRO_FILM_WORLD_SPAN;
        const z = Math.max(
          WAFER_TOP_WORLD_Z + 0.008,
          computeMicroFilmVertexHeightWorld(heights[rowOff + ix], zScale) + 0.012
        );
        pts.push(new THREE.Vector3(worldX, worldY, z));
      }
    } else {
      const worldX = -half + (idx / Math.max(1, gridN - 1)) * MICRO_FILM_WORLD_SPAN;
      for (let ry = 0; ry < gridN; ry += 1) {
        const worldY = -half + (ry / Math.max(1, gridN - 1)) * MICRO_FILM_WORLD_SPAN;
        const z = Math.max(
          WAFER_TOP_WORLD_Z + 0.008,
          computeMicroFilmVertexHeightWorld(heights[ry * gridN + idx], zScale) + 0.012
        );
        pts.push(new THREE.Vector3(worldX, worldY, z));
      }
    }
    updateLineGeometryPoints(handles.sliceLine, pts);
    handles.sliceLine.visible = true;
  } else {
    handles.sliceLine.visible = false;
  }

  handles.requestRender();
}

export function disposeMicroFilmSceneHandles(handles: MicroFilmSceneHandles): void {
  handles.disposeLoop();
  handles.controls.dispose();
  handles.scene.traverse((obj) => {
    const meshOrLine = obj as {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (meshOrLine.geometry) {
      meshOrLine.geometry.dispose();
    }
    if (meshOrLine.material) {
      if (Array.isArray(meshOrLine.material)) {
        for (const m of meshOrLine.material) m.dispose();
      } else {
        meshOrLine.material.dispose();
      }
    }
  });
  handles.renderer.dispose();
}
