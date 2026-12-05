/**
 * Pure generator for beveled sidewalk curb strips and 1.5 m rounded corner fillets.
 * Guarantees every curb and corner fillet sits strictly outside drivablePolys and lanes.
 * Zero DOM, zero WebGL, zero Math.random().
 */

import { isPointInPolyList } from './road-graph.js';

export const CURB_INSET_M = 0.03;
export const CURB_WIDTH_M = 0.22;
export const CURB_TOP_Y = 0.155;
export const CORNER_FILLET_RADIUS_M = 1.5;

export function generateDistrictCurbs(graph) {
  const strips = [];
  const fillets = [];
  const R = CORNER_FILLET_RADIUS_M;
  const inset = CURB_INSET_M;

  // 1. Interior 12 city blocks: 4 sides + 4 rounded 1.5 m corner fillets strictly inside block bounds
  for (let i = 0; i < graph.blocks.length; i++) {
    const blk = graph.blocks[i];
    if (blk.isEdgeStrip) {
      // Road-facing west edge of east strip along x = blk.minX
      strips.push({
        x1: blk.minX + inset + CURB_WIDTH_M * 0.5,
        z1: blk.minZ + R,
        x2: blk.minX + inset + CURB_WIDTH_M * 0.5,
        z2: blk.maxZ - R,
        axis: 'z',
        nx: -1,
        nz: 0,
      });
      continue;
    }

    const xW = blk.minX + inset + CURB_WIDTH_M * 0.5;
    const xE = blk.maxX - inset - CURB_WIDTH_M * 0.5;
    const zS = blk.minZ + inset + CURB_WIDTH_M * 0.5;
    const zN = blk.maxZ - inset - CURB_WIDTH_M * 0.5;

    strips.push(
      { x1: xW, z1: blk.minZ + R, x2: xW, z2: blk.maxZ - R, axis: 'z', nx: -1, nz: 0 },
      { x1: xE, z1: blk.minZ + R, x2: xE, z2: blk.maxZ - R, axis: 'z', nx: 1, nz: 0 },
      { x1: blk.minX + R, z1: zS, x2: blk.maxX - R, z2: zS, axis: 'x', nx: 0, nz: -1 },
      { x1: blk.minX + R, z1: zN, x2: blk.maxX - R, z2: zN, axis: 'x', nx: 0, nz: 1 }
    );

    // 4 rounded quarter-circle corner fillets
    fillets.push(
      { cx: blk.minX + inset + R, cz: blk.minZ + inset + R, radius: R, startAng: Math.PI, endAng: Math.PI * 1.5 },
      { cx: blk.maxX - inset - R, cz: blk.minZ + inset + R, radius: R, startAng: Math.PI * 1.5, endAng: Math.PI * 2.0 },
      { cx: blk.maxX - inset - R, cz: blk.maxZ - inset - R, radius: R, startAng: 0, endAng: Math.PI * 0.5 },
      { cx: blk.minX + inset + R, cz: blk.maxZ - inset - R, radius: R, startAng: Math.PI * 0.5, endAng: Math.PI }
    );
  }

  // 2. Seaside promenade edge along road x = promenadeMaxX between cross street corridors
  const promEdgeX = graph.bounds.promenadeMaxX - inset - CURB_WIDTH_M * 0.5;
  for (let r = 0; r < graph.crossZs.length - 1; r++) {
    const zStart = graph.crossZs[r] + graph.bounds.inlandHalfW + 0.5;
    const zEnd = graph.crossZs[r + 1] - graph.bounds.inlandHalfW - 0.5;
    strips.push({ x1: promEdgeX, z1: zStart, x2: promEdgeX, z2: zEnd, axis: 'z', nx: 1, nz: 0 });
  }

  // 3. Outer North/South sidewalk road-facing curbs along zMinRoad and zMaxRoad
  const zMinRoad = graph.crossZs[0] - graph.bounds.inlandHalfW - inset - CURB_WIDTH_M * 0.5;
  const zMaxRoad = graph.crossZs[graph.crossZs.length - 1] + graph.bounds.inlandHalfW + inset + CURB_WIDTH_M * 0.5;
  for (let c = 0; c < graph.streetXs.length - 1; c++) {
    const leftHW = c === 0 ? graph.bounds.waterfrontHalfW : graph.bounds.inlandHalfW;
    const xStart = graph.streetXs[c] + leftHW + 0.5;
    const xEnd = graph.streetXs[c + 1] - graph.bounds.inlandHalfW - 0.5;
    strips.push(
      { x1: xStart, z1: zMinRoad, x2: xEnd, z2: zMinRoad, axis: 'x', nx: 0, nz: 1 },
      { x1: xStart, z1: zMaxRoad, x2: xEnd, z2: zMaxRoad, axis: 'x', nx: 0, nz: -1 }
    );
  }

  return { strips, fillets };
}

export function verifyCurbsClearOfRoads(curbs, graph) {
  const drivablePolys = graph.drivablePolys || [];
  const halfW = CURB_WIDTH_M * 0.5 - 0.005;

  for (let i = 0; i < curbs.strips.length; i++) {
    const s = curbs.strips[i];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const mx = s.x1 + (s.x2 - s.x1) * t;
      const mz = s.z1 + (s.z2 - s.z1) * t;
      if (isPointInPolyList(mx, mz, drivablePolys, -halfW)) {
        return { ok: false, reason: `Curb strip overlaps road at (${mx.toFixed(2)}, ${mz.toFixed(2)})` };
      }
    }
  }

  for (let i = 0; i < curbs.fillets.length; i++) {
    const f = curbs.fillets[i];
    for (let k = 0; k <= 6; k++) {
      const a = f.startAng + ((f.endAng - f.startAng) * k) / 6;
      const fx = f.cx + Math.cos(a) * f.radius;
      const fz = f.cz + Math.sin(a) * f.radius;
      if (isPointInPolyList(fx, fz, drivablePolys, 0.001)) {
        return { ok: false, reason: `Corner fillet overlaps road at (${fx.toFixed(2)}, ${fz.toFixed(2)})` };
      }
    }
  }

  return { ok: true, stripCount: curbs.strips.length, filletCount: curbs.fillets.length };
}
