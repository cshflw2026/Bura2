/**
 * Pure police dispatch, cruiser pursuit, line-of-sight, and bust detection.
 * Pre-allocated constant pools, seeded Mulberry32 PRNG, zero per-frame allocations.
 */

import { createSeededRng, SAVE_SEED } from './rng.js';
import { WORLD_BOUNDS } from './physics.js';
import { VEHICLE_CATALOG } from './vehicles.js';
import { PLAYER_CONFIG } from './player.js';
import { DISTRICT_BOUNDS, DEFAULT_ROAD_GRAPH } from './road-graph.js';
import { WANTED_STATES, WANTED_CONFIG, clampDt, getSearchRadiusForLevel } from './wanted.js';
import { getGroundHeightAt } from './player-collision.js';
import {
  canAgentSeeTarget,
  isOutOfCameraView,
  spawnPoliceCruiser,
  separateCruiserPairs,
  separateOfficerPairs,
  stepSingleOfficer,
  pushActorOutOfVehicles,
} from './police-units.js';
import { stepSingleCruiser, updateSearchWanderTarget } from './police-cruiser.js';

export { canAgentSeeTarget };

export function getMaxCruiserSpeed(level = 1) {
  const starterTop = VEHICLE_CATALOG.starter.handling.maxForwardSpeed;
  return starterTop * (level >= 3 ? 0.90 : 0.85);
}

const OFFICER_CAP_SPEED = PLAYER_CONFIG.runSpeed * 0.90;

export const POLICE_CONFIG = Object.freeze({
  cruiserPoolSize: 3,
  officerPoolSize: 3,
  spawnDistMin: 82,
  spawnDistMax: 98,
  minSpawnDist: 80,
  despawnDist: 120,
  minDespawnDist: 80,
  sightRange: 60,
  sightRangeCruiser: 60,
  sightRangeOfficer: 35,
  sightFovDeg: 140,
  sightFull360Dist: 8,
  unitLostSightPatrolSec: 8.0,
  unitWanderMaxSec: 20.0,
  maxCruiserSpeed: getMaxCruiserSpeed(3),
  cruisePatrolSpeed: 13.5,
  officerJogSpeed: OFFICER_CAP_SPEED,
  officerRunSpeed: OFFICER_CAP_SPEED,
  spawnCooldownsByLevel: Object.freeze({ 1: 10.0, 2: 8.0, 3: 6.0 }),
  sirenFreqHz: 2.4,
  cruiserBustDist: 3.0,
  cruiserBustMaxSpeedMs: 8 / 3.6,
  cruiserBustTimeSec: 2.5,
  officerBustDist: 2.5,
  officerBustTimeSec: 2.0,
  roadMinX: WORLD_BOUNDS.roadMinX + 0.35,
  roadMaxX: WORLD_BOUNDS.roadMaxX - 0.35,
  minZ: WORLD_BOUNDS.minZ + 2,
  maxZ: WORLD_BOUNDS.maxZ - 2,
  seaSideMinX: -9.35,
  townSideMaxX: DISTRICT_BOUNDS.maxX - 0.5,
});

function createCruiserSlot(id) {
  return {
    id, active: false, x: -2.15, y: 0, z: 112, heading: Math.PI,
    speed: 0, slideVx: 0, slideVz: 0, steerAngle: 0, wheelSpin: 0, braking: false,
    sirenPhase: (id * 0.33) % 1, flankSide: id === 0 ? 0 : id === 1 ? -1 : 1,
    lastSeenX: 0, lastSeenZ: 0, unseenSec: 0, wanderTimer: 0, wanderRetargetTimer: 0,
    wanderX: 0, wanderZ: 0, gaveUp: false,
    pushContactTime: 0, backoffTimer: 0, reapproachCooldown: 0,
    _inPushContact: false, deadlockBlinkTimer: 0, deadlockBlinkPhase: 0, camOpacity: 1.0,
  };
}

function createOfficerSlot(id) {
  return {
    id, active: false, cruiserId: id, variant: id % 4,
    x: 0, y: 0, z: 0, heading: 0, speed: 0, animSpeed: 0,
    hp: 54, state: 'ACTIVE', downedTimer: 0, opacity: 1,
    fireCooldown: 0.45 + id * 0.2, armRaiseT: 0, ragdollActive: false,
  };
}

export function createPoliceState(seed = SAVE_SEED) {
  const cruisers = [];
  const officers = [];
  for (let i = 0; i < POLICE_CONFIG.cruiserPoolSize; i++) {
    cruisers.push(createCruiserSlot(i));
    officers.push(createOfficerSlot(i));
  }
  return {
    rng: createSeededRng((seed ^ 0x51a7c3) >>> 0),
    cruisers, officers, activeCruisers: 0, activeOfficers: 0,
    spawnCooldown: 0, cruiserBustTimer: 0, officerBustTimer: 0,
    ambientPatrol: { active: false, routeNodes: [], nodeIdx: 0 },
    obs: {
      seenByPolice: false, allPoliceBeyondEscapeDist: true,
      outsideSearchCircle: false, lastKnownX: 0, lastKnownZ: 0,
      playerX: 0, playerZ: 0, bustTriggered: false, bustProgress: 0,
    },
  };
}

export function resetPoliceState(police, seed = null) {
  if (seed !== null) police.rng = createSeededRng((seed ^ 0x51a7c3) >>> 0);
  for (let i = 0; i < police.cruisers.length; i++) {
    const u = police.cruisers[i];
    u.active = false; u.speed = 0; u.slideVx = 0; u.slideVz = 0; u.steerAngle = 0; u.braking = false;
    u.unseenSec = 0; u.wanderTimer = 0; u.wanderRetargetTimer = 0; u.gaveUp = false;
    u.pushContactTime = 0; u.backoffTimer = 0; u.reapproachCooldown = 0; u._inPushContact = false;
    u.deadlockBlinkTimer = 0; u.deadlockBlinkPhase = 0; u.camOpacity = 1.0;
  }
  for (let i = 0; i < police.officers.length; i++) {
    const o = police.officers[i];
    o.active = false; o.speed = 0; o.animSpeed = 0;
    o.hp = 54; o.state = 'ACTIVE'; o.downedTimer = 0; o.opacity = 1;
    o.fireCooldown = 0.45 + o.id * 0.2; o.armRaiseT = 0; o.ragdollActive = false;
  }
  police.activeCruisers = 0; police.activeOfficers = 0;
  police.spawnCooldown = 0; police.cruiserBustTimer = 0; police.officerBustTimer = 0;
  if (police.ambientPatrol) { police.ambientPatrol.active = false; police.ambientPatrol.nodeIdx = 0; }
  police.obs.seenByPolice = false; police.obs.allPoliceBeyondEscapeDist = true;
  police.obs.outsideSearchCircle = false;
  police.obs.bustTriggered = false; police.obs.bustProgress = 0;
}

function deactivateUnitPair(police, i) {
  const u = police.cruisers[i];
  u.active = false; u.speed = 0; u.unseenSec = 0; u.wanderTimer = 0; u.gaveUp = false;
  const po = police.officers[i];
  po.active = false; po.speed = 0; po.animSpeed = 0; po.state = 'ACTIVE';
  po.hp = 54; po.opacity = 1; po.armRaiseT = 0;
}

export function stepPolice(police, dt, wantedState, player, playerCar, colliders, traffic = null, camState = null, pedestrians = null) {
  const stepDt = clampDt(dt);
  const obs = police.obs;
  obs.seenByPolice = false;
  obs.allPoliceBeyondEscapeDist = true;
  obs.outsideSearchCircle = false;
  obs.bustTriggered = false;
  obs.bustProgress = 0;

  if (!wantedState || wantedState.status === WANTED_STATES.CLEAN || wantedState.status === WANTED_STATES.ESCAPED) {
    if (police.ambientPatrol?.active && police.ambientPatrol.routeNodes.length > 0 && stepDt > 0) {
      const u = police.cruisers[0];
      const pat = police.ambientPatrol;
      const wp = DEFAULT_ROAD_GRAPH.nodeById.get(pat.routeNodes[pat.nodeIdx % pat.routeNodes.length]);
      if (u && u.active && wp) {
        if (Math.hypot(wp.x - u.x, wp.z - u.z) < 7.0) pat.nodeIdx = (pat.nodeIdx + 1) % pat.routeNodes.length;
        const nextWp = DEFAULT_ROAD_GRAPH.nodeById.get(pat.routeNodes[pat.nodeIdx % pat.routeNodes.length]) || wp;
        stepSingleCruiser(u, stepDt, nextWp.x, nextWp.z, 0, true, true, police.cruisers, traffic, colliders?.boxes || [], 11.5, POLICE_CONFIG);
        u.lastSeenX = nextWp.x; u.lastSeenZ = nextWp.z;
        police.activeCruisers = 1; police.activeOfficers = 0;
        for (let k = 1; k < police.cruisers.length; k++) police.cruisers[k].active = false;
        for (let k = 0; k < police.officers.length; k++) police.officers[k].active = false;
      }
    } else if (police.activeCruisers > 0 || police.activeOfficers > 0) {
      resetPoliceState(police);
    }
    return obs;
  }
  if (stepDt === 0) return obs;

  if (wantedState.status === WANTED_STATES.BUSTED) {
    for (let i = 0; i < police.cruisers.length; i++) {
      if (police.cruisers[i].active) {
        police.cruisers[i].sirenPhase = (police.cruisers[i].sirenPhase + stepDt * POLICE_CONFIG.sirenFreqHz) % 1.0;
        police.cruisers[i].speed = 0; police.cruisers[i].braking = true;
      }
    }
    for (let i = 0; i < police.officers.length; i++) {
      police.officers[i].speed = 0; police.officers[i].animSpeed = 0; police.officers[i].armRaiseT = 0;
    }
    return obs;
  }

  const isDriving = Boolean(player && (player.mode === 'DRIVING' || player.mode === 'ENTERING'));
  const targetX = isDriving && playerCar ? playerCar.x : (player ? player.x : 0);
  const targetZ = isDriving && playerCar ? playerCar.z : (player ? player.z : 0);
  const forwardDirX = isDriving && playerCar ? Math.sin(playerCar.heading) : Math.sin(player ? player.camYaw : Math.PI);
  const forwardDirZ = isDriving && playerCar ? Math.cos(playerCar.heading) : Math.cos(player ? player.camYaw : Math.PI);
  const targetLevel = Math.max(0, Math.min(POLICE_CONFIG.cruiserPoolSize, wantedState.level));
  const searching = wantedState.status === WANTED_STATES.SEARCHING;
  const searchRadius = getSearchRadiusForLevel(targetLevel);
  const lkx = Number.isFinite(wantedState.lastKnownX) ? wantedState.lastKnownX : targetX;
  const lkz = Number.isFinite(wantedState.lastKnownZ) ? wantedState.lastKnownZ : targetZ;
  const buildingBoxes = colliders && colliders.boxes ? colliders.boxes : [];
  const cruiserSpeedCap = getMaxCruiserSpeed(targetLevel);

  obs.playerX = targetX;
  obs.playerZ = targetZ;
  obs.outsideSearchCircle = searching && Math.hypot(targetX - lkx, targetZ - lkz) > searchRadius;

  let activeCount = 0;
  for (let i = 0; i < police.cruisers.length; i++) {
    const u = police.cruisers[i];
    if (!u.active) continue;
    const dist = Math.hypot(u.x - targetX, u.z - targetZ);
    const expired = u.gaveUp || u.wanderTimer >= POLICE_CONFIG.unitWanderMaxSec;
    const canDespawnOut = expired && dist > POLICE_CONFIG.minDespawnDist &&
      isOutOfCameraView(u.x, u.z, camState, targetX, targetZ, forwardDirX, forwardDirZ);
    if (i >= targetLevel || canDespawnOut) {
      deactivateUnitPair(police, i);
      continue;
    }
    activeCount += 1;
  }

  police.spawnCooldown = Math.max(0, (police.spawnCooldown || 0) - stepDt);
  if (!searching && police.spawnCooldown <= 0 && activeCount < targetLevel) {
    for (let i = 0; i < targetLevel; i++) {
      const u = police.cruisers[i];
      if (!u.active) {
        spawnPoliceCruiser(police, u, targetX, targetZ, forwardDirX, forwardDirZ, playerCar, traffic, POLICE_CONFIG, camState);
        activeCount += 1;
        police.spawnCooldown = POLICE_CONFIG.spawnCooldownsByLevel[targetLevel] ?? 10.0;
        break;
      }
    }
  }

  let minCruiserHullGap = 999;
  let minOfficerDist = 999;
  let activeOfficers = 0;

  for (let i = 0; i < police.cruisers.length; i++) {
    const u = police.cruisers[i];
    if (!u.active) continue;

    const sees = canAgentSeeTarget(
      u.x, u.z, u.heading, targetX, targetZ,
      POLICE_CONFIG.sightRangeCruiser, POLICE_CONFIG.sightFovDeg, POLICE_CONFIG.sightFull360Dist, buildingBoxes
    );
    let goalX = targetX;
    let goalZ = targetZ;
    let patrolling = false;

    if (sees) {
      obs.seenByPolice = true; obs.lastKnownX = targetX; obs.lastKnownZ = targetZ;
      u.lastSeenX = targetX; u.lastSeenZ = targetZ;
      u.unseenSec = 0; u.wanderTimer = 0; u.gaveUp = false;
    } else {
      u.unseenSec = (u.unseenSec || 0) + stepDt;
      const distBefore = Math.hypot(targetX - u.x, targetZ - u.z);
      if (distBefore > POLICE_CONFIG.despawnDist && u.unseenSec >= POLICE_CONFIG.unitLostSightPatrolSec) u.gaveUp = true;
      if (searching || u.unseenSec >= POLICE_CONFIG.unitLostSightPatrolSec) {
        patrolling = true;
        updateSearchWanderTarget(u, police, lkx, lkz, searchRadius, POLICE_CONFIG, stepDt);
        goalX = u.wanderX; goalZ = u.wanderZ;
      } else {
        goalX = u.lastSeenX; goalZ = u.lastSeenZ;
      }
    }

    stepSingleCruiser(
      u, stepDt, goalX, goalZ, playerCar ? playerCar.speed : 0,
      isDriving, patrolling, police.cruisers, traffic, buildingBoxes, cruiserSpeedCap, POLICE_CONFIG
    );

    const dist = Math.hypot(targetX - u.x, targetZ - u.z);
    if (dist <= WANTED_CONFIG.minEscapeDist) obs.allPoliceBeyondEscapeDist = false;
    if (!sees && canAgentSeeTarget(u.x, u.z, u.heading, targetX, targetZ,
      POLICE_CONFIG.sightRangeCruiser, POLICE_CONFIG.sightFovDeg, POLICE_CONFIG.sightFull360Dist, buildingBoxes)) {
      obs.seenByPolice = true; obs.lastKnownX = targetX; obs.lastKnownZ = targetZ;
      u.lastSeenX = targetX; u.lastSeenZ = targetZ;
      u.unseenSec = 0; u.wanderTimer = 0; u.gaveUp = false;
    }

    if (isDriving && playerCar) {
      const hullGap = Math.max(0, dist - 1.55);
      if (hullGap < minCruiserHullGap) minCruiserHullGap = hullGap;
    }

    const o = police.officers[i];
    if (!isDriving) {
      if (!searching && !o.active && dist < 18 && u.speed < 2.2) {
        o.active = true; o.state = 'ACTIVE'; o.hp = 54; o.downedTimer = 0; o.opacity = 1;
        o.fireCooldown = 0.45 + i * 0.2; o.armRaiseT = 0;
        o.variant = (i + police.rng.int(0, 3)) % 4;
        o.x = Math.max(POLICE_CONFIG.seaSideMinX, Math.min(POLICE_CONFIG.townSideMaxX, u.x + (targetX >= u.x ? 1.55 : -1.55)));
        o.z = u.z + (i - 1) * 0.9;
        pushActorOutOfVehicles(o, 0.42, playerCar, police.cruisers, traffic);
        o.y = getGroundHeightAt(o.x, o.z) ?? 0.12;
        o.heading = Math.atan2(targetX - o.x, targetZ - o.z);
        o.speed = 0;
        o.animSpeed = 0;
      }
      if (o.active && o.state !== 'DOWNED') {
        o._preStepX = o.x;
        o._preStepZ = o.z;
        const officerSees = canAgentSeeTarget(
          o.x, o.z, o.heading, targetX, targetZ,
          POLICE_CONFIG.sightRangeOfficer, POLICE_CONFIG.sightFovDeg, POLICE_CONFIG.sightFull360Dist, buildingBoxes
        );
        const oTargetX = officerSees ? targetX : (patrolling ? u.wanderX : lkx);
        const oTargetZ = officerSees ? targetZ : (patrolling ? u.wanderZ : lkz);
        stepSingleOfficer(
          o, stepDt, oTargetX, oTargetZ, colliders, playerCar, police.cruisers, POLICE_CONFIG, camState, traffic,
          POLICE_CONFIG.officerRunSpeed, officerSees
        );
      }
    } else if (o.active && o.state !== 'DOWNED') {
      o.active = false; o.speed = 0; o.animSpeed = 0; o.armRaiseT = 0;
    }
  }

  separateCruiserPairs(police.cruisers, POLICE_CONFIG.roadMinX, POLICE_CONFIG.roadMaxX);
  separateOfficerPairs(police.officers, pedestrians, player, camState, POLICE_CONFIG, 0.80, playerCar, police.cruisers, traffic);

  for (let i = 0; i < police.officers.length; i++) {
    const o = police.officers[i];
    if (!o.active || o.state === 'DOWNED') continue;
    if (Number.isFinite(o._preStepX) && Number.isFinite(o._preStepZ)) {
      const netSpd = stepDt > 1e-4 ? Math.hypot(o.x - o._preStepX, o.z - o._preStepZ) / stepDt : 0;
      o.animSpeed = Math.min(o.animSpeed || 0, netSpd);
    }
    const u = police.cruisers[i];
    const oDist = Math.hypot(targetX - o.x, targetZ - o.z);
    if (oDist <= WANTED_CONFIG.minEscapeDist) obs.allPoliceBeyondEscapeDist = false;
    if (canAgentSeeTarget(o.x, o.z, o.heading, targetX, targetZ,
      POLICE_CONFIG.sightRangeOfficer, POLICE_CONFIG.sightFovDeg, POLICE_CONFIG.sightFull360Dist, buildingBoxes)) {
      obs.seenByPolice = true; obs.lastKnownX = targetX; obs.lastKnownZ = targetZ;
      u.lastSeenX = targetX; u.lastSeenZ = targetZ;
      u.unseenSec = 0; u.wanderTimer = 0;
    }
    if (oDist < minOfficerDist) minOfficerDist = oDist;
    activeOfficers += 1;
  }

  police.activeCruisers = activeCount;
  police.activeOfficers = activeOfficers;

  if (isDriving && playerCar && minCruiserHullGap <= POLICE_CONFIG.cruiserBustDist &&
      Math.abs(playerCar.speed) < POLICE_CONFIG.cruiserBustMaxSpeedMs) {
    police.cruiserBustTimer += stepDt;
  } else {
    police.cruiserBustTimer = Math.max(0, police.cruiserBustTimer - stepDt * 1.5);
  }

  if (!isDriving && minOfficerDist <= POLICE_CONFIG.officerBustDist) {
    police.officerBustTimer += stepDt;
  } else {
    police.officerBustTimer = Math.max(0, police.officerBustTimer - stepDt * 1.5);
  }

  const cruiserProg = police.cruiserBustTimer / POLICE_CONFIG.cruiserBustTimeSec;
  const officerProg = police.officerBustTimer / POLICE_CONFIG.officerBustTimeSec;
  obs.bustProgress = Math.max(0, Math.min(1, Math.max(cruiserProg, officerProg)));
  obs.bustTriggered = police.cruiserBustTimer >= POLICE_CONFIG.cruiserBustTimeSec ||
    police.officerBustTimer >= POLICE_CONFIG.officerBustTimeSec;

  return obs;
}
