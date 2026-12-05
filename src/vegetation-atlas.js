import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function createRng(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function drawOliveLeaf(ctx, x, y, len, wid, ang, col) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(-len * 0.5, 0);
  ctx.quadraticCurveTo(0, -wid, len * 0.5, 0);
  ctx.quadraticCurveTo(0, wid, -len * 0.5, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 232, 206, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-len * 0.42, 0);
  ctx.lineTo(len * 0.42, 0);
  ctx.stroke();
  ctx.restore();
}

function drawCellClipped(ctx, col, row, fn) {
  const cs = 256;
  const ox = col * cs;
  const oy = row * cs;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, cs, cs);
  ctx.clip();
  fn(ox, oy, cs);
  ctx.restore();
}

export function createVegetationAtlasTexture(maxAniso = 4) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rand = createRng(9307);

  // (0,0) Olive silver-sage branchlet cluster
  drawCellClipped(ctx, 0, 0, (ox, oy, cs) => {
    ctx.strokeStyle = '#5a4330';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const ang of [-0.6, 0.0, 0.58]) {
      ctx.beginPath();
      ctx.moveTo(ox + cs * 0.5, oy + cs * 0.88);
      ctx.lineTo(ox + cs * 0.5 + Math.sin(ang) * 90, oy + cs * 0.5 - Math.cos(ang) * 65);
      ctx.stroke();
    }
    const tones = ['#5a6f49', '#6e835b', '#879b73', '#96aa84', '#4d613e'];
    for (let i = 0; i < 64; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.pow(rand(), 0.65) * 96;
      const lx = ox + cs * 0.5 + Math.cos(a) * r;
      const ly = oy + cs * 0.48 + Math.sin(a) * r * 0.86;
      const lAng = a + (rand() - 0.5) * 0.9;
      drawOliveLeaf(ctx, lx, ly, 36 + rand() * 18, 8.5 + rand() * 3.5, lAng, tones[i % tones.length]);
    }
  });

  // (1,0) Mediterranean shrub / herb spray (warmer deep green)
  drawCellClipped(ctx, 1, 0, (ox, oy, cs) => {
    ctx.strokeStyle = '#473624';
    ctx.lineWidth = 4;
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath();
      ctx.moveTo(ox + cs * 0.5, oy + cs * 0.94);
      ctx.quadraticCurveTo(ox + cs * 0.5 + k * 24, oy + cs * 0.56, ox + cs * 0.5 + k * 42, oy + cs * 0.22);
      ctx.stroke();
    }
    const tones = ['#39582e', '#486c39', '#5a8048', '#689154', '#2f4b25'];
    for (let i = 0; i < 72; i++) {
      const a = -Math.PI * 0.95 + rand() * Math.PI * 0.9;
      const r = 20 + rand() * 94;
      const lx = ox + cs * 0.5 + Math.cos(a) * r * 0.98;
      const ly = oy + cs * 0.82 + Math.sin(a) * r * 0.85;
      drawOliveLeaf(ctx, lx, ly, 30 + rand() * 16, 10 + rand() * 4.5, a + (rand() - 0.5) * 0.6, tones[i % tones.length]);
    }
  });

  // (0,1) Bougainvillea & pergola climbing blossom spray
  drawCellClipped(ctx, 0, 1, (ox, oy, cs) => {
    ctx.strokeStyle = '#4a542f';
    ctx.lineWidth = 4;
    for (const s of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.moveTo(ox + cs * 0.5 + s * 18, oy + 18);
      ctx.quadraticCurveTo(ox + cs * 0.5 + s * 54, oy + cs * 0.52, ox + cs * 0.5 + s * 32, oy + cs - 24);
      ctx.stroke();
    }
    const greens = ['#37582e', '#496e3b', '#587f47'];
    for (let i = 0; i < 40; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * 94;
      drawOliveLeaf(ctx, ox + cs * 0.5 + Math.cos(a) * r, oy + cs * 0.5 + Math.sin(a) * r, 34, 13, a, greens[i % greens.length]);
    }
    const pinks = ['#b33464', '#cb4578', '#dd5f8d', '#9e2855', '#e5749e'];
    for (let i = 0; i < 46; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * 96;
      const bx = ox + cs * 0.5 + Math.cos(a) * r;
      const by = oy + cs * 0.5 + Math.sin(a) * r;
      const col = pinks[i % pinks.length];
      for (let p = 0; p < 3; p++) {
        drawOliveLeaf(ctx, bx + Math.cos(p * 2.1) * 7, by + Math.sin(p * 2.1) * 7, 22, 11, p * 2.1 + a, col);
      }
      ctx.fillStyle = '#f8e6b8';
      ctx.beginPath();
      ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // (1,1) Full Olive Tree Impostor Crown + reserved bottom-right opaque trunk bark swatch
  drawCellClipped(ctx, 1, 1, (ox, oy, cs) => {
    // Trunk + boughs in lower center
    ctx.fillStyle = '#65452e';
    ctx.fillRect(ox + cs * 0.45, oy + cs * 0.55, cs * 0.10, cs * 0.42);
    ctx.strokeStyle = '#65452e';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ox + cs * 0.50, oy + cs * 0.62);
    ctx.lineTo(ox + cs * 0.34, oy + cs * 0.42);
    ctx.moveTo(ox + cs * 0.50, oy + cs * 0.60);
    ctx.lineTo(ox + cs * 0.66, oy + cs * 0.42);
    ctx.stroke();

    const tones = ['#566a45', '#697e56', '#7e936a', '#8ea37a', '#4a5d3b'];
    for (let i = 0; i < 95; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.pow(rand(), 0.55) * 92;
      const lx = ox + cs * 0.50 + Math.cos(a) * r * 1.05;
      const ly = oy + cs * 0.38 + Math.sin(a) * r * 0.68;
      drawOliveLeaf(ctx, lx, ly, 26 + rand() * 14, 7 + rand() * 3, a, tones[i % tones.length]);
    }

    // Opaque gnarled bark swatch tucked safely in bottom-right corner [0.89..0.98, 0.02..0.11]
    ctx.fillStyle = '#6b4931';
    ctx.fillRect(ox + cs * 0.74, oy + cs * 0.74, cs * 0.25, cs * 0.25);
    ctx.fillStyle = '#573a25';
    for (let x = 0; x < 5; x++) {
      ctx.fillRect(ox + cs * (0.76 + x * 0.045), oy + cs * 0.75, 4, cs * 0.22);
    }
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function mapCardCell(geo, col, row, tintHex, shadeBottom = 1.0, padPx = 6) {
  const uPad = padPx / 512;
  const u0 = col * 0.5 + uPad;
  const u1 = (col + 1) * 0.5 - uPad;
  const v1 = 1.0 - row * 0.5 - uPad;
  const v0 = 1.0 - (row + 1) * 0.5 + uPad;
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const colObj = new THREE.Color(tintHex);
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const uRaw = uv.getX(i);
    const vRaw = uv.getY(i);
    uv.setXY(i, u0 + uRaw * (u1 - u0), v0 + vRaw * (v1 - v0));
    const shade = shadeBottom + (1.0 - shadeBottom) * vRaw;
    cols[i * 3] = colObj.r * shade;
    cols[i * 3 + 1] = colObj.g * shade;
    cols[i * 3 + 2] = colObj.b * shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function mapBarkSwatch(geo, hex) {
  const uv = geo.attributes.uv;
  const count = geo.attributes.position.count;
  const c = new THREE.Color(hex);
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    uv.setXY(i, 0.89 + uv.getX(i) * 0.08, 0.02 + uv.getY(i) * 0.08);
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function createTrunkCyl(rt, rb, h, seg, x, y, z, rx, ry, rz, hex) {
  const raw = new THREE.CylinderGeometry(rt, rb, h, seg, 1);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return mapBarkSwatch(g, hex);
}

function createFoliageCard(w, h, x, y, z, rx, ry, rz, colCell, rowCell, tintHex, shadeBottom = 0.84) {
  const raw = new THREE.PlaneGeometry(w, h);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  mapCardCell(g, colCell, rowCell, tintHex, shadeBottom);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

import {
  OLIVE_LOD0_SPEC,
  OLIVE_LOD2_SPEC,
  OLIVE_IMPOSTOR_SPEC,
  BUSH_SPEC,
  BOUGAINVILLEA_SPEC,
} from './vegetation-specs.js';

function buildSpecGeometry(spec) {
  const parts = [];
  for (let i = 0; i < spec.trunks.length; i++) {
    const t = spec.trunks[i];
    parts.push(createTrunkCyl(t.rt, t.rb, t.h, t.seg, t.x, t.y, t.z, t.rx, t.ry, t.rz, t.hex));
  }
  for (let i = 0; i < spec.cards.length; i++) {
    const [x, y, z, w, h, rx, ry, rz, colCell, rowCell, tintHex, shadeBottom] = spec.cards[i];
    parts.push(createFoliageCard(w, h, x, y, z, rx, ry, rz, colCell, rowCell, tintHex, shadeBottom));
  }
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return merged;
}

export const createOliveLod0Geometry = () => buildSpecGeometry(OLIVE_LOD0_SPEC);
export const createOliveLod2Geometry = () => buildSpecGeometry(OLIVE_LOD2_SPEC);
export const createOliveImpostorGeometry = () => buildSpecGeometry(OLIVE_IMPOSTOR_SPEC);
export const createBushGeometry = () => buildSpecGeometry(BUSH_SPEC);
export const createBougainvilleaGeometry = () => buildSpecGeometry(BOUGAINVILLEA_SPEC);

export function pushPergolaFoliageParts(parts, p) {
  const y = (p.y || 0.12) + 2.74;
  const cols = Math.max(2, Math.round(p.w / 2.2));
  const rows = Math.max(2, Math.round(p.d / 2.2));
  for (let cx = 0; cx < cols; cx++) {
    const px = p.x - p.w * 0.34 + (cols === 1 ? 0 : (cx / (cols - 1)) * (p.w * 0.68));
    for (let cz = 0; cz < rows; cz++) {
      const pz = p.z - p.d * 0.34 + (rows === 1 ? 0 : (cz / (rows - 1)) * (p.d * 0.68));
      const rot = (cx * 1.7 + cz * 2.3) % 6.28;
      parts.push(createFoliageCard(1.75, 1.55, px, y, pz, Math.PI * 0.5 + 0.08, rot, 0, 0, 1, 0xf7ebf0, 0.92));
      if ((cx + cz) % 2 === 0) {
        parts.push(createFoliageCard(1.15, 0.92, px, y - 0.36, pz, 0.15, rot + 0.6, 0, 0, 1, 0xf2e4ea, 0.82));
      }
    }
  }
}
