/**
 * Pure deterministic coastal district road graph (~640m x 420m).
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { SAVE_SEED, createSeededRng } from './rng.js';

export const DISTRICT_BOUNDS = Object.freeze({
  minX: -10.2,
  maxX: 409.8,
  minZ: -320.0,
  maxZ: 320.0,
  seaEdgeX: -10.2,
  promenadeMinX: -10.2,
  promenadeMaxX: -4.6,
  sidewalkWidth: 4.0,
  waterfrontHalfW: 4.6,
  inlandHalfW: 3.5,
  waterfrontLaneOffset: 2.15,
  inlandLaneOffset: 1.75,
});

export const STREET_XS = Object.freeze([0.0, 195.0, 390.0]);
export const CROSS_ZS = Object.freeze([-310.0, -200.0, 0.0, 200.0, 310.0]);

function makeNodeId(col, row) {
  return `n_${col}_${row}`;
}

function makeEdgeId(fromId, toId) {
  return `${fromId}->${toId}`;
}

function addBoxPoly(list, minX, maxX, minZ, maxZ, kind, y = 0) {
  if (maxX <= minX || maxZ <= minZ) return;
  list.push({ minX, maxX, minZ, maxZ, kind, y });
}

export function isPointInPolyList(x, z, polys, margin = 0) {
  for (let i = 0; i < polys.length; i++) {
    const p = polys[i];
    if (
      x >= p.minX + margin &&
      x <= p.maxX - margin &&
      z >= p.minZ + margin &&
      z <= p.maxZ - margin
    ) {
      return true;
    }
  }
  return false;
}

export function clampPointToPolyList(point, polys, margin = 0) {
  if (isPointInPolyList(point.x, point.z, polys, margin)) {
    return false;
  }
  let bestDistSq = Infinity;
  let bestX = point.x;
  let bestZ = point.z;
  for (let i = 0; i < polys.length; i++) {
    const p = polys[i];
    const loX = p.minX + margin;
    const hiX = p.maxX - margin;
    const loZ = p.minZ + margin;
    const hiZ = p.maxZ - margin;
    if (loX > hiX || loZ > hiZ) continue;
    const cx = point.x < loX ? loX : point.x > hiX ? hiX : point.x;
    const cz = point.z < loZ ? loZ : point.z > hiZ ? hiZ : point.z;
    const dx = point.x - cx;
    const dz = point.z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = cx;
      bestZ = cz;
    }
  }
  point.x = bestX;
  point.z = bestZ;
  return true;
}

export function createRoadGraph(seed = SAVE_SEED) {
  const rng = createSeededRng((seed ^ 0x4b1d2e3f) >>> 0);
  const nodes = [];
  const nodeById = new Map();
  const edges = [];
  const edgeById = new Map();
  const undirectedSegments = [];
  const drivablePolys = [];
  const walkablePolys = [];
  const crosswalks = [];
  const blocks = [];

  const nCols = STREET_XS.length;
  const nRows = CROSS_ZS.length;

  // 1. Create grid intersection/corner nodes
  for (let c = 0; c < nCols; c++) {
    for (let r = 0; r < nRows; r++) {
      const halfW = c === 0 ? DISTRICT_BOUNDS.waterfrontHalfW : DISTRICT_BOUNDS.inlandHalfW;
      const halfD = DISTRICT_BOUNDS.inlandHalfW;
      const node = {
        id: makeNodeId(c, r),
        col: c,
        row: r,
        x: STREET_XS[c],
        z: CROSS_ZS[r],
        halfW,
        halfD,
        isWaterfront: c === 0,
        outEdgeIds: [],
        inEdgeIds: [],
        neighbors: [],
        degree: 0,
        intersectionRadius: Math.max(halfW, halfD) + 1.2,
      };
      nodes.push(node);
      nodeById.set(node.id, node);
    }
  }

  function addRoadPair(a, b, axis) {
    const isWaterfront = axis === 'z' && a.col === 0;
    const roadHalfWidth = isWaterfront ? DISTRICT_BOUNDS.waterfrontHalfW : DISTRICT_BOUNDS.inlandHalfW;
    const laneOffset = isWaterfront ? DISTRICT_BOUNDS.waterfrontLaneOffset : DISTRICT_BOUNDS.inlandLaneOffset;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    undirectedSegments.push({
      id: `${a.id}--${b.id}`,
      a: a.id,
      b: b.id,
      axis,
      roadHalfWidth,
      laneOffset,
      length,
      isWaterfront,
    });

    const pairs = [
      [a, b],
      [b, a],
    ];
    for (let k = 0; k < 2; k++) {
      const from = pairs[k][0];
      const to = pairs[k][1];
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const fx = dx / length;
      const fz = dz / length;
      const dir = axis === 'z' ? (dz >= 0 ? 1 : -1) : (dx >= 0 ? 1 : -1);
      // Matches existing waterfront convention: forward (0,-1) -> x = -laneOffset; (0,+1) -> x = +laneOffset
      const offX = fz * laneOffset;
      const offZ = -fx * laneOffset;
      const enterTrim = axis === 'z' ? from.halfD + 0.4 : from.halfW + 0.4;
      const exitTrim = axis === 'z' ? to.halfD + 0.4 : to.halfW + 0.4;

      const edge = {
        id: makeEdgeId(from.id, to.id),
        from: from.id,
        to: to.id,
        axis,
        dir,
        fx,
        fz,
        heading: Math.atan2(fx, fz),
        length,
        travelLength: Math.max(1.0, length - enterTrim - exitTrim),
        roadHalfWidth,
        laneOffset,
        isWaterfront,
        centerX: from.x + offX,
        centerZ: from.z + offZ,
        startX: from.x + fx * enterTrim + offX,
        startZ: from.z + fz * enterTrim + offZ,
        endX: to.x - fx * exitTrim + offX,
        endZ: to.z - fz * exitTrim + offZ,
      };
      edges.push(edge);
      edgeById.set(edge.id, edge);
      from.outEdgeIds.push(edge.id);
      to.inEdgeIds.push(edge.id);
    }

    a.neighbors.push(b.id);
    b.neighbors.push(a.id);
    a.degree += 1;
    b.degree += 1;
  }

  for (let c = 0; c < nCols; c++) {
    for (let r = 0; r < nRows; r++) {
      const cur = nodeById.get(makeNodeId(c, r));
      if (r + 1 < nRows) addRoadPair(cur, nodeById.get(makeNodeId(c, r + 1)), 'z');
      if (c + 1 < nCols) addRoadPair(cur, nodeById.get(makeNodeId(c + 1, r)), 'x');
    }
  }

  // 2. Drivable polygons (3 N-S road corridors + 5 E-W cross streets)
  const zMinRoad = CROSS_ZS[0] - DISTRICT_BOUNDS.inlandHalfW;
  const zMaxRoad = CROSS_ZS[nRows - 1] + DISTRICT_BOUNDS.inlandHalfW;
  for (let c = 0; c < nCols; c++) {
    const hw = c === 0 ? DISTRICT_BOUNDS.waterfrontHalfW : DISTRICT_BOUNDS.inlandHalfW;
    addBoxPoly(drivablePolys, STREET_XS[c] - hw, STREET_XS[c] + hw, zMinRoad, zMaxRoad, 'road_ns', 0);
  }
  const xMinRoad = STREET_XS[0] - DISTRICT_BOUNDS.waterfrontHalfW;
  const xMaxRoad = STREET_XS[nCols - 1] + DISTRICT_BOUNDS.inlandHalfW;
  for (let r = 0; r < nRows; r++) {
    const hd = DISTRICT_BOUNDS.inlandHalfW;
    addBoxPoly(drivablePolys, xMinRoad, xMaxRoad, CROSS_ZS[r] - hd, CROSS_ZS[r] + hd, 'road_ew', 0);
  }

  // 3. Walkable polygons: full 640m seaside promenade + sidewalks framing every block
  addBoxPoly(
    walkablePolys,
    DISTRICT_BOUNDS.promenadeMinX,
    DISTRICT_BOUNDS.promenadeMaxX,
    DISTRICT_BOUNDS.minZ,
    DISTRICT_BOUNDS.maxZ,
    'promenade',
    0.12
  );

  const sw = DISTRICT_BOUNDS.sidewalkWidth;
  for (let c = 0; c < nCols - 1; c++) {
    const leftHW = c === 0 ? DISTRICT_BOUNDS.waterfrontHalfW : DISTRICT_BOUNDS.inlandHalfW;
    const rightHW = DISTRICT_BOUNDS.inlandHalfW;
    const bMinX = STREET_XS[c] + leftHW;
    const bMaxX = STREET_XS[c + 1] - rightHW;

    for (let r = 0; r < nRows - 1; r++) {
      const bMinZ = CROSS_ZS[r] + DISTRICT_BOUNDS.inlandHalfW;
      const bMaxZ = CROSS_ZS[r + 1] - DISTRICT_BOUNDS.inlandHalfW;
      const id = `blk_${c}_${r}`;
      const buildMinX = bMinX + sw;
      const buildMaxX = bMaxX - sw;
      const buildMinZ = bMinZ + sw;
      const buildMaxZ = bMaxZ - sw;

      // 4 perimeter sidewalk strips around block
      addBoxPoly(walkablePolys, bMinX, bMinX + sw, bMinZ, bMaxZ, 'sidewalk', 0.12);
      addBoxPoly(walkablePolys, bMaxX - sw, bMaxX, bMinZ, bMaxZ, 'sidewalk', 0.12);
      addBoxPoly(walkablePolys, buildMinX, buildMaxX, bMinZ, bMinZ + sw, 'sidewalk', 0.12);
      addBoxPoly(walkablePolys, buildMinX, buildMaxX, bMaxZ - sw, bMaxZ, 'sidewalk', 0.12);

      blocks.push({
        id,
        col: c,
        row: r,
        minX: bMinX,
        maxX: bMaxX,
        minZ: bMinZ,
        maxZ: bMaxZ,
        buildMinX,
        buildMaxX,
        buildMinZ,
        buildMaxZ,
        centerX: (bMinX + bMaxX) * 0.5,
        centerZ: (bMinZ + bMaxZ) * 0.5,
        isEdgeStrip: false,
      });
    }
  }

  // Outer east sidewalk + perimeter building blocks along x=390
  const eastRoadEdge = STREET_XS[nCols - 1] + DISTRICT_BOUNDS.inlandHalfW;
  const eastSidewalkMax = eastRoadEdge + sw;
  addBoxPoly(walkablePolys, eastRoadEdge, eastSidewalkMax, zMinRoad, zMaxRoad, 'sidewalk', 0.12);
  for (let r = 0; r < nRows - 1; r++) {
    const bMinZ = CROSS_ZS[r] + DISTRICT_BOUNDS.inlandHalfW;
    const bMaxZ = CROSS_ZS[r + 1] - DISTRICT_BOUNDS.inlandHalfW;
    blocks.push({
      id: `blk_east_${r}`,
      col: nCols - 1,
      row: r,
      minX: eastRoadEdge,
      maxX: DISTRICT_BOUNDS.maxX,
      minZ: bMinZ,
      maxZ: bMaxZ,
      buildMinX: eastSidewalkMax,
      buildMaxX: DISTRICT_BOUNDS.maxX,
      buildMinZ: bMinZ + 1.5,
      buildMaxZ: bMaxZ - 1.5,
      centerX: (eastSidewalkMax + DISTRICT_BOUNDS.maxX) * 0.5,
      centerZ: (bMinZ + bMaxZ) * 0.5,
      isEdgeStrip: true,
    });
  }

  // Outer north/south perimeter sidewalks closing z=[-320,-313.5] and [313.5,320]
  addBoxPoly(walkablePolys, DISTRICT_BOUNDS.promenadeMaxX, eastSidewalkMax, DISTRICT_BOUNDS.minZ, zMinRoad, 'sidewalk', 0.12);
  addBoxPoly(walkablePolys, DISTRICT_BOUNDS.promenadeMaxX, eastSidewalkMax, zMaxRoad, DISTRICT_BOUNDS.maxZ, 'sidewalk', 0.12);

  // 4. Intersection crosswalks
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.row > 0) {
      crosswalks.push({
        axis: 'x',
        x: n.x,
        z: n.z - n.halfD - 1.6,
        minX: n.x - n.halfW,
        maxX: n.x + n.halfW,
        minZ: n.z - n.halfD - 2.9,
        maxZ: n.z - n.halfD - 0.3,
        width: n.halfW * 2,
      });
    }
    if (n.row < nRows - 1) {
      crosswalks.push({
        axis: 'x',
        x: n.x,
        z: n.z + n.halfD + 1.6,
        minX: n.x - n.halfW,
        maxX: n.x + n.halfW,
        minZ: n.z + n.halfD + 0.3,
        maxZ: n.z + n.halfD + 2.9,
        width: n.halfW * 2,
      });
    }
    if (n.col > 0) {
      crosswalks.push({
        axis: 'z',
        x: n.x - n.halfW - 1.6,
        z: n.z,
        minX: n.x - n.halfW - 2.9,
        maxX: n.x - n.halfW - 0.3,
        minZ: n.z - n.halfD,
        maxZ: n.z + n.halfD,
        width: n.halfD * 2,
      });
    }
    if (n.col < nCols - 1) {
      crosswalks.push({
        axis: 'z',
        x: n.x + n.halfW + 1.6,
        z: n.z,
        minX: n.x + n.halfW + 0.3,
        maxX: n.x + n.halfW + 2.9,
        minZ: n.z - n.halfD,
        maxZ: n.z + n.halfD,
        width: n.halfD * 2,
      });
    }
  }

  // Deterministic spawn jitter kept at 0 for waterfront start preservation, seeded for district spawns
  const respawnNode = nodeById.get(makeNodeId(0, 2));
  const spawns = Object.freeze({
    player: Object.freeze({ x: -5.15, y: 0.12, z: 87.3, heading: Math.PI - 0.25 }),
    car: Object.freeze({ x: -1.4, y: 0.0, z: 86.0, heading: Math.PI }),
    firstPickup: Object.freeze({ x: -2.15, y: 0.0, z: 78.0 }),
    bustedRespawn: Object.freeze({
      x: -6.2,
      y: 0.12,
      z: respawnNode ? respawnNode.z + 86.0 + rng.range(-1.5, 1.5) : 86.0,
      heading: Math.PI,
    }),
  });

  return {
    seed,
    bounds: DISTRICT_BOUNDS,
    streetXs: STREET_XS,
    crossZs: CROSS_ZS,
    nodes,
    nodeById,
    edges,
    edgeById,
    undirectedSegments,
    drivablePolys,
    walkablePolys,
    crosswalks,
    blocks,
    spawns,
  };
}

export { findClosestNode, findShortestPath } from './road-routing.js';

export function getGraphGroundHeightAt(graph, x, z) {
  if (
    x < graph.bounds.minX ||
    x > graph.bounds.maxX ||
    z < graph.bounds.minZ ||
    z > graph.bounds.maxZ
  ) {
    return null;
  }
  if (isPointInPolyList(x, z, graph.drivablePolys, 0)) return 0.0;
  return 0.12;
}

export const DEFAULT_ROAD_GRAPH = createRoadGraph(SAVE_SEED);
