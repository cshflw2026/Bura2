import * as THREE from 'three';
import { bakeBox, bakeCyl } from './district-mesh-builders.js';
import { createAtlasQuadPart } from './facade-atlas-parts.js';

export function pushBalcony(parts, b, atlasParts = null) {
  const cos = Math.cos(b.rotY || 0);
  const sin = Math.sin(b.rotY || 0);
  // Limestone slab + supporting stone brackets underneath
  parts.push(bakeBox(b.width, 0.14, b.depth, b.x, b.y, b.z, 0xd8cdb8, b.rotY));
  for (const s of [-0.36, 0.36]) {
    parts.push(bakeBox(0.16, 0.28, b.depth * 0.72, b.x + cos * (s * b.width) - sin * (b.depth * 0.10), b.y - 0.18, b.z - sin * (s * b.width) - cos * (b.depth * 0.10), 0xc8bba2, b.rotY));
  }
  const railH = 0.88;
  const frontX = b.x + sin * (b.depth * 0.45);
  const frontZ = b.z + cos * (b.depth * 0.45);
  // Dark iron handrail & corner stanchions
  parts.push(bakeBox(b.width, 0.055, 0.055, frontX, b.y + railH, frontZ, 0x26313d, b.rotY));
  for (const s of [-1, 1]) {
    const sx = b.x + cos * (s * (b.width * 0.48));
    const sz = b.z - sin * (s * (b.width * 0.48));
    parts.push(bakeBox(0.055, 0.055, b.depth, sx, b.y + railH, sz, 0x26313d, b.rotY));
    parts.push(bakeBox(0.045, railH, 0.045, frontX + cos * (s * (b.width * 0.46)), b.y + railH * 0.5, frontZ - sin * (s * (b.width * 0.46)), 0x26313d, b.rotY));
  }
  if (atlasParts) {
    atlasParts.push(createAtlasQuadPart(b.width * 0.94, railH * 0.92, frontX, b.y + railH * 0.5, frontZ, 'balconyRail', 0xffffff, b.rotY));
    for (const s of [-1, 1]) {
      const sx = b.x + cos * (s * (b.width * 0.48));
      const sz = b.z - sin * (s * (b.width * 0.48));
      atlasParts.push(createAtlasQuadPart(b.depth * 0.92, railH * 0.92, sx, b.y + railH * 0.5, sz, 'balconyRail', 0xffffff, (b.rotY || 0) + s * Math.PI * 0.5));
    }
  }
  if (b.hasFlowerPot) {
    const fx = frontX + cos * (b.potOffset || 0);
    const fz = frontZ - sin * (b.potOffset || 0);
    parts.push(bakeBox(0.72, 0.22, 0.24, fx, b.y + railH + 0.03, fz, 0xc45030, b.rotY));
    parts.push(bakeBox(0.62, 0.16, 0.20, fx, b.y + railH + 0.19, fz, 0x4b743c, b.rotY));
    parts.push(bakeBox(0.54, 0.14, 0.16, fx, b.y + railH + 0.28, fz, 0xc74474, b.rotY));
  }
}

export function pushShutters(parts, s, atlasParts = null) {
  const cos = Math.cos(s.rotY || 0);
  const sin = Math.sin(s.rotY || 0);
  const halfGap = (s.gap || 0.95) * 0.5;
  if (atlasParts) {
    atlasParts.push(createAtlasQuadPart(0.84, 1.24, s.x, s.y, s.z, 'window', 0xffffff, s.rotY));
    for (const side of [-1, 1]) {
      const sx = s.x + cos * (side * (halfGap + 0.14));
      const sz = s.z - sin * (side * (halfGap + 0.14));
      atlasParts.push(createAtlasQuadPart(0.38, 1.24, sx, s.y, sz, 'shutter', s.color, s.rotY));
    }
  } else {
    parts.push(bakeBox(0.74, 1.18, 0.06, s.x, s.y, s.z, 0x233342, s.rotY));
    for (const side of [-1, 1]) {
      const sx = s.x + cos * (side * (halfGap + 0.14));
      const sz = s.z - sin * (side * (halfGap + 0.14));
      parts.push(bakeBox(0.36, 1.22, 0.09, sx, s.y, sz, s.color, s.rotY));
    }
  }
}

export function pushChimney(parts, c) {
  parts.push(bakeBox(0.62, c.h, 0.62, c.x, c.y + c.h * 0.5, c.z, 0xc45030));
  parts.push(bakeBox(0.76, 0.14, 0.76, c.x, c.y + c.h + 0.05, c.z, 0xd8cdb8));
  parts.push(bakeCyl(0.14, 0.16, 0.26, 6, c.x, c.y + c.h + 0.22, c.z, 0xa43e22));
}

export function pushRoofRidge(parts, r) {
  parts.push(bakeBox(0.38, 0.24, r.length, r.x, r.y, r.z, 0xc85430, r.rotY));
}

export function pushAcUnit(parts, a) {
  parts.push(bakeBox(0.68, 0.46, 0.30, a.x, a.y, a.z, 0xe8e2d4, a.rotY));
  parts.push(bakeCyl(0.16, 0.16, 0.04, 8, a.x, a.y, a.z, 0x4b5560, a.rotY));
}

export function createLaundryCordGeometry() {
  // Unit-length (Z in [-0.5, 0.5]) catenary rope with 4 segments sagging at Y = -1 at center
  const segs = 4;
  const positions = [];
  const halfW = 0.022;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const z0 = t0 - 0.5;
    const z1 = t1 - 0.5;
    const sag0 = -4 * t0 * (1 - t0);
    const sag1 = -4 * t1 * (1 - t1);
    positions.push(
      -halfW, sag0, z0,
       halfW, sag0, z0,
      -halfW, sag1, z1,
       halfW, sag0, z0,
       halfW, sag1, z1,
      -halfW, sag1, z1
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

export function createLaundryClothGeometry() {
  const geo = new THREE.PlaneGeometry(1, 1, 1, 2);
  return geo;
}

export function createLaundryMaterials() {
  const windUniforms = {
    uWindTime: { value: 0 },
    uWindAmp: { value: 1.0 },
  };
  const cordMat = new THREE.MeshStandardMaterial({
    color: 0x3b352f,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const clothMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  clothMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;
    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uWindAmp;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float pin = clamp(0.5 - position.y, 0.0, 1.0);
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3][0] * 0.71 + instanceMatrix[3][2] * 0.53;
        #else
          float phase = 0.0;
        #endif
        float wave = sin(uWindTime * 2.7 + phase + position.x * 2.8) * 0.16 * uWindAmp * pin;
        float flutter = cos(uWindTime * 4.6 + phase * 1.4 + position.y * 5.2) * 0.045 * uWindAmp * pin;
        transformed.z += wave + flutter;`
      );
  };
  clothMat.customProgramCacheKey = () => 'laundry-cloth-wind-v1';
  return { cordMat, clothMat, windUniforms };
}

export function applyFoliageWindShader(material, { minY = 0.25, amp = 0.032, freq = 1.65, uniformsRef, tag = 'foliage' }) {
  if (!material || material.userData?.windApplied) return material;
  material.userData = material.userData || {};
  material.userData.windApplied = true;
  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uWindTime = uniformsRef.uWindTime;
    shader.uniforms.uWindAmp = uniformsRef.uWindAmp;
    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uWindAmp;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float wPhase = instanceMatrix[3][0] * 0.43 + instanceMatrix[3][2] * 0.37;
        #else
          float wPhase = 0.0;
        #endif
        float wWeight = clamp((position.y - ${minY.toFixed(3)}) * 0.70, 0.0, 2.5);
        float wBend = sin(uWindTime * ${freq.toFixed(2)} + wPhase + position.y * 0.85) * ${amp.toFixed(4)} * uWindAmp * wWeight;
        float wCross = cos(uWindTime * ${(freq * 1.37).toFixed(2)} + wPhase * 1.25) * ${(amp * 0.55).toFixed(4)} * uWindAmp * wWeight;
        transformed.x += wBend;
        transformed.z += wCross;`
      );
  };
  material.customProgramCacheKey = () => `foliage-wind-${tag}-${minY.toFixed(2)}`;
  material.needsUpdate = true;
  return material;
}
