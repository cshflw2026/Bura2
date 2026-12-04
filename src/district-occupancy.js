/**
 * Pure 4 m occupancy grid rasterizer over all generated district blocks & plazas
 * (excluding roads and perimeter sidewalks). Zero DOM, zero WebGL, zero Math.random().
 */

export const OCCUPANCY_CELL_SIZE = 4.0;

function boxIntersectsBoxXZ(ax0, ax1, az0, az1, box) {
  return ax0 < box.maxX && ax1 > box.minX && az0 < box.maxZ && az1 > box.minZ;
}

function circleIntersectsBoxXZ(cx, cz, r, ax0, ax1, az0, az1) {
  const qx = cx < ax0 ? ax0 : cx > ax1 ? ax1 : cx;
  const qz = cz < az0 ? az0 : cz > az1 ? az1 : cz;
  const dx = cx - qx;
  const dz = cz - qz;
  return dx * dx + dz * dz <= r * r;
}

export function computeBlockOccupancyGrid(graph, layout, { cellSize = OCCUPANCY_CELL_SIZE } = {}) {
  const blocks = Array.isArray(graph?.blocks) ? graph.blocks : [];
  const boxes = layout?.buildingBoxes || [];
  const occBoxes = layout?.occupancyBoxes || [];
  const occCircles = layout?.occupancyCircles || [];
  const propCircles = layout?.propColliders || [];

  let totalCells = 0;
  let occupiedCells = 0;
  const perBlock = [];

  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b];
    const minX = blk.buildMinX;
    const maxX = blk.buildMaxX;
    const minZ = blk.buildMinZ;
    const maxZ = blk.buildMaxZ;
    const cols = Math.max(1, Math.floor((maxX - minX) / cellSize));
    const rows = Math.max(1, Math.floor((maxZ - minZ) / cellSize));
    const startX = minX + ((maxX - minX) - cols * cellSize) * 0.5;
    const startZ = minZ + ((maxZ - minZ) - rows * cellSize) * 0.5;

    let blkTotal = 0;
    let blkOccupied = 0;

    for (let ix = 0; ix < cols; ix++) {
      const cx0 = startX + ix * cellSize;
      const cx1 = cx0 + cellSize;
      for (let iz = 0; iz < rows; iz++) {
        const cz0 = startZ + iz * cellSize;
        const cz1 = cz0 + cellSize;
        blkTotal += 1;

        let occ = false;
        for (let i = 0; i < boxes.length && !occ; i++) {
          if (boxIntersectsBoxXZ(cx0, cx1, cz0, cz1, boxes[i])) occ = true;
        }
        for (let i = 0; i < occBoxes.length && !occ; i++) {
          if (boxIntersectsBoxXZ(cx0, cx1, cz0, cz1, occBoxes[i])) occ = true;
        }
        for (let i = 0; i < occCircles.length && !occ; i++) {
          const c = occCircles[i];
          if (circleIntersectsBoxXZ(c.x, c.z, c.r || 0.6, cx0, cx1, cz0, cz1)) occ = true;
        }
        for (let i = 0; i < propCircles.length && !occ; i++) {
          const c = propCircles[i];
          if (circleIntersectsBoxXZ(c.x, c.z, c.r || 0.4, cx0, cx1, cz0, cz1)) occ = true;
        }
        if (occ) blkOccupied += 1;
      }
    }

    totalCells += blkTotal;
    occupiedCells += blkOccupied;
    perBlock.push({
      id: blk.id,
      isEdgeStrip: Boolean(blk.isEdgeStrip),
      totalCells: blkTotal,
      occupiedCells: blkOccupied,
      emptyCells: blkTotal - blkOccupied,
      emptyRatio: blkTotal > 0 ? (blkTotal - blkOccupied) / blkTotal : 0,
    });
  }

  const emptyCells = totalCells - occupiedCells;
  return {
    cellSize,
    totalCells,
    occupiedCells,
    emptyCells,
    emptyRatio: totalCells > 0 ? emptyCells / totalCells : 0,
    perBlock,
  };
}
