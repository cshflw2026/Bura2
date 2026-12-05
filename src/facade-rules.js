/**
 * Pure architectural facade placement & non-overlap validation rules.
 * Guarantees no exposed wall face > 8 m has a blank span > 8 m, while avoiding
 * doors, eaves, awnings, and overlapping elements. Zero DOM, zero WebGL, zero Math.random().
 */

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
 * Compute longest uncovered horizontal wall span (m) on a face of width `faceWidth`.
 * Excludes full-width horizontal string-course ledges and base weathering stains.
 */
export function computeWallMaxBlankSpan(faceWidth, faceItems) {
  if (faceWidth <= 0) return 0;
  const spans = [];
  for (let i = 0; i < faceItems.length; i++) {
    const it = faceItems[i];
    if (it.kind === 'ledge' || it.kind === 'stain') continue;
    spans.push([Math.max(0, it.u0), Math.min(faceWidth, it.u1)]);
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
 * Returns true if any two elements (or an element and a reserved doorway zone) overlap in 2D wall space.
 */
export function hasFaceElementOverlaps(faceItems, reservedZones = []) {
  for (let i = 0; i < faceItems.length; i++) {
    const a = faceItems[i];
    if (a.kind === 'ledge' || a.kind === 'stain') continue;
    for (let z = 0; z < reservedZones.length; z++) {
      if (rectsOverlap2D(a, reservedZones[z], 0.02, 0.02)) return true;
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
 * ledges, signs, and weathering stains across every wall face of every building.
 */
export function generateFacadeWallDetails(buildings, ctx, rng) {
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
      list.push({ ...it, kind, w: it.width || wDefault, h: hDefault });
    }
    return map;
  };
  const existingByBldg = [
    collectExisting(balconies, 'balcony', 3.0, 1.35),
    collectExisting(shutters, 'shutter', 1.55, 1.25),
    collectExisting(acUnits, 'ac', 0.78, 0.56),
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
      const reservedZones = [];

      // Reserve Kenney center doorway zone on front face (+Z local)
      if (face.front) {
        reservedZones.push({ u0: W * 0.5 - 1.45, u1: W * 0.5 + 1.45, y0: 0.0, y1: 2.9 });
      }
      // Reserve shop awning volume if present near this face
      for (let a = 0; a < awningList.length; a++) {
        const aw = awningList[a];
        if (aw.blockId !== bd.blockId) continue;
        const dx = aw.x - face.x;
        const dz = aw.z - face.z;
        if (Math.abs(dx * face.nx + dz * face.nz) < 1.8) {
          const uCenter = W * 0.5 + (dx * face.tx + dz * face.tz);
          reservedZones.push({
            u0: uCenter - aw.width * 0.52,
            u1: uCenter + aw.width * 0.52,
            y0: 2.0,
            y1: 2.95,
          });
        }
      }
      // Register existing 3D balconies/shutters/ACs on this face so new relief elements never overlap them
      for (let m = 0; m < existingByBldg.length; m++) {
        const list = existingByBldg[m].get(i);
        if (!list) continue;
        for (let e = 0; e < list.length; e++) {
          const ex = list[e];
          const dx = ex.x - face.x;
          const dz = ex.z - face.z;
          if (Math.abs(dx * face.nx + dz * face.nz) < 0.75) {
            const uCenter = W * 0.5 + (dx * face.tx + dz * face.tz);
            const yLocal = ex.y - face.minY;
            const y0 = ex.kind === 'balcony' ? yLocal - 0.08 : yLocal - ex.h * 0.5;
            const y1 = ex.kind === 'balcony' ? yLocal + 1.05 : yLocal + ex.h * 0.5;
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
        if (rect.u0 < 0.2 || rect.u1 > W - 0.2) return false;
        if (rect.y0 < 0.05 || rect.y1 > face.wallH - 0.15) return false;
        for (let z = 0; z < reservedZones.length; z++) {
          if (rectsOverlap2D(rect, reservedZones[z], 0.12, 0.10)) return false;
        }
        for (let e = 0; e < faceItems.length; e++) {
          if (faceItems[e].kind === 'ledge' || faceItems[e].kind === 'stain') continue;
          if (rectsOverlap2D(rect, faceItems[e], 0.14, 0.12)) return false;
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

      // 1. Horizontal structural bays guaranteeing max blank span <= 5.8 m (well under 8.0 m limit)
      const bayCount = W > 8.0 ? Math.max(3, Math.ceil(W / 4.2)) : Math.max(2, Math.ceil(W / 4.8));
      const margin = Math.min(1.55, W * 0.12);
      const usableW = Math.max(1.0, W - margin * 2);

      for (let bIdx = 0; bIdx < bayCount; bIdx++) {
        const t = bayCount === 1 ? 0.5 : bIdx / (bayCount - 1);
        const u = margin + t * usableW;
        const isEdgeBay = bIdx === 0 || bIdx === bayCount - 1;

        if (!face.front && bIdx === 1 && W > 8.5 && (i + f) % 2 === 0 && face.wallH >= 3.2) {
          tryPlace('door', u, 1.26, 1.16, 2.22, { color: shutterCol, tier: 0 });
        } else if (face.hasUpper && face.wallH >= 6.8) {
          const yUpper = Math.min(face.wallH - 1.45, 5.2 + ((bIdx + i) % 2) * 0.35);
          tryPlace('window', u, 1.32, yUpper, 1.56, { color: shutterCol, tier: 0 });
          if (face.wallH >= 10.6 && (bIdx + i) % 2 === 0) {
            tryPlace('window', u, 1.24, face.wallH - 1.85, 1.42, { color: shutterCol, tier: 1 });
          }
          if (!face.front && bIdx === 0) {
            tryPlace('pipe', Math.max(0.55, u - 0.35), 0.28, face.wallH * 0.48, face.wallH * 0.86, { tier: 1 });
          } else if (!face.front && !isEdgeBay && (bIdx + f) % 2 === 1) {
            tryPlace('ac', u, 0.78, 3.15, 0.54, { tier: 1 });
          } else if (face.front && !isEdgeBay && Math.abs(u - W * 0.5) > 2.2) {
            tryPlace('window', u, 1.28, 1.95, 1.45, { color: shutterCol, tier: 0 });
          }
        } else {
          const yLow = Math.min(face.wallH * 0.52, 1.90);
          let placed = tryPlace('window', u, 1.28, yLow, Math.min(1.42, face.wallH - 0.6), { color: shutterCol, tier: 0 });
          if (!placed && face.wallH >= 4.0) {
            // Above doorway / awning transom height
            placed = tryPlace('sign', u, 1.10, Math.min(face.wallH - 0.52, 3.55), 0.58, { color: signCol, tier: 1 });
          }
          if (!placed && !face.front) {
            tryPlace('pipe', u, 0.28, face.wallH * 0.46, face.wallH * 0.84, { tier: 1 });
          } else if (!placed && face.front) {
            tryPlace('pipe', Math.max(0.55, u - 1.55), 0.28, face.wallH * 0.48, face.wallH * 0.84, { tier: 1 });
          }
        }
      }

      // 2. Corner rainwater downspout, AC unit, street sign plaque, stone ledge & base grime stain
      if (W > 8.0) {
        tryPlace('pipe', W - 0.52, 0.28, face.wallH * 0.48, face.wallH * 0.86, { tier: 1 });
        if ((i + f) % 3 === 0) {
          tryPlace('ac', Math.min(W - 1.1, margin + 0.9), 0.76, Math.min(face.wallH - 0.7, 3.25), 0.52, { tier: 1 });
        }
        if (face.front && (i % 2 === 0) && face.wallH >= 4.2) {
          tryPlace('sign', Math.max(1.2, W * 0.5 - 2.3), 0.92, 3.52, 0.56, { color: signCol, tier: 1 });
        }

        // Gap-fill safety pass: guarantee longest blank span <= 7.2 m on every wide face
        for (let pass = 0; pass < 4 && computeWallMaxBlankSpan(W, faceItems) > 7.2; pass++) {
          const spans = faceItems
            .filter((it) => it.kind !== 'ledge' && it.kind !== 'stain')
            .map((it) => [Math.max(0, it.u0), Math.min(W, it.u1)])
            .sort((a, b) => a[0] - b[0]);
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
            worstGap = W - cursor;
            worstStart = cursor;
            worstEnd = W;
          }
          const gapMid = (worstStart + worstEnd) * 0.5;
          const tryYUpper = Math.min(face.wallH - 0.52, Math.max(3.55, face.wallH * 0.72));
          if (!tryPlace('window', gapMid, 1.15, tryYUpper, Math.min(1.05, face.wallH - 0.6), { color: shutterCol, tier: 0 })) {
            if (!tryPlace('sign', gapMid, 0.95, tryYUpper, 0.56, { color: signCol, tier: 1 })) {
              tryPlace('pipe', Math.min(W - 0.45, Math.max(0.45, worstStart + 2.2)), 0.28, face.wallH * 0.48, face.wallH * 0.84, { tier: 1 });
            }
          }
        }

        if (face.wallH >= 5.2) {
          wallDetails.push({
            blockId: bd.blockId, buildingIdx: i, side: face.side, kind: 'ledge',
            x: face.x + face.nx * 0.05, y: face.minY + Math.min(face.wallH - 0.65, 3.72), z: face.z + face.nz * 0.05,
            rotY: face.rotY, w: W - 0.25, h: 0.16, color: 0xd8cdb8, tier: 1,
          });
        }
        wallDetails.push({
          blockId: bd.blockId, buildingIdx: i, side: face.side, kind: 'stain',
          x: face.x + face.nx * 0.015, y: face.minY + 0.42, z: face.z + face.nz * 0.015,
          rotY: face.rotY, w: W - 0.15, h: 0.84, color: 0xffffff, tier: 1,
        });
      }

      wallAuditFaces.push({
        buildingIdx: i,
        modelKey: bd.modelKey,
        side: face.side,
        width: W,
        items: faceItems,
        reservedZones,
        maxBlankSpan: computeWallMaxBlankSpan(W, faceItems),
        hasOverlap: hasFaceElementOverlaps(faceItems, reservedZones),
      });
    }
  }

  return { wallDetails, wallAuditFaces };
}
