import * as THREE from 'three';
import {
  createAsphaltTextures,
  createPromenadeTextures,
  createSeawallTexture,
} from './textures.js';

function loadImage(relPath) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = relPath;
  });
}

/**
 * Remap Kenney colormap texture to Adriatic honey limestone & terracotta palette.
 */
function createAdriaticColormap(sourceImg, wallTintRgb, roofTintRgb) {
  const canvas = document.createElement('canvas');
  canvas.width = sourceImg.width || 256;
  canvas.height = sourceImg.height || 256;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(sourceImg, 0, 0, canvas.width, canvas.height);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
    const luma = (0.3 * r + 0.59 * g + 0.11 * b) / 255;

    const isSkyGlass = b > 195 && g > 180 && r > 155 && r < 230;
    // Light neutral walls/trim -> warm honey limestone / cream
    if (maxC > 130 && sat < 0.34) {
      data[i] = Math.min(255, Math.round(wallTintRgb[0] * (0.48 + 0.6 * luma)));
      data[i + 1] = Math.min(255, Math.round(wallTintRgb[1] * (0.48 + 0.6 * luma)));
      data[i + 2] = Math.min(255, Math.round(wallTintRgb[2] * (0.48 + 0.6 * luma)));
    } else if (maxC > 62 && maxC <= 130 && sat < 0.34) {
      // Mid-dark cool slate bases -> warm dressed Adriatic limestone/travertine wainscot
      data[i] = Math.min(255, Math.round(wallTintRgb[0] * (0.46 + 0.38 * luma)));
      data[i + 1] = Math.min(255, Math.round(wallTintRgb[1] * (0.43 + 0.36 * luma)));
      data[i + 2] = Math.min(255, Math.round(wallTintRgb[2] * (0.37 + 0.32 * luma)));
    } else if (
      !isSkyGlass &&
      ((r > g + 20 && r > b + 15) ||
        (g > r + 15 && maxC > 95) ||
        (b > r + 22 && maxC > 125 && maxC < 205))
    ) {
      // Red, green, teal, or medium-blue roof tiles/awnings -> rich Adriatic terracotta
      data[i] = Math.min(255, Math.round(roofTintRgb[0] * (0.56 + 0.54 * luma)));
      data[i + 1] = Math.min(255, Math.round(roofTintRgb[1] * (0.56 + 0.54 * luma)));
      data[i + 2] = Math.min(255, Math.round(roofTintRgb[2] * (0.56 + 0.54 * luma)));
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export async function buildHarborEnvironment(scene, models, maxAniso, initialLampEmissive) {
  const asphaltTex = createAsphaltTextures(maxAniso);
  const promTex = createPromenadeTextures(maxAniso, 2, 72);
  const sidewalkTex = createPromenadeTextures(maxAniso, 2, 72);
  const seawallTex = createSeawallTexture(maxAniso);

  const roadMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(9.2, 290),
    new THREE.MeshStandardMaterial({
      map: asphaltTex.map,
      bumpMap: asphaltTex.bumpMap,
      bumpScale: 0.03,
      roughness: 0.84,
      metalness: 0.04,
    })
  );
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  const promMesh = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 0.72, 290),
    new THREE.MeshStandardMaterial({
      map: promTex.map,
      bumpMap: promTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.78,
      metalness: 0.02,
    })
  );
  promMesh.position.set(-7.4, -0.24, 0);
  promMesh.receiveShadow = true;
  scene.add(promMesh);

  const seawallFace = new THREE.Mesh(
    new THREE.PlaneGeometry(290, 1.4),
    new THREE.MeshStandardMaterial({
      map: seawallTex,
      roughness: 0.88,
      metalness: 0.02,
    })
  );
  seawallFace.rotation.y = -Math.PI / 2;
  seawallFace.position.set(-10.21, -0.58, 0);
  scene.add(seawallFace);

  const sidewalkMesh = new THREE.Mesh(
    new THREE.BoxGeometry(10.0, 0.72, 290),
    new THREE.MeshStandardMaterial({
      map: sidewalkTex.map,
      bumpMap: sidewalkTex.bumpMap,
      bumpScale: 0.02,
      roughness: 0.82,
      metalness: 0.02,
    })
  );
  sidewalkMesh.position.set(9.6, -0.24, 0);
  sidewalkMesh.receiveShadow = true;
  scene.add(sidewalkMesh);

  // Sculpted distant coastal island ridges across the Adriatic bay & soft coastal hillside behind town
  const headlandMat = new THREE.MeshStandardMaterial({ color: 0x7b8882, roughness: 0.96 });
  function createIslandRidge(widthX, heightY, depthZ, seed) {
    const geo = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const ridgeWave = 0.78 + 0.24 * Math.sin(vx * 3.1 + seed) + 0.14 * Math.cos(vz * 2.4 - seed);
      pos.setXYZ(i, vx * widthX, vy * heightY * ridgeWave, vz * depthZ);
    }
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, headlandMat);
  }

  const headland1 = createIslandRidge(108, 22, 56, 0.7);
  headland1.position.set(-128, -1.2, -200);
  scene.add(headland1);

  const headland2 = createIslandRidge(74, 15, 42, 2.3);
  headland2.position.set(-55, -1.2, -218);
  scene.add(headland2);

  const townHill = new THREE.Mesh(
    new THREE.SphereGeometry(88, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshStandardMaterial({ color: 0x677554, roughness: 0.95 })
  );
  townHill.scale.set(0.85, 0.52, 2.2);
  townHill.position.set(118, -1, -20);
  scene.add(townHill);

  // Adriatic limestone + terracotta material variants
  const [subColormapImg, comColormapImg] = await Promise.all([
    loadImage('./assets/kenney/city-kit-suburban/Textures/colormap.png').catch(
      () => models.bSubA.scene.getObjectByName('building-type-a')?.material?.map?.image
    ),
    loadImage('./assets/kenney/city-kit-commercial/Textures/colormap.png').catch(
      () => models.bComA.scene.getObjectByName('building-a')?.material?.map?.image
    ),
  ]);

  const palettes = [
    { wall: [244, 214, 158], roof: [196, 80, 48] },
    { wall: [232, 192, 132], roof: [176, 68, 42] },
    { wall: [248, 230, 192], roof: [208, 92, 54] },
    { wall: [224, 180, 126], roof: [164, 62, 38] },
  ];

  const subMats = subColormapImg
    ? palettes.map(
        (pal) =>
          new THREE.MeshStandardMaterial({
            map: createAdriaticColormap(subColormapImg, pal.wall, pal.roof),
            roughness: 0.84,
            metalness: 0.02,
          })
      )
    : null;

  const comMats = comColormapImg
    ? palettes.map(
        (pal) =>
          new THREE.MeshStandardMaterial({
            map: createAdriaticColormap(comColormapImg, pal.wall, pal.roof),
            roughness: 0.82,
            metalness: 0.04,
          })
      )
    : null;

  const buildingDefs = [
    { gltf: models.bSubB, isCom: false, scale: [9.5, 11.2, 9.5], pal: 0, z: 100, x: 14.5 },
    { gltf: models.bSubA, isCom: false, scale: [9.8, 9.6, 9.8], pal: 2, z: 85, x: 14.2 },
    { gltf: models.bComA, isCom: true, scale: [9.5, 10.6, 9.5], pal: 1, z: 71, x: 13.8 },
    { gltf: models.bSubD, isCom: false, scale: [9.4, 10.8, 9.4], pal: 3, z: 57, x: 14.6 },
    { gltf: models.bSubC, isCom: false, scale: [9.6, 9.2, 9.6], pal: 0, z: 42, x: 14.1 },
    { gltf: models.bComD, isCom: true, scale: [9.6, 11.8, 9.6], pal: 2, z: 27, x: 14.0 },
    { gltf: models.bSubB, isCom: false, scale: [9.8, 10.4, 9.8], pal: 1, z: 11, x: 14.6 },
    { gltf: models.bSubA, isCom: false, scale: [9.5, 9.0, 9.5], pal: 3, z: -5, x: 14.0 },
    { gltf: models.bComF, isCom: true, scale: [9.4, 11.4, 9.4], pal: 0, z: -21, x: 14.2 },
    { gltf: models.bSubD, isCom: false, scale: [9.6, 10.2, 9.6], pal: 2, z: -37, x: 14.5 },
    { gltf: models.bSubC, isCom: false, scale: [9.8, 11.0, 9.8], pal: 1, z: -53, x: 14.1 },
    { gltf: models.bComA, isCom: true, scale: [9.5, 9.8, 9.5], pal: 3, z: -69, x: 13.9 },
    { gltf: models.bSubB, isCom: false, scale: [9.6, 12.0, 9.6], pal: 0, z: -85, x: 14.6 },
    { gltf: models.bSubA, isCom: false, scale: [9.6, 9.4, 9.6], pal: 2, z: -101, x: 14.2 },
  ];

  const buildingBoxes = [];
  const obstacles = [];
  const camCircles = [];
  const tempBox = new THREE.Box3();

  for (const def of buildingDefs) {
    const clone = def.gltf.scene.clone(true);
    clone.rotation.y = -Math.PI / 2;
    clone.scale.set(def.scale[0], def.scale[1], def.scale[2]);
    clone.position.set(def.x, 0.12, def.z);
    const matList = def.isCom ? comMats : subMats;
    clone.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        if (matList) c.material = matList[def.pal];
      }
    });
    scene.add(clone);

    clone.updateMatrixWorld(true);
    tempBox.setFromObject(clone);
    const box = {
      minX: tempBox.min.x,
      maxX: tempBox.max.x,
      minY: tempBox.min.y,
      maxY: tempBox.max.y,
      minZ: tempBox.min.z,
      maxZ: tempBox.max.z,
    };
    buildingBoxes.push(box);
    obstacles.push(box);
  }

  const pierWall = new THREE.Mesh(
    new THREE.BoxGeometry(20, 1.1, 4.5),
    new THREE.MeshStandardMaterial({ map: seawallTex, roughness: 0.85 })
  );
  pierWall.position.set(-0.2, 0.45, -124);
  pierWall.castShadow = true;
  pierWall.receiveShadow = true;
  scene.add(pierWall);
  const pierBox = { minX: -10.2, maxX: 9.8, minY: -0.1, maxY: 1.0, minZ: -126.25, maxZ: -121.75 };
  const propColliders = [];

  // Mediterranean foliage material overrides (warm palm olive & deep cypress green)
  const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x4b7d3b, roughness: 0.78 });
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x9b6e4a, roughness: 0.88 });
  const cypressLeafMat = new THREE.MeshStandardMaterial({ color: 0x2e5332, roughness: 0.85 });
  const planterPotMat = new THREE.MeshStandardMaterial({ color: 0xd4be98, roughness: 0.86 });

  const palmModels = [models.palmDetTall.scene, models.palmDetShort.scene, models.palmSimple.scene];
  for (let i = 0; i < 11; i++) {
    const zPos = 98 - i * 20;
    const palm = palmModels[i % palmModels.length].clone(true);
    palm.scale.setScalar(4.6 + (i % 3) * 0.55);
    palm.rotation.y = i * 1.1;
    palm.position.set(-8.8, 0.12, zPos);
    palm.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        const mName = c.material?.name || '';
        if (/leaf/i.test(mName)) c.material = palmLeafMat;
        else if (/bark|wood/i.test(mName)) c.material = palmTrunkMat;
      }
    });
    scene.add(palm);
    propColliders.push({ x: -8.8, z: zPos, r: 0.55 });
    camCircles.push({ x: -8.8, z: zPos, r: 0.55, maxY: 6.5 });

    if (i % 2 === 0) {
      const planter = models.planterGltf.scene.clone(true);
      planter.scale.setScalar(3.2);
      planter.position.set(-8.8, 0.12, zPos + 2.8);
      planter.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
          if (/leaf|grass|plant|foliage/i.test(c.name) || /leaf|grass|plant/i.test(c.material?.name || '')) {
            c.material = palmLeafMat;
          } else {
            c.material = planterPotMat;
          }
        }
      });
      scene.add(planter);
      propColliders.push({ x: -8.8, z: zPos + 2.8, r: 0.65 });
    }
  }

  const pineModels = [models.pineTallA.scene, models.pineTallB.scene];
  for (let i = 0; i < 9; i++) {
    const zPos = 92 - i * 23;
    const cypress = pineModels[i % pineModels.length].clone(true);
    cypress.scale.set(2.8, 6.2 + (i % 2) * 1.1, 2.8);
    cypress.rotation.y = i * 0.7;
    cypress.position.set(8.8, 0.12, zPos);
    cypress.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        const mName = c.material?.name || '';
        if (/leaf/i.test(mName)) c.material = cypressLeafMat;
        else if (/bark|wood/i.test(mName)) c.material = palmTrunkMat;
      }
    });
    scene.add(cypress);
    propColliders.push({ x: 8.8, z: zPos, r: 0.55 });
    camCircles.push({ x: 8.8, z: zPos, r: 0.55, maxY: 7.5 });
  }

  for (let i = 0; i < 4; i++) {
    const rock = models.rockAGltf.scene.clone(true);
    rock.scale.set(2.6, 1.8, 2.6);
    rock.rotation.y = i * 1.3;
    const rx = -12.5 - i * 2.4;
    const rz = -124 + (i % 2) * 1.8;
    rock.position.set(rx, -0.5, rz);
    scene.add(rock);
    propColliders.push({ x: rx, z: rz, r: 1.4 });
  }

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4ad,
    emissive: 0xffb85c,
    emissiveIntensity: initialLampEmissive,
    roughness: 0.25,
  });
  const bulbGeo = new THREE.SphereGeometry(0.18, 8, 8);
  const nightLights = [];

  for (let i = 0; i < 10; i++) {
    const zPos = 92 - i * 21;
    const lamp = models.lampGltf.scene.clone(true);
    lamp.scale.setScalar(6.5);
    lamp.rotation.y = -Math.PI / 2;
    lamp.position.set(-5.05, 0.12, zPos);
    lamp.traverse((c) => {
      if (c.isMesh) c.castShadow = true;
    });
    scene.add(lamp);
    propColliders.push({ x: -5.05, z: zPos, r: 0.35 });
    camCircles.push({ x: -5.05, z: zPos, r: 0.35, maxY: 4.8 });

    const bulb = new THREE.Mesh(bulbGeo, lampBulbMat);
    bulb.position.set(-3.92, 4.3, zPos);
    scene.add(bulb);

    if (i % 2 === 0) {
      const pLight = new THREE.PointLight(0xffb45a, 0, 30, 1.35);
      pLight.position.set(-3.92, 4.1, zPos);
      scene.add(pLight);
      nightLights.push(pLight);
    }
  }

  const bollards = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.13, 0.16, 0.55, 8),
    new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.85 }),
    24
  );
  bollards.castShadow = true;
  const dummyMat = new THREE.Matrix4();
  for (let i = 0; i < 24; i++) {
    const bz = 108 - i * 9.5;
    dummyMat.makeTranslation(-9.9, 0.39, bz);
    bollards.setMatrixAt(i, dummyMat);
    propColliders.push({ x: -9.9, z: bz, r: 0.25 });
  }
  bollards.instanceMatrix.needsUpdate = true;
  bollards.computeBoundingSphere();
  scene.add(bollards);

  buildingBoxes.staticCircles = camCircles;
  const worldColliders = { boxes: [...buildingBoxes, pierBox], circles: propColliders };
  return { buildingBoxes, obstacles, worldColliders, lampBulbMat, nightLights };
}

