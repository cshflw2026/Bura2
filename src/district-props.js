/**
 * Pure seeded block fill generator: walled courtyards, town squares (trgovi),
 * street furniture, parking bays, laundry spans, facade details, and colliders.
 * Zero DOM, zero WebGL, zero Math.random().
 */

import { SAVE_SEED, createSeededRng } from './rng.js';
import { CROSS_ZS, STREET_XS, isPointInPolyList } from './road-graph.js';
import { LANDMARK_RESERVE_BOXES } from './landmark-data.js';
import { CHUNK_CONFIG, getChunkGridCoords } from './world-chunks.js';
import { populateStreetFurnitureAndParking, isNearSafetyZone } from './district-furniture.js';
import { generateLaundryAndFacadeDetails } from './district-facades.js';
import { generateGroundDetails } from './district-ground.js';

export const MAX_COLLIDERS_PER_CHUNK = 150;

function boxOverlaps(ax0, ax1, az0, az1, b, pad = 0) {
  return ax0 < b.maxX + pad && ax1 > b.minX - pad && az0 < b.maxZ + pad && az1 > b.minZ - pad;
}

function isBoxFree(minX, maxX, minZ, maxZ, boxes, drivablePolys, pad = 0.5) {
  for (let i = 0; i < drivablePolys.length; i++) {
    if (boxOverlaps(minX, maxX, minZ, maxZ, drivablePolys[i], 1.0)) return false;
  }
  for (let i = 0; i < LANDMARK_RESERVE_BOXES.length; i++) {
    if (boxOverlaps(minX, maxX, minZ, maxZ, LANDMARK_RESERVE_BOXES[i], pad)) return false;
  }
  for (let i = 0; i < boxes.length; i++) {
    if (boxOverlaps(minX, maxX, minZ, maxZ, boxes[i], pad)) return false;
  }
  return true;
}

function isCircleFree(x, z, r, boxes, circles, drivablePolys) {
  if (isPointInPolyList(x, z, drivablePolys, -(r + 0.35))) return false;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const cx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x;
    const cz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < (r + 0.25) * (r + 0.25)) return false;
  }
  for (let i = 0; i < circles.length; i++) {
    const c = circles[i];
    const dx = x - c.x;
    const dz = z - c.z;
    const minD = r + (c.r || 0.4) + 0.25;
    if (dx * dx + dz * dz < minD * minD) return false;
  }
  return true;
}

export function getTownSquareReserves(graph) {
  const reserves = [];
  const blocks = graph?.blocks || [];
  let intIdx = 0;
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    if (blk.isEdgeStrip) continue;
    if (intIdx % 3 === 0) {
      reserves.push({
        blockId: blk.id,
        cx: blk.centerX,
        cz: blk.centerZ,
        halfSize: 15.0,
        minX: blk.centerX - 15.0,
        maxX: blk.centerX + 15.0,
        minZ: blk.centerZ - 15.0,
        maxZ: blk.centerZ + 15.0,
      });
    }
    intIdx += 1;
  }
  return reserves;
}

export function generateDistrictDetails(graph, layout, seed = SAVE_SEED) {
  const rng = createSeededRng((seed ^ 0x71e4b3c9) >>> 0);
  const drivablePolys = graph.drivablePolys || [];
  const buildingBoxes = layout.buildingBoxes || [];
  const basePropCircles = layout.propColliders || [];

  const squares = [];
  const courtyards = [];
  const courtyardWalls = [];
  const fountains = [];
  const benches = [];
  const tables = [];
  const pergolaSheds = [];
  const bins = [];
  const hydrants = [];
  const signPoles = [];
  const awnings = [];
  const olives = [];
  const bushes = [];
  const bougainvilleas = [];
  const parkedCars = [];
  const parkingBays = [];
  const pocketBeds = [];
  const extraPlanters = [];
  const plazaSlabs = [];

  const allWallBoxes = [...buildingBoxes];
  const allCircles = [...basePropCircles];

  const chunkColliderCounts = new Map();
  const incChunkCollider = (x, z) => {
    const { id } = getChunkGridCoords(x, z, CHUNK_CONFIG.size);
    const cur = chunkColliderCounts.get(id) || 0;
    if (cur >= MAX_COLLIDERS_PER_CHUNK - 6) return false;
    chunkColliderCounts.set(id, cur + 1);
    return true;
  };
  for (let i = 0; i < buildingBoxes.length; i++) {
    const b = buildingBoxes[i];
    incChunkCollider((b.minX + b.maxX) * 0.5, (b.minZ + b.maxZ) * 0.5);
  }
  for (let i = 0; i < basePropCircles.length; i++) {
    incChunkCollider(basePropCircles[i].x, basePropCircles[i].z);
  }

  const addWallCollider = (minX, maxX, minZ, maxZ, height = 1.15, blockId = '') => {
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    if (!incChunkCollider(cx, cz)) return false;
    const box = { minX, maxX, minY: 0.12, maxY: 0.12 + height, minZ, maxZ, blockId, isWall: true };
    courtyardWalls.push(box);
    allWallBoxes.push(box);
    return true;
  };

  const addCircleProp = (arr, item, r, camMaxY = 0) => {
    if (!incChunkCollider(item.x, item.z)) return false;
    arr.push(item);
    allCircles.push({ x: item.x, z: item.z, r });
    if (camMaxY > 0) layout.camCircles?.push({ x: item.x, z: item.z, r, maxY: camMaxY });
    return true;
  };

  // 1. Town Squares (trgovi) on every 3rd interior block
  const sqReserves = getTownSquareReserves(graph);
  for (let i = 0; i < sqReserves.length; i++) {
    const sq = sqReserves[i];
    const cx = sq.cx;
    const cz = sq.cz;
    squares.push({ blockId: sq.blockId, x: cx, z: cz, halfSize: 13.5, wellType: i % 2 });
    plazaSlabs.push({ x: cx, z: cz, w: 27.0, d: 27.0, variant: 1, blockId: sq.blockId });

    // Central stone fountain / well
    addCircleProp(fountains, { x: cx, y: 0.12, z: cz, variant: i % 2, blockId: sq.blockId }, 1.95);

    // 4 perimeter benches facing fountain
    const bOffsets = [
      { dx: 0, dz: -6.8, rotY: 0 },
      { dx: 0, dz: 6.8, rotY: Math.PI },
      { dx: -6.8, dz: 0, rotY: Math.PI * 0.5 },
      { dx: 6.8, dz: 0, rotY: -Math.PI * 0.5 },
    ];
    for (let k = 0; k < bOffsets.length; k++) {
      const bo = bOffsets[k];
      addCircleProp(benches, { x: cx + bo.dx, y: 0.12, z: cz + bo.dz, rotY: bo.rotY, tier: 0, blockId: sq.blockId }, 0.85);
    }

    // 4 corner olive/cypress trees + 4 planters + 2 café tables
    const corners = [[-10.2, -10.2], [10.2, -10.2], [-10.2, 10.2], [10.2, 10.2]];
    for (let k = 0; k < corners.length; k++) {
      const tx = cx + corners[k][0];
      const tz = cz + corners[k][1];
      addCircleProp(olives, { x: tx, y: 0.12, z: tz, rotY: rng.range(0, 6.28), scale: rng.range(0.95, 1.25), tier: 0, blockId: sq.blockId }, 0.75, 4.2);
      addCircleProp(extraPlanters, { x: tx - Math.sign(corners[k][0]) * 3.0, y: 0.12, z: tz, scale: 2.6, tier: 1, blockId: sq.blockId }, 0.65);
    }
    addCircleProp(tables, { x: cx - 5.2, y: 0.12, z: cz - 5.2, rotY: 0.3, umbrella: true, tier: 0, blockId: sq.blockId }, 0.9);
    addCircleProp(tables, { x: cx + 5.2, y: 0.12, z: cz + 5.2, rotY: 1.1, umbrella: true, tier: 0, blockId: sq.blockId }, 0.9);
  }

  // 2. Walled Courtyards & Interior Garden Arbors across interior blocks
  for (let b = 0; b < graph.blocks.length; b++) {
    const blk = graph.blocks[b];
    if (blk.isEdgeStrip) continue;
    const minX = blk.buildMinX + 14;
    const maxX = blk.buildMaxX - 14;
    const minZ = blk.buildMinZ + 14;
    const maxZ = blk.buildMaxZ - 14;

    for (let gx = minX; gx <= maxX; gx += 16) {
      for (let gz = minZ; gz <= maxZ; gz += 16) {
        const hw = 6.8;
        const hd = 6.8;
        const x0 = gx - hw;
        const x1 = gx + hw;
        const z0 = gz - hd;
        const z1 = gz + hd;
        if (isNearSafetyZone(gx, gz, hw + 1.0)) continue;
        // Skip if overlaps town square, landmark reserve, or building (keep >= 2.2 m walkable alleys)
        let blocked = false;
        for (let s = 0; s < sqReserves.length; s++) {
          if (boxOverlaps(x0, x1, z0, z1, sqReserves[s], 1.2)) { blocked = true; break; }
        }
        if (blocked) continue;
        if (!isBoxFree(x0, x1, z0, z1, allWallBoxes, drivablePolys, 1.05)) continue;

        const chunkMeta = getChunkGridCoords(gx, gz, CHUNK_CONFIG.size);
        if ((chunkColliderCounts.get(chunkMeta.id) || 0) + 12 >= MAX_COLLIDERS_PER_CHUNK) continue;

        const tier = rng.next() < 0.6 ? 0 : (rng.next() < 0.5 ? 1 : 2);
        courtyards.push({ blockId: blk.id, x: gx, z: gz, hw, hd, tier });
        plazaSlabs.push({ x: gx, z: gz, w: hw * 2 - 0.8, d: hd * 2 - 0.8, variant: (courtyards.length % 2 === 0) ? 2 : 0, blockId: blk.id });

        // 4 perimeter limestone wall segments leaving wide open gate passages on all sides
        const segLen = 4.9;
        const t = 0.42;
        addWallCollider(x0, x0 + segLen, z0, z0 + t, 1.12, blk.id);
        addWallCollider(x1 - segLen, x1, z0, z0 + t, 1.12, blk.id);
        addWallCollider(x0, x0 + segLen, z1 - t, z1, 1.12, blk.id);
        addWallCollider(x1 - segLen, x1, z1 - t, z1, 1.12, blk.id);

        // Pergola / shaded courtyard arbor + olive tree + bushes + bougainvillea + table/bench
        const ox = gx - 2.4 + rng.range(-0.5, 0.5);
        const oz = gz - 2.2 + rng.range(-0.5, 0.5);
        addCircleProp(olives, { x: ox, y: 0.12, z: oz, rotY: rng.range(0, 6.28), scale: rng.range(0.95, 1.25), tier, blockId: blk.id }, 0.72, 4.0);

        const tx = gx + 2.4;
        const tz = gz + 2.0;
        if (rng.next() < 0.65) {
          addCircleProp(tables, { x: tx, y: 0.12, z: tz, rotY: rng.range(0, 3.14), umbrella: rng.next() < 0.45, tier, blockId: blk.id }, 0.8);
        } else {
          addCircleProp(benches, { x: tx, y: 0.12, z: tz, rotY: rng.range(0, 3.14), tier, blockId: blk.id }, 0.8);
        }

        pergolaSheds.push({ x: gx + 2.1, y: 0.12, z: gz - 2.3, w: 4.2, d: 3.2, rotY: 0, tier, blockId: blk.id });
        pocketBeds.push({ x: gx - 2.2, y: 0.12, z: gz + 2.3, w: 3.8, d: 2.8, kind: 0, tier, blockId: blk.id });

        // 5-7 mixed shrubs & blossom sprays inside courtyard pocket bed
        const cBedSpots = [[-0.95, -0.55, 0.72], [0.92, 0.58, 0.76], [-0.82, 0.62, 0.65], [0.86, -0.52, 0.68], [0.0, 0.05, 0.85]];
        for (let cb = 0; cb < cBedSpots.length; cb++) {
          const [dx, dz, sc] = cBedSpots[cb];
          if (cb === 2) bougainvilleas.push({ x: gx - 2.2 + dx, y: 0.36, z: gz + 2.3 + dz, scale: sc * 0.78, rotY: cb * 1.4, tier, blockId: blk.id });
          else bushes.push({ x: gx - 2.2 + dx, y: 0.16, z: gz + 2.3 + dz, scale: sc, rotY: cb * 1.3, tier: cb < 3 ? tier : 1, blockId: blk.id });
        }

        for (let k = 0; k < 3; k++) {
          const bx = gx + rng.range(-4.5, 4.5);
          const bz = gz + rng.range(-4.5, 4.5);
          bushes.push({ x: bx, y: 0.12, z: bz, scale: rng.range(0.85, 1.35), rotY: rng.range(0, 6.28), tier: k === 0 ? 0 : tier, blockId: blk.id });
        }
        bougainvilleas.push({ x: x0 + 2.4, y: 1.08, z: z0 + 0.32, scale: rng.range(0.9, 1.25), rotY: 0, tier, blockId: blk.id });
        bougainvilleas.push({ x: x1 - 2.4, y: 1.08, z: z1 - 0.32, scale: rng.range(0.9, 1.25), rotY: Math.PI, tier: 1, blockId: blk.id });
      }
    }
  }

  populateStreetFurnitureAndParking({
    graph, layout, rng, sqReserves, allWallBoxes, allCircles,
    incChunkCollider, chunkColliderCounts, maxCollidersPerChunk: MAX_COLLIDERS_PER_CHUNK - 2,
    benches, extraPlanters, bins, hydrants, signPoles, awnings,
    olives, bushes, bougainvilleas, parkedCars, parkingBays, pocketBeds,
  });

  for (let i = 0; i < extraPlanters.length; i++) {
    const ep = extraPlanters[i];
    bushes.push({ x: ep.x, y: (ep.y || 0.12) + 0.44, z: ep.z, scale: 0.58, rotY: (i * 1.3) % 6.28, tier: ep.tier ?? 1, blockId: ep.blockId });
  }

  const facadePack = generateLaundryAndFacadeDetails(graph, layout, rng, awnings);
  const groundPack = generateGroundDetails(graph, layout, { squares, courtyards }, rng);

  const occupancyBoxes = [...courtyardWalls];
  for (let i = 0; i < pergolaSheds.length; i++) {
    const p = pergolaSheds[i];
    occupancyBoxes.push({ minX: p.x - p.w * 0.5, maxX: p.x + p.w * 0.5, minZ: p.z - p.d * 0.5, maxZ: p.z + p.d * 0.5 });
  }
  for (let i = 0; i < pocketBeds.length; i++) {
    const pb = pocketBeds[i];
    occupancyBoxes.push({ minX: pb.x - pb.w * 0.5, maxX: pb.x + pb.w * 0.5, minZ: pb.z - pb.d * 0.5, maxZ: pb.z + pb.d * 0.5 });
  }
  const parkedCarBoxes = [];
  for (let i = 0; i < parkedCars.length; i++) {
    if (parkedCars[i].box) {
      occupancyBoxes.push(parkedCars[i].box);
      parkedCarBoxes.push(parkedCars[i].box);
    }
  }
  const occupancyCircles = [];
  for (let i = 0; i < bushes.length; i++) occupancyCircles.push({ x: bushes[i].x, z: bushes[i].z, r: 1.35 });
  for (let i = 0; i < olives.length; i++) occupancyCircles.push({ x: olives[i].x, z: olives[i].z, r: 2.15 });
  for (let i = 0; i < benches.length; i++) occupancyCircles.push({ x: benches[i].x, z: benches[i].z, r: 1.1 });
  for (let i = 0; i < tables.length; i++) occupancyCircles.push({ x: tables[i].x, z: tables[i].z, r: 1.2 });
  for (let i = 0; i < fountains.length; i++) occupancyCircles.push({ x: fountains[i].x, z: fountains[i].z, r: 2.4 });
  for (let i = 0; i < extraPlanters.length; i++) occupancyCircles.push({ x: extraPlanters[i].x, z: extraPlanters[i].z, r: 1.1 });
  for (let i = 0; i < bins.length; i++) occupancyCircles.push({ x: bins[i].x, z: bins[i].z, r: 0.5 });
  for (let i = 0; i < hydrants.length; i++) occupancyCircles.push({ x: hydrants[i].x, z: hydrants[i].z, r: 0.45 });

  const camPropBoxes = [];
  for (let i = 0; i < pergolaSheds.length; i++) {
    const p = pergolaSheds[i];
    const py = p.y || 0.12;
    camPropBoxes.push({
      minX: p.x - p.w * 0.5,
      maxX: p.x + p.w * 0.5,
      minY: py + 2.42,
      maxY: py + 3.05,
      minZ: p.z - p.d * 0.5 - 0.18,
      maxZ: p.z + p.d * 0.5 + 0.18,
      kind: 'pergola',
      propIdx: i,
      camOpacity: 1.0,
    });
    const hw = p.w * 0.5 - 0.2;
    const hd = p.d * 0.5 - 0.2;
    for (const dx of [-hw, hw]) {
      for (const dz of [-hd, hd]) {
        camPropBoxes.push({
          minX: p.x + dx - 0.09,
          maxX: p.x + dx + 0.09,
          minY: py,
          maxY: py + 2.65,
          minZ: p.z + dz - 0.09,
          maxZ: p.z + dz + 0.09,
          kind: 'post',
        });
      }
    }
  }
  for (let i = 0; i < awnings.length; i++) {
    const a = awnings[i];
    const cosR = Math.abs(Math.cos(a.rotY || 0));
    const sinR = Math.abs(Math.sin(a.rotY || 0));
    const hx = cosR * a.width * 0.5 + sinR * a.depth * 0.5;
    const hz = sinR * a.width * 0.5 + cosR * a.depth * 0.5;
    camPropBoxes.push({
      minX: a.x - hx,
      maxX: a.x + hx,
      minY: a.y - 0.36,
      maxY: a.y + 0.24,
      minZ: a.z - hz,
      maxZ: a.z + hz,
      kind: 'awning',
      propIdx: i,
      camOpacity: 1.0,
    });
  }
  for (let i = 0; i < benches.length; i++) {
    const b = benches[i];
    const cosR = Math.abs(Math.cos(b.rotY || 0));
    const sinR = Math.abs(Math.sin(b.rotY || 0));
    const hx = cosR * 0.82 + sinR * 0.32;
    const hz = sinR * 0.82 + cosR * 0.32;
    const by = b.y || 0.12;
    camPropBoxes.push({ minX: b.x - hx, maxX: b.x + hx, minY: by, maxY: by + 0.90, minZ: b.z - hz, maxZ: b.z + hz, kind: 'bench' });
  }
  for (let i = 0; i < tables.length; i++) {
    const t = tables[i];
    if (!t.umbrella) continue;
    const ty = t.y || 0.12;
    camPropBoxes.push({ minX: t.x - 1.38, maxX: t.x + 1.38, minY: ty + 2.08, maxY: ty + 2.62, minZ: t.z - 1.38, maxZ: t.z + 1.38, kind: 'umbrella', propIdx: i, camOpacity: 1.0 });
  }

  return {
    squares,
    courtyards,
    courtyardWalls,
    fountains,
    benches,
    tables,
    pergolaSheds,
    bins,
    hydrants,
    signPoles,
    awnings,
    olives,
    bushes,
    bougainvilleas,
    parkedCars,
    parkedCarBoxes,
    parkingBays,
    pocketBeds,
    extraPlanters,
    laundryLines: facadePack.laundryLines,
    balconies: facadePack.balconies,
    shutters: facadePack.shutters,
    chimneys: facadePack.chimneys,
    acUnits: facadePack.acUnits,
    roofRidges: facadePack.roofRidges,
    wallDetails: facadePack.wallDetails,
    wallAuditFaces: facadePack.wallAuditFaces,
    plazaSlabs,
    pavingTiles: groundPack.pavingTiles,
    roadWear: groundPack.roadWear,
    propCircles: allCircles.slice(basePropCircles.length),
    camPropBoxes,
    occupancyBoxes,
    occupancyCircles,
    allWallBoxes,
    allCircles,
    chunkColliderCounts,
  };
}
