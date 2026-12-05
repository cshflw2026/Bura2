import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHUNK_CONFIG, getChunkGridCoords } from './world-chunks.js';
import { createCulledInstancedBatch } from './culled-batch.js';
import { pushPergolaFoliageParts } from './vegetation-atlas.js';
import { applyFoliageWindShader } from './district-facade-meshes.js';

function createRadialContactShadowTexture(maxAniso = 4) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(22, 26, 34, 0.50)');
  g.addColorStop(0.48, 'rgba(24, 28, 36, 0.34)');
  g.addColorStop(0.80, 'rgba(26, 30, 38, 0.12)');
  g.addColorStop(1.0, 'rgba(28, 32, 40, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createPergolaDappledTexture(maxAniso = 4) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Soft perimeter fade + dappled timber rafter & leaf canopy shadows
  const bg = ctx.createRadialGradient(128, 128, 30, 128, 128, 126);
  bg.addColorStop(0.0, 'rgba(24, 28, 34, 0.34)');
  bg.addColorStop(0.75, 'rgba(24, 28, 34, 0.24)');
  bg.addColorStop(1.0, 'rgba(24, 28, 34, 0.0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(20, 24, 30, 0.22)';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(28 + i * 56, 22, 16, size - 44);
  }
  let s = 8842;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 65; i++) {
    const x = 36 + rand() * 184;
    const y = 36 + rand() * 184;
    const r = 6 + rand() * 14;
    ctx.fillStyle = rand() > 0.35 ? 'rgba(20, 24, 28, 0.20)' : 'rgba(255, 244, 218, 0.14)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function buildContactShadowBatch(scene, details, layout, maxAniso = 4) {
  const items = [];
  const pushDecal = (x, y, z, w, d, rotY = 0, tier = 0) => {
    items.push({ x, y, z, w, d, rotY, tier });
  };

  for (let i = 0; i < (details.fountains?.length || 0); i++) {
    const f = details.fountains[i];
    pushDecal(f.x, (f.y || 0.12) + 0.048, f.z, 5.2, 5.2, 0, 0);
  }
  for (let i = 0; i < (details.benches?.length || 0); i++) {
    const b = details.benches[i];
    pushDecal(b.x, (b.y || 0.12) + 0.046, b.z, 2.05, 0.96, b.rotY || 0, b.tier ?? 0);
  }
  for (let i = 0; i < (details.tables?.length || 0); i++) {
    const t = details.tables[i];
    pushDecal(t.x, (t.y || 0.12) + 0.046, t.z, 2.3, 2.3, 0, t.tier ?? 0);
  }
  for (let i = 0; i < (details.extraPlanters?.length || 0); i++) {
    const p = details.extraPlanters[i];
    pushDecal(p.x, (p.y || 0.12) + 0.046, p.z, 1.45, 1.45, 0, p.tier ?? 1);
  }
  for (let i = 0; i < (details.bins?.length || 0); i++) {
    const b = details.bins[i];
    pushDecal(b.x, (b.y || 0.12) + 0.046, b.z, 0.78, 0.78, 0, b.tier ?? 0);
  }
  for (let i = 0; i < (details.hydrants?.length || 0); i++) {
    const h = details.hydrants[i];
    pushDecal(h.x, (h.y || 0.12) + 0.046, h.z, 0.65, 0.65, 0, h.tier ?? 1);
  }
  for (let i = 0; i < (details.olives?.length || 0); i++) {
    const o = details.olives[i];
    const s = o.scale || 1;
    pushDecal(o.x, (o.y || 0.12) + 0.046, o.z, 3.0 * s, 3.0 * s, 0, o.tier ?? 0);
  }
  for (let i = 0; i < (details.pocketBeds?.length || 0); i++) {
    const pb = details.pocketBeds[i];
    pushDecal(pb.x, (pb.y || 0.12) + 0.046, pb.z, pb.w + 0.65, pb.d + 0.65, 0, pb.tier ?? 0);
  }
  for (let i = 0; i < (details.parkedCars?.length || 0); i++) {
    const c = details.parkedCars[i];
    pushDecal(c.x, (c.y || 0.12) + 0.036, c.z, 2.75, 5.15, c.rotY || 0, c.tier ?? 0);
  }
  for (let i = 0; i < (layout?.buildings?.length || 0); i++) {
    const bd = layout.buildings[i];
    const w = (bd.box.maxX - bd.box.minX) + 1.35;
    const d = (bd.box.maxZ - bd.box.minZ) + 1.35;
    pushDecal(bd.x, (bd.box.minY || 0.12) + 0.012, bd.z, w, d, 0, 0);
  }

  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: createRadialContactShadowTexture(maxAniso),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const batch = createCulledInstancedBatch(scene, geo, mat, items, (it, d) => {
    d.position.set(it.x, it.y, it.z);
    d.rotation.set(0, it.rotY || 0, 0);
    d.scale.set(it.w, 1, it.d);
  }, { castShadow: false, receiveShadow: false, radius: 6.5, centerY: 0.2, maxDistOverride: 105 });
  if (batch) batch.counts.low = Math.min(batch.counts.low, Math.floor(items.length * 0.5));
  return batch;
}

export function buildPergolaDappledShadowBatch(scene, details, maxAniso = 4) {
  const pergolas = details?.pergolaSheds || [];
  if (pergolas.length === 0) return null;
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: createPergolaDappledTexture(maxAniso),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const batch = createCulledInstancedBatch(scene, geo, mat, pergolas, (it, d) => {
    d.position.set(it.x, (it.y || 0.12) + 0.048, it.z);
    d.rotation.set(0, it.rotY || 0, 0);
    d.scale.set(it.w + 0.7, 1, it.d + 0.7);
  }, { castShadow: false, receiveShadow: false, radius: 3.6, centerY: 0.2, maxDistOverride: 115 });
  if (batch) batch.counts.low = 0;
  return batch;
}

export function buildPergolaVineMeshes(chunkEntries, pergolaSheds, vegTex, foliageUniforms) {
  const vineMeshes = [];
  if (!pergolaSheds || pergolaSheds.length === 0) return vineMeshes;
  const buckets = new Map();
  for (let i = 0; i < pergolaSheds.length; i++) {
    const p = pergolaSheds[i];
    const { id } = getChunkGridCoords(p.x, p.z, CHUNK_CONFIG.size);
    let arr = buckets.get(id);
    if (!arr) { arr = []; buckets.set(id, arr); }
    pushPergolaFoliageParts(arr, p);
  }
  const vineMat = applyFoliageWindShader(
    new THREE.MeshStandardMaterial({
      map: vegTex, vertexColors: true, alphaTest: 0.45, roughness: 0.84, metalness: 0.0, side: THREE.DoubleSide,
    }),
    { minY: 1.85, amp: 0.025, freq: 1.9, uniformsRef: foliageUniforms, tag: 'vine' }
  );
  for (let i = 0; i < chunkEntries.length; i++) {
    const entry = chunkEntries[i];
    const parts = buckets.get(entry.chunk.id);
    if (!parts || parts.length === 0) continue;
    const merged = mergeGeometries(parts, false);
    for (let k = 0; k < parts.length; k++) parts[k].dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, vineMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    entry.nearPropsGroup.add(mesh);
    vineMeshes.push(mesh);
  }
  return vineMeshes;
}
