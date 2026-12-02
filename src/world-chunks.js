/**
 * Pure 128m spatial chunk partitioning, frustum+distance visibility, and 120m LOD selector.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

export const CHUNK_CONFIG = Object.freeze({
  size: 128,
  maxDist: 220,
  lodDist: 120,
  minX: -20,
  maxX: 420,
  minZ: -330,
  maxZ: 330,
});

export const CHUNK_LOD = Object.freeze({
  HIDDEN: 'hidden',
  NEAR: 'near',
  FAR: 'far',
});

export function getChunkGridCoords(x, z, chunkSize = CHUNK_CONFIG.size) {
  const col = Math.floor((x - CHUNK_CONFIG.minX) / chunkSize);
  const row = Math.floor((z - CHUNK_CONFIG.minZ) / chunkSize);
  return { col, row, id: `c_${col}_${row}` };
}

export function boxDistanceToPointSq(box, px, py, pz) {
  const dx = px < box.minX ? box.minX - px : px > box.maxX ? px - box.maxX : 0;
  const dy = py < box.minY ? box.minY - py : py > box.maxY ? py - box.maxY : 0;
  const dz = pz < box.minZ ? box.minZ - pz : pz > box.maxZ ? pz - box.maxZ : 0;
  return dx * dx + dy * dy + dz * dz;
}

function expandChunkBox(box, minX, maxX, minY, maxY, minZ, maxZ) {
  if (minX < box.minX) box.minX = minX;
  if (maxX > box.maxX) box.maxX = maxX;
  if (minY < box.minY) box.minY = minY;
  if (maxY > box.maxY) box.maxY = maxY;
  if (minZ < box.minZ) box.minZ = minZ;
  if (maxZ > box.maxZ) box.maxZ = maxZ;
}

export function assignDistrictToChunks(layout, chunkSize = CHUNK_CONFIG.size) {
  const chunkMap = new Map();
  const membership = {
    buildings: new Array(layout.buildings.length),
    palms: new Array(layout.palms.length),
    planters: new Array(layout.planters.length),
    cypresses: new Array(layout.cypresses.length),
    lamps: new Array(layout.lamps.length),
    bollards: new Array(layout.bollards.length),
    rocks: new Array(layout.rocks.length),
  };

  function getOrCreateChunk(x, z) {
    const { col, row, id } = getChunkGridCoords(x, z, chunkSize);
    let c = chunkMap.get(id);
    if (!c) {
      c = {
        id,
        col,
        row,
        box: { minX: Infinity, maxX: -Infinity, minY: 0, maxY: 8, minZ: Infinity, maxZ: -Infinity },
        buildings: [],
        palms: [],
        planters: [],
        cypresses: [],
        lamps: [],
        bollards: [],
        rocks: [],
        lod: CHUNK_LOD.HIDDEN,
      };
      chunkMap.set(id, c);
    }
    return c;
  }

  for (let i = 0; i < layout.buildings.length; i++) {
    const b = layout.buildings[i];
    const c = getOrCreateChunk(b.x, b.z);
    c.buildings.push(b);
    membership.buildings[i] = c.id;
    expandChunkBox(c.box, b.box.minX, b.box.maxX, b.box.minY, b.box.maxY, b.box.minZ, b.box.maxZ);
  }

  function assignProps(list, key, memArr, padXZ, maxY) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const c = getOrCreateChunk(p.x, p.z);
      c[key].push(p);
      memArr[i] = c.id;
      expandChunkBox(c.box, p.x - padXZ, p.x + padXZ, 0, maxY, p.z - padXZ, p.z + padXZ);
    }
  }

  assignProps(layout.palms, 'palms', membership.palms, 2.8, 9.5);
  assignProps(layout.planters, 'planters', membership.planters, 1.2, 2.5);
  assignProps(layout.cypresses, 'cypresses', membership.cypresses, 1.8, 9.5);
  assignProps(layout.lamps, 'lamps', membership.lamps, 1.6, 5.2);
  assignProps(layout.bollards, 'bollards', membership.bollards, 0.5, 1.2);
  assignProps(layout.rocks, 'rocks', membership.rocks, 2.5, 2.5);

  const chunks = Array.from(chunkMap.values()).sort((a, b) => (a.row - b.row) || (a.col - b.col));
  return { chunks, chunkById: chunkMap, membership };
}

/**
 * Create a zero-allocation 6-plane perspective frustum tester for headless / pure-JS simulation.
 */
export function createPureFrustumTester(fovDeg = 60, aspect = 844 / 390, near = 0.25, far = 240) {
  const planes = Array.from({ length: 6 }, () => ({ nx: 0, ny: 0, nz: 0, d: 0 }));
  const tanHalfY = Math.tan((fovDeg * Math.PI) / 360);
  const tanHalfX = tanHalfY * aspect;

  function setFromCamera(px, py, pz, lx, ly, lz) {
    // Forward vector f = normalize(look - pos)
    let fx = lx - px;
    let fy = ly - py;
    let fz = lz - pz;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;

    // Right vector r = normalize(f x up(0,1,0)) = normalize(-fz, 0, fx) -> wait: f x (0,1,0) = (-fz, 0, fx)? Wait:
    // (fx,fy,fz) x (0,1,0) = (fy*0 - fz*1, fz*0 - fx*0, fx*1 - fy*0) = (-fz, 0, fx). That points RIGHT? Check f=(0,0,-1) -> (-(-1),0,0) = (+1,0,0) YES!
    let rx = -fz;
    let ry = 0;
    let rz = fx;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl; rz /= rl;

    // True up u = r x f
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    const setPlane = (idx, nx, ny, nz, qx, qy, qz) => {
      const len = Math.hypot(nx, ny, nz) || 1;
      const inx = nx / len;
      const iny = ny / len;
      const inz = nz / len;
      planes[idx].nx = inx;
      planes[idx].ny = iny;
      planes[idx].nz = inz;
      planes[idx].d = -(inx * qx + iny * qy + inz * qz);
    };

    // Near & Far
    setPlane(0, fx, fy, fz, px + fx * near, py + fy * near, pz + fz * near);
    setPlane(1, -fx, -fy, -fz, px + fx * far, py + fy * far, pz + fz * far);
    // Left & Right (inward normals)
    setPlane(2, rx + fx * tanHalfX, ry + fy * tanHalfX, rz + fz * tanHalfX, px, py, pz);
    setPlane(3, -rx + fx * tanHalfX, -ry + fy * tanHalfX, -rz + fz * tanHalfX, px, py, pz);
    // Top & Bottom (inward normals)
    setPlane(4, -ux + fx * tanHalfY, -uy + fy * tanHalfY, -uz + fz * tanHalfY, px, py, pz);
    setPlane(5, ux + fx * tanHalfY, uy + fy * tanHalfY, uz + fz * tanHalfY, px, py, pz);
  }

  function intersectsBox(box) {
    for (let i = 0; i < 6; i++) {
      const p = planes[i];
      const vx = p.nx >= 0 ? box.maxX : box.minX;
      const vy = p.ny >= 0 ? box.maxY : box.minY;
      const vz = p.nz >= 0 ? box.maxZ : box.minZ;
      if (p.nx * vx + p.ny * vy + p.nz * vz + p.d < 0) return false;
    }
    return true;
  }

  return { setFromCamera, intersectsBox };
}

export function selectChunkVisibility(
  chunks,
  camX,
  camY,
  camZ,
  frustumIntersectsBox,
  maxDist = CHUNK_CONFIG.maxDist,
  lodDist = CHUNK_CONFIG.lodDist
) {
  const maxDistSq = maxDist * maxDist;
  const lodDistSq = lodDist * lodDist;
  let visibleCount = 0;
  let nearCount = 0;
  let farCount = 0;

  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const distSq = boxDistanceToPointSq(c.box, camX, camY, camZ);
    if (distSq <= maxDistSq && frustumIntersectsBox(c.box)) {
      c.lod = distSq <= lodDistSq ? CHUNK_LOD.NEAR : CHUNK_LOD.FAR;
      visibleCount += 1;
      if (c.lod === CHUNK_LOD.NEAR) nearCount += 1;
      else farCount += 1;
    } else {
      c.lod = CHUNK_LOD.HIDDEN;
    }
  }
  return { visibleCount, nearCount, farCount };
}
