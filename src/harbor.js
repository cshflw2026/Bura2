import * as THREE from 'three';
import { SAVE_SEED } from './rng.js';
import { DEFAULT_ROAD_GRAPH } from './road-graph.js';
import { buildDistrictRoadGeometry } from './road-geometry.js';
import { generateDistrictLayout } from './district-layout.js';
import { buildDistrictInstancedWorld } from './district-buildings.js';
import { buildDistrictDetails } from './district-details.js';

function loadImage(relPath) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = relPath;
  });
}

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
    if (maxC > 130 && sat < 0.34) {
      data[i] = Math.min(255, Math.round(wallTintRgb[0] * (0.48 + 0.6 * luma)));
      data[i + 1] = Math.min(255, Math.round(wallTintRgb[1] * (0.48 + 0.6 * luma)));
      data[i + 2] = Math.min(255, Math.round(wallTintRgb[2] * (0.48 + 0.6 * luma)));
    } else if (maxC > 62 && maxC <= 130 && sat < 0.34) {
      data[i] = Math.min(255, Math.round(wallTintRgb[0] * (0.46 + 0.38 * luma)));
      data[i + 1] = Math.min(255, Math.round(wallTintRgb[1] * (0.43 + 0.36 * luma)));
      data[i + 2] = Math.min(255, Math.round(wallTintRgb[2] * (0.37 + 0.32 * luma)));
    } else if (
      !isSkyGlass &&
      ((r > g + 20 && r > b + 15) ||
        (g > r + 15 && maxC > 95) ||
        (b > r + 22 && maxC > 125 && maxC < 205))
    ) {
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
  buildDistrictRoadGeometry(scene, DEFAULT_ROAD_GRAPH, maxAniso);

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

  const headland1 = createIslandRidge(112, 22, 58, 0.7);
  headland1.position.set(-148, -1.2, -310);
  scene.add(headland1);

  const headland2 = createIslandRidge(78, 16, 44, 2.3);
  headland2.position.set(-72, -1.2, -345);
  scene.add(headland2);

  const townHill = new THREE.Mesh(
    new THREE.SphereGeometry(96, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshStandardMaterial({ color: 0x677554, roughness: 0.95 })
  );
  townHill.scale.set(0.85, 0.58, 3.6);
  townHill.position.set(535, -1, 0);
  scene.add(townHill);

  const [subColormapImg, comColormapImg] = await Promise.all([
    loadImage('./assets/kenney/city-kit-suburban/Textures/colormap.png').catch(
      () => models.bSubA.scene.getObjectByName('building-type-a')?.material?.map?.image
    ),
    loadImage('./assets/kenney/city-kit-commercial/Textures/colormap.png').catch(
      () => models.bComA.scene.getObjectByName('building-a')?.material?.map?.image
    ),
  ]);

  const baseWall = [246, 224, 178];
  const baseRoof = [200, 84, 48];
  const palettes = [
    { wall: [244, 214, 158], roof: [196, 80, 48], tint: 0xfff5e3 },
    { wall: [232, 192, 132], roof: [176, 68, 42], tint: 0xf0dbbf },
    { wall: [248, 230, 192], roof: [208, 92, 54], tint: 0xfffffa },
    { wall: [224, 180, 126], roof: [164, 62, 38], tint: 0xe6ccad },
  ];

  const subMat = subColormapImg
    ? new THREE.MeshStandardMaterial({
        map: createAdriaticColormap(subColormapImg, baseWall, baseRoof),
        roughness: 0.84,
        metalness: 0.02,
      })
    : null;

  const comMat = comColormapImg
    ? new THREE.MeshStandardMaterial({
        map: createAdriaticColormap(comColormapImg, baseWall, baseRoof),
        roughness: 0.82,
        metalness: 0.04,
      })
    : null;

  const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x4b7d3b, roughness: 0.78 });
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x9b6e4a, roughness: 0.88 });
  const cypressLeafMat = new THREE.MeshStandardMaterial({ color: 0x2e5332, roughness: 0.85 });
  const planterPotMat = new THREE.MeshStandardMaterial({ color: 0xd4be98, roughness: 0.86 });
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4ad,
    emissive: 0xffb85c,
    emissiveIntensity: initialLampEmissive,
    roughness: 0.25,
  });

  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const { nightLights, updateFrustumCulling, getChunkStats, chunkEntries } = buildDistrictInstancedWorld(scene, layout, models, {
    subMat, comMat, palettes, palmLeafMat, palmTrunkMat, cypressLeafMat, planterPotMat, lampBulbMat,
  });
  const districtDetails = buildDistrictDetails(scene, layout, chunkEntries, {
    palmLeafMat,
    cypressLeafMat,
    maxAniso,
    carGltfs: { hatchback: models.carHatch, sedan: models.carSedan, van: models.carVan },
  });

  const buildingBoxes = layout.buildingBoxes;
  const obstacles = layout.buildingBoxes;
  buildingBoxes.staticCircles = layout.camCircles;
  const worldColliders = { boxes: buildingBoxes, circles: layout.propColliders };

  return {
    buildingBoxes,
    obstacles,
    worldColliders,
    lampBulbMat,
    nightLights,
    updateFrustumCulling(camera, qualitySpec) {
      updateFrustumCulling(camera, qualitySpec);
      districtDetails.updateVisibility(camera, qualitySpec);
    },
    getChunkStats,
    setQualityTier: (tierId) => districtDetails.setQualityTier(tierId),
    updateEnvironment: (elapsed, tierId) => districtDetails.updateWind(elapsed, tierId),
  };
}

