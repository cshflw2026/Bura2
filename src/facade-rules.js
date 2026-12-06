/**
 * Pure architectural facade placement & non-overlap validation rules.
 * Guarantees no exposed wall face > 8 m has a blank span > 8 m, while enforcing
 * >= 0.30 m clearance from baked GLB openings, doors, eaves, awnings, and siblings.
 * Zero DOM, zero WebGL, zero Math.random().
 */

import {
  FACADE_OPENING_MARGIN_M,
  getFaceBakedOpenings,
  rectsWithinMargin,
} from './kit-openings.js';

export const MAX_BLANK_WALL_SPAN_M = 8.0;

// Exact local ground-floor wall footprints measured from Kenney GLB vertex bounds
export const MODEL_WALL_EXTENTS = Object.freeze({
  bSubA: Object.freeze({ minX: -0.550, maxX: 0.550, minZ: -0.462, maxZ: 0.478, wallTopRatio: 0.52, hasUpper: false }),
  bSubB: Object.freeze({ minX: -0.862, maxX: 0.876, minZ: -0.518, maxZ: 0.518, wallTopRatio: 0.54, hasUpper: false }),
  bSubC: Object.freeze({ minX: -0.643, maxX: 0.613, minZ: -0.462, maxZ: 0.486, wallTopRatio: 0.50, hasUpper: false }),
  bSubD: Object.freeze({ minX: -0.878, maxX: 0.778, minZ: -0.492, maxZ: 0.486, wallTopRatio: 0.50, hasUpper: false }),
  bComA: Object.freeze({ minX: -0.442, maxX: 0.442, minZ: -0.470, maxZ: 0.470, wallTopRatio: 0.88, hasUpper: true }),
  bComD: Object.freeze({ minX: -0.420, maxX: 0.420, minZ: -0.430, maxZ: 0.448, wallTopRatio: 0.86, hasUpper: true, upperFrontInset: 0.038 }),
  bComF: Object.freeze({ minX: -0.420, maxX: 0.420, minZ: -0.407, maxZ: 0.515, wallTopRatio: 0.86, hasUpper: true }),
});

const SIGN_COLORS = Object.freeze([0x184e73, 0x2d5b7a, 0x536b47, 0xb85838]);
const SHUTTER_TINTS = Object.freeze([0x2d5b7a, 0x536b47, 0x6b4931]);
const PLACE_CLEARANCE_M = FACADE_OPENING_MARGIN_M + 0.03;

function rectsOverlap2D(a, b, padU = 0.14, padY = 0.12) {
  return (
    a.u0 < b.u1 + padU &&
    a.u1 > b.u0 - padU &&
    a.y0 < b.y1 + padY &&
    a.y1 > b.y0 - padY
  );
}

/**
 * Compute all 4 exposed ground-floor wall faces in world coordinates for a building.
 */
export function getBuildingWallFaces(bd) {
  const ext = MODEL_WALL_EXTENTS[bd.modelKey] || MODEL_WALL_EXTENTS.bComA;
  const sx = bd.scaleX;
  const sz = bd.scaleZ;
  const minY = bd.box.minY ?? 0.12;
  const totalH = (bd.box.maxY ?? 9.0) - minY;
  const wallH = totalH * ext.wallTopRatio;
  const cosR = Math.cos(bd.rotY || 0);
  const sinR = Math.sin(bd.rotY || 0);

  const toWorld = (lx, lz) => ({
    x: bd.x + lx * sx * cosR + lz * sz * sinR,
    z: bd.z - lx * sx * sinR + lz * sz * cosR,
  });

  const cxLocal = (ext.minX + ext.maxX) * 0.5;
  const czLocal = (ext.minZ + ext.maxZ) * 0.5;
  const spanX = (ext.maxX - ext.minX) * sx;
  const spanZ = (ext.maxZ - ext.minZ) * sz;

  const makeFace = (side, pt, rotY, width) => ({
    side,
    x: pt.x,
    z: pt.z,
    rotY,
    nx: Math.sin(rotY),
    nz: Math.cos(rotY),
    tx: Math.cos(rotY),
    tz: -Math.sin(rotY),
    width,
    minY,
    totalH,
    wallH,
    hasUpper: ext.hasUpper,
    upperFrontInset: (ext.upperFrontInset || 0) * sz,
    front: side === 'front',
  });

  return [
    makeFace('front', toWorld(cxLocal, ext.maxZ), bd.rotY || 0, spanX),
    makeFace('back', toWorld(cxLocal, ext.minZ), (bd.rotY || 0) + Math.PI, spanX),
    makeFace('right', toWorld(ext.maxX, czLocal), (bd.rotY || 0) + Math.PI * 0.5, spanZ),
    makeFace('left', toWorld(ext.minX, czLocal), (bd.rotY || 0) - Math.PI * 0.5, spanZ),
  ];
}

/**
 * Collect baked kit openings plus any nearby placed shop awnings in face coordinates.
 */
export function buildFaceReservedZones(bd, face, awningList = []) {
  const zones = getFaceBakedOpenings(bd.modelKey, face);
  const W = face.width;
  for (let a = 0; a < awningList.length; a++) {
    const aw = awningList[a];
    if (aw.blockId !== bd.blockId) continue;
    const dx = aw.x - face.x;
    const dz = aw.z - face.z;
    if (Math.abs(dx * face.nx + dz * face.nz) < 1.8) {
      const uCenter = W * 0.5 + (dx * face.tx + dz * face.tz);
      const ay = (aw.y || 2.75) - face.minY;
      zones.push({
        kind: 'placed_awning',
        u0: uCenter - aw.width * 0.52,
        u1: uCenter + aw.width * 0.52,
        y0: ay - 0.42,
        y1: ay + 0.30,
      });
    }
  }
  return zones;
}

/**
 * Compute longest uncovered horizontal wall span (m) on a face of width `faceWidth`.
 * Includes placed facade items and baked openings while excluding horizontal ledges and stains.
 */
export function computeWallMaxBlankSpan(faceWidth, faceItems, bakedOpenings = []) {
  if (faceWidth <= 0) return 0;
  const spans = [];
  for (let i = 0; i < faceItems.length; i++) {
    const it = faceItems[i];
    if (it.kind === 'ledge' || it.kind === 'stain') continue;
    spans.push([Math.max(0, it.u0), Math.min(faceWidth, it.u1)]);
  }
  for (let i = 0; i < bakedOpenings.length; i++) {
    const bo = bakedOpenings[i];
    spans.push([Math.max(0, bo.u0), Math.min(faceWidth, bo.u1)]);
  }
  if (spans.length === 0) return faceWidth;
  spans.sort((a, b) => a[0] - b[0]);

  let cursor = 0;
  let maxGap = 0;
  for (let i = 0; i < spans.length; i++) {
    const [s, e] = spans[i];
    if (s > cursor) maxGap = Math.max(maxGap, s - cursor);
    if (e > cursor) cursor = e;
  }
  if (faceWidth > cursor) maxGap = Math.max(maxGap, faceWidth - cursor);
  return maxGap;
}

/**
 * Returns true if any two elements overlap or intrude within 0.30 m of reserved openings.
 */
export function hasFaceElementOverlaps(faceItems, reservedZones = []) {
  for (let i = 0; i < faceItems.length; i++) {
    const a = faceItems[i];
    if (a.kind === 'ledge' || a.kind === 'stain') continue;
    for (let z = 0; z < reservedZones.length; z++) {
      if (rectsWithinMargin(a, reservedZones[z], FACADE_OPENING_MARGIN_M)) return true;
    }
    for (let j = i + 1; j < faceItems.length; j++) {
      const b = faceItems[j];
      if (b.kind === 'ledge' || b.kind === 'stain') continue;
      if (rectsOverlap2D(a, b, 0.02, 0.02)) return true;
    }
  }
  return false;
}

/**
 * Generate non-overlapping architectural facade panels, doors, windows, pipes, AC units,
 * ledges, signs, and weathering stains across blank wall regions of every building.
 */
export function generateFacadeWallDetails(buildings, ctx) {
  const wallDetails = [];
  const wallAuditFaces = [];
  const awningList = ctx?.awnings || [];
  const balconies = ctx?.balconies || [];
  const shutters = ctx?.shutters || [];
  const acUnits = ctx?.acUnits || [];

  const collectExisting = (arr, kind, wDefault, hDefault) => {
    const map = new Map();
    for (let i = 0; i < arr.length; i++) {
      const it = arr[i];
      if (typeof it.buildingIdx !== 'number') continue;
      let list = map.get(it.buildingIdx);
      if (!list) { list = []; map.set(it.buildingIdx, list); }
      const halfGap = (it.gap || 0.92) * 0.5;
      const w = kind === 'shutter' ? ((halfGap + 0.14) * 2 + 0.38) : (it.width || wDefault);
      list.push({ ...it, kind, w, h: hDefault });
    }
    return map;
  };
  const existingByBldg = [
    collectExisting(balconies, 'balcony', 3.0, 1.15),
    collectExisting(shutters, 'shutter', 1.62, 1.24),
    collectExisting(acUnits, 'ac', 0.72, 0.50),
  ];

  for (let i = 0; i < buildings.length; i++) {
    const bd = buildings[i];
    const faces = getBuildingWallFaces(bd);
    const shutterCol = SHUTTER_TINTS[(i + bd.pal) % SHUTTER_TINTS.length];
    const signCol = SIGN_COLORS[(i + bd.pal) % SIGN_COLORS.length];

    for (let f = 0; f < faces.length; f++) {
      const face = faces[f];
      const W = face.width;
      if (W < 3.5) continue;

      const faceItems = [];
      const reservedZones = buildFaceReservedZones(bd, face, awningList);
      const bakedOnly = getFaceBakedOpenings(bd.modelKey, face);

      for (let m = 0; m < existingByBldg.length; m++) {
        const list = existingByBldg[m].get(i);
        if (!list) continue;
        for (let e = 0; e < list.length; e++) {
          const ex = list[e];
          const dx = ex.x - face.x;
          const dz = ex.z - face.z;
          if (Math.abs(dx * face.nx + dz * face.nz) < 0.75) {
            const uCenter = W * 0.5 + (dx * face.tx + dz * face.tz);
            if (uCenter + ex.w * 0.5 < 0 || uCenter - ex.w * 0.5 > W) continue;
            const yLocal = ex.y - face.minY;
            const y0 = ex.kind === 'balcony' ? yLocal - 0.15 : yLocal - ex.h * 0.5;
            const y1 = ex.kind === 'balcony' ? yLocal + 0.95 : yLocal + ex.h * 0.5;
            faceItems.push({
              kind: ex.kind,
              u0: uCenter - ex.w * 0.5,
              u1: uCenter + ex.w * 0.5,
              y0,
              y1,
            });
          }
        }
      }

      let upperFloorMinY = face.wallH;
      let hasGroundDoor = false;
      for (let b = 0; b < bakedOnly.length; b++) {
        const bo = bakedOnly[b];
        if (bo.y0 > 1.8 && bo.y0 < upperFloorMinY) upperFloorMinY = bo.y0;
        if (bo.y0 < 0.85) hasGroundDoor = true;
      }
      const solidWallCeiling = Math.max(0.8, upperFloorMinY - PLACE_CLEARANCE_M);

      const tryPlace = (kind, uCenter, uWidth, yCenter, yHeight, extra = null) => {
        const halfU = uWidth * 0.5;
        const halfY = yHeight * 0.5;
        const rect = {
          kind,
          u0: uCenter - halfU,
          u1: uCenter + halfU,
          y0: yCenter - halfY,
          y1: yCenter + halfY,
        };
        if (rect.u0 < 0.22 || rect.u1 > W - 0.22) return false;
        if (rect.y0 < (kind === 'window' ? 0.72 : 0.05) || rect.y1 > face.wallH - 0.18) return false;
        for (let z = 0; z < reservedZones.length; z++) {
          if (rectsWithinMargin(rect, reservedZones[z], PLACE_CLEARANCE_M)) return false;
        }
        for (let e = 0; e < faceItems.length; e++) {
          if (faceItems[e].kind === 'ledge' || faceItems[e].kind === 'stain') continue;
          if (rectsOverlap2D(rect, faceItems[e], 0.16, 0.14)) return false;
        }
        faceItems.push(rect);

        const localU = uCenter - W * 0.5;
        const inset = (face.front && face.upperFrontInset > 0 && yCenter > face.totalH * 0.50) ? -face.upperFrontInset : 0;
        const normalOff = 0.04 + inset;
        wallDetails.push({
          blockId: bd.blockId,
          buildingIdx: i,
          side: face.side,
          kind,
          x: face.x + face.tx * localU + face.nx * normalOff,
          y: face.minY + yCenter,
          z: face.z + face.tz * localU + face.nz * normalOff,
          rotY: face.rotY,
          w: uWidth,
          h: yHeight,
          color: extra?.color || 0xffffff,
          tier: extra?.tier ?? ((i + f) % 5 < 3 ? 0 : 1),
        });
        return true;
      };

      // 1. Place ground-floor & blank-pier architectural elements strictly clear of baked openings
      const bayCount = W > 8.0 ? Math.max(3, Math.ceil(W / 4.2)) : Math.max(2, Math.ceil(W / 4.8));
      const margin = Math.min(1.55, W * 0.12);
      const usableW = Math.max(1.0, W - margin * 2);

      for (let bIdx = 0; bIdx < bayCount; bIdx++) {
        const t = bayCount === 1 ? 0.5 : bIdx / (bayCount - 1);
        const u = margin + t * usableW;
        const maxLowTop = Math.min(face.wallH - 0.25, solidWallCeiling);
        const yGroundWin = Math.min(1.85, maxLowTop - 0.68);

        if (!face.front && !hasGroundDoor && bIdx === 1 && W > 8.0 && (i + f) % 2 === 0 && maxLowTop >= 2.30) {
          tryPlace('door', u, 1.24, 1.15, 2.20, { color: shutterCol, tier: 0 });
        } else if (yGroundWin >= 0.85) {
          const placedWin = tryPlace('window', u, 1.24, yGroundWin, 1.32, { color: shutterCol, tier: 0 });
          if (!placedWin && maxLowTop >= 2.0) {
            tryPlace('sign', u, 1.05, Math.min(maxLowTop - 0.35, 1.95), 0.56, { color: signCol, tier: 1 });
          }
        }
        if (face.hasUpper && !face.front && bIdx === 0 && maxLowTop >= 2.4) {
          tryPlace('pipe', Math.max(0.48, u - 0.42), 0.26, maxLowTop * 0.5, maxLowTop - 0.25, { tier: 1 });
        }
      }

      // 2. Corner rainwater downspout, AC unit, street sign plaque, & blank-span fill
      if (W > 8.0) {
        const pipeH = Math.min(face.wallH - 0.30, Math.max(1.8, solidWallCeiling - 0.15));
        if (pipeH >= 1.6) {
          tryPlace('pipe', W - 0.50, 0.26, 0.12 + pipeH * 0.5, pipeH, { tier: 1 });
          tryPlace('pipe', 0.50, 0.26, 0.12 + pipeH * 0.5, pipeH, { tier: 1 });
        }
        if ((i + f) % 3 === 0) {
          const acY = Math.min(solidWallCeiling - 0.32, Math.max(1.2, 2.35));
          tryPlace('ac', Math.min(W - 1.1, margin + 0.9), 0.72, acY, 0.50, { tier: 1 });
        }
        if (face.front && (i % 2 === 0) && solidWallCeiling >= 2.2) {
          tryPlace('sign', Math.max(1.1, W * 0.5 - 2.3), 0.90, Math.min(solidWallCeiling - 0.35, 2.25), 0.54, { color: signCol, tier: 1 });
        }

        // Gap-fill safety pass: keep total blank span <= 7.2 m factoring baked + placed items
        for (let pass = 0; pass < 4 && computeWallMaxBlankSpan(W, faceItems, bakedOnly) > 7.2; pass++) {
          const spans = [];
          for (let s = 0; s < faceItems.length; s++) {
            const it = faceItems[s];
            if (it.kind === 'ledge' || it.kind === 'stain') continue;
            spans.push([Math.max(0, it.u0), Math.min(W, it.u1)]);
          }
          for (let s = 0; s < bakedOnly.length; s++) {
            spans.push([Math.max(0, bakedOnly[s].u0), Math.min(W, bakedOnly[s].u1)]);
          }
          spans.sort((a, b) => a[0] - b[0]);
          let cursor = 0;
          let worstStart = 0;
          let worstEnd = W;
          let worstGap = 0;
          for (let s = 0; s < spans.length; s++) {
            if (spans[s][0] - cursor > worstGap) {
              worstGap = spans[s][0] - cursor;
              worstStart = cursor;
              worstEnd = spans[s][0];
            }
            if (spans[s][1] > cursor) cursor = spans[s][1];
          }
          if (W - cursor > worstGap) {
            worstStart = cursor;
            worstEnd = W;
          }
          const gapMid = (worstStart + worstEnd) * 0.5;
          const tryY = Math.min(solidWallCeiling - 0.72, 1.85);
          let ok = tryY >= 0.80 && tryPlace('window', gapMid, 1.15, tryY, 1.10, { color: shutterCol, tier: 0 });
          if (!ok && solidWallCeiling >= 1.2) {
            ok = tryPlace('sign', gapMid, 0.92, Math.min(solidWallCeiling - 0.35, 1.95), 0.54, { color: signCol, tier: 1 });
          }
          if (!ok) {
            tryPlace('pipe', Math.min(W - 0.45, Math.max(0.45, gapMid)), 0.26, 0.12 + pipeH * 0.5, Math.max(1.2, pipeH), { tier: 1 });
          }
        }

        // Horizontal stone stringcourse ledge ONLY when completely clear of baked openings
        if (face.wallH >= 5.0) {
          const ledgeY = Math.min(face.wallH - 0.65, solidWallCeiling + 0.12);
          const ledgeRect = { u0: 0.12, u1: W - 0.12, y0: ledgeY - 0.08, y1: ledgeY + 0.08 };
          if (ledgeY >= 2.8 && !bakedOnly.some((bo) => rectsWithinMargin(ledgeRect, bo, 0.08))) {
            wallDetails.push({
              blockId: bd.blockId, buildingIdx: i, side: face.side, kind: 'ledge',
              x: face.x + face.nx * 0.05, y: face.minY + ledgeY, z: face.z + face.nz * 0.05,
              rotY: face.rotY, w: W - 0.25, h: 0.16, color: 0xd8cdb8, tier: 1,
            });
          }
        }
        if (!hasGroundDoor) {
          wallDetails.push({
            blockId: bd.blockId, buildingIdx: i, side: face.side, kind: 'stain',
            x: face.x + face.nx * 0.015, y: face.minY + 0.42, z: face.z + face.nz * 0.015,
            rotY: face.rotY, w: W - 0.15, h: 0.84, color: 0xffffff, tier: 1,
          });
        }
      }

      wallAuditFaces.push({
        buildingIdx: i,
        modelKey: bd.modelKey,
        side: face.side,
        width: W,
        items: faceItems,
        reservedZones,
        maxBlankSpan: computeWallMaxBlankSpan(W, faceItems, bakedOnly),
        hasOverlap: hasFaceElementOverlaps(faceItems, reservedZones),
      });
    }
  }

  return { wallDetails, wallAuditFaces };
}
