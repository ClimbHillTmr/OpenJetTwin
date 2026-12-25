import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { getCanvasPalette } from '../../utils/themeAndI18n.ts';

export type CanvasPalette = ReturnType<typeof getCanvasPalette>;

export const MAX_NOZZLE_INSTANCES = 1400;
export const MAX_RAIN_INSTANCES = 1800;
export const MAX_LANDED_INSTANCES = 4500;
export const MAX_HEAD_ROWS = 8;
export const Z_EXAG = 3.2;

export type ColorMode3D = 'dual_row' | 'abc_phase' | 'volume_droop';

export function waferBowZ(xMm: number, yMm: number, bowUm: number): number {
  const r2 = (xMm * xMm) / 25 + (yMm * yMm) / 16;
  return -(bowUm / 1000) * Math.min(1.15, r2 * 0.55) * Z_EXAG;
}

export interface RowRailHandle {
  line: THREE.LineSegments;
  mat: THREE.LineBasicMaterial;
}

export interface Web3DSceneHandles {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  gridHelper: THREE.GridHelper;
  gridThemeKey: string;
  cachedRainNozzleIndices: number[];
  headGroup: THREE.Group;
  headBody: THREE.Mesh;
  headEdges: THREE.LineSegments;
  headBodyMat: THREE.MeshStandardMaterial;
  headEdgeMat: THREE.LineBasicMaterial;
  rowRails: RowRailHandle[];
  nozzleMesh: THREE.InstancedMesh;
  pressureLine: THREE.Line;
  pressureLineMat: THREE.LineBasicMaterial;
  waferGeom: THREE.PlaneGeometry;
  keepoutBorder: THREE.LineLoop;
  keepoutMat: THREE.LineBasicMaterial;
  levelingRoiBorder: THREE.LineSegments;
  levelingRoiMat: THREE.LineBasicMaterial;
  fiducialLines: THREE.LineSegments;
  fiducialMat: THREE.LineBasicMaterial;
  stageTrajectoryGroup: THREE.Group;
  stageCvLine: THREE.Line;
  stageCvMat: THREE.LineBasicMaterial;
  stageRampLines: THREE.LineSegments;
  stageRampMat: THREE.LineBasicMaterial;
  stageGatePosts: THREE.LineSegments;
  stageGateMat: THREE.LineBasicMaterial;
  rainMesh: THREE.InstancedMesh;
  landedMesh: THREE.InstancedMesh;
}

/**
 * Safe replacement for Three.js r170 `BufferGeometry.setFromPoints()` on dynamic line geometries.
 * Three.js r170 iterates `0..positionAttribute.count-1` instead of `points.length`, throwing a
 * `TypeError` when shrinking or truncating when growing. This helper writes in-place with
 * `setDrawRange` when capacity suffices and disposes + reallocates cleanly when growing.
 */
export function updateLineGeometryPoints(
  line: { geometry: THREE.BufferGeometry },
  points: readonly THREE.Vector3[]
): void {
  const count = points.length;
  const existingAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;

  if (existingAttr && existingAttr.count >= count) {
    const arr = existingAttr.array as Float32Array;
    for (let i = 0; i < count; i += 1) {
      const pt = points[i];
      arr[i * 3] = pt.x;
      arr[i * 3 + 1] = pt.y;
      arr[i * 3 + 2] = pt.z;
    }
    existingAttr.needsUpdate = true;
    line.geometry.setDrawRange(0, count);
    if (count > 0) {
      line.geometry.computeBoundingSphere();
    }
    return;
  }

  const nextGeom = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const pt = points[i];
    positions[i * 3] = pt.x;
    positions[i * 3 + 1] = pt.y;
    positions[i * 3 + 2] = pt.z;
  }
  nextGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  nextGeom.setDrawRange(0, count);
  if (count > 0) {
    nextGeom.computeBoundingSphere();
  }
  line.geometry.dispose();
  line.geometry = nextGeom;
}

/**
 * Replaces a Three.js `GridHelper` with updated theme major/minor colors, disposing old GPU buffers.
 */
export function replaceSceneGridHelper(
  scene: THREE.Scene,
  oldGrid: THREE.GridHelper,
  size: number,
  divisions: number,
  majorColor: string,
  minorColor: string,
  zPos: number
): THREE.GridHelper {
  scene.remove(oldGrid);
  oldGrid.geometry.dispose();
  if (Array.isArray(oldGrid.material)) {
    for (const mat of oldGrid.material) mat.dispose();
  } else {
    oldGrid.material.dispose();
  }
  const nextGrid = new THREE.GridHelper(size, divisions, majorColor, minorColor);
  nextGrid.rotation.x = Math.PI / 2;
  nextGrid.position.z = zPos;
  scene.add(nextGrid);
  return nextGrid;
}

/**
 * Constructs Three.js scene, lights, wafer surface, leveling ROI frame,
 * stage trajectory group, multi-row printhead group, and InstancedMesh pools.
 */
export function createWeb3DSceneHandles(
  container: HTMLElement,
  pal: CanvasPalette
): Web3DSceneHandles {
  const width = Math.max(280, container.clientWidth);
  const height = Math.max(230, container.clientHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.web3dBg);
  scene.fog = new THREE.FogExp2(pal.web3dBg, 0.012);

  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 160);
  camera.position.set(11.8, -13.0, 9.4);
  camera.up.set(0, 0, 1);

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
  controls.dampingFactor = 0.08;
  controls.target.set(0, -0.3, 1.3);
  controls.maxDistance = 44;
  controls.minDistance = 2.8;

  scene.add(new THREE.HemisphereLight('#e5f3f5', '#1b353f', 1.05));
  const dirLight1 = new THREE.DirectionalLight('#ffffff', 1.38);
  dirLight1.position.set(10, -12, 18);
  scene.add(dirLight1);
  const dirLight2 = new THREE.DirectionalLight('#8bcac8', 0.72);
  dirLight2.position.set(-12, 10, 8);
  scene.add(dirLight2);

  const gridHelper = new THREE.GridHelper(20, 20, pal.web3dGridMajor, pal.web3dGridMinor);
  gridHelper.rotation.x = Math.PI / 2;
  gridHelper.position.z = -0.55;
  scene.add(gridHelper);

  const waferGeom = new THREE.PlaneGeometry(10.2, 8.2, 56, 44);
  waferGeom.setAttribute(
    'color',
    new THREE.BufferAttribute(new Float32Array(waferGeom.attributes.position.count * 3), 3)
  );
  const waferMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  scene.add(new THREE.Mesh(waferGeom, waferMat));

  const keepoutMat = new THREE.LineBasicMaterial({ color: pal.alertStroke });
  const keepoutBorder = new THREE.LineLoop(new THREE.BufferGeometry(), keepoutMat);
  scene.add(keepoutBorder);

  const levelingRoiMat = new THREE.LineBasicMaterial({
    color: pal.driveStroke,
    transparent: true,
    opacity: 0.92,
  });
  const levelingRoiBorder = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    levelingRoiMat
  );
  scene.add(levelingRoiBorder);

  const fiducialMat = new THREE.LineBasicMaterial({ color: pal.sandStroke });
  const fiducialLines = new THREE.LineSegments(new THREE.BufferGeometry(), fiducialMat);
  scene.add(fiducialLines);

  const stageTrajectoryGroup = new THREE.Group();
  const stageCvMat = new THREE.LineBasicMaterial({ color: pal.sageStroke });
  const stageCvLine = new THREE.Line(new THREE.BufferGeometry(), stageCvMat);
  stageTrajectoryGroup.add(stageCvLine);

  const stageRampMat = new THREE.LineBasicMaterial({ color: pal.sandStroke });
  const stageRampLines = new THREE.LineSegments(new THREE.BufferGeometry(), stageRampMat);
  stageTrajectoryGroup.add(stageRampLines);

  const stageGateMat = new THREE.LineBasicMaterial({
    color: pal.driveStroke,
    transparent: true,
    opacity: 0.65,
  });
  const stageGatePosts = new THREE.LineSegments(new THREE.BufferGeometry(), stageGateMat);
  stageTrajectoryGroup.add(stageGatePosts);
  scene.add(stageTrajectoryGroup);

  const headGroup = new THREE.Group();
  const headBodyGeom = new THREE.BoxGeometry(1.85, 9.2, 1.15);
  const headBodyMat = new THREE.MeshStandardMaterial({
    color: pal.web3dHeadBody,
    metalness: 0.55,
    roughness: 0.32,
    transparent: true,
    opacity: 0.54,
  });
  const headBody = new THREE.Mesh(headBodyGeom, headBodyMat);
  headBody.position.set(0, 0, 0.62);
  headGroup.add(headBody);

  const headEdgeMat = new THREE.LineBasicMaterial({
    color: pal.web3dHeadEdge,
    transparent: true,
    opacity: 0.52,
  });
  const headEdges = new THREE.LineSegments(new THREE.EdgesGeometry(headBodyGeom), headEdgeMat);
  headEdges.position.copy(headBody.position);
  headGroup.add(headEdges);

  const rowRails: RowRailHandle[] = [];
  for (let r = 0; r < MAX_HEAD_ROWS; r += 1) {
    const mat = new THREE.LineBasicMaterial({
      color: pal.driveStroke,
      transparent: true,
      opacity: 0.85,
    });
    const line = new THREE.LineSegments(new THREE.BufferGeometry(), mat);
    headGroup.add(line);
    rowRails.push({ line, mat });
  }

  const nozGeom = new THREE.CylinderGeometry(0.042, 0.03, 0.14, 8);
  nozGeom.rotateX(Math.PI / 2);
  const nozzleMesh = new THREE.InstancedMesh(
    nozGeom,
    new THREE.MeshBasicMaterial({ color: '#ffffff' }),
    MAX_NOZZLE_INSTANCES
  );
  nozzleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  headGroup.add(nozzleMesh);

  const pressureLineMat = new THREE.LineBasicMaterial({ color: pal.sandStroke });
  const pressureLine = new THREE.Line(new THREE.BufferGeometry(), pressureLineMat);
  headGroup.add(pressureLine);
  scene.add(headGroup);

  const rainMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 10, 10),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.18, metalness: 0.1 }),
    MAX_RAIN_INSTANCES
  );
  rainMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rainMesh.frustumCulled = false;
  scene.add(rainMesh);

  const capGeom = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
  capGeom.rotateX(Math.PI / 2);
  const landedMesh = new THREE.InstancedMesh(
    capGeom,
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.12 }),
    MAX_LANDED_INSTANCES
  );
  landedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  landedMesh.frustumCulled = false;
  scene.add(landedMesh);

  return {
    renderer,
    scene,
    camera,
    controls,
    gridHelper,
    gridThemeKey: `${pal.web3dGridMajor}|${pal.web3dGridMinor}`,
    cachedRainNozzleIndices: [],
    headGroup,
    headBody,
    headEdges,
    headBodyMat,
    headEdgeMat,
    rowRails,
    nozzleMesh,
    pressureLine,
    pressureLineMat,
    waferGeom,
    keepoutBorder,
    keepoutMat,
    levelingRoiBorder,
    levelingRoiMat,
    fiducialLines,
    fiducialMat,
    stageTrajectoryGroup,
    stageCvLine,
    stageCvMat,
    stageRampLines,
    stageRampMat,
    stageGatePosts,
    stageGateMat,
    rainMesh,
    landedMesh,
  };
}

export function disposeWeb3DSceneHandles(handles: Web3DSceneHandles): void {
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
