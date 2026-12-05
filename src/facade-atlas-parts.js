import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const FACADE_ATLAS_CELL = Object.freeze({
  window: [0, 0],
  shutter: [1, 0],
  door: [2, 0],
  balconyRail: [3, 0],
  ac: [0, 1],
  pipe: [1, 1],
  sign: [2, 1],
  stain: [3, 1],
  ledge: [0, 2],
  rollDoor: [1, 2],
  clerestory: [2, 2],
});

function applyCellUvsAndColor(g, cellKey, tintHex) {
  const cell = FACADE_ATLAS_CELL[cellKey] || FACADE_ATLAS_CELL.window;
  const uPad = 6 / 1024;
  const u0 = cell[0] * 0.25 + uPad;
  const u1 = (cell[0] + 1) * 0.25 - uPad;
  const v1 = 1.0 - cell[1] * 0.25 - uPad;
  const v0 = 1.0 - (cell[1] + 1) * 0.25 + uPad;

  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }

  const col = new THREE.Color(tintHex);
  const count = g.attributes.position.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = col.r;
    cols[i * 3 + 1] = col.g;
    cols[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

export function createAtlasBoxPart(w, h, d, x, y, z, cellKey, tintHex = 0xffffff, rotY = 0) {
  const raw = new THREE.BoxGeometry(w, h, d);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  applyCellUvsAndColor(g, cellKey, tintHex);
  if (rotY !== 0) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

export function createAtlasQuadPart(w, h, x, y, z, cellKey, tintHex = 0xffffff, rotY = 0) {
  const raw = new THREE.PlaneGeometry(w, h);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  applyCellUvsAndColor(g, cellKey, tintHex);
  if (rotY !== 0) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

export function createStainQuadGeometry() {
  const geo = new THREE.PlaneGeometry(1, 1);
  const cell = FACADE_ATLAS_CELL.stain;
  const uPad = 6 / 1024;
  const u0 = cell[0] * 0.25 + uPad;
  const u1 = (cell[0] + 1) * 0.25 - uPad;
  const v1 = 1.0 - cell[1] * 0.25 - uPad;
  const v0 = 1.0 - (cell[1] + 1) * 0.25 + uPad;
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  return geo;
}

export function pushWallDetailPart(atlasParts, item) {
  const rotY = item.rotY || 0;
  const nx = Math.sin(rotY);
  const nz = Math.cos(rotY);
  const tx = Math.cos(rotY);
  const tz = -Math.sin(rotY);

  if (item.kind === 'window') {
    atlasParts.push(createAtlasQuadPart(item.w * 0.62, item.h, item.x, item.y, item.z, 'window', 0xffffff, rotY));
    const off = item.w * 0.39;
    for (const s of [-1, 1]) {
      atlasParts.push(createAtlasQuadPart(
        item.w * 0.24, item.h * 0.96,
        item.x + tx * (s * off) + nx * 0.015, item.y, item.z + tz * (s * off) + nz * 0.015,
        'shutter', item.color || 0x2d5b7a, rotY
      ));
    }
  } else if (item.kind === 'door') {
    atlasParts.push(createAtlasQuadPart(item.w, item.h, item.x, item.y, item.z, 'door', 0xffffff, rotY));
  } else if (item.kind === 'pipe') {
    atlasParts.push(createAtlasQuadPart(item.w * 1.4, item.h, item.x + nx * 0.01, item.y, item.z + nz * 0.01, 'pipe', 0xffffff, rotY));
  } else if (item.kind === 'ac') {
    atlasParts.push(createAtlasBoxPart(item.w, item.h, 0.28, item.x + nx * 0.11, item.y, item.z + nz * 0.11, 'ac', 0xffffff, rotY));
  } else if (item.kind === 'sign') {
    atlasParts.push(createAtlasQuadPart(item.w, item.h, item.x + nx * 0.012, item.y, item.z + nz * 0.012, 'sign', 0xffffff, rotY));
  } else if (item.kind === 'ledge') {
    atlasParts.push(createAtlasBoxPart(item.w, item.h, 0.14, item.x + nx * 0.03, item.y, item.z + nz * 0.03, 'ledge', 0xffffff, rotY));
  }
}

export function buildFacadeAtlasMaterials(atlasTex) {
  const facadeHiMat = new THREE.MeshStandardMaterial({
    map: atlasTex.map,
    normalMap: atlasTex.normalMap,
    roughnessMap: atlasTex.roughnessMap,
    vertexColors: true,
    alphaTest: 0.45,
    roughness: 0.85,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const facadeLoMat = new THREE.MeshStandardMaterial({
    map: atlasTex.map,
    vertexColors: true,
    alphaTest: 0.45,
    roughness: 0.85,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const stainMat = new THREE.MeshStandardMaterial({
    map: atlasTex.map,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.FrontSide,
  });
  return { facadeHiMat, facadeLoMat, stainMat };
}

export function mergeChunkAtlasBuckets(chunkEntries, chunkAtlasBuckets, facadeHiMat) {
  const facadeAtlasMeshes = [];
  for (let i = 0; i < chunkEntries.length; i++) {
    const entry = chunkEntries[i];
    const parts = chunkAtlasBuckets.get(entry.chunk.id);
    if (!parts || parts.length === 0) continue;
    const merged = mergeGeometries(parts, false);
    for (let k = 0; k < parts.length; k++) parts[k].dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, facadeHiMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    entry.nearPropsGroup.add(mesh);
    facadeAtlasMeshes.push(mesh);
  }
  return facadeAtlasMeshes;
}
