/**
 * Pure police dispatch, cruiser pursuit, and bust detection.
 * Pre-allocated constant pools, seeded Mulberry32 PRNG, zero per-frame allocations.
 */

import { createSeededRng, SAVE_SEED } from './rng.js';
import { WORLD_BOUNDS } from './physics.js';
import {
  DISTRICT_BOUNDS,
  DEFAULT_ROAD_GRAPH,
  clampPointToPolyList,
} from './road-graph.js';
import { WANTED_STATES, WANTED_CONFIG, clampDt } from './wanted.js';
import { hasLineOfSightXZ } from './crimes.js';
import { getGroundHeightAt, pushFromBoxList } from './player-collision.js';
import {
  wrapPoliceAngle,
  pickCruiserGraphWaypoint,
  spawnPoliceCruiser,
  separateCruiserPairs,
  separateOfficerPairs,
  stepSingleOfficer,
  pushActorOutOfVehicles,
} from './police-units.js';

export const POLICE_CONFIG = Object.freeze({
  cruiserPoolSize: 3,
  officerPoolSize: 3,
  spawnDistMin: 44,
  spawnDistMax: 62,
  despawnDist: 150,
  sightRange: 42,
  maxCruiserSpeed: 24.8,
  cruisePatrolSpeed: 13.5,
  officerJogSpeed: 4.35,
  sirenFreqHz: 2.4, // <= 3 Hz max
  cruiserBustDist: 3.0,
  cruiserBustMaxSpeedMs: 8 / 3.6, // < 8 km/h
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
    lastSeenX: 0, lastSeenZ: 0, pushContactTime: 0, backoffTimer: 0, reapproachCooldown: 0,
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
    cruiserBustTimer: 0, officerBustTimer: 0,
    ambientPatrol: { active: false, routeNodes: [], nodeIdx: 0 },
    obs: { seenByPolice: false, allPoliceBeyondEscapeDist: true, bustTriggered: false, bustProgress: 0 },
  };
}

export function resetPoliceState(police, seed = null) {
  if (seed !== null) police.rng = createSeededRng((seed ^ 0x51a7c3) >>> 0);
  for (let i = 0; i < police.cruisers.length; i++) {
    const u = police.cruisers[i];
    u.active = false; u.speed = 0; u.slideVx = 0; u.slideVz = 0; u.steerAngle = 0; u.braking = false;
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
  police.cruiserBustTimer = 0; police.officerBustTimer = 0;
  if (police.ambientPatrol) { police.ambientPatrol.active = false; police.ambientPatrol.nodeIdx = 0; }
  police.obs.seenByPolice = false; police.obs.allPoliceBeyondEscapeDist = true;
  police.obs.bustTriggered = false; police.obs.bustProgress = 0;
}

const _spawnPt = { x: 0, z: 0 };

function stepSingleCruiser(u, dt, targetX, targetZ, targetSpeed, isDriving, searching, cruisers, traffic, buildingBoxes) {
  u.sirenPhase = (u.sirenPhase + dt * POLICE_CONFIG.sirenFreqHz) % 1.0;

  if ((u._inPushContact || Math.hypot(targetX - u.x, targetZ - u.z) < 4.1) && u.speed > 1.0 && (u.backoffTimer || 0) <= 0) {
    u.pushContactTime = (u.pushContactTime || 0) + dt;
  } else if (!u._inPushContact) {
    u.pushContactTime = Math.max(0, (u.pushContactTime || 0) - dt * 0.35);
  }
  u._inPushContact = false;
  if (u.pushContactTime >= 1.0 && (u.backoffTimer || 0) <= 0) {
    u.backoffTimer = 0.95;
    u.reapproachCooldown = 2.0;
    u.pushContactTime = 0;
  }
  const backingOff = (u.backoffTimer || 0) > 0;
  if (backingOff) u.backoffTimer = Math.max(0, u.backoffTimer - dt);
  else if ((u.reapproachCooldown || 0) > 0) u.reapproachCooldown = Math.max(0, u.reapproachCooldown - dt);

  let aimX = searching ? u.lastSeenX : targetX;
  let aimZ = searching ? u.lastSeenZ : targetZ;
  const distToTarget = Math.hypot(aimX - u.x, aimZ - u.z);
  const blocked = buildingBoxes.length > 0 && !hasLineOfSightXZ(u.x, u.z, aimX, aimZ, buildingBoxes);

  if (blocked && distToTarget > 14) {
    const wp = pickCruiserGraphWaypoint(DEFAULT_ROAD_GRAPH, u.x, u.z, aimX, aimZ);
    if (wp) { aimX = wp.x; aimZ = wp.z; }
  } else if (!searching && isDriving) {
    if (u.flankSide !== 0 && distToTarget < 18) {
      aimX = targetX + u.flankSide * 1.65;
      aimZ = targetZ + Math.cos(u.heading) * (u.flankSide > 0 ? 1.5 : -1.5);
    }
  } else if (!searching && !isDriving) {
    _spawnPt.x = aimX; _spawnPt.z = aimZ;
    clampPointToPolyList(_spawnPt, DEFAULT_ROAD_GRAPH.drivablePolys, 1.1);
    aimX = _spawnPt.x; aimZ = _spawnPt.z;
  }

  if (traffic && traffic.pool && !backingOff) {
    const fwdX = Math.sin(u.heading), fwdZ = Math.cos(u.heading);
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      const dx = c.x - u.x, dz = c.z - u.z;
      const along = dx * fwdX + dz * fwdZ;
      if (along > 0 && along < 12 && Math.abs(dx * fwdZ - dz * fwdX) < 2.2) {
        const sSign = dx * fwdZ - dz * fwdX >= 0 ? -2.2 : 2.2;
        aimX += fwdZ * sSign; aimZ -= fwdX * sSign;
        break;
      }
    }
  }

  for (let i = 0; i < cruisers.length; i++) {
    const other = cruisers[i];
    if (other === u || !other.active) continue;
    const dx = u.x - other.x, dz = u.z - other.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01 && d < 7.0) { aimX += (dx / d) * 2.4; aimZ += (dz / d) * 2.4; }
  }
  aimX = Math.max(POLICE_CONFIG.roadMinX, Math.min(POLICE_CONFIG.roadMaxX, aimX));
  aimZ = Math.max(POLICE_CONFIG.minZ, Math.min(POLICE_CONFIG.maxZ, aimZ));

  const toAimX = aimX - u.x, toAimZ = aimZ - u.z;
  const desiredHeading = !backingOff && Math.hypot(toAimX, toAimZ) > 0.25 ? Math.atan2(toAimX, toAimZ) : u.heading;
  const hDiff = wrapPoliceAngle(desiredHeading - u.heading);
  const maxTurn = 2.65 * dt;
  u.heading = wrapPoliceAngle(u.heading + Math.max(-maxTurn, Math.min(maxTurn, hDiff)));
  u.steerAngle = Math.max(-0.42, Math.min(0.42, hDiff * 0.65));

  let desiredSpeed = POLICE_CONFIG.maxCruiserSpeed;
  if (backingOff) {
    desiredSpeed = -5.5;
  } else if (u.reapproachCooldown > 0 && distToTarget < 7.5) {
    desiredSpeed = Math.min(4.0, Math.max(0, Math.abs(targetSpeed) - 1.5));
  } else if (searching) {
    desiredSpeed = distToTarget > 6 ? POLICE_CONFIG.cruisePatrolSpeed : 5.5;
  } else if (!isDriving) {
    const stopGap = distToTarget;
    if (stopGap < 6.5 && Math.hypot(u.x - aimX, u.z - aimZ) < 2.2) desiredSpeed = 0;
    else if (stopGap < 14) desiredSpeed = 7.5;
    else desiredSpeed = 16.5;
  } else {
    const absPlayerSpeed = Math.abs(targetSpeed);
    if (distToTarget < 3.6 && absPlayerSpeed < 2.2) desiredSpeed = 0;
    else if (distToTarget < 7.0) desiredSpeed = Math.min(POLICE_CONFIG.maxCruiserSpeed, Math.max(4.5, absPlayerSpeed + 3.0));
  }
  if (!backingOff && Math.abs(hDiff) > 0.9) desiredSpeed = Math.min(desiredSpeed, 8.5);

  const accelRate = (backingOff && u.speed > 0) ? 34.0 : desiredSpeed > u.speed ? 13.0 : 22.0;
  u.braking = backingOff || desiredSpeed < u.speed - 0.8;
  if (u.speed < desiredSpeed) u.speed = Math.min(desiredSpeed, u.speed + accelRate * dt);
  else if (u.speed > desiredSpeed) u.speed = Math.max(desiredSpeed, u.speed - accelRate * dt);
  u.speed = Math.max(-8.0, Math.min(POLICE_CONFIG.maxCruiserSpeed, u.speed));

  u.x += Math.sin(u.heading) * u.speed * dt;
  u.z += Math.cos(u.heading) * u.speed * dt;
  if (u.slideVx || u.slideVz) {
    u.x += u.slideVx * dt; u.z += u.slideVz * dt;
    const damp = Math.exp(-7.5 * dt);
    u.slideVx *= damp; u.slideVz *= damp;
  }
  u.wheelSpin += (u.speed * dt) / 0.43;

  if (clampPointToPolyList(u, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85)) u.speed *= 0.85;
  pushFromBoxList(u, buildingBoxes, 1.0);
  if (u.x < POLICE_CONFIG.roadMinX) { u.x = POLICE_CONFIG.roadMinX; u.speed *= 0.8; }
  else if (u.x > POLICE_CONFIG.roadMaxX) { u.x = POLICE_CONFIG.roadMaxX; u.speed *= 0.8; }
  if (u.z < POLICE_CONFIG.minZ) { u.z = POLICE_CONFIG.minZ; u.speed = 0; }
  else if (u.z > POLICE_CONFIG.maxZ) { u.z = POLICE_CONFIG.maxZ; u.speed = 0; }
}

export function stepPolice(police, dt, wantedState, player, playerCar, colliders, traffic = null, camState = null, pedestrians = null) {
  const stepDt = clampDt(dt);
  const obs = police.obs;
  obs.seenByPolice = false;
  obs.allPoliceBeyondEscapeDist = true;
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
        stepSingleCruiser(u, stepDt, nextWp.x, nextWp.z, 0, true, true, police.cruisers, traffic, colliders?.boxes || []);
        u.lastSeenX = nextWp.x; u.lastSeenZ = nextWp.z;
        u.speed = Math.min(u.speed, 11.5);
        police.activeCruisers = 1;
        police.activeOfficers = 0;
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
        police.cruisers[i].speed = 0;
        police.cruisers[i].braking = true;
      }
    }
    for (let i = 0; i < police.officers.length; i++) {
      const o = police.officers[i];
      o.speed = 0; o.animSpeed = 0; o.armRaiseT = 0;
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
  const buildingBoxes = colliders && colliders.boxes ? colliders.boxes : [];

  let activeCount = 0;
  for (let i = 0; i < police.cruisers.length; i++) {
    const u = police.cruisers[i];
    if (!u.active) continue;
    if (i >= targetLevel || Math.hypot(u.x - targetX, u.z - targetZ) > POLICE_CONFIG.despawnDist) {
      u.active = false; u.speed = 0;
      const po = police.officers[i];
      po.active = false; po.speed = 0; po.state = 'ACTIVE'; po.hp = 54; po.opacity = 1; po.armRaiseT = 0;
      continue;
    }
    activeCount += 1;
  }

  for (let i = 0; i < targetLevel; i++) {
    const u = police.cruisers[i];
    if (!u.active && activeCount < targetLevel) {
      spawnPoliceCruiser(police, u, targetX, targetZ, forwardDirX, forwardDirZ, playerCar, traffic, POLICE_CONFIG);
      activeCount += 1;
    }
  }

  let minCruiserHullGap = 999;
  let minOfficerDist = 999;
  let activeOfficers = 0;

  for (let i = 0; i < police.cruisers.length; i++) {
    const u = police.cruisers[i];
    if (!u.active) continue;

    stepSingleCruiser(
      u, stepDt, targetX, targetZ, playerCar ? playerCar.speed : 0,
      isDriving, searching, police.cruisers, traffic, buildingBoxes
    );

    const dist = Math.hypot(targetX - u.x, targetZ - u.z);
    if (dist <= WANTED_CONFIG.minEscapeDist) obs.allPoliceBeyondEscapeDist = false;
    if (dist <= POLICE_CONFIG.sightRange && hasLineOfSightXZ(u.x, u.z, targetX, targetZ, buildingBoxes)) {
      obs.seenByPolice = true;
      u.lastSeenX = targetX;
      u.lastSeenZ = targetZ;
    }

    if (isDriving && playerCar) {
      const hullGap = Math.max(0, dist - 1.55);
      if (hullGap < minCruiserHullGap) minCruiserHullGap = hullGap;
    }

    const o = police.officers[i];
    if (!isDriving && !searching) {
      if (!o.active && dist < 18 && u.speed < 2.2) {
        o.active = true; o.state = 'ACTIVE'; o.hp = 54; o.downedTimer = 0; o.opacity = 1;
        o.fireCooldown = 0.45 + i * 0.2; o.armRaiseT = 0;
        o.variant = (i + police.rng.int(0, 3)) % 4;
        o.x = Math.max(POLICE_CONFIG.seaSideMinX, Math.min(POLICE_CONFIG.townSideMaxX, u.x + (targetX >= u.x ? 1.55 : -1.55)));
        o.z = u.z + (i - 1) * 0.9;
        pushActorOutOfVehicles(o, 0.42, playerCar, police.cruisers, traffic);
        o.y = getGroundHeightAt(o.x, o.z) ?? 0.12;
        o.heading = Math.atan2(targetX - o.x, targetZ - o.z);
        o.speed = 0;
      }
      if (o.active && o.state !== 'DOWNED') {
        stepSingleOfficer(o, stepDt, targetX, targetZ, colliders, playerCar, police.cruisers, POLICE_CONFIG, camState, traffic);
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
    const u = police.cruisers[i];
    const oDist = Math.hypot(targetX - o.x, targetZ - o.z);
    if (oDist <= WANTED_CONFIG.minEscapeDist) obs.allPoliceBeyondEscapeDist = false;
    if (oDist <= POLICE_CONFIG.sightRange && hasLineOfSightXZ(o.x, o.z, targetX, targetZ, buildingBoxes)) {
      obs.seenByPolice = true;
      u.lastSeenX = targetX;
      u.lastSeenZ = targetZ;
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
