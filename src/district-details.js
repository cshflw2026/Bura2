import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHUNK_CONFIG, getChunkGridCoords } from './world-chunks.js';
import { VEHICLE_CATALOG } from './vehicles.js';
import { computeWindAmplitudes, computeTierCounts } from './district-facades.js';
import {
  createOliveGeometry,
  createBushGeometry,
  createBougainvilleaGeometry,
  extractCarModelAsset,
  pushPlazaSlab,
  pushFountain,
  pushCourtyardWall,
  pushPergola,
  pushBench,
  pushTable,
  pushPlanter,
  pushPocketBed,
  pushParkingBay,
  pushBin,
  pushHydrant,
  pushSignPole,
  pushAwning,
} from './district-mesh-builders.js';
import {
  pushBalcony,
  pushShutters,
  pushChimney,
  pushRoofRidge,
  pushAcUnit,
  createLaundryCordGeometry,
  createLaundryClothGeometry,
  createLaundryMaterials,
  applyFoliageWindShader,
} from './district-facade-meshes.js';
import { buildGroundDetailsMeshes } from './district-ground-mesh.js';

function createCulledInstancedBatch(scene, geometry, material, items, setTransform, opts = {}) {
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
    maxDistOverride: opts.maxDistOverride ?? Infinity,
  };
}

function createParkedCarBatches(scene, parkedCars, carGltfs) {
  if (!parkedCars || parkedCars.length === 0 || !carGltfs) return [];
  const models = ['hatchback', 'sedan', 'van'];
  const batches = [];
  const dummy = new THREE.Object3D();

  for (let m = 0; m < models.length; m++) {
    const key = models[m];
    const items = parkedCars.filter((c) => c.model === key).sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0));
    if (items.length === 0) continue;
    const scale = VEHICLE_CATALOG[key]?.scale || 1.45;
    const asset = extractCarModelAsset(carGltfs[key], scale);
    if (!asset) continue;

    const inst = new THREE.InstancedMesh(asset.geometry, asset.material, items.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.frustumCulled = false;

    const matrices = new Array(items.length);
    const colors = new Array(items.length);
    const xs = new Float32Array(items.length);
    const ys = new Float32Array(items.length);
    const zs = new Float32Array(items.length);

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY || 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      matrices[i] = dummy.matrix.clone();
      colors[i] = new THREE.Color(it.tint || 0xffffff);
      xs[i] = it.x;
      ys[i] = (it.y || 0.12) + 0.9;
      zs[i] = it.z;
      inst.setMatrixAt(i, matrices[i]);
      inst.setColorAt(i, colors[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    scene.add(inst);

    batches.push({
      inst,
      matrices,
      colors,
      xs,
      ys,
      zs,
      counts: computeTierCounts(items.length),
      radius: 3.2,
      maxDistOverride: Infinity,
    });
  }
  return batches;
}

const _cullFrustum = new THREE.Frustum();
const _cullProjScreen = new THREE.Matrix4();
const _cullSphere = new THREE.Sphere(new THREE.Vector3(), 2.5);

export function buildDistrictDetails(scene, layout, chunkEntries, opts = {}) {
  const details = layout?.details;
  if (!details) return { setQualityTier: () => {}, updateVisibility: () => {}, updateWind: () => {} };

  const chunkGeoBuckets = new Map();
  const getBucket = (x, z) => {
    const { id } = getChunkGridCoords(x, z, CHUNK_CONFIG.size);
    let arr = chunkGeoBuckets.get(id);
    if (!arr) { arr = []; chunkGeoBuckets.set(id, arr); }
    return arr;
  };

  for (let i = 0; i < details.plazaSlabs.length; i++) pushPlazaSlab(getBucket(details.plazaSlabs[i].x, details.plazaSlabs[i].z), details.plazaSlabs[i]);
  for (let i = 0; i < details.fountains.length; i++) pushFountain(getBucket(details.fountains[i].x, details.fountains[i].z), details.fountains[i]);
  for (let i = 0; i < details.courtyardWalls.length; i++) {
    const w = details.courtyardWalls[i];
    pushCourtyardWall(getBucket((w.minX + w.maxX) * 0.5, (w.minZ + w.maxZ) * 0.5), w);
  }
  for (let i = 0; i < details.pergolaSheds.length; i++) pushPergola(getBucket(details.pergolaSheds[i].x, details.pergolaSheds[i].z), details.pergolaSheds[i]);
  for (let i = 0; i < details.pocketBeds.length; i++) pushPocketBed(getBucket(details.pocketBeds[i].x, details.pocketBeds[i].z), details.pocketBeds[i]);
  for (let i = 0; i < details.parkingBays.length; i++) pushParkingBay(getBucket(details.parkingBays[i].x, details.parkingBays[i].z), details.parkingBays[i]);
  for (let i = 0; i < details.benches.length; i++) pushBench(getBucket(details.benches[i].x, details.benches[i].z), details.benches[i]);
  for (let i = 0; i < details.tables.length; i++) pushTable(getBucket(details.tables[i].x, details.tables[i].z), details.tables[i]);
  for (let i = 0; i < details.extraPlanters.length; i++) pushPlanter(getBucket(details.extraPlanters[i].x, details.extraPlanters[i].z), details.extraPlanters[i]);
  for (let i = 0; i < details.bins.length; i++) pushBin(getBucket(details.bins[i].x, details.bins[i].z), details.bins[i]);
  for (let i = 0; i < details.hydrants.length; i++) pushHydrant(getBucket(details.hydrants[i].x, details.hydrants[i].z), details.hydrants[i]);
  for (let i = 0; i < details.signPoles.length; i++) pushSignPole(getBucket(details.signPoles[i].x, details.signPoles[i].z), details.signPoles[i]);
  for (let i = 0; i < details.awnings.length; i++) pushAwning(getBucket(details.awnings[i].x, details.awnings[i].z), details.awnings[i]);
  for (let i = 0; i < (details.balconies?.length || 0); i++) pushBalcony(getBucket(details.balconies[i].x, details.balconies[i].z), details.balconies[i]);
  for (let i = 0; i < (details.shutters?.length || 0); i++) pushShutters(getBucket(details.shutters[i].x, details.shutters[i].z), details.shutters[i]);
  for (let i = 0; i < (details.chimneys?.length || 0); i++) pushChimney(getBucket(details.chimneys[i].x, details.chimneys[i].z), details.chimneys[i]);
  for (let i = 0; i < (details.roofRidges?.length || 0); i++) pushRoofRidge(getBucket(details.roofRidges[i].x, details.roofRidges[i].z), details.roofRidges[i]);
  for (let i = 0; i < (details.acUnits?.length || 0); i++) pushAcUnit(getBucket(details.acUnits[i].x, details.acUnits[i].z), details.acUnits[i]);

  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.03 });
  for (let i = 0; i < chunkEntries.length; i++) {
    const entry = chunkEntries[i];
    const parts = chunkGeoBuckets.get(entry.chunk.id);
    if (!parts || parts.length === 0) continue;
    const merged = mergeGeometries(parts, false);
    for (let k = 0; k < parts.length; k++) parts[k].dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, staticMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    entry.nearPropsGroup.add(mesh);
  }

  const foliageUniforms = { uWindTime: { value: 0 }, uWindAmp: { value: 1.0 } };
  if (opts.palmLeafMat) applyFoliageWindShader(opts.palmLeafMat, { minY: 0.14, amp: 0.032, freq: 1.55, uniformsRef: foliageUniforms, tag: 'palm' });
  if (opts.cypressLeafMat) applyFoliageWindShader(opts.cypressLeafMat, { minY: 0.25, amp: 0.024, freq: 1.4, uniformsRef: foliageUniforms, tag: 'cyp' });

  const oliveMat = applyFoliageWindShader(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02 }),
    { minY: 1.35, amp: 0.038, freq: 1.75, uniformsRef: foliageUniforms, tag: 'olive' }
  );
  const shrubMat = applyFoliageWindShader(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02 }),
    { minY: 0.15, amp: 0.032, freq: 2.1, uniformsRef: foliageUniforms, tag: 'shrub' }
  );

  const staticTierBatches = [];
  const culledBatches = [];

  const oliveBatch = createCulledInstancedBatch(scene, createOliveGeometry(), oliveMat, details.olives, (it, d) => {
    d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.rotY || 0, 0); d.scale.setScalar(it.scale || 1);
  }, { castShadow: true, radius: 3.4, centerY: 1.8 });
  if (oliveBatch) culledBatches.push(oliveBatch);

  const bushBatch = createCulledInstancedBatch(scene, createBushGeometry(), shrubMat, details.bushes, (it, d) => {
    d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.rotY || 0, 0); d.scale.setScalar(it.scale || 1);
  }, { castShadow: false, radius: 1.5, centerY: 0.45, maxDistOverride: 135 });
  if (bushBatch) culledBatches.push(bushBatch);

  const bougBatch = createCulledInstancedBatch(scene, createBougainvilleaGeometry(), shrubMat, details.bougainvilleas, (it, d) => {
    d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.rotY || 0, 0); d.scale.setScalar(it.scale || 1);
  }, { castShadow: false, radius: 1.5, centerY: 2.4, maxDistOverride: 135 });
  if (bougBatch) culledBatches.push(bougBatch);

  const { cordMat, clothMat, windUniforms } = createLaundryMaterials();
  const laundryLines = details.laundryLines || [];
  const cordBatch = createCulledInstancedBatch(scene, createLaundryCordGeometry(), cordMat, laundryLines, (it, d) => {
    d.position.set((it.x1 + it.x2) * 0.5, it.y, (it.z1 + it.z2) * 0.5);
    d.rotation.set(0, it.rotY, 0);
    d.scale.set(1, it.sag, it.span);
  }, { castShadow: false, receiveShadow: false, radius: 7.5, centerY: 5.0, maxDistOverride: 165 });
  if (cordBatch) culledBatches.push(cordBatch);

  const clothItems = [];
  for (let i = 0; i < laundryLines.length; i++) {
    const ln = laundryLines[i];
    for (let k = 0; k < ln.panels.length; k++) {
      const p = ln.panels[k];
      const ry = ln.y - 4 * p.t * (1 - p.t) * ln.sag;
      clothItems.push({
        x: ln.x1 + (ln.x2 - ln.x1) * p.t,
        y: ry - p.h * 0.5,
        z: ln.z1 + (ln.z2 - ln.z1) * p.t,
        rotY: ln.rotY + Math.PI * 0.5,
        w: p.w,
        h: p.h,
        color: p.color,
        tier: ln.tier,
      });
    }
  }
  const clothBatch = createCulledInstancedBatch(scene, createLaundryClothGeometry(), clothMat, clothItems, (it, d) => {
    d.position.set(it.x, it.y, it.z);
    d.rotation.set(0, it.rotY, 0);
    d.scale.set(it.w, it.h, 1);
  }, { castShadow: false, receiveShadow: false, hasColor: true, radius: 1.8, maxDistOverride: 165 });
  if (clothBatch) culledBatches.push(clothBatch);

  const groundBatches = buildGroundDetailsMeshes(scene, details, opts.maxAniso || 4);
  for (let i = 0; i < groundBatches.length; i++) staticTierBatches.push(groundBatches[i]);

  const carBatches = createParkedCarBatches(scene, details.parkedCars, opts.carGltfs);
  for (let i = 0; i < carBatches.length; i++) culledBatches.push(carBatches[i]);

  return {
    setQualityTier(tierId) {
      const key = tierId === 'low' ? 'low' : tierId === 'medium' ? 'medium' : 'high';
      for (let i = 0; i < staticTierBatches.length; i++) {
        staticTierBatches[i].mesh.count = staticTierBatches[i].counts[key];
      }
      for (let i = 0; i < culledBatches.length; i++) {
        culledBatches[i].inst.count = culledBatches[i].counts[key];
      }
      const wAmp = computeWindAmplitudes(key);
      windUniforms.uWindAmp.value = wAmp.laundryAmp;
      foliageUniforms.uWindAmp.value = wAmp.foliageAmp;
    },
    updateVisibility(camera, qualitySpec) {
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
        const maxDist = Math.min(baseMaxDist, batch.maxDistOverride);
        const maxDistSq = maxDist * maxDist;
        let writeIdx = 0;
        _cullSphere.radius = batch.radius;

        for (let i = 0; i < limit; i++) {
          const dx = batch.xs[i] - cx;
          const dz = batch.zs[i] - cz;
          if (dx * dx + dz * dz > maxDistSq) continue;
          _cullSphere.center.set(batch.xs[i], batch.ys[i], batch.zs[i]);
          if (!_cullFrustum.intersectsSphere(_cullSphere)) continue;
          batch.inst.setMatrixAt(writeIdx, batch.matrices[i]);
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
    },
    updateWind(elapsed, tierId) {
      const t = elapsed || 0;
      const wAmp = computeWindAmplitudes(tierId);
      windUniforms.uWindTime.value = t;
      windUniforms.uWindAmp.value = wAmp.laundryAmp;
      foliageUniforms.uWindTime.value = t;
      foliageUniforms.uWindAmp.value = wAmp.foliageAmp;
    },
  };
}
