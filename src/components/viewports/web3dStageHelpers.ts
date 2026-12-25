import * as THREE from 'three';
import type {
  CoupledTwinSnapshot,
  NozzleChannelState,
  SubstrateFieldGeometry,
} from '../../contracts/index.ts';
import { mapBmpPixelToDpd, maxDpdForBpp, resolvePaletteDpd } from '../../domains/index.ts';
import {
  createWeb3DSceneHandles,
  disposeWeb3DSceneHandles,
  MAX_HEAD_ROWS,
  MAX_LANDED_INSTANCES,
  MAX_NOZZLE_INSTANCES,
  MAX_RAIN_INSTANCES,
  replaceSceneGridHelper,
  updateLineGeometryPoints,
  waferBowZ,
  Z_EXAG,
  type CanvasPalette,
  type ColorMode3D,
  type Web3DSceneHandles,
} from './web3dSceneFactory.ts';

export {
  createWeb3DSceneHandles,
  disposeWeb3DSceneHandles,
  MAX_LANDED_INSTANCES,
  MAX_NOZZLE_INSTANCES,
  MAX_RAIN_INSTANCES,
  updateLineGeometryPoints,
  waferBowZ,
  Z_EXAG,
  type ColorMode3D,
  type Web3DSceneHandles,
};

export interface Web3DMotionState {
  headX: number;
  dirSign: 1 | -1;
}

/**
 * Computes physical centered X offset [mm] for nozzle row `rowIndex` in a `totalRows` head.
 * Matches Domain 05B (`manifoldHydraulics.ts`) exactly so 4-row heads never collapse rows 1..3.
 */
export function computeRowPhysicalOffsetXMm(
  rowIndex: number,
  totalRows: number,
  rowOffsetMm: number
): number {
  const safeRows = Math.max(1, Math.round(totalRows));
  if (safeRows <= 1) return 0;
  return (rowIndex - (safeRows - 1) * 0.5) * rowOffsetMm;
}

/**
 * Maps real contact-angle-dependent spherical-cap apex height [um] to world Z scale,
 * preserving the 2.15x lateral dot visualization multiplier and macro Z_EXAG factor.
 */
export function computeLandedCapZScaleWorld(wetApexHeightUm: number): number {
  if (!Number.isFinite(wetApexHeightUm) || wetApexHeightUm <= 0) return 0.004;
  return Math.max(0.004, (wetApexHeightUm / 1000) * 2.15 * Z_EXAG);
}

/**
 * Samples nozzle indices for macro Web3D droplet rain in column groups so every physical
 * nozzle row (`0..rows-1`, including Row 1 on 2-row heads and Rows 1 & 3 on 4-row 600 NPI
 * heads) emits falling droplet rain without stride aliasing.
 */
export function sampleMacroRainNozzleIndices(
  nozzles: readonly Pick<NozzleChannelState, 'row'>[],
  rows: number,
  maxSamples = 180
): number[] {
  const nTotal = nozzles.length;
  if (nTotal === 0) return [];
  const safeRows = Math.max(1, Number.isFinite(rows) ? Math.round(rows) : 1);
  const safeMaxSamples = Number.isFinite(maxSamples)
    ? Math.max(safeRows, Math.round(maxSamples))
    : 180;
  const nGroups = Math.ceil(nTotal / safeRows);
  const targetGroups = Math.max(1, Math.floor(safeMaxSamples / safeRows));
  const groupStep = Math.max(1, Math.ceil(nGroups / targetGroups));

  const indices: number[] = [];
  for (let g = 0; g < nGroups; g += groupStep) {
    for (let r = 0; r < safeRows; r += 1) {
      const k = g * safeRows + r;
      if (k < nTotal) {
        indices.push(k);
      }
    }
  }
  return indices;
}

/**
 * Steps one 60 FPS Web3D animation frame: advances printhead along trapezoidal V_x(x),
 * updates yaw pose, gates droplet firing to active zone, and renders scene.
 */
export function stepWeb3DDropletRainFrame(params: {
  handles: Web3DSceneHandles;
  snap: CoupledTwinSnapshot;
  geom: SubstrateFieldGeometry;
  isLight: boolean;
  mode3d: ColorMode3D;
  scanning: boolean;
  dt: number;
  now: number;
  motion: Web3DMotionState;
  dummy: THREE.Object3D;
  colorTmp: THREE.Color;
}): void {
  const {
    handles,
    snap,
    geom,
    isLight,
    mode3d,
    scanning,
    dt,
    now,
    motion,
    dummy,
    colorTmp,
  } = params;

  const traj = snap.stageWindow.trajectory;
  const xTurn = traj.turnaroundHalfSpanMm;

  if (scanning) {
    const instSpeed = Math.max(
      snap.stageWindow.scanSpeedMmS * 0.16,
      traj.speedAtXMm(motion.headX)
    );
    const worldVelocity = (instSpeed / 125) * 4.2;
    motion.headX += motion.dirSign * worldVelocity * dt;
    if (motion.headX >= xTurn) {
      motion.headX = xTurn;
      motion.dirSign = -1;
    } else if (motion.headX <= -xTurn) {
      motion.headX = -xTurn;
      motion.dirSign = 1;
    }
  }

  const headZ = snap.controls.baseStandoffMm * Z_EXAG;
  const yawRad = ((snap.controls.headYawDeg ?? 0) * Math.PI) / 180;
  const visYawRad = yawRad * 18;
  const cosVisYaw = Math.cos(visYawRad);
  const sinVisYaw = Math.sin(visYawRad);

  handles.headGroup.position.set(motion.headX, 0, headZ);
  handles.headGroup.rotation.set(0, 0, visYawRad);

  const nozArr = snap.scale2.nozzles;
  const nTotal = nozArr.length;
  const phases = Math.max(1, snap.preset.geometry.shared_wall_phases);
  const rows = Math.max(1, snap.preset.geometry.rows);
  const sampledRainIndices =
    handles.cachedRainNozzleIndices.length > 0
      ? handles.cachedRainNozzleIndices
      : sampleMacroRainNozzleIndices(nozArr, rows, 180);

  const rowColors = isLight
    ? ['#205b6d', '#a66236', '#356b5c', '#5b5688']
    : ['#7fd4d2', '#e8af7d', '#9cd8b8', '#b8b0e8'];
  const phaseColors = isLight
    ? ['#205b6d', '#9c6b3b', '#356b5c', '#5b5688']
    : ['#7fd4d2', '#e2b686', '#9cd8b8', '#b8b0e8'];
  const cSmall = isLight ? '#205b6d' : '#8bcac8';
  const cMid = isLight ? '#2c767c' : '#73bdb9';
  const cLarge = isLight ? '#3e6965' : '#a8cfc1';
  const cSat = isLight ? '#9e3f44' : '#e58d86';

  const localSpeedMmS = traj.speedAtXMm(motion.headX);
  let rainCount = 0;

  if (snap.scale1.isJetting) {
    for (
      let idxPos = 0;
      idxPos < sampledRainIndices.length && rainCount < MAX_RAIN_INSTANCES - 2;
      idxPos += 1
    ) {
      const k = sampledRainIndices[idxPos];
      const noz = nozArr[k];
      if (!noz.active || noz.isMisfire || noz.effectiveVolumePl <= 0.05) continue;

      const localY = (k / Math.max(1, nTotal - 1) - 0.5) * 8.0;
      const localX = computeRowPhysicalOffsetXMm(noz.row, rows, snap.scale2.rowOffsetMm);

      const launchX = motion.headX + localX * cosVisYaw - localY * sinVisYaw;
      const launchY = localX * sinVisYaw + localY * cosVisYaw;

      let activeRainDpd = noz.dpd;
      if (snap.bmpSummary && snap.controls.bmpConfig?.enabled) {
        const sum = snap.bmpSummary;
        const cfg = snap.controls.bmpConfig;
        const u = launchX / Math.max(0.1, sum.physicalSpanXMm) + 0.5;
        const v = launchY / Math.max(0.1, sum.physicalSpanYMm) + 0.5;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        const ec = Math.min(sum.effectiveCols - 1, Math.floor(u * sum.effectiveCols));
        const er = Math.min(sum.effectiveRows - 1, Math.floor(v * sum.effectiveRows));
        const invRow = Math.max(0, sum.effectiveRows - 1 - er);
        const rx = cfg.transposeXY ? invRow : ec;
        const ry = cfg.transposeXY ? ec : invRow;
        const maxD = Math.min(
          snap.controls.dpd,
          maxDpdForBpp(
            snap.controls.bppMode,
            resolvePaletteDpd(snap.controls.bppMode, snap.preset.waveform.palette_dpd)
          )
        );
        activeRainDpd = mapBmpPixelToDpd(cfg.raster, rx, ry, sum.resolvedPolarity, maxD);
        if (activeRainDpd <= 0) continue;
      } else if (geom.isInsideKeepoutNominal(launchX, launchY)) {
        continue;
      }

      const surfaceZ = waferBowZ(launchX, launchY, snap.controls.waferBowUm);
      const gapWorld = Math.max(0.4, headZ - surfaceZ);
      const dpdScale = Math.cbrt(Math.max(1, activeRainDpd) / Math.max(1, noz.dpd));
      const baseRadiusWorld =
        Math.cbrt(Math.max(0.4, noz.effectiveVolumePl)) * 0.037 * dpdScale;
      const driftFullMm =
        motion.dirSign *
        (localSpeedMmS * snap.scale4.nominalFlightTimeUs * 1e-6 * 2.2 +
          snap.scale4.couetteDriftUm * 1e-3);
      const abcWaveLag = (noz.phase / phases) * 0.22;

      for (let s = 0; s < 4 && rainCount < MAX_RAIN_INSTANCES - 1; s += 1) {
        const rawCycle =
          now * 0.0038 * (noz.effectiveVelocityMS / 5.2) + s * 0.25 - abcWaveLag;
        const prog = ((rawCycle % 1.0) + 1.0) % 1.0;

        dummy.position.set(
          launchX + prog * driftFullMm,
          launchY + prog * (noz.wallDeflectionDeg * 0.045),
          headZ - prog * gapWorld
        );
        dummy.scale.setScalar(baseRadiusWorld);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        handles.rainMesh.setMatrixAt(rainCount, dummy.matrix);

        if (mode3d === 'dual_row') {
          colorTmp.set(rowColors[noz.row % rowColors.length]);
        } else if (mode3d === 'abc_phase') {
          colorTmp.set(phaseColors[noz.phase % phaseColors.length]);
        } else {
          colorTmp.set(noz.dpd >= 3 ? cLarge : noz.dpd === 2 ? cMid : cSmall);
        }
        handles.rainMesh.setColorAt(rainCount, colorTmp);
        rainCount += 1;

        if (snap.scale1.hasSatellite && s % 2 === 0 && rainCount < MAX_RAIN_INSTANCES) {
          const satProg = Math.max(0.02, prog * 0.58);
          dummy.position.set(
            launchX + satProg * driftFullMm * 1.45,
            launchY + 0.015,
            headZ - satProg * gapWorld
          );
          dummy.scale.setScalar(baseRadiusWorld * 0.48);
          dummy.updateMatrix();
          handles.rainMesh.setMatrixAt(rainCount, dummy.matrix);
          colorTmp.set(cSat);
          handles.rainMesh.setColorAt(rainCount, colorTmp);
          rainCount += 1;
        }
      }
    }
  }

  handles.rainMesh.count = rainCount;
  handles.rainMesh.instanceMatrix.needsUpdate = true;
  if (handles.rainMesh.instanceColor) {
    handles.rainMesh.instanceColor.needsUpdate = true;
  }

  handles.controls.update();
  handles.renderer.render(handles.scene, handles.camera);
}

/**
 * Updates 3D Stage Trapezoidal Acceleration / Constant-Velocity / Deceleration Trajectory Ribbon
 * along the front gantry rail (y = -4.38 mm), showing turnaround ±X_turn, ramp segments, and CV gates ±X_cv.
 */
export function updateWeb3DStageTrajectory(
  handles: Web3DSceneHandles,
  snapshot: CoupledTwinSnapshot,
  pal: CanvasPalette,
  showTrajectory: boolean
): void {
  handles.stageTrajectoryGroup.visible = showTrajectory;
  if (!showTrajectory) return;

  const { stageWindow } = snapshot;
  const { trajectory, isConstantVelocityCleared } = stageWindow;
  const yRail = -4.38;
  const zFloor = -0.12;
  const zVelPeak = 1.18;

  const cvPts: THREE.Vector3[] = [];
  const rampPts: THREE.Vector3[] = [];
  const samples = trajectory.samples;

  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    const z = zFloor + s.speedRatio * zVelPeak;
    if (s.phase === 'constant_velocity') {
      cvPts.push(new THREE.Vector3(s.xMm, yRail, z));
    }
    if (i < samples.length - 1) {
      const sNext = samples[i + 1];
      if (s.phase !== 'constant_velocity' || sNext.phase !== 'constant_velocity') {
        const zNext = zFloor + sNext.speedRatio * zVelPeak;
        rampPts.push(
          new THREE.Vector3(s.xMm, yRail, z),
          new THREE.Vector3(sNext.xMm, yRail, zNext)
        );
      }
    }
  }

  if (cvPts.length < 2) {
    const zMid =
      zFloor +
      (trajectory.peakReachedSpeedMmS / Math.max(10, stageWindow.scanSpeedMmS)) * zVelPeak;
    cvPts.push(new THREE.Vector3(-0.02, yRail, zMid), new THREE.Vector3(0.02, yRail, zMid));
  }

  updateLineGeometryPoints(handles.stageCvLine, cvPts);
  handles.stageCvMat.color.set(pal.sageStroke);

  updateLineGeometryPoints(handles.stageRampLines, rampPts);
  handles.stageRampMat.color.set(
    isConstantVelocityCleared ? pal.sandStroke : pal.alertStroke
  );

  const xTurn = trajectory.turnaroundHalfSpanMm;
  const xCv = trajectory.constantVelocityHalfSpanMm;
  const gatePts: THREE.Vector3[] = [
    new THREE.Vector3(-xTurn, yRail, zFloor),
    new THREE.Vector3(xTurn, yRail, zFloor),
    new THREE.Vector3(-xTurn, yRail, zFloor - 0.15),
    new THREE.Vector3(-xTurn, yRail, zFloor + 0.35),
    new THREE.Vector3(xTurn, yRail, zFloor - 0.15),
    new THREE.Vector3(xTurn, yRail, zFloor + 0.35),
  ];

  if (xCv > 0.05) {
    gatePts.push(
      new THREE.Vector3(-xCv, yRail, zFloor),
      new THREE.Vector3(-xCv, yRail, zFloor + zVelPeak),
      new THREE.Vector3(-xCv, yRail, zFloor),
      new THREE.Vector3(-xCv, -3.95, zFloor),
      new THREE.Vector3(xCv, yRail, zFloor),
      new THREE.Vector3(xCv, yRail, zFloor + zVelPeak),
      new THREE.Vector3(xCv, yRail, zFloor),
      new THREE.Vector3(xCv, -3.95, zFloor)
    );
  }

  updateLineGeometryPoints(handles.stageGatePosts, gatePts);
  handles.stageGateMat.color.set(
    isConstantVelocityCleared ? pal.driveStroke : pal.alertStroke
  );
}

/**
 * Synchronizes wafer topography, single printing zone border, glowing leveling ROI frame,
 * corner fiducials, all physical multi-row nozzle rails, manifold droop curve, and
 * contact-angle-accurate landed spherical-cap footprints.
 */
export function syncWeb3DStaticSnapshot(
  handles: Web3DSceneHandles,
  snapshot: CoupledTwinSnapshot,
  geom: SubstrateFieldGeometry,
  pal: CanvasPalette,
  isLight: boolean,
  colorMode: ColorMode3D,
  showTrajectory: boolean
): void {
  handles.scene.background = new THREE.Color(pal.web3dBg);
  handles.scene.fog = new THREE.FogExp2(pal.web3dBg, 0.016);
  const nextGridKey = `${pal.web3dGridMajor}|${pal.web3dGridMinor}`;
  if (handles.gridThemeKey !== nextGridKey) {
    handles.gridHelper = replaceSceneGridHelper(
      handles.scene,
      handles.gridHelper,
      20,
      20,
      pal.web3dGridMajor,
      pal.web3dGridMinor,
      -0.55
    );
    handles.gridThemeKey = nextGridKey;
  }
  handles.headBodyMat.color.set(pal.web3dHeadBody);
  handles.headEdgeMat.color.set(pal.web3dHeadEdge);
  handles.pressureLineMat.color.set(pal.sandStroke);
  handles.keepoutMat.color.set(pal.alertStroke);
  handles.levelingRoiMat.color.set(isLight ? '#0f766e' : '#5eead4');
  handles.fiducialMat.color.set(pal.sandStroke);

  updateWeb3DStageTrajectory(handles, snapshot, pal, showTrajectory);

  const { preset, controls, scale2, scale4, levelingField } = snapshot;
  const rows = Math.max(1, preset.geometry.rows);
  const singleRowMode = rows > 1 && controls.rowMode === 'single_row_collinear';
  const fullRowSpanMm = rows > 1 ? (rows - 1) * scale2.rowOffsetMm : 0;

  const headScaleX = Math.max(0.72, (fullRowSpanMm + 0.85) / 1.85);
  handles.headBody.scale.set(headScaleX, 1, 1);
  handles.headEdges.scale.set(headScaleX, 1, 1);

  const railPalette = isLight
    ? [pal.driveStroke, pal.sandStroke, pal.sageStroke, '#5b5688']
    : [pal.driveStroke, pal.sandStroke, pal.sageStroke, '#b8b0e8'];

  const visibleRowCount = Math.min(rows, MAX_HEAD_ROWS);
  handles.cachedRainNozzleIndices = sampleMacroRainNozzleIndices(scale2.nozzles, rows, 180);

  for (let r = 0; r < handles.rowRails.length; r += 1) {
    const rail = handles.rowRails[r];
    if (r < visibleRowCount) {
      const rx = computeRowPhysicalOffsetXMm(r, rows, scale2.rowOffsetMm);
      updateLineGeometryPoints(rail.line, [
        new THREE.Vector3(rx, -4.2, 0.03),
        new THREE.Vector3(rx, 4.2, 0.03),
      ]);
      rail.mat.color.set(railPalette[r % railPalette.length]);
      rail.mat.opacity = singleRowMode && r !== 0 ? 0.16 : 0.88;
      rail.line.visible = true;
    } else {
      updateLineGeometryPoints(rail.line, []);
      rail.line.visible = false;
    }
  }

  const posAttr = handles.waferGeom.attributes.position as THREE.BufferAttribute;
  const colAttr = handles.waferGeom.attributes.color as THREE.BufferAttribute;
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const inKeep = geom.isInsideKeepoutNominal(x, y);
    const stepRecess = !inKeep ? -0.09 : 0;
    const z = waferBowZ(x, y, controls.waferBowUm) + stepRecess;
    posAttr.setZ(i, z);

    cTmp.set(inKeep ? pal.web3dWaferKeepout : pal.web3dWaferTrench);
    colAttr.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
  }
  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  handles.waferGeom.computeVertexNormals();

  const bx = geom.dieHalfX;
  const by = geom.dieHalfY;
  updateLineGeometryPoints(handles.keepoutBorder, [
    new THREE.Vector3(-bx, -by, waferBowZ(-bx, -by, controls.waferBowUm) + 0.04),
    new THREE.Vector3(bx, -by, waferBowZ(bx, -by, controls.waferBowUm) + 0.04),
    new THREE.Vector3(bx, by, waferBowZ(bx, by, controls.waferBowUm) + 0.04),
    new THREE.Vector3(-bx, by, waferBowZ(-bx, by, controls.waferBowUm) + 0.04),
  ]);

  // Subtle glowing micro-patch ROI frame box matching Pillar 3's active patchSizeMm
  const roiHalf = levelingField.patchSizeMm * 0.5;
  const roiRecess = -0.085;
  const z00 = waferBowZ(-roiHalf, -roiHalf, controls.waferBowUm) + roiRecess;
  const z10 = waferBowZ(roiHalf, -roiHalf, controls.waferBowUm) + roiRecess;
  const z11 = waferBowZ(roiHalf, roiHalf, controls.waferBowUm) + roiRecess;
  const z01 = waferBowZ(-roiHalf, roiHalf, controls.waferBowUm) + roiRecess;
  const roiLift = 0.14;
  updateLineGeometryPoints(handles.levelingRoiBorder, [
    // Bottom perimeter loop
    new THREE.Vector3(-roiHalf, -roiHalf, z00 + 0.015),
    new THREE.Vector3(roiHalf, -roiHalf, z10 + 0.015),
    new THREE.Vector3(roiHalf, -roiHalf, z10 + 0.015),
    new THREE.Vector3(roiHalf, roiHalf, z11 + 0.015),
    new THREE.Vector3(roiHalf, roiHalf, z11 + 0.015),
    new THREE.Vector3(-roiHalf, roiHalf, z01 + 0.015),
    new THREE.Vector3(-roiHalf, roiHalf, z01 + 0.015),
    new THREE.Vector3(-roiHalf, -roiHalf, z00 + 0.015),
    // Top glowing bezel loop
    new THREE.Vector3(-roiHalf, -roiHalf, z00 + roiLift),
    new THREE.Vector3(roiHalf, -roiHalf, z10 + roiLift),
    new THREE.Vector3(roiHalf, -roiHalf, z10 + roiLift),
    new THREE.Vector3(roiHalf, roiHalf, z11 + roiLift),
    new THREE.Vector3(roiHalf, roiHalf, z11 + roiLift),
    new THREE.Vector3(-roiHalf, roiHalf, z01 + roiLift),
    new THREE.Vector3(-roiHalf, roiHalf, z01 + roiLift),
    new THREE.Vector3(-roiHalf, -roiHalf, z00 + roiLift),
    // 4 corner vertical posts
    new THREE.Vector3(-roiHalf, -roiHalf, z00 + 0.015),
    new THREE.Vector3(-roiHalf, -roiHalf, z00 + roiLift),
    new THREE.Vector3(roiHalf, -roiHalf, z10 + 0.015),
    new THREE.Vector3(roiHalf, -roiHalf, z10 + roiLift),
    new THREE.Vector3(roiHalf, roiHalf, z11 + 0.015),
    new THREE.Vector3(roiHalf, roiHalf, z11 + roiLift),
    new THREE.Vector3(-roiHalf, roiHalf, z01 + 0.015),
    new THREE.Vector3(-roiHalf, roiHalf, z01 + roiLift),
  ]);

  const fidPts: THREE.Vector3[] = [];
  const arm = 0.24;
  for (const fid of geom.fiducialsMm) {
    const cz = waferBowZ(fid.xMm, fid.yMm, controls.waferBowUm) + 0.045;
    fidPts.push(
      new THREE.Vector3(fid.xMm - arm, fid.yMm, cz),
      new THREE.Vector3(fid.xMm + arm, fid.yMm, cz),
      new THREE.Vector3(fid.xMm, fid.yMm - arm, cz),
      new THREE.Vector3(fid.xMm, fid.yMm + arm, cz)
    );
  }
  updateLineGeometryPoints(handles.fiducialLines, fidPts);

  const dummy = new THREE.Object3D();
  const nozzles = scale2.nozzles;
  const nVis = Math.min(nozzles.length, MAX_NOZZLE_INSTANCES);

  const rowColors = isLight
    ? ['#205b6d', '#a66236', '#356b5c', '#5b5688']
    : ['#7fd4d2', '#e8af7d', '#9cd8b8', '#b8b0e8'];
  const phaseColors = isLight
    ? ['#205b6d', '#9c6b3b', '#356b5c', '#5b5688']
    : ['#7fd4d2', '#e2b686', '#9cd8b8', '#b8b0e8'];
  const cActive = isLight ? '#205b6d' : '#8bcac8';
  const cDroop = isLight ? '#a2794d' : '#d6b59a';
  const cAlert = isLight ? '#9e3f44' : '#e58d86';
  const cIdle = isLight ? '#8aa1a8' : '#3a5761';

  for (let k = 0; k < nVis; k += 1) {
    const noz = nozzles[k];
    const yPos = (k / Math.max(1, nVis - 1) - 0.5) * 8.0;
    const xOff = computeRowPhysicalOffsetXMm(noz.row, rows, scale2.rowOffsetMm);

    dummy.position.set(xOff, yPos, 0.01);
    dummy.scale.setScalar(noz.active ? 1.14 : 0.72);
    dummy.updateMatrix();
    handles.nozzleMesh.setMatrixAt(k, dummy.matrix);

    const droopPct = (1 - noz.loadEfficiency) * 100;
    if (noz.faultType === 'dead' || noz.isMisfire) {
      cTmp.set(cAlert);
    } else if (!noz.active) {
      cTmp.set(cIdle);
    } else if (colorMode === 'dual_row') {
      cTmp.set(rowColors[noz.row % rowColors.length]);
    } else if (colorMode === 'abc_phase') {
      cTmp.set(phaseColors[noz.phase % phaseColors.length]);
    } else if (droopPct > 9 || noz.latencyVelocityFactor < 0.88) {
      cTmp.set(cDroop);
    } else {
      cTmp.set(cActive);
    }
    handles.nozzleMesh.setColorAt(k, cTmp);
  }
  handles.nozzleMesh.count = nVis;
  handles.nozzleMesh.instanceMatrix.needsUpdate = true;
  if (handles.nozzleMesh.instanceColor) {
    handles.nozzleMesh.instanceColor.needsUpdate = true;
  }

  const curvePts: THREE.Vector3[] = [];
  const samples = 80;
  for (let i = 0; i < samples; i += 1) {
    const idx = Math.min(
      nozzles.length - 1,
      Math.floor((i / (samples - 1)) * nozzles.length)
    );
    const droop = 1 - (nozzles[idx]?.loadEfficiency ?? 1);
    const y = -4.0 + (i / (samples - 1)) * 8.0;
    const z = 1.55 - droop * 2.4;
    curvePts.push(new THREE.Vector3(0, y, z));
  }
  updateLineGeometryPoints(handles.pressureLine, curvePts);

  const dots = scale4.dots;
  const step = Math.max(1, Math.ceil(dots.length / MAX_LANDED_INSTANCES));
  let landedCount = 0;
  const cSage = isLight ? '#3e6965' : '#a8cfc1';

  // Memoize wetApexHeightUm(θ_c) per rounded droplet volume to keep 4500-dot updates < 0.1 ms
  const capZCache = new Map<number, number>();
  const resolveCapZ = (volPl: number): number => {
    const key = Math.round(volPl * 100);
    const cached = capZCache.get(key);
    if (cached !== undefined) return cached;
    const evalW = geom.evaluateDropletWetting(volPl);
    const zVal = computeLandedCapZScaleWorld(evalW.wetApexHeightUm);
    capZCache.set(key, zVal);
    return zVal;
  };

  for (let i = 0; i < dots.length && landedCount < MAX_LANDED_INSTANCES; i += step) {
    const d = dots[i];
    const baseZ =
      waferBowZ(d.xMm, d.yMm, controls.waferBowUm) + (d.inKeepout ? 0.008 : -0.082);
    const rMm = Math.max(0.025, (d.footprintRadiusUm / 1000) * 2.15);
    const hWorld = resolveCapZ(d.volumePl);

    dummy.position.set(d.xMm, d.yMm, baseZ);
    dummy.scale.set(rMm, rMm, hWorld);
    dummy.updateMatrix();
    handles.landedMesh.setMatrixAt(landedCount, dummy.matrix);

    if (d.inKeepout) {
      cTmp.set(cAlert);
    } else if (d.isSatellite) {
      cTmp.set(cDroop);
    } else if (colorMode === 'dual_row') {
      cTmp.set(rowColors[d.row % rowColors.length]);
    } else if (colorMode === 'abc_phase') {
      cTmp.set(phaseColors[d.phase % phaseColors.length]);
    } else if (d.dpd >= 3) {
      cTmp.set(cSage);
    } else {
      cTmp.set(cActive);
    }
    handles.landedMesh.setColorAt(landedCount, cTmp);
    landedCount += 1;
  }

  handles.landedMesh.count = landedCount;
  handles.landedMesh.instanceMatrix.needsUpdate = true;
  if (handles.landedMesh.instanceColor) {
    handles.landedMesh.instanceColor.needsUpdate = true;
  }
}
