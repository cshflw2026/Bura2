import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { estimateTextureMemoryBytes } from './district-ground.js';

function drawStoneBorderFrame(ctx, bctx, ox, oy, qSize, pad = 10, rim = 14) {
  const seg = (qSize - pad * 2) / 6;
  ctx.fillStyle = '#6f6452';
  ctx.fillRect(ox + pad, oy + pad, qSize - pad * 2, rim);
  ctx.fillRect(ox + pad, oy + qSize - pad - rim, qSize - pad * 2, rim);
  ctx.fillRect(ox + pad, oy + pad, rim, qSize - pad * 2);
  ctx.fillRect(ox + qSize - pad - rim, oy + pad, rim, qSize - pad * 2);
  for (let i = 0; i < 6; i++) {
    const cTone = 178 + ((i * 19) % 18);
    ctx.fillStyle = `rgb(${cTone + 14},${cTone + 6},${cTone - 12})`;
    ctx.fillRect(ox + pad + i * seg + 1.5, oy + pad + 1.5, seg - 3, rim - 3);
    ctx.fillRect(ox + pad + i * seg + 1.5, oy + qSize - pad - rim + 1.5, seg - 3, rim - 3);
    ctx.fillRect(ox + pad + 1.5, oy + pad + i * seg + 1.5, rim - 3, seg - 3);
    ctx.fillRect(ox + qSize - pad - rim + 1.5, oy + pad + i * seg + 1.5, rim - 3, seg - 3);
    bctx.fillStyle = 'rgb(206,206,206)';
    bctx.fillRect(ox + pad + i * seg + 1.5, oy + pad + 1.5, seg - 3, rim - 3);
    bctx.fillRect(ox + pad + i * seg + 1.5, oy + qSize - pad - rim + 1.5, seg - 3, rim - 3);
  }
}

function drawPavingQuadrant(ctx, bctx, ox, oy, qSize, variant) {
  let s = (variant * 7919 + 1237) % 2147483647;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };

  if (variant === 0) {
    // Adriatic cobblestone (-8% warm albedo + subtle moss seams)
    ctx.fillStyle = '#6f6454';
    ctx.fillRect(ox, oy, qSize, qSize);
    bctx.fillStyle = '#404040';
    bctx.fillRect(ox, oy, qSize, qSize);
    const cell = qSize / 8;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const jx = (rand() - 0.5) * 3;
        const jy = (rand() - 0.5) * 3;
        const tone = 152 + Math.floor((rand() - 0.5) * 28);
        ctx.fillStyle = `rgb(${tone + 12},${tone + 5},${tone - 10})`;
        ctx.beginPath();
        ctx.roundRect(ox + c * cell + 2 + jx, oy + r * cell + 2 + jy, cell - 4, cell - 4, 6);
        ctx.fill();
        bctx.fillStyle = `rgb(${tone},${tone},${tone})`;
        bctx.beginPath();
        bctx.roundRect(ox + c * cell + 2 + jx, oy + r * cell + 2 + jy, cell - 4, cell - 4, 6);
        bctx.fill();
      }
    }
    drawStoneBorderFrame(ctx, bctx, ox, oy, qSize, 10, 12);
  } else if (variant === 1) {
    // Ashlar dressed Dalmatian limestone (-8% albedo + weathered grain)
    ctx.fillStyle = '#8b7e6b';
    ctx.fillRect(ox, oy, qSize, qSize);
    bctx.fillStyle = '#525252';
    bctx.fillRect(ox, oy, qSize, qSize);
    const rows = 6;
    const cols = 3;
    const ch = qSize / rows;
    const cw = qSize / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = ox + Math.max(2, c * cw + off + 2);
        const w = Math.min(ox + qSize - 2, ox + (c + 1) * cw + off - 2) - x;
        if (w <= 4) continue;
        const y = oy + r * ch + 2;
        const h = ch - 4;
        const tone = 178 + Math.floor((rand() - 0.5) * 18);
        ctx.fillStyle = `rgb(${tone + 14},${tone + 7},${tone - 11})`;
        ctx.fillRect(x, y, w, h);
        bctx.fillStyle = `rgb(${tone},${tone},${tone})`;
        bctx.fillRect(x, y, w, h);
      }
    }
  } else if (variant === 2) {
    // Stone-bordered terracotta herringbone courtyard brick
    ctx.fillStyle = '#716150';
    ctx.fillRect(ox, oy, qSize, qSize);
    bctx.fillStyle = '#4a4a4a';
    bctx.fillRect(ox, oy, qSize, qSize);
    const rows = 8;
    const cols = 4;
    const ch = qSize / rows;
    const cw = qSize / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = ox + Math.max(2, c * cw + off + 2);
        const w = Math.min(ox + qSize - 2, ox + (c + 1) * cw + off - 2) - x;
        if (w <= 4) continue;
        const y = oy + r * ch + 2;
        const h = ch - 4;
        const red = 160 + Math.floor((rand() - 0.5) * 22);
        ctx.fillStyle = `rgb(${red},${Math.round(red * 0.56)},${Math.round(red * 0.39)})`;
        ctx.fillRect(x, y, w, h);
        bctx.fillStyle = 'rgb(168,168,168)';
        bctx.fillRect(x, y, w, h);
      }
    }
    drawStoneBorderFrame(ctx, bctx, ox, oy, qSize, 10, 16);
  } else {
    // Weathered harbor flagstone with border curb
    ctx.fillStyle = '#756a5a';
    ctx.fillRect(ox, oy, qSize, qSize);
    bctx.fillStyle = '#4c4c4c';
    bctx.fillRect(ox, oy, qSize, qSize);
    const rows = 4;
    const ch = qSize / rows;
    for (let r = 0; r < rows; r++) {
      const splits = r % 2 === 0 ? [0, 0.38, 0.72, 1.0] : [0, 0.28, 0.65, 1.0];
      for (let c = 0; c < splits.length - 1; c++) {
        const x = ox + splits[c] * qSize + 2;
        const w = (splits[c + 1] - splits[c]) * qSize - 4;
        const y = oy + r * ch + 2;
        const h = ch - 4;
        const tone = 158 + Math.floor((rand() - 0.5) * 26);
        ctx.fillStyle = `rgb(${tone + 9},${tone + 4},${tone - 13})`;
        ctx.fillRect(x, y, w, h);
        bctx.fillStyle = `rgb(${tone},${tone},${tone})`;
        bctx.fillRect(x, y, w, h);
      }
    }
    drawStoneBorderFrame(ctx, bctx, ox, oy, qSize, 10, 12);
  }

  // Subtle joint moss & dust speckle variation
  for (let i = 0; i < 420; i++) {
    const px = ox + Math.floor(rand() * qSize);
    const py = oy + Math.floor(rand() * qSize);
    ctx.fillStyle = rand() > 0.4 ? 'rgba(84,74,56,0.12)' : 'rgba(72,88,58,0.10)';
    ctx.fillRect(px, py, 2, 2);
  }
}

export function createPavingAtlasTextures(maxAniso = 4) {
  const size = 512;
  const qSize = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  drawPavingQuadrant(ctx, bctx, 0, 0, qSize, 0);
  drawPavingQuadrant(ctx, bctx, qSize, 0, qSize, 1);
  drawPavingQuadrant(ctx, bctx, 0, qSize, qSize, 2);
  drawPavingQuadrant(ctx, bctx, qSize, qSize, qSize, 3);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = maxAniso;
  return { map, bumpMap };
}

function createFeatheredRoadWearTexture(maxAniso = 4) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Top half (v in [0.5, 1.0]): feathered organic asphalt repair patch (max alpha <= 0.34)
  const g = ctx.createRadialGradient(128, 64, 18, 128, 64, 114);
  g.addColorStop(0.0, 'rgba(42, 44, 48, 0.33)');
  g.addColorStop(0.55, 'rgba(48, 50, 55, 0.25)');
  g.addColorStop(0.82, 'rgba(54, 56, 61, 0.10)');
  g.addColorStop(1.0, 'rgba(58, 60, 65, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, 128);

  // Subtle aggregate speckles inside feathered patch
  let s = 31337;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 420; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 88;
    const px = 128 + Math.cos(a) * r;
    const py = 64 + Math.sin(a) * r * 0.52;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(28,30,34,0.16)' : 'rgba(84,86,90,0.12)';
    ctx.fillRect(px, py, 2, 2);
  }

  // Bottom half (v in [0.0, 0.5]): soft feathered tar crack / wheel rut streak (max alpha <= 0.32)
  const rg = ctx.createLinearGradient(0, 128, size, 128);
  rg.addColorStop(0.0, 'rgba(30, 31, 35, 0.0)');
  rg.addColorStop(0.25, 'rgba(30, 31, 35, 0.18)');
  rg.addColorStop(0.5, 'rgba(26, 27, 30, 0.30)');
  rg.addColorStop(0.75, 'rgba(30, 31, 35, 0.18)');
  rg.addColorStop(1.0, 'rgba(30, 31, 35, 0.0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 146, size, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function buildGroundDetailsMeshes(scene, details, maxAniso = 4) {
  const batches = [];

  // 1. Multi-variant paving tile InstancedMesh (1 draw call across entire district)
  const tiles = details.pavingTiles || [];
  if (tiles.length > 0) {
    const sorted = tiles.slice().sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0));
    const { map, bumpMap } = createPavingAtlasTextures(maxAniso);
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);

    const tileUvs = new Float32Array(sorted.length * 2);
    for (let i = 0; i < sorted.length; i++) {
      const v = sorted[i].variant || 0;
      tileUvs[i * 2] = (v % 2) * 0.5;
      tileUvs[i * 2 + 1] = Math.floor(v / 2) * 0.5;
    }
    geo.setAttribute('aTileUv', new THREE.InstancedBufferAttribute(tileUvs, 2));

    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.025,
      roughness: 0.87,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        `attribute vec2 aTileUv;\n` +
        shader.vertexShader.replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          #ifdef USE_MAP
            vMapUv = aTileUv + vMapUv * 0.46 + vec2(0.02);
          #endif
          #ifdef USE_BUMPMAP
            vBumpMapUv = aTileUv + vBumpMapUv * 0.46 + vec2(0.02);
          #endif`
        );
    };
    mat.customProgramCacheKey = () => 'paving-atlas-tile-v1';

    const inst = new THREE.InstancedMesh(geo, mat, sorted.length);
    inst.receiveShadow = true;
    inst.castShadow = false;
    inst.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let lowN = 0;
    let medN = 0;
    for (let i = 0; i < sorted.length; i++) {
      const t = sorted[i];
      if ((t.tier ?? 0) <= 0) lowN += 1;
      if ((t.tier ?? 0) <= 1) medN += 1;
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY || 0, 0);
      dummy.scale.set(t.w, 1, t.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.setHex(t.tint || 0xebe1cf);
      inst.setColorAt(i, col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    scene.add(inst);
    batches.push({
      mesh: inst,
      counts: {
        low: Math.max(Math.floor(sorted.length * 0.6), lowN),
        medium: Math.max(Math.floor(sorted.length * 0.8), medN),
        high: sorted.length,
      },
    });
  }

  // 2. Feathered asphalt repair patches, tar cracks, and soft wheel-rut wear (1 draw call)
  const wear = details.roadWear || [];
  if (wear.length > 0) {
    const parts = [];
    for (let i = 0; i < wear.length; i++) {
      const rw = wear[i];
      const raw = new THREE.PlaneGeometry(rw.w, rw.d);
      const uv = raw.attributes.uv;
      const vMin = rw.kind === 'patch' ? 0.54 : 0.04;
      const vMax = rw.kind === 'patch' ? 0.96 : 0.46;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, 0.04 + uv.getX(k) * 0.92, vMin + uv.getY(k) * (vMax - vMin));
      }
      raw.rotateX(-Math.PI / 2);
      if (rw.rotY) raw.rotateY(rw.rotY);
      raw.translate(rw.x, rw.y, rw.z);
      const g = raw.index ? raw.toNonIndexed() : raw;
      if (g !== raw) raw.dispose();
      const c = new THREE.Color(rw.color);
      const cols = new Float32Array(g.attributes.position.count * 3);
      for (let k = 0; k < g.attributes.position.count; k++) {
        cols[k * 3] = c.r;
        cols[k * 3 + 1] = c.g;
        cols[k * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      parts.push(g);
    }
    const merged = mergeGeometries(parts, false);
    for (let i = 0; i < parts.length; i++) parts[i].dispose();
    if (merged) {
      const wearTex = createFeatheredRoadWearTexture(maxAniso);
      const wearMat = new THREE.MeshStandardMaterial({
        map: wearTex,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        roughness: 0.92,
        metalness: 0.01,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const mesh = new THREE.Mesh(merged, wearMat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      scene.add(mesh);
    }
  }

  return batches;
}

export function auditSceneTextureMemory(scene, sunLight = null) {
  const seen = new Set();
  const descriptors = [];
  const texFields = ['map', 'bumpMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'normalMap'];

  const recordTex = (tex, name, isRenderTarget = false) => {
    if (!tex || seen.has(tex.uuid)) return;
    seen.add(tex.uuid);
    const img = tex.image;
    const width = img?.width || tex.source?.data?.width || 0;
    const height = img?.height || tex.source?.data?.height || 0;
    if (width <= 0 || height <= 0) return;
    descriptors.push({
      name: name || tex.name || tex.uuid.slice(0, 8),
      width,
      height,
      channels: 4,
      mipmaps: !isRenderTarget && tex.generateMipmaps !== false,
      isRenderTarget,
    });
  };

  scene.traverse((obj) => {
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (!m) continue;
      for (let f = 0; f < texFields.length; f++) {
        if (m[texFields[f]]) recordTex(m[texFields[f]], `${obj.name || m.name || 'mat'}.${texFields[f]}`, false);
      }
    }
  });

  if (scene.environment) {
    const ew = scene.environment.image?.width || 256;
    const eh = scene.environment.image?.height || 256;
    descriptors.push({ name: 'scene.environment', width: ew, height: eh, channels: 4, mipmaps: true, isRenderTarget: true });
  }
  if (sunLight?.shadow?.map) {
    descriptors.push({
      name: 'sunLight.shadowMap',
      width: sunLight.shadow.mapSize.width,
      height: sunLight.shadow.mapSize.height,
      channels: 4,
      mipmaps: false,
      isRenderTarget: true,
    });
  }

  const summary = estimateTextureMemoryBytes(descriptors);
  return {
    textureCount: descriptors.length,
    maxAssetDim: summary.maxAssetDim,
    totalBytes: summary.totalBytes,
    totalMB: Number(summary.totalMB.toFixed(2)),
    entries: descriptors,
  };
}
