/**
 * Pure Street Race state machine, integer-cent entry fee / payout / daily first-clear / DNF rules,
 * and live standings. Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { createSeededRng, SAVE_SEED } from './rng.js';
import { deriveDailySeed } from './day-cycle.js';
import { DEFAULT_ROAD_GRAPH } from './road-graph.js';
import { WANTED_STATES, clampDt } from './wanted.js';
import {
  createRivalPool,
  initRivalsForRace,
  deactivateRaceRivals,
  computeRouteProgressScore,
  stepRaceRivals,
} from './race-ai.js';
import {
  SALT_STREET_RACE,
  RACE_ROUTE_LIMITS,
  generateDailyRaceRoute,
} from './race-routes.js';

export { SALT_STREET_RACE, generateDailyRaceRoute };

export const RACE_STATES = Object.freeze({
  IDLE: 'IDLE',
  COUNTDOWN: 'COUNTDOWN',
  RACING: 'RACING',
  FINISHED: 'FINISHED',
  COOLDOWN: 'COOLDOWN',
});

export const STREET_RACE_CONFIG = Object.freeze({
  startZoneX: RACE_ROUTE_LIMITS.startZoneX,
  startZoneZ: RACE_ROUTE_LIMITS.startZoneZ,
  startZoneRadius: 4.8,
  maxEntrySpeedMs: 5.5,
  entryFeeCents: 2000,
  payoutsCents: Object.freeze({ 1: 9000, 2: 4500, 3: 0 }),
  minRouteMeters: RACE_ROUTE_LIMITS.minRouteMeters,
  maxRouteMeters: RACE_ROUTE_LIMITS.maxRouteMeters,
  minCheckpoints: RACE_ROUTE_LIMITS.minCheckpoints,
  maxCheckpoints: RACE_ROUTE_LIMITS.maxCheckpoints,
  playerCheckpointRadius: 12.0,
  playerFinishRadius: 9.5,
  countdownSec: 3.0,
  goBannerSec: 1.1,
  offRouteMarginMeters: 18.0,
  offRouteTimeoutSec: 20.0,
  stuckSpeedThresholdMs: 0.5,
  stuckTimeoutSec: 8.0,
  exitCarTimeoutSec: 6.0,
  outcomeHoldSec: 3.2,
  cooldownSec: 20.0,
  toastSec: 3.0,
});

function distPointToSegSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

export function createStreetRaceState(baseSeed = SAVE_SEED, dayIndex = 0, graph = DEFAULT_ROAD_GRAPH) {
  const route = generateDailyRaceRoute(baseSeed, dayIndex, graph);
  return {
    status: RACE_STATES.IDLE,
    baseSeed: baseSeed >>> 0,
    currentDayIndex: dayIndex,
    dailyPaidClearDay: -1,
    route,
    rivals: createRivalPool(),
    playerCheckpointIndex: 0,
    countdownTimer: 0,
    countdownDisplay: 0,
    goBannerTimer: 0,
    elapsedMs: 0,
    offRouteTimer: 0,
    offRouteActive: false,
    stuckTimer: 0,
    exitCarTimer: 0,
    cooldownTimer: 0,
    outcomeHoldTimer: 0,
    isFreeReplay: false,
    playerPlace: 1,
    lastPlace: 0,
    lastFinishTimeMs: 0,
    lastPayoutCents: 0,
    lastFailReason: '',
    bestTimeMs: 0,
    isNewBestTime: false,
    racesStarted: 0,
    racesCompleted: 0,
    racesWon: 0,
    toastKind: '',
    toastCents: 0,
    toastTimer: 0,
  };
}

export function syncStreetRaceDay(state, dayIndex, graph = DEFAULT_ROAD_GRAPH) {
  if (!state || state.currentDayIndex === dayIndex) return false;
  state.currentDayIndex = dayIndex;
  if (state.status === RACE_STATES.IDLE || state.status === RACE_STATES.COOLDOWN) {
    state.route = generateDailyRaceRoute(state.baseSeed, dayIndex, graph);
  }
  return true;
}

export function canStartStreetRace(state, player, car, wanted, { missionBlocked = false, deliveryBlocked = false } = {}) {
  if (!state) return { ok: false, reasonKey: 'raceBlockedUnavailable' };
  if (state.status !== RACE_STATES.IDLE) return { ok: false, reasonKey: 'raceBlockedActive' };
  if (missionBlocked) return { ok: false, reasonKey: 'locationBlockedMission' };
  if (deliveryBlocked) return { ok: false, reasonKey: 'locationBlockedDelivery' };
  if (wanted && wanted.status !== WANTED_STATES.CLEAN && wanted.status !== WANTED_STATES.ESCAPED) {
    return { ok: false, reasonKey: 'locationBlockedWanted' };
  }
  if (!car) return { ok: false, reasonKey: 'raceNeedCar' };
  if (!player || player.mode !== 'DRIVING') return { ok: false, reasonKey: 'raceNeedCar' };
  const isReplay = state.dailyPaidClearDay === state.currentDayIndex;
  if (!isReplay && wanted && wanted.walletCents < STREET_RACE_CONFIG.entryFeeCents) {
    return { ok: false, reasonKey: 'raceNotEnoughCash' };
  }
  return { ok: true, reasonKey: '', isReplay };
}

export function tryStartStreetRace(state, player, car, wanted, opts = {}) {
  const check = canStartStreetRace(state, player, car, wanted, opts);
  if (!check.ok) return check;

  const graph = opts.graph || DEFAULT_ROAD_GRAPH;
  if (!state.route || state.route.dayIndex !== state.currentDayIndex) {
    state.route = generateDailyRaceRoute(state.baseSeed, state.currentDayIndex, graph);
  }
  const route = state.route;
  state.isFreeReplay = check.isReplay;
  if (!state.isFreeReplay && wanted) {
    wanted.walletCents = Math.max(0, Math.round(wanted.walletCents) - STREET_RACE_CONFIG.entryFeeCents);
  }

  // Align player car cleanly onto starting grid slot
  car.x = route.playerStart.x;
  car.y = 0;
  car.z = route.playerStart.z;
  car.heading = route.playerStart.heading;
  car.speed = 0;
  car.steerAngle = 0;
  car.slideVx = 0;
  car.slideVz = 0;

  const raceRng = createSeededRng(deriveDailySeed(state.baseSeed, state.currentDayIndex, SALT_STREET_RACE ^ (state.racesStarted + 1)));
  initRivalsForRace(state.rivals, route, car.vehicleId, raceRng);

  state.status = RACE_STATES.COUNTDOWN;
  state.playerCheckpointIndex = 0;
  state.countdownTimer = STREET_RACE_CONFIG.countdownSec;
  state.countdownDisplay = 3;
  state.goBannerTimer = 0;
  state.elapsedMs = 0;
  state.offRouteTimer = 0;
  state.offRouteActive = false;
  state.stuckTimer = 0;
  state.exitCarTimer = 0;
  state.outcomeHoldTimer = 0;
  state.lastPlace = 0;
  state.lastFinishTimeMs = 0;
  state.lastPayoutCents = 0;
  state.lastFailReason = '';
  state.isNewBestTime = false;
  state.playerPlace = 1;
  state.racesStarted += 1;

  return { ok: true, reasonKey: '', isReplay: state.isFreeReplay };
}

function finishRaceWithOutcome(state, place, failReason, wanted) {
  state.status = RACE_STATES.FINISHED;
  state.outcomeHoldTimer = STREET_RACE_CONFIG.outcomeHoldSec;
  state.cooldownTimer = STREET_RACE_CONFIG.cooldownSec;
  state.lastPlace = place;
  state.lastFailReason = failReason || '';
  state.lastFinishTimeMs = failReason ? 0 : Math.max(1, Math.round(state.elapsedMs));

  let payout = 0;
  if (!failReason && !state.isFreeReplay) {
    payout = STREET_RACE_CONFIG.payoutsCents[place] || 0;
    if (wanted && Number.isFinite(wanted.walletCents) && payout > 0) {
      wanted.walletCents = Math.max(0, Math.round(wanted.walletCents) + payout);
    }
    if (place === 1 || place === 2) {
      state.dailyPaidClearDay = state.currentDayIndex;
    }
  }
  state.lastPayoutCents = payout;

  if (!failReason) {
    state.racesCompleted += 1;
    if (place === 1) state.racesWon += 1;
    if (state.bestTimeMs === 0 || state.lastFinishTimeMs < state.bestTimeMs) {
      state.bestTimeMs = state.lastFinishTimeMs;
      state.isNewBestTime = true;
    }
    state.toastKind = place <= 2 ? 'won' : 'finished';
    state.toastCents = payout;
  } else {
    state.toastKind = 'dnf';
    state.toastCents = 0;
  }
  state.toastTimer = STREET_RACE_CONFIG.toastSec;
}

export function isCarInRaceStartZone(state, car) {
  if (!state || !car) return false;
  const dx = car.x - STREET_RACE_CONFIG.startZoneX;
  const dz = car.z - STREET_RACE_CONFIG.startZoneZ;
  return dx * dx + dz * dz <= STREET_RACE_CONFIG.startZoneRadius * STREET_RACE_CONFIG.startZoneRadius &&
    Math.abs(car.speed) <= STREET_RACE_CONFIG.maxEntrySpeedMs;
}

export function stepStreetRace(state, dt, player, car, wanted, { missionBlocked = false, playerWasted = false, graph = DEFAULT_ROAD_GRAPH } = {}) {
  const stepDt = clampDt(dt);
  if (!state || stepDt === 0) return state ? state.status : RACE_STATES.IDLE;

  if (state.toastTimer > 0) {
    state.toastTimer = Math.max(0, state.toastTimer - stepDt);
    if (state.toastTimer === 0) state.toastKind = '';
  }
  if (state.goBannerTimer > 0) {
    state.goBannerTimer = Math.max(0, state.goBannerTimer - stepDt);
  }

  if (state.status === RACE_STATES.IDLE) {
    return state.status;
  }

  if (state.status === RACE_STATES.FINISHED) {
    stepRaceRivals(state.rivals, state.route, car, car ? car.vehicleId : 'starter', state.playerCheckpointIndex + 1, state.elapsedMs, stepDt, graph);
    state.outcomeHoldTimer -= stepDt;
    state.cooldownTimer = Math.max(0, state.cooldownTimer - stepDt);
    if (state.outcomeHoldTimer <= 0) {
      state.status = RACE_STATES.COOLDOWN;
      deactivateRaceRivals(state.rivals);
    }
    return state.status;
  }

  if (state.status === RACE_STATES.COOLDOWN) {
    state.cooldownTimer -= stepDt;
    if (state.cooldownTimer <= 0) {
      state.cooldownTimer = 0;
      state.status = RACE_STATES.IDLE;
      state.route = generateDailyRaceRoute(state.baseSeed, state.currentDayIndex, graph);
    }
    return state.status;
  }

  if (wanted && wanted.status === WANTED_STATES.BUSTED) {
    finishRaceWithOutcome(state, 0, 'dnf_busted', wanted);
    return state.status;
  }
  if (playerWasted || missionBlocked) {
    finishRaceWithOutcome(state, 0, playerWasted ? 'dnf_wasted' : 'dnf_mission', wanted);
    return state.status;
  }

  if (state.status === RACE_STATES.COUNTDOWN) {
    if (car) {
      car.x = state.route.playerStart.x;
      car.z = state.route.playerStart.z;
      car.heading = state.route.playerStart.heading;
      car.speed = 0;
      car.slideVx = 0;
      car.slideVz = 0;
    }
    state.countdownTimer -= stepDt;
    state.countdownDisplay = state.countdownTimer > 2 ? 3 : state.countdownTimer > 1 ? 2 : state.countdownTimer > 0 ? 1 : 0;
    if (state.countdownTimer <= 0) {
      state.countdownTimer = 0;
      state.countdownDisplay = 0;
      state.goBannerTimer = STREET_RACE_CONFIG.goBannerSec;
      state.status = RACE_STATES.RACING;
    }
    return state.status;
  }

  // RACING
  state.elapsedMs += stepDt * 1000;
  const isDriving = Boolean(player && player.mode === 'DRIVING' && car);
  if (!isDriving) {
    state.exitCarTimer += stepDt;
    if (state.exitCarTimer >= STREET_RACE_CONFIG.exitCarTimeoutSec) {
      finishRaceWithOutcome(state, 0, 'dnf_abandoned', wanted);
      return state.status;
    }
  } else {
    state.exitCarTimer = 0;
  }

  if (car && Math.abs(car.speed) < STREET_RACE_CONFIG.stuckSpeedThresholdMs) {
    state.stuckTimer += stepDt;
    if (state.stuckTimer >= STREET_RACE_CONFIG.stuckTimeoutSec) {
      finishRaceWithOutcome(state, 0, 'dnf_stuck', wanted);
      return state.status;
    }
  } else {
    state.stuckTimer = 0;
  }

  const cps = state.route.checkpoints;
  const activeIdx = Math.min(state.playerCheckpointIndex, cps.length - 1);
  const cp = cps[activeIdx];
  const prevX = activeIdx > 0 ? cps[activeIdx - 1].x : cp.prevX;
  const prevZ = activeIdx > 0 ? cps[activeIdx - 1].z : cp.prevZ;

  if (car) {
    let minSq = distPointToSegSq(car.x, car.z, prevX, prevZ, cp.x, cp.z);
    if (activeIdx + 1 < cps.length) {
      const nextCp = cps[activeIdx + 1];
      const nextSq = distPointToSegSq(car.x, car.z, cp.x, cp.z, nextCp.x, nextCp.z);
      if (nextSq < minSq) minSq = nextSq;
    }
    state.offRouteActive = minSq > STREET_RACE_CONFIG.offRouteMarginMeters * STREET_RACE_CONFIG.offRouteMarginMeters;
    if (state.offRouteActive) {
      state.offRouteTimer += stepDt;
      if (state.offRouteTimer >= STREET_RACE_CONFIG.offRouteTimeoutSec) {
        finishRaceWithOutcome(state, 0, 'dnf_offroute', wanted);
        return state.status;
      }
    } else {
      state.offRouteTimer = 0;
    }
  }

  const playerProgress = car
    ? computeRouteProgressScore(car.x, car.z, state.playerCheckpointIndex, cps, false)
    : 0;

  stepRaceRivals(state.rivals, state.route, car, car ? car.vehicleId : 'starter', playerProgress, state.elapsedMs, stepDt, graph);

  if (car) {
    const distCp = Math.hypot(cp.x - car.x, cp.z - car.z);
    const hitRadius = cp.isFinish ? STREET_RACE_CONFIG.playerFinishRadius : STREET_RACE_CONFIG.playerCheckpointRadius;
    if (distCp <= hitRadius) {
      state.playerCheckpointIndex += 1;
      if (state.playerCheckpointIndex >= cps.length) {
        let place = 1;
        for (let i = 0; i < state.rivals.length; i++) {
          if (state.rivals[i].finished && state.rivals[i].finishTimeMs <= state.elapsedMs) {
            place += 1;
          }
        }
        state.playerPlace = place;
        finishRaceWithOutcome(state, place, '', wanted);
        return state.status;
      }
    }
  }

  let aheadCount = 0;
  for (let i = 0; i < state.rivals.length; i++) {
    if (state.rivals[i].finished || state.rivals[i].progressScore > playerProgress) {
      aheadCount += 1;
    }
  }
  state.playerPlace = 1 + aheadCount;
  return state.status;
}
