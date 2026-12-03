/**
 * Pre-allocated pooled 3D beacons for delivery pickup (yellow) and drop-off (green).
 * Zero per-frame allocations, readable >100m, subtle <=1 Hz pulse.
 */

import * as THREE from 'three';
import { DELIVERY_STATES } from './delivery.js';

let _ringGeo = null;
let _beamGeo = null;
let _gemGeo = null;

function ensureBeaconGeos() {
  if (!_ringGeo) {
    _ringGeo = new THREE.RingGeometry(1.1, 1.55, 24);
    _ringGeo.rotateX(-Math.PI / 2);
    _beamGeo = new THREE.CylinderGeometry(1.05, 1.28, 18, 16, 1, true);
    _gemGeo = new THREE.OctahedronGeometry(0.55, 0);
  }
}

function createBeacon(colorHex) {
  ensureBeaconGeos();
  const root = new THREE.Group();
  root.visible = false;

  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  const ringMesh = new THREE.Mesh(_ringGeo, ringMat);
  ringMesh.position.y = 0.05;

  const beamMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.28,
    side: THREE.FrontSide,
    depthWrite: false,
    fog: false,
  });
  const beamMesh = new THREE.Mesh(_beamGeo, beamMat);
  beamMesh.position.y = 9.0;

  const gemMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.94,
    fog: false,
  });
  const gemMesh = new THREE.Mesh(_gemGeo, gemMat);
  gemMesh.position.y = 2.6;

  root.add(ringMesh, beamMesh, gemMesh);
  return { root, ringMat, beamMat, gemMat, gemMesh };
}

function animateBeacon(beacon, elapsed, isUrgent, dimmed = false) {
  const wave = 0.5 + 0.5 * Math.sin(elapsed * 3.8);
  if (dimmed) {
    beacon.beamMat.opacity = 0.05;
    beacon.ringMat.opacity = 0.25;
    beacon.gemMat.opacity = 0.35;
    beacon.gemMesh.position.y = 2.4;
    beacon.gemMesh.rotation.y = elapsed * 0.4;
    return;
  }
  beacon.beamMat.opacity = isUrgent ? 0.24 + wave * 0.10 : 0.18 + wave * 0.08;
  beacon.ringMat.opacity = 0.72 + wave * 0.22;
  beacon.gemMat.opacity = 0.94;
  beacon.gemMesh.position.y = 2.45 + wave * 0.35;
  beacon.gemMesh.rotation.y = elapsed * 1.4;
}

export function buildDeliveryMarkers(scene) {
  const pickup = createBeacon(0xf5b820);
  const dropoff = createBeacon(0x16d672);
  scene.add(pickup.root, dropoff.root);

  return {
    sync(delivery, elapsed) {
      if (!delivery) {
        pickup.root.visible = false;
        dropoff.root.visible = false;
        return;
      }

      const showPickup =
        delivery.status === DELIVERY_STATES.IDLE ||
        delivery.status === DELIVERY_STATES.GOTO_PICKUP;

      if (showPickup) {
        pickup.root.visible = true;
        pickup.root.position.set(delivery.pickupX, 0, delivery.pickupZ);
        animateBeacon(pickup, elapsed, delivery.status === DELIVERY_STATES.GOTO_PICKUP);
      } else {
        pickup.root.visible = false;
      }

      const activeStop =
        delivery.status === DELIVERY_STATES.GOTO_DROPOFF &&
        delivery.stops &&
        delivery.stopIndex < delivery.stops.length
          ? delivery.stops[delivery.stopIndex]
          : null;

      if (activeStop) {
        dropoff.root.visible = true;
        dropoff.root.position.set(activeStop.x, 0, activeStop.z);
        animateBeacon(dropoff, elapsed, true);
      } else {
        dropoff.root.visible = false;
      }
    },
  };
}

export function buildLocationMarkers(scene, locations) {
  const entries = [];
  for (let i = 0; i < locations.length; i++) {
    const loc = locations[i];
    const beacon = createBeacon(loc.colorHex);
    beacon.root.visible = true;
    beacon.root.position.set(loc.x, 0, loc.z);
    scene.add(beacon.root);
    entries.push(beacon);
  }

  return {
    sync(availability, elapsed) {
      const dimmed = Boolean(availability && !availability.available);
      for (let i = 0; i < entries.length; i++) {
        animateBeacon(entries[i], elapsed + i * 0.8, false, dimmed);
      }
    },
  };
}

export function buildMissionMarkers(scene, giver) {
  const giverBeacon = createBeacon(giver ? giver.colorHex : 0xf4c542);
  const targetBeacon = createBeacon(0xffd24a);
  scene.add(giverBeacon.root, targetBeacon.root);

  return {
    sync(mission, target, elapsed, dimmedGiver = false) {
      const isIdle = !mission || mission.status === 'IDLE';
      if (isIdle && giver) {
        giverBeacon.root.visible = true;
        giverBeacon.root.position.set(giver.x, 0, giver.z);
        animateBeacon(giverBeacon, elapsed, false, dimmedGiver);
      } else {
        giverBeacon.root.visible = false;
      }

      if (mission && mission.status === 'ACTIVE' && target && target.showBeacon !== false) {
        targetBeacon.root.visible = true;
        targetBeacon.root.position.set(target.x, 0, target.z);
        animateBeacon(targetBeacon, elapsed + 0.4, true, false);
      } else {
        targetBeacon.root.visible = false;
      }
    },
  };
}
