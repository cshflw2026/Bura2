/**
 * Pure street-race rival AI driver logic (2 pooled rival cars).
 * Follows daily road-graph checkpoints smoothly, handles 90-degree corners,
 * enforces 90-98% player max speed + <= 5% rubber-band, and recovers if stuck.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { DEFAULT_ROAD_GRAPH, clampPointToPolyList } from './road-graph.js';
import { getVehicleSpec } from './vehicles.js';

export const RACE_AI_CONFIG = Object.freeze({
  rivalCount: 2,
  minSpeedRatio: 0.90,
  maxSpeedRatio: 0.98,
  maxRubberBandFrac: 0.05,
  stuckSpeedThreshold: 1.0,
  stuckRecoveryDelaySec: 3.0,
  stuckRecoveryDurationSec: 0.9,
  checkpointPassRadius: 10.5,
  finishPassRadius: 7.5,
  cornerSlowdownDist: 38.0,
  cornerBlendDist: 15.0,
  roadClampMargin: 0.70,
  laneBiasMeters: 1.25,
});

const RIVAL_MODELS = Object.freeze(['hatchback', 'sedan', 'sports', 'starter']);

export function wrapRaceAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function createRivalSlot(slotIndex) {
  const vId = RIVAL_MODELS[slotIndex % RIVAL_MODELS.length];
  const spec = getVehicleSpec(vId);
  return {
    id: `rival_${slotIndex + 1}`,
    slotIndex,
    active: false,
    vehicleId: vId,
    colorId: spec.colors[slotIndex % spec.colors.length].id,
    x: 0,
    y: 0,
    z: 0,
    heading: Math.PI,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    slideVx: 0,
    slideVz: 0,
    braking: false,
    deadlockBlinkTimer: 0,
    deadlockBlinkPhase: 0,
    camOpacity: 1.0,
    baseRatio: 0.94,
    maxSpeedOverride: spec.handling.maxForwardSpeed,
    currentTargetSpeed: spec.handling.maxForwardSpeed,
    rubberBandFactor: 1.0,
    laneBias: slotIndex === 0 ? 1.15 : -1.15,
    checkpointIndex: 0,
    finished: false,
    finishTimeMs: 0,
    stuckTimer: 0,
    recoverTimer: 0,
    progressScore: 0,
  };
}

export function createRivalPool() {
  const pool = [];
  for (let i = 0; i < RACE_AI_CONFIG.rivalCount; i++) {
    pool.push(createRivalSlot(i));
  }
  return pool;
}

export function pickRivalAppearance(rng, slotIndex, excludedVehicleId = null, excludedColorId = null) {
  let startIdx = rng ? rng.int(0, RIVAL_MODELS.length - 1) : slotIndex;
  let chosenModel = RIVAL_MODELS[(startIdx + slotIndex) % RIVAL_MODELS.length];
  if (chosenModel === excludedVehicleId) {
    chosenModel = RIVAL_MODELS[(startIdx + slotIndex + 1) % RIVAL_MODELS.length];
  }
  const spec = getVehicleSpec(chosenModel);
  let cIdx = rng ? rng.int(0, spec.colors.length - 1) : (slotIndex % spec.colors.length);
  let colorId = spec.colors[cIdx].id;
  if (colorId === excludedColorId && spec.colors.length > 1) {
    colorId = spec.colors[(cIdx + 1) % spec.colors.length].id;
  }
  return { vehicleId: chosenModel, colorId };
}

export function initRivalsForRace(rivals, route, playerVehicleId, rng) {
  if (!rivals || !route) return;
  const playerSpec = getVehicleSpec(playerVehicleId);
  const playerTop = playerSpec.handling.maxForwardSpeed;
  const slots = route.rivalStartSlots || [];

  let prevModel = null;
  let prevColor = null;

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    const startPose = slots[i] || route.playerStart;
    const appearance = pickRivalAppearance(rng, i, prevModel, prevColor);
    prevModel = appearance.vehicleId;
    prevColor = appearance.colorId;

    // Rival 1 slightly faster (0.94..0.98), Rival 2 slightly steadier (0.90..0.94)
    const ratio = i === 0
      ? (rng ? rng.range(0.94, 0.98) : 0.96)
      : (rng ? rng.range(0.90, 0.94) : 0.92);

    r.active = true;
    r.vehicleId = appearance.vehicleId;
    r.colorId = appearance.colorId;
    r.x = startPose.x;
    r.y = 0;
    r.z = startPose.z;
    r.heading = startPose.heading;
    r.speed = 0;
    r.steerAngle = 0;
    r.wheelSpin = 0;
    r.bodyRoll = 0;
    r.bodyPitch = 0;
    r.slideVx = 0;
    r.slideVz = 0;
    r.braking = false;
    r.deadlockBlinkTimer = 0;
    r.deadlockBlinkPhase = 0;
    r.camOpacity = 1.0;

    r.baseRatio = ratio;
    r.rubberBandFactor = 1.0;
    r.maxSpeedOverride = playerTop * ratio * (1 + RACE_AI_CONFIG.maxRubberBandFrac);
    r.currentTargetSpeed = playerTop * ratio;
    r.laneBias = i === 0 ? 1.15 : -1.15;
    r.checkpointIndex = 0;
    r.finished = false;
    r.finishTimeMs = 0;
    r.stuckTimer = 0;
    r.recoverTimer = 0;
    r.progressScore = 0;
  }
}

export function deactivateRaceRivals(rivals) {
  if (!rivals) return;
  for (let i = 0; i < rivals.length; i++) {
    rivals[i].active = false;
    rivals[i].speed = 0;
    rivals[i].slideVx = 0;
    rivals[i].slideVz = 0;
  }
}

export function computeRouteProgressScore(x, z, checkpointIndex, checkpoints, finished = false) {
  if (!checkpoints || checkpoints.length === 0) return 0;
  if (finished || checkpointIndex >= checkpoints.length) {
    return checkpoints.length + 1.0;
  }
  const cp = checkpoints[checkpointIndex];
  const prevX = checkpointIndex > 0 ? checkpoints[checkpointIndex - 1].x : cp.prevX;
  const prevZ = checkpointIndex > 0 ? checkpoints[checkpointIndex - 1].z : cp.prevZ;
  const segLen = Math.max(12.0, Math.hypot(cp.x - prevX, cp.z - prevZ));
  const distToCp = Math.hypot(cp.x - x, cp.z - z);
  const frac = Math.max(0, Math.min(0.99, 1.0 - distToCp / segLen));
  return checkpointIndex + frac;
}

function stepSingleRival(r, otherRival, playerCar, route, playerVehicleId, playerProgress, elapsedMs, stepDt, graph) {
  const checkpoints = route.checkpoints;
  if (!checkpoints || checkpoints.length === 0) return;

  const h = getVehicleSpec(r.vehicleId).handling;
  const playerTop = getVehicleSpec(playerVehicleId).handling.maxForwardSpeed;

  if (r.finished) {
    // Coast cleanly to a halt past finish line
    const drag = (h.rollingDrag + h.aeroDrag * r.speed * r.speed) * 1.6;
    r.speed = Math.max(0, r.speed - drag * stepDt);
    r.braking = r.speed > 1.0;
    const sinH = Math.sin(r.heading);
    const cosH = Math.cos(r.heading);
    r.x += sinH * r.speed * stepDt;
    r.z += cosH * r.speed * stepDt;
    r.wheelSpin += (r.speed * stepDt) / h.wheelRadius;
    clampPointToPolyList(r, graph.drivablePolys, RACE_AI_CONFIG.roadClampMargin);
    return;
  }

  const cpIdx = Math.min(r.checkpointIndex, checkpoints.length - 1);
  const cp = checkpoints[cpIdx];
  const dxCp = cp.x - r.x;
  const dzCp = cp.z - r.z;
  const distCp = Math.hypot(dxCp, dzCp);

  const passRadius = cp.isFinish ? RACE_AI_CONFIG.finishPassRadius : RACE_AI_CONFIG.checkpointPassRadius;
  if (distCp <= passRadius) {
    r.checkpointIndex += 1;
    if (r.checkpointIndex >= checkpoints.length) {
      r.finished = true;
      r.finishTimeMs = Math.max(1, Math.round(elapsedMs));
      r.progressScore = checkpoints.length + 1.0;
      return;
    }
  }

  const activeCp = checkpoints[r.checkpointIndex];
  const afterCp = r.checkpointIndex + 1 < checkpoints.length ? checkpoints[r.checkpointIndex + 1] : null;
  const adx = activeCp.x - r.x;
  const adz = activeCp.z - r.z;
  const aDist = Math.hypot(adx, adz) || 1;

  // Stuck detection & smooth non-teleporting recovery
  if (Math.abs(r.speed) < RACE_AI_CONFIG.stuckSpeedThreshold) {
    r.stuckTimer += stepDt;
    if (r.stuckTimer >= RACE_AI_CONFIG.stuckRecoveryDelaySec) {
      r.stuckTimer = 0;
      r.recoverTimer = RACE_AI_CONFIG.stuckRecoveryDurationSec;
      r.slideVx = 0;
      r.slideVz = 0;
      r.heading = Math.atan2(adx, adz);
      r.speed = Math.max(r.speed, 5.0);
    }
  } else {
    r.stuckTimer = Math.max(0, r.stuckTimer - stepDt * 2.0);
  }
  if (r.recoverTimer > 0) {
    r.recoverTimer = Math.max(0, r.recoverTimer - stepDt);
  }

  // Rubber-band modulation strictly clamped to <= +/- 5%
  r.progressScore = computeRouteProgressScore(r.x, r.z, r.checkpointIndex, checkpoints, false);
  const progDiff = playerProgress - r.progressScore;
  const rawShift = Math.max(-1, Math.min(1, progDiff * 0.45));
  const targetRubber = 1.0 + rawShift * RACE_AI_CONFIG.maxRubberBandFrac;
  r.rubberBandFactor += (targetRubber - r.rubberBandFactor) * Math.min(1, stepDt * 2.5);

  const baseMax = playerTop * r.baseRatio;
  let desiredSpeed = baseMax * r.rubberBandFactor;
  r.maxSpeedOverride = baseMax * (1 + RACE_AI_CONFIG.maxRubberBandFrac);

  // Aim point with gentle corner blend + lateral separation on straights
  let aimX = activeCp.x;
  let aimZ = activeCp.z;
  const dirToX = adx / aDist;
  const dirToZ = adz / aDist;

  if (aDist > 22.0 && (!activeCp.isTurnNode || aDist > RACE_AI_CONFIG.cornerBlendDist)) {
    const rightX = dirToZ;
    const rightZ = -dirToX;
    aimX += rightX * r.laneBias;
    aimZ += rightZ * r.laneBias;
  } else if (afterCp && activeCp.isTurnNode && aDist < RACE_AI_CONFIG.cornerBlendDist) {
    const blend = 1.0 - aDist / RACE_AI_CONFIG.cornerBlendDist;
    const nx = afterCp.x - activeCp.x;
    const nz = afterCp.z - activeCp.z;
    const nLen = Math.hypot(nx, nz) || 1;
    aimX = activeCp.x + (nx / nLen) * (8.0 * blend);
    aimZ = activeCp.z + (nz / nLen) * (8.0 * blend);
  }

  // Cornering speed control before turn intersections
  const desiredHeading = Math.atan2(aimX - r.x, aimZ - r.z);
  const headingErr = wrapRaceAngle(desiredHeading - r.heading);
  const upcomingTurn = activeCp.turnAngle || 0;
  if (upcomingTurn > 0.35 && aDist < RACE_AI_CONFIG.cornerSlowdownDist) {
    const tFrac = Math.max(0, (aDist - 6.0) / (RACE_AI_CONFIG.cornerSlowdownDist - 6.0));
    const cornerCap = Math.max(12.5, 19.0 - upcomingTurn * 2.4);
    const blendedCap = cornerCap + (desiredSpeed - cornerCap) * tFrac;
    if (desiredSpeed > blendedCap) desiredSpeed = blendedCap;
  }
  if (Math.abs(headingErr) > 0.45) {
    desiredSpeed = Math.min(desiredSpeed, 15.0);
  }

  // Gentle drafting / spacing yield if right behind another racer
  const sinH = Math.sin(r.heading);
  const cosH = Math.cos(r.heading);
  const blockers = [otherRival, playerCar];
  for (let b = 0; b < blockers.length; b++) {
    const blk = blockers[b];
    if (!blk || blk.active === false) continue;
    const bx = blk.x - r.x;
    const bz = blk.z - r.z;
    const fwd = bx * sinH + bz * cosH;
    const lat = bx * cosH - bz * sinH;
    if (fwd > 0 && fwd < 8.5 && Math.abs(lat) < 2.2 && blk.speed < desiredSpeed) {
      desiredSpeed = Math.min(desiredSpeed, Math.max(8.0, blk.speed * 0.96));
    }
  }

  r.currentTargetSpeed = desiredSpeed;

  // Steering & speed integration
  const maxSteer = Math.max(0.48, h.maxSteer);
  const targetSteer = Math.max(-maxSteer, Math.min(maxSteer, headingErr * 1.45));
  const steerBlend = 1 - Math.exp(-h.steerSpeed * 1.35 * stepDt);
  r.steerAngle += (targetSteer - r.steerAngle) * steerBlend;

  r.braking = false;
  if (r.speed < desiredSpeed) {
    const accelBoost = Math.max(h.accel, playerTop * 0.55);
    r.speed = Math.min(desiredSpeed, r.speed + accelBoost * stepDt);
  } else if (r.speed > desiredSpeed + 0.6) {
    r.speed = Math.max(desiredSpeed, r.speed - h.brakeDecel * 0.9 * stepDt);
    r.braking = true;
  }
  if (r.speed > r.maxSpeedOverride) r.speed = r.maxSpeedOverride;

  if (Math.abs(r.speed) > 0.08) {
    const turnRate = (r.speed / h.wheelbase) * Math.tan(r.steerAngle);
    r.heading = wrapRaceAngle(r.heading + turnRate * stepDt);
  }

  const moveSin = Math.sin(r.heading);
  const moveCos = Math.cos(r.heading);
  r.x += moveSin * r.speed * stepDt;
  r.z += moveCos * r.speed * stepDt;

  if (r.slideVx || r.slideVz) {
    r.x += r.slideVx * stepDt;
    r.z += r.slideVz * stepDt;
    const damp = Math.exp(-7.5 * stepDt);
    r.slideVx *= damp;
    r.slideVz *= damp;
    if (Math.abs(r.slideVx) < 0.01) r.slideVx = 0;
    if (Math.abs(r.slideVz) < 0.01) r.slideVz = 0;
  }

  if (clampPointToPolyList(r, graph.drivablePolys, RACE_AI_CONFIG.roadClampMargin)) {
    r.speed *= 0.92;
  }

  r.wheelSpin += (r.speed * stepDt) / h.wheelRadius;
  const latAccel = r.speed * ((r.speed / h.wheelbase) * Math.tan(r.steerAngle));
  const targetRoll = Math.max(-0.085, Math.min(0.085, -latAccel * 0.008));
  const suspBlend = 1 - Math.exp(-10 * stepDt);
  r.bodyRoll += (targetRoll - r.bodyRoll) * suspBlend;
  r.bodyPitch += ((r.braking ? 0.028 : -0.012) - r.bodyPitch) * suspBlend;
}

export function stepRaceRivals(rivals, route, playerCar, playerVehicleId, playerProgress, elapsedMs, dt, graph = DEFAULT_ROAD_GRAPH) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (stepDt === 0 || !rivals || !route) return;
  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    if (!r || !r.active) continue;
    const other = rivals[(i + 1) % rivals.length];
    stepSingleRival(r, other === r ? null : other, playerCar, route, playerVehicleId, playerProgress, elapsedMs, stepDt, graph);
  }
}
