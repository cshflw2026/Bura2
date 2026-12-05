/**
 * Pure seeded generator for overhead Adriatic laundry lines and facade architectural accents
 * (balconies, flower boxes, painted shutters, terracotta chimneys, roof ridges, AC boxes).
 * Zero DOM, zero WebGL, zero Math.random().
 */

import { isPointInPolyList } from './road-graph.js';
import { isNearSafetyZone } from './district-furniture.js';
import { generateFacadeWallDetails } from './facade-rules.js';

const SHUTTER_COLORS = Object.freeze([0x2d5b7a, 0x536b47, 0x6b4931]);
const LAUNDRY_COLORS = Object.freeze([
  0xf4ead5, // warm cream sheet
  0xe4947a, // coral terracotta towel
  0x7aa7c7, // coastal sky shirt
  0xd9c589, // bleached ochre linen
  0xc85430, // Adriatic terracotta cloth
  0xfff8ec, // crisp white shirt
]);

function segmentHitsDrivable(x1, z1, x2, z2, drivablePolys) {
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    if (isPointInPolyList(x, z, drivablePolys, 0.9)) return true;
  }
  return false;
}

function getExposedWallFaces(bd) {
  const bx0 = bd.box.minX;
  const bx1 = bd.box.maxX;
  const bz0 = bd.box.minZ;
  const bz1 = bd.box.maxZ;
  const cx = (bx0 + bx1) * 0.5;
  const cz = (bz0 + bz1) * 0.5;
  const spanX = bx1 - bx0;
  const spanZ = bz1 - bz0;

  if (bd.edgeKey.endsWith(':west') || bd.edgeKey.endsWith(':edge')) {
    return [
      { x: bx0, z: cz, rotY: -Math.PI * 0.5, nx: -1, nz: 0, width: spanZ, front: true },
      { x: bx1, z: cz, rotY: Math.PI * 0.5, nx: 1, nz: 0, width: spanZ, front: false },
    ];
  }
  if (bd.edgeKey.endsWith(':east')) {
    return [
      { x: bx1, z: cz, rotY: Math.PI * 0.5, nx: 1, nz: 0, width: spanZ, front: true },
      { x: bx0, z: cz, rotY: -Math.PI * 0.5, nx: -1, nz: 0, width: spanZ, front: false },
    ];
  }
  if (bd.edgeKey.endsWith(':south')) {
    return [
      { x: cx, z: bz0, rotY: Math.PI, nx: 0, nz: -1, width: spanX, front: true },
      { x: cx, z: bz1, rotY: 0, nx: 0, nz: 1, width: spanX, front: false },
    ];
  }
  if (bd.edgeKey.endsWith(':north')) {
    return [
      { x: cx, z: bz1, rotY: 0, nx: 0, nz: 1, width: spanX, front: true },
      { x: cx, z: bz0, rotY: Math.PI, nx: 0, nz: -1, width: spanX, front: false },
    ];
  }

  // Interior courtyard building: expose south and east/west faces
  return [
    { x: cx, z: bz1, rotY: 0, nx: 0, nz: 1, width: spanX, front: true },
    { x: bx0, z: cz, rotY: -Math.PI * 0.5, nx: -1, nz: 0, width: spanZ, front: false },
  ];
}

export function generateLaundryAndFacadeDetails(graph, layout, rng, awnings = []) {
  const drivablePolys = graph.drivablePolys || [];
  const buildings = layout.buildings || [];

  const laundryLines = [];
  const balconies = [];
  const shutters = [];
  const chimneys = [];
  const acUnits = [];
  const roofRidges = [];

  // 1. Overhead Laundry Lines across narrow interior alleys & courtyard spans (6..14 m, y = 4.6..6.0 m)
  const byBlock = new Map();
  for (let i = 0; i < buildings.length; i++) {
    const bd = buildings[i];
    let arr = byBlock.get(bd.blockId);
    if (!arr) { arr = []; byBlock.set(bd.blockId, arr); }
    arr.push(bd);
  }

  const usedAnchorPairs = new Set();
  for (const [, list] of byBlock.entries()) {
    for (let i = 0; i < list.length && laundryLines.length < 96; i++) {
      const a = list[i];
      const ah = a.box.maxY - a.box.minY;
      if (ah < 7.5) continue;

      let best = null;
      let bestDist = 14.2;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const bh = b.box.maxY - b.box.minY;
        if (bh < 7.5) continue;

        // Closest wall-to-wall span between axis-aligned boxes
        const ax = a.x;
        const az = a.z;
        const bx = b.x;
        const bz = b.z;
        const dxCenter = bx - ax;
        const dzCenter = bz - az;
        if (Math.abs(dxCenter) > 26 || Math.abs(dzCenter) > 26) continue;

        let x1, z1, x2, z2;
        if (Math.abs(dxCenter) >= Math.abs(dzCenter)) {
          x1 = dxCenter > 0 ? a.box.maxX - 0.05 : a.box.minX + 0.05;
          x2 = dxCenter > 0 ? b.box.minX + 0.05 : b.box.maxX - 0.05;
          const midZ = Math.max(Math.max(a.box.minZ + 1.5, b.box.minZ + 1.5), Math.min(Math.min(a.box.maxZ - 1.5, b.box.maxZ - 1.5), (az + bz) * 0.5));
          if (midZ < a.box.minZ + 0.8 || midZ > a.box.maxZ - 0.8 || midZ < b.box.minZ + 0.8 || midZ > b.box.maxZ - 0.8) continue;
          z1 = midZ;
          z2 = midZ;
        } else {
          z1 = dzCenter > 0 ? a.box.maxZ - 0.05 : a.box.minZ + 0.05;
          z2 = dzCenter > 0 ? b.box.minZ + 0.05 : b.box.maxZ - 0.05;
          const midX = Math.max(Math.max(a.box.minX + 1.5, b.box.minX + 1.5), Math.min(Math.min(a.box.maxX - 1.5, b.box.maxX - 1.5), (ax + bx) * 0.5));
          if (midX < a.box.minX + 0.8 || midX > a.box.maxX - 0.8 || midX < b.box.minX + 0.8 || midX > b.box.maxX - 0.8) continue;
          x1 = midX;
          x2 = midX;
        }

        const span = Math.hypot(x2 - x1, z2 - z1);
        if (span < 5.6 || span > 14.0) continue;
        if (segmentHitsDrivable(x1, z1, x2, z2, drivablePolys)) continue;
        if (isNearSafetyZone((x1 + x2) * 0.5, (z1 + z2) * 0.5, 4.0)) continue;

        if (span < bestDist) {
          bestDist = span;
          best = { j, x1, z1, x2, z2, span, minH: Math.min(ah, bh) };
        }
      }

      if (!best) continue;
      const pairKey = `${a.blockId}:${i}:${best.j}`;
      if (usedAnchorPairs.has(pairKey)) continue;
      usedAnchorPairs.add(pairKey);

      const y = Math.min(best.minH - 2.0, rng.range(4.75, 5.95));
      if (y < 4.6) continue;

      const count = rng.int(3, 5);
      const panels = [];
      for (let p = 0; p < count; p++) {
        const t = (p + 0.75) / (count + 0.5);
        panels.push({
          t,
          w: rng.range(0.52, 0.84),
          h: rng.range(0.68, 1.08),
          color: LAUNDRY_COLORS[rng.int(0, LAUNDRY_COLORS.length - 1)],
        });
      }

      laundryLines.push({
        blockId: a.blockId,
        x1: best.x1,
        z1: best.z1,
        x2: best.x2,
        z2: best.z2,
        y,
        span: best.span,
        rotY: Math.atan2(best.x2 - best.x1, best.z2 - best.z1),
        sag: 0.22 + best.span * 0.025,
        panels,
        tier: rng.next() < 0.6 ? 0 : rng.next() < 0.5 ? 1 : 2,
      });
    }
  }

  // 2. Facade Architectural Details: Balconies, Painted Wooden Shutters, Chimneys, AC Boxes
  const FLAT_WALL_MODELS = new Set(['bComA', 'bComD']);
  const CHIMNEY_MODELS = new Set(['bSubA', 'bSubC', 'bComA', 'bComD']);
  for (let i = 0; i < buildings.length; i++) {
    const bd = buildings[i];
    const minY = bd.box.minY || 0.12;
    const maxY = bd.box.maxY || 9.0;
    const h = maxY - minY;
    const faces = getExposedWallFaces(bd);
    const shutterCol = SHUTTER_COLORS[(i + bd.pal) % SHUTTER_COLORS.length];
    const isFlatWall = FLAT_WALL_MODELS.has(bd.modelKey);

    // Balconies & painted window shutters on flat-walled commercial townhouse facades only
    const front = faces[0];
    if (isFlatWall && front && front.width >= 5.2) {
      if (h >= 8.8 && i % 4 !== 3) {
        const by = minY + Math.min(4.6, h * 0.40);
        const bw = Math.min(3.2, front.width * 0.34);
        const bx = front.x + front.nx * 0.40;
        const bz = front.z + front.nz * 0.40;
        balconies.push({
          blockId: bd.blockId,
          buildingIdx: i,
          x: bx,
          y: by,
          z: bz,
          rotY: front.rotY,
          width: bw,
          depth: 0.90,
          hasFlowerPot: rng.next() < 0.72,
          potOffset: rng.range(-bw * 0.24, bw * 0.24),
        });
      }

      if (h >= 8.8) {
        const sy = minY + Math.min(h - 1.6, Math.max(6.25, h * 0.56));
        const tx = Math.cos(front.rotY);
        const tz = -Math.sin(front.rotY);
        const offLimit = Math.min(front.width * 0.34, Math.max(2.35, front.width * 0.28));
        for (const s of [-offLimit, offLimit]) {
          const wx = front.x + front.nx * 0.05 + tx * s;
          const wz = front.z + front.nz * 0.05 + tz * s;
          shutters.push({
            blockId: bd.blockId,
            buildingIdx: i,
            x: wx,
            y: sy,
            z: wz,
            rotY: front.rotY,
            color: shutterCol,
            gap: 0.92,
          });
        }
      }
    }

    // Side/Rear AC compressor boxes on flat walls
    const back = faces[1];
    if (isFlatWall && back && h >= 8.0 && i % 3 !== 2) {
      const ay = minY + 3.2 + (i % 3) * 0.65;
      acUnits.push({
        blockId: bd.blockId,
        buildingIdx: i,
        x: back.x + back.nx * 0.14,
        y: ay,
        z: back.z + back.nz * 0.14,
        rotY: back.rotY,
      });
    }

    // Terracotta Chimneys rooted deep inside solid center roof geometry (never floating on stepped wings)
    if (CHIMNEY_MODELS.has(bd.modelKey)) {
      const baseY = minY + h * 0.72;
      const topY = maxY + rng.range(0.35, 0.75);
      chimneys.push({
        blockId: bd.blockId,
        x: bd.x + rng.range(-0.45, 0.45),
        y: baseY,
        z: bd.z + rng.range(-0.45, 0.45),
        h: Math.max(1.2, topY - baseY),
      });
    }
  }

  const { wallDetails, wallAuditFaces } = generateFacadeWallDetails(
    buildings,
    { awnings, balconies, shutters, acUnits },
    rng
  );

  return {
    laundryLines,
    balconies,
    shutters,
    chimneys,
    acUnits,
    roofRidges,
    wallDetails,
    wallAuditFaces,
  };
}

export function computeWindAmplitudes(tierId) {
  if (tierId === 'low') return { laundryAmp: 0.0, foliageAmp: 0.38 };
  if (tierId === 'medium') return { laundryAmp: 0.72, foliageAmp: 0.75 };
  return { laundryAmp: 1.0, foliageAmp: 1.0 };
}

export function computeTierCounts(total) {
  const n = Math.max(0, total | 0);
  if (n === 0) return { low: 0, medium: 0, high: 0 };
  const low = Math.max(1, Math.min(n, Math.round(n * 0.6)));
  const medium = Math.max(low, Math.min(n, Math.round(n * 0.8)));
  return { low, medium, high: n };
}
