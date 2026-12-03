/**
 * Pure delivery-run state machine, seeded route planner, and integer-cent payouts.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { createSeededRng, SAVE_SEED } from './rng.js';
import { WORLD_BOUNDS } from './physics.js';
import { DEFAULT_ROAD_GRAPH, findShortestPath } from './road-graph.js';
import { WANTED_STATES, clampDt } from './wanted.js';

export const DELIVERY_STATES = Object.freeze({
  IDLE: 'IDLE',
  GOTO_PICKUP: 'GOTO_PICKUP',
  GOTO_DROPOFF: 'GOTO_DROPOFF',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  COOLDOWN: 'COOLDOWN',
});

export const ALLOWED_DELIVERY_TRANSITIONS = Object.freeze({
  [DELIVERY_STATES.IDLE]: Object.freeze([DELIVERY_STATES.IDLE, DELIVERY_STATES.GOTO_PICKUP]),
  [DELIVERY_STATES.GOTO_PICKUP]: Object.freeze([
    DELIVERY_STATES.GOTO_DROPOFF,
    DELIVERY_STATES.FAILED,
    DELIVERY_STATES.IDLE,
  ]),
  [DELIVERY_STATES.GOTO_DROPOFF]: Object.freeze([
    DELIVERY_STATES.COMPLETED,
    DELIVERY_STATES.FAILED,
    DELIVERY_STATES.IDLE,
  ]),
  [DELIVERY_STATES.COMPLETED]: Object.freeze([DELIVERY_STATES.COOLDOWN, DELIVERY_STATES.IDLE]),
  [DELIVERY_STATES.FAILED]: Object.freeze([DELIVERY_STATES.COOLDOWN, DELIVERY_STATES.IDLE]),
  [DELIVERY_STATES.COOLDOWN]: Object.freeze([DELIVERY_STATES.IDLE]),
});

export const DELIVERY_CONFIG = Object.freeze({
  pickupX: -2.15, pickupZ: 78.0, pickupRadius: 3.4, dropoffRadius: 4.2, turnaroundRadius: 7.5,
  maxZoneSpeedMs: 15 / 3.6, // < 15 km/h for pickup & final drop-off
  maxTurnSpeedMs: 100 / 3.6, // intermediate intersection waypoints trigger at driving speed
  minRouteMeters: 300, maxRouteMeters: 600,
  turnMinZ: Math.max(WORLD_BOUNDS.minZ + 8, -305), turnMaxZ: Math.min(WORLD_BOUNDS.maxZ - 8, 305),
  baseCents: 3000, centsPerMeter: 8, cleanBonusPct: 20, speedBonusPct: 15, speedBonusMinFraction: 0.30,
  diminishingWindowSec: 600, diminishingStepPct: 10, diminishingFloorPct: 50,
  timeBaseSec: 40, timePerMeterSec: 0.12, cooldownSec: 20.0, outcomeHoldSec: 0.5, toastSec: 2.8,
});

export function isLegalDeliveryTransition(fromState, toState) {
  const allowed = ALLOWED_DELIVERY_TRANSITIONS[fromState];
  return Boolean(allowed && allowed.includes(toState));
}

export function transitionDelivery(state, toState) {
  if (!isLegalDeliveryTransition(state.status, toState)) {
    throw new Error(`Illegal delivery transition: ${state.status} -> ${toState}`);
  }
  state.status = toState;
}

const NORTH_DEST_IDS = ['n_0_0', 'n_1_0', 'n_1_1', 'n_2_2', 'n_1_3'];
const SOUTH_DEST_IDS = ['n_1_3', 'n_2_3', 'n_1_4', 'n_1_2', 'n_2_4'];

export function generateDeliveryRoute(rng, startZ = DELIVERY_CONFIG.pickupZ, graphArg = null) {
  const graph = graphArg && graphArg.nodes ? graphArg : DEFAULT_ROAD_GRAPH;
  const dir = rng.next() < 0.5 ? -1 : 1; // -1 north (-Z), +1 south (+Z)
  const startX = DELIVERY_CONFIG.pickupX;
  const firstNodeId = dir < 0 ? 'n_0_2' : 'n_0_3';
  const firstNode = graph.nodeById.get(firstNodeId);
  const candidates = dir < 0 ? NORTH_DEST_IDS : SOUTH_DEST_IDS;

  const valid = [];
  for (let i = 0; i < candidates.length; i++) {
    const destId = candidates[i];
    const path = firstNode ? findShortestPath(graph, firstNode.id, destId) : null;
    if (!path || path.waypoints.length < 2) continue;
    const firstLeg = Math.hypot(firstNode.x - startX, firstNode.z - startZ);
    const setback = destId === 'n_1_3' && dir > 0 ? 0 : 18;
    const dist = Math.round(firstLeg + path.distance - setback);
    if (dist >= DELIVERY_CONFIG.minRouteMeters && dist <= DELIVERY_CONFIG.maxRouteMeters) {
      valid.push({ path, setback, dist });
    }
  }

  const chosen = valid.length > 0 ? valid[rng.int(0, valid.length - 1)] : null;
  if (!chosen || !firstNode) {
    const laneX = dir < 0 ? -2.15 : 2.15;
    const destZ = startZ + dir * 320;
    const clampedZ = Math.max(DELIVERY_CONFIG.turnMinZ, Math.min(DELIVERY_CONFIG.turnMaxZ, destZ));
    return {
      direction: dir,
      distanceMeters: Math.round(Math.abs(clampedZ - startZ)),
      stops: [{ x: laneX, z: clampedZ, isTurnaround: false }],
    };
  }

  const stops = [];
  const wps = chosen.path.waypoints;
  for (let i = 0; i < wps.length - 1; i++) {
    stops.push({ x: wps[i].x, z: wps[i].z, isTurnaround: true });
  }
  const prevWp = wps[wps.length - 2];
  const lastWp = wps[wps.length - 1];
  const dx = lastWp.x - prevWp.x;
  const dz = lastWp.z - prevWp.z;
  const segLen = Math.hypot(dx, dz) || 1;
  const fx = dx / segLen;
  const fz = dz / segLen;
  const finalX = lastWp.x - fx * chosen.setback + fz * 1.75;
  const finalZ = lastWp.z - fz * chosen.setback - fx * 1.75;
  stops.push({ x: Number(finalX.toFixed(2)), z: Number(finalZ.toFixed(2)), isTurnaround: false });

  return {
    direction: dir,
    distanceMeters: chosen.dist,
    stops,
  };
}

export function computeDeliveryPayout({
  distanceMeters,
  hadWantedDuringRun,
  timeLeftSec,
  timeLimitSec,
  recentCompletions,
}) {
  const dist = Math.max(0, Math.round(Number.isFinite(distanceMeters) ? distanceMeters : 0));
  const baseCents = DELIVERY_CONFIG.baseCents + Math.floor(DELIVERY_CONFIG.centsPerMeter * dist);
  const cleanBonusCents = hadWantedDuringRun
    ? 0
    : Math.floor((baseCents * DELIVERY_CONFIG.cleanBonusPct) / 100);
  const fracLeft = timeLimitSec > 0 ? timeLeftSec / timeLimitSec : 0;
  const speedBonusCents = fracLeft > DELIVERY_CONFIG.speedBonusMinFraction
    ? Math.floor((baseCents * DELIVERY_CONFIG.speedBonusPct) / 100)
    : 0;
  const grossCents = baseCents + cleanBonusCents + speedBonusCents;
  const recent = Math.max(0, Math.floor(Number.isFinite(recentCompletions) ? recentCompletions : 0));
  const multiplierPct = Math.max(
    DELIVERY_CONFIG.diminishingFloorPct,
    100 - DELIVERY_CONFIG.diminishingStepPct * recent
  );
  const totalCents = Math.floor((grossCents * multiplierPct) / 100);
  return {
    baseCents, cleanBonusCents, speedBonusCents, multiplierPct, totalCents,
  };
}

export function createDeliveryState(seed = SAVE_SEED) {
  return {
    status: DELIVERY_STATES.IDLE,
    rng: createSeededRng((seed ^ 0x6d2b79f5) >>> 0),
    simTime: 0,
    pickupX: DELIVERY_CONFIG.pickupX, pickupZ: DELIVERY_CONFIG.pickupZ,
    stops: [], stopIndex: 0, routeDirection: -1, routeDistanceMeters: 0, remainingMeters: 0,
    timeLimitSec: 0, timeLeftSec: 0, cooldownTimer: 0, outcomeHoldTimer: 0,
    hadWantedDuringRun: false, needsCar: false, completedSimTimes: [],
    runsCompleted: 0, runsFailed: 0,
    lastPayoutCents: 0, lastCleanBonus: false, lastSpeedBonus: false, lastMultiplierPct: 100,
    lastFailReason: '', toastKind: '', toastCents: 0, toastTimer: 0,
  };
}

export function resetDeliveryToIdle(state, hardReset = false, seed = SAVE_SEED) {
  if (state.status !== DELIVERY_STATES.IDLE) {
    transitionDelivery(state, DELIVERY_STATES.IDLE);
  }
  state.stops = [];
  state.stopIndex = 0;
  state.routeDistanceMeters = 0;
  state.remainingMeters = 0;
  state.timeLimitSec = 0;
  state.timeLeftSec = 0;
  state.cooldownTimer = 0;
  state.outcomeHoldTimer = 0;
  state.hadWantedDuringRun = false;
  state.needsCar = false;
  if (hardReset) {
    state.rng = createSeededRng((seed ^ 0x6d2b79f5) >>> 0);
    state.simTime = 0;
    state.completedSimTimes = [];
    state.runsCompleted = 0;
    state.runsFailed = 0;
    state.lastPayoutCents = 0;
    state.lastFailReason = '';
    state.toastKind = '';
    state.toastCents = 0;
    state.toastTimer = 0;
  }
}

function pruneRecentCompletions(state) {
  const cutoff = state.simTime - DELIVERY_CONFIG.diminishingWindowSec;
  while (state.completedSimTimes.length > 0 && state.completedSimTimes[0] < cutoff) {
    state.completedSimTimes.shift();
  }
  return state.completedSimTimes.length;
}

function computeRemainingMeters(state, refX, refZ) {
  if (state.status === DELIVERY_STATES.GOTO_PICKUP) {
    const toPickup = Math.hypot(state.pickupX - refX, state.pickupZ - refZ);
    return Math.round(toPickup + state.routeDistanceMeters);
  }
  if (state.status !== DELIVERY_STATES.GOTO_DROPOFF || state.stopIndex >= state.stops.length) {
    return 0;
  }
  const curStop = state.stops[state.stopIndex];
  let rem = Math.hypot(curStop.x - refX, curStop.z - refZ);
  for (let i = state.stopIndex; i + 1 < state.stops.length; i++) {
    const a = state.stops[i];
    const b = state.stops[i + 1];
    rem += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return Math.round(rem);
}

function beginRun(state, wanted) {
  const route = generateDeliveryRoute(state.rng, state.pickupZ);
  transitionDelivery(state, DELIVERY_STATES.GOTO_PICKUP);
  state.stops = route.stops;
  state.stopIndex = 0;
  state.routeDirection = route.direction;
  state.routeDistanceMeters = route.distanceMeters;
  state.timeLimitSec = Number(
    (DELIVERY_CONFIG.timeBaseSec + DELIVERY_CONFIG.timePerMeterSec * route.distanceMeters).toFixed(2)
  );
  state.timeLeftSec = state.timeLimitSec;
  state.hadWantedDuringRun = Boolean(
    wanted && (wanted.status === WANTED_STATES.WANTED || wanted.status === WANTED_STATES.SEARCHING)
  );
  state.lastFailReason = '';
  state.toastKind = '';
  state.toastTimer = 0;
}

function failRun(state, reason) {
  transitionDelivery(state, DELIVERY_STATES.FAILED);
  state.runsFailed += 1;
  state.lastPayoutCents = 0;
  state.lastFailReason = reason;
  state.cooldownTimer = DELIVERY_CONFIG.cooldownSec;
  state.outcomeHoldTimer = DELIVERY_CONFIG.outcomeHoldSec;
  state.needsCar = false;
  state.toastKind = 'failed';
  state.toastCents = 0;
  state.toastTimer = DELIVERY_CONFIG.toastSec;
}

export function stepDelivery(state, dt, player, car, wanted, missionBlocked = false) {
  const stepDt = clampDt(dt);
  if (stepDt === 0) return state.status;

  state.simTime += stepDt;
  if (state.toastTimer > 0) {
    state.toastTimer = Math.max(0, state.toastTimer - stepDt);
    if (state.toastTimer === 0) state.toastKind = '';
  }

  const isDriving = Boolean(player && player.mode === 'DRIVING');
  const inCarFlow = Boolean(player && (player.mode === 'DRIVING' || player.mode === 'ENTERING'));
  const refX = inCarFlow && car ? car.x : (player ? player.x : 0);
  const refZ = inCarFlow && car ? car.z : (player ? player.z : 0);
  const carSpeedAbs = car ? Math.abs(car.speed) : 0;
  const distToPickup = Math.hypot(refX - state.pickupX, refZ - state.pickupZ);

  if (state.status === DELIVERY_STATES.IDLE) {
    if (missionBlocked) return state.status;
    const canStartFoot = player && player.mode === 'ON_FOOT' && distToPickup <= DELIVERY_CONFIG.pickupRadius;
    const canStartCar = isDriving && distToPickup <= DELIVERY_CONFIG.pickupRadius && carSpeedAbs < DELIVERY_CONFIG.maxZoneSpeedMs;
    if (canStartFoot || canStartCar) {
      beginRun(state, wanted);
      state.needsCar = !isDriving;
      state.remainingMeters = computeRemainingMeters(state, refX, refZ);
    }
    return state.status;
  }

  if (state.status === DELIVERY_STATES.COMPLETED || state.status === DELIVERY_STATES.FAILED) {
    state.cooldownTimer = Math.max(0, state.cooldownTimer - stepDt);
    state.outcomeHoldTimer -= stepDt;
    if (state.outcomeHoldTimer <= 0) {
      transitionDelivery(state, DELIVERY_STATES.COOLDOWN);
    }
    return state.status;
  }

  if (state.status === DELIVERY_STATES.COOLDOWN) {
    state.cooldownTimer -= stepDt;
    if (state.cooldownTimer <= 0) {
      resetDeliveryToIdle(state, false);
    }
    return state.status;
  }

  // Active run (GOTO_PICKUP or GOTO_DROPOFF)
  if (wanted && wanted.status === WANTED_STATES.BUSTED) {
    failRun(state, 'busted');
    return state.status;
  }
  if (wanted && (wanted.status === WANTED_STATES.WANTED || wanted.status === WANTED_STATES.SEARCHING)) {
    state.hadWantedDuringRun = true;
  }

  state.timeLeftSec = Math.max(0, state.timeLeftSec - stepDt);
  if (state.timeLeftSec <= 0) {
    failRun(state, 'timeout');
    return state.status;
  }

  if (state.status === DELIVERY_STATES.GOTO_PICKUP) {
    state.needsCar = !isDriving;
    if (isDriving && distToPickup <= DELIVERY_CONFIG.pickupRadius && carSpeedAbs < DELIVERY_CONFIG.maxZoneSpeedMs) {
      transitionDelivery(state, DELIVERY_STATES.GOTO_DROPOFF);
      state.needsCar = false;
      state.toastKind = 'pickup';
      state.toastCents = 0;
      state.toastTimer = DELIVERY_CONFIG.toastSec;
    }
    state.remainingMeters = computeRemainingMeters(state, refX, refZ);
    return state.status;
  }

  // GOTO_DROPOFF
  state.needsCar = !isDriving;
  const activeStop = state.stops[state.stopIndex];
  if (activeStop && isDriving) {
    const stopDist = Math.hypot(refX - activeStop.x, refZ - activeStop.z);
    const radius = activeStop.isTurnaround ? DELIVERY_CONFIG.turnaroundRadius : DELIVERY_CONFIG.dropoffRadius;
    const maxSpeed = activeStop.isTurnaround ? DELIVERY_CONFIG.maxTurnSpeedMs : DELIVERY_CONFIG.maxZoneSpeedMs;
    if (stopDist <= radius && carSpeedAbs < maxSpeed) {
      if (state.stopIndex + 1 < state.stops.length) {
        state.stopIndex += 1;
      } else {
        const recent = pruneRecentCompletions(state);
        const payout = computeDeliveryPayout({
          distanceMeters: state.routeDistanceMeters,
          hadWantedDuringRun: state.hadWantedDuringRun,
          timeLeftSec: state.timeLeftSec,
          timeLimitSec: state.timeLimitSec,
          recentCompletions: recent,
        });
        state.completedSimTimes.push(state.simTime);
        state.runsCompleted += 1;
        state.lastPayoutCents = payout.totalCents;
        state.lastCleanBonus = payout.cleanBonusCents > 0;
        state.lastSpeedBonus = payout.speedBonusCents > 0;
        state.lastMultiplierPct = payout.multiplierPct;
        if (wanted && Number.isFinite(wanted.walletCents)) {
          wanted.walletCents = Math.max(0, Math.round(wanted.walletCents) + payout.totalCents);
        }
        transitionDelivery(state, DELIVERY_STATES.COMPLETED);
        state.cooldownTimer = DELIVERY_CONFIG.cooldownSec;
        state.outcomeHoldTimer = DELIVERY_CONFIG.outcomeHoldSec;
        state.remainingMeters = 0;
        state.needsCar = false;
        state.toastKind = 'completed';
        state.toastCents = payout.totalCents;
        state.toastTimer = DELIVERY_CONFIG.toastSec;
        return state.status;
      }
    }
  }

  state.remainingMeters = computeRemainingMeters(state, refX, refZ);
  return state.status;
}

export function getActiveDeliveryTarget(state, car) {
  if (!state) return null;
  if (state.status === DELIVERY_STATES.IDLE || state.status === DELIVERY_STATES.GOTO_PICKUP) {
    if (state.status === DELIVERY_STATES.GOTO_PICKUP && state.needsCar && car) {
      return { x: car.x, z: car.z, kind: 'car' };
    }
    return { x: state.pickupX, z: state.pickupZ, kind: 'pickup' };
  }
  if (state.status === DELIVERY_STATES.GOTO_DROPOFF) {
    if (state.needsCar && car) {
      return { x: car.x, z: car.z, kind: 'car' };
    }
    const stop = state.stops[state.stopIndex];
    if (stop) return { x: stop.x, z: stop.z, kind: 'dropoff' };
  }
  return null;
}
