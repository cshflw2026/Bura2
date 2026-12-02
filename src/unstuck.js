/**
 * Pure car unstuck / flip detection and nearest-lane recovery.
 * Zero DOM, zero WebGL, zero per-frame allocations.
 */

import { CAR_START } from './physics.js';
import { DEFAULT_ROAD_GRAPH, isPointInPolyList } from './road-graph.js';

export const UNSTUCK_CONFIG = Object.freeze({
  upsideDownSec: 2.0,
  stuckGasSec: 5.0,
  minMoveDist: 0.35,
  gasThreshold: 0.1,
  edgeEndPad: 2.5,
  carSafeRadius: 1.15,
});

export function createUnstuckState(car = null) {
  return {
    flippedTimer: 0,
    stuckTimer: 0,
    wasGasHeld: false,
    anchorX: car && Number.isFinite(car.x) ? car.x : CAR_START.x,
    anchorZ: car && Number.isFinite(car.z) ? car.z : CAR_START.z,
    available: false,
  };
}

export function resetUnstuckState(state, car = null) {
  state.flippedTimer = 0;
  state.stuckTimer = 0;
  state.wasGasHeld = false;
  state.anchorX = car && Number.isFinite(car.x) ? car.x : CAR_START.x;
  state.anchorZ = car && Number.isFinite(car.z) ? car.z : CAR_START.z;
  state.available = false;
}

export function computeCarRoofNormalY(car) {
  if (!car) return 1;
  const tr = Number.isFinite(car.tiltRoll) ? car.tiltRoll : 0;
  const tp = Number.isFinite(car.tiltPitch) ? car.tiltPitch : 0;
  const br = Number.isFinite(car.bodyRoll) ? car.bodyRoll : 0;
  const bp = Number.isFinite(car.bodyPitch) ? car.bodyPitch : 0;
  return Math.cos(tr + br) * Math.cos(tp + bp);
}

export function stepUnstuckMonitor(state, car, input, dt, isDriving) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (!isDriving || !car) {
    resetUnstuckState(state, car);
    return false;
  }

  const roofY = computeCarRoofNormalY(car);
  if (roofY < 0) {
    state.flippedTimer += stepDt;
  } else {
    state.flippedTimer = 0;
  }

  const gasHeld = Boolean(input && input.throttle > UNSTUCK_CONFIG.gasThreshold);
  if (gasHeld) {
    const cx = Number.isFinite(car.x) ? car.x : state.anchorX;
    const cz = Number.isFinite(car.z) ? car.z : state.anchorZ;
    if (!state.wasGasHeld) {
      state.wasGasHeld = true;
      state.anchorX = cx;
      state.anchorZ = cz;
      state.stuckTimer = 0;
    } else {
      const moved = Math.hypot(cx - state.anchorX, cz - state.anchorZ);
      if (moved >= UNSTUCK_CONFIG.minMoveDist) {
        state.anchorX = cx;
        state.anchorZ = cz;
        state.stuckTimer = 0;
      } else {
        state.stuckTimer += stepDt;
      }
    }
  } else {
    state.wasGasHeld = false;
    state.stuckTimer = 0;
  }

  state.available =
    state.flippedTimer >= UNSTUCK_CONFIG.upsideDownSec ||
    state.stuckTimer >= UNSTUCK_CONFIG.stuckGasSec;
  return state.available;
}

function pointClearOfBuildings(x, z, buildingBoxes, radius) {
  if (!buildingBoxes || buildingBoxes.length === 0) return true;
  for (let i = 0; i < buildingBoxes.length; i++) {
    const b = buildingBoxes[i];
    const cx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x;
    const cz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < radius * radius) return false;
  }
  return true;
}

function angleDiffAbs(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

export function recoverCarToNearestLane(
  car,
  graph = DEFAULT_ROAD_GRAPH,
  buildingBoxes = null,
  state = null
) {
  const cx = Number.isFinite(car.x) ? car.x : CAR_START.x;
  const cz = Number.isFinite(car.z) ? car.z : CAR_START.z;
  const curHeading = Number.isFinite(car.heading) ? car.heading : CAR_START.heading;

  let bestDistSq = Infinity;
  let bestHeadingDiff = Infinity;
  let bestX = CAR_START.x;
  let bestZ = CAR_START.z;
  let bestHeading = CAR_START.heading;

  const edges = graph && graph.edges ? graph.edges : [];
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const minS = Math.min(UNSTUCK_CONFIG.edgeEndPad, e.travelLength * 0.25);
    const maxS = Math.max(minS, e.travelLength - minS);
    const rawS = (cx - e.startX) * e.fx + (cz - e.startZ) * e.fz;
    const s = rawS < minS ? minS : rawS > maxS ? maxS : rawS;
    const px = e.startX + e.fx * s;
    const pz = e.startZ + e.fz * s;

    if (!isPointInPolyList(px, pz, graph.drivablePolys, 0.5)) continue;
    if (!pointClearOfBuildings(px, pz, buildingBoxes, UNSTUCK_CONFIG.carSafeRadius)) continue;

    const dx = cx - px;
    const dz = cz - pz;
    const dSq = dx * dx + dz * dz;
    const hDiff = angleDiffAbs(e.heading, curHeading);

    if (dSq + 0.05 < bestDistSq || (Math.abs(dSq - bestDistSq) <= 0.05 && hDiff < bestHeadingDiff)) {
      bestDistSq = dSq;
      bestHeadingDiff = hDiff;
      bestX = px;
      bestZ = pz;
      bestHeading = e.heading;
    }
  }

  car.x = bestX;
  car.y = 0;
  car.z = bestZ;
  car.heading = bestHeading;
  car.speed = 0;
  car.steerAngle = 0;
  car.bodyRoll = 0;
  car.bodyPitch = 0;
  car.tiltRoll = 0;
  car.tiltPitch = 0;
  car.braking = false;
  car.reversing = false;
  car.colliding = false;

  if (state) resetUnstuckState(state, car);
  return car;
}
