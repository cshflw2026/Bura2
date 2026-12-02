/**
 * Pure traffic forward-cone obstacle sensing, AI unstick reverse/steer recovery,
 * and road-edge lane projection helpers.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { getVehicleSpec } from './vehicles.js';
import { releaseIntersection } from './traffic-mutex.js';

// cos(30 deg) for +-30 degree forward awareness cone
const FORWARD_CONE_COS = 0.8660254037844387;
const PED_CONE_COS = 0.78;

export function findNearestAheadGap(traffic, self, playerCar, player, pedestrians, police = null) {
  let minCenterDist = 999.0;
  const sinH = Math.sin(self.heading);
  const cosH = Math.cos(self.heading);
  const safeVehicleRange = 22.0;

  const checkVehicle = (tx, tz) => {
    const dx = tx - self.x;
    const dz = tz - self.z;
    const ahead = dx * sinH + dz * cosH;
    if (ahead <= 0.1 || ahead >= minCenterDist || ahead > safeVehicleRange) return;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.1 && (ahead / dist) < FORWARD_CONE_COS) return;
    minCenterDist = ahead;
  };

  for (let i = 0; i < traffic.pool.length; i++) {
    const o = traffic.pool[i];
    if (!o.active || o.id === self.id) continue;
    checkVehicle(o.x, o.z);
  }
  if (playerCar) checkVehicle(playerCar.x, playerCar.z);
  if (police && police.cruisers) {
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (u.active) checkVehicle(u.x, u.z);
    }
  }

  const checkActor = (tx, tz) => {
    const dx = tx - self.x;
    const dz = tz - self.z;
    const ahead = dx * sinH + dz * cosH;
    if (ahead <= 0.25 || ahead >= minCenterDist || ahead > 18.0) return;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.1 && (ahead / dist) < PED_CONE_COS) return;
    const lat = Math.abs(dx * cosH - dz * sinH);
    if (lat < 1.45) {
      minCenterDist = Math.max(0.4, ahead - 1.4);
    }
  };

  if (player && player.visible) checkActor(player.x, player.z);
  if (pedestrians && pedestrians.pool) {
    for (let i = 0; i < pedestrians.pool.length; i++) {
      const p = pedestrians.pool[i];
      if (p.active && p.state !== 'DOWNED') checkActor(p.x, p.z);
    }
  }

  return minCenterDist;
}

export function stepTrafficContactRecovery(traffic, c, edge, stepDt, centerGap = 999) {
  if (c.holdingNodeId) {
    const node = traffic.graph.nodeById.get(c.holdingNodeId);
    if (!node || Math.abs(c.x - node.x) > node.halfW + 3.2 || Math.abs(c.z - node.z) > node.halfD + 3.2) {
      releaseIntersection(traffic.mutex, c.holdingNodeId, c.id);
      c.holdingNodeId = null;
      if (c.phase === 'CROSSING') {
        c.phase = 'EDGE';
        c.edgeId = c.nextEdgeId || c.edgeId;
        c.nextEdgeId = null;
      }
    }
  }

  if (c._inContact) {
    c.contactTimer = (c.contactTimer || 0) + stepDt;
    c._inContact = false;
  } else {
    c.contactTimer = Math.max(0, (c.contactTimer || 0) - stepDt * 2.0);
  }

  if (c.contactTimer > 1.0 && (c.recoverTimer || 0) <= 0) {
    const clearAhead = centerGap > 6.5;
    c.recoverDir = (c._contactRear && !c._contactFront && clearAhead) ? 1 : -1;
    c.recoverTimer = 1.0;
    c.recoverSteer = (c.id % 2 === 0 ? 1 : -1) * 0.45;
    c.contactTimer = 0;
    c.bumpTimer = 0;
  }

  if ((c.recoverTimer || 0) <= 0) return false;

  c.recoverTimer = Math.max(0, c.recoverTimer - stepDt);
  c.braking = c.recoverDir < 0;
  const recSpeed = c.recoverDir > 0 ? 4.2 : -3.4;
  c.speed = recSpeed;
  const sinH = Math.sin(c.heading);
  const cosH = Math.cos(c.heading);
  c.x += sinH * recSpeed * stepDt;
  c.z += cosH * recSpeed * stepDt;

  if (edge && c.phase === 'EDGE') {
    const dx = c.x - edge.startX;
    const dz = c.z - edge.startZ;
    c.s = Math.max(-3.6, Math.min(edge.travelLength, dx * edge.fx + dz * edge.fz));
    const lat = -dx * edge.fz + dz * edge.fx + c.recoverSteer * 1.4 * stepDt;
    c.latOffset = Math.max(-2.6, Math.min(2.6, lat));
    c.x = edge.startX + edge.fx * c.s - edge.fz * c.latOffset;
    c.z = edge.startZ + edge.fz * c.s + edge.fx * c.latOffset;
  }

  if (c.slideVx || c.slideVz) {
    c.x += c.slideVx * stepDt;
    c.z += c.slideVz * stepDt;
    const damp = Math.exp(-7.5 * stepDt);
    c.slideVx *= damp;
    c.slideVz *= damp;
  }

  const wRad = getVehicleSpec(c.vehicleId).handling.wheelRadius;
  c.wheelSpin += (recSpeed * stepDt) / wRad;
  return true;
}
