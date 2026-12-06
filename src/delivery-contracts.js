/**
 * Pure daily Fish Market delivery contracts (3 seeded contracts/day, 300-900m,
 * modifiers STANDARD / FRAGILE / RUSH / DISCREET, 10-min diminishing returns,
 * once-per-day completion lock per contract, isolated from free-roam delivery.js).
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { createSeededRng, SAVE_SEED } from './rng.js';
import { deriveDailySeed } from './day-cycle.js';
import { DEFAULT_ROAD_GRAPH, findShortestPath } from './road-graph.js';
import { WANTED_STATES, clampDt } from './wanted.js';

export const SALT_DELIVERY_CONTRACTS = 0x44434f4e; // 'DCON'

export const CONTRACT_STATES = Object.freeze({
  IDLE: 'IDLE', ACTIVE: 'ACTIVE', COMPLETED: 'COMPLETED', FAILED: 'FAILED',
});

export const CONTRACT_MODIFIERS = Object.freeze({
  STANDARD: Object.freeze({
    id: 'STANDARD', labelKey: 'contractModStandard', descKey: 'contractModDescStandard',
    riskPct: 100, timeScale: 1.0, maxBumps: 99, forbidWanted: false,
  }),
  FRAGILE: Object.freeze({
    id: 'FRAGILE', labelKey: 'contractModFragile', descKey: 'contractModDescFragile',
    riskPct: 120, timeScale: 1.05, maxBumps: 3, forbidWanted: false,
  }),
  RUSH: Object.freeze({
    id: 'RUSH', labelKey: 'contractModRush', descKey: 'contractModDescRush',
    riskPct: 130, timeScale: 0.72, maxBumps: 99, forbidWanted: false,
  }),
  DISCREET: Object.freeze({
    id: 'DISCREET', labelKey: 'contractModDiscreet', descKey: 'contractModDescDiscreet',
    riskPct: 125, timeScale: 1.0, maxBumps: 99, forbidWanted: true,
  }),
});

export const CONTRACTS_CONFIG = Object.freeze({
  boardX: -7.6, boardZ: 46.2, boardRadius: 3.4,
  pickupRoadX: -2.15, pickupRoadZ: 46.2,
  dropoffRadius: 4.5, turnaroundRadius: 8.5,
  maxDropoffSpeedMs: 18 / 3.6, maxTurnSpeedMs: 110 / 3.6,
  minDistanceMeters: 300, maxDistanceMeters: 900,
  baseCents: 3000, centsPerMeter: 8,
  timeBaseSec: 40, timePerMeterSec: 0.12,
  diminishingWindowSec: 600, diminishingStepPct: 10, diminishingFloorPct: 50,
  bumpDebounceSec: 1.0, outcomeHoldSec: 1.4, toastSec: 3.0,
});

const DESTINATION_CATALOG = Object.freeze([
  Object.freeze({ nodeId: 'n_0_0', zoneKey: 'zoneNorthHarbor', cargoKey: 'cargoFishCrate' }),
  Object.freeze({ nodeId: 'n_1_0', zoneKey: 'zoneNorthGate', cargoKey: 'cargoOliveOil' }),
  Object.freeze({ nodeId: 'n_2_0', zoneKey: 'zoneHilltopWarehouse', cargoKey: 'cargoWineCases' }),
  Object.freeze({ nodeId: 'n_1_1', zoneKey: 'zoneOldSquare', cargoKey: 'cargoIceBoxes' }),
  Object.freeze({ nodeId: 'n_2_1', zoneKey: 'zoneEastTerrace', cargoKey: 'cargoFreshCatch' }),
  Object.freeze({ nodeId: 'n_1_2', zoneKey: 'zoneCentralMarket', cargoKey: 'cargoOysters' }),
  Object.freeze({ nodeId: 'n_2_2', zoneKey: 'zoneUpperQuarter', cargoKey: 'cargoDryFig' }),
  Object.freeze({ nodeId: 'n_0_4', zoneKey: 'zoneSouthPier', cargoKey: 'cargoSaltSacks' }),
  Object.freeze({ nodeId: 'n_1_4', zoneKey: 'zoneSouthCourt', cargoKey: 'cargoSeaBass' }),
  Object.freeze({ nodeId: 'n_2_4', zoneKey: 'zoneEastDock', cargoKey: 'cargoBoatParts' }),
  Object.freeze({ nodeId: 'n_1_3', zoneKey: 'zoneLowerAlley', cargoKey: 'cargoSpices' }),
  Object.freeze({ nodeId: 'n_2_3', zoneKey: 'zoneInlandYard', cargoKey: 'cargoAnchovy' }),
]);

export function computeContractPayout({ distanceMeters, modifierId, recentCompletions }) {
  const mod = CONTRACT_MODIFIERS[modifierId] || CONTRACT_MODIFIERS.STANDARD;
  const dist = Math.max(0, Math.round(Number.isFinite(distanceMeters) ? distanceMeters : 0));
  const baseCents = CONTRACTS_CONFIG.baseCents + CONTRACTS_CONFIG.centsPerMeter * dist;
  const grossCents = Math.floor((baseCents * mod.riskPct) / 100);
  const recent = Math.max(0, Math.floor(Number.isFinite(recentCompletions) ? recentCompletions : 0));
  const multiplierPct = Math.max(
    CONTRACTS_CONFIG.diminishingFloorPct,
    100 - CONTRACTS_CONFIG.diminishingStepPct * recent
  );
  const totalCents = Math.floor((grossCents * multiplierPct) / 100);
  return {
    baseCents,
    riskPct: mod.riskPct,
    grossCents,
    multiplierPct,
    totalCents,
  };
}

export function generateDailyContracts(baseSeed = SAVE_SEED, dayIndex = 0, graphArg = null) {
  const graph = graphArg && graphArg.nodes ? graphArg : DEFAULT_ROAD_GRAPH;
  const dailySeed = deriveDailySeed(baseSeed, dayIndex, SALT_DELIVERY_CONTRACTS);
  const rng = createSeededRng(dailySeed);

  const validPools = [];
  for (let i = 0; i < DESTINATION_CATALOG.length; i++) {
    const dest = DESTINATION_CATALOG[i];
    const destNode = graph.nodeById.get(dest.nodeId);
    if (!destNode) continue;
    const goNorth = destNode.z <= CONTRACTS_CONFIG.pickupRoadZ;
    const entryId = goNorth ? 'n_0_2' : 'n_0_3';
    const entryNode = graph.nodeById.get(entryId);
    if (!entryNode) continue;
    const path = findShortestPath(graph, entryNode.id, dest.nodeId);
    if (!path || path.waypoints.length < 2) continue;

    const firstLeg = Math.hypot(entryNode.x - CONTRACTS_CONFIG.pickupRoadX, entryNode.z - CONTRACTS_CONFIG.pickupRoadZ);
    const totalDist = Math.round(firstLeg + path.distance);
    if (totalDist < CONTRACTS_CONFIG.minDistanceMeters || totalDist > CONTRACTS_CONFIG.maxDistanceMeters) {
      continue;
    }

    const stops = [];
    for (let w = 0; w < path.waypoints.length - 1; w++) {
      stops.push({ x: path.waypoints[w].x, z: path.waypoints[w].z, isTurnaround: true });
    }
    const prevWp = path.waypoints[path.waypoints.length - 2];
    const lastWp = path.waypoints[path.waypoints.length - 1];
    const dx = lastWp.x - prevWp.x;
    const dz = lastWp.z - prevWp.z;
    const segLen = Math.hypot(dx, dz) || 1;
    const fx = dx / segLen;
    const fz = dz / segLen;
    const setback = 14;
    const finalX = Number((lastWp.x - fx * setback + fz * 1.75).toFixed(2));
    const finalZ = Number((lastWp.z - fz * setback - fx * 1.75).toFixed(2));
    stops.push({ x: finalX, z: finalZ, isTurnaround: false });

    validPools.push({
      destNodeId: dest.nodeId,
      zoneKey: dest.zoneKey,
      cargoKey: dest.cargoKey,
      distanceMeters: Math.max(CONTRACTS_CONFIG.minDistanceMeters, Math.min(CONTRACTS_CONFIG.maxDistanceMeters, totalDist - setback)),
      stops,
    });
  }

  // Deterministic Fisher-Yates shuffle on valid destinations
  for (let i = validPools.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = validPools[i];
    validPools[i] = validPools[j];
    validPools[j] = tmp;
  }

  const riskOptions = ['FRAGILE', 'RUSH', 'DISCREET'];
  const jSwap = rng.int(0, 2);
  const chosenMods = ['STANDARD', riskOptions[jSwap], riskOptions[(jSwap + 1 + rng.int(0, 1)) % 3]];

  const contracts = [];
  for (let slot = 0; slot < 3; slot++) {
    const src = validPools[slot % validPools.length];
    const modId = chosenMods[slot];
    const mod = CONTRACT_MODIFIERS[modId];
    const payout = computeContractPayout({
      distanceMeters: src.distanceMeters,
      modifierId: modId,
      recentCompletions: 0,
    });
    const timeLimitSec = Number(
      ((CONTRACTS_CONFIG.timeBaseSec + CONTRACTS_CONFIG.timePerMeterSec * src.distanceMeters) * mod.timeScale).toFixed(1)
    );
    contracts.push({
      id: `d${dayIndex}_c${slot}`, slot, dayIndex,
      destNodeId: src.destNodeId, zoneKey: src.zoneKey, cargoKey: src.cargoKey,
      modifierId: modId, distanceMeters: src.distanceMeters, timeLimitSec,
      basePayoutCents: payout.grossCents, maxBumps: mod.maxBumps,
      forbidWanted: mod.forbidWanted, stops: src.stops,
    });
  }
  return contracts;
}

export function createContractsState(baseSeed = SAVE_SEED, dayIndex = 0, graph = DEFAULT_ROAD_GRAPH) {
  return {
    status: CONTRACT_STATES.IDLE, baseSeed: baseSeed >>> 0,
    currentDayIndex: dayIndex, simTime: 0,
    dailyContracts: generateDailyContracts(baseSeed, dayIndex, graph),
    completedDayIndex: dayIndex, completedContractIds: [], completedSimTimes: [],
    activeContract: null, stopIndex: 0, timeLeftSec: 0,
    bumps: 0, bumpCooldownTimer: 0, needsCar: false, remainingMeters: 0,
    outcomeHoldTimer: 0, lastPayoutCents: 0, lastMultiplierPct: 100, lastFailReason: '',
    contractsCompleted: 0, contractsFailed: 0,
    toastKind: '', toastCents: 0, toastTimer: 0,
  };
}

export function syncContractsDay(state, dayIndex, graph = DEFAULT_ROAD_GRAPH) {
  if (!state || state.currentDayIndex === dayIndex) return false;
  state.currentDayIndex = dayIndex;
  if (state.completedDayIndex !== dayIndex) {
    state.completedDayIndex = dayIndex;
    state.completedContractIds = [];
  }
  if (state.status === CONTRACT_STATES.IDLE) {
    state.dailyContracts = generateDailyContracts(state.baseSeed, dayIndex, graph);
  }
  return true;
}

function pruneRecentContractTimes(state) {
  const cutoff = state.simTime - CONTRACTS_CONFIG.diminishingWindowSec;
  while (state.completedSimTimes.length > 0 && state.completedSimTimes[0] < cutoff) {
    state.completedSimTimes.shift();
  }
  return state.completedSimTimes.length;
}

export function getContractDiminishingPct(state) {
  if (!state) return 100;
  const recent = pruneRecentContractTimes(state);
  return Math.max(
    CONTRACTS_CONFIG.diminishingFloorPct,
    100 - CONTRACTS_CONFIG.diminishingStepPct * recent
  );
}

export function isContractCompletedToday(state, contractId) {
  if (!state || state.completedDayIndex !== state.currentDayIndex) return false;
  return state.completedContractIds.includes(contractId);
}

export function canAcceptContract(state, contractId, wanted, { missionBlocked = false, deliveryBlocked = false, raceBlocked = false } = {}) {
  if (!state) return { ok: false, reasonKey: 'contractUnavailable' };
  if (state.status !== CONTRACT_STATES.IDLE) return { ok: false, reasonKey: 'contractAlreadyActive' };
  if (missionBlocked) return { ok: false, reasonKey: 'locationBlockedMission' };
  if (deliveryBlocked) return { ok: false, reasonKey: 'locationBlockedDelivery' };
  if (raceBlocked) return { ok: false, reasonKey: 'contractBlockedRace' };
  if (wanted && wanted.status !== WANTED_STATES.CLEAN && wanted.status !== WANTED_STATES.ESCAPED) {
    return { ok: false, reasonKey: 'locationBlockedWanted' };
  }
  if (isContractCompletedToday(state, contractId)) {
    return { ok: false, reasonKey: 'contractAlreadyDone' };
  }
  const found = state.dailyContracts.find((c) => c.id === contractId);
  if (!found) return { ok: false, reasonKey: 'contractUnavailable' };
  return { ok: true, reasonKey: '', contract: found };
}

export function acceptDailyContract(state, contractId, player, wanted, opts = {}) {
  const check = canAcceptContract(state, contractId, wanted, opts);
  if (!check.ok) return check;
  const c = check.contract;
  state.status = CONTRACT_STATES.ACTIVE;
  state.activeContract = c;
  state.stopIndex = 0;
  state.timeLeftSec = c.timeLimitSec;
  state.bumps = 0;
  state.bumpCooldownTimer = 0;
  state.needsCar = !(player && player.mode === 'DRIVING');
  state.remainingMeters = c.distanceMeters;
  state.lastFailReason = '';
  state.lastPayoutCents = 0;
  return { ok: true, reasonKey: '', contract: c };
}

function failContract(state, reason) {
  state.status = CONTRACT_STATES.FAILED;
  state.contractsFailed += 1;
  state.lastPayoutCents = 0;
  state.lastFailReason = reason;
  state.outcomeHoldTimer = CONTRACTS_CONFIG.outcomeHoldSec;
  state.needsCar = false;
  state.toastKind = 'contract_failed';
  state.toastCents = 0;
  state.toastTimer = CONTRACTS_CONFIG.toastSec;
}

export function stepDeliveryContracts(state, dt, player, car, wanted, { missionBlocked = false, carBumped = false, graph = DEFAULT_ROAD_GRAPH } = {}) {
  const stepDt = clampDt(dt);
  if (!state || stepDt === 0) return state ? state.status : CONTRACT_STATES.IDLE;

  state.simTime += stepDt;
  if (state.toastTimer > 0) {
    state.toastTimer = Math.max(0, state.toastTimer - stepDt);
    if (state.toastTimer === 0) state.toastKind = '';
  }

  if (state.status === CONTRACT_STATES.IDLE) return state.status;

  if (state.status === CONTRACT_STATES.COMPLETED || state.status === CONTRACT_STATES.FAILED) {
    state.outcomeHoldTimer -= stepDt;
    if (state.outcomeHoldTimer <= 0) {
      state.status = CONTRACT_STATES.IDLE;
      state.activeContract = null;
      state.remainingMeters = 0;
      state.dailyContracts = generateDailyContracts(state.baseSeed, state.currentDayIndex, graph);
    }
    return state.status;
  }

  // ACTIVE contract
  if (wanted && wanted.status === WANTED_STATES.BUSTED) {
    failContract(state, 'busted');
    return state.status;
  }
  if (missionBlocked) {
    failContract(state, 'mission');
    return state.status;
  }

  const c = state.activeContract;
  if (!c) {
    failContract(state, 'cancelled');
    return state.status;
  }

  if (c.forbidWanted && wanted && (wanted.status === WANTED_STATES.WANTED || wanted.status === WANTED_STATES.SEARCHING)) {
    failContract(state, 'contract_wanted');
    return state.status;
  }

  state.timeLeftSec = Math.max(0, state.timeLeftSec - stepDt);
  if (state.timeLeftSec <= 0) {
    failContract(state, 'timeout');
    return state.status;
  }

  if (state.bumpCooldownTimer > 0) {
    state.bumpCooldownTimer = Math.max(0, state.bumpCooldownTimer - stepDt);
  }
  const isDriving = Boolean(player && player.mode === 'DRIVING');
  state.needsCar = !isDriving;

  if (isDriving && car && (carBumped || car.colliding) && state.bumpCooldownTimer <= 0) {
    state.bumps += 1;
    state.bumpCooldownTimer = CONTRACTS_CONFIG.bumpDebounceSec;
    if (state.bumps > c.maxBumps) {
      failContract(state, 'contract_damaged');
      return state.status;
    }
  }

  const refX = isDriving && car ? car.x : (player ? player.x : 0);
  const refZ = isDriving && car ? car.z : (player ? player.z : 0);
  const stop = c.stops[state.stopIndex];

  if (stop && isDriving && car) {
    const dist = Math.hypot(refX - stop.x, refZ - stop.z);
    const radius = stop.isTurnaround ? CONTRACTS_CONFIG.turnaroundRadius : CONTRACTS_CONFIG.dropoffRadius;
    const maxSpeed = stop.isTurnaround ? CONTRACTS_CONFIG.maxTurnSpeedMs : CONTRACTS_CONFIG.maxDropoffSpeedMs;
    if (dist <= radius && Math.abs(car.speed) <= maxSpeed) {
      if (state.stopIndex + 1 < c.stops.length) {
        state.stopIndex += 1;
      } else {
        const recent = pruneRecentContractTimes(state);
        const payout = computeContractPayout({
          distanceMeters: c.distanceMeters,
          modifierId: c.modifierId,
          recentCompletions: recent,
        });
        state.completedSimTimes.push(state.simTime);
        if (!state.completedContractIds.includes(c.id)) {
          state.completedContractIds.push(c.id);
        }
        state.contractsCompleted += 1;
        state.lastPayoutCents = payout.totalCents;
        state.lastMultiplierPct = payout.multiplierPct;
        if (wanted && Number.isFinite(wanted.walletCents)) {
          wanted.walletCents = Math.max(0, Math.round(wanted.walletCents) + payout.totalCents);
        }
        state.status = CONTRACT_STATES.COMPLETED;
        state.outcomeHoldTimer = CONTRACTS_CONFIG.outcomeHoldSec;
        state.remainingMeters = 0;
        state.needsCar = false;
        state.toastKind = 'contract_completed';
        state.toastCents = payout.totalCents;
        state.toastTimer = CONTRACTS_CONFIG.toastSec;
        return state.status;
      }
    }
  }

  let rem = stop ? Math.hypot(stop.x - refX, stop.z - refZ) : 0;
  for (let i = state.stopIndex; i + 1 < c.stops.length; i++) {
    rem += Math.hypot(c.stops[i + 1].x - c.stops[i].x, c.stops[i + 1].z - c.stops[i].z);
  }
  state.remainingMeters = Math.round(rem);
  return state.status;
}

export function getActiveContractTarget(state, car) {
  if (!state || state.status !== CONTRACT_STATES.ACTIVE || !state.activeContract) return null;
  if (state.needsCar && car) return { x: car.x, z: car.z, kind: 'car' };
  const stop = state.activeContract.stops[state.stopIndex];
  return stop ? { x: stop.x, z: stop.z, kind: 'contract_dropoff' } : null;
}
