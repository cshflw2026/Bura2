import * as THREE from 'three';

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

export function buildDistrictInstancedWorld(scene, layout, models, materials) {
  const { subMats, comMats, palmLeafMat, palmTrunkMat, cypressLeafMat, planterPotMat, lampBulbMat } = materials;

  const buildingRoots = {
    bSubA: models.bSubA.scene,
    bSubB: models.bSubB.scene,
    bSubC: models.bSubC.scene,
    bSubD: models.bSubD.scene,
    bComA: models.bComA.scene,
    bComD: models.bComD.scene,
    bComF: models.bComF.scene,
  };

  const baseBuildingGeos = new Map();
  for (const [key, sceneObj] of Object.entries(buildingRoots)) {
    const parts = collectNormalizedMeshes(sceneObj);
    if (parts.length > 0) baseBuildingGeos.set(key, parts[0].geometry);
  }

  // Group buildings by blockId, then (modelKey, pal) into InstancedMeshes for low draws + block culling
  const byBlock = new Map();
  for (let i = 0; i < layout.buildings.length; i++) {
    const b = layout.buildings[i];
    if (!byBlock.has(b.blockId)) byBlock.set(b.blockId, []);
    byBlock.get(b.blockId).push(b);
  }

  const dummy = new THREE.Object3D();
  const cullEntries = [];

  for (const [blockId, list] of byBlock.entries()) {
    const group = new THREE.Group();
    const batches = new Map();
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const batchKey = `${b.modelKey}:${b.pal}:${b.isCom ? 1 : 0}`;
      if (!batches.has(batchKey)) batches.set(batchKey, { spec: b, items: [] });
      batches.get(batchKey).items.push(b);
    }

    for (const { spec, items } of batches.values()) {
      const geo = baseBuildingGeos.get(spec.modelKey);
      if (!geo) continue;
      const matList = spec.isCom ? comMats : subMats;
      const mat = matList ? matList[spec.pal] : models[spec.modelKey].scene.children[0]?.material;
      const inst = new THREE.InstancedMesh(geo, mat, items.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.set(it.scaleX, it.scaleY, it.scaleZ);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }

    scene.add(group);
    const bounds = layout.blockCullBounds.get(blockId);
    if (bounds) {
      cullEntries.push({
        group,
        box: new THREE.Box3(
          new THREE.Vector3(bounds.minX, bounds.minY, bounds.minZ),
          new THREE.Vector3(bounds.maxX, bounds.maxY, bounds.maxZ)
        ),
      });
    }
  }

  // Helper to instance multi-part glTF props globally across district
  function addInstancedPropParts(sceneObj, items, getMatrix, materialResolver, castShadow = true) {
    if (items.length === 0) return;
    const parts = collectNormalizedMeshes(sceneObj);
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      const mat = materialResolver ? materialResolver(part.material) : part.material;
      const inst = new THREE.InstancedMesh(part.geometry, mat, items.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      for (let i = 0; i < items.length; i++) {
        getMatrix(items[i], dummy);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      scene.add(inst);
    }
  }

  const palmModels = [models.palmDetTall.scene, models.palmDetShort.scene, models.palmSimple.scene];
  for (let v = 0; v < palmModels.length; v++) {
    const subset = layout.palms.filter((p) => p.variant === v);
    addInstancedPropParts(
      palmModels[v],
      subset,
      (it, d) => {
        d.position.set(it.x, it.y, it.z);
        d.rotation.set(0, it.rotY, 0);
        d.scale.setScalar(it.scale);
      },
      (m) => {
        const name = m?.name || '';
        if (/leaf/i.test(name)) return palmLeafMat;
        if (/bark|wood/i.test(name)) return palmTrunkMat;
        return m;
      }
    );
  }

  addInstancedPropParts(
    models.planterGltf.scene,
    layout.planters,
    (it, d) => {
      d.position.set(it.x, it.y, it.z);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(it.scale);
    },
    (m) => (/leaf|grass|plant/i.test(m?.name || '') ? palmLeafMat : planterPotMat)
  );

  const pineModels = [models.pineTallA.scene, models.pineTallB.scene];
  for (let v = 0; v < pineModels.length; v++) {
    const subset = layout.cypresses.filter((c) => c.variant === v);
    addInstancedPropParts(
      pineModels[v],
      subset,
      (it, d) => {
        d.position.set(it.x, it.y, it.z);
        d.rotation.set(0, it.rotY, 0);
        d.scale.set(it.scaleXZ, it.scaleY, it.scaleXZ);
      },
      (m) => {
        const name = m?.name || '';
        if (/leaf/i.test(name)) return cypressLeafMat;
        if (/bark|wood/i.test(name)) return palmTrunkMat;
        return m;
      }
    );
  }

  addInstancedPropParts(
    models.lampGltf.scene,
    layout.lamps,
    (it, d) => {
      d.position.set(it.x, it.y, it.z);
      d.rotation.set(0, it.rotY, 0);
      d.scale.setScalar(6.5);
    },
    null
  );

  if (layout.lamps.length > 0) {
    const bulbInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 8, 8), lampBulbMat, layout.lamps.length);
    for (let i = 0; i < layout.lamps.length; i++) {
      const lp = layout.lamps[i];
      dummy.position.set(lp.bulbX, 4.3, lp.bulbZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(i, dummy.matrix);
    }
    bulbInst.instanceMatrix.needsUpdate = true;
    bulbInst.computeBoundingSphere();
    scene.add(bulbInst);
  }

  if (layout.bollards.length > 0) {
    const bollardInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.13, 0.16, 0.55, 8),
      new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.85 }),
      layout.bollards.length
    );
    bollardInst.castShadow = true;
    for (let i = 0; i < layout.bollards.length; i++) {
      const bl = layout.bollards[i];
      dummy.position.set(bl.x, bl.y, bl.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bollardInst.setMatrixAt(i, dummy.matrix);
    }
    bollardInst.instanceMatrix.needsUpdate = true;
    bollardInst.computeBoundingSphere();
    scene.add(bollardInst);
  }

  addInstancedPropParts(
    models.rockAGltf.scene,
    layout.rocks,
    (it, d) => {
      d.position.set(it.x, it.y, it.z);
      d.rotation.set(0, it.rotY, 0);
      d.scale.set(2.6, 1.8, 2.6);
    },
    null,
    false
  );

  // Keep a small pooled set of night PointLights along harbor foreground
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

  const BLOCK_CULL_DIST = 350;

  function updateFrustumCulling(camera) {
    camera.updateMatrixWorld();
    _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreen);
    for (let i = 0; i < cullEntries.length; i++) {
      const c = cullEntries[i];
      c.group.visible = c.box.distanceToPoint(camera.position) <= BLOCK_CULL_DIST && _frustum.intersectsBox(c.box);
    }
  }

  return { nightLights, updateFrustumCulling };
}
