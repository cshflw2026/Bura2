/**
 * Pure landmark reserve footprints, layout coordinates, and static colliders
 * for Warehouse (Skladište), Mara's Fish Market (Ribarnica), and North Café pocket.
 * Zero DOM, zero WebGL, zero Math.random().
 */

export const WAREHOUSE_SPEC = Object.freeze({
  blockId: 'blk_east_0',
  x: 403.9,
  y: 0.12,
  z: -248.6,
  widthX: 10.6,
  depthZ: 14.0,
  wallHeight: 6.4,
  roofHeight: 1.4,
  doorCenterZ: -248.0,
  doorWidth: 4.8,
  doorHeight: 3.9,
  truck: Object.freeze({ x: 396.3, y: 0.12, z: -238.2, rotY: 0 }),
  crates: Object.freeze([
    { x: 397.75, z: -253.2, r: 0.72 },
    { x: 397.75, z: -251.4, r: 0.68 },
    { x: 397.75, z: -243.0, r: 0.72 },
  ]),
});

export const FISH_MARKET_SPEC = Object.freeze({
  stalls: Object.freeze([
    { x: -8.45, y: 0.12, z: 26.8, rotY: Math.PI * 0.5 },
    { x: -8.45, y: 0.12, z: 30.8, rotY: Math.PI * 0.5 },
    { x: -8.45, y: 0.12, z: 42.2, rotY: Math.PI * 0.5 },
  ]),
  sign: Object.freeze({ x: -8.65, y: 0.12, z: 33.4, rotY: 0 }),
  crateClusters: Object.freeze([
    { x: -8.25, z: 24.4, r: 0.52 },
    { x: -8.65, z: 33.4, r: 0.42 },
  ]),
});

export const LANDMARK_RESERVE_BOXES = Object.freeze([
  // Reserve east-block zone for Warehouse building + apron
  Object.freeze({ minX: 397.5, maxX: 410.0, minZ: -260.0, maxZ: -235.5 }),
  // Reserve Kafić Sidro terrace pocket in blk_0_1
  Object.freeze({ minX: 8.4, maxX: 12.0, minZ: -146.0, maxZ: -136.0 }),
]);

export function getLandmarkColliders() {
  const hw = WAREHOUSE_SPEC.widthX * 0.5;
  const hd = WAREHOUSE_SPEC.depthZ * 0.5;
  const boxes = [
    {
      minX: WAREHOUSE_SPEC.x - hw,
      maxX: WAREHOUSE_SPEC.x + hw,
      minY: WAREHOUSE_SPEC.y,
      maxY: WAREHOUSE_SPEC.y + WAREHOUSE_SPEC.wallHeight + WAREHOUSE_SPEC.roofHeight,
      minZ: WAREHOUSE_SPEC.z - hd,
      maxZ: WAREHOUSE_SPEC.z + hd,
      blockId: WAREHOUSE_SPEC.blockId,
    },
    {
      minX: WAREHOUSE_SPEC.truck.x - 1.05,
      maxX: WAREHOUSE_SPEC.truck.x + 1.05,
      minY: WAREHOUSE_SPEC.truck.y,
      maxY: WAREHOUSE_SPEC.truck.y + 2.3,
      minZ: WAREHOUSE_SPEC.truck.z - 2.25,
      maxZ: WAREHOUSE_SPEC.truck.z + 2.25,
      blockId: WAREHOUSE_SPEC.blockId,
    },
  ];
  for (let i = 0; i < FISH_MARKET_SPEC.stalls.length; i++) {
    const s = FISH_MARKET_SPEC.stalls[i];
    boxes.push({
      minX: s.x - 0.8,
      maxX: s.x + 0.8,
      minY: s.y,
      maxY: s.y + 2.6,
      minZ: s.z - 1.15,
      maxZ: s.z + 1.15,
      blockId: 'promenade_market',
    });
  }

  const circles = [];
  for (let i = 0; i < WAREHOUSE_SPEC.crates.length; i++) {
    circles.push({ ...WAREHOUSE_SPEC.crates[i] });
  }
  for (let i = 0; i < FISH_MARKET_SPEC.crateClusters.length; i++) {
    circles.push({ ...FISH_MARKET_SPEC.crateClusters[i] });
  }
  const camPropBoxes = [];
  for (let i = 0; i < FISH_MARKET_SPEC.stalls.length; i++) {
    const s = FISH_MARKET_SPEC.stalls[i];
    camPropBoxes.push({
      minX: s.x - 0.78,
      maxX: s.x + 0.94,
      minY: s.y + 2.40,
      maxY: s.y + 2.64,
      minZ: s.z - 1.22,
      maxZ: s.z + 1.22,
      kind: 'stall',
      propIdx: i,
      camOpacity: 1.0,
    });
  }
  const camCircles = [
    { x: FISH_MARKET_SPEC.sign.x, z: FISH_MARKET_SPEC.sign.z, r: 0.25, maxY: 4.2 },
  ];
  return { boxes, circles, camCircles, camPropBoxes };
}
