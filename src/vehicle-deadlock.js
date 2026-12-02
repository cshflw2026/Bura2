/**
 * Pure per-pair anti-deadlock contact tracker and traffic edge/mutex sync helpers.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { releaseIntersection } from './traffic-mutex.js';

export const DEADLOCK_CONFIG = Object.freeze({
  pushAfterSec: 1.0,
  pushDurationSec: 0.5,
  pushSpeedMs: 3.0,
  ignoreAfterSec: 3.0,
  ignoreDurationSec: 1.0,
  blinkFreqHz: 2.5, // <= 3 flashes/s
});

export function createPairTable(maxRecords = 256) {
  const pairs = [];
  for (let i = 0; i < maxRecords; i++) {
    pairs.push({
      key: -1,
      lastStep: -999,
      contactTime: 0,
      pushTimer: 0,
      ignoreTimer: 0,
      ignoring: false,
    });
  }
  return pairs;
}

export function resetPairTable(pairs) {
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    p.key = -1;
    p.lastStep = -999;
    p.contactTime = 0;
    p.pushTimer = 0;
    p.ignoreTimer = 0;
    p.ignoring = false;
  }
}

export function findOrAllocPair(pairs, stepId, keyA, keyB) {
  const lo = keyA < keyB ? keyA : keyB;
  const hi = keyA < keyB ? keyB : keyA;
  const pairKey = lo * 256 + hi;
  let freeIdx = -1;
  let oldestIdx = 0;
  let oldestStep = Infinity;

  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    if (p.key === pairKey) return p;
    if (p.key < 0 && freeIdx < 0) freeIdx = i;
    if (p.lastStep < oldestStep) {
      oldestStep = p.lastStep;
      oldestIdx = i;
    }
  }
  const rec = pairs[freeIdx >= 0 ? freeIdx : oldestIdx];
  rec.key = pairKey;
  rec.lastStep = stepId;
  rec.contactTime = 0;
  rec.pushTimer = 0;
  rec.ignoreTimer = 0;
  rec.ignoring = false;
  return rec;
}

export function decayUnseenPairs(pairs, stepId, dt) {
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[i];
    if (p.key < 0 || p.lastStep === stepId) continue;
    if (p.ignoring) {
      if (p.ignoreTimer > 0) p.ignoreTimer = Math.max(0, p.ignoreTimer - dt);
      if (p.ignoreTimer <= 0) {
        p.ignoring = false;
        p.contactTime = 0;
        p.pushTimer = 0;
        p.key = -1;
      }
    } else {
      p.contactTime = Math.max(0, p.contactTime - dt * 2.5);
      p.pushTimer = 0;
      if (p.contactTime <= 0 && stepId - p.lastStep > 4) p.key = -1;
    }
  }
}

export function updatePairDeadlockState(pair, a, b, hit, dt) {
  if (!hit) {
    if (pair.ignoring && pair.ignoreTimer <= 0) {
      pair.ignoring = false;
      pair.contactTime = 0;
      pair.pushTimer = 0;
    } else if (!pair.ignoring) {
      pair.contactTime = Math.max(0, pair.contactTime - dt * 2.5);
      pair.pushTimer = 0;
    }
    return 'clear';
  }

  if (pair.ignoring) {
    if (pair.ignoreTimer > 0) {
      pair.ignoreTimer = Math.max(0, pair.ignoreTimer - dt);
      a.deadlockBlinkTimer = Math.max(a.deadlockBlinkTimer || 0, pair.ignoreTimer + 0.05);
      b.deadlockBlinkTimer = Math.max(b.deadlockBlinkTimer || 0, pair.ignoreTimer + 0.05);
    }
    return 'ignore';
  }

  pair.contactTime += dt;
  if (pair.contactTime >= DEADLOCK_CONFIG.ignoreAfterSec) {
    pair.ignoring = true;
    pair.ignoreTimer = DEADLOCK_CONFIG.ignoreDurationSec;
    pair.contactTime = 0;
    pair.pushTimer = 0;
    a.deadlockBlinkTimer = DEADLOCK_CONFIG.ignoreDurationSec;
    b.deadlockBlinkTimer = DEADLOCK_CONFIG.ignoreDurationSec;
    return 'ignore';
  }

  if (pair.contactTime >= DEADLOCK_CONFIG.pushAfterSec && pair.pushTimer <= 0) {
    pair.pushTimer = DEADLOCK_CONFIG.pushDurationSec;
  }
  return 'active';
}

export function syncTrafficCarAfterPush(c, graph, mutex) {
  if (!c || !graph) return;
  if (c.holdingNodeId && mutex) {
    const node = graph.nodeById.get(c.holdingNodeId);
    if (!node || Math.abs(c.x - node.x) > node.halfW + 3.2 || Math.abs(c.z - node.z) > node.halfD + 3.2) {
      releaseIntersection(mutex, c.holdingNodeId, c.id);
      c.holdingNodeId = null;
      if (c.phase === 'CROSSING') {
        c.phase = 'EDGE';
        c.edgeId = c.nextEdgeId || c.edgeId;
        c.nextEdgeId = null;
      }
    }
  }
  if (c.phase === 'EDGE' && c.edgeId) {
    const edge = graph.edgeById.get(c.edgeId);
    if (edge) {
      const dx = c.x - edge.startX;
      const dz = c.z - edge.startZ;
      c.s = Math.max(0, Math.min(edge.travelLength, dx * edge.fx + dz * edge.fz));
      const lat = -dx * edge.fz + dz * edge.fx;
      c.latOffset = Math.max(-5.0, Math.min(5.0, lat));
    }
  } else if (c.phase === 'CROSSING') {
    const t = c.crossT || 0;
    const inv = 1 - t;
    const bx = inv * inv * c.crossStartX + 2 * inv * t * c.crossCtrlX + t * t * c.crossEndX;
    const bz = inv * inv * c.crossStartZ + 2 * inv * t * c.crossCtrlZ + t * t * c.crossEndZ;
    c.crossOffX = Math.max(-5.0, Math.min(5.0, c.x - bx));
    c.crossOffZ = Math.max(-5.0, Math.min(5.0, c.z - bz));
  }
}
