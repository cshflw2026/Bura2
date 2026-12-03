/**
 * Pure deterministic world locations for Autosalon (Dealership) and Garaža (Garage),
 * anchored cleanly along the road graph sidewalks with zero overlaps.
 * Zero DOM, zero WebGL, zero allocations.
 */

import { WANTED_STATES } from './wanted.js';
import { DELIVERY_STATES } from './delivery.js';

export const WORLD_LOCATIONS = Object.freeze([
  Object.freeze({
    id: 'dealership',
    x: 6.2,
    y: 0.12,
    z: -36.0,
    triggerRadius: 3.4,
    colorHex: 0x3ec8ff,
    mapColor: '#3ec8ff',
    letter: 'A',
  }),
  Object.freeze({
    id: 'garage',
    x: 6.2,
    y: 0.12,
    z: 89.0,
    triggerRadius: 3.4,
    colorHex: 0xf08c3a,
    mapColor: '#f08c3a',
    letter: 'G',
  }),
]);

export const GARAGE_CAR_SPAWN = Object.freeze({
  x: -1.4,
  y: 0,
  z: 86.0,
  heading: Math.PI,
});

export function getLocationById(id) {
  for (let i = 0; i < WORLD_LOCATIONS.length; i++) {
    if (WORLD_LOCATIONS[i].id === id) return WORLD_LOCATIONS[i];
  }
  return null;
}

export function getLocationAvailability(wanted, delivery, mission = null) {
  if (mission && mission.status && mission.status !== 'IDLE' && mission.status !== 'COMPLETED') {
    return { available: false, reasonKey: 'locationBlockedMission' };
  }
  if (
    wanted &&
    wanted.status !== WANTED_STATES.CLEAN &&
    wanted.status !== WANTED_STATES.ESCAPED
  ) {
    return { available: false, reasonKey: 'locationBlockedWanted' };
  }
  if (
    delivery &&
    (delivery.status === DELIVERY_STATES.GOTO_PICKUP ||
      delivery.status === DELIVERY_STATES.GOTO_DROPOFF)
  ) {
    return { available: false, reasonKey: 'locationBlockedDelivery' };
  }
  return { available: true, reasonKey: '' };
}

const _nearbyScratch = {
  location: null,
  distSq: 0,
  available: false,
  reasonKey: '',
};

export function findNearbyLocation(player, wanted, delivery, mission = null) {
  if (!player || player.mode !== 'ON_FOOT') return null;
  let best = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < WORLD_LOCATIONS.length; i++) {
    const loc = WORLD_LOCATIONS[i];
    const dx = player.x - loc.x;
    const dz = player.z - loc.z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= loc.triggerRadius * loc.triggerRadius && dSq < bestDistSq) {
      best = loc;
      bestDistSq = dSq;
    }
  }
  if (!best) return null;
  const avail = getLocationAvailability(wanted, delivery, mission);
  _nearbyScratch.location = best;
  _nearbyScratch.distSq = bestDistSq;
  _nearbyScratch.available = avail.available;
  _nearbyScratch.reasonKey = avail.reasonKey;
  return _nearbyScratch;
}
