/**
 * Pure ground variety generator (paving variants with 0/90/180/270 rotations & tints,
 * road asphalt repair patches, tar cracks, and lane wear) + pure GPU texture memory calculator.
 * Zero DOM, zero WebGL, zero Math.random().
 */

import { isPointInPolyList } from './road-graph.js';

const PAVING_TINTS = Object.freeze([0xebe1cf, 0xdfd0b4, 0xd4c6ad, 0xe6dcc8, 0xd6ccbe]);

function boxOverlaps(ax0, ax1, az0, az1, b, pad = 0) {
  return ax0 < b.maxX + pad && ax1 > b.minX - pad && az0 < b.maxZ + pad && az1 > b.minZ - pad;
}

export function generateGroundDetails(graph, layout, details, rng) {
  const pavingTiles = [];
  const roadWear = [];
  const drivablePolys = graph.drivablePolys || [];
  const buildings = layout.buildingBoxes || [];

  // 1. Town Squares (trgovi): 4x4 grid of 6.75 m stone tiles (inner ashlar limestone, outer terracotta plaza frame)
  for (let i = 0; i < details.squares.length; i++) {
    const sq = details.squares[i];
    const step = 6.75;
    const start = -1.5 * step;
    for (let ix = 0; ix < 4; ix++) {
      for (let iz = 0; iz < 4; iz++) {
        const isBorder = ix === 0 || ix === 3 || iz === 0 || iz === 3;
        const variant = isBorder ? 2 : 1; // 2 bordered terracotta brick, 1 ashlar limestone
        const rotSteps = rng.int(0, 3);
        pavingTiles.push({
          x: sq.x + start + ix * step,
          y: 0.163,
          z: sq.z + start + iz * step,
          w: Math.min(8.0, step + 0.04),
          d: Math.min(8.0, step + 0.04),
          rotY: rotSteps * (Math.PI * 0.5),
          variant,
          tint: PAVING_TINTS[rng.int(0, PAVING_TINTS.length - 1)],
          tier: 0,
          blockId: sq.blockId,
        });
      }
    }
  }

  // 2. Courtyards: 2x2 grid of 6.2 m tiles cycling bordered cobble (0), bordered terracotta (2), flagstone (3)
  for (let i = 0; i < details.courtyards.length; i++) {
    const c = details.courtyards[i];
    const variant = i % 3 === 0 ? 0 : i % 3 === 1 ? 2 : 3;
    const step = 6.2;
    for (const sx of [-0.5, 0.5]) {
      for (const sz of [-0.5, 0.5]) {
        pavingTiles.push({
          x: c.x + sx * step,
          y: 0.163,
          z: c.z + sz * step,
          w: Math.min(8.0, step + 0.04),
          d: Math.min(8.0, step + 0.04),
          rotY: rng.int(0, 3) * (Math.PI * 0.5),
          variant,
          tint: PAVING_TINTS[rng.int(0, PAVING_TINTS.length - 1)],
          tier: c.tier ?? 0,
          blockId: c.blockId,
        });
      }
    }
  }

  // 3. Open Alley & Courtyard-Perimeter Paving Variety (cobble / flagstone overlays with 90-deg rotations)
  for (let b = 0; b < graph.blocks.length; b++) {
    const blk = graph.blocks[b];
    if (blk.isEdgeStrip) continue;
    for (let px = blk.buildMinX + 4.5; px <= blk.buildMaxX - 4.5; px += 12.4) {
      for (let pz = blk.buildMinZ + 4.5; pz <= blk.buildMaxZ - 4.5; pz += 12.4) {
        if (isPointInPolyList(px, pz, drivablePolys, 0.4)) continue;
        let hit = false;
        for (let k = 0; k < buildings.length; k++) {
          if (boxOverlaps(px - 2.6, px + 2.6, pz - 2.6, pz + 2.6, buildings[k], 0.1)) { hit = true; break; }
        }
        if (hit) continue;
        const variant = rng.next() < 0.55 ? 0 : 3;
        pavingTiles.push({
          x: px,
          y: 0.128,
          z: pz,
          w: 6.2,
          d: 6.2,
          rotY: rng.int(0, 3) * (Math.PI * 0.5),
          variant,
          tint: PAVING_TINTS[rng.int(0, PAVING_TINTS.length - 1)],
          tier: rng.next() < 0.6 ? 0 : 1,
          blockId: blk.id,
        });
      }
    }
  }

  // 4. Asphalt Repair Patches, Tar Cracks, and Subtle Wheel-Rut Wear along road segments
  const segs = graph.undirectedSegments || [];
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const a = graph.nodeById.get(seg.a);
    const b = graph.nodeById.get(seg.b);
    if (!a || !b) continue;
    const isZ = seg.axis === 'z';
    const trimA = (isZ ? a.halfD : a.halfW) + 3.8;
    const trimB = (isZ ? b.halfD : b.halfW) + 3.8;
    const usableLen = seg.length - trimA - trimB;
    if (usableLen < 12) continue;

    const dirSign = isZ ? (b.z > a.z ? 1 : -1) : (b.x > a.x ? 1 : -1);
    const startCoord = (isZ ? a.z : a.x) + dirSign * trimA;
    const fixedCoord = isZ ? a.x : a.z;

    // Subtle wheel-rut strips in both driving lanes
    const rutLen = Math.min(26, usableLen * 0.72);
    const rutMid = startCoord + dirSign * (usableLen * 0.5);
    for (const laneOff of [-1.85, 1.85]) {
      roadWear.push({
        kind: 'rut',
        x: isZ ? fixedCoord + laneOff : rutMid,
        y: 0.004,
        z: isZ ? rutMid : fixedCoord + laneOff,
        w: isZ ? 0.95 : rutLen,
        d: isZ ? rutLen : 0.95,
        rotY: 0,
        color: 0x3b3d41,
      });
    }

    // Seeded asphalt repair patches & tar cracks
    const patchCount = Math.max(1, Math.floor(usableLen / 38));
    for (let p = 0; p < patchCount; p++) {
      const sOff = ((p + 0.35 + rng.range(-0.18, 0.18)) / patchCount) * usableLen;
      const center = startCoord + dirSign * sOff;
      const lat = rng.range(-2.1, 2.1);
      const pw = rng.range(1.9, 3.6);
      const pd = rng.range(2.2, 4.4);
      roadWear.push({
        kind: 'patch',
        x: isZ ? fixedCoord + lat : center,
        y: 0.005,
        z: isZ ? center : fixedCoord + lat,
        w: pw,
        d: pd,
        rotY: rng.range(-0.08, 0.08),
        color: rng.next() < 0.5 ? 0x34363a : 0x3e4045,
      });

      // Tar-sealed crack next to patch
      roadWear.push({
        kind: 'crack',
        x: isZ ? fixedCoord + rng.range(-2.3, 2.3) : center + dirSign * rng.range(-4, 4),
        y: 0.006,
        z: isZ ? center + dirSign * rng.range(-4, 4) : fixedCoord + rng.range(-2.3, 2.3),
        w: 0.09,
        d: rng.range(2.8, 5.4),
        rotY: rng.range(-0.8, 0.8),
        color: 0x24262a,
      });
    }
  }

  return { pavingTiles, roadWear };
}

export function estimateTextureMemoryBytes(descriptors) {
  let totalBytes = 0;
  let maxDim = 0;
  for (let i = 0; i < descriptors.length; i++) {
    const d = descriptors[i];
    const w = Math.max(0, d.width || 0);
    const h = Math.max(0, d.height || 0);
    const ch = d.channels || 4;
    const mipMult = d.mipmaps === false ? 1 : 1.334;
    if (!d.isRenderTarget && (w > maxDim || h > maxDim)) {
      maxDim = Math.max(maxDim, w, h);
    }
    totalBytes += Math.round(w * h * ch * mipMult);
  }
  return {
    totalBytes,
    totalMB: totalBytes / (1024 * 1024),
    maxAssetDim: maxDim,
  };
}
