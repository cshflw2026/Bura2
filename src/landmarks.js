import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FISH_MARKET_SPEC, WAREHOUSE_SPEC } from './landmark-data.js';
import { extractCarModelAsset } from './district-mesh-builders.js';

function bakeGeo(rawGeo, x, y, z, r, g, b, rotY = 0) {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
  if (geo !== rawGeo) rawGeo.dispose();
  if (rotY !== 0) geo.rotateY(rotY);
  geo.translate(x, y, z);
  const count = geo.attributes.position.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = r;
    cols[i * 3 + 1] = g;
    cols[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.deleteAttribute('uv');
  return geo;
}

function addBoxPart(parts, w, h, d, x, y, z, hex, rotY = 0) {
  const c = new THREE.Color(hex);
  parts.push(bakeGeo(new THREE.BoxGeometry(w, h, d), x, y, z, c.r, c.g, c.b, rotY));
}

function addCylPart(parts, rt, rb, h, seg, x, y, z, hex, rotY = 0) {
  const c = new THREE.Color(hex);
  parts.push(bakeGeo(new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, c.r, c.g, c.b, rotY));
}

function createIconSignTexture(kind) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = kind === 'warehouse' ? '#243447' : '#184e73';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = '#f2c86b';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 144);

  if (kind === 'warehouse') {
    // Warehouse roof + stacked cargo crate icon (high contrast, zero brand text)
    ctx.fillStyle = '#d4623c';
    ctx.beginPath();
    ctx.moveTo(40, 62);
    ctx.lineTo(128, 24);
    ctx.lineTo(216, 62);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f4ead5';
    ctx.fillRect(72, 68, 50, 50);
    ctx.fillRect(134, 68, 50, 50);
    ctx.fillRect(103, 48, 50, 24);
    ctx.strokeStyle = '#243447';
    ctx.lineWidth = 4;
    ctx.strokeRect(74, 70, 46, 46);
    ctx.strokeRect(136, 70, 46, 46);
    ctx.beginPath();
    ctx.moveTo(74, 70); ctx.lineTo(120, 116);
    ctx.moveTo(136, 116); ctx.lineTo(182, 70);
    ctx.stroke();
  } else {
    // Stylized Adriatic fish icon
    ctx.fillStyle = '#faf3e3';
    ctx.beginPath();
    ctx.ellipse(116, 80, 56, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(164, 80);
    ctx.lineTo(206, 50);
    ctx.lineTo(206, 110);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#184e73';
    ctx.beginPath();
    ctx.arc(82, 75, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#184e73';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(102, 80, 18, -0.8, 0.8);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildWarehouseLandmark(group, mat, carGltfs, paintBank) {
  const parts = [];
  const w = WAREHOUSE_SPEC;
  const wy = w.y;

  // Plinth + main honey-limestone hall + terracotta parapet/gable roof
  addBoxPart(parts, w.widthX + 0.3, 0.28, w.depthZ + 0.3, w.x, wy + 0.14, w.z, 0xd8cdb8);
  addBoxPart(parts, w.widthX, w.wallHeight, w.depthZ, w.x, wy + w.wallHeight * 0.5, w.z, 0xe8d5b3);
  addBoxPart(parts, w.widthX + 0.5, 0.45, w.depthZ + 0.5, w.x, wy + w.wallHeight + 0.22, w.z, 0xc45030);
  addBoxPart(parts, w.widthX * 0.72, 1.0, w.depthZ * 0.88, w.x, wy + w.wallHeight + 0.85, w.z, 0xb04426);

  // Wide cargo bay door facing west (-X toward M1 dropoff) + corrugated roll-up ribs + guide tracks + loading canopy
  const westFace = w.x - w.widthX * 0.5;
  const eastFace = w.x + w.widthX * 0.5;
  const southFace = w.z - w.depthZ * 0.5;
  const northFace = w.z + w.depthZ * 0.5;
  addBoxPart(parts, 0.26, w.doorHeight + 0.24, w.doorWidth + 0.42, westFace - 0.04, wy + (w.doorHeight + 0.24) * 0.5, w.doorCenterZ, 0x26313d);
  addBoxPart(parts, 0.14, w.doorHeight - 0.12, w.doorWidth - 0.12, westFace - 0.10, wy + (w.doorHeight - 0.12) * 0.5, w.doorCenterZ, 0x465664);
  for (let ry = 0.42; ry < w.doorHeight - 0.22; ry += 0.34) {
    addBoxPart(parts, 0.18, 0.10, w.doorWidth - 0.18, westFace - 0.13, wy + ry, w.doorCenterZ, 0x5d6e7d);
  }
  addBoxPart(parts, 2.0, 0.18, w.doorWidth + 1.8, westFace - 0.95, wy + w.doorHeight + 0.45, w.doorCenterZ, 0x2d5b7a);
  // Bay safety bumper bollards + personnel side door on west apron
  for (const bz of [w.doorCenterZ - w.doorWidth * 0.5 - 0.35, w.doorCenterZ + w.doorWidth * 0.5 + 0.35]) {
    addCylPart(parts, 0.12, 0.14, 0.95, 6, westFace - 0.38, wy + 0.475, bz, 0xd8a83c);
  }
  addBoxPart(parts, 0.14, 2.25, 1.15, westFace - 0.05, wy + 1.125, northFace - 1.65, 0x2d5b7a);
  addBoxPart(parts, 0.18, 0.16, 1.35, westFace - 0.08, wy + 2.30, northFace - 1.65, 0xd8cdb8);

  // High clerestory warehouse windows along West, East, North & South walls
  for (const wz of [-253.2, -250.2, -246.2, -243.4]) {
    addBoxPart(parts, 0.12, 0.95, 1.9, eastFace + 0.04, wy + 4.95, wz, 0x223647);
    addBoxPart(parts, 0.16, 0.10, 2.05, eastFace + 0.06, wy + 4.44, wz, 0xd8cdb8);
    addBoxPart(parts, 0.16, 0.95, 0.08, eastFace + 0.06, wy + 4.95, wz, 0xefe5d0);
  }
  for (const wz of [-253.4, -243.6]) {
    addBoxPart(parts, 0.12, 0.95, 1.9, westFace - 0.04, wy + 5.15, wz, 0x223647);
    addBoxPart(parts, 0.16, 0.10, 2.05, westFace - 0.06, wy + 4.64, wz, 0xd8cdb8);
    addBoxPart(parts, 0.16, 0.95, 0.08, westFace - 0.06, wy + 5.15, wz, 0xefe5d0);
  }
  for (const wx of [w.x - 2.6, w.x + 2.6]) {
    addBoxPart(parts, 1.9, 0.95, 0.12, wx, wy + 4.95, northFace + 0.04, 0x223647);
    addBoxPart(parts, 2.05, 0.10, 0.16, wx, wy + 4.44, northFace + 0.06, 0xd8cdb8);
    addBoxPart(parts, 1.9, 0.95, 0.12, wx, wy + 4.95, southFace - 0.04, 0x223647);
    addBoxPart(parts, 2.05, 0.10, 0.16, wx, wy + 4.44, southFace - 0.06, 0xd8cdb8);
  }

  // Exterior steel roof-access side ladder on south wall
  const ladX = w.x + 3.2;
  const ladZ = southFace - 0.24;
  for (const lx of [ladX - 0.26, ladX + 0.26]) {
    addCylPart(parts, 0.03, 0.03, w.wallHeight + 0.65, 6, lx, wy + 0.4 + (w.wallHeight + 0.65) * 0.5, ladZ, 0x3b444d);
  }
  for (let ry = 0.75; ry <= w.wallHeight + 0.15; ry += 0.42) {
    addBoxPart(parts, 0.52, 0.04, 0.04, ladX, wy + ry, ladZ, 0x4b5560);
  }

  // Vertical rainwater downspouts, electrical conduit & junction box
  for (const px of [westFace - 0.08, eastFace + 0.08]) {
    for (const pz of [southFace + 0.55, northFace - 0.55]) {
      addCylPart(parts, 0.075, 0.075, w.wallHeight - 0.2, 6, px, wy + (w.wallHeight - 0.2) * 0.5, pz, 0x6b747d);
    }
  }
  addBoxPart(parts, 0.18, 0.55, 0.42, westFace - 0.09, wy + 1.65, southFace + 2.1, 0x5c656e);

  // Industrial gooseneck wall lamps over cargo bay and side door
  for (const lz of [w.doorCenterZ - 1.6, w.doorCenterZ + 1.6, northFace - 1.65]) {
    addBoxPart(parts, 0.52, 0.06, 0.06, westFace - 0.26, wy + w.doorHeight + 0.85, lz, 0x26313d);
    addCylPart(parts, 0.10, 0.22, 0.16, 8, westFace - 0.48, wy + w.doorHeight + 0.76, lz, 0x26313d);
    addCylPart(parts, 0.09, 0.09, 0.08, 8, westFace - 0.48, wy + w.doorHeight + 0.67, lz, 0xffd27a);
  }

  // Pallets & stacked wooden/coastal-blue cargo crates beside bay
  const stacks = [
    { x: 397.75, z: -253.2, h: 2 },
    { x: 397.75, z: -251.4, h: 1 },
    { x: 397.75, z: -243.0, h: 2 },
  ];
  for (let i = 0; i < stacks.length; i++) {
    const st = stacks[i];
    addBoxPart(parts, 1.35, 0.14, 1.35, st.x, wy + 0.07, st.z, 0xb88b58);
    addBoxPart(parts, 0.92, 0.78, 0.92, st.x, wy + 0.53, st.z, i % 2 === 0 ? 0x9b6b43 : 0x2d5b7a);
    if (st.h > 1) {
      addBoxPart(parts, 0.76, 0.66, 0.76, st.x + 0.06, wy + 1.25, st.z - 0.04, 0xb07c4a, 0.22);
    }
  }

  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  // High-visibility crate-icon sign board readable > 100 m
  const signMat = new THREE.MeshStandardMaterial({ map: createIconSignTexture('warehouse'), roughness: 0.48 });
  const signMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.65, 2.65), signMat);
  signMesh.position.set(westFace - 0.14, wy + 5.35, w.doorCenterZ);
  signMesh.castShadow = true;
  group.add(signMesh);

  // Parked static delivery truck beside loading bay (single merged mesh)
  const truckAsset = extractCarModelAsset(carGltfs?.van, 1.45);
  if (truckAsset) {
    const vanMat = paintBank?.getMaterial?.('van', 0) || truckAsset.material;
    const truck = new THREE.Mesh(truckAsset.geometry, vanMat);
    truck.position.set(w.truck.x, w.truck.y, w.truck.z);
    truck.rotation.y = w.truck.rotY;
    truck.castShadow = true;
    truck.receiveShadow = true;
    group.add(truck);
  }
}

function buildFishMarketLandmark(group, mat) {
  const parts = [];
  const stallCanopies = [];
  const fm = FISH_MARKET_SPEC;

  for (let i = 0; i < fm.stalls.length; i++) {
    const s = fm.stalls[i];
    const y = s.y;
    // Counter base, wooden worktop, ice tray & fish silhouettes, canopy poles
    addBoxPart(parts, 1.25, 0.92, 2.15, s.x, y + 0.46, s.z, 0xe8d5b3);
    addBoxPart(parts, 1.38, 0.08, 2.25, s.x + 0.04, y + 0.96, s.z, 0x6b4931);
    addBoxPart(parts, 0.92, 0.08, 1.75, s.x + 0.06, y + 1.03, s.z, 0xd8eef5);
    for (let f = -2; f <= 2; f++) {
      addBoxPart(parts, 0.34, 0.07, 0.12, s.x + 0.08, y + 1.1, s.z + f * 0.3, 0x7398ab, f * 0.18);
    }
    for (const px of [-0.62, 0.62]) {
      for (const pz of [-1.02, 1.02]) {
        addCylPart(parts, 0.04, 0.04, 2.45, 6, s.x + px, y + 1.225, s.z + pz, 0x3b2c22);
      }
    }
    // Striped Adriatic awning roof separated for < 3 m camera fade
    const roofParts = [];
    for (let b = 0; b < 5; b++) {
      const zOff = (b - 2) * 0.48;
      const color = b % 2 === 0 ? 0x24638c : 0xf4ead5;
      addBoxPart(roofParts, 1.65, 0.08, 0.48, s.x + 0.08, y + 2.48, s.z + zOff, color);
    }
    const roofGeo = mergeGeometries(roofParts, false);
    for (let b = 0; b < roofParts.length; b++) roofParts[b].dispose();
    const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.02 });
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    group.add(roofMesh);
    stallCanopies.push(roofMesh);
    // Brass hanging weighing scale mounted on front post
    addCylPart(parts, 0.025, 0.025, 0.42, 6, s.x + 0.56, y + 1.85, s.z + 0.85, 0xcda43c);
    addCylPart(parts, 0.18, 0.14, 0.07, 8, s.x + 0.56, y + 1.56, s.z + 0.85, 0xd8b454);
  }

  // Fish crates & sign pole
  for (let i = 0; i < fm.crateClusters.length; i++) {
    const cr = fm.crateClusters[i];
    addBoxPart(parts, 0.68, 0.44, 0.52, cr.x, 0.12 + 0.22, cr.z, 0x9b6b43, 0.15);
    addBoxPart(parts, 0.60, 0.38, 0.46, cr.x + 0.05, 0.12 + 0.62, cr.z - 0.04, 0x24638c, -0.2);
  }
  const sg = fm.sign;
  addCylPart(parts, 0.06, 0.08, 3.8, 8, sg.x, sg.y + 1.9, sg.z, 0x26313d);

  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  // Tall double-sided fish icon signboard readable > 100 m
  const fishMat = new THREE.MeshStandardMaterial({ map: createIconSignTexture('fish'), roughness: 0.45 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.96, 0.12), fishMat);
  board.position.set(sg.x, sg.y + 3.45, sg.z);
  board.castShadow = true;
  group.add(board);
  return stallCanopies;
}

export function buildWorldLandmarks(scene, { carGltfs, paintBank } = {}) {
  const group = new THREE.Group();
  const warehouseGroup = new THREE.Group();
  const marketGroup = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.04 });
  buildWarehouseLandmark(warehouseGroup, mat, carGltfs, paintBank);
  const stallCanopies = buildFishMarketLandmark(marketGroup, mat);
  group.add(warehouseGroup, marketGroup);
  scene.add(group);

  return {
    group,
    updateVisibility(camera, qualitySpec, camPropBoxes = null) {
      if (!camera) return;
      const maxD = Math.max(200, qualitySpec?.maxChunkDist ?? 220) + 25;
      const maxDSq = maxD * maxD;
      const cx = camera.position.x;
      const cz = camera.position.z;
      const wdx = WAREHOUSE_SPEC.x - cx;
      const wdz = WAREHOUSE_SPEC.z - cz;
      warehouseGroup.visible = (wdx * wdx + wdz * wdz) <= maxDSq;
      const mdx = FISH_MARKET_SPEC.sign.x - cx;
      const mdz = FISH_MARKET_SPEC.sign.z - cz;
      marketGroup.visible = (mdx * mdx + mdz * mdz) <= maxDSq;
      if (marketGroup.visible && camPropBoxes) {
        for (let i = 0; i < camPropBoxes.length; i++) {
          const b = camPropBoxes[i];
          if (b.kind !== 'stall') continue;
          const sm = stallCanopies[b.propIdx];
          if (!sm) continue;
          const op = typeof b.camOpacity === 'number' ? b.camOpacity : 1.0;
          const fade = op < 0.99;
          sm.material.transparent = fade;
          sm.material.depthWrite = !fade;
          sm.material.opacity = op;
        }
      }
    },
  };
}
