/**
 * InstancedMesh renderer for stylized blood droplets and flat ground splatter decals.
 * Only 2 draw calls total (max 64 droplets + max 24 decals), zero per-frame allocations.
 */

import * as THREE from 'three';
import {
  DEFAULT_BLOOD_MODE,
  MAX_BLOOD_DECALS,
  MAX_BLOOD_PARTICLES,
  createBloodFxState,
  enforceBloodCaps,
  normalizeBloodMode,
  resetBloodFxState,
  spawnBloodHit,
  stepBloodFxState,
} from './blood-fx.js';

const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _dummyMat = new THREE.Matrix4();
const _upAxis = new THREE.Vector3(0, 1, 0);

function createSplatterGeometry() {
  const geo = new THREE.CircleGeometry(0.5, 9);
  const pos = geo.attributes.position;
  for (let i = 1; i < pos.count; i++) {
    const angle = (i / (pos.count - 1)) * Math.PI * 2;
    const lobe = 0.84 + 0.22 * Math.sin(angle * 3.0 + 0.5);
    pos.setX(i, pos.getX(i) * lobe);
    pos.setY(i, pos.getY(i) * (0.88 + 0.16 * Math.cos(angle * 2.0)));
  }
  pos.needsUpdate = true;
  geo.rotateX(-Math.PI * 0.5);
  return geo;
}

function hideAllInstances(instMesh, count) {
  _dummyPos.set(0, -100, 0);
  _dummyQuat.identity();
  _dummyScale.set(0, 0, 0);
  _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
  for (let i = 0; i < count; i++) {
    instMesh.setMatrixAt(i, _dummyMat);
  }
  instMesh.instanceMatrix.needsUpdate = true;
}

export function createBloodFxPool(scene) {
  const state = createBloodFxState();
  let currentMode = DEFAULT_BLOOD_MODE;
  let currentQuality = 'high';

  const particleGeo = new THREE.BoxGeometry(1, 1, 1);
  const particleMat = new THREE.MeshBasicMaterial({ color: 0x7c1216 });
  const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, MAX_BLOOD_PARTICLES);
  particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  particleMesh.frustumCulled = false;
  particleMesh.castShadow = false;
  particleMesh.receiveShadow = false;
  hideAllInstances(particleMesh, MAX_BLOOD_PARTICLES);
  scene.add(particleMesh);

  const decalGeo = createSplatterGeometry();
  const decalMat = new THREE.MeshBasicMaterial({
    color: 0x560b0f,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, MAX_BLOOD_DECALS);
  decalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  decalMesh.frustumCulled = false;
  decalMesh.castShadow = false;
  decalMesh.receiveShadow = false;
  hideAllInstances(decalMesh, MAX_BLOOD_DECALS);
  scene.add(decalMesh);

  let hadVisibleLastFrame = false;

  function syncMatrices() {
    const anyVisible = state.activeParticles > 0 || state.activeDecals > 0;
    if (!anyVisible && !hadVisibleLastFrame) return;
    hadVisibleLastFrame = anyVisible;

    particleMesh.visible = state.activeParticles > 0;
    if (state.activeParticles > 0) {
      _dummyQuat.identity();
      for (let i = 0; i < MAX_BLOOD_PARTICLES; i++) {
        const p = state.particles[i];
        if (!p.active) {
          _dummyPos.set(0, -100, 0);
          _dummyScale.set(0, 0, 0);
        } else {
          const lifeScale = Math.max(0.25, 1 - (p.age / p.maxAge) * 0.65);
          const s = p.size * lifeScale;
          _dummyPos.set(p.x, p.y, p.z);
          _dummyScale.set(s, s, s);
        }
        _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
        particleMesh.setMatrixAt(i, _dummyMat);
      }
      particleMesh.instanceMatrix.needsUpdate = true;
    }

    decalMesh.visible = state.activeDecals > 0;
    if (state.activeDecals > 0) {
      for (let i = 0; i < MAX_BLOOD_DECALS; i++) {
        const d = state.decals[i];
        if (!d.active || d.opacity <= 0.005) {
          _dummyPos.set(0, -100, 0);
          _dummyQuat.identity();
          _dummyScale.set(0, 0, 0);
        } else {
          const fadeScale = Math.sqrt(d.opacity);
          _dummyPos.set(d.x, d.y, d.z);
          _dummyQuat.setFromAxisAngle(_upAxis, d.yaw);
          _dummyScale.set(d.scaleX * fadeScale, 1, d.scaleZ * fadeScale);
        }
        _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
        decalMesh.setMatrixAt(i, _dummyMat);
      }
      decalMesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    state,
    setMode(mode) {
      currentMode = normalizeBloodMode(mode);
      enforceBloodCaps(state, currentMode, currentQuality);
      syncMatrices();
    },
    getMode: () => currentMode,
    setQualityTier(tier) {
      currentQuality = tier || 'high';
      enforceBloodCaps(state, currentMode, currentQuality);
      syncMatrices();
    },
    spawnHit(x, y, z, groundY, dirX, dirZ, speedScale = 1) {
      return spawnBloodHit(state, {
        x, y, z, groundY, dirX, dirZ,
        mode: currentMode,
        qualityTier: currentQuality,
        speedScale,
      });
    },
    step(dt) {
      stepBloodFxState(state, dt, currentMode, currentQuality);
      syncMatrices();
    },
    reset() {
      resetBloodFxState(state);
      syncMatrices();
    },
  };
}
