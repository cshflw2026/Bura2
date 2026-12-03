/**
 * Pure deterministic world locations for Autosalon (Dealership) and Garaža (Garage),
 * anchored cleanly along the road graph sidewalks with zero overlaps.
 * Zero DOM, zero WebGL, zero allocations.
 */

import { WANTED_STATES, tryClearWantedAtHideout } from './wanted.js';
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
    carRadius: 4.5,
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

const _hideoutRes = { triggered: false, blockedReasonKey: '' };

export function stepGarageHideout(wanted, player, activeCar, mission = null) {
  _hideoutRes.triggered = false;
  _hideoutRes.blockedReasonKey = '';
  if (!wanted || (wanted.status !== WANTED_STATES.SEARCHING && wanted.status !== WANTED_STATES.WANTED)) {
    return _hideoutRes;
  }
  const garage = getLocationById('garage');
  if (!garage) return _hideoutRes;
  const inCar = Boolean(player && (player.mode === 'DRIVING' || player.mode === 'ENTERING'));
  const px = inCar && activeCar ? activeCar.x : (player ? player.x : 0);
  const pz = inCar && activeCar ? activeCar.z : (player ? player.z : 0);
  const rad = inCar ? (garage.carRadius || 4.5) : garage.triggerRadius;
  const dx = px - garage.x;
  const dz = pz - garage.z;
  if (dx * dx + dz * dz > rad * rad) return _hideoutRes;

  const inMission = Boolean(mission && mission.status && mission.status !== 'IDLE' && mission.status !== 'COMPLETED');
  if (inMission) {
    _hideoutRes.blockedReasonKey = 'locationBlockedMission';
    return _hideoutRes;
  }
  if (wanted.status === WANTED_STATES.WANTED) {
    _hideoutRes.blockedReasonKey = 'hideoutBlockedWanted';
    return _hideoutRes;
  }
  _hideoutRes.triggered = tryClearWantedAtHideout(wanted);
  return _hideoutRes;
}
