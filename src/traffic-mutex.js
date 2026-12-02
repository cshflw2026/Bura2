/**
 * First-come FIFO intersection mutex with deadlock timeout guard.
 * Guarantees at most one vehicle occupies each intersection box at a time.
 * Zero DOM, zero WebGL, zero per-frame object churn.
 */

export const MUTEX_DEFAULT_TIMEOUT_SEC = 4.5;

export function createIntersectionMutexState(graph, timeoutSec = MUTEX_DEFAULT_TIMEOUT_SEC) {
  const slots = new Map();
  if (graph && graph.nodes) {
    for (let i = 0; i < graph.nodes.length; i++) {
      const nodeId = graph.nodes[i].id;
      slots.set(nodeId, {
        nodeId,
        occupantId: null,
        holdTimer: 0,
        queue: [],
      });
    }
  }
  return {
    slots,
    timeoutSec,
    timeoutReleases: 0,
  };
}

export function resetIntersectionMutexState(mutexState) {
  if (!mutexState) return;
  for (const slot of mutexState.slots.values()) {
    slot.occupantId = null;
    slot.holdTimer = 0;
    slot.queue.length = 0;
  }
  mutexState.timeoutReleases = 0;
}

export function stepIntersectionMutex(mutexState, dt) {
  if (!mutexState) return;
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (stepDt === 0) return;

  for (const slot of mutexState.slots.values()) {
    if (slot.occupantId !== null) {
      slot.holdTimer += stepDt;
      if (slot.holdTimer >= mutexState.timeoutSec) {
        slot.occupantId = null;
        slot.holdTimer = 0;
        mutexState.timeoutReleases += 1;
      }
    }
  }
}

export function tryEnterIntersection(mutexState, nodeId, vehicleId) {
  if (!mutexState) return true;
  const slot = mutexState.slots.get(nodeId);
  if (!slot) return true;

  if (slot.occupantId === vehicleId) {
    return true;
  }

  if (slot.occupantId === null) {
    if (slot.queue.length === 0) {
      slot.occupantId = vehicleId;
      slot.holdTimer = 0;
      return true;
    }
    if (slot.queue[0] === vehicleId) {
      slot.queue.shift();
      slot.occupantId = vehicleId;
      slot.holdTimer = 0;
      return true;
    }
    if (!slot.queue.includes(vehicleId)) {
      slot.queue.push(vehicleId);
    }
    return false;
  }

  if (!slot.queue.includes(vehicleId)) {
    slot.queue.push(vehicleId);
  }
  return false;
}

export function releaseIntersection(mutexState, nodeId, vehicleId) {
  if (!mutexState || !nodeId) return;
  const slot = mutexState.slots.get(nodeId);
  if (!slot) return;
  if (slot.occupantId === vehicleId) {
    slot.occupantId = null;
    slot.holdTimer = 0;
  }
  const qIdx = slot.queue.indexOf(vehicleId);
  if (qIdx >= 0) {
    slot.queue.splice(qIdx, 1);
  }
}

export function releaseVehicleFromAllIntersections(mutexState, vehicleId) {
  if (!mutexState) return;
  for (const slot of mutexState.slots.values()) {
    if (slot.occupantId === vehicleId) {
      slot.occupantId = null;
      slot.holdTimer = 0;
    }
    const qIdx = slot.queue.indexOf(vehicleId);
    if (qIdx >= 0) {
      slot.queue.splice(qIdx, 1);
    }
  }
}
