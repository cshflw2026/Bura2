import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createAsphaltTextures,
  createPromenadeTextures,
  createSeawallTexture,
} from './textures.js';
import {
  CURB_WIDTH_M,
  CURB_TOP_Y,
  generateDistrictCurbs,
} from './road-curbs.js';

function createCleanAsphaltMaterial(maxAniso) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#47494d';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 650; i++) {
    const x = (i * 53) % size;
    const y = (i * 97) % size;
    const shade = i % 3 === 0 ? 78 : i % 3 === 1 ? 62 : 70;
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 4);
  map.anisotropy = maxAniso;
  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.84,
    metalness: 0.04,
  });
}

function buildPlanarBoxGeometry(minX, maxX, bottomY, topY, minZ, maxZ, uvScale = 0.22) {
  const w = maxX - minX;
  const h = topY - bottomY;
  const d = maxZ - minZ;
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate((minX + maxX) * 0.5, (bottomY + topY) * 0.5, (minZ + maxZ) * 0.5);

  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.5) {
      uv.setXY(i, pos.getX(i) * uvScale, pos.getZ(i) * uvScale);
    } else if (nx > 0.5) {
      uv.setXY(i, pos.getZ(i) * uvScale, pos.getY(i) * uvScale);
    } else {
      uv.setXY(i, pos.getX(i) * uvScale, pos.getY(i) * uvScale);
    }
  }
  return geo;
}

export function buildDistrictRoadGeometry(scene, graph, maxAniso) {
  const asphaltTex = createAsphaltTextures(maxAniso);
  asphaltTex.map.repeat.set(1, 1);
  asphaltTex.bumpMap.repeat.set(1, 1);
  const promTex = createPromenadeTextures(maxAniso, 2, 160);
  const sidewalkTex = createPromenadeTextures(maxAniso, 1, 1);
  const seawallTex = createSeawallTexture(maxAniso);
  seawallTex.repeat.set(140, 1);

  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTex.map,
    bumpMap: asphaltTex.bumpMap,
    bumpScale: 0.03,
    roughness: 0.84,
    metalness: 0.04,
  });
  const intersectionMat = createCleanAsphaltMaterial(maxAniso);

  // 1. Undirected road segments with tiled dashed lane lines (merged into 1 draw call)
  const segGeos = [];
  for (let i = 0; i < graph.undirectedSegments.length; i++) {
    const seg = graph.undirectedSegments[i];
    const a = graph.nodeById.get(seg.a);
    const b = graph.nodeById.get(seg.b);
    const width = seg.roadHalfWidth * 2;
    const isZ = seg.axis === 'z';
    const trimA = isZ ? a.halfD : a.halfW;
    const trimB = isZ ? b.halfD : b.halfW;
    const len = Math.max(2, seg.length - trimA - trimB);

    const g = new THREE.PlaneGeometry(width, len);
    g.rotateX(-Math.PI / 2);
    const repeatLen = Math.max(1, len / 12);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      uv.setY(k, uv.getY(k) * repeatLen);
    }
    if (!isZ) {
      g.rotateY(Math.PI / 2);
    }
    const dirSign = isZ ? (b.z > a.z ? 1 : -1) : (b.x > a.x ? 1 : -1);
    const startOffset = isZ ? a.z + dirSign * trimA : a.x + dirSign * trimA;
    const mid = startOffset + dirSign * (len * 0.5);
    g.translate(isZ ? a.x : mid, 0.0, isZ ? mid : a.z);
    segGeos.push(g);
  }
  const mergedRoadsGeo = mergeGeometries(segGeos, false);
  for (let i = 0; i < segGeos.length; i++) segGeos[i].dispose();
  const roadMesh = new THREE.Mesh(mergedRoadsGeo, roadMat);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // 2. Clean asphalt intersection squares (1 merged mesh)
  const intGeos = [];
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i];
    const g = new THREE.PlaneGeometry(n.halfW * 2, n.halfD * 2);
    g.rotateX(-Math.PI / 2);
    g.translate(n.x, 0.002, n.z);
    intGeos.push(g);
  }
  const mergedIntGeo = mergeGeometries(intGeos, false);
  for (let i = 0; i < intGeos.length; i++) intGeos[i].dispose();
  const intMesh = new THREE.Mesh(mergedIntGeo, intersectionMat);
  intMesh.receiveShadow = true;
  scene.add(intMesh);

  // 3. Zebra crosswalk stripes at every intersection approach (1 InstancedMesh draw call)
  const stripes = [];
  for (let i = 0; i < graph.crosswalks.length; i++) {
    const cw = graph.crosswalks[i];
    const count = cw.width > 8 ? 6 : 5;
    const step = (cw.width - 1.2) / count;
    const start = -((count - 1) * step) * 0.5;
    for (let s = 0; s < count; s++) {
      stripes.push({
        x: cw.axis === 'x' ? cw.x + start + s * step : cw.x,
        z: cw.axis === 'z' ? cw.z + start + s * step : cw.z,
        rotY: cw.axis === 'x' ? 0 : Math.PI / 2,
      });
    }
  }
  const stripeGeo = new THREE.PlaneGeometry(0.55, 2.35);
  stripeGeo.rotateX(-Math.PI / 2);
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xeae1cf,
    roughness: 0.78,
    metalness: 0.02,
  });
  const crosswalkMesh = new THREE.InstancedMesh(stripeGeo, stripeMat, stripes.length);
  crosswalkMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < stripes.length; i++) {
    dummy.position.set(stripes[i].x, 0.009, stripes[i].z);
    dummy.rotation.set(0, stripes[i].rotY, 0);
    dummy.updateMatrix();
    crosswalkMesh.setMatrixAt(i, dummy.matrix);
  }
  crosswalkMesh.instanceMatrix.needsUpdate = true;
  crosswalkMesh.computeBoundingSphere();
  scene.add(crosswalkMesh);

  // 4. Waterfront 640m promenade & seawall
  const promLength = graph.bounds.maxZ - graph.bounds.minZ;
  const promWidth = graph.bounds.promenadeMaxX - graph.bounds.promenadeMinX;
  const promMesh = new THREE.Mesh(
    new THREE.BoxGeometry(promWidth, 0.72, promLength),
    new THREE.MeshStandardMaterial({
      map: promTex.map,
      bumpMap: promTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.78,
      metalness: 0.02,
    })
  );
  promMesh.position.set(
    (graph.bounds.promenadeMinX + graph.bounds.promenadeMaxX) * 0.5,
    -0.24,
    0
  );
  promMesh.receiveShadow = true;
  scene.add(promMesh);

  const seawallFace = new THREE.Mesh(
    new THREE.PlaneGeometry(promLength, 1.4),
    new THREE.MeshStandardMaterial({
      map: seawallTex,
      roughness: 0.88,
      metalness: 0.02,
    })
  );
  seawallFace.rotation.y = -Math.PI / 2;
  seawallFace.position.set(graph.bounds.seaEdgeX - 0.01, -0.58, 0);
  scene.add(seawallFace);

  // 5. Merged city block base & sidewalk slabs (1 draw call for all 12 blocks + perimeter)
  const blockGeos = [];
  for (let i = 0; i < graph.blocks.length; i++) {
    const b = graph.blocks[i];
    blockGeos.push(buildPlanarBoxGeometry(b.minX, b.maxX, -0.60, 0.12, b.minZ, b.maxZ, 0.18));
  }
  const eastSideMax = graph.streetXs[graph.streetXs.length - 1] + graph.bounds.inlandHalfW + graph.bounds.sidewalkWidth;
  const zMinRoad = graph.crossZs[0] - graph.bounds.inlandHalfW;
  const zMaxRoad = graph.crossZs[graph.crossZs.length - 1] + graph.bounds.inlandHalfW;
  blockGeos.push(
    buildPlanarBoxGeometry(graph.bounds.promenadeMaxX, eastSideMax, -0.60, 0.12, graph.bounds.minZ, zMinRoad, 0.18),
    buildPlanarBoxGeometry(graph.bounds.promenadeMaxX, eastSideMax, -0.60, 0.12, zMaxRoad, graph.bounds.maxZ, 0.18)
  );
  const mergedBlocksGeo = mergeGeometries(blockGeos, false);
  for (let i = 0; i < blockGeos.length; i++) blockGeos[i].dispose();
  const blockMesh = new THREE.Mesh(
    mergedBlocksGeo,
    new THREE.MeshStandardMaterial({
      map: sidewalkTex.map,
      bumpMap: sidewalkTex.bumpMap,
      bumpScale: 0.02,
      roughness: 0.82,
      metalness: 0.02,
    })
  );
  blockMesh.receiveShadow = true;
  scene.add(blockMesh);

  // 6. Beveled Dalmatian limestone curbs & 1.5 m rounded corner fillets (1 merged draw call)
  const curbs = generateDistrictCurbs(graph);
  const curbParts = [];
  for (let i = 0; i < curbs.strips.length; i++) {
    const s = curbs.strips[i];
    const len = Math.max(0.2, Math.hypot(s.x2 - s.x1, s.z2 - s.z1));
    const w = s.axis === 'z' ? CURB_WIDTH_M : len;
    const d = s.axis === 'z' ? len : CURB_WIDTH_M;
    const raw = new THREE.BoxGeometry(w, CURB_TOP_Y, d);
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    g.translate((s.x1 + s.x2) * 0.5, CURB_TOP_Y * 0.5, (s.z1 + s.z2) * 0.5);
    g.deleteAttribute('uv');
    curbParts.push(g);
  }
  const segsPerFillet = 5;
  for (let i = 0; i < curbs.fillets.length; i++) {
    const f = curbs.fillets[i];
    for (let k = 0; k < segsPerFillet; k++) {
      const a0 = f.startAng + ((f.endAng - f.startAng) * k) / segsPerFillet;
      const a1 = f.startAng + ((f.endAng - f.startAng) * (k + 1)) / segsPerFillet;
      const am = (a0 + a1) * 0.5;
      const rMid = f.radius - CURB_WIDTH_M * 0.5;
      const segLen = Math.max(0.25, 2 * rMid * Math.sin((a1 - a0) * 0.5) + 0.04);
      const raw = new THREE.BoxGeometry(segLen, CURB_TOP_Y, CURB_WIDTH_M);
      const g = raw.index ? raw.toNonIndexed() : raw;
      if (g !== raw) raw.dispose();
      g.rotateY(-am + Math.PI * 0.5);
      g.translate(f.cx + Math.cos(am) * rMid, CURB_TOP_Y * 0.5, f.cz + Math.sin(am) * rMid);
      g.deleteAttribute('uv');
      curbParts.push(g);
    }
  }
  if (curbParts.length > 0) {
    const mergedCurbs = mergeGeometries(curbParts, false);
    for (let i = 0; i < curbParts.length; i++) curbParts[i].dispose();
    if (mergedCurbs) {
      const curbMesh = new THREE.Mesh(
        mergedCurbs,
        new THREE.MeshStandardMaterial({ color: 0xc9bca4, roughness: 0.84, metalness: 0.02 })
      );
      curbMesh.receiveShadow = true;
      curbMesh.castShadow = false;
      scene.add(curbMesh);
    }
  }

  return { seawallTex };
}
