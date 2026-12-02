/**
 * Pure graph-based ambient traffic planner with intersection FIFO mutex,
 * lane keeping, gap keeping, obstacle braking, seeded streaming, and LOD.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { SAVE_SEED, createSeededRng } from './rng.js';
import { DEFAULT_ROAD_GRAPH } from './road-graph.js';
import { findMatchingEdge } from './road-routing.js';
import { TRAFFIC_VEHICLE_IDS, VEHICLE_CATALOG, getVehicleSpec } from './vehicles.js';
import {
  createIntersectionMutexState,
  stepIntersectionMutex,
  tryEnterIntersection,
  releaseIntersection,
  releaseVehicleFromAllIntersections,
} from './traffic-mutex.js';
import { findNearestAheadGap, stepTrafficContactRecovery } from './traffic-ai.js';

export const TRAFFIC_CONFIG = {
  poolSize: 8,
  targetActive: 6,
  laneOffsetX: 2.15,
  minSpeedMs: 25 / 3.6,
  maxSpeedMs: 45 / 3.6,
  accel: 5.5,
  brakeDecel: 16.0,
  minGapMeters: 7.5,
  carLength: 4.0,
  carRadius: 1.05,
  streetMinZ: -313.0,
  streetMaxZ: 313.0,
  spawnMinAhead: 46.0,
  spawnMaxAhead: 120.0,
  despawnDist: 155.0,
  lodDistance: 40.0,
  lodStepInterval: 0.1,
  variantCount: 9,
};

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function createTrafficCar(slotIndex) {
  const vId = TRAFFIC_VEHICLE_IDS[slotIndex % TRAFFIC_VEHICLE_IDS.length];
  const spec = VEHICLE_CATALOG[vId];
  return {
    id: slotIndex, active: false, lane: 0, dir: -1, edgeId: null, nextEdgeId: null, s: 0,
    phase: 'EDGE', holdingNodeId: null, crossT: 0, crossLen: 10,
    crossStartX: 0, crossStartZ: 0, crossStartH: 0,
    crossCtrlX: 0, crossCtrlZ: 0, crossEndX: 0, crossEndZ: 0, crossEndH: 0,
    x: 0, y: 0, z: 0, heading: Math.PI, speed: 0, targetSpeed: 9.0,
    wheelSpin: 0, steerAngle: 0, braking: false,
    vehicleId: vId,
    colorId: spec.colors[0].id,
    variant: slotIndex % TRAFFIC_CONFIG.variantCount,
    lodAccum: 0, isLodFar: false, bumpTimer: 0,
    slideVx: 0, slideVz: 0, latOffset: 0, crossOffX: 0, crossOffZ: 0,
    contactTimer: 0, recoverTimer: 0, recoverSteer: 0, recoverDir: -1,
    _inContact: false, _contactFront: false, _contactRear: false,
    deadlockBlinkTimer: 0, deadlockBlinkPhase: 0, camOpacity: 1.0,
  };
}

export function createTrafficState(seed = SAVE_SEED, graph = DEFAULT_ROAD_GRAPH) {
  const pool = [];
  for (let i = 0; i < TRAFFIC_CONFIG.poolSize; i++) {
    pool.push(createTrafficCar(i));
  }
  return {
    pool,
    graph,
    mutex: createIntersectionMutexState(graph),
    rng: createSeededRng((seed ^ 0x9E3779B9) >>> 0),
    activeCount: 0,
    spawnCount: 0,
    wheelRadius: 0.43,
  };
}

function extractFocus(focusOrPos, playerCar, player) {
  if (focusOrPos && typeof focusOrPos === 'object') {
    return { x: focusOrPos.x || 0, z: focusOrPos.z || 0 };
  }
  const z = typeof focusOrPos === 'number' ? focusOrPos : 0;
  const x = player && player.visible ? player.x : (playerCar ? playerCar.x : 0);
  return { x, z };
}

function isPointClearForCar(traffic, x, z, minGap, playerCar, player, ignoreId = -1) {
  const minSq = minGap * minGap;
  for (let i = 0; i < traffic.pool.length; i++) {
    const c = traffic.pool[i];
    if (!c.active || c.id === ignoreId) continue;
    const dx = c.x - x;
    const dz = c.z - z;
    if (dx * dx + dz * dz < minSq) return false;
  }
  if (playerCar && (playerCar.x - x) ** 2 + (playerCar.z - z) ** 2 < minSq) return false;
  if (player && player.visible && (player.x - x) ** 2 + (player.z - z) ** 2 < 196) return false;
  return true;
}

function spawnCar(traffic, carSlot, focusX, focusZ, playerCar, player, initialSpread) {
  const edges = traffic.graph.edges;
  let chosen = null;
  let chosenS = 0;

  for (let tries = 0; tries < 14; tries++) {
    const e = edges[traffic.rng.int(0, edges.length - 1)];
    if (e.travelLength < 18) continue;
    const s = traffic.rng.range(6, e.travelLength - 6);
    const sx = e.startX + e.fx * s;
    const sz = e.startZ + e.fz * s;
    const d = Math.hypot(sx - focusX, sz - focusZ);
    if (initialSpread) {
      if (d <= 125) { chosen = e; chosenS = s; break; }
    } else if (d >= TRAFFIC_CONFIG.spawnMinAhead && d <= TRAFFIC_CONFIG.spawnMaxAhead) {
      chosen = e; chosenS = s; break;
    }
  }
  if (!chosen) return false;

  const sx = chosen.startX + chosen.fx * chosenS;
  const sz = chosen.startZ + chosen.fz * chosenS;
  if (!isPointClearForCar(traffic, sx, sz, TRAFFIC_CONFIG.minGapMeters + TRAFFIC_CONFIG.carLength + 4, playerCar, player)) {
    return false;
  }

  const vIdx = traffic.rng.int(0, TRAFFIC_VEHICLE_IDS.length - 1);
  const vId = TRAFFIC_VEHICLE_IDS[vIdx];
  const vSpec = VEHICLE_CATALOG[vId];
  const cIdx = traffic.rng.int(0, vSpec.colors.length - 1);

  carSlot.active = true;
  carSlot.edgeId = chosen.id; carSlot.nextEdgeId = null; carSlot.s = chosenS;
  carSlot.phase = 'EDGE'; carSlot.holdingNodeId = null;
  carSlot.lane = chosen.dir < 0 ? 0 : 1; carSlot.dir = chosen.dir;
  carSlot.x = sx; carSlot.y = 0; carSlot.z = sz; carSlot.heading = chosen.heading;
  carSlot.targetSpeed = traffic.rng.range(TRAFFIC_CONFIG.minSpeedMs, TRAFFIC_CONFIG.maxSpeedMs);
  carSlot.speed = carSlot.targetSpeed * 0.9;
  carSlot.wheelSpin = 0; carSlot.steerAngle = 0; carSlot.braking = false;
  carSlot.vehicleId = vId; carSlot.colorId = vSpec.colors[cIdx].id; carSlot.variant = vIdx * 3 + cIdx;
  carSlot.lodAccum = 0; carSlot.isLodFar = Math.hypot(sx - focusX, sz - focusZ) > TRAFFIC_CONFIG.lodDistance;
  carSlot.bumpTimer = 0; carSlot.slideVx = 0; carSlot.slideVz = 0;
  carSlot.latOffset = 0; carSlot.crossOffX = 0; carSlot.crossOffZ = 0;
  carSlot.contactTimer = 0; carSlot.recoverTimer = 0; carSlot.recoverDir = -1;
  carSlot._inContact = false; carSlot._contactFront = false; carSlot._contactRear = false;
  carSlot.deadlockBlinkTimer = 0; carSlot.deadlockBlinkPhase = 0; carSlot.camOpacity = 1.0;
  traffic.spawnCount += 1;
  return true;
}

export function seedInitialTraffic(traffic, focusOrPos, playerCar, player) {
  const { x: fx, z: fz } = extractFocus(focusOrPos, playerCar, player);
  for (let attempt = 0; attempt < 60 && countActive(traffic) < TRAFFIC_CONFIG.targetActive; attempt++) {
    const slot = findInactiveSlot(traffic);
    if (!slot) break;
    spawnCar(traffic, slot, fx, fz, playerCar, player, true);
  }
  traffic.activeCount = countActive(traffic);
}

function findInactiveSlot(traffic) {
  for (let i = 0; i < traffic.pool.length; i++) {
    if (!traffic.pool[i].active) return traffic.pool[i];
  }
  return null;
}

function countActive(traffic) {
  let n = 0;
  for (let i = 0; i < traffic.pool.length; i++) {
    if (traffic.pool[i].active) n += 1;
  }
  return n;
}

function chooseNextEdge(traffic, edge) {
  const toNode = traffic.graph.nodeById.get(edge.to);
  if (!toNode || toNode.outEdgeIds.length === 0) return null;
  let nonUTurnCount = 0;
  for (let i = 0; i < toNode.outEdgeIds.length; i++) {
    const cand = traffic.graph.edgeById.get(toNode.outEdgeIds[i]);
    if (cand && cand.to !== edge.from) nonUTurnCount += 1;
  }
  const poolCount = nonUTurnCount > 0 ? nonUTurnCount : toNode.outEdgeIds.length;
  let pick = traffic.rng.int(0, poolCount - 1);
  for (let i = 0; i < toNode.outEdgeIds.length; i++) {
    const cand = traffic.graph.edgeById.get(toNode.outEdgeIds[i]);
    if (!cand) continue;
    if (nonUTurnCount > 0 && cand.to === edge.from) continue;
    if (pick === 0) return cand;
    pick -= 1;
  }
  return traffic.graph.edgeById.get(toNode.outEdgeIds[0]) || null;
}

function updateSingleTrafficCar(traffic, c, stepDt, focusX, focusZ, playerCar, player, pedestrians, police) {
  if (c.bumpTimer > 0) c.bumpTimer = Math.max(0, c.bumpTimer - stepDt);

  if (!c.edgeId) {
    const matched = findMatchingEdge(traffic.graph, c.x, c.z, c.dir);
    if (matched) {
      c.edgeId = matched.edge.id;
      c.s = matched.s;
      c.phase = 'EDGE';
    }
  }
  const edge = c.edgeId ? traffic.graph.edgeById.get(c.edgeId) : null;
  if (!edge) return;

  const wasInContact = Boolean(c._inContact);
  let centerGap = findNearestAheadGap(traffic, c, playerCar, player, pedestrians, police);
  if (stepTrafficContactRecovery(traffic, c, edge, stepDt, centerGap)) {
    c.isLodFar = Math.hypot(c.x - focusX, c.z - focusZ) > TRAFFIC_CONFIG.lodDistance;
    return;
  }

  let waitingMutex = false;

  if (c.phase === 'EDGE') {
    const remToStop = Math.max(0, edge.travelLength - c.s);
    if (remToStop <= 2.4) {
      const nextEdge = chooseNextEdge(traffic, edge);
      const exitClear = nextEdge && isPointClearForCar(traffic, nextEdge.startX, nextEdge.startZ, 6.2, playerCar, player, c.id);
      if (exitClear && tryEnterIntersection(traffic.mutex, edge.to, c.id)) {
        const node = traffic.graph.nodeById.get(edge.to);
        c.phase = 'CROSSING';
        c.holdingNodeId = edge.to;
        c.nextEdgeId = nextEdge.id;
        c.crossStartX = c.x;
        c.crossStartZ = c.z;
        c.crossStartH = c.heading;
        c.crossEndX = nextEdge.startX;
        c.crossEndZ = nextEdge.startZ;
        c.crossEndH = nextEdge.heading;
        c.crossCtrlX = node.x + (c.crossStartX - node.x + c.crossEndX - node.x) * 0.35;
        c.crossCtrlZ = node.z + (c.crossStartZ - node.z + c.crossEndZ - node.z) * 0.35;
        c.crossLen = Math.max(3.0, Math.hypot(c.crossEndX - c.crossStartX, c.crossEndZ - c.crossStartZ) * 1.12);
        c.crossT = 0;
      } else {
        waitingMutex = true;
        centerGap = Math.min(centerGap, remToStop + TRAFFIC_CONFIG.carLength * 0.72);
      }
    }
  }

  const bumperGap = centerGap - TRAFFIC_CONFIG.carLength;
  let desiredSpeed = c.bumpTimer > 0 || waitingMutex ? 0.0 : c.targetSpeed;
  if (c.phase === 'CROSSING') desiredSpeed = Math.min(desiredSpeed, 8.8);
  c.braking = c.bumpTimer > 0;

  if (bumperGap < TRAFFIC_CONFIG.minGapMeters * 1.9) {
    if (bumperGap <= TRAFFIC_CONFIG.minGapMeters) {
      desiredSpeed = 0.0;
      c.braking = true;
    } else {
      const frac = (bumperGap - TRAFFIC_CONFIG.minGapMeters) / (TRAFFIC_CONFIG.minGapMeters * 0.9);
      desiredSpeed = Math.min(desiredSpeed, c.targetSpeed * frac);
      if (desiredSpeed < c.speed - 0.35) c.braking = true;
    }
  }

  const decelRate = (c.bumpTimer > 0 && bumperGap > TRAFFIC_CONFIG.minGapMeters)
    ? 3.2
    : TRAFFIC_CONFIG.brakeDecel;
  if (c.speed < desiredSpeed) {
    c.speed = Math.min(desiredSpeed, c.speed + TRAFFIC_CONFIG.accel * stepDt);
  } else if (c.speed > desiredSpeed) {
    c.speed = Math.max(desiredSpeed, c.speed - decelRate * stepDt);
    c.braking = true;
  }

  let maxMove = c.speed * stepDt;
  const maxAllowedStep = Math.max(0, centerGap - (TRAFFIC_CONFIG.carLength + 0.55));
  if (maxMove > maxAllowedStep) {
    maxMove = maxAllowedStep;
    c.braking = true;
  }

  let slideDx = 0;
  let slideDz = 0;
  if (c.slideVx || c.slideVz) {
    slideDx = c.slideVx * stepDt;
    slideDz = c.slideVz * stepDt;
    const damp = Math.exp(-7.5 * stepDt);
    c.slideVx *= damp;
    c.slideVz *= damp;
  }

  if (c.phase === 'EDGE') {
    const slideAlong = slideDx * edge.fx + slideDz * edge.fz;
    const slideLat = -slideDx * edge.fz + slideDz * edge.fx;
    const minS = c.s < 0 ? Math.max(-3.6, c.s) : 0;
    c.s = Math.max(minS, Math.min(edge.travelLength, c.s + maxMove + slideAlong));
    const latDecay = wasInContact ? 1.0 : Math.exp(-2.8 * stepDt);
    c.latOffset = Math.max(-2.6, Math.min(2.6, (c.latOffset || 0) * latDecay + slideLat));
    c.x = edge.startX + edge.fx * c.s - edge.fz * c.latOffset;
    c.z = edge.startZ + edge.fz * c.s + edge.fx * c.latOffset;
    c.heading = edge.heading;
    c.dir = edge.dir;
    c.lane = edge.dir < 0 ? 0 : 1;
  } else {
    c.crossT = Math.min(1, c.crossT + maxMove / c.crossLen);
    const t = c.crossT;
    const inv = 1 - t;
    const offDecay = Math.exp(-3.0 * stepDt);
    c.crossOffX = (c.crossOffX || 0) * offDecay + slideDx;
    c.crossOffZ = (c.crossOffZ || 0) * offDecay + slideDz;
    c.x = inv * inv * c.crossStartX + 2 * inv * t * c.crossCtrlX + t * t * c.crossEndX + c.crossOffX;
    c.z = inv * inv * c.crossStartZ + 2 * inv * t * c.crossCtrlZ + t * t * c.crossEndZ + c.crossOffZ;
    c.heading = c.crossStartH + wrapAngle(c.crossEndH - c.crossStartH) * t;
    if (c.crossT >= 1.0) {
      releaseIntersection(traffic.mutex, c.holdingNodeId, c.id);
      c.holdingNodeId = null; c.edgeId = c.nextEdgeId; c.nextEdgeId = null;
      c.phase = 'EDGE'; c.s = 0; c.latOffset = 0; c.crossOffX = 0; c.crossOffZ = 0;
      const next = traffic.graph.edgeById.get(c.edgeId);
      if (next) {
        c.x = next.startX; c.z = next.startZ;
        c.heading = next.heading; c.dir = next.dir; c.lane = next.dir < 0 ? 0 : 1;
      }
    }
  }

  const wRad = getVehicleSpec(c.vehicleId).handling.wheelRadius;
  c.wheelSpin += maxMove / wRad;
  c.isLodFar = Math.hypot(c.x - focusX, c.z - focusZ) > TRAFFIC_CONFIG.lodDistance;
}

export function stepTraffic(traffic, dt, focusOrPos, playerCar, player, pedestrians, police = null) {
  const frameDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (frameDt === 0) return;

  const { x: focusX, z: focusZ } = extractFocus(focusOrPos, playerCar, player);
  stepIntersectionMutex(traffic.mutex, frameDt);

  for (let i = 0; i < traffic.pool.length; i++) {
    const c = traffic.pool[i];
    if (!c.active) continue;
    if (Math.hypot(c.x - focusX, c.z - focusZ) > TRAFFIC_CONFIG.despawnDist) {
      releaseVehicleFromAllIntersections(traffic.mutex, c.id);
      c.holdingNodeId = null;
      c.active = false;
    }
  }

  let active = countActive(traffic);
  if (active < TRAFFIC_CONFIG.targetActive) {
    for (let attempt = 0; attempt < 6 && active < TRAFFIC_CONFIG.targetActive; attempt++) {
      const slot = findInactiveSlot(traffic);
      if (!slot) break;
      if (spawnCar(traffic, slot, focusX, focusZ, playerCar, player, false)) active += 1;
    }
  }

  for (let i = 0; i < traffic.pool.length; i++) {
    const c = traffic.pool[i];
    if (!c.active) continue;
    c.isLodFar = Math.hypot(c.x - focusX, c.z - focusZ) > TRAFFIC_CONFIG.lodDistance;
    if (c.isLodFar) {
      c.lodAccum += frameDt;
      if (c.lodAccum < TRAFFIC_CONFIG.lodStepInterval) continue;
      const stepDt = Math.min(0.15, c.lodAccum);
      c.lodAccum = 0;
      updateSingleTrafficCar(traffic, c, stepDt, focusX, focusZ, playerCar, player, pedestrians, police);
    } else {
      c.lodAccum = 0;
      updateSingleTrafficCar(traffic, c, frameDt, focusX, focusZ, playerCar, player, pedestrians, police);
    }
  }

  traffic.activeCount = active;
}
