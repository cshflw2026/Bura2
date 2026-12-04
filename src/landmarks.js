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

  // Wide cargo bay door facing west (-X toward M1 dropoff) + loading canopy + side door
  const westFace = w.x - w.widthX * 0.5;
  addBoxPart(parts, 0.24, w.doorHeight + 0.2, w.doorWidth + 0.35, westFace - 0.04, wy + (w.doorHeight + 0.2) * 0.5, w.doorCenterZ, 0x26313d);
  addBoxPart(parts, 0.14, w.doorHeight - 0.15, w.doorWidth - 0.15, westFace - 0.12, wy + (w.doorHeight - 0.15) * 0.5, w.doorCenterZ, 0x4b5c6b);
  addBoxPart(parts, 2.0, 0.18, w.doorWidth + 1.8, westFace - 0.95, wy + w.doorHeight + 0.45, w.doorCenterZ, 0x2d5b7a);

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
  const fm = FISH_MARKET_SPEC;

  for (let i = 0; i < fm.stalls.length; i++) {
    const s = fm.stalls[i];
    const y = s.y;
    // Counter base, wooden worktop, ice tray & fish silhouettes, canopy poles + striped awning
    addBoxPart(parts, 1.25, 0.92, 2.15, s.x, y + 0.46, s.z, 0xe8d5b3);
    addBoxPart(parts, 1.38, 0.08, 2.25, s.x + 0.04, y + 0.96, s.z, 0x6b4931);
    addBoxPart(parts, 0.92, 0.08, 1.75, s.x + 0.06, y + 1.03, s.z, 0xd8eef5);
    for (let f = -2; f <= 2; f++) {
      addBoxPart(parts, 0.34, 0.07, 0.12, s.x + 0.08, y + 1.1, s.z + f * 0.3, 0x7398ab, f * 0.18);
    }
    // Corner posts
    for (const px of [-0.62, 0.62]) {
      for (const pz of [-1.02, 1.02]) {
        addCylPart(parts, 0.04, 0.04, 2.45, 6, s.x + px, y + 1.225, s.z + pz, 0x3b2c22);
      }
    }
    // Striped Adriatic awning roof (blue & cream alternating bands)
    for (let b = 0; b < 5; b++) {
      const zOff = (b - 2) * 0.48;
      const color = b % 2 === 0 ? 0x24638c : 0xf4ead5;
      addBoxPart(parts, 1.65, 0.08, 0.48, s.x + 0.08, y + 2.48, s.z + zOff, color);
    }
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
}

export function buildWorldLandmarks(scene, { carGltfs, paintBank } = {}) {
  const group = new THREE.Group();
  const warehouseGroup = new THREE.Group();
  const marketGroup = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.04 });
  buildWarehouseLandmark(warehouseGroup, mat, carGltfs, paintBank);
  buildFishMarketLandmark(marketGroup, mat);
  group.add(warehouseGroup, marketGroup);
  scene.add(group);

  return {
    group,
    updateVisibility(camera, qualitySpec) {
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
    },
  };
}
