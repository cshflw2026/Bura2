import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDING_SPECS } from './district-layout.js';
import { CHUNK_CONFIG, CHUNK_LOD, assignDistrictToChunks, selectChunkVisibility, boxDistanceToPointSq } from './world-chunks.js';

function collectNormalizedMeshes(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const g = obj.geometry.clone();
    g.applyMatrix4(obj.matrixWorld);
    parts.push({ geometry: g, material: obj.material });
  });
  return parts;
}

function collectPartsGroupedByMaterial(root, materialResolver) {
  const raw = collectNormalizedMeshes(root);
  const buckets = new Map();
  for (let i = 0; i < raw.length; i++) {
    const part = raw[i];
    const mat = materialResolver ? materialResolver(part.material) : part.material;
    if (!buckets.has(mat)) buckets.set(mat, []);
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    if (g !== part.geometry) part.geometry.dispose();
    buckets.get(mat).push(g);
  }
  const merged = [];
  for (const [mat, geos] of buckets.entries()) {
    const combined = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) {
      for (let i = 0; i < geos.length; i++) geos[i].dispose();
    }
    if (combined) merged.push({ geometry: combined, material: mat });
  }
  return merged;
}

function paintGeometryVertexColor(geo, r, g, b) {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  if (nonIdx !== geo) geo.dispose();
  const count = nonIdx.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  nonIdx.deleteAttribute('uv');
  return nonIdx;
}

function buildFarChunkBuildingsMesh(buildings, specByKey, palettes, farMat) {
  if (buildings.length === 0) return null;
  const parts = [];
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scl = new THREE.Vector3();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const spec = specByKey.get(b.modelKey);
    if (!spec) continue;
    const pal = palettes[b.pal % palettes.length];
    const w = spec.halfX * 2 * b.scaleX;
    const d = spec.halfZ * 2 * b.scaleZ;
    const h = spec.height * b.scaleY;
    const wallH = h * 0.80;
    const roofH = Math.max(0.6, h * 0.22);

    euler.set(0, b.rotY, 0);
    quat.setFromEuler(euler);

    const wall = new THREE.BoxGeometry(w, wallH, d);
    wall.translate(0, wallH * 0.5, 0);
    pos.set(b.x, b.y, b.z);
    scl.set(1, 1, 1);
    mat4.compose(pos, quat, scl);
    wall.applyMatrix4(mat4);
    parts.push(paintGeometryVertexColor(wall, pal.wall[0] / 255, pal.wall[1] / 255, pal.wall[2] / 255));

    const roof = new THREE.ConeGeometry(Math.hypot(w, d) * 0.48, roofH, 4);
    roof.rotateY(Math.PI * 0.25);
    roof.scale(w / (Math.hypot(w, d) * 0.68 || 1), 1, d / (Math.hypot(w, d) * 0.68 || 1));
    roof.translate(0, wallH + roofH * 0.5, 0);
    roof.applyMatrix4(mat4);
    parts.push(paintGeometryVertexColor(roof, pal.roof[0] / 255, pal.roof[1] / 255, pal.roof[2] / 255));
  }

  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, farMat);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

function buildFarChunkPropsMesh(chunk, farMat) {
  const parts = [];

  for (let i = 0; i < chunk.palms.length; i++) {
    const p = chunk.palms[i];
    const h = p.scale * 1.15;
    const trunk = new THREE.CylinderGeometry(0.14, 0.22, h, 5, 1);
    trunk.translate(p.x, p.y + h * 0.5, p.z);
    parts.push(paintGeometryVertexColor(trunk, 0.56, 0.40, 0.26));

    const crown = new THREE.ConeGeometry(p.scale * 0.52, p.scale * 0.34, 6);
    crown.rotateX(Math.PI);
    crown.translate(p.x, p.y + h, p.z);
    parts.push(paintGeometryVertexColor(crown, 0.29, 0.49, 0.23));
  }

  for (let i = 0; i < chunk.cypresses.length; i++) {
    const c = chunk.cypresses[i];
    const h = c.scaleY * 1.02;
    const r = c.scaleXZ * 0.42;
    const cone = new THREE.ConeGeometry(r, h, 5, 1);
    cone.translate(c.x, pY(c) + h * 0.5, c.z);
    parts.push(paintGeometryVertexColor(cone, 0.18, 0.33, 0.20));
  }

  for (let i = 0; i < chunk.lamps.length; i++) {
    const l = chunk.lamps[i];
    const pole = new THREE.BoxGeometry(0.18, 4.2, 0.18);
    pole.translate(l.x, l.y + 2.1, l.z);
    parts.push(paintGeometryVertexColor(pole, 0.34, 0.38, 0.42));
  }

  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, farMat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function pY(item) {
  return item.y || 0.12;
}

function addBuildingPlinthStrip(geo) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  if (!bb) return geo;
  const w = (bb.max.x - bb.min.x) + 0.056;
  const d = (bb.max.z - bb.min.z) + 0.056;
  const h = 0.044;
  const rawPlinth = new THREE.BoxGeometry(w, h, d);
  rawPlinth.translate((bb.min.x + bb.max.x) * 0.5, h * 0.5, (bb.min.z + bb.max.z) * 0.5);
  const plinth = rawPlinth.index ? rawPlinth.toNonIndexed() : rawPlinth;
  if (plinth !== rawPlinth) rawPlinth.dispose();
  const pUv = plinth.attributes.uv;
  if (pUv) {
    // Pale limestone swatch (255,255,255 -> warm ivory ~88% L vs dark facade ~47% L)
    for (let i = 0; i < pUv.count; i++) pUv.setXY(i, 0.40625, 0.53125);
  }
  for (const attr of Object.keys(plinth.attributes)) {
    if (!geo.attributes[attr]) plinth.deleteAttribute(attr);
  }
  for (const attr of Object.keys(geo.attributes)) {
    if (!plinth.attributes[attr]) geo.deleteAttribute(attr);
  }
  const combined = mergeGeometries([geo, plinth], false);
  plinth.dispose();
  if (!combined) return geo;
  geo.dispose();
  return combined;
}

export function buildDistrictInstancedWorld(scene, layout, models, materials) {
  const { subMat, comMat, palettes, palmLeafMat, palmTrunkMat, cypressLeafMat, planterPotMat, lampBulbMat } = materials;

  const specByKey = new Map(BUILDING_SPECS.map((s) => [s.key, s]));
  const paletteColors = palettes.map((p) => new THREE.Color(p.tint));
  const farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02 });
  const bollardGeo = new THREE.CylinderGeometry(0.13, 0.16, 0.55, 8);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.85 });
  const bulbGeo = new THREE.SphereGeometry(0.18, 8, 8);

  const baseBuildingGeos = new Map();
  const buildingRoots = {
    bSubA: models.bSubA.scene, bSubB: models.bSubB.scene, bSubC: models.bSubC.scene, bSubD: models.bSubD.scene,
    bComA: models.bComA.scene, bComD: models.bComD.scene, bComF: models.bComF.scene,
  };
  for (const [key, sceneObj] of Object.entries(buildingRoots)) {
    const parts = collectPartsGroupedByMaterial(sceneObj, null);
    if (parts.length > 0) baseBuildingGeos.set(key, addBuildingPlinthStrip(parts[0].geometry));
  }

  const palmMatRes = (m) => (/leaf/i.test(m?.name || '') ? palmLeafMat : /bark|wood/i.test(m?.name || '') ? palmTrunkMat : m);
  const cypressMatRes = (m) => (/leaf/i.test(m?.name || '') ? cypressLeafMat : /bark|wood/i.test(m?.name || '') ? palmTrunkMat : m);
  const planterMatRes = (m) => (/leaf|grass|plant/i.test(m?.name || '') ? palmLeafMat : planterPotMat);

  const palmPartsByVar = [
    collectPartsGroupedByMaterial(models.palmDetTall.scene, palmMatRes),
    collectPartsGroupedByMaterial(models.palmDetShort.scene, palmMatRes),
    collectPartsGroupedByMaterial(models.palmSimple.scene, palmMatRes),
  ];
  const cypressPartsByVar = [
    collectPartsGroupedByMaterial(models.pineTallA.scene, cypressMatRes),
    collectPartsGroupedByMaterial(models.pineTallB.scene, cypressMatRes),
  ];
  const planterParts = collectPartsGroupedByMaterial(models.planterGltf.scene, planterMatRes);
  const lampParts = collectPartsGroupedByMaterial(models.lampGltf.scene, null);
  const rockParts = collectPartsGroupedByMaterial(models.rockAGltf.scene, null);

  const dummy = new THREE.Object3D();
  function addInstancedParts(group, parts, items, getMatrix, castShadow = true) {
    if (items.length === 0) return;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      for (let i = 0; i < items.length; i++) {
        getMatrix(items[i], dummy);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  const { chunks } = assignDistrictToChunks(layout, CHUNK_CONFIG.size);
  const chunkEntries = [];

  for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
    const ch = chunks[cIdx];
    const nearGroup = new THREE.Group();
    const nearPropsGroup = new THREE.Group();
    const farGroup = new THREE.Group();
    const byModel = new Map();
    for (let i = 0; i < ch.buildings.length; i++) {
      const b = ch.buildings[i];
      if (!byModel.has(b.modelKey)) byModel.set(b.modelKey, []);
      byModel.get(b.modelKey).push(b);
    }
    for (const [modelKey, items] of byModel.entries()) {
      const geo = baseBuildingGeos.get(modelKey);
      if (!geo) continue;
      const spec = items[0];
      const mat = spec.isCom ? comMat : subMat;
      const inst = new THREE.InstancedMesh(geo, mat || farMat, items.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.set(it.scaleX, it.scaleY, it.scaleZ);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, paletteColors[it.pal % paletteColors.length]);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      nearGroup.add(inst);
    }
    for (let v = 0; v < palmPartsByVar.length; v++) {
      const subset = ch.palms.filter((p) => p.variant === v);
      addInstancedParts(nearPropsGroup, palmPartsByVar[v], subset, (it, d) => {
        d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.rotY, 0); d.scale.setScalar(it.scale);
      });
    }
    addInstancedParts(nearPropsGroup, planterParts, ch.planters, (it, d) => {
      d.position.set(it.x, it.y, it.z); d.rotation.set(0, 0, 0); d.scale.setScalar(it.scale);
    });
    for (let v = 0; v < cypressPartsByVar.length; v++) {
      const subset = ch.cypresses.filter((c) => c.variant === v);
      addInstancedParts(nearPropsGroup, cypressPartsByVar[v], subset, (it, d) => {
        d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.rotY, 0); d.scale.set(it.scaleXZ, it.scaleY, it.scaleXZ);
      });
    }
    addInstancedParts(nearPropsGroup, lampParts, ch.lamps, (it, d) => {
      d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.rotY, 0); d.scale.setScalar(6.5);
    });
    if (ch.lamps.length > 0) {
      const bulbInst = new THREE.InstancedMesh(bulbGeo, lampBulbMat, ch.lamps.length);
      for (let i = 0; i < ch.lamps.length; i++) {
        dummy.position.set(ch.lamps[i].bulbX, 4.3, ch.lamps[i].bulbZ);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        bulbInst.setMatrixAt(i, dummy.matrix);
      }
      bulbInst.instanceMatrix.needsUpdate = true;
      bulbInst.computeBoundingSphere();
      nearPropsGroup.add(bulbInst);
    }
    if (ch.bollards.length > 0) {
      const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, ch.bollards.length);
      bollardInst.castShadow = true;
      for (let i = 0; i < ch.bollards.length; i++) {
        dummy.position.set(ch.bollards[i].x, ch.bollards[i].y, ch.bollards[i].z);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        bollardInst.setMatrixAt(i, dummy.matrix);
      }
      bollardInst.instanceMatrix.needsUpdate = true;
      bollardInst.computeBoundingSphere();
      nearPropsGroup.add(bollardInst);
    }
    addInstancedParts(nearPropsGroup, rockParts, ch.rocks, (it, d) => {
      d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.rotY, 0); d.scale.set(2.6, 1.8, 2.6);
    }, false);
    nearGroup.add(nearPropsGroup);

    const farBldgMesh = buildFarChunkBuildingsMesh(ch.buildings, specByKey, palettes, farMat);
    if (farBldgMesh) farGroup.add(farBldgMesh);
    const farPropsMesh = buildFarChunkPropsMesh(ch, farMat);
    if (farPropsMesh) farGroup.add(farPropsMesh);

    farGroup.visible = false;
    scene.add(nearGroup, farGroup);
    chunkEntries.push({
      chunk: ch,
      nearGroup,
      nearPropsGroup,
      farGroup,
      farPropsMesh,
      box3: new THREE.Box3(
        new THREE.Vector3(ch.box.minX, ch.box.minY, ch.box.minZ),
        new THREE.Vector3(ch.box.maxX, ch.box.maxY, ch.box.maxZ)
      ),
    });
  }

  const nightLights = [];
  for (let i = 0; i < layout.lamps.length && nightLights.length < 6; i += 2) {
    const lp = layout.lamps[i];
    if (lp.x > 0 || lp.z < -40 || lp.z > 120) continue;
    const pLight = new THREE.PointLight(0xffb45a, 0, 30, 1.35);
    pLight.position.set(lp.bulbX, 4.1, lp.bulbZ);
    scene.add(pLight);
    nightLights.push(pLight);
  }

  const _frustum = new THREE.Frustum();
  const _projScreen = new THREE.Matrix4();
  const _tmpBox3 = new THREE.Box3();
  let lastStats = { visibleCount: 0, nearCount: 0, farCount: 0, totalChunks: chunks.length };

  const frustumTest = (box) => {
    _tmpBox3.min.set(box.minX, box.minY, box.minZ);
    _tmpBox3.max.set(box.maxX, box.maxY, box.maxZ);
    return _frustum.intersectsBox(_tmpBox3);
  };

  function updateFrustumCulling(camera, qualitySpec = null) {
    camera.updateMatrixWorld();
    _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreen);
    const maxDist = qualitySpec?.maxChunkDist ?? CHUNK_CONFIG.maxDist;
    const lodDist = qualitySpec?.lodDist ?? CHUNK_CONFIG.lodDist;
    const propDist = qualitySpec?.propDrawDist ?? maxDist;
    const propDistSq = propDist * propDist;
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    const res = selectChunkVisibility(chunks, cx, cy, cz, frustumTest, maxDist, lodDist);
    lastStats.visibleCount = res.visibleCount;
    lastStats.nearCount = res.nearCount;
    lastStats.farCount = res.farCount;
    for (let i = 0; i < chunkEntries.length; i++) {
      const entry = chunkEntries[i];
      const lod = entry.chunk.lod;
      const propsInRange = lod !== CHUNK_LOD.HIDDEN && boxDistanceToPointSq(entry.chunk.box, cx, cy, cz) <= propDistSq;
      entry.nearGroup.visible = lod === CHUNK_LOD.NEAR;
      entry.nearPropsGroup.visible = propsInRange;
      entry.farGroup.visible = lod === CHUNK_LOD.FAR;
      if (entry.farPropsMesh) entry.farPropsMesh.visible = propsInRange;
    }
  }

  return { nightLights, updateFrustumCulling, getChunkStats: () => lastStats, chunkEntries };
}
