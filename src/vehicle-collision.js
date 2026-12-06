/**
 * Pure unified vehicle-vs-vehicle OBB collision resolver & anti-deadlock safety net.
 * Handles player car, ambient traffic, police cruisers, and generic 64-car arrays.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { WORLD_BOUNDS } from './physics.js';
import { getVehicleSpec } from './vehicles.js';
import { DEFAULT_ROAD_GRAPH, clampPointToPolyList } from './road-graph.js';
import { testVehicleOBB, createVehicleBroadphase, collectBroadphasePairs } from './vehicle-obb.js';
import {
  DEADLOCK_CONFIG,
  createPairTable,
  resetPairTable,
  findOrAllocPair,
  decayUnseenPairs,
  updatePairDeadlockState,
  syncTrafficCarAfterPush,
} from './vehicle-deadlock.js';

const MAX_VEHICLES = 64;
const SLOP_METERS = 0.02;
const MAX_CORRECTION_METERS = 0.30;
const RESTITUTION = 0.2;
const TANGENT_FRICTION = 0.08;
const MAX_SINGLE_HIT_LOSS = 0.60;

const _satOut = { hit: false, nx: 0, nz: 0, depth: 0 };

function createVehSlot() {
  return {
    ref: null, key: 0, kind: 0, handling: null,
    preSpeed: 0, pushed: false, inContact: false, maxSpeedAllowed: 60,
  };
}

export function createVehicleCollisionState() {
  const slots = [];
  for (let i = 0; i < MAX_VEHICLES; i++) slots.push(createVehSlot());
  return {
    stepId: 0,
    broadphase: createVehicleBroadphase(),
    slots,
    slotCount: 0,
    pairs: createPairTable(256),
  };
}

export function resetVehicleCollisionState(state) {
  if (!state) return;
  state.stepId = 0;
  resetPairTable(state.pairs);
}

function clampCarSpeedAndSlide(ref, maxFwd, maxRev) {
  if (!Number.isFinite(ref.speed)) ref.speed = 0;
  if (ref.speed > maxFwd) ref.speed = maxFwd;
  if (ref.speed < maxRev) ref.speed = maxRev;

  const svx = Number.isFinite(ref.slideVx) ? ref.slideVx : 0;
  const svz = Number.isFinite(ref.slideVz) ? ref.slideVz : 0;
  const sinH = Math.sin(ref.heading);
  const cosH = Math.cos(ref.heading);
  const totalVx = sinH * ref.speed + svx;
  const totalVz = cosH * ref.speed + svz;
  const totalMag = Math.hypot(totalVx, totalVz);
  if (totalMag > maxFwd && totalMag > 1e-6) {
    const ratio = maxFwd / totalMag;
    ref.speed *= ratio;
    ref.slideVx = svx * ratio;
    ref.slideVz = svz * ratio;
  } else {
    ref.slideVx = svx;
    ref.slideVz = svz;
  }
}

function capImpulseForSpeedLoss(speed, sinH, cosH, otherVx, otherVz, dSpeed, currentScale) {
  if (Math.abs(speed) <= 1.0 || speed * dSpeed >= 0) return currentScale;
  const oppIntoSelf = (otherVx * sinH + otherVz * cosH) * Math.sign(speed);
  if (oppIntoSelf <= -1.0) return currentScale;
  const maxDrop = MAX_SINGLE_HIT_LOSS * Math.abs(speed);
  if (Math.abs(dSpeed) > maxDrop) {
    return Math.min(currentScale, maxDrop / Math.abs(dSpeed));
  }
  return currentScale;
}

function applyPairImpulse(slotA, slotB, nx, nz) {
  const a = slotA.ref;
  const b = slotB.ref;
  const hA = slotA.handling;
  const hB = slotB.handling;
  const sinHa = Math.sin(a.heading), cosHa = Math.cos(a.heading);
  const sinHb = Math.sin(b.heading), cosHb = Math.cos(b.heading);

  const vxA = sinHa * a.speed + (a.slideVx || 0);
  const vzA = cosHa * a.speed + (a.slideVz || 0);
  const vxB = sinHb * b.speed + (b.slideVx || 0);
  const vzB = cosHb * b.speed + (b.slideVz || 0);

  const rvx = vxA - vxB;
  const rvz = vzA - vzB;
  const vRelN = rvx * nx + rvz * nz;
  if (vRelN >= 0) return false;

  const invMa = 1.0 / hA.massFactor;
  const invMb = 1.0 / hB.massFactor;
  const invSum = invMa + invMb;

  const j = -(1.0 + RESTITUTION) * vRelN / invSum;
  const tx = -nz, tz = nx;
  const vRelT = rvx * tx + rvz * tz;
  let jt = -vRelT / invSum;
  const maxFric = TANGENT_FRICTION * j;
  if (jt > maxFric) jt = maxFric;
  else if (jt < -maxFric) jt = -maxFric;

  let ix = j * nx + jt * tx;
  let iz = j * nz + jt * tz;

  let scale = 1.0;
  const dSpeedA = (ix * invMa) * sinHa + (iz * invMa) * cosHa;
  const dSpeedB = (-ix * invMb) * sinHb + (-iz * invMb) * cosHb;
  scale = capImpulseForSpeedLoss(a.speed, sinHa, cosHa, vxB, vzB, dSpeedA, scale);
  scale = capImpulseForSpeedLoss(b.speed, sinHb, cosHb, vxA, vzA, dSpeedB, scale);
  ix *= scale;
  iz *= scale;

  const nvxA = vxA + ix * invMa;
  const nvzA = vzA + iz * invMa;
  const nvxB = vxB - ix * invMb;
  const nvzB = vzB - iz * invMb;

  a.speed = nvxA * sinHa + nvzA * cosHa;
  a.slideVx = nvxA - sinHa * a.speed;
  a.slideVz = nvzA - cosHa * a.speed;

  b.speed = nvxB * sinHb + nvzB * cosHb;
  b.slideVx = nvxB - sinHb * b.speed;
  b.slideVz = nvzB - cosHb * b.speed;

  clampCarSpeedAndSlide(a, slotA.maxSpeedAllowed, hA.maxReverseSpeed);
  clampCarSpeedAndSlide(b, slotB.maxSpeedAllowed, hB.maxReverseSpeed);
  return true;
}

function recordCrimeAndImpactFlags(slotA, slotB, preVxA, preVzA, preVxB, preVzB, outEvents) {
  if (slotA.kind === 2) slotA.ref._inPushContact = true;
  if (slotB.kind === 2) slotB.ref._inPushContact = true;
  if (slotA.kind === 0 && slotB.kind === 0) return;
  const playerSlot = slotA.kind === 0 ? slotA : slotB.kind === 0 ? slotB : null;
  if (!playerSlot) return;
  const otherSlot = playerSlot === slotA ? slotB : slotA;

  playerSlot.ref.colliding = true;
  const oRef = otherSlot.ref;
  const pPre = playerSlot === slotA ? Math.hypot(preVxA, preVzA) : Math.hypot(preVxB, preVzB);
  const relSpeed = Math.hypot(preVxA - preVxB, preVzA - preVzB);

  if (otherSlot.kind === 1) {
    oRef.braking = relSpeed > 2.5;
    if (outEvents && (relSpeed >= 5.5 || pPre >= 6.0)) {
      outEvents.rammedTraffic = true;
      outEvents.ramX = oRef.x;
      outEvents.ramZ = oRef.z;
    }
  } else if (otherSlot.kind === 2 && outEvents && (relSpeed >= 3.5 || pPre >= 3.5)) {
    outEvents.crashedPolice = true;
    outEvents.policeX = oRef.x;
    outEvents.policeZ = oRef.z;
  }
}

export function resolveVehicleSlots(state, dt, { graph = DEFAULT_ROAD_GRAPH, mutex = null, outEvents = null, clampWorld = true } = {}) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  state.stepId += 1;
  const slots = state.slots;
  const count = state.slotCount;
  if (count === 0) {
    decayUnseenPairs(state.pairs, state.stepId, stepDt);
    return false;
  }

  for (let i = 0; i < count; i++) {
    const s = slots[i];
    const r = s.ref;
    s.preSpeed = r.speed;
    s.pushed = false;
    s.inContact = false;
    if (r.deadlockBlinkTimer > 0) {
      r.deadlockBlinkTimer = Math.max(0, r.deadlockBlinkTimer - stepDt);
      r.deadlockBlinkPhase = ((r.deadlockBlinkPhase || 0) + stepDt * DEADLOCK_CONFIG.blinkFreqHz) % 1.0;
    } else {
      r.deadlockBlinkPhase = 0;
    }
    if (s.kind === 1) {
      r._inContact = false;
      r._contactFront = false;
      r._contactRear = false;
    }
    if (s.kind === 2) r._inPushContact = false;
  }

  const bp = state.broadphase;
  const pairCount = collectBroadphasePairs(bp, slots, count);
  let anyHit = false;

  for (let p = 0; p < pairCount; p++) {
    const sA = slots[bp.pairsA[p]];
    const sB = slots[bp.pairsB[p]];
    const a = sA.ref, b = sB.ref;
    const hA = sA.handling, hB = sB.handling;

    const hit = testVehicleOBB(a.x, a.z, a.heading, hA.halfW, hA.halfL, b.x, b.z, b.heading, hB.halfW, hB.halfL, _satOut);
    const pair = findOrAllocPair(state.pairs, state.stepId, sA.key, sB.key);
    pair.lastStep = state.stepId;

    const dlState = updatePairDeadlockState(pair, a, b, hit, stepDt);
    if (dlState !== 'active') continue;

    anyHit = true;
    sA.inContact = true;
    sB.inContact = true;
    const nx = _satOut.nx, nz = _satOut.nz, depth = _satOut.depth;
    if (sA.kind === 1) {
      a._inContact = true;
      const dA = nx * Math.sin(a.heading) + nz * Math.cos(a.heading);
      if (dA < -0.35) a._contactFront = true;
      else if (dA > 0.35) a._contactRear = true;
    }
    if (sB.kind === 1) {
      b._inContact = true;
      const dB = -nx * Math.sin(b.heading) - nz * Math.cos(b.heading);
      if (dB < -0.35) b._contactFront = true;
      else if (dB > 0.35) b._contactRear = true;
    }
    const invMa = 1.0 / hA.massFactor, invMb = 1.0 / hB.massFactor;
    const shareA = invMa / (invMa + invMb), shareB = 1.0 - shareA;

    const preVxA = Math.sin(a.heading) * a.speed + (a.slideVx || 0);
    const preVzA = Math.cos(a.heading) * a.speed + (a.slideVz || 0);
    const preVxB = Math.sin(b.heading) * b.speed + (b.slideVx || 0);
    const preVzB = Math.cos(b.heading) * b.speed + (b.slideVz || 0);

    let corr = Math.min(MAX_CORRECTION_METERS, Math.max(0, depth - SLOP_METERS));
    if (pair.pushTimer > 0) {
      pair.pushTimer = Math.max(0, pair.pushTimer - stepDt);
      corr = Math.min(MAX_CORRECTION_METERS, corr + DEADLOCK_CONFIG.pushSpeedMs * stepDt);
      const curRelN = (preVxA - preVxB) * nx + (preVzA - preVzB) * nz;
      if (curRelN < DEADLOCK_CONFIG.pushSpeedMs) {
        const deltaV = (DEADLOCK_CONFIG.pushSpeedMs - curRelN) * Math.min(1, stepDt * 12.0);
        a.slideVx = (a.slideVx || 0) + nx * deltaV * shareA;
        a.slideVz = (a.slideVz || 0) + nz * deltaV * shareA;
        b.slideVx = (b.slideVx || 0) - nx * deltaV * shareB;
        b.slideVz = (b.slideVz || 0) - nz * deltaV * shareB;
        clampCarSpeedAndSlide(a, sA.maxSpeedAllowed, hA.maxReverseSpeed);
        clampCarSpeedAndSlide(b, sB.maxSpeedAllowed, hB.maxReverseSpeed);
      }
    }

    if (corr > 0) {
      a.x += nx * corr * shareA;
      a.z += nz * corr * shareA;
      b.x -= nx * corr * shareB;
      b.z -= nz * corr * shareB;
      sA.pushed = true;
      sB.pushed = true;
    }

    applyPairImpulse(sA, sB, nx, nz);
    recordCrimeAndImpactFlags(sA, sB, preVxA, preVzA, preVxB, preVzB, outEvents);
  }

  for (let i = 0; i < count; i++) {
    const s = slots[i];
    const r = s.ref;
    if (s.pushed && clampWorld) {
      clampPointToPolyList(r, graph.drivablePolys, 0.5);
      if (r.x < WORLD_BOUNDS.roadMinX) r.x = WORLD_BOUNDS.roadMinX;
      if (r.x > WORLD_BOUNDS.roadMaxX) r.x = WORLD_BOUNDS.roadMaxX;
      if (r.z < WORLD_BOUNDS.minZ) r.z = WORLD_BOUNDS.minZ;
      if (r.z > WORLD_BOUNDS.maxZ) r.z = WORLD_BOUNDS.maxZ;
    }
    if (s.pushed && s.kind === 1) syncTrafficCarAfterPush(r, graph, mutex);
  }

  decayUnseenPairs(state.pairs, state.stepId, stepDt);
  return anyHit;
}

export function resolveAllVehicles({ state, dt, playerCar = null, traffic = null, police = null, vehicles = null, graph = DEFAULT_ROAD_GRAPH, outEvents = null, clampWorld = true }) {
  let idx = 0;
  const slots = state.slots;

  if (playerCar) {
    const s = slots[idx++];
    const h = getVehicleSpec(playerCar.vehicleId).handling;
    s.ref = playerCar; s.key = 0; s.kind = 0; s.handling = h; s.maxSpeedAllowed = h.maxForwardSpeed;
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length && idx < MAX_VEHICLES; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      const s = slots[idx++];
      const h = getVehicleSpec(c.vehicleId).handling;
      s.ref = c; s.key = 1 + i; s.kind = 1; s.handling = h; s.maxSpeedAllowed = h.maxForwardSpeed;
    }
  }
  if (police && police.cruisers) {
    for (let i = 0; i < police.cruisers.length && idx < MAX_VEHICLES; i++) {
      const u = police.cruisers[i];
      if (!u.active) continue;
      const s = slots[idx++];
      const h = getVehicleSpec('starter').handling;
      s.ref = u; s.key = 32 + i; s.kind = 2; s.handling = h; s.maxSpeedAllowed = 24.8;
    }
  }
  if (vehicles) {
    for (let i = 0; i < vehicles.length && idx < MAX_VEHICLES; i++) {
      const v = vehicles[i];
      if (!v || v.active === false) continue;
      const s = slots[idx++];
      const h = getVehicleSpec(v.vehicleId).handling;
      s.ref = v; s.key = 64 + i; s.kind = 3; s.handling = h;
      s.maxSpeedAllowed = Number.isFinite(v.maxSpeedOverride) && v.maxSpeedOverride > 0
        ? v.maxSpeedOverride
        : h.maxForwardSpeed;
    }
  }

  state.slotCount = idx;
  return resolveVehicleSlots(state, dt, {
    graph: (traffic && traffic.graph) || graph,
    mutex: traffic ? traffic.mutex : null,
    outEvents,
    clampWorld,
  });
}
