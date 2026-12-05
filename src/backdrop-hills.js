import * as THREE from 'three';

function hash2D(ix, iz, seed) {
  let n = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = (n ^ (n >>> 16)) >>> 0;
  return n / 4294967295;
}

function valueNoise2D(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbmRidge(x, z, seed) {
  let sum = 0;
  let amp = 0.58;
  let freq = 1.0;
  for (let o = 0; o < 4; o++) {
    const n = valueNoise2D(x * freq, z * freq, seed + o * 97);
    const r = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += r * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}

function createTerracedHillTexture(maxAniso = 4) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#9aa08d';
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal agricultural olive-terrace dry-stone bands & scrub speckles
  for (let y = 0; y < size; y += 16) {
    ctx.fillStyle = (y / 16) % 2 === 0 ? 'rgba(214, 206, 184, 0.28)' : 'rgba(92, 108, 72, 0.24)';
    ctx.fillRect(0, y, size, 12);
    ctx.fillStyle = 'rgba(72, 66, 54, 0.22)';
    ctx.fillRect(0, y + 12, size, 3);
  }
  for (let i = 0; i < 1800; i++) {
    const x = Math.floor(hash2D(i, 7, 511) * size);
    const y = Math.floor(hash2D(i, 19, 511) * size);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(84, 102, 64, 0.28)' : 'rgba(202, 194, 174, 0.22)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 3);
  tex.anisotropy = maxAniso;
  return tex;
}

function buildRidgeMeshGeometry(spec) {
  const {
    cx, cz, widthX, depthZ, baseY, peakH, segX, segZ, seed,
    ridgeAxis, hazeBlend, lowHex, highHex, fogHex,
  } = spec;

  const geo = new THREE.PlaneGeometry(widthX, depthZ, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const cols = new Float32Array(pos.count * 3);
  const lowC = new THREE.Color(lowHex);
  const highC = new THREE.Color(highHex);
  const fogC = new THREE.Color(fogHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const nx = lx / (widthX * 0.5);
    const nz = lz / (depthZ * 0.5);

    const along = ridgeAxis === 'z' ? nz : nx;
    const across = ridgeAxis === 'z' ? nx : nz;
    const envelopeAcross = Math.max(0, 1.0 - across * across);
    const envelopeEnds = Math.max(0, 1.0 - Math.pow(Math.abs(along), 3.4));
    const crestSkew = 0.68 + 0.32 * Math.sin(along * Math.PI * 1.65 + seed * 0.2);
    const nVal = fbmRidge((lx + cx) * 0.011, (lz + cz) * 0.011, seed);
    const terr = Math.floor(nVal * 6) / 6;
    const hRatio = envelopeAcross * envelopeEnds * crestSkew * (0.45 + 0.55 * (nVal * 0.72 + terr * 0.28));
    const y = baseY + Math.max(0, hRatio) * peakH - (1.0 - envelopeAcross * envelopeEnds) * 2.2;

    pos.setXYZ(i, lx + cx, y, lz + cz);
    uv.setXY(i, (lx + cx) * 0.025, y * 0.06);

    const elevT = Math.max(0, Math.min(1, hRatio * 1.15));
    tmp.copy(lowC).lerp(highC, elevT).lerp(fogC, hazeBlend);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildBackdropRidgeHills(scene, maxAniso = 4, fogHex = 0xe4d5bc) {
  const terraceTex = createTerracedHillTexture(maxAniso);

  const nearMat = new THREE.MeshStandardMaterial({
    map: terraceTex,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
  });
  const midMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
  });

  // Layer 1: Near eastern olive/limestone ridge + northern harbor headland
  const nearEast = buildRidgeMeshGeometry({
    cx: 486, cz: 0, widthX: 118, depthZ: 740, baseY: -1.5, peakH: 38,
    segX: 16, segZ: 44, seed: 103, ridgeAxis: 'z', hazeBlend: 0.08,
    lowHex: 0x627351, highHex: 0xa8a18e, fogHex,
  });
  const nearHeadland = buildRidgeMeshGeometry({
    cx: -118, cz: -365, widthX: 280, depthZ: 115, baseY: -1.5, peakH: 34,
    segX: 28, segZ: 14, seed: 211, ridgeAxis: 'x', hazeBlend: 0.14,
    lowHex: 0x6f7c6b, highHex: 0xb7b09d, fogHex,
  });

  const nearEastMesh = new THREE.Mesh(nearEast, nearMat);
  const nearHeadMesh = new THREE.Mesh(nearHeadland, nearMat);
  nearEastMesh.castShadow = false;
  nearEastMesh.receiveShadow = false;
  nearHeadMesh.castShadow = false;
  nearHeadMesh.receiveShadow = false;
  scene.add(nearEastMesh, nearHeadMesh);

  // Layer 2 & 3: Atmospheric mid & distant Adriatic limestone mountain silhouettes
  const farEast = buildRidgeMeshGeometry({
    cx: 615, cz: -10, widthX: 185, depthZ: 960, baseY: -1.5, peakH: 84,
    segX: 18, segZ: 48, seed: 409, ridgeAxis: 'z', hazeBlend: 0.48,
    lowHex: 0x79847b, highHex: 0xb6b2a6, fogHex,
  });
  const farNorth = buildRidgeMeshGeometry({
    cx: 130, cz: -465, widthX: 820, depthZ: 170, baseY: -1.5, peakH: 92,
    segX: 46, segZ: 14, seed: 523, ridgeAxis: 'x', hazeBlend: 0.56,
    lowHex: 0x7e8886, highHex: 0xc2beb3, fogHex,
  });
  const midMeshEast = new THREE.Mesh(farEast, midMat);
  const farMeshNorth = new THREE.Mesh(farNorth, midMat);
  midMeshEast.castShadow = false;
  midMeshEast.receiveShadow = false;
  farMeshNorth.castShadow = false;
  farMeshNorth.receiveShadow = false;
  scene.add(midMeshEast, farMeshNorth);

  return { nearMat, midMat };
}
