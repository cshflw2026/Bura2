/**
 * Pure deterministic district building & prop layout + collider generation.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { SAVE_SEED, createSeededRng } from './rng.js';
import { CROSS_ZS, STREET_XS, isPointInPolyList } from './road-graph.js';
import { LANDMARK_RESERVE_BOXES, getLandmarkColliders } from './landmark-data.js';
import { getTownSquareReserves, generateDistrictDetails } from './district-props.js';

export const BUILDING_SPECS = Object.freeze([
  { key: 'bSubA', isCom: false, halfX: 0.650, halfZ: 0.514, height: 0.834, floors: [8.6, 11.4, 14.2] },
  { key: 'bSubB', isCom: false, halfX: 0.914, halfZ: 0.570, height: 1.138, floors: [9.2, 11.6, 14.4] },
  { key: 'bSubC', isCom: false, halfX: 0.643, halfZ: 0.514, height: 1.034, floors: [8.8, 11.2, 13.8] },
  { key: 'bSubD', isCom: false, halfX: 0.878, halfZ: 0.514, height: 1.238, floors: [9.0, 11.8, 14.8] },
  { key: 'bComA', isCom: true,  halfX: 0.442, halfZ: 0.470, height: 1.293, floors: [9.8, 12.8, 16.0] },
  { key: 'bComD', isCom: true,  halfX: 0.420, halfZ: 0.450, height: 1.293, floors: [10.0, 13.4, 16.6] },
  { key: 'bComF', isCom: true,  halfX: 0.420, halfZ: 0.515, height: 1.693, floors: [10.4, 13.8, 17.2] },
]);

function aabbOverlaps(a, b, pad = 0) {
  return (
    a.minX < b.maxX + pad &&
    a.maxX > b.minX - pad &&
    a.minZ < b.maxZ + pad &&
    a.maxZ > b.minZ - pad
  );
}

function overlapsAnyRoad(box, drivablePolys, pad = 0.25) {
  for (let i = 0; i < drivablePolys.length; i++) {
    if (aabbOverlaps(box, drivablePolys[i], pad)) return true;
  }
  return false;
}

function overlapsAnyBox(box, list, pad = 0.4) {
  for (let i = 0; i < list.length; i++) {
    if (aabbOverlaps(box, list[i], pad)) return true;
  }
  return false;
}

function isNearCrossStreet(z, clearance = 7.5) {
  for (let i = 0; i < CROSS_ZS.length; i++) {
    if (Math.abs(z - CROSS_ZS[i]) < clearance) return true;
  }
  return false;
}

function computeBuildingAABB(x, z, rotY, spec, scaleX, scaleY, scaleZ) {
  const cosR = Math.abs(Math.cos(rotY));
  const sinR = Math.abs(Math.sin(rotY));
  const hx = (cosR * spec.halfX * scaleX + sinR * spec.halfZ * scaleZ);
  const hz = (sinR * spec.halfX * scaleX + cosR * spec.halfZ * scaleZ);
  return {
    minX: x - hx,
    maxX: x + hx,
    minY: 0.12,
    maxY: 0.12 + spec.height * scaleY,
    minZ: z - hz,
    maxZ: z + hz,
  };
}

function tryAddBuilding(buildings, boxes, blockBoxes, drivablePolys, blk, x, z, rotY, spec, pal, scaleX, scaleY, scaleZ, edgeKey = '', reserveBoxes = null) {
  const box = computeBuildingAABB(x, z, rotY, spec, scaleX, scaleY, scaleZ);
  if (
    box.minX < blk.buildMinX - 0.1 ||
    box.maxX > blk.buildMaxX + 0.1 ||
    box.minZ < blk.buildMinZ - 0.1 ||
    box.maxZ > blk.buildMaxZ + 0.1
  ) {
    return false;
  }
  if (overlapsAnyRoad(box, drivablePolys, 1.5)) return false;
  if (overlapsAnyBox(box, LANDMARK_RESERVE_BOXES, 0.2)) return false;
  if (reserveBoxes && overlapsAnyBox(box, reserveBoxes, 0.5)) return false;
  if (overlapsAnyBox(box, blockBoxes, 0.5)) return false;

  box.blockId = blk.id;
  boxes.push(box);
  blockBoxes.push(box);
  buildings.push({
    blockId: blk.id,
    edgeKey,
    modelKey: spec.key,
    isCom: spec.isCom,
    pal,
    x,
    y: 0.12,
    z,
    rotY,
    scaleX,
    scaleY,
    scaleZ,
    box,
  });
  return true;
}

export function generateDistrictLayout(graph, seed = SAVE_SEED) {
  const rng = createSeededRng((seed ^ 0xa53c9e17) >>> 0);
  const townSquareReserves = getTownSquareReserves(graph);
  const buildings = [];
  const buildingBoxes = [];
  const blockBoxMap = new Map();
  const blockCullBounds = new Map();

  for (let b = 0; b < graph.blocks.length; b++) {
    const blk = graph.blocks[b];
    const blkBoxes = [];
    blockBoxMap.set(blk.id, blkBoxes);

    const pickSpec = () => BUILDING_SPECS[rng.int(0, BUILDING_SPECS.length - 1)];
    const pickDistinct = (prev) => {
      let spec = pickSpec();
      let pal = rng.int(0, 3);
      if (prev) {
        if (spec.key === prev.modelKey) {
          const idx = BUILDING_SPECS.indexOf(spec);
          spec = BUILDING_SPECS[(idx + 1 + rng.int(0, BUILDING_SPECS.length - 2)) % BUILDING_SPECS.length];
        }
        if (pal === prev.pal) {
          pal = (prev.pal + 1 + rng.int(0, 2)) % 4;
        }
      }
      return { spec, pal };
    };
    const pickScale = (spec, allowTall = true) => {
      const xz = spec.isCom ? rng.range(10.5, 13.5) : rng.range(8.6, 10.6);
      const tierIdx = allowTall ? rng.int(0, 2) : rng.int(0, 1);
      const targetH = spec.floors[tierIdx] * rng.range(0.94, 1.08);
      return { sx: xz, sy: targetH / spec.height, sz: xz };
    };

    if (blk.isEdgeStrip) {
      let curZ = blk.buildMinZ + 8.5;
      let prevEdge = null;
      while (curZ <= blk.buildMaxZ - 8.5) {
        const { spec, pal } = pickDistinct(prevEdge);
        const { sx, sy, sz } = pickScale(spec, true);
        const cx = blk.buildMinX + spec.halfZ * sz + 0.5;
        if (tryAddBuilding(buildings, buildingBoxes, blkBoxes, graph.drivablePolys, blk, cx, curZ, -Math.PI / 2, spec, pal, sx, sy, sz, `${blk.id}:edge`)) {
          prevEdge = { modelKey: spec.key, pal };
        }
        curZ += 17.5 + rng.range(0.5, 3.0);
      }
    } else {
      // 1. West perimeter row (facing -X street, including waterfront!)
      let zW = blk.buildMinZ + 9.0;
      let prevW = null;
      while (zW <= blk.buildMaxZ - 9.0) {
        const { spec, pal } = pickDistinct(prevW);
        const { sx, sy, sz } = pickScale(spec, true);
        const cx = blk.buildMinX + spec.halfZ * sz + rng.range(0.2, 1.2);
        if (tryAddBuilding(buildings, buildingBoxes, blkBoxes, graph.drivablePolys, blk, cx, zW, -Math.PI / 2, spec, pal, sx, sy, sz, `${blk.id}:west`)) {
          prevW = { modelKey: spec.key, pal };
        }
        zW += 17.0 + rng.range(0.5, 2.5);
      }

      // 2. East perimeter row (facing +X street)
      let zE = blk.buildMinZ + 9.0;
      let prevE = null;
      while (zE <= blk.buildMaxZ - 9.0) {
        const { spec, pal } = pickDistinct(prevE);
        const { sx, sy, sz } = pickScale(spec, true);
        const cx = blk.buildMaxX - spec.halfZ * sz - rng.range(0.2, 1.2);
        if (tryAddBuilding(buildings, buildingBoxes, blkBoxes, graph.drivablePolys, blk, cx, zE, Math.PI / 2, spec, pal, sx, sy, sz, `${blk.id}:east`)) {
          prevE = { modelKey: spec.key, pal };
        }
        zE += 17.0 + rng.range(0.5, 2.5);
      }

      // 3. South cross-street perimeter row
      let xS = blk.buildMinX + 24.0;
      let prevS = null;
      while (xS <= blk.buildMaxX - 24.0) {
        const { spec: specS, pal: palS } = pickDistinct(prevS);
        const sS = pickScale(specS, true);
        const czS = blk.buildMinZ + specS.halfZ * sS.sz + rng.range(0.2, 1.0);
        if (tryAddBuilding(buildings, buildingBoxes, blkBoxes, graph.drivablePolys, blk, xS, czS, Math.PI, specS, palS, sS.sx, sS.sy, sS.sz, `${blk.id}:south`)) {
          prevS = { modelKey: specS.key, pal: palS };
        }
        xS += 20.0 + rng.range(1.0, 4.0);
      }

      // 4. North cross-street perimeter row
      let xN = blk.buildMinX + 24.0;
      let prevN = null;
      while (xN <= blk.buildMaxX - 24.0) {
        const { spec: specN, pal: palN } = pickDistinct(prevN);
        const sN = pickScale(specN, true);
        const czN = blk.buildMaxZ - specN.halfZ * sN.sz - rng.range(0.2, 1.0);
        if (tryAddBuilding(buildings, buildingBoxes, blkBoxes, graph.drivablePolys, blk, xN + rng.range(-2, 2), czN, 0, specN, palN, sN.sx, sN.sy, sN.sz, `${blk.id}:north`)) {
          prevN = { modelKey: specN.key, pal: palN };
        }
        xN += 20.0 + rng.range(1.0, 4.0);
      }

      // 4. Inner courtyard townhouses & villas so blocks look solid from every angle
      const innerMinX = blk.buildMinX + 24;
      const innerMaxX = blk.buildMaxX - 24;
      const innerMinZ = blk.buildMinZ + 22;
      const innerMaxZ = blk.buildMaxZ - 22;
      for (let ix = innerMinX; ix <= innerMaxX; ix += 34) {
        for (let iz = innerMinZ; iz <= innerMaxZ; iz += 34) {
          if (rng.next() < 0.18) continue;
          const spec = pickSpec();
          const { sx, sy, sz } = pickScale(spec, false);
          const rotY = (rng.int(0, 3) * Math.PI) / 2;
          tryAddBuilding(
            buildings, buildingBoxes, blkBoxes, graph.drivablePolys, blk,
            ix + rng.range(-3, 3), iz + rng.range(-3, 3), rotY, spec, rng.int(0, 3), sx, sy, sz, '', townSquareReserves
          );
        }
      }
    }

    let cMinX = blk.minX;
    let cMaxX = blk.maxX;
    let cMinZ = blk.minZ;
    let cMaxZ = blk.maxZ;
    let cMaxY = 12;
    for (let i = 0; i < blkBoxes.length; i++) {
      const bb = blkBoxes[i];
      if (bb.minX < cMinX) cMinX = bb.minX;
      if (bb.maxX > cMaxX) cMaxX = bb.maxX;
      if (bb.minZ < cMinZ) cMinZ = bb.minZ;
      if (bb.maxZ > cMaxZ) cMaxZ = bb.maxZ;
      if (bb.maxY > cMaxY) cMaxY = bb.maxY;
    }
    blockCullBounds.set(blk.id, { minX: cMinX, maxX: cMaxX, minY: 0, maxY: cMaxY, minZ: cMinZ, maxZ: cMaxZ });
  }

  // Props: palms, planters, cypresses, streetlights, bollards, rocks (strictly clear of roads & buildings)
  const palms = [];
  const planters = [];
  const cypresses = [];
  const lamps = [];
  const bollards = [];
  const rocks = [];
  const propColliders = [];
  const camCircles = [];

  const isPropFree = (x, z, r) => {
    if (isPointInPolyList(x, z, graph.drivablePolys, -r)) return false;
    for (let i = 0; i < buildingBoxes.length; i++) {
      const bb = buildingBoxes[i];
      const cx = x < bb.minX ? bb.minX : x > bb.maxX ? bb.maxX : x;
      const cz = z < bb.minZ ? bb.minZ : z > bb.maxZ ? bb.maxZ : z;
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < (r + 0.3) * (r + 0.3)) return false;
    }
    return true;
  };

  // Waterfront promenade palms, planters & streetlamps along full 640m harbor
  let pIdx = 0;
  for (let z = 302; z >= -302; z -= 22) {
    if (isNearCrossStreet(z, 6.5)) continue;
    const xPalm = -8.8;
    if (isPropFree(xPalm, z, 0.55)) {
      palms.push({ variant: pIdx % 3, x: xPalm, y: 0.12, z, rotY: pIdx * 1.1, scale: 4.6 + (pIdx % 3) * 0.5 });
      propColliders.push({ x: xPalm, z, r: 0.55 });
      camCircles.push({ x: xPalm, z, r: 0.55, maxY: 6.5 });
    }
    if (pIdx % 2 === 0 && !isNearCrossStreet(z + 2.8, 6.5) && isPropFree(xPalm, z + 2.8, 0.65)) {
      planters.push({ x: xPalm, y: 0.12, z: z + 2.8, scale: 3.2 });
      propColliders.push({ x: xPalm, z: z + 2.8, r: 0.65 });
    }
    pIdx += 1;
  }

  // Waterfront + inland streetlamps
  const lampLines = [
    { x: -5.05, rotY: -Math.PI / 2, bulbOffsetX: 1.13, step: 22 },
    { x: STREET_XS[1] - 4.05, rotY: -Math.PI / 2, bulbOffsetX: 1.13, step: 34 },
    { x: STREET_XS[2] - 4.05, rotY: -Math.PI / 2, bulbOffsetX: 1.13, step: 34 },
  ];
  for (let l = 0; l < lampLines.length; l++) {
    const line = lampLines[l];
    for (let z = 294; z >= -294; z -= line.step) {
      if (isNearCrossStreet(z, 8.5) || !isPropFree(line.x, z, 0.35)) continue;
      lamps.push({
        x: line.x,
        y: 0.12,
        z,
        rotY: line.rotY,
        bulbX: line.x + line.bulbOffsetX,
        bulbZ: z,
      });
      propColliders.push({ x: line.x, z, r: 0.35 });
      camCircles.push({ x: line.x, z, r: 0.35, maxY: 4.8 });
    }
  }

  // Sidewalk cypresses along waterfront & inland sidewalks
  const cypLines = [8.2, STREET_XS[1] - 7.0, STREET_XS[1] + 7.0, STREET_XS[2] - 7.0, STREET_XS[2] + 7.0];
  let cIdx = 0;
  for (let l = 0; l < cypLines.length; l++) {
    const cx = cypLines[l];
    for (let z = 288; z >= -288; z -= 26) {
      if (isNearCrossStreet(z, 9.0) || !isPropFree(cx, z, 0.55)) continue;
      cypresses.push({ variant: cIdx % 2, x: cx, y: 0.12, z, rotY: cIdx * 0.7, scaleXZ: 2.7, scaleY: 6.1 + (cIdx % 2) * 1.1 });
      propColliders.push({ x: cx, z, r: 0.55 });
      camCircles.push({ x: cx, z, r: 0.55, maxY: 7.5 });
      cIdx += 1;
    }
  }

  // Seawall stone bollards along full 640m harbor
  for (let z = 314; z >= -314; z -= 10) {
    bollards.push({ x: -9.9, y: 0.39, z });
    propColliders.push({ x: -9.9, z, r: 0.25 });
  }

  // Coastal sea boulders outside north/south promenade ends
  for (let i = 0; i < 4; i++) {
    const rx = -12.5 - i * 2.4;
    const rzN = -324 + (i % 2) * 1.8;
    const rzS = 324 - (i % 2) * 1.8;
    rocks.push({ x: rx, y: -0.5, z: rzN, rotY: i * 1.3 });
    rocks.push({ x: rx, y: -0.5, z: rzS, rotY: i * 2.1 });
    propColliders.push({ x: rx, z: rzN, r: 1.4 }, { x: rx, z: rzS, r: 1.4 });
  }

  const lm = getLandmarkColliders();
  for (let i = 0; i < lm.boxes.length; i++) buildingBoxes.push(lm.boxes[i]);
  for (let i = 0; i < lm.circles.length; i++) propColliders.push(lm.circles[i]);
  for (let i = 0; i < lm.camCircles.length; i++) camCircles.push(lm.camCircles[i]);

  const camPropBoxes = [...(lm.camPropBoxes || [])];

  const baseLayout = {
    buildings,
    buildingBoxes,
    blockCullBounds,
    palms,
    planters,
    cypresses,
    lamps,
    bollards,
    rocks,
    propColliders,
    camCircles,
    camPropBoxes,
  };
  const details = generateDistrictDetails(graph, baseLayout, seed);
  for (let i = 0; i < details.courtyardWalls.length; i++) buildingBoxes.push(details.courtyardWalls[i]);
  for (let i = 0; i < details.parkedCarBoxes.length; i++) buildingBoxes.push(details.parkedCarBoxes[i]);
  for (let i = 0; i < details.propCircles.length; i++) propColliders.push(details.propCircles[i]);
  for (let i = 0; i < details.camPropBoxes.length; i++) camPropBoxes.push(details.camPropBoxes[i]);
  buildingBoxes.staticCircles = camCircles;
  buildingBoxes.camPropBoxes = camPropBoxes;
  baseLayout.details = details;
  baseLayout.occupancyBoxes = details.occupancyBoxes;
  baseLayout.occupancyCircles = details.occupancyCircles;
  return baseLayout;
}
