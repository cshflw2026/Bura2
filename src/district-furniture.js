/**
 * Pure seeded street furniture, static edge parking bays, pocket gardens, awnings,
 * and mission/crosswalk safety zones for district blocks.
 * Zero DOM, zero WebGL, zero Math.random().
 */

import { CROSS_ZS, STREET_XS, isPointInPolyList } from './road-graph.js';
import { LANDMARK_RESERVE_BOXES } from './landmark-data.js';
import { CHUNK_CONFIG, getChunkGridCoords } from './world-chunks.js';

export const SAFETY_NO_PROP_CIRCLES = Object.freeze([
  { x: -5.15, z: 87.3, r: 5.5 },   // Player start spawn
  { x: -1.4, z: 86.0, r: 6.0 },    // Garage car spawn
  { x: 6.2, z: 89.0, r: 6.5 },     // Garaza trigger
  { x: 6.2, z: -36.0, r: 6.5 },    // Autosalon trigger
  { x: -6.8, z: 36.0, r: 7.0 },    // Mara M giver & market plaza
  { x: -2.15, z: 28.0, r: 5.5 },   // M1 vehicle spawn
  { x: -6.2, z: 20.0, r: 5.5 },    // M1 crate pickup
  { x: -2.15, z: 32.0, r: 5.5 },   // M2 vehicle spawn
  { x: 6.2, z: -142.0, r: 10.5 },  // North Cafe + confrontation
  { x: -5.6, z: -142.0, r: 5.0 },  // Ambush 2
  { x: 388.25, z: -248.0, r: 8.5 }, // M1 Warehouse dropoff
  { x: 194.5, z: 110.5, r: 9.0 },  // M2 dropoff & outro
]);

export function isNearSafetyZone(x, z, pad = 0) {
  for (let i = 0; i < SAFETY_NO_PROP_CIRCLES.length; i++) {
    const s = SAFETY_NO_PROP_CIRCLES[i];
    const r = s.r + pad;
    const dx = x - s.x;
    const dz = z - s.z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  for (let i = 0; i < LANDMARK_RESERVE_BOXES.length; i++) {
    const b = LANDMARK_RESERVE_BOXES[i];
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) return true;
  }
  return false;
}

export function isNearIntersectionOrCrosswalk(x, z, clearance = 11.0) {
  let nearX = false;
  for (let i = 0; i < STREET_XS.length; i++) {
    if (Math.abs(x - STREET_XS[i]) < clearance) { nearX = true; break; }
  }
  if (!nearX) return false;
  for (let i = 0; i < CROSS_ZS.length; i++) {
    if (Math.abs(z - CROSS_ZS[i]) < clearance) return true;
  }
  return false;
}

function boxOverlaps(ax0, ax1, az0, az1, b, pad = 0) {
  return ax0 < b.maxX + pad && ax1 > b.minX - pad && az0 < b.maxZ + pad && az1 > b.minZ - pad;
}

function isAreaFree(x0, x1, z0, z1, boxes, drivablePolys, pad = 0.6) {
  for (let i = 0; i < drivablePolys.length; i++) {
    if (boxOverlaps(x0, x1, z0, z1, drivablePolys[i], 0.8)) return false;
  }
  for (let i = 0; i < LANDMARK_RESERVE_BOXES.length; i++) {
    if (boxOverlaps(x0, x1, z0, z1, LANDMARK_RESERVE_BOXES[i], pad)) return false;
  }
  for (let i = 0; i < boxes.length; i++) {
    if (boxOverlaps(x0, x1, z0, z1, boxes[i], pad)) return false;
  }
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  if (isNearSafetyZone(cx, cz, Math.max(x1 - x0, z1 - z0) * 0.5 + 0.8)) return false;
  return true;
}

function isSpotClear(x, z, r, boxes, circles, drivablePolys) {
  if (isPointInPolyList(x, z, drivablePolys, -(r + 0.55))) return false;
  if (isNearSafetyZone(x, z, r)) return false;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const cx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x;
    const cz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < (r + 0.35) * (r + 0.35)) return false;
  }
  for (let i = 0; i < circles.length; i++) {
    const c = circles[i];
    const dx = x - c.x;
    const dz = z - c.z;
    const minD = r + (c.r || 0.4) + 0.35;
    if (dx * dx + dz * dz < minD * minD) return false;
  }
  return true;
}

const PARKED_CAR_MODELS = Object.freeze(['hatchback', 'sedan', 'van']);
const PARKED_CAR_TINTS = Object.freeze([0xffffff, 0xf2dec0, 0xd8e6f0, 0xebcfc2]);

export function populateStreetFurnitureAndParking(ctx) {
  const {
    graph, layout, rng, sqReserves, allWallBoxes, allCircles,
    incChunkCollider, chunkColliderCounts, maxCollidersPerChunk,
    benches, extraPlanters, bins, hydrants, signPoles, awnings,
    olives, bushes, bougainvilleas, parkedCars, parkingBays, pocketBeds,
  } = ctx;

  const drivablePolys = graph.drivablePolys || [];
  const drivableCheck = (x, z, r) => isSpotClear(x, z, r, allWallBoxes, allCircles, drivablePolys);

  const tryAddCircle = (arr, item, r, camMaxY = 0) => {
    if (!drivableCheck(item.x, item.z, r)) return false;
    if (!incChunkCollider(item.x, item.z)) return false;
    arr.push(item);
    allCircles.push({ x: item.x, z: item.z, r });
    if (camMaxY > 0) layout.camCircles?.push({ x: item.x, z: item.z, r, maxY: camMaxY });
    return true;
  };

  const tryAddBoxCollider = (minX, maxX, minZ, maxZ, maxY, blockId) => {
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    if (!incChunkCollider(cx, cz)) return null;
    const box = { minX, maxX, minY: 0.0, maxY, minZ, maxZ, blockId, isPropBox: true };
    allWallBoxes.push(box);
    return box;
  };

  // 1. Static Edge Parking Bays & Parked Cars tucked into recessed perimeter building gaps (clear of roads & sidewalks)
  const baySpecs = [];
  for (let b = 0; b < graph.blocks.length; b++) {
    const blk = graph.blocks[b];
    if (blk.isEdgeStrip) {
      for (let z = blk.buildMinZ + 12; z <= blk.buildMaxZ - 12; z += 24) {
        baySpecs.push({ blk, x: blk.buildMinX + 0.8, z, rotY: 0, hx: 1.05, hz: 2.35 });
      }
      continue;
    }
    for (let z = blk.buildMinZ + 14; z <= blk.buildMaxZ - 14; z += 22) {
      baySpecs.push({ blk, x: blk.buildMinX + 1.25, z, rotY: 0, hx: 1.05, hz: 2.35 });
      baySpecs.push({ blk, x: blk.buildMaxX - 1.25, z: z + 8, rotY: Math.PI, hx: 1.05, hz: 2.35 });
    }
    for (let x = blk.buildMinX + 18; x <= blk.buildMaxX - 18; x += 24) {
      baySpecs.push({ blk, x, z: blk.buildMinZ + 1.25, rotY: Math.PI * 0.5, hx: 2.35, hz: 1.05 });
      baySpecs.push({ blk, x: x + 8, z: blk.buildMaxZ - 1.25, rotY: -Math.PI * 0.5, hx: 2.35, hz: 1.05 });
    }
  }

  for (let i = 0; i < baySpecs.length && parkedCars.length < 44; i++) {
    const sp = baySpecs[i];
    if (isNearIntersectionOrCrosswalk(sp.x, sp.z, 14.0)) continue;
    const x0 = sp.x - sp.hx - 0.4;
    const x1 = sp.x + sp.hx + 0.4;
    const z0 = sp.z - sp.hz - 0.4;
    const z1 = sp.z + sp.hz + 0.4;
    if (!isAreaFree(x0, x1, z0, z1, allWallBoxes, drivablePolys, 0.75)) continue;
    const ch = getChunkGridCoords(sp.x, sp.z, CHUNK_CONFIG.size);
    if ((chunkColliderCounts.get(ch.id) || 0) + 2 >= maxCollidersPerChunk) continue;

    const carBox = tryAddBoxCollider(sp.x - sp.hx, sp.x + sp.hx, sp.z - sp.hz, sp.z + sp.hz, 1.85, sp.blk.id);
    if (!carBox) continue;
    const tier = i % 5 < 3 ? 0 : i % 5 === 3 ? 1 : 2;
    const model = PARKED_CAR_MODELS[i % PARKED_CAR_MODELS.length];
    const tint = PARKED_CAR_TINTS[rng.int(0, PARKED_CAR_TINTS.length - 1)];
    const bayPad = { x: sp.x, z: sp.z, w: sp.hx * 2 + 0.7, d: sp.hz * 2 + 0.7, rotY: sp.rotY, blockId: sp.blk.id };
    parkingBays.push(bayPad);
    parkedCars.push({
      x: sp.x, y: 0.12, z: sp.z, rotY: sp.rotY + rng.range(-0.04, 0.04),
      model, tint, tier, box: carBox, blockId: sp.blk.id,
    });
  }

  // 2. Sidewalk Furniture (benches, bins, hydrants, signPoles, planters) placed 1.25 m inside curb leaving >= 2.3 m walk lane
  for (let b = 0; b < graph.blocks.length; b++) {
    const blk = graph.blocks[b];
    if (blk.isEdgeStrip) continue;
    const rails = [
      { axis: 'z', fixed: blk.minX + 1.25, min: blk.minZ + 14, max: blk.maxZ - 14, rotY: Math.PI * 0.5 },
      { axis: 'z', fixed: blk.maxX - 1.25, min: blk.minZ + 14, max: blk.maxZ - 14, rotY: -Math.PI * 0.5 },
      { axis: 'x', fixed: blk.minZ + 1.25, min: blk.minX + 14, max: blk.maxX - 14, rotY: 0 },
      { axis: 'x', fixed: blk.maxZ - 1.25, min: blk.minX + 14, max: blk.maxX - 14, rotY: Math.PI },
    ];
    for (let r = 0; r < rails.length; r++) {
      const rl = rails[r];
      let idx = 0;
      for (let pos = rl.min; pos <= rl.max; pos += 26) {
        const x = rl.axis === 'z' ? rl.fixed : pos;
        const z = rl.axis === 'z' ? pos : rl.fixed;
        if (isNearIntersectionOrCrosswalk(x, z, 11.5)) { idx += 1; continue; }
        const kind = (idx + r + b) % 5;
        if (kind === 0) {
          tryAddCircle(benches, { x, y: 0.12, z, rotY: rl.rotY, tier: 0, blockId: blk.id }, 0.65);
        } else if (kind === 1) {
          tryAddCircle(bins, { x, y: 0.12, z, rotY: rl.rotY, tier: 0, blockId: blk.id }, 0.34);
        } else if (kind === 2) {
          tryAddCircle(extraPlanters, { x, y: 0.12, z, scale: 0.95, tier: 1, blockId: blk.id }, 0.58);
        } else if (kind === 3) {
          tryAddCircle(hydrants, { x, y: 0.12, z, tier: 1, blockId: blk.id }, 0.30);
        } else {
          tryAddCircle(signPoles, { x, y: 0.12, z, rotY: rl.rotY, variant: idx % 3, tier: 1, blockId: blk.id }, 0.25, 3.2);
        }
        idx += 1;
      }
    }
  }

  // 3. Pocket Mediterranean Garden Beds & Courtyard Gaps (targets <= 25% empty 4 m cells while preserving walkable alleys)
  for (let b = 0; b < graph.blocks.length; b++) {
    const blk = graph.blocks[b];
    const minX = blk.buildMinX + 4.5;
    const maxX = blk.buildMaxX - 4.5;
    const minZ = blk.buildMinZ + 4.5;
    const maxZ = blk.buildMaxZ - 4.5;
    const stepX = 8.6;
    const stepZ = 8.6;

    for (let px = minX; px <= maxX; px += stepX) {
      for (let pz = minZ; pz <= maxZ; pz += stepZ) {
        const hw = 3.0;
        const hd = 3.0;
        const x0 = px - hw;
        const x1 = px + hw;
        const z0 = pz - hd;
        const z1 = pz + hd;
        let sqHit = false;
        for (let s = 0; s < sqReserves.length; s++) {
          if (boxOverlaps(x0, x1, z0, z1, sqReserves[s], 0.9)) { sqHit = true; break; }
        }
        if (sqHit) continue;
        if (!isAreaFree(x0, x1, z0, z1, allWallBoxes, drivablePolys, 0.68)) continue;

        const bw = hw * 2 - 0.5;
        const bd = hd * 2 - 0.5;
        const tier = rng.next() < 0.6 ? 0 : (rng.next() < 0.5 ? 1 : 2);
        const kind = (pocketBeds.length + rng.int(0, 3)) % 3;
        pocketBeds.push({ x: px, y: 0.12, z: pz, w: bw, d: bd, kind, tier, blockId: blk.id });

        // Multi-plant Mediterranean bed composition (5-8 mixed shrubs, herbs, olive & bougainvillea)
        const bedOffsets = [
          [1.45, -1.35, 0.88], [-1.35, 1.25, 0.92], [-1.40, -1.20, 0.72],
          [1.35, 1.15, 0.96], [0.15, -1.55, 0.66], [0.25, 1.50, 0.68],
        ];
        if (kind === 0) {
          if (!tryAddCircle(olives, { x: px, y: 0.12, z: pz, rotY: rng.range(0, 6.28), scale: rng.range(0.85, 1.15), tier, blockId: blk.id }, 0.72, 3.8)) {
            bushes.push({ x: px, y: 0.12, z: pz, scale: rng.range(1.0, 1.25), rotY: rng.range(0, 6.28), tier, blockId: blk.id });
          }
        } else if (kind === 1) {
          tryAddCircle(benches, { x: px - 0.8, y: 0.12, z: pz, rotY: (rng.int(0, 1) * Math.PI) * 0.5, tier, blockId: blk.id }, 0.78);
        } else {
          tryAddCircle(extraPlanters, { x: px, y: 0.12, z: pz, scale: 1.0, tier, blockId: blk.id }, 0.64);
        }
        const plantCount = 5 + rng.int(0, 1);
        for (let pi = 0; pi < plantCount; pi++) {
          const [ox, oz, sc] = bedOffsets[pi];
          const pTier = pi < 2 ? tier : (pi % 2 === 0 ? 1 : 2);
          if (bougainvilleas && (pi === 2 || pi === 4)) {
            bougainvilleas.push({ x: px + ox, y: 0.34, z: pz + oz, scale: sc * 0.74, rotY: rng.range(0, 6.28), tier: pTier, blockId: blk.id });
          } else {
            bushes.push({ x: px + ox, y: 0.16, z: pz + oz, scale: sc, rotY: rng.range(0, 6.28), tier: pTier, blockId: blk.id });
          }
        }
      }
    }
  }

  // 4. Ground-floor Shop Awnings along perimeter street-facing buildings
  const awningColors = [0x2d5b7a, 0xc85430, 0x536b47, 0xf0e1c4];
  for (let i = 0; i < layout.buildings.length; i++) {
    const bd = layout.buildings[i];
    if (!bd.edgeKey) continue;
    if (!bd.isCom && i % 2 !== 0) continue;
    const isWest = bd.edgeKey.endsWith(':west') || bd.edgeKey.endsWith(':edge');
    const isEast = bd.edgeKey.endsWith(':east');
    const isSouth = bd.edgeKey.endsWith(':south');
    const isNorth = bd.edgeKey.endsWith(':north');
    let ax = bd.x;
    let az = bd.z;
    let rotY = 0;
    if (isWest) { ax = bd.box.minX - 0.85; rotY = -Math.PI * 0.5; }
    else if (isEast) { ax = bd.box.maxX + 0.85; rotY = Math.PI * 0.5; }
    else if (isSouth) { az = bd.box.minZ - 0.85; rotY = Math.PI; }
    else if (isNorth) { az = bd.box.maxZ + 0.85; rotY = 0; }
    else continue;
    if (isNearSafetyZone(ax, az, 4.5)) continue;
    awnings.push({
      x: ax, y: 2.75, z: az, rotY,
      width: Math.min(4.6, Math.max(2.8, (isWest || isEast ? (bd.box.maxZ - bd.box.minZ) : (bd.box.maxX - bd.box.minX)) * 0.52)),
      depth: 1.75,
      color: awningColors[i % awningColors.length],
      tier: i % 3 === 0 ? 0 : 1,
      blockId: bd.blockId,
    });
  }
}
