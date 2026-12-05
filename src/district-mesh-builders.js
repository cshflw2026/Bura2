import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _tmpColor = new THREE.Color();

export function paintVertexColor(geo, hex) {
  _tmpColor.setHex(hex);
  const count = geo.attributes.position.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = _tmpColor.r;
    cols[i * 3 + 1] = _tmpColor.g;
    cols[i * 3 + 2] = _tmpColor.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.deleteAttribute('uv');
  return geo;
}

export function bakeBox(w, h, d, x, y, z, hex, rotY = 0) {
  const raw = new THREE.BoxGeometry(w, h, d);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  if (rotY !== 0) g.rotateY(rotY);
  g.translate(x, y, z);
  return paintVertexColor(g, hex);
}

export function bakeCyl(rt, rb, h, seg, x, y, z, hex, rotY = 0) {
  const raw = new THREE.CylinderGeometry(rt, rb, h, seg);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  if (rotY !== 0) g.rotateY(rotY);
  g.translate(x, y, z);
  return paintVertexColor(g, hex);
}

export function bakeCone(r, h, seg, x, y, z, hex) {
  const raw = new THREE.ConeGeometry(r, h, seg);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  g.translate(x, y, z);
  return paintVertexColor(g, hex);
}

export function bakeOcta(r, x, y, z, hex, sx = 1, sy = 1, sz = 1) {
  const raw = new THREE.OctahedronGeometry(r, 0);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return paintVertexColor(g, hex);
}

export function extractCarModelAsset(gltf, scale = 1.45) {
  if (!gltf?.scene) return null;
  gltf.scene.updateMatrixWorld(true);
  const geos = [];
  let material = null;
  gltf.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    if (!material) material = obj.material;
    const raw = obj.geometry.clone();
    raw.applyMatrix4(obj.matrixWorld);
    raw.scale(scale, scale, scale);
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    geos.push(g);
  });
  if (geos.length === 0) return null;
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (geos.length > 1) {
    for (let i = 0; i < geos.length; i++) geos[i].dispose();
  }
  if (!merged) return null;
  return { geometry: merged, material };
}

export function pushPlazaSlab(parts, slab) {
  const tint = slab.variant === 1 ? 0xc8bca4 : slab.variant === 2 ? 0xc3af8e : 0xbeb29c;
  parts.push(bakeBox(slab.w, 0.04, slab.d, slab.x, 0.14, slab.z, tint));
  if (slab.variant === 1) {
    const rim = 0.28;
    const edgeCol = 0xd2c4aa;
    parts.push(bakeBox(slab.w, 0.055, rim, slab.x, 0.146, slab.z - slab.d * 0.5 + rim * 0.5, edgeCol));
    parts.push(bakeBox(slab.w, 0.055, rim, slab.x, 0.146, slab.z + slab.d * 0.5 - rim * 0.5, edgeCol));
    parts.push(bakeBox(rim, 0.055, slab.d, slab.x - slab.w * 0.5 + rim * 0.5, 0.146, slab.z, edgeCol));
    parts.push(bakeBox(rim, 0.055, slab.d, slab.x + slab.w * 0.5 - rim * 0.5, 0.146, slab.z, edgeCol));
    parts.push(bakeBox(slab.w - 3.6, 0.05, 0.45, slab.x, 0.148, slab.z - slab.d * 0.5 + 1.8, 0xa85032));
    parts.push(bakeBox(slab.w - 3.6, 0.05, 0.45, slab.x, 0.148, slab.z + slab.d * 0.5 - 1.8, 0xa85032));
    parts.push(bakeBox(0.45, 0.05, slab.d - 3.6, slab.x - slab.w * 0.5 + 1.8, 0.148, slab.z, 0xa85032));
    parts.push(bakeBox(0.45, 0.05, slab.d - 3.6, slab.x + slab.w * 0.5 - 1.8, 0.148, slab.z, 0xa85032));
  }
}

export function pushFountain(parts, f) {
  const y = f.y || 0.12;
  parts.push(bakeCyl(2.05, 2.2, 0.24, 8, f.x, y + 0.12, f.z, 0xd8cdb8));
  parts.push(bakeCyl(1.75, 1.82, 0.58, 8, f.x, y + 0.48, f.z, 0xe4d5b7));
  parts.push(bakeCyl(1.52, 1.52, 0.08, 8, f.x, y + 0.68, f.z, 0x1ca8a2));
  if (f.variant === 0) {
    parts.push(bakeCyl(0.32, 0.44, 1.35, 8, f.x, y + 1.05, f.z, 0xd8cdb8));
    parts.push(bakeCyl(0.75, 0.55, 0.18, 8, f.x, y + 1.62, f.z, 0xe8d9bd));
    parts.push(bakeCyl(0.18, 0.22, 0.48, 6, f.x, y + 1.9, f.z, 0xd8cdb8));
  } else {
    parts.push(bakeBox(0.12, 1.65, 0.12, f.x - 1.05, y + 1.35, f.z, 0x2c3640));
    parts.push(bakeBox(0.12, 1.65, 0.12, f.x + 1.05, y + 1.35, f.z, 0x2c3640));
    parts.push(bakeBox(2.25, 0.14, 0.16, f.x, y + 2.15, f.z, 0x6b4931));
  }
}

export function pushCourtyardWall(parts, w) {
  const cx = (w.minX + w.maxX) * 0.5;
  const cz = (w.minZ + w.maxZ) * 0.5;
  const sx = w.maxX - w.minX;
  const sz = w.maxZ - w.minZ;
  const h = (w.maxY - w.minY) || 1.12;
  const y = w.minY || 0.12;
  parts.push(bakeBox(sx, h - 0.12, sz, cx, y + (h - 0.12) * 0.5, cz, 0xe4d1b0));
  parts.push(bakeBox(sx + 0.08, 0.14, sz + 0.08, cx, y + h - 0.05, cz, 0xd4c3a3));
}

export function pushPergolaPosts(parts, p) {
  const y = p.y || 0.12;
  const hw = p.w * 0.5 - 0.2;
  const hd = p.d * 0.5 - 0.2;
  const h = 2.65;
  for (const dx of [-hw, hw]) {
    for (const dz of [-hd, hd]) {
      parts.push(bakeBox(0.16, h, 0.16, p.x + dx, y + h * 0.5, p.z + dz, 0x6b4931));
    }
  }
}

export function pushPergola(parts, p) {
  pushPergolaPosts(parts, p);
  const y = p.y || 0.12;
  const hd = p.d * 0.5 - 0.2;
  const h = 2.65;
  parts.push(bakeBox(p.w, 0.14, 0.16, p.x, y + h, p.z - hd, 0x6b4931));
  parts.push(bakeBox(p.w, 0.14, 0.16, p.x, y + h, p.z + hd, 0x6b4931));
  for (let i = -1; i <= 1; i++) {
    parts.push(bakeBox(0.11, 0.1, p.d + 0.35, p.x + i * (p.w * 0.30), y + h + 0.11, p.z, 0x875c3c));
  }
}

export function pushBench(parts, b) {
  const y = b.y || 0.12;
  parts.push(bakeBox(1.62, 0.1, 0.52, b.x, y + 0.44, b.z, 0x6b4931, b.rotY));
  const cos = Math.cos(b.rotY);
  const sin = Math.sin(b.rotY);
  parts.push(bakeBox(1.62, 0.38, 0.08, b.x - sin * 0.22, y + 0.68, b.z - cos * 0.22, 0x6b4931, b.rotY));
  parts.push(bakeBox(0.1, 0.42, 0.46, b.x + cos * 0.66, y + 0.21, b.z - sin * 0.66, 0x26313d, b.rotY));
  parts.push(bakeBox(0.1, 0.42, 0.46, b.x - cos * 0.66, y + 0.21, b.z + sin * 0.66, 0x26313d, b.rotY));
}

export function pushTable(parts, t) {
  const y = t.y || 0.12;
  parts.push(bakeCyl(0.58, 0.58, 0.07, 10, t.x, y + 0.75, t.z, 0xf2e8d4));
  parts.push(bakeCyl(0.06, 0.24, 0.73, 6, t.x, y + 0.365, t.z, 0x26313d));
  const cos = Math.cos(t.rotY || 0);
  const sin = Math.sin(t.rotY || 0);
  for (const s of [-1, 1]) {
    parts.push(bakeBox(0.42, 0.44, 0.42, t.x + sin * s * 0.78, y + 0.22, t.z + cos * s * 0.78, 0x6b4931, t.rotY || 0));
  }
  if (t.umbrella) {
    parts.push(bakeCyl(0.035, 0.035, 2.35, 6, t.x, y + 1.2, t.z, 0x26313d));
    parts.push(bakeCone(1.38, 0.52, 8, t.x, y + 2.35, t.z, 0x2d5b7a));
  }
}

export function pushPlanter(parts, p) {
  const y = p.y || 0.12;
  parts.push(bakeBox(0.98, 0.48, 0.98, p.x, y + 0.24, p.z, 0xc39c74));
  parts.push(bakeBox(0.84, 0.06, 0.84, p.x, y + 0.49, p.z, 0x3b2f20));
}

export function pushPocketBed(parts, pb) {
  const y = pb.y || 0.12;
  const curbCol = pb.kind === 0 ? 0xcfc0a2 : pb.kind === 1 ? 0xc4b393 : 0xc7b698;
  const curbH = 0.25;
  const rimT = 0.24;
  parts.push(bakeBox(pb.w, curbH, rimT, pb.x, y + curbH * 0.5, pb.z - pb.d * 0.5 + rimT * 0.5, curbCol));
  parts.push(bakeBox(pb.w, curbH, rimT, pb.x, y + curbH * 0.5, pb.z + pb.d * 0.5 - rimT * 0.5, curbCol));
  parts.push(bakeBox(rimT, curbH, pb.d - rimT * 2, pb.x - pb.w * 0.5 + rimT * 0.5, y + curbH * 0.5, pb.z, curbCol));
  parts.push(bakeBox(rimT, curbH, pb.d - rimT * 2, pb.x + pb.w * 0.5 - rimT * 0.5, y + curbH * 0.5, pb.z, curbCol));
  parts.push(bakeBox(pb.w - rimT * 1.8, 0.18, pb.d - rimT * 1.8, pb.x, y + 0.09, pb.z, 0x3e3021));
}

export function pushParkingBay(parts, bay) {
  parts.push(bakeBox(bay.w, 0.03, bay.d, bay.x, 0.135, bay.z, 0x8f8778));
  const cos = Math.cos(bay.rotY || 0);
  const sin = Math.sin(bay.rotY || 0);
  parts.push(bakeBox(1.5, 0.12, 0.18, bay.x + sin * 1.9, 0.18, bay.z + cos * 1.9, 0xd8cdb8, bay.rotY || 0));
}

export function pushBin(parts, b) {
  const y = b.y || 0.12;
  parts.push(bakeCyl(0.24, 0.22, 0.78, 8, b.x, y + 0.39, b.z, 0x2d4d39));
  parts.push(bakeCyl(0.26, 0.26, 0.10, 8, b.x, y + 0.81, b.z, 0x252c32));
}

export function pushHydrant(parts, h) {
  const y = h.y || 0.12;
  parts.push(bakeCyl(0.14, 0.17, 0.62, 6, h.x, y + 0.31, h.z, 0xa83b2c));
  parts.push(bakeCyl(0.18, 0.18, 0.10, 6, h.x, y + 0.65, h.z, 0xc44838));
  parts.push(bakeBox(0.42, 0.12, 0.12, h.x, y + 0.44, h.z, 0xc8ced4));
}

export function pushSignPole(parts, sp) {
  const y = sp.y || 0.12;
  parts.push(bakeCyl(0.045, 0.055, 2.75, 6, sp.x, y + 1.375, sp.z, 0x26313d));
  const plaqueCol = sp.variant === 0 ? 0x184e73 : sp.variant === 1 ? 0xc85430 : 0x536b47;
  parts.push(bakeBox(0.68, 0.46, 0.08, sp.x, y + 2.52, sp.z, plaqueCol, sp.rotY || 0));
  parts.push(bakeBox(0.56, 0.34, 0.10, sp.x, y + 2.52, sp.z, 0xf2e8d4, sp.rotY || 0));
}

export function pushAwning(parts, a) {
  const cos = Math.cos(a.rotY || 0);
  const sin = Math.sin(a.rotY || 0);
  const raw = new THREE.BoxGeometry(a.width, 0.10, a.depth);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  g.rotateX(0.32);
  g.rotateY(a.rotY || 0);
  g.translate(a.x, a.y, a.z);
  paintVertexColor(g, a.color);
  parts.push(g);

  parts.push(bakeBox(a.width, 0.18, 0.08, a.x + sin * (a.depth * 0.46), a.y - 0.30, a.z + cos * (a.depth * 0.46), 0xf4ead5, a.rotY || 0));
}
