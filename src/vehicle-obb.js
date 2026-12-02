/**
 * Pure 2D OBB SAT contact detection, circle-vs-OBB minimum translation pushout,
 * and zero-allocation uniform-grid broadphase for up to 64 vehicles.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

const CELL_SIZE = 6.0;
const HASH_BUCKETS = 256;
const HASH_MASK = HASH_BUCKETS - 1;
const MAX_VEHICLES = 64;
const MAX_ENTRIES = MAX_VEHICLES * 4;
const MAX_PAIRS = 512;

export function testVehicleOBB(ax, az, aH, aHW, aHL, bx, bz, bH, bHW, bHL, out) {
  const aFx = Math.sin(aH);
  const aFz = Math.cos(aH);
  const aRx = aFz;
  const aRz = -aFx;

  const bFx = Math.sin(bH);
  const bFz = Math.cos(bH);
  const bRx = bFz;
  const bRz = -bFx;

  const dx = ax - bx;
  const dz = az - bz;

  let minDepth = Infinity;
  let bestNx = aRx;
  let bestNz = aRz;

  // Axis 0: A forward
  let ra = aHL;
  let rb = Math.abs(bFx * aFx + bFz * aFz) * bHL + Math.abs(bRx * aFx + bRz * aFz) * bHW;
  let dist = Math.abs(dx * aFx + dz * aFz);
  let pen = ra + rb - dist;
  if (pen <= 0) { out.hit = false; out.depth = 0; return false; }
  if (pen < minDepth) { minDepth = pen; bestNx = aFx; bestNz = aFz; }

  // Axis 1: A right
  ra = aHW;
  rb = Math.abs(bFx * aRx + bFz * aRz) * bHL + Math.abs(bRx * aRx + bRz * aRz) * bHW;
  dist = Math.abs(dx * aRx + dz * aRz);
  pen = ra + rb - dist;
  if (pen <= 0) { out.hit = false; out.depth = 0; return false; }
  if (pen < minDepth) { minDepth = pen; bestNx = aRx; bestNz = aRz; }

  // Axis 2: B forward
  ra = Math.abs(aFx * bFx + aFz * bFz) * aHL + Math.abs(aRx * bFx + aRz * bFz) * aHW;
  rb = bHL;
  dist = Math.abs(dx * bFx + dz * bFz);
  pen = ra + rb - dist;
  if (pen <= 0) { out.hit = false; out.depth = 0; return false; }
  if (pen < minDepth) { minDepth = pen; bestNx = bFx; bestNz = bFz; }

  // Axis 3: B right
  ra = Math.abs(aFx * bRx + aFz * bRz) * aHL + Math.abs(aRx * bRx + aRz * bRz) * aHW;
  rb = bHW;
  dist = Math.abs(dx * bRx + dz * bRz);
  pen = ra + rb - dist;
  if (pen <= 0) { out.hit = false; out.depth = 0; return false; }
  if (pen < minDepth) { minDepth = pen; bestNx = bRx; bestNz = bRz; }

  if (dx * bestNx + dz * bestNz < 0) {
    bestNx = -bestNx;
    bestNz = -bestNz;
  }

  out.hit = true;
  out.nx = bestNx;
  out.nz = bestNz;
  out.depth = minDepth;
  return true;
}

export function isPointInVehicleOBB(px, pz, cx, cz, cHeading, halfW, halfL, margin = 0) {
  const dx = px - cx;
  const dz = pz - cz;
  const sinH = Math.sin(cHeading);
  const cosH = Math.cos(cHeading);
  const lx = dx * cosH - dz * sinH;
  const lz = dx * sinH + dz * cosH;
  return Math.abs(lx) < halfW + margin && Math.abs(lz) < halfL + margin;
}

export function pushCircleOutOfOBB(actor, radius, cx, cz, cHeading, halfW, halfL) {
  const dx = actor.x - cx;
  const dz = actor.z - cz;
  const sinH = Math.sin(cHeading);
  const cosH = Math.cos(cHeading);

  // Transform into car's local XZ (right = (cosH, -sinH), fwd = (sinH, cosH))
  const lx = dx * cosH - dz * sinH;
  const lz = dx * sinH + dz * cosH;

  const clx = lx < -halfW ? -halfW : lx > halfW ? halfW : lx;
  const clz = lz < -halfL ? -halfL : lz > halfL ? halfL : lz;
  const dlx = lx - clx;
  const dlz = lz - clz;
  const dSq = dlx * dlx + dlz * dlz;
  if (dSq >= radius * radius) return false;

  let plx = 0;
  let plz = 0;
  if (dSq > 1e-8) {
    const d = Math.sqrt(dSq);
    const push = radius - d;
    plx = (dlx / d) * push;
    plz = (dlz / d) * push;
  } else {
    const pLeft = halfW + lx;
    const pRight = halfW - lx;
    const pBack = halfL + lz;
    const pFront = halfL - lz;
    if (pLeft <= pRight && pLeft <= pBack && pLeft <= pFront) {
      plx = -(pLeft + radius);
    } else if (pRight <= pBack && pRight <= pFront) {
      plx = pRight + radius;
    } else if (pBack <= pFront) {
      plz = -(pBack + radius);
    } else {
      plz = pFront + radius;
    }
  }

  actor.x += cosH * plx + sinH * plz;
  actor.z += -sinH * plx + cosH * plz;
  actor.colliding = true;
  return true;
}

export function createVehicleBroadphase() {
  return {
    stamp: 1,
    pairStamp: 1,
    cellHead: new Int16Array(HASH_BUCKETS),
    cellStamp: new Int32Array(HASH_BUCKETS),
    entryVeh: new Int16Array(MAX_ENTRIES),
    entryNext: new Int16Array(MAX_ENTRIES),
    pairSeen: new Int32Array(MAX_VEHICLES * MAX_VEHICLES),
    pairsA: new Int16Array(MAX_PAIRS),
    pairsB: new Int16Array(MAX_PAIRS),
    pairCount: 0,
  };
}

function hashCell(cx, cz) {
  return ((cx * 73856093) ^ (cz * 19349663)) & HASH_MASK;
}

export function collectBroadphasePairs(bp, vehicles, count) {
  const n = count > MAX_VEHICLES ? MAX_VEHICLES : count;
  bp.stamp += 1;
  bp.pairStamp += 1;
  if (bp.stamp >= 0x7fffffff) {
    bp.stamp = 1;
    bp.cellStamp.fill(0);
  }
  if (bp.pairStamp >= 0x7fffffff) {
    bp.pairStamp = 1;
    bp.pairSeen.fill(0);
  }
  bp.pairCount = 0;
  let entryCount = 0;
  const invCell = 1.0 / CELL_SIZE;

  for (let i = 0; i < n; i++) {
    const v = vehicles[i];
    const h = v.handling;
    const sinH = Math.abs(Math.sin(v.ref.heading));
    const cosH = Math.abs(Math.cos(v.ref.heading));
    const extX = cosH * h.halfW + sinH * h.halfL + 0.35;
    const extZ = sinH * h.halfW + cosH * h.halfL + 0.35;

    const minCx = Math.floor((v.ref.x - extX) * invCell);
    const maxCx = Math.floor((v.ref.x + extX) * invCell);
    const minCz = Math.floor((v.ref.z - extZ) * invCell);
    const maxCz = Math.floor((v.ref.z + extZ) * invCell);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const b = hashCell(cx, cz);
        let head = bp.cellStamp[b] === bp.stamp ? bp.cellHead[b] : -1;
        let cur = head;
        while (cur !== -1) {
          const j = bp.entryVeh[cur];
          if (j !== i) {
            const lo = j < i ? j : i;
            const hi = j < i ? i : j;
            const pIdx = lo * MAX_VEHICLES + hi;
            if (bp.pairSeen[pIdx] !== bp.pairStamp) {
              bp.pairSeen[pIdx] = bp.pairStamp;
              if (bp.pairCount < MAX_PAIRS) {
                bp.pairsA[bp.pairCount] = lo;
                bp.pairsB[bp.pairCount] = hi;
                bp.pairCount += 1;
              }
            }
          }
          cur = bp.entryNext[cur];
        }
        if (entryCount < MAX_ENTRIES) {
          bp.entryVeh[entryCount] = i;
          bp.entryNext[entryCount] = head;
          bp.cellHead[b] = entryCount;
          bp.cellStamp[b] = bp.stamp;
          entryCount += 1;
        }
      }
    }
  }
  return bp.pairCount;
}
