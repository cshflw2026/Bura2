import * as THREE from 'three';
import { computeTierCounts } from './district-facades.js';
import { createPopinState, stepPopinInstance } from './popin-fade.js';

const _cullFrustum = new THREE.Frustum();
const _cullProjScreen = new THREE.Matrix4();
const _cullSphere = new THREE.Sphere(new THREE.Vector3(), 2.5);
const _fadeMat = new THREE.Matrix4();

export function createCulledInstancedBatch(scene, geometry, material, items, setTransform, opts = {}) {
  if (!items || items.length === 0) return null;
  const sorted = items.slice().sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0));
  const counts = computeTierCounts(sorted.length);
  const inst = new THREE.InstancedMesh(geometry, material, sorted.length);
  inst.castShadow = opts.castShadow ?? false;
  inst.receiveShadow = opts.receiveShadow ?? true;
  inst.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const matrices = new Array(sorted.length);
  const xs = new Float32Array(sorted.length);
  const ys = new Float32Array(sorted.length);
  const zs = new Float32Array(sorted.length);
  const hasColor = Boolean(opts.hasColor);
  const colors = hasColor ? new Array(sorted.length) : null;

  for (let i = 0; i < sorted.length; i++) {
    const it = sorted[i];
    setTransform(it, dummy);
    dummy.updateMatrix();
    matrices[i] = dummy.matrix.clone();
    xs[i] = it.x ?? ((it.x1 + it.x2) * 0.5);
    ys[i] = opts.centerY ?? it.y ?? 1.0;
    zs[i] = it.z ?? ((it.z1 + it.z2) * 0.5);
    inst.setMatrixAt(i, matrices[i]);
    if (hasColor) {
      colors[i] = new THREE.Color(it.color || it.tint || 0xffffff);
      inst.setColorAt(i, colors[i]);
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  if (hasColor && inst.instanceColor) inst.instanceColor.needsUpdate = true;
  scene.add(inst);

  return {
    inst,
    matrices,
    xs,
    ys,
    zs,
    colors,
    counts,
    radius: opts.radius ?? 2.2,
    minDistOverride: opts.minDistOverride ?? 0,
    maxDistOverride: opts.maxDistOverride ?? Infinity,
    popin: opts.popinFade ? createPopinState(sorted.length) : null,
    fadeBand: opts.fadeBand ?? 20,
    hysteresis: opts.hysteresis ?? 5,
  };
}

export function updateCulledBatches(culledBatches, camera, qualitySpec) {
  if (culledBatches.length === 0 || !camera) return;
  _cullProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _cullFrustum.setFromProjectionMatrix(_cullProjScreen);
  const baseMaxDist = qualitySpec?.propDrawDist ?? 180;
  const tierKey = qualitySpec?.id === 'low' ? 'low' : qualitySpec?.id === 'medium' ? 'medium' : 'high';
  const cx = camera.position.x;
  const cz = camera.position.z;

  for (let b = 0; b < culledBatches.length; b++) {
    const batch = culledBatches[b];
    const limit = batch.counts[tierKey];
    const minDist = batch.minDistOverride;
    const minDistSq = minDist > 0 ? minDist * minDist : -1;
    const maxDist = Math.min(baseMaxDist, batch.maxDistOverride);
    const maxDistSq = maxDist * maxDist;
    let writeIdx = 0;
    _cullSphere.radius = batch.radius;

    for (let i = 0; i < limit; i++) {
      const dx = batch.xs[i] - cx;
      const dz = batch.zs[i] - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq <= minDistSq) continue;

      let scale = 1.0;
      if (batch.popin) {
        const dist = Math.sqrt(dSq);
        scale = stepPopinInstance(batch.popin, i, dist, {
          cullDist: maxDist,
          fadeBand: batch.fadeBand,
          hysteresis: batch.hysteresis,
        });
        if (scale <= 0.002) continue;
      } else if (dSq > maxDistSq) {
        continue;
      }

      _cullSphere.center.set(batch.xs[i], batch.ys[i], batch.zs[i]);
      if (!_cullFrustum.intersectsSphere(_cullSphere)) continue;

      if (scale < 0.999) {
        _fadeMat.copy(batch.matrices[i]);
        const e = _fadeMat.elements;
        e[0] *= scale; e[1] *= scale; e[2] *= scale;
        e[4] *= scale; e[5] *= scale; e[6] *= scale;
        e[8] *= scale; e[9] *= scale; e[10] *= scale;
        batch.inst.setMatrixAt(writeIdx, _fadeMat);
      } else {
        batch.inst.setMatrixAt(writeIdx, batch.matrices[i]);
      }
      if (batch.colors) batch.inst.setColorAt(writeIdx, batch.colors[i]);
      writeIdx += 1;
    }

    batch.inst.count = writeIdx;
    batch.inst.visible = writeIdx > 0;
    if (writeIdx > 0) {
      batch.inst.instanceMatrix.needsUpdate = true;
      if (batch.colors && batch.inst.instanceColor) batch.inst.instanceColor.needsUpdate = true;
    }
  }
}
