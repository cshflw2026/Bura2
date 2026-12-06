/**
 * Pure catalog of baked openings (windows, doors, shopfronts, ribbon glazing,
 * dormers, awnings) per Kenney building kit model and face, measured from GLB
 * mesh geometry and colormaps. Zero DOM, zero WebGL, zero Math.random().
 */

export const FACADE_OPENING_MARGIN_M = 0.30;

// Normalized coordinates per face: u0/u1 fraction of face.width, y0/y1 fraction of face.totalH
export const KIT_OPENINGS = Object.freeze({
  bSubA: Object.freeze({
    front: Object.freeze([
      { kind: 'window', u0: 0.02, u1: 0.28, y0: 0.14, y1: 0.34 },
      { kind: 'door', u0: 0.37, u1: 0.63, y0: 0.00, y1: 0.36 },
      { kind: 'window', u0: 0.72, u1: 0.98, y0: 0.14, y1: 0.34 },
      { kind: 'dormer', u0: 0.35, u1: 0.65, y0: 0.44, y1: 0.55 },
    ]),
    back: Object.freeze([
      { kind: 'window', u0: 0.02, u1: 0.28, y0: 0.14, y1: 0.34 },
      { kind: 'door', u0: 0.38, u1: 0.62, y0: 0.00, y1: 0.34 },
      { kind: 'window', u0: 0.72, u1: 0.98, y0: 0.14, y1: 0.34 },
      { kind: 'dormer', u0: 0.00, u1: 1.00, y0: 0.38, y1: 0.52 },
    ]),
    right: Object.freeze([]),
    left: Object.freeze([]),
  }),
  bSubB: Object.freeze({
    front: Object.freeze([
      { kind: 'door', u0: 0.08, u1: 0.24, y0: 0.00, y1: 0.26 },
      { kind: 'window', u0: 0.32, u1: 0.48, y0: 0.08, y1: 0.26 },
      { kind: 'window', u0: 0.52, u1: 0.68, y0: 0.08, y1: 0.26 },
      { kind: 'dormer', u0: 0.60, u1: 0.92, y0: 0.38, y1: 0.54 },
    ]),
    back: Object.freeze([
      { kind: 'door', u0: 0.33, u1: 0.46, y0: 0.00, y1: 0.26 },
      { kind: 'window', u0: 0.50, u1: 0.70, y0: 0.10, y1: 0.26 },
      { kind: 'window', u0: 0.73, u1: 0.92, y0: 0.10, y1: 0.26 },
      { kind: 'dormer', u0: 0.03, u1: 0.52, y0: 0.38, y1: 0.54 },
    ]),
    right: Object.freeze([
      { kind: 'window', u0: 0.16, u1: 0.38, y0: 0.12, y1: 0.26 },
      { kind: 'dormer', u0: 0.04, u1: 0.96, y0: 0.36, y1: 0.52 },
    ]),
    left: Object.freeze([
      { kind: 'window', u0: 0.54, u1: 0.88, y0: 0.04, y1: 0.20 },
      { kind: 'dormer', u0: 0.08, u1: 0.30, y0: 0.40, y1: 0.54 },
      { kind: 'dormer', u0: 0.66, u1: 0.88, y0: 0.40, y1: 0.54 },
    ]),
  }),
  bSubC: Object.freeze({
    front: Object.freeze([
      { kind: 'window', u0: 0.06, u1: 0.26, y0: 0.12, y1: 0.30 },
      { kind: 'door', u0: 0.38, u1: 0.58, y0: 0.00, y1: 0.30 },
      { kind: 'dormer', u0: 0.66, u1: 0.92, y0: 0.40, y1: 0.50 },
    ]),
    back: Object.freeze([
      { kind: 'window', u0: 0.06, u1: 0.28, y0: 0.10, y1: 0.30 },
      { kind: 'door', u0: 0.42, u1: 0.60, y0: 0.00, y1: 0.30 },
      { kind: 'window', u0: 0.68, u1: 0.92, y0: 0.04, y1: 0.30 },
      { kind: 'dormer', u0: 0.08, u1: 0.32, y0: 0.40, y1: 0.50 },
    ]),
    right: Object.freeze([
      { kind: 'window', u0: 0.12, u1: 0.34, y0: 0.12, y1: 0.30 },
    ]),
    left: Object.freeze([]),
  }),
  bSubD: Object.freeze({
    front: Object.freeze([
      { kind: 'window', u0: 0.32, u1: 0.46, y0: 0.10, y1: 0.26 },
      { kind: 'door', u0: 0.52, u1: 0.68, y0: 0.00, y1: 0.26 },
      { kind: 'dormer', u0: 0.16, u1: 0.88, y0: 0.38, y1: 0.50 },
    ]),
    back: Object.freeze([
      { kind: 'window', u0: 0.06, u1: 0.22, y0: 0.00, y1: 0.28 },
      { kind: 'door', u0: 0.36, u1: 0.50, y0: 0.00, y1: 0.28 },
      { kind: 'window', u0: 0.56, u1: 0.74, y0: 0.00, y1: 0.28 },
      { kind: 'window', u0: 0.78, u1: 0.94, y0: 0.00, y1: 0.28 },
      { kind: 'dormer', u0: 0.10, u1: 0.82, y0: 0.38, y1: 0.50 },
    ]),
    right: Object.freeze([
      { kind: 'window', u0: 0.14, u1: 0.34, y0: 0.12, y1: 0.26 },
      { kind: 'dormer', u0: 0.32, u1: 0.62, y0: 0.28, y1: 0.46 },
    ]),
    left: Object.freeze([]),
  }),
  bComA: Object.freeze({
    front: Object.freeze([
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.34, y1: 0.60 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.64, y1: 0.88 },
    ]),
    back: Object.freeze([
      { kind: 'shopfront', u0: 0.08, u1: 0.42, y0: 0.00, y1: 0.24 },
      { kind: 'shopfront', u0: 0.56, u1: 0.92, y0: 0.00, y1: 0.24 },
      { kind: 'ribbon', u0: 0.04, u1: 0.96, y0: 0.34, y1: 0.60 },
      { kind: 'ribbon', u0: 0.04, u1: 0.96, y0: 0.64, y1: 0.88 },
    ]),
    right: Object.freeze([
      { kind: 'ribbon', u0: 0.04, u1: 0.96, y0: 0.34, y1: 0.56 },
      { kind: 'ribbon', u0: 0.04, u1: 0.96, y0: 0.62, y1: 0.84 },
    ]),
    left: Object.freeze([
      { kind: 'ribbon', u0: 0.04, u1: 0.96, y0: 0.34, y1: 0.56 },
      { kind: 'ribbon', u0: 0.04, u1: 0.96, y0: 0.62, y1: 0.84 },
    ]),
  }),
  bComD: Object.freeze({
    front: Object.freeze([
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.34, y1: 0.60 },
      { kind: 'ribbon', u0: 0.48, u1: 0.97, y0: 0.64, y1: 0.86 },
    ]),
    back: Object.freeze([
      { kind: 'shopfront', u0: 0.08, u1: 0.44, y0: 0.00, y1: 0.25 },
      { kind: 'shopfront', u0: 0.56, u1: 0.92, y0: 0.00, y1: 0.25 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.34, y1: 0.60 },
      { kind: 'ribbon', u0: 0.03, u1: 0.52, y0: 0.64, y1: 0.86 },
    ]),
    right: Object.freeze([
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.34, y1: 0.60 },
      { kind: 'ribbon', u0: 0.03, u1: 0.56, y0: 0.64, y1: 0.86 },
    ]),
    left: Object.freeze([
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.34, y1: 0.60 },
      { kind: 'ribbon', u0: 0.44, u1: 0.97, y0: 0.64, y1: 0.86 },
    ]),
  }),
  bComF: Object.freeze({
    front: Object.freeze([
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.25, y1: 0.43 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.51, y1: 0.63 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.75, y1: 0.86 },
    ]),
    back: Object.freeze([
      { kind: 'awning', u0: 0.04, u1: 0.96, y0: 0.00, y1: 0.24 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.25, y1: 0.43 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.51, y1: 0.63 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.75, y1: 0.86 },
    ]),
    right: Object.freeze([
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.25, y1: 0.40 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.50, y1: 0.63 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.74, y1: 0.86 },
    ]),
    left: Object.freeze([
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.25, y1: 0.40 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.50, y1: 0.63 },
      { kind: 'ribbon', u0: 0.03, u1: 0.97, y0: 0.74, y1: 0.86 },
    ]),
  }),
});

export function getFaceBakedOpenings(modelKey, face) {
  const modelMap = KIT_OPENINGS[modelKey];
  if (!modelMap || !face) return [];
  const raw = modelMap[face.side];
  if (!raw || raw.length === 0) return [];
  const W = face.width;
  const H = face.totalH;
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    out.push({
      kind: r.kind,
      u0: r.u0 * W,
      u1: r.u1 * W,
      y0: r.y0 * H,
      y1: r.y1 * H,
    });
  }
  return out;
}

export function rectsWithinMargin(a, b, margin = FACADE_OPENING_MARGIN_M) {
  return (
    a.u0 < b.u1 + margin &&
    a.u1 > b.u0 - margin &&
    a.y0 < b.y1 + margin &&
    a.y1 > b.y0 - margin
  );
}

export function auditFacadeAgainstBakedOpenings(buildings, details, getWallFacesFn, margin = FACADE_OPENING_MARGIN_M) {
  const wallDetails = details?.wallDetails || [];
  const balconies = details?.balconies || [];
  const shutters = details?.shutters || [];
  const acUnits = details?.acUnits || [];
  const awnings = details?.awnings || [];

  const byBuilding = new Map();
  const addItem = (bIdx, obj) => {
    if (typeof bIdx !== 'number') return;
    let list = byBuilding.get(bIdx);
    if (!list) { list = []; byBuilding.set(bIdx, list); }
    list.push(obj);
  };

  for (let i = 0; i < wallDetails.length; i++) {
    const wd = wallDetails[i];
    if (wd.kind === 'ledge' || wd.kind === 'stain') continue;
    addItem(wd.buildingIdx, {
      kind: wd.kind,
      side: wd.side,
      x: wd.x,
      y: wd.y,
      z: wd.z,
      w: wd.w,
      h: wd.h,
    });
  }
  for (let i = 0; i < balconies.length; i++) {
    const b = balconies[i];
    addItem(b.buildingIdx, {
      kind: 'balcony',
      x: b.x,
      y: b.y,
      z: b.z,
      w: b.width || 3.0,
      yMinOff: -0.15,
      yMaxOff: 0.95,
    });
  }
  for (let i = 0; i < shutters.length; i++) {
    const s = shutters[i];
    const halfGap = (s.gap || 0.95) * 0.5;
    addItem(s.buildingIdx, {
      kind: 'shutter',
      x: s.x,
      y: s.y,
      z: s.z,
      w: (halfGap + 0.14) * 2 + 0.38,
      h: 1.24,
    });
  }
  for (let i = 0; i < acUnits.length; i++) {
    const a = acUnits[i];
    addItem(a.buildingIdx, {
      kind: 'ac',
      x: a.x,
      y: a.y,
      z: a.z,
      w: 0.72,
      h: 0.50,
    });
  }

  const overlaps = [];
  for (let i = 0; i < buildings.length; i++) {
    const bd = buildings[i];
    const items = byBuilding.get(i);
    if (!items || items.length === 0) continue;
    const faces = getWallFacesFn(bd);

    for (let f = 0; f < faces.length; f++) {
      const face = faces[f];
      const baked = getFaceBakedOpenings(bd.modelKey, face);

      // Include placed shop awnings near this face
      const forbidden = baked.slice();
      for (let a = 0; a < awnings.length; a++) {
        const aw = awnings[a];
        if (aw.blockId !== bd.blockId) continue;
        const dx = aw.x - face.x;
        const dz = aw.z - face.z;
        if (Math.abs(dx * face.nx + dz * face.nz) < 1.8) {
          const uCenter = face.width * 0.5 + (dx * face.tx + dz * face.tz);
          const ay = (aw.y || 2.8) - face.minY;
          forbidden.push({
            kind: 'placed_awning',
            u0: uCenter - aw.width * 0.5,
            u1: uCenter + aw.width * 0.5,
            y0: ay - 0.36,
            y1: ay + 0.24,
          });
        }
      }
      if (forbidden.length === 0) continue;

      for (let k = 0; k < items.length; k++) {
        const it = items[k];
        if (it.side && it.side !== face.side) continue;
        const dx = it.x - face.x;
        const dz = it.z - face.z;
        const nDist = Math.abs(dx * face.nx + dz * face.nz);
        if (!it.side && nDist > 0.75) continue;
        const uCenter = face.width * 0.5 + (dx * face.tx + dz * face.tz);
        if (uCenter + it.w * 0.5 < 0 || uCenter - it.w * 0.5 > face.width) continue;
        const yLocal = it.y - face.minY;
        const rect = {
          u0: uCenter - it.w * 0.5,
          u1: uCenter + it.w * 0.5,
          y0: it.yMinOff !== undefined ? yLocal + it.yMinOff : yLocal - it.h * 0.5,
          y1: it.yMaxOff !== undefined ? yLocal + it.yMaxOff : yLocal + it.h * 0.5,
        };
        for (let b = 0; b < forbidden.length; b++) {
          if (rectsWithinMargin(rect, forbidden[b], margin)) {
            overlaps.push({
              buildingIdx: i,
              modelKey: bd.modelKey,
              side: face.side,
              placedKind: it.kind,
              bakedKind: forbidden[b].kind,
            });
          }
        }
      }
    }
  }

  return overlaps;
}
