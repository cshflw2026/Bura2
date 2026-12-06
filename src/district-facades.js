/**
 * Pure seeded generator for overhead Adriatic laundry lines and facade architectural accents
 * (balconies, flower boxes, painted shutters, terracotta chimneys, roof ridges, AC boxes).
 * Zero DOM, zero WebGL, zero Math.random().
 */

import { isPointInPolyList } from './road-graph.js';
import { isNearSafetyZone } from './district-furniture.js';
import { FACADE_OPENING_MARGIN_M, rectsWithinMargin } from './kit-openings.js';
import {
  getBuildingWallFaces,
  buildFaceReservedZones,
  generateFacadeWallDetails,
} from './facade-rules.js';

const SHUTTER_COLORS = Object.freeze([0x2d5b7a, 0x536b47, 0x6b4931]);
const LAUNDRY_COLORS = Object.freeze([
  0xf4ead5, // warm cream sheet
  0xe4947a, // coral terracotta towel
  0x7aa7c7, // coastal sky shirt
  0xd9c589, // bleached ochre linen
  0xc85430, // Adriatic terracotta cloth
  0xfff8ec, // crisp white shirt
]);
const OPENING_PAD_M = FACADE_OPENING_MARGIN_M + 0.03;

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

function isRectClearOnFace(rect, W, wallH, reserved, placed) {
  if (rect.u0 < 0.24 || rect.u1 > W - 0.24) return false;
  if (rect.y0 < 0.15 || rect.y1 > wallH - 0.20) return false;
  for (let i = 0; i < reserved.length; i++) {
    if (rectsWithinMargin(rect, reserved[i], OPENING_PAD_M)) return false;
  }
  for (let i = 0; i < placed.length; i++) {
    if (rectsWithinMargin(rect, placed[i], 0.18)) return false;
  }
  return true;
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

        const dxCenter = b.x - a.x;
        const dzCenter = b.z - a.z;
        if (Math.abs(dxCenter) > 26 || Math.abs(dzCenter) > 26) continue;

        let x1, z1, x2, z2;
        if (Math.abs(dxCenter) >= Math.abs(dzCenter)) {
          x1 = dxCenter > 0 ? a.box.maxX - 0.05 : a.box.minX + 0.05;
          x2 = dxCenter > 0 ? b.box.minX + 0.05 : b.box.maxX - 0.05;
          const midZ = Math.max(Math.max(a.box.minZ + 1.5, b.box.minZ + 1.5), Math.min(Math.min(a.box.maxZ - 1.5, b.box.maxZ - 1.5), (a.z + b.z) * 0.5));
          if (midZ < a.box.minZ + 0.8 || midZ > a.box.maxZ - 0.8 || midZ < b.box.minZ + 0.8 || midZ > b.box.maxZ - 0.8) continue;
          z1 = midZ;
          z2 = midZ;
        } else {
          z1 = dzCenter > 0 ? a.box.maxZ - 0.05 : a.box.minZ + 0.05;
          z2 = dzCenter > 0 ? b.box.minZ + 0.05 : b.box.maxZ - 0.05;
          const midX = Math.max(Math.max(a.box.minX + 1.5, b.box.minX + 1.5), Math.min(Math.min(a.box.maxX - 1.5, b.box.maxX - 1.5), (a.x + b.x) * 0.5));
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
        x1: best.x1, z1: best.z1, x2: best.x2, z2: best.z2, y,
        span: best.span,
        rotY: Math.atan2(best.x2 - best.x1, best.z2 - best.z1),
        sag: 0.22 + best.span * 0.025,
        panels,
        tier: rng.next() < 0.6 ? 0 : rng.next() < 0.5 ? 1 : 2,
      });
    }
  }

  // 2. Facade Architectural Details strictly validated against baked kit openings & awnings
  const CHIMNEY_MODELS = new Set(['bSubA', 'bSubC', 'bComA', 'bComD']);
  for (let i = 0; i < buildings.length; i++) {
    const bd = buildings[i];
    const minY = bd.box.minY || 0.12;
    const maxY = bd.box.maxY || 9.0;
    const h = maxY - minY;
    const faces = getBuildingWallFaces(bd);
    const shutterCol = SHUTTER_COLORS[(i + bd.pal) % SHUTTER_COLORS.length];

    let placedBalcony = false;
    let placedAc = false;

    for (let f = 0; f < faces.length; f++) {
      const face = faces[f];
      const W = face.width;
      if (W < 3.6) continue;
      const reserved = buildFaceReservedZones(bd, face, awnings);
      const placedOnFace = [];

      // Try placing a stone balcony on blank wall segments well above street level (y >= 2.25 m)
      if (!placedBalcony && face.wallH >= 3.8 && W >= 4.8) {
        const bw = Math.min(3.0, W * 0.34);
        const uCandidates = [0.5, 0.72, 0.28];
        const yCandidates = face.hasUpper
          ? [2.52, 2.38]
          : [Math.min(face.wallH - 1.22, 3.05), 2.42];
        for (const uFrac of uCandidates) {
          if (placedBalcony) break;
          for (const yBase of yCandidates) {
            const uCenter = W * uFrac;
            const rect = {
              u0: uCenter - bw * 0.5,
              u1: uCenter + bw * 0.5,
              y0: yBase - 0.15,
              y1: yBase + 0.95,
            };
            if (!isRectClearOnFace(rect, W, face.wallH, reserved, placedOnFace)) continue;
            const localU = uCenter - W * 0.5;
            balconies.push({
              blockId: bd.blockId,
              buildingIdx: i,
              x: face.x + face.tx * localU + face.nx * 0.40,
              y: minY + yBase,
              z: face.z + face.tz * localU + face.nz * 0.40,
              rotY: face.rotY,
              width: bw,
              depth: 0.90,
              hasFlowerPot: rng.next() < 0.72,
              potOffset: rng.range(-bw * 0.24, bw * 0.24),
            });
            placedOnFace.push(rect);
            placedBalcony = true;
            break;
          }
        }
      }

      // Place painted louvered shutter windows strictly on blank plaster piers
      const shutterW = 1.62;
      const shutterH = 1.26;
      const uPiers = [0.24, 0.76, 0.50, 0.18, 0.82];
      const yPiers = face.hasUpper
        ? [1.82, 2.15]
        : [Math.min(face.wallH - 0.92, 1.85), Math.min(face.wallH - 0.92, 2.75)];
      let faceShutters = 0;
      for (const uFrac of uPiers) {
        if (faceShutters >= 2) break;
        for (const syLocal of yPiers) {
          const uCenter = W * uFrac;
          const rect = {
            u0: uCenter - shutterW * 0.5,
            u1: uCenter + shutterW * 0.5,
            y0: syLocal - shutterH * 0.5,
            y1: syLocal + shutterH * 0.5,
          };
          if (!isRectClearOnFace(rect, W, face.wallH, reserved, placedOnFace)) continue;
          const localU = uCenter - W * 0.5;
          shutters.push({
            blockId: bd.blockId,
            buildingIdx: i,
            x: face.x + face.tx * localU + face.nx * 0.05,
            y: minY + syLocal,
            z: face.z + face.tz * localU + face.nz * 0.05,
            rotY: face.rotY,
            color: shutterCol,
            gap: 0.92,
          });
          placedOnFace.push(rect);
          faceShutters += 1;
          break;
        }
      }

      // Place AC compressor boxes on non-front blank piers
      if (!placedAc && !face.front && i % 2 === 0 && face.wallH >= 3.0) {
        for (const uFrac of [0.80, 0.20, 0.50]) {
          const uCenter = W * uFrac;
          const ayLocal = Math.min(face.wallH - 0.55, 2.35);
          const rect = { u0: uCenter - 0.38, u1: uCenter + 0.38, y0: ayLocal - 0.26, y1: ayLocal + 0.26 };
          if (!isRectClearOnFace(rect, W, face.wallH, reserved, placedOnFace)) continue;
          const localU = uCenter - W * 0.5;
          acUnits.push({
            blockId: bd.blockId,
            buildingIdx: i,
            x: face.x + face.tx * localU + face.nx * 0.14,
            y: minY + ayLocal,
            z: face.z + face.tz * localU + face.nz * 0.14,
            rotY: face.rotY,
          });
          placedOnFace.push(rect);
          placedAc = true;
          break;
        }
      }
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
    { awnings, balconies, shutters, acUnits }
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
