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
} from './filmHeightCanvasRenderer.ts';

export type MicroFilmCameraPreset = 'iso' | 'cross_section' | 'top_down';

export const MICRO_FILM_WORLD_SPAN = 4.0;
const TARGET_PEAK_WORLD_Z = 0.72;
const DEFAULT_GRID_N = 128;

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
}

/**
 * Computes anchored vertical world exaggeration [worldUnits / nm] from initial deposited
 * peak `field.h0Nm` so capillary leveling over time visibly flattens 3D peaks downward.
 */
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
  const width = Math.max(280, container.clientWidth);
  const height = Math.max(230, container.clientHeight);
  const pal = getCanvasPalette(isNight ? 'dark' : 'light');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.web3dBg);
  scene.fog = new THREE.FogExp2(pal.web3dBg, 0.032);

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.05, 80);
  camera.up.set(0, 0, 1);
  camera.position.set(3.35, -3.65, 2.55);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.target.set(0, 0, 0.22);
  controls.minDistance = 1.6;
  controls.maxDistance = 12.0;
  controls.maxPolarAngle = Math.PI * 0.49;

  scene.add(new THREE.HemisphereLight('#eef8f9', '#19313b', 1.15));
  const keyLight = new THREE.DirectionalLight('#ffffff', 1.35);
  keyLight.position.set(4.5, -5.5, 7.5);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight('#8bcac8', 0.65);
  rimLight.position.set(-4.5, 4.0, 3.2);
  scene.add(rimLight);

  const gridHelper = new THREE.GridHelper(
    8,
    16,
    pal.web3dGridMajor,
    pal.web3dGridMinor
  );
  gridHelper.rotation.x = Math.PI / 2;
  gridHelper.position.z = -0.15;
  scene.add(gridHelper);

  const basePlateMat = new THREE.MeshStandardMaterial({
    color: pal.web3dWaferMesa,
    roughness: 0.68,
    metalness: 0.14,
  });
  const basePlateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(
      MICRO_FILM_WORLD_SPAN * 1.07,
      MICRO_FILM_WORLD_SPAN * 1.07,
      0.14
    ),
    basePlateMat
  );
  basePlateMesh.position.set(0, 0, -0.074);
  scene.add(basePlateMesh);

  const half = MICRO_FILM_WORLD_SPAN * 0.5;
  const roiPts = [
    new THREE.Vector3(-half, -half, 0.008),
    new THREE.Vector3(half, -half, 0.008),
    new THREE.Vector3(half, half, 0.008),
    new THREE.Vector3(-half, half, 0.008),
  ];
  const roiFrameMat = new THREE.LineBasicMaterial({
    color: pal.driveStroke,
    transparent: true,
    opacity: 0.72,
  });
  const roiFrameLine = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(roiPts),
    roiFrameMat
  );
  scene.add(roiFrameLine);

  const filmGeom = createFilmPlaneGeometry(DEFAULT_GRID_N);
  const filmMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.22,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const filmMesh = new THREE.Mesh(filmGeom, filmMat);
  scene.add(filmMesh);

  const sliceLineMat = new THREE.LineBasicMaterial({
    color: isNight ? '#fbbf24' : '#b45309',
    transparent: true,
    opacity: 0.9,
  });
  const sliceLine = new THREE.Line(new THREE.BufferGeometry(), sliceLineMat);
  scene.add(sliceLine);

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
  };
}

export function updateMicroFilmTheme(
  handles: MicroFilmSceneHandles,
  isNight: boolean
): void {
  handles.isNight = isNight;
  const pal = getCanvasPalette(isNight ? 'dark' : 'light');
  handles.scene.background = new THREE.Color(pal.web3dBg);
  handles.scene.fog = new THREE.FogExp2(pal.web3dBg, 0.032);
  handles.basePlateMat.color.set(pal.web3dWaferMesa);
  handles.roiFrameMat.color.set(pal.driveStroke);
  handles.sliceLineMat.color.set(isNight ? '#fbbf24' : '#b45309');
}

export function setMicroFilmCameraPreset(
  handles: MicroFilmSceneHandles,
  preset: MicroFilmCameraPreset
): void {
  if (preset === 'iso') {
    handles.camera.position.set(3.35, -3.65, 2.55);
    handles.controls.target.set(0, 0, 0.22);
  } else if (preset === 'cross_section') {
    handles.camera.position.set(0, -4.65, 0.72);
    handles.controls.target.set(0, 0, 0.22);
  } else {
    handles.camera.position.set(0, -0.04, 5.1);
    handles.controls.target.set(0, 0, 0);
  }
  handles.controls.update();
}

/**
 * Morphs the 128x128 micro-patch surface vertices and vertex colors to match `frame`
 * at the active leveling timestamp `tMs`, preserving smooth specular normals and cross-section cue.
 */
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

  for (let iy = 0; iy < gridN; iy += 1) {
    // PlaneGeometry vertex rows run from +Y (iy=0) down to -Y (iy=gridN-1)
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

      const [r, g, b] = heightToFilmRgb(hNm, maxScaleNm, handles.isNight);
      colAttr.setXYZ(vIdx, r / 255, g / 255, b / 255);
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  handles.filmGeom.computeVertexNormals();

  // Update 3D cross-section surface contour line
  if (slice && field.filmRegime !== 'empty' && heights.length === gridN * gridN) {
    const idx = clampSliceIndex(slice.index, gridN);
    const pts: THREE.Vector3[] = [];
    const half = MICRO_FILM_WORLD_SPAN * 0.5;
    if (slice.axis === 'x') {
      const worldY = -half + (idx / Math.max(1, gridN - 1)) * MICRO_FILM_WORLD_SPAN;
      const rowOff = idx * gridN;
      for (let ix = 0; ix < gridN; ix += 1) {
        const worldX = -half + (ix / Math.max(1, gridN - 1)) * MICRO_FILM_WORLD_SPAN;
        const z = computeMicroFilmVertexHeightWorld(heights[rowOff + ix], zScale) + 0.012;
        pts.push(new THREE.Vector3(worldX, worldY, z));
      }
    } else {
      const worldX = -half + (idx / Math.max(1, gridN - 1)) * MICRO_FILM_WORLD_SPAN;
      for (let ry = 0; ry < gridN; ry += 1) {
        const worldY = -half + (ry / Math.max(1, gridN - 1)) * MICRO_FILM_WORLD_SPAN;
        const z =
          computeMicroFilmVertexHeightWorld(heights[ry * gridN + idx], zScale) + 0.012;
        pts.push(new THREE.Vector3(worldX, worldY, z));
      }
    }
    handles.sliceLine.geometry.setFromPoints(pts);
    handles.sliceLine.visible = true;
  } else {
    handles.sliceLine.visible = false;
  }
}

export function disposeMicroFilmSceneHandles(handles: MicroFilmSceneHandles): void {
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
