/**
 * Pre-allocated pooled 3D beacons for delivery pickup (yellow) and drop-off (green).
 * Zero per-frame allocations, readable >100m, subtle <=1 Hz pulse.
 */

import * as THREE from 'three';
import { DELIVERY_STATES } from './delivery.js';

function createBeacon(colorHex) {
  const root = new THREE.Group();
  root.visible = false;

  const ringGeo = new THREE.RingGeometry(1.1, 1.55, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.position.y = 0.05;

  const beamGeo = new THREE.CylinderGeometry(1.05, 1.28, 18, 16, 1, true);
  const beamMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.28,
    side: THREE.FrontSide,
    depthWrite: false,
    fog: false,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.position.y = 9.0;

  const gemGeo = new THREE.OctahedronGeometry(0.55, 0);
  const gemMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.94,
    fog: false,
  });
  const gemMesh = new THREE.Mesh(gemGeo, gemMat);
  gemMesh.position.y = 2.6;

  root.add(ringMesh, beamMesh, gemMesh);
  return { root, ringMat, beamMat, gemMesh };
}

export function buildDeliveryMarkers(scene) {
  const pickup = createBeacon(0xf5b820);
  const dropoff = createBeacon(0x16d672);
  scene.add(pickup.root, dropoff.root);

  function animateBeacon(beacon, elapsed, isUrgent) {
    // 0.6 Hz gentle pulse (well below 3 Hz max)
    const wave = 0.5 + 0.5 * Math.sin(elapsed * 3.8);
    beacon.beamMat.opacity = isUrgent ? 0.24 + wave * 0.10 : 0.18 + wave * 0.08;
    beacon.ringMat.opacity = 0.72 + wave * 0.22;
    beacon.gemMesh.position.y = 2.45 + wave * 0.35;
    beacon.gemMesh.rotation.y = elapsed * 1.4;
  }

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
